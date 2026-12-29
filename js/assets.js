// Относительные URL из assets_data.js. Как и раньше, ждём и загрузки, и ошибки.
TE.loadAssets = function () {
  const imgs = {}; const keys = Object.keys(window.ASSET_DATA || {});
  return Promise.all(keys.map(k => new Promise(res => { const im = new Image(); im.onload = () => res(); im.onerror = () => res(); im.src = ASSET_DATA[k]; im.teKey = k; imgs[k] = im; }))).then(() => {
    // Новая хижина лесника (2026-11-29): подменяет house_forester везде (карта, карточка, окно). Старая — imgs.house_forester_old.
    const v2 = imgs.house_forester_v2; if (TE.HUT_V2 && v2 && v2.naturalWidth) { imgs.house_forester_old = imgs.house_forester; imgs.house_forester = v2; }
    const w2 = imgs.house_workers_v2; if (TE.WORKERS_V2 && w2 && w2.naturalWidth) { imgs.house_workers_old = imgs.house_workers; imgs.house_workers = w2; }
    if (!imgs.house_workers_old) imgs.house_workers_old = imgs.house_workers;   // В том числе для старых сохранений с хижиной 2×2
    // Если отдельный PNG промзоны не загрузился, остаётся предыдущая подстановка Эпохи 1.
    const fallback = {
      tenement: 'house_workers_old', boiler: 'stone_market', steam_mill: 'water_mill', steam_nursery: 'nursery_lvl1',
      pulp_mill: 'carpenter_lvl1', rail_station: 'loading_lvl1', repair_depot: 'carpenter_lvl1', water_tower: 'storage_lvl1'
    };
    for (const [key, old] of Object.entries(fallback)) {
      if (!imgs[key]?.naturalWidth) imgs[key] = imgs[old];
    }
    return imgs; });
};
// Подбор варианта травы по типу местности: [индекс в листе 4×4 (слева-направо, сверху-вниз), вес]
TE.GRASS_SETS = {
  0: [[0, 6], [9, 5], [11, 3], [2, 2], [15, 1], [5, 1], [13, 2]],   // обычная трава (+цветы, грибы)
  1: [[0, 3], [13, 3], [8, 2], [2, 2], [5, 2], [11, 2], [1, 1], [4, 1]], // луг
  2: [[8, 4], [13, 4], [6, 2], [12, 2], [0, 2], [10, 1]],          // лесная подстилка
  3: [[7, 5], [0, 2], [10, 1]],                                    // сухая трава
  5: [[9, 3], [0, 3], [10, 1]],                                    // берег
};
// Новая трава grass2_XX (2026-11-29). Вернуть старую: TE.GRASS_V2 = false здесь или открыть index.html?grass=old
TE.GRASS_V2 = !/[?&]grass=old/.test(location.search);
// Новая хижина лесника house_forester_v2 (2026-11-29). Вернуть старую: TE.HUT_V2 = false здесь или открыть index.html?hut=old
TE.HUT_V2 = !/[?&]hut=old/.test(location.search);
// Новая хижина рабочих house_workers_v2 (2026-11-29). Вернуть старую: ?workers=old (или ?hut=old — обе хижины сразу), либо TE.WORKERS_V2 = false здесь
TE.WORKERS_V2 = TE.HUT_V2 && !/[?&]workers=old/.test(location.search);
// Двор под зданиями (2026-11-29): по умолчанию без земляной площадки, с контактной тенью из силуэта; ?yard=old — старый двор.
TE.YARD_V2 = !/[?&]yard=old/.test(location.search);
// Подписи с названием и уровнем под зданиями на карте (2026-11-29): по умолчанию скрыты; ?labels=1 — показать.
TE.SHOW_BUILDING_LABELS = /[?&]labels=1/.test(location.search);
TE.pickGrass = function (t) { const set = TE.GRASS_SETS[t.terrain] || TE.GRASS_SETS[0]; let sum = 0; for (const [, w] of set) sum += w;
  let r = TE.hash2(t.x, t.y, 4242) * sum; for (const [i, w] of set) { if ((r -= w) < 0) return 'grass_' + String(i).padStart(2, '0'); } return 'grass_00'; };
// Новые рабочие v2 (2026-11-29): кадры assets/workers_v2 (ходьба, бревно на плече, рубка, ожидание, 4 стороны с зеркалом). Вернуть старых: ?workers_anim=old или TE.WORKER_V2 = false
TE.WORKER_V2 = !/[?&]workers_anim=old/.test(location.search);
// Диагональные кадры ходьбы/бревна worker2_<walk|carry>_<sw|nw>_N (t69u, 2026-12-06): тело и взгляд по оси дороги/моста. Вернуть старые front/back: ?workers_dirs=old
TE.WORKER_DIRS = !/[?&]workers_dirs=old/.test(location.search);
