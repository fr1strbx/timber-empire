"""Verify the PNG registry with Python 3. Optionally prove equivalence to main."""
import argparse
import base64
from collections import Counter
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = '90b2be738a7d3ae6601c97c898410867ca5e2990'


def original(path):
    return subprocess.check_output(['git', 'show', BASE + ':' + path], cwd=ROOT)


def require(ok, reason):
    if not ok:
        raise SystemExit('Asset check failed: ' + str(reason))


def unique(pairs):
    require(len(dict(pairs)) == len(pairs), 'duplicate JSON key')
    return dict(pairs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', action='store_true', help='requires original Git history')
    args = parser.parse_args()
    with (ROOT / 'assets/inventory.tsv').open(encoding='utf8') as f:
        rows = list(csv.DictReader(f, delimiter='\t'))
    registry = (ROOT / 'assets_data.js').read_text(encoding='utf8')
    urls = json.loads(registry.split('window.ASSET_DATA = ')[1].split(';')[0],
                      object_pairs_hook=unique)
    if args.baseline:
        source = original('assets_data.js').decode()
        records = re.findall(r'"(\w+)"\s*:\s*"(data:image/[^"]+)"', source)
        require(len(records) == source.count('data:image') == len(rows), 'source count')
        require(source.split('window.GRASS_ANCHORS=')[1].split(';')[0] ==
                registry.split('window.GRASS_ANCHORS=')[1].split(';')[0], 'anchors')
        for name in ('js/icons_data.js', 'css/fonts.css', 'js/cloud.js', 'js/render.js'):
            require(original(name) == (ROOT / name).read_bytes(), name)

    expected = {}
    seen = Counter()
    paths = set()
    total = 0
    for i, row in enumerate(rows):
        key, path = row['key'], row['path']
        seen[key] += 1
        require(seen[key] == int(row['occurrence']), key)
        require(re.fullmatch(r'assets/(?:[a-z0-9_-]+/)+[a-z0-9_]+\.png', path)
                and Path(path).stem == key and path not in paths, path)
        paths.add(path)
        data = (ROOT / path).read_bytes()
        digest = sha256(data).hexdigest()
        require(digest == row['sha256'] and len(data) == int(row['bytes']), path)
        require(data.startswith(b'\x89PNG\r\n\x1a\n') and
                struct.unpack('>II', data[16:24]) == (int(row['width']), int(row['height'])), path)
        if args.baseline:
            uri = 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')
            require(records[i] == (key, uri), path)
        if row['consumer'] != 'superseded':
            require(key not in expected, key)
            expected[key] = path + '?v=' + digest[:12]
        total += len(data)
    require(urls == expected and list(urls) == list(seen), 'key order or URL')
    require(len(rows) == 201 and len(urls) == 195, 'migration counts')
    if args.baseline:
        require(list(urls) == list(dict(records)), 'baseline key order')
        for key, uri in dict(records).items():
            require((ROOT / urls[key].split('?')[0]).read_bytes() ==
                    base64.b64decode(uri.split(',')[1], validate=True), key)
    thumbs = json.loads((ROOT / 'assets/ui/thumbs.json').read_text(), object_pairs_hook=unique)
    require(set(thumbs) == {p.name for p in (ROOT / 'assets/buildings').glob('*.png')},
            'building thumbnail coverage')
    for name, digest in thumbs.items():
        path = 'assets/ui/thumbs/' + name
        require(sha256((ROOT / path).read_bytes()).hexdigest() == digest, path)
        paths.add(path)
    require(paths == {p.relative_to(ROOT).as_posix() for p in (ROOT / 'assets').rglob('*.png')},
            'unexpected or missing PNG')
    print(f'OK: {len(rows)} source PNGs ({total} bytes), {len(urls)} keys, {len(thumbs)} local thumbnails')


if __name__ == '__main__':
    main()
