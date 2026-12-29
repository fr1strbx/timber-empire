// Run with node tools/check_isometry.js. No DOM, real accounts or network.
'use strict';
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['config', 'rng', 'mapgen', 'logistics', 'render']) require('../js/' + name + '.js');
const cfg = TE.CONFIG, fog = { get: () => 2 };
assert.deepEqual([cfg.seed, cfg.map.width, cfg.map.height, cfg.tile.w, cfg.tile.h], [1337, 48, 48, 128, 64]);
const r = Object.assign(Object.create(TE.Renderer.prototype), {
  TW: cfg.tile.w, TH: cfg.tile.h, canvas: { width: 1401, height: 849 }, cam: { x: 335.1, y: 1217.79 }
});
const point = (x, y) => {
  const p = r.toScreen(x, y);
  return [(p.x - r.cam.x) * r.cam.zoom + r.canvas.width / 2, (p.y - r.cam.y) * r.cam.zoom + r.canvas.height / 2];
};
const sizes = new Set(Object.values(TE.BUILDINGS).map(b => b.size.join('x')));
let hits = 0;
for (const zoom of [.3, .37, .6, 1, 1.25, 1.6]) {
  r.cam.zoom = zoom;
  for (let x = 0; x <= 48; x++) for (let y = 0; y <= 48; y++) {
    for (const [dx, dy] of [[0,0], [.5,.5], [-1e-6,.5], [1e-6,.5], [.5,-1e-6], [.5,1e-6]]) {
      const pos = point(x + dx, y + dy), a = r.gridPoint(...pos);
      assert(Math.abs(a.x - x - dx) < 1e-10 && Math.abs(a.y - y - dy) < 1e-10);
      assert.deepEqual(r.toTile(...pos), { x: Math.floor(x + dx), y: Math.floor(y + dy) });
      hits++;
    }
    for (const key of sizes) {
      const [w, h] = key.split('x').map(Number);
      if (x + w > 48 || y + h > 48) continue;
      const f = r.footprint(x, y, w, h);
      assert.equal(f.span, 64 * (w + h));
      assert.equal(f.B.x - f.cx, 32 * (w - h));
      assert.equal(f.B.y - f.T.y, 32 * (w + h));
      assert.equal((f.R.x - f.T.x) * (f.L.y - f.T.y) - (f.R.y - f.T.y) * (f.L.x - f.T.x), 4096 * w * h);
      assert.deepEqual(r.toTile(...point(x + w / 2, y + h / 2), w, h), { x, y });
    }
  }
}
let lots = 0;
for (const [type, def] of Object.entries(TE.BUILDINGS)) {
  if (def.isRoad) continue;
  const map = TE.generateMap(cfg), [w,h] = def.size;
  const [x,y] = def.needsWater ? [30,19] : [5,6];
  assert(TE.canPlaceBuilding(map, fog, type, x, y).ok, type);
  assert(!TE.canPlaceBuilding(map, fog, type, 49 - w, 0).ok);
  if (def.needsWater) assert(!TE.canPlaceBuilding(map, fog, type, 5, 6).ok);
  const b = TE.placeBuilding(map, type, x, y);
  const occupied = map.tiles.filter(t => t.building === b);
  assert.equal(occupied.length, w * h);
  for (const t of occupied) {
    assert(t.x >= x && t.x < x+w && t.y >= y && t.y < y+h);
    assert(!TE.canPlaceBuilding(map, fog, 'road', t.x, t.y).ok);
  }
  const doors = TE.Logistics.neighborsOf(b);
  assert.equal(doors.length, 2 * (w + h));
  const road = doors.find(p => TE.canPlaceBuilding(map, fog, 'road', p.x, p.y).ok);
  TE.placeBuilding(map, 'road', road.x, road.y);
  assert.deepEqual(TE.Logistics.roadTouches(map, b), [road]);
  lots++;
}
// A long lot can end on a later diagonal than a smaller building along its right edge.
const tile = (x, y, w, h) => ({ x: x+w-1, y: y+h-1, obj: TE.OBJ.BUILDING, building: {x,y,w,h} });
const wide = tile(0, 1, 2, 4), near = tile(2, 0, 2, 2);
assert.deepEqual(r.depthOrder([near, wide]), [wide, near]);
console.log('OK', hits, 'boundary/round-trip tests,', lots, 'building types,', [...sizes].join(', '));

