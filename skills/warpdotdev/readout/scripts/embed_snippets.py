#!/usr/bin/env python3
"""Embed only cited source ranges from locally available immutable Git commits.

Usage: embed_snippets.py DOC --repo CHECKOUT [--repo CHECKOUT ...]
Whole files require explicit --full-file 'org/repo@commit:path' approval.
No network, HEAD fallback, compression, or third-party Python dependencies.
On any missing/invalid citation, fail without modifying DOC.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

SNIPPET_BLOCK_RE = re.compile(
    r'<script\b(?=[^>]*\bdata-code-snippets\b)[^>]*>.*?</script>\s*', re.S | re.I
)
COMMIT_RE = re.compile(r'[0-9a-fA-F]{7,64}\Z')


class Citations(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = defaultdict(list)

    def handle_starttag(self, tag, attrs):
        if tag != 'a':
            return
        href = dict(attrs).get('href', '')
        url = urlsplit(href)
        if url.scheme != 'https' or url.netloc != 'github.com':
            return
        parts = url.path.split('/', 5)
        if len(parts) != 6 or parts[3] != 'blob':
            return
        _, org, repo, _, commit, encoded_path = parts
        path = unquote(encoded_path)
        if not org or not repo or not COMMIT_RE.fullmatch(commit) or url.query:
            raise ValueError(f'Citation must use an immutable commit: {href}')
        if (not path or path.startswith('/') or '\\' in path
                or any(p in ('', '.', '..') for p in path.split('/'))
                or any(ord(c) < 32 for c in path)):
            raise ValueError(f'Unsafe source path: {path!r}')
        # PurePosixPath documents that source paths are repository-relative, not host paths.
        path = str(PurePosixPath(path))
        key = (org, repo, commit, path)
        if not url.fragment:
            self.refs[key].append(None)
            return
        match = re.fullmatch(r'L([1-9]\d*)(?:-L([1-9]\d*))?', url.fragment)
        if not match:
            raise ValueError(f'Invalid line range: {href}')
        start = int(match[1])
        end = int(match[2] or start)
        if end < start:
            raise ValueError(f'Reversed line range: {href}')
        self.refs[key].append((start, end))


def git(checkout, *args):
    env = dict(os.environ, GIT_NO_LAZY_FETCH='1', GIT_NO_REPLACE_OBJECTS='1',
               GIT_TERMINAL_PROMPT='0', GIT_ALLOW_PROTOCOL='')
    result = subprocess.run(['git', '-C', str(checkout), *args], capture_output=True, env=env)
    if result.returncode:
        raise ValueError(f'Git could not read pinned content ({" ".join(args)}) in {checkout}')
    return result.stdout


def repo_slug(checkout):
    origin = git(checkout, 'remote', 'get-url', 'origin').decode('utf-8').strip()
    match = re.fullmatch(r'(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([^/]+)/([^/]+?)(?:\.git)?/?', origin)
    if not match:
        raise ValueError(f'No supported GitHub origin in {checkout}')
    return match[1], match[2]


def file_at(checkout, commit, path):
    """Resolve the requested commit only; never substitute a branch or HEAD."""
    resolved = git(checkout, 'rev-parse', '--verify', f'{commit}^{{commit}}').decode('ascii').strip()
    if not resolved.lower().startswith(commit.lower()):
        raise ValueError(f'Revision is not the requested immutable object: {commit}')
    # Lazy fetching in partial clones is disabled by git() for every read.
    data = git(checkout, 'show', f'{resolved}:{path}')
    if b'\x00' in data:
        raise ValueError(f'Binary source: {path}')
    return data.decode('utf-8'), resolved


def merge_ranges(ranges):
    merged = []
    for start, end in sorted(ranges):
        if merged and start <= merged[-1][1] + 1:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def embed(doc, repos, full_files=()):
    source = doc.read_text(encoding='utf-8')
    parser = Citations()
    parser.feed(source)
    slugs = {}
    for checkout in repos:
        slug = repo_slug(checkout)
        if slug in slugs and slugs[slug].resolve() != checkout.resolve():
            raise ValueError(f'Ambiguous checkout for {"/".join(slug)}')
        slugs[slug] = checkout
    snippets = {}
    approved = set(full_files)
    used = set()
    for (org, repo, commit, path), ranges in sorted(parser.refs.items()):
        key = f'{org}/{repo}@{commit}:{path}'
        checkout = slugs.get((org, repo))
        if checkout is None:
            raise ValueError(f'No checkout supplied for {key}')
        text, resolved = file_at(checkout, commit, path)
        # Split only on LF; preserve blank lines, tabs and CRLF exactly.
        parts = text.split('\n')
        lines = [line + '\n' for line in parts[:-1]] + ([parts[-1]] if parts[-1] else [])
        full = key in approved
        if full:
            used.add(key)
        elif None in ranges:
            raise ValueError(f'Citation has no line range; approve explicitly with --full-file {key!r}')
        for span in ranges:
            if span is not None and span[1] > len(lines):
                raise ValueError(f'Line range exceeds {len(lines)} lines: {key}')
        selected = [(1, len(lines))] if full else merge_ranges(ranges)
        snippets[key] = {
            'commit': resolved, 'path': path, 'full': full,
            'ranges': [{'start': start, 'text': ''.join(lines[start - 1:end])} for start, end in selected],
        }
    if approved - used:
        raise ValueError(f'Unused --full-file choices: {sorted(approved - used)}')
    # Escape all HTML-sensitive characters, including mixed-case script terminators.
    payload = (json.dumps(snippets, ensure_ascii=True)
               .replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026'))
    block = f'<script type="application/json" data-code-snippets>\n{payload}\n</script>\n'
    source = SNIPPET_BLOCK_RE.sub('', source)
    # Place data before executable pane code so it is present when the viewer starts.
    marker = re.search(r'<style\s+data-code-pane\b|</body\s*>', source, re.I)
    if marker is None:
        raise ValueError('Document must contain a closing body tag')
    source = source[:marker.start()] + block + source[marker.start():]
    doc.write_text(source, encoding='utf-8')
    return len(snippets)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('doc', type=Path)
    ap.add_argument('--repo', action='append', type=Path, required=True)
    ap.add_argument('--full-file', action='append', default=[], metavar='ORG/REPO@COMMIT:PATH')
    args = ap.parse_args()
    try:
        count = embed(args.doc, args.repo, args.full_file)
    except (ValueError, OSError, UnicodeError) as error:
        print(f'Cannot embed: {error}', file=sys.stderr)
        return 1
    print(f'Embedded cited ranges from {count} file(s) into {args.doc}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
