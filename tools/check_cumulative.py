"""Verify the reviewed union of the two release lines without needing branch names.

Run against the integration checkout before or after the merge. For later art
changes, update the corresponding source and its regression inventory together.
"""
from hashlib import sha256
from pathlib import Path
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
V4 = '0ac9bd948fc9e8c86fc417923a2142bbca204ce7'
V5 = '67dd1c1c875910defcfc93695589c673fa50248f'
LIVE = '51440c0b9cc0da3770033728d80e014284cd642c'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def verify(rev, *paths, revised=()):
    files = git('ls-tree', '-r', '--name-only', '-z', rev, '--', *paths).split(b'\0')[:-1]
    if not files:
        raise SystemExit('Missing reference ' + rev)
    names = [name.decode() for name in files]
    refs = [line.split()[2] for line in git('ls-tree', '-r', '-z', rev, '--', *paths).split(b'\0')[:-1]]
    current = git('hash-object', '--', *names).splitlines()
    changes = {name for name, a, b in zip(names, refs, current) if a != b}
    if changes != set(revised):
        raise SystemExit('Unexpected source differences: ' + str(changes.symmetric_difference(revised)))
    print(rev[:7], 'identical source blobs:', len(names)-len(changes))
    return set(names) - changes


# V4 art, metadata and atmospheric geometry. Later road and gameplay changes
# in the renderer are pinned separately against the reviewed V5 tree.
verify(V4, 'assets/buildings', 'assets/ui/thumbs', 'assets/ui/thumbs.json',
       'art/cohesion', 'art/manifest.json', 'js/environment.js', 'js/fog-worker.js')
# Only the 58 active frames are replaced. The motion tests cover the
# additional views and mill atlas. Legacy character fallbacks remain pinned.
motion = json.loads((ROOT / 'art/motion-runtime.json').read_text())
old = set(git('ls-tree','-r','--name-only',V5,'--','assets/characters').decode().splitlines())
workers = {info['path'] for info in motion.values()} & old
if len(workers) != 58 or not all(Path(name).name.startswith('worker2_') for name in workers):
    raise SystemExit('Incorrect worker replacements')
art = verify(V5, 'assets', 'art', 'assets_data.js', 'js/render.js', 'js/config.js',
             'js/logistics.js', 'js/windows/widgets.js', 'js/fog.js', 'js/assets.js',
             revised=workers | {'assets/README.md','assets/inventory.tsv','assets_data.js','js/config.js','js/render.js','js/logistics.js'})
# core.js and defs.js now distinguish saved era access from advancement.
# Exercise their actions in check_release.js and verify their versioned URLs below.
if len([n for n in art if re.fullmatch(r'assets/terrain/roads/road_(stone|dirt)_\d\d.png', n)]) != 32:
    raise SystemExit('Expected both road families')
verify(LIVE, 'assets/audio', 'assets/ui/icons', 'assets/ui/guild', 'assets/ui/torvald.png',
       'css', 'js/audio-files.js', 'js/audio-settings.js', 'js/audio.js', 'js/soundscape.js',
       'js/icons_data.js', 'js/ui.js',
       revised={'css/guild.css','css/ui.css','js/audio.js','js/soundscape.js'})
# The tutorial uses the text on the road action. All numerical definitions stay intact.
config = git('show',V5+':js/config.js').decode().replace('«Проложить дорогу»','«Построить дорогу»')
if config != (ROOT/'js/config.js').read_text():
    raise SystemExit('Unexpected balance or scenario change')
verify('a73363e249ad7f9f54a506e680e2920a425dc078','js/cloud.js','backend',revised={'js/cloud.js','backend/README.md'})
# The pier is now ordinary water. Refused building actions keep their window open.
for path, expected in {
    'js/cloud.js': 'a1edfacfb352ac09645f2838fdcd81d5404c31333ceb752f39be31691922cab6',
    'backend/v8/20261231120202_timber_session_v8.sql': '6d3e48d3655e617f4583751d5b295fc4ea64ffa49adcfab39cda45aab1a8bf13',
    'backend/v8/rollback.sql': '55cb0f0a9fe99fd563ad5696e8ac088be0d7a5a46dcf8ac1d5446d4e3bb2a452',
    'js/mapgen.js': 'd07054293e0d4d1193851547fe20a5b6ad390580a278f781022baab8dd451957',
    'js/windows/core.js': '2e5be44ab0bf705c0a314f6c10e2374e1d5a5e56b80cffdb1b2e0126f27a6e12',
}.items():
    if sha256((ROOT/path).read_bytes()).hexdigest() != expected:
        raise SystemExit('Unexpected changes to ' + path)
html = (ROOT / 'index.html').read_text()
if html.count('data-session="rest" src="js/cloud.js?') != 1:
    raise SystemExit('Unexpected session rollout: audit server readiness and the rollout plan first')
for path in git('diff', '--name-only', LIVE, '--', '*.js', '*.css').decode().splitlines():
    if path.startswith('tools/') or path.startswith('art/'):
        continue
    if path == 'js/fog-worker.js':
        if "new Worker('js/fog-worker.js?v=world-cohesion-v4')" not in (ROOT/'js/environment.js').read_text():
            raise SystemExit('Fog worker release mismatch')
        continue
    url = path + '?v=' + sha256((ROOT / path).read_bytes()).hexdigest()[:12]
    if html.count('"' + url + '"') != 1:
        raise SystemExit('Check HTML version for ' + url)

for ref in (LIVE, V5, V4):
    if not any(subprocess.run(['git','merge-base','--is-ancestor',ref,tip],
                              cwd=ROOT, stderr=subprocess.DEVNULL).returncode == 0
               for tip in ('HEAD','MERGE_HEAD')):
        raise SystemExit('Missing ancestry ' + ref)
print('Approved sources, direct cache versions and merge ancestry OK')
