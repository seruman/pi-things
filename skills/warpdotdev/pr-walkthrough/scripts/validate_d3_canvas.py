#!/usr/bin/env python3
"""Validate a generated pr-walkthrough multi-graph tour HTML canvas."""

from __future__ import annotations

import argparse
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path

from d3_canvas_runtime import GRAPH_IDS, bundled_d3_script, validate_data

ALLOWED_GRAPHS = GRAPH_IDS
DIRECTED_EDGE_GRAPHS = {"data-flow", "code-dependency", "user-action"}
REQUIRED_CONTROLS = (
    "Fit to view",
    "Reset zoom",
    "Previous tour step",
    "Next tour step",
    "Restart tour",
)


class DataScriptExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.capture = False
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script" and dict(attrs).get("id") == "pr-walkthrough-data":
            self.capture = True
            self.parts = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self.capture:
            self.capture = False

    def handle_data(self, data: str) -> None:
        if self.capture:
            self.parts.append(data)


def extract_graph_data(html_text: str) -> dict:
    parser = DataScriptExtractor()
    parser.feed(html_text)
    if parser.parts:
        raw = "".join(parser.parts)
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return json.loads(html.unescape(raw))
    match = re.search(r"window\.PR_WALKTHROUGH_D3_DATA\s*=\s*(\{.*?\});", html_text, re.S)
    if not match:
        raise ValueError("Missing inline D3 graph data")
    return json.loads(match.group(1))


def static_validate(html_text: str, data: dict) -> list[str]:
    errors: list[str] = []
    lower = html_text.lower()
    bundle = bundled_d3_script()
    if bundle not in html_text:
        errors.append("HTML does not embed the checksum-verified bundled D3 7.9.0")
    app_html = html_text.replace(bundle, "")
    if re.search(r'<script\b[^>]*\bsrc\s*=', app_html, re.I):
        errors.append("External script dependencies are not allowed")
    if re.search(r'(?:src|href)\s*=\s*[\"\']\s*(?:javascript:|data:text/html|file:)', app_html, re.I):
        errors.append("Unsafe HTML link/resource protocol")
    try:
        validate_data(data)
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        errors.append(str(exc))
    if "d3@latest" in lower or "/d3/latest" in lower:
        errors.append("HTML uses an unpinned D3 `latest` runtime")
    if re.search(r'\bfetch\s*\(', app_html):
        errors.append("Application HTML uses fetch(); inline data is required for file:// usage")
    if 'id="pr-walkthrough-canvas"' not in html_text:
        errors.append("Missing #pr-walkthrough-canvas SVG")
    if "marker-end" not in html_text or "d3-arrowhead" not in html_text:
        errors.append("HTML does not include visible directed edge arrowhead rendering")
    for label in REQUIRED_CONTROLS:
        if label not in html_text:
            errors.append(f"Missing required control label: {label}")

    graphs = data.get("graphs", [])
    graph_ids = {graph.get("id") for graph in graphs}
    extra = graph_ids - ALLOWED_GRAPHS
    if extra:
        errors.append(f"Graph data includes unexpected graph ids: {', '.join(sorted(str(item) for item in extra))}")
    if not 1 <= len(graphs) <= 4 or len(graph_ids) != len(graphs):
        errors.append("Graph data must include 1–4 unique allowed views")

    for graph in graphs:
        graph_id = graph.get("id")
        nodes = graph.get("nodes", [])
        edges = graph.get("edges", [])
        tour = graph.get("tour", [])
        if not graph.get("label"):
            errors.append(f"Graph {graph_id} missing label")
        if not nodes:
            errors.append(f"Graph {graph_id} has no nodes")
        if graph_id in DIRECTED_EDGE_GRAPHS and len(nodes) > 1 and not edges:
            errors.append(f"Graph {graph_id} has no edges")
        if graph_id == "system-overview":
            if edges:
                errors.append("System overview should have no edges")
            if any(node.get(field) for node in nodes for field in ("files", "comments", "links")):
                errors.append("System overview should have no PR evidence attachments")
        if not tour:
            errors.append(f"Graph {graph_id} has no guided tour")
        node_ids = {node.get("id") for node in nodes}
        for node in nodes:
            if not node.get("id"):
                errors.append(f"Graph {graph_id} has node missing id")
            if not node.get("title"):
                errors.append(f"Graph {graph_id} node {node.get('id')} missing title")
            if not node.get("summary") and not node.get("details"):
                errors.append(f"Graph {graph_id} node {node.get('id')} missing explanatory text")
        for edge in edges:
            if not edge.get("label"):
                errors.append(f"Graph {graph_id} edge {edge.get('id') or edge.get('source')} missing directional label")
            if edge.get("source") not in node_ids:
                errors.append(f"Graph {graph_id} edge references unknown source: {edge.get('source')}")
            if edge.get("target") not in node_ids:
                errors.append(f"Graph {graph_id} edge references unknown target: {edge.get('target')}")
        for index, step in enumerate(tour):
            if step.get("nodeId") not in node_ids:
                errors.append(f"Graph {graph_id} tour step {index + 1} references unknown node: {step.get('nodeId')}")
            if not step.get("title") or not step.get("body"):
                errors.append(f"Graph {graph_id} tour step {index + 1} missing title/body")
    return errors


