#!/usr/bin/env python3
"""Render a private, self-contained heuristic report; no scripts or remote assets.

Python 3.9+, stdlib only. Does not upload or publish. Opens a browser only with
--open. Scores may be null when evidence is insufficient; no automatic grades.
"""
import argparse
import html
import json
import math
import sys
import webbrowser
from datetime import datetime, timezone
from pathlib import Path


def esc(value):
    return html.escape(str(value if value is not None else ""))


def pct(score):
    if score is None:
        return "insufficient evidence"
    if isinstance(score, bool) or not isinstance(score, (int, float)) or not math.isfinite(score) or not 0 <= score <= 1:
        raise ValueError("scores must be null or finite numbers from 0 to 1")
    return str(round(score * 100))


def format_generated_at(value):
    if not value:
        return ""
    try:
        date = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if date.tzinfo:
            date = date.astimezone(timezone.utc)
        return date.isoformat()
    except ValueError:
        return str(value)


def open_report(path):
    try:
        return bool(webbrowser.open(path.absolute().as_uri(), new=2))
    except (OSError, webbrowser.Error):
        return False


def render_diff(diff_text, proposed_path=""):
    if not diff_text:
        return ""
    return f"<details><summary>Proposed diff: {esc(proposed_path or 'SKILL.md')}</summary><pre>{esc(diff_text)}</pre></details>"


def render_page(report):
    scores = report.get("scores", {})
    metrics = ("efficiency", "code_quality", "procedure_compliance", "verbosity", "skill_coverage")
    rows = "".join(f"<tr><th>{esc(key.replace('_', ' '))}</th><td>{pct(scores.get(key))}</td><td>{esc(report.get('evidence_counts', {}).get(key, 'not reported'))}</td></tr>" for key in metrics)
    findings = "".join(f"<li>{esc(item)}</li>" for item in report.get("top_findings", [])) or "<li>No supported findings.</li>"
    limitations = "".join(f"<li>{esc(item)}</li>" for item in report.get("limitations", []))
    suggestions = "".join(
        f"<li><strong>{esc(s.get('skill'))}</strong>: {esc(s.get('change'))}"
        f"<p>Evidence: {esc(s.get('evidence'))}</p>{render_diff(s.get('diff', ''), s.get('proposed_path', ''))}</li>"
        for s in report.get("suggestions", [])) or "<li>No instruction change justified by the evidence.</li>"
    stats = esc(json.dumps(report.get("stats", {}), sort_keys=True))
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>{esc(report.get('title', 'Skill evidence review'))}</title>
<style>body{{font:16px/1.6 system-ui;max-width:900px;margin:2rem auto;padding:1rem;color-scheme:light dark}}
th,td{{text-align:left;padding:.4rem 1rem;border-bottom:1px solid #888}}pre{{overflow:auto;white-space:pre-wrap}}summary{{cursor:pointer}}</style>
</head><body><h1>{esc(report.get('title', 'Skill evidence review'))}</h1>
<p>Generated {esc(format_generated_at(report.get('generated_at')))} · harness: {esc(report.get('harness', 'pi'))}</p>
<p><strong>Heuristic evidence review, not a grade or causal measure of skill effectiveness.</strong>
Unknown evidence is not success or failure. Skill coverage measures detected references, not usefulness.</p>
<p>Private artifact: review for sensitive content before sharing. Local collection does not mean local model inference.</p>
<pre>{stats}</pre><table><thead><tr><th>Metric (0–100)</th><th>Estimate</th><th>Evidence count</th></tr></thead><tbody>{rows}</tbody></table>
<h2>Findings</h2><ul>{findings}</ul><h2>Limitations</h2><ul>{limitations}</ul>
<h2>Suggested skill changes (not applied)</h2><ol>{suggestions}</ol></body></html>'''


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report_path")
    parser.add_argument("--open", action="store_true", dest="open_browser")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    path = Path(args.report_path).expanduser()
    report = json.loads(path.read_text())
    output = path.parent / "report.html"
    output.write_text(render_page(report))
    print(f"report: {output.absolute().as_uri()}")
    if args.open_browser and not open_report(output):
        print("warning: could not open report in browser", file=sys.stderr)


if __name__ == "__main__":
    main()
