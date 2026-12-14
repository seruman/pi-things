#!/usr/bin/env python3
"""Regenerate the readouts index page.

Scans a readouts directory for .html files (excluding index.html), pulls each
document's <title>, <meta name="description">, and date (filename YYYY-MM-DD
prefix, else mtime), and writes a styled index.html listing every readout
newest-first. The index is fully regenerated on every run, so it is always
safe to re-run and never drifts from the directory contents.

Usage:
  python3 update_index.py [readouts_dir]     (default: ~/.readouts)
"""
import html
import re
import sys
from datetime import datetime
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import quote


class Metadata(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_title = False
        self.title = ''
        self.desc = ''

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'title':
            self.in_title = True
        if tag == 'meta' and attrs.get('name', '').lower() == 'description':
            self.desc = attrs.get('content', '')

    def handle_endtag(self, tag):
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


def fill(template, values):
    # Single pass: user metadata containing __TOKENS__ stays literal.
    return re.sub(r'__[A-Z]+__', lambda m: values.get(m[0], m[0]), template)

DATE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})")

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Readouts</title>
<style>
  :root { --bg: #faf8f4; --fg: #262220; --muted: #857c6e; --hairline: #e3ddd1; --accent: #31567d; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #1e1c19; --fg: #e8e4dc; --muted: #948b7c; --hairline: #383530; --accent: #8caec9; }
  }
  body {
    margin: 0; background: var(--bg); color: var(--fg);
    font-family: Charter, 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif;
    line-height: 1.6;
  }
  main { max-width: 44rem; margin: 0 auto; padding: 3rem 1.25rem 4rem; }
  h1 { font-size: 1.6rem; margin: 0 0 0.3rem; }
  .sub { color: var(--muted); font-size: 0.9rem; margin: 0 0 2rem; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { padding: 1rem 0; border-top: 1px solid var(--hairline); }
  li:last-child { border-bottom: 1px solid var(--hairline); }
  .date {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.72rem; color: var(--muted); letter-spacing: 0.04em;
  }
  a.title { color: var(--fg); font-size: 1.05rem; font-weight: 600; text-decoration: none; display: block; margin: 0.15rem 0; }
  a.title:hover { color: var(--accent); }
  p.desc { margin: 0.1rem 0 0; color: var(--muted); font-size: 0.9rem; }
  p.empty { color: var(--muted); }
  footer { margin-top: 2.5rem; color: var(--muted); font-size: 0.78rem; }
</style>
</head>
<body>
<main>
<h1>Readouts</h1>
<p class="sub">__COUNT__ document__PLURAL__ &middot; newest first</p>
<ol>
__ITEMS__
</ol>
<footer>Index regenerated __UPDATED__ by the readout skill. Run <code>update_index.py</code> to refresh.</footer>
</main>
</body>
</html>
"""

ITEM = """  <li>
    <span class="date">__DATE__</span>
    <a class="title" href="__FILE__">__TITLE__</a>
__DESC__  </li>"""


def entry(p: Path):
    src = p.read_text(encoding="utf-8", errors="replace")
    metadata = Metadata()
    metadata.feed(src)
    title = metadata.title.strip() or p.stem
    desc = metadata.desc.strip()
    m = DATE_RE.match(p.name)
    date = m.group(1) if m else datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d")
    return {"file": p.name, "title": title, "desc": desc, "date": date, "mtime": p.stat().st_mtime}


def main() -> int:
    d = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / ".readouts"
    d.mkdir(parents=True, exist_ok=True)
    docs = [entry(p) for p in sorted(d.glob("*.html"))
            if p.name != "index.html" and p.is_file() and not p.is_symlink()]
    docs.sort(key=lambda e: (e["date"], e["mtime"]), reverse=True)

    items = []
    for e in docs:
        desc_html = f'    <p class="desc">{html.escape(e["desc"])}</p>\n' if e["desc"] else ""
        items.append(fill(ITEM, {
            "__DATE__": e["date"],
            "__FILE__": quote(e["file"], safe=""),
            "__TITLE__": html.escape(e["title"]),
            "__DESC__": desc_html,
        }))
    body = "\n".join(items) if items else '  <p class="empty">No readouts yet.</p>'

    page = fill(PAGE, {
        "__COUNT__": str(len(docs)), "__PLURAL__": "" if len(docs) == 1 else "s",
        "__ITEMS__": body, "__UPDATED__": datetime.now().strftime("%Y-%m-%d %H:%M"),
    })
    index = d / "index.html"
    if index.is_symlink():
        print("Refusing to overwrite a symlink index", file=sys.stderr)
        return 1
    index.write_text(page, encoding="utf-8")
    print(f"Indexed {len(docs)} readout(s) -> {d / 'index.html'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