def browser_validate(html_path: Path, timeout_ms: int) -> tuple[bool, str]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        return False, f"Playwright is unavailable: {exc}"

    data = extract_graph_data(html_path.read_text(encoding="utf-8"))
    with sync_playwright() as playwright:
        browser = None
        launch_errors = []
        for engine, kwargs in ((playwright.chromium, {}), (playwright.chromium, {"channel": "chrome"}), (playwright.firefox, {})):
            try:
                browser = engine.launch(**kwargs)
                break
            except Exception as exc:
                launch_errors.append(str(exc))
        if browser is None:
            return False, "Unable to launch a Playwright browser. " + " | ".join(launch_errors)
        try:
            context = browser.new_context(viewport={"width": 1440, "height": 960}, offline=True)
            requests, page_errors = [], []
            context.route("https://**/*", lambda route: route.abort())
            context.route("http://**/*", lambda route: route.abort())
            page = context.new_page()
            page.set_default_timeout(timeout_ms)
            page.on("request", lambda request: requests.append(request.url) if request.url.startswith(("http:", "https:")) else None)
            page.on("pageerror", lambda error: page_errors.append(str(error)))
            page.goto(html_path.resolve().as_uri(), wait_until="load")
            page.wait_for_function("() => document.body.classList.contains('d3-canvas-ready')")
            assert not page.locator('body.d3-canvas-error').count(), "Canvas error state"
            for label in REQUIRED_CONTROLS:
                assert page.get_by_role("button", name=label, exact=True).is_visible(), f"Missing control: {label}"

            def settle():
                page.wait_for_timeout(400)  # D3 transitions are at most 300ms.

            def check_step(graph, index):
                step = graph["tour"][index]
                assert page.locator('.d3-tour-card').get_attribute('data-tour-index') == str(index), "Tour index did not advance"
                assert page.locator('.d3-tour-step-label').text_content() == f"Step {index + 1} / {len(graph['tour'])}", "Tour count mismatch"
                assert page.locator('.d3-tour-title').inner_text() == step['title'], "Tour title mismatch"
                assert page.locator('.d3-tour-body').inner_text() == step['body'], "Tour body mismatch"
                selected = page.locator('.d3-node.is-selected')
                assert selected.count() == 1 and selected.get_attribute('data-node-id') == step['nodeId'], "Wrong selected node"
                node = next(n for n in graph['nodes'] if n['id'] == step['nodeId'])
                assert page.locator('.d3-detail-title').inner_text() == node['title'], "Details did not follow selection"

            def transform():
                settle()
                return page.evaluate("() => { const t = d3.zoomTransform(document.querySelector('svg')); return {x:t.x,y:t.y,k:t.k}; }")

            for graph_index, graph in enumerate(data['graphs']):
                toggle = page.locator(f'[data-graph-id="{graph["id"]}"]')
                toggle.click()
                settle()
                assert toggle.get_attribute('aria-pressed') == 'true', "Graph toggle inactive"
                assert page.locator('.d3-node').count() == len(graph['nodes']), "Node count mismatch"
                assert page.locator('.d3-edge').count() == len(graph.get('edges', [])), "Edge count mismatch"
                assert page.evaluate("""() => [...document.querySelectorAll('.d3-edge > path')].every(p => {
                  const marker = p.getAttribute('marker-end');
                  return p.getTotalLength() > 0 && marker && document.querySelector(marker.slice(4,-1) + ' path');
                })"""), "Missing directed edge geometry/marker"
                if graph['id'] == 'system-overview':
                    assert page.locator('.is-overview-card').count() == len(graph['nodes']), "Overview cards missing"
                    assert page.locator('.d3-node-summary tspan').count() >= len(graph['nodes']), "Overview summaries missing"
                check_step(graph, 0)
                # Exercise every step, boundary clamping, previous, and restart.
                for index in range(1, len(graph['tour'])):
                    page.locator('[data-d3-action="tour-next"]').click()
                    check_step(graph, index)
                page.locator('[data-d3-action="tour-next"]').click()
                check_step(graph, len(graph['tour']) - 1)
                page.locator('[data-d3-action="tour-prev"]').click()
                check_step(graph, max(0, len(graph['tour']) - 2))
                page.locator('[data-d3-action="tour-restart"]').click()
                check_step(graph, 0)
                page.keyboard.press('n')
                check_step(graph, min(1, len(graph['tour']) - 1))
                page.keyboard.press('ArrowLeft')
                check_step(graph, 0)
                if len(data['graphs']) > 1:
                    other = data['graphs'][(graph_index + 1) % len(data['graphs'])]['id']
                    page.locator(f'[data-graph-id="{other}"]').click()
                page.keyboard.press(str(graph_index + 1))
                assert toggle.get_attribute('aria-pressed') == 'true', "Keyboard graph switching failed"
                check_step(graph, 0)
                if len(data['graphs']) < 4:
                    page.keyboard.press('4')
                    assert toggle.get_attribute('aria-pressed') == 'true', "Absent view shortcut changed graph"

                search = page.locator('.d3-search')
                page.keyboard.press('/')
                assert search.evaluate('(e) => e === document.activeElement'), "Search shortcut failed"
                search.fill('__synthetic_no_match_89a4__')
                assert page.locator('.d3-node.is-dimmed').count() == len(graph['nodes']), "Search did not dim nonmatches"
                search.fill(graph['nodes'][0]['title'])
                assert not page.locator('.d3-node').first.evaluate('(e) => e.classList.contains("is-dimmed")'), "Search hid matching title"
                page.keyboard.press('Escape')
                assert search.input_value() == '' and page.locator('.d3-node.is-dimmed').count() == 0, "Escape did not clear search"

                page.locator('[data-d3-action="fit"]').click()
                settle()
                page.locator('.d3-node').last.click()
                node = graph['nodes'][-1]
                assert page.locator('.d3-detail-title').inner_text() == node['title'], "Node click did not update details"
                tour_indices = [i for i, step in enumerate(graph['tour']) if step['nodeId'] == node['id']]
                if tour_indices:
                    check_step(graph, tour_indices[0])
                page.locator('[data-d3-action="reset"]').click()
                assert transform() == {'x': 0, 'y': 0, 'k': 1}, "Reset zoom failed"
                page.keyboard.press('+')
                assert transform()['k'] > 1, "Zoom in failed"
                page.keyboard.press('-')
                assert transform()['k'] < 1.2, "Zoom out failed"
                page.keyboard.press('0')
                assert transform() == {'x': 0, 'y': 0, 'k': 1}, "Keyboard reset failed"
                bounds = page.locator('#pr-walkthrough-canvas').bounding_box()
                x, y = bounds['x'] + bounds['width'] - 30, bounds['y'] + 30
                page.mouse.move(x, y)
                page.mouse.down()
                page.mouse.move(x - 60, y + 60, steps=5)
                page.mouse.up()
                assert transform()['x'] != 0, "Pan did not change transform"
                page.keyboard.press('f')
                fitted = transform()
                assert fitted != {'x': 0, 'y': 0, 'k': 1}, "Fit did not change transform"
                assert page.evaluate("""() => {
                  const canvas = document.querySelector('svg').getBoundingClientRect();
                  return [...document.querySelectorAll('.d3-node rect')].every(n => {
                    const r = n.getBoundingClientRect();
                    return r.left >= canvas.left-1 && r.right <= canvas.right+1 && r.top >= canvas.top-1 && r.bottom <= canvas.bottom+1;
                  });
                }"""), "Fit leaves nodes outside canvas"
            assert not requests, f"Network requests attempted: {requests}"
            assert not page_errors, f"JavaScript errors: {page_errors}"
        except Exception as exc:
            return False, f"Offline browser validation failed: {exc}"
        finally:
            browser.close()
    return True, f"offline file:// browser validated {len(data['graphs'])} view(s), tours, search, details, zoom, pan, fit, and keyboard controls"


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate a pr-walkthrough generated HTML file.")
    parser.add_argument("--html", required=True, type=Path, help="Path to the generated local index.html")
    parser.add_argument("--require-browser", action="store_true", help="Fail if browser validation cannot be performed.")
    parser.add_argument("--timeout-ms", type=int, default=15000, help="Browser validation timeout.")
    args = parser.parse_args()

    html_text = args.html.read_text(encoding="utf-8")
    data = extract_graph_data(html_text)
    errors = static_validate(html_text, data)
    if errors:
        for error in errors:
            print(f"FAIL - {error}")
        return 1
    graph_count = len(data.get("graphs", []))
    node_count = sum(len(graph.get("nodes", [])) for graph in data.get("graphs", []))
    edge_count = sum(len(graph.get("edges", [])) for graph in data.get("graphs", []))
    print(f"Static validation passed: {graph_count} graph(s), {node_count} node(s), {edge_count} edge(s).")
    ok, message = browser_validate(args.html, args.timeout_ms)
    if ok:
        print(f"PASS - {message}")
        return 0
    prefix = "FAIL" if args.require_browser else "WARN"
    print(f"{prefix} - {message}")
    return 1 if args.require_browser else 0


if __name__ == "__main__":
    raise SystemExit(main())
