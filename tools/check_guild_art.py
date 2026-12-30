"""Integrity of the independent CSS assets. No production network access."""
import hashlib
import json
from pathlib import Path
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets/ui/guild'
MASTER = ROOT / 'art/guild'


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def dimensions(p):
    raw = p.read_bytes()
    if p.suffix == '.png' and raw.startswith(b'\x89PNG\r\n\x1a\n'):
        return list(struct.unpack('>II', raw[16:24]))
    if p.suffix == '.svg':
        svg = ET.fromstring(raw)
        assert svg.tag == '{http://www.w3.org/2000/svg}svg'
        assert not re.search(rb'<script|href="(?!#)', raw, re.I)
        return [int(svg.attrib[d]) for d in ('width', 'height')]
    assert p.suffix == '.webp' and raw[:4] == b'RIFF'
    assert raw[8:16] == b'WEBPVP8 ' and raw[23:26] == b'\x9d\x01\x2a'
    return list(struct.unpack('<HH', raw[26:30]))


def verify_icons():
    meta = json.loads((MASTER / 'icons/manifest.json').read_text())
    consumers = json.loads((MASTER / 'icons/consumers.json').read_text())
    script = (ROOT / 'js/icons_data.js').read_text()
    urls = json.loads(script.split('TE.ICON_PNG = ')[1].split(';')[0])
    catalog = set().union(*consumers.values())
    assert (len(consumers['game']), len(consumers['cloud'])) == (56, 23)
    assert catalog == set(urls) and len(catalog) == 78
    assert '<svg' not in script and 'data:image' not in script
    resolved = {}
    paths = set()
    for sheet in meta['sheets']:
        source = ROOT / sheet['source']
        assert digest(source) == sheet['sha256'] and dimensions(source) == sheet['size']
        for k, item in sheet['icons'].items():
            x, y, w, h = item['crop']
            assert min(x, y) >= 0 and min(w, h) > 0
            assert x+w <= sheet['size'][0] and y+h <= sheet['size'][1]
            rel = item['url']
            assert re.fullmatch(r'assets/ui/icons/[a-z0-9_]+\.png', rel)
            assert rel not in paths and k not in resolved
            path = ROOT / rel
            assert dimensions(path) == [item['size']]*2
            assert path.stat().st_size == item['bytes'] and digest(path) == item['sha256']
            assert b'tRNS' in path.read_bytes() or path.read_bytes()[25] == 6
            paths.add(rel)
            resolved[k] = rel + '?v=' + item['sha256'][:12]
    for k, target in meta['aliases'].items():
        assert k not in resolved
        resolved[k] = resolved[target]
    assert resolved == urls and len(paths) == 77
    assert urls['crest'] in (ROOT / 'css/guild.css').read_text()
    assert urls['crest'] in (ROOT / 'index.html').read_text()
    assert sum((ROOT / p).stat().st_size for p in paths) < 400*1024
    return paths


def main():
    manifest = json.loads((MASTER / 'manifest.json').read_text())
    print(f"OK: {len(verify_icons())} illustrated PNG icons with alpha and 78 keys")
    theme = ROOT / 'css/guild.css'
    css = theme.read_text()
    assert 'css/guild.css?v=' + digest(theme)[:12] in (ROOT / 'index.html').read_text()
    assets = manifest['runtime']
    assert {p.name for p in ASSETS.iterdir()} == set(assets)
    refs = re.findall(r"url\('\.\./assets/ui/guild/([a-z.]+)\?v=([0-9a-f]{12})'\)", css)
    assert sorted(refs) == sorted((k, r['sha256'][:12]) for k, r in assets.items())
    for k, item in assets.items():
        path = ASSETS / k
        assert path.stat().st_size == item['bytes'] and dimensions(path) == item['size'], k
        assert digest(path) == item['sha256'], k
    assert digest(MASTER / 'valley.png') == manifest['valleySha256']
    assert dimensions(MASTER / 'valley.png') == assets['valley.webp']['sourceSize']
    assert digest(MASTER / 'materials.cjs') == manifest['surfaceSourceSha256']
    assert digest(ROOT / 'assets/ui/torvald.png') == manifest['mentorSha256']
    size = sum(item['bytes'] for item in assets.values())
    assert size < 640 * 1024
    print(f'OK: {len(assets)} local CSS resources, {size} bytes, source and URL checksums')


if __name__ == '__main__':
    main()
