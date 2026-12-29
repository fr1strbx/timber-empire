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
