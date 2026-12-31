// Генерация данных карты (без рендера). Результат — чистая структура данных.
TE.generateMap = function (cfg) {
  const { width: W, height: H } = cfg.map, T = TE.TERRAIN, O = TE.OBJ, rnd = TE.makeRng(cfg.seed);
  const tiles = [];
  // Река: гладкая диагональная лента вдоль оси X сетки (на экране — сверху-слева вниз-вправо).
  const riverY = TE.riverY = x => H * 0.5 + Math.sin(x * 0.13) * 3 + Math.sin(x * 0.05 + 1) * 2.5;
  TE.RIVER_HALF = 1.9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dist = (y + 0.5) - riverY(x + 0.5); const n = TE.noise2(x / 6, y / 6, cfg.seed), n2 = TE.noise2(x / 3, y / 3, cfg.seed + 7);
    let terrain, side = dist < 0 ? 'north' : 'south';
    if (Math.abs(dist) < TE.RIVER_HALF) terrain = T.WATER; else if (Math.abs(dist) < TE.RIVER_HALF + 0.9) terrain = T.SHORE;
    else if (side === 'south') terrain = n > 0.35 ? T.FOREST_FLOOR : T.MEADOW;
    else terrain = n < 0.3 ? T.DRY : (n2 > 0.6 ? T.MEADOW : T.GRASS);
    // Уменьшенное смещение дерева внутри клетки, а у берега реки — без смещения к обрыву
    const nearBank = Math.abs(dist) < TE.RIVER_HALF + 2.1;
    const ox = nearBank ? 0 : (TE.hash2(x, y, 31) - 0.5) * 26;
    const oy = nearBank ? 0 : (TE.hash2(x, y, 57) - 0.5) * 12;
    const t = { x, y, terrain, side, variant: Math.floor(TE.hash2(x, y, 99) * 1000), obj: O.NONE, growT: 0, wasRare: false, ox, oy };
    if (terrain !== T.WATER && terrain !== T.SHORE) {
      const r = rnd();
      if (side === 'south') { const dens = terrain === T.FOREST_FLOOR ? 0.16 + n2 * 0.22 : 0.05; if (r < dens) t.obj = O.TREE; else if (r > 0.988) { t.obj = O.RARE_TREE; t.wasRare = true; } }
      // север: зона цехов/посёлка (GDD 2.1) — без леса. Каменная гряда (MEGA_RES при r < 0.006) убрана 2026-11-29;
      // rnd() по-прежнему расходуется, поэтому остальная карта генерируется так же.
    }
    if (terrain === T.WATER && rnd() < 0.05) t.obj = O.RAPIDS;
    tiles.push(t);
  }
  const map = { W, H, tiles, buildings: [], at(x, y) { return x >= 0 && y >= 0 && x < W && y < H ? tiles[y * W + x] : null; } };
  // Стартовая зона: чистим 8×8 и ставим Хижину лесника в центре
  const s = cfg.start, c = cfg.map.chunk, sx = s.chunkX * c, sy = s.chunkY * c, sz = s.chunks * c;
  for (let y = sy; y < sy + sz; y++) for (let x = sx; x < sx + sz; x++) { const t = map.at(x, y); t.obj = O.NONE; }
  TE.placeBuilding(map, 'forester_hut', sx + 3, sy + 3);
  // Каменной гряды больше нет (2026-11-29): гарантированный камень у старта (28, 13) не ставится, клетка — обычная трава
  // Деревянный мост от стартовой зоны на южный (лесной) берег
  const bx = cfg.bridge.x, ry = TE.riverY(bx + 1);
  map.bridge = { x: bx, w: 2, y0: ry - TE.RIVER_HALF - 1.2, y1: ry + TE.RIVER_HALF + 1.2 };
  for (let y = Math.floor(map.bridge.y0); y <= Math.floor(map.bridge.y1); y++) for (let x = bx; x < bx + 2; x++) { const t = map.at(x, y); if (t) { t.obj = O.BRIDGE; } }
  // Гарантируем пороги рядом с мостом в открытой зоне, чтобы игрок видел и мог использовать бонус «Пороги +20%»
  const rapidTile = map.at(bx - 2, Math.round(TE.riverY(bx - 2)));
  if (rapidTile && rapidTile.terrain === T.WATER) rapidTile.obj = O.RAPIDS;
  // Роща у моста на южном берегу в уже открытых чанках — иначе на старте только ~4 дерева и шаг «20 брёвен» софтлочится
  const grove = [
    [32, 25], [33, 25], [34, 25], [35, 25],
    [31, 26], [32, 26], [33, 26], [34, 26], [35, 26],
    [31, 27], [32, 27], [33, 27], [34, 27], [35, 27],
    [32, 28], [33, 28], [34, 28], [35, 28],
    [33, 29], [34, 29], [35, 29],
  ];
  for (const [gx, gy] of grove) {
    const t = map.at(gx, gy);
    if (!t) continue;
    if (t.terrain === T.WATER || t.obj === O.BRIDGE || t.obj === O.BUILDING || t.obj === O.RAPIDS) continue;
    if (t.terrain === T.SHORE) t.terrain = T.FOREST_FLOOR;
    t.obj = O.TREE;
    t.ox = 0; t.oy = 0;   // у берега без джиттера, чтобы не свисали над водой
  }
  for (const t of tiles) if (t.obj === O.MEGA_RES) t.obj = O.NONE;   // страховка: клеток гряды на карте не бывает
  // Clear after generation so the seeded stream and all other sites stay identical.
  TE.clearPierRapid(map);
  return map;
};

