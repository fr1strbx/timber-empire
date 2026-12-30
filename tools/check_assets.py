"""Verify the PNG registry, artwork manifest and (optionally) original extraction."""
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
PREVIOUS = 'b8c865247e822e7a1170613d40dd33b70704b2a3'
UNPACK = 'c6c4ceb9cf9b3eefe0ba71e09659670bdc41e1e0'
ISO = '6b44dedcadb774f814065ce2d3c3bc55a1549822'
BASE = '90b2be738a7d3ae6601c97c898410867ca5e2990'


def original(path, rev=BASE):
    return subprocess.check_output(['git', 'show', rev + ':' + path], cwd=ROOT)


def require(ok, reason):
    if not ok:
        raise SystemExit('Asset check failed: ' + str(reason))


def unique(pairs):
    require(len(dict(pairs)) == len(pairs), 'duplicate JSON key')
    return dict(pairs)


def check_registration(key, info):
    """Validate the measured source contacts against all four planes in world pixels."""
    sw, sh = info['master']['size']
    rw, rh = info['runtime']['size']
    left, top, width, height = info['sourceRectInRuntime']
    require(0 <= left <= rw - width and 0 <= top <= rh - height and
            width <= sw and height <= sh and abs(height - width * sh / sw) <= 0.51, key)
    anchor = info['registration']
    if info['type'] == 'forest':
        require(0 < anchor['ax'] < 1 and 0 < anchor['ay'] < 1 and anchor['width'] > 0, key)
        return
    w, h = info['artFootprint']
    require([w, h] == anchor['plan'] and len(info.get('groundContacts', [])) >= 3, key)
    scale = 64 * (w + h) * anchor['scale'] / rw
    for u, v in info['groundContacts']:
        require(0 <= u < sw and 0 <= v < sh, key)
        x = (left + u * width / sw - rw * anchor['ax']) * scale
        y = (top + v * height / sh - rh * anchor['ay']) * scale
        require(-64 * w <= y + x / 2 <= 0 and -64 * h <= y - x / 2 <= 0,
                f'{key} contact ({u}, {v}) outside lot')
    if 'step' in anchor:
        # The threshold metadata used by the road apron must land on the
        # painted doorstep at the exact size used for rendering.
        u, v = info['entry']
        x = (left + u * width / sw - rw * anchor['ax']) * scale
        y = (top + v * height / sh - rh * anchor['ay']) * scale
        step = anchor['step']
        a, b = step['at']
        require(abs(w + (y + x/2)/64 - a) < .001 and abs(h + (y - x/2)/64 - b) < .001,
                key + ' doorstep')
        along, length, gap = (b, h, w-a) if step['edge'] == 'x' else (a, w, h-b)
        require(step['edge'] in ('x', 'y') and 0 < step['halfWidth'] <= min(along, length-along)
                and 0 <= gap < .25, key + ' apron bounds')
    for label in ('pile', 'fx'):
        if label in anchor:
            require(all(0 <= pos <= 1 for pos in anchor[label]), key + ' ' + label)