// Exercise the real asynchronous alias and fallback code without an HTTP server.
// PNG pixel decoding is tested separately in the browser.
const fs = require('node:fs'), path = require('node:path');
global.location = { search: '' };
require('../assets_data.js');
require('../js/assets.js');
const manifest = require('../art/manifest.json').artwork;
const broken = new Set();
const dimensions = new Map();
global.Image = class {
  set src(url) {
    const file = url.split('?')[0];
    if (broken.has(path.basename(file, '.png'))) {
      this.width = this.naturalWidth = this.height = this.naturalHeight = 0;
      return queueMicrotask(this.onerror);
    }
    if (!dimensions.has(file)) {
      const png = fs.readFileSync(path.join(__dirname, '..', file));
      dimensions.set(file, [png.readUInt32BE(16), png.readUInt32BE(20)]);
    }
    [this.width, this.height] = dimensions.get(file);
    this.naturalWidth = this.width;
    this.naturalHeight = this.height;
    queueMicrotask(this.onload);
  }
};
const building = (type, level = 1) => {
  const def = TE.BUILDINGS[type], [w, h] = def.size;
  return { type, def, w, h, x: 4, y: 5, level };
};
async function verifyArt() {
  r.imgs = await TE.loadAssets();
  // Test the same root in all seven scale variants, including a rare oak on a spruce tile.
  const trees = TE.generateMap(cfg).tiles.filter(t => t.obj === TE.OBJ.TREE);
  const oak = trees.find(t => TE.hash2(t.x, t.y, 777) < 0.3);
  const spruce = trees.find(t => TE.hash2(t.x, t.y, 777) >= 0.3);
  for (const [tile, key] of [[oak, 'tree_oak'], [spruce, 'tree_spruce'], [{...spruce, obj: TE.OBJ.RARE_TREE}, 'tree_oak']]) {
    const a = manifest[key].registration;
    const p = r.toScreen(tile.x, tile.y);
    for (let variant = 0; variant < 7; variant++) {
      const rect = r.treeSpriteRect({...tile, variant});
      assert.equal(rect.img.teKey, key);
      assert(Math.abs((rect.x + a.ax * rect.w) - (p.x + (tile.ox || 0))) < 1e-8);
      assert(Math.abs((rect.y + a.ay * rect.h) - (p.y + 32 + (tile.oy || 0))) < 1e-8);
      assert.equal(rect.crown, (key === 'tree_oak' ? 98 : 72) * (0.84 + variant / 22));
    }
  }
  for (const [key, info] of Object.entries(manifest)) {
    if (info.aliasOf || info.type === 'forest' || info.status === 'legacy flag') continue;
    const b = building(info.type, info.level), rect = r.buildingSpriteRect(b);
    assert.equal(rect.img.teKey, key, 'correct sprite for ' + key);
    assert.equal(r.buildingShadow(b).teKey, key + '_shadow');
    assert.deepEqual([b.w, b.h], info.logicalFootprint);
    const front = r.footprint(b.x, b.y, b.w, b.h).B;
    assert(Math.abs(rect.x + rect.w * info.registration.ax - front.x) < 1e-8);
    assert(Math.abs(rect.y + rect.h * info.registration.ay - front.y) < 1e-8);
    assert(Math.abs(rect.w / rect.h - rect.img.width / rect.img.height) < 1e-8);
  }
  const home = building('workers_hut');
  // Measure the painted stair in the real drawing rectangle, including any inset on a longer lot.
  const checkStep = (b, entry, dx, dy, tolerance) => {
    const rect = r.buildingSpriteRect(b), item = manifest[rect.img.teKey];
    const [left, top, w, h] = item.sourceRectInRuntime;
    const [x, y] = item[entry], [mw, mh] = item.master.size;
    const sx = rect.x + (left + x * w / mw) * rect.w / rect.img.width;
    const sy = rect.y + (top + y * h / mh) * rect.h / rect.img.height;
    const target = r.toScreen(b.x + dx, b.y + dy);
    assert(Math.hypot(sx - target.x, sy - target.y) < tolerance, rect.img.teKey + ' ' + entry);
  };
  checkStep(home, 'entry', 2, 1.45, 5);
  checkStep(building('tenement'), 'entry', 1, 1.8, 0.01);
  const classic = {...home, h: 2};
  assert.equal(r.buildingSpriteRect(classic).img.teKey, 'house_workers');
  checkStep(classic, 'entry', 1, 1.8, 3);
  TE.HUT_V2 = TE.WORKERS_V2 = false;
  r.imgs = await TE.loadAssets();
  assert.equal(r.buildingSpriteRect(home).img.teKey, 'house_workers');
  checkStep(home, 'sideEntry', 2, 1.45, 3);
  assert.equal(r.buildingSpriteRect(building('forester_hut')).img.teKey, 'house_forester');
  TE.HUT_V2 = TE.WORKERS_V2 = true;
  for (const key of ['storage_lvl4', 'house_workers_v2', 'house_forester_lvl2', ...Object.keys(TE.ERAS[2].buildings)])
    broken.add(key);
  r.imgs = await TE.loadAssets();
  assert.equal(r.buildingSpriteRect(home).img.teKey, 'house_workers');
  assert.equal(r.buildingSpriteRect(building('storage', 4)).img.teKey, 'storage_lvl3');
  assert.equal(r.buildingSpriteRect(building('forester_hut', 2)).img.teKey, 'house_forester_v2');
  for (const type of Object.keys(TE.ERAS[2].buildings)) {
    if (TE.BUILDINGS[type].isRoad) continue;
    const rect = r.buildingSpriteRect(building(type));
    assert(rect && rect.img.naturalWidth && !broken.has(rect.img.teKey), type);
  }
  console.log('OK registrations, 21 forest variants, level selection, legacy homes and simulated image load failures');
}
verifyArt().catch(e => { console.error(e); process.exitCode = 1; });