TE.hasNearbyRapids = function (map, x, y, w, h) {
  for (let j = -2; j <= h + 1; j++) for (let i = -2; i <= w + 1; i++) {
    if (map.at(x + i, y + j)?.obj === TE.OBJ.RAPIDS) return true;
  }
  return false;
};

// One former rapid at the front pier. A saved mill can occupy the tile itself.
// Check other rapids on the bare river, before buildings obscured their cells.
TE.clearPierRapid = function (map, base = map) {
  const x = 35, y = 20, tile = map.at(x, y);
  if (tile?.obj === TE.OBJ.RAPIDS) tile.obj = TE.OBJ.NONE;
  for (const b of map.buildings) {
    if (b.type !== 'water_mill' || !b.nearRapids) continue;
    if (x < b.x - 2 || x > b.x + b.w + 1 || y < b.y - 2 || y > b.y + b.h + 1) continue;
    if (!TE.hasNearbyRapids(base, b.x, b.y, b.w, b.h)) {
      b.nearRapids = false;
      b.progressBonus = 0;
    }
  }
};

TE.canPlaceBuilding = function (map, fog, type, x, y) {
  const def = TE.BUILDINGS[type]; if (!def) return { ok: false, reason: 'Неизвестная постройка' };
  const [w, h] = def.size, T = TE.TERRAIN, O = TE.OBJ;
  if (def.isRoad) {
    const t = map.at(x, y);
    if (!t || fog.get(x, y) !== 2) return { ok: false, reason: 'Клетка должна быть в открытой зоне' };
    if (t.terrain === T.WATER || t.obj === O.BUILDING || t.obj === O.BRIDGE || t.obj === O.MEGA_RES) return { ok: false, reason: 'Клетка занята' };
    if (t.obj === O.TREE || t.obj === O.RARE_TREE || t.obj === O.STUMP) return { ok: false, reason: 'Нельзя класть дорогу поверх деревьев' };
    if (t.side === 'south') return { ok: false, reason: 'Нельзя класть дорогу в лесной зоне: там рабочие ходят свободно' };
    if (type === 'rail') return t.obj === O.ROAD_RAIL ? { ok: false, reason: 'Здесь уже рельсы' } : { ok: true };
    if (t.obj === O.ROAD_RAIL) return { ok: false, reason: 'Здесь рельсы: дорогу кладут рядом' };
    if (type === 'stone_road' && t.obj === O.ROAD_STONE) return { ok: false, reason: 'Здесь уже каменная мостовая' };
    if (type === 'road' && (TE.isRoadObj(t.obj))) return { ok: false, reason: 'Здесь уже есть дорога' };
    return { ok: true };
  }
  let hasWaterOrShore = false, hasNorthTile = false, nearRapids = false, nearStone = false;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const t = map.at(x + i, y + j);
    if (!t || fog.get(x + i, y + j) !== 2) return { ok: false, reason: 'Зона должна быть полностью открыта от тумана' };
    if (t.obj === O.BUILDING || t.obj === O.BRIDGE || t.obj === O.MEGA_RES) return { ok: false, reason: 'Место занято другой постройкой, мостом или скалой' };
    if (t.obj === O.TREE || t.obj === O.RARE_TREE || t.obj === O.STUMP) return { ok: false, reason: 'Нельзя строить в лесной зоне!' };
    // B-1 (2026-11-30): здание на дорогу не ставится — раньше оно молча стирало клетки и рвало сеть до моста
    if (TE.isRoadObj(t.obj)) return { ok: false, reason: 'Здесь дорога: ставь здание рядом, не на неё' };
    // Здания можно ставить строго справа от реки (северный берег, side === 'north')
    if (def.needsWater) {
      if (t.side === 'north') hasNorthTile = true;
      if (t.side === 'south' && t.terrain !== T.WATER) {
        return { ok: false, reason: 'Здания можно ставить строго справа от реки (не в лесной зоне)!' };
      }
      if (t.terrain === T.WATER || t.terrain === T.SHORE) hasWaterOrShore = true;
    } else {
      if (t.side !== 'north') {
        return { ok: false, reason: 'Здания можно ставить строго справа от реки (не в лесной зоне)!' };
      }
      if (t.terrain === T.WATER) return { ok: false, reason: 'Нельзя строить на воде' };
    }
  }
  if (def.needsWater && !hasNorthTile) return { ok: false, reason: 'Ставь лесопилку на правом берегу реки (не со стороны леса)!' };
  if (def.needsWater && !hasWaterOrShore) return { ok: false, reason: 'Водяная лесопилка должна касаться русла или берега реки!' };
  if (def.needsWater) nearRapids = TE.hasNearbyRapids(map, x, y, w, h);
  if (type === 'stone_market') {
    for (let j = -2; j <= h + 1; j++) for (let i = -2; i <= w + 1; i++) {
      const nt = map.at(x + i, y + j);
      if (nt && nt.obj === O.MEGA_RES) nearStone = true;
    }
  }
  return { ok: true, nearRapids, nearStone };
};

TE.placeBuilding = function (map, type, x, y, nearRapids = false, nearStone = false) {
  const def = TE.BUILDINGS[type], [w, h] = def.size;
  if (def.isRoad) {
    const t = map.at(x, y);
    t.obj = type === 'stone_road' ? TE.OBJ.ROAD_STONE : type === 'rail' ? TE.OBJ.ROAD_RAIL : TE.OBJ.ROAD_DIRT;
    return { type, x, y, w: 1, h: 1, def };
  }
  const b = { type, x, y, w, h, def, nearRapids: !!nearRapids, nearStone: !!nearStone, level: 1 };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const t = map.at(x + i, y + j); t.obj = TE.OBJ.BUILDING; t.building = b; }
  map.buildings.push(b); return b;
};