def environment(registry, allowed):
    folder = ROOT / 'art/environment'
    meta = json.loads((folder / 'manifest.json').read_text(), object_pairs_hook=unique)
    require(meta['base'] == ISO, 'environment baseline')
    reg = json.loads(registry.split('window.ENVIRONMENT_ART = ')[1].split(';')[0], object_pairs_hook=unique)
    require(reg == meta['registration'], 'environment registration')
    bridge = json.loads((folder / 'bridge-metadata.json').read_text())
    require(reg['crossing']['rect'] == bridge['drawRectFromCenter'] and
            reg['crossing']['piles'] == [v[:2] for v in bridge['pilesFromCenter'] if v[2] == 'river'],
            'crossing contacts')
    masters = meta['masters']
    prompts = json.loads((folder / 'prompts.json').read_text())
    require(len(masters) == len(prompts) == 8 and set(masters) == {p['file'] for p in prompts}
            == {p.name for p in (folder / 'masters').glob('*.png')}, 'environment master coverage')
    for name, info in masters.items():
        require(info['path'] == 'art/environment/masters/' + name, name)
        data = (ROOT / info['path']).read_bytes()
        require(data[24:26] == bytes([8, {'RGB': 2, 'RGBA': 6}[info['mode']]])
                and list(struct.unpack('>II', data[16:24])) == info['size']
                and len(data) == info['bytes'] and sha256(data).hexdigest() == info['sha256'], name)
    keys = {'river_bed', 'river_ripples', 'bank_light', 'bank_dark', 'river_stones',
            'river_wakes', 'cloud_banks', 'crossing_deck', 'crossing_rail'}
    require(set(meta['assets']) == keys and {v['master'] for v in meta['assets'].values()} == set(masters),
            'environment keys')
    for key, item in meta['assets'].items():
        info = item['runtime']
        require(key not in allowed and info['path'].startswith(('assets/terrain/', 'assets/effects/')), key)
        if key.startswith('crossing_'):
            require(info['size'] == bridge['frame'] and item['master'] == 'bridge.png', key)
        if key in ('river_stones', 'river_wakes', 'cloud_banks'):
            require(all(size % 2 == 0 for size in info['size']), key + ' atlas')
        allowed[key] = info
    return len(keys)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', action='store_true', help='requires original Git history')
    args = parser.parse_args()
    with (ROOT / 'assets/inventory.tsv').open(encoding='utf8') as f:
        rows = list(csv.DictReader(f, delimiter='\t'))
    registry = (ROOT / 'assets_data.js').read_text(encoding='utf8')
    urls = json.loads(registry.split('window.ASSET_DATA = ')[1].split(';')[0],
                      object_pairs_hook=unique)
    manifest = json.loads((ROOT / 'art/manifest.json').read_text(encoding='utf8'), object_pairs_hook=unique)
    art = manifest['artwork']
    require(manifest['base'] == UNPACK, 'art baseline')
    regs = json.loads(registry.split('window.ART_REGISTRATION = ')[1].split(';')[0], object_pairs_hook=unique)
    require(regs == {k: v['registration'] for k, v in art.items()}, 'registration mismatch')
    # Only the listed buildings, their shadows and the four forest sprites may change.
    allowed = {}
    masters = set()
    for key, info in art.items():
        png = info['runtime']
        path = png['path']
        require(path in ('assets/buildings/' + key + '.png', 'assets/terrain/forest/' + key + '.png'), path)
        allowed[key] = png
        if 'aliasOf' in info:
            require(art[info['aliasOf']]['runtime']['sha256'] == png['sha256'], key)
            continue
        master = info['master']
        name = master['path']
        require(name == 'art/masters/' + key + '.png', name)
        data = (ROOT / name).read_bytes()
        require(data[24:26] == bytes([8, 6]) and list(struct.unpack('>II', data[16:24])) == master['size']
                and len(data) == master['bytes'] and sha256(data).hexdigest() == master['sha256'], name)
        masters.add(name)
        check_registration(key, info)
        if 'shadow' in info:
            require(info['shadow']['path'] == 'assets/buildings/shadows/' + key + '_shadow.png', key)
            allowed[key + '_shadow'] = info['shadow']
    require(masters == {p.relative_to(ROOT).as_posix() for p in (ROOT / 'art/masters').rglob('*.png')},
            'master coverage')
    added = environment(registry, allowed)
    if args.baseline:
        # Limit the new render pass to the surveyed buildings, their contact
        # shadows, one thumbnail alias and the original shed's shadow.
        rebuilt = set("""
            house_forester_v2 house_forester_lvl2 house_workers_v2 tenement
            carpenter_lvl1 carpenter_lvl2 storage_lvl2 storage_lvl3 storage_lvl4
            water_mill loading_lvl3 stone_market steam_nursery boiler steam_mill pulp_mill
        """.split())
        retired = rebuilt | {k + '_shadow' for k in rebuilt} | {'storage_lvl1_shadow', 'carpenter'}
        previous = original('assets/inventory.tsv', PREVIOUS).decode().splitlines()
        current = (ROOT / 'assets/inventory.tsv').read_text().splitlines()
        require(len(current) == len(previous), 'registry length')
        for i, line in enumerate(previous):
            fields = line.split('\t')
            if fields[0] in retired and fields[-1] != 'superseded':
                now = current[i].split('\t')
                require(fields[:3] == now[:3] and fields[7:9] == now[7:9]
                        and fields[-1] == now[-1], 'inventory identity ' + fields[0])
            else:
                require(line == current[i], 'inventory row ' + fields[0])
        reference = json.loads(original('art/manifest.json', PREVIOUS))['artwork']
        require(set(reference) == set(art), 'artwork keys')
        for key, item in reference.items():
            editable = {'master', 'runtime', 'sourceRectInRuntime', 'groundContacts', 'entry',
                        'visibleWorld', 'registration', 'shadow'} if key in retired else set()
            if key == 'storage_lvl1':
                editable = {'shadow'}
            if key in rebuilt:
                require(art[key]['master']['size'] == [2048, 2048], 'native render ' + key)
            require(item.keys() == art[key].keys() and
                    all(item[k] == art[key][k] for k in item.keys() - editable), 'artwork ' + key)
        for name in ('js/main.js', 'js/config.js', 'js/assets.js'):
            expected_file = original(name, PREVIOUS)
            actual_file = (ROOT / name).read_bytes()
            if name == 'js/main.js':
                # Only the click helper and the ground selection pass can differ.
                def omit_pick(data):
                    return (data[:data.index(b'  function pickWorkerAt(')] +
                            data[data.index(b'  function onWorkerClick('):])
                selection = expected_file.index('  // Подсветка выбранного здания'.encode())
                expected_file = expected_file[:selection] + expected_file[expected_file.index(b'  // ======', selection):]
                expected_file = expected_file.replace(b'    drawSelection();\n', b'').replace(
                    b'    r.draw(simLast, wallNow);', b'    r.selectedBuilding = selected;\n    r.draw(simLast, wallNow);')
                expected_file, actual_file = omit_pick(expected_file), omit_pick(actual_file)
            require(expected_file == actual_file, name)
        source = original('assets_data.js').decode()
        records = re.findall(r'"(\w+)"\s*:\s*"(data:image/[^"]+)"', source)
        unpack = list(csv.DictReader(original('assets/inventory.tsv', UNPACK).decode().splitlines(), delimiter='\t'))
        require(len(records) == source.count('data:image') == len(unpack) == 201, 'source count')
        # Verify all original data URIs against the untouched migration inventory, including duplicates.
        for (key, uri), ref, now in zip(records, unpack, rows):
            decoded = base64.b64decode(uri.split(',')[1], validate=True)
            require(uri.startswith('data:image/png;base64,') and sha256(decoded).hexdigest() == ref['sha256']
                    and key == ref['key'] == now['key'] and ref['path'] == now['path'], key)
            if key not in allowed or ref['consumer'] == 'superseded':
                require(ref == now, 'unrelated change ' + ref['path'])
        for row in rows[len(unpack):]:
            require(row['key'] in allowed, 'unexpected new asset ' + row['key'])
        require(source.split('window.GRASS_ANCHORS=')[1].split(';')[0] ==
                registry.split('window.GRASS_ANCHORS=')[1].split(';')[0], 'anchors')
        for name in ('js/icons_data.js', 'css/fonts.css', 'js/cloud.js', 'js/mapgen.js', 'js/logistics.js', 'js/fog.js',
                     'js/rng.js', 'js/ui.js', 'js/windows/defs.js'):
            require(original(name) == (ROOT / name).read_bytes(), name)

    expected = {}
    seen = Counter()
    paths = set()
    total = 0
    for row in rows:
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
        if key in allowed and row['consumer'] != 'superseded':
            info = allowed[key]
            require(info['sha256'] == digest and info['path'] == path and info['bytes'] == len(data)
                    and info['size'] == [int(row['width']), int(row['height'])]
                    and info['alpha'] == [int(row['alpha_min']), int(row['alpha_max'])], key)
        if row['consumer'] != 'superseded':
            require(key not in expected, key)
            expected[key] = path + '?v=' + digest[:12]
        total += len(data)
    require(urls == expected and list(urls) == list(seen), 'key order or URL')
    require(set(allowed) <= set(urls), 'unregistered art')
    require(len(rows) == 223 + added and len(urls) == 217 + added and len(masters) == 33, 'art counts')
    if args.baseline:
        require(list(urls)[:195] == list(dict(records)), 'original key order')
    thumbs = json.loads((ROOT / 'assets/ui/thumbs.json').read_text(), object_pairs_hook=unique)
    require(set(thumbs) == {p.name for p in (ROOT / 'assets/buildings').glob('*.png')},
            'building thumbnail coverage')
    for name, digest in thumbs.items():
        path = 'assets/ui/thumbs/' + name
        require(sha256((ROOT / path).read_bytes()).hexdigest() == digest, path)
        require(art[Path(name).stem]['thumbnail'] == path, 'thumbnail manifest ' + name)
        paths.add(path)
    require(paths == {p.relative_to(ROOT).as_posix() for p in (ROOT / 'assets').rglob('*.png')},
            'unexpected or missing PNG')
    print(f'OK: {len(rows)} registry PNGs ({total} bytes), {len(urls)} keys, {len(masters)} building/forest masters, 8 environment masters, {len(thumbs)} local thumbnails')


if __name__ == '__main__':
    main()
