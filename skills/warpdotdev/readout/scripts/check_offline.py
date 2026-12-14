#!/usr/bin/env python3
"""Conservative static offline check; not a security sandbox or full HTML validator.

Accepts inline CSS/JS, raster image data URIs and optional navigation anchors.
Rejects resource-bearing markup and common runtime network APIs. Browser tests
remain necessary: arbitrary JavaScript/CSS cannot be proven safe by this checker.
"""
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

NETWORK = re.compile(r'\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|Worker|SharedWorker)\b|\bimport\s*\(|\bserviceWorker\b|\.(?:src|srcset)\s*=|\b(?:location|window\.open)\s*(?:\(|=|\.)')
CSS_EXTERNAL = re.compile(r'@import\b|url\s*\(', re.I)


class Offline(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.errors = []
        self.mode = None
        self.ids = set()
        self.targets = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs:
            if attrs['id'] in self.ids:
                self.errors.append('Duplicate id: ' + attrs['id'])
            self.ids.add(attrs['id'])
        if tag in ('iframe', 'frame', 'object', 'embed', 'base', 'form', 'link', 'audio', 'video', 'source'):
            self.errors.append('Disallowed resource-bearing element: ' + tag)
        if tag == 'meta' and attrs.get('http-equiv', '').lower() == 'refresh':
            self.errors.append('Meta refresh is not offline navigation')
        for key, value in attrs.items():
            value = value or ''
            if key.startswith('on') or key in ('srcset', 'ping', 'background', 'action', 'poster', 'srcdoc', 'manifest'):
                self.errors.append('Disallowed attribute: ' + key)
            if key in ('href', 'xlink:href'):
                if tag == 'a' and key == 'href':
                    if value.startswith('#'):
                        self.targets.append(value[1:])
                    if re.match(r'\s*(?:javascript|data):', value, re.I):
                        self.errors.append('Executable navigation URL')
                elif not value.startswith('#'):
                    self.errors.append('External/nonembedded reference: ' + tag)
            if key == 'src' and not (tag == 'img' and re.fullmatch(r'data:image/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+', value)):
                self.errors.append('Nonembedded resource: ' + tag)
            if key == 'style' and CSS_EXTERNAL.search(value):
                self.errors.append('CSS resource reference')
        if tag == 'script':
            self.mode = 'json' if attrs.get('type') == 'application/json' else 'script'
        elif tag == 'style':
            self.mode = 'style'

    def handle_endtag(self, tag):
        if tag in ('script', 'style'):
            self.mode = None

    def handle_data(self, text):
        if self.mode == 'script' and NETWORK.search(text):
            self.errors.append('Possible runtime network/navigation API')
        if self.mode == 'style' and CSS_EXTERNAL.search(text):
            self.errors.append('CSS resource reference')


def check(path):
    parser = Offline()
    parser.feed(path.read_text(encoding='utf-8'))
    for target in parser.targets:
        if target and target not in parser.ids:
            parser.errors.append('Missing anchor target: ' + target)
    return parser.errors


def main():
    if len(sys.argv) < 2:
        print('Usage: check_offline.py DOCUMENT [DOCUMENT ...]', file=sys.stderr)
        return 2
    failed = False
    for name in sys.argv[1:]:
        try:
            errors = check(Path(name))
        except (OSError, UnicodeError, ValueError) as error:
            errors = [str(error)]
        for error in errors:
            print(f'{name}: {error}', file=sys.stderr)
        if errors:
            failed = True
        else:
            print(f'{name}: static offline checks passed (browser validation still required)')
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
