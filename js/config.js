// Данные эпохи 1 по GDD (Timber Empire - Эпоха 1: Ремесло и Торговля) и сценарий обучения с мастером Торвальдом.
window.TE = window.TE || {};
TE.CONFIG = {
  seed: 1337,
  map: { width: 48, height: 48, chunk: 4 },          // 48×48 (12×12 чанков)
  tile: { w: 128, h: 64 },                           // ромбовидная изометрия 2:1
  start: { chunkX: 7, chunkY: 3, chunks: 2 },        // стартовый кластер 8×8 = 2×2 чанка
  bridge: { x: 33 },                                 // деревянный мост у старта
  extraOwnedChunks: [[8, 5], [8, 6], [7, 6], [8, 7]],
  chunkBaseCost: 50, chunkCostGrowth: 1.15,
  startResources: {
    coins: 100,
    logs: 15,                                        // Стартовый запас брёвен от Торвальда на Хижину рабочих (Шаг 1: 30{i:coins}, 15{i:logs})
    beams: 0,
    planks: 0,
    stone: 0,
    saplingsPlanted: 0,
    storageCap: 20,
    workersTotal: 0,                                 // до первой Хижины рабочих артели нет; каждая хижина даёт +2
    era: 1,
    incomeMult: 1,
    dirtRoadCount: 0,
    pavedRoadCount: 0,
    barteredLogs: 0,
    // Эпоха 2 (план разработки, Фаза 0): ресурсы и флаги. chips/sleepers/paper — под лимитом склада, coal/iron — без лимита, как камень.
    chips: 0,
    coal: 0,
    iron: 0,
    paper: 0,
    sleepers: 0,
    hqUpgraded: false,
    steamReady: false,
    railCount: 0, millsRetired: false, e2done: {},
    madePaper: 0, echelons: 0, hoardMega: false,   // Эпоха 2, Фаза 2: выпущено бумаги, отправлено эшелонов, «Копить на Магистраль»  // Эпоха 2, Фаза 1: клетки рельсов, Водяные лесопилки выведены, сданные вехи
    storageLevel: 0,                                 // 0 — склада нет; 1 — 100, 2 — 250, 3 — 600, 4 — 1 200
  },
  stumpRegrowSec: 18,                                // ускоренное отрастание пня 18 с (с Питомником — 6 с)
  rapidsBonus: 0.20,                                 // пороги реки: +20% к скорости распиловки Водяной лесопилки рядом с порогами
  stoneRidgeBonus: 0.20,                             // каменная гряда: Рынок камня рядом с ней даёт +20% камня за бартер
};
TE.TERRAIN = { GRASS: 0, MEADOW: 1, FOREST_FLOOR: 2, DRY: 3, WATER: 4, SHORE: 5 };
TE.OBJ = { NONE: 0, TREE: 1, RARE_TREE: 2, STUMP: 3, RAPIDS: 4, MEGA_RES: 5, BRIDGE: 6, BUILDING: 7, ROAD_DIRT: 8, ROAD_STONE: 9, ROAD_RAIL: 10 };
// Ресурсы, которые держит склад (лимит storageCap на каждый вид). Монеты, камень, уголь и железо — без лимита.
TE.WOOD_KEYS = ['logs', 'beams', 'planks', 'chips', 'sleepers', 'paper'];
// Какая фаза плана Эпохи 2 уже реализована в коде. Здания и технологии с phase выше — в магазине «в разработке».
TE.ERA2_PHASE = 2;
// Клетка — дорога любого вида (грунт, мостовая, рельсы): по ней ходят рабочие и к ней цепляются здания
TE.isRoadObj = (o) => o === TE.OBJ.ROAD_DIRT || o === TE.OBJ.ROAD_STONE || o === TE.OBJ.ROAD_RAIL;
// Пар Эпохи 2 (план, стр. 3): котёл углём — 4 слота, щепой — 2; топливо на 4,8 с = 2 такта по 2,4 с;
// потребитель без слота работает на 20% (1 выпуск из 5 тактов). Радиус теплосети — def.steamRadius Котельной.
TE.STEAM = {
  coalSlots: 4, chipsSlots: 2, coalPerBurn: 1, chipsPerBurn: 2, burnTicks: 2, lowEvery: 5,
  consumers: ['steam_mill', 'steam_nursery', 'pulp_mill'],
  coalBuy: { coins: 25, coal: 10 },   // временная покупка до Фазы 3 (окно Рынка камня / Погрузочного пункта)
};
// Ж/д станция (план, стр. 3): эшелон раз в 7,2 с, с «Паровым краном» — раз в 4,1 с. Цена за штуку × incomeMult.
// batch — партия ручной отгрузки; автоэшелон везёт по одной такой партии каждого ресурса сверх резерва.
TE.STATION = {
  cycleSec: 7.2, craneSec: 4.1,
  batch: { planks: 20, sleepers: 20, paper: 15 },
  price: { planks: 4, sleepers: 7, paper: 12 }, sleeperTreatMult: 2,
  coalImport: { coins: 25, coal: 10 },
};

TE.ERAS = {
  1: {
    name: 'Эпоха 1: Гильдии и Ремесло (XIII–XVI вв.)',
    buildings: {
      forester_hut: {
        name: 'Хижина лесника', category: 'settlement', size: [2, 2], cost: null, sprite: 'house_forester', reveal: 6, maxCount: 1, noDemolish: true,
        desc: 'Штаб поселения и узел дорог, пока нет склада. Рабочих не даёт и сносу не подлежит.'
      },
      workers_hut: {
        name: 'Хижина рабочих', category: 'settlement', size: [2, 3], cost: { coins: 30, logs: 15 }, sprite: 'house_workers', reveal: 4, workersBonus: 2, maxCount: 4,
        desc: 'Жильё артели: +2 рабочих, лимит — 4 хижины. Люди ждут в хижине, пока их не отправят на вырубку. В цех они идут только по дороге.'
      },
      storage: {
        name: 'Склад древесины', category: 'settlement', size: [2, 2], cost: { coins: 22, logs: 8 }, sprite: 'storage', reveal: 4, storageCap: 100, upgradeCap: 250, upgradeCost: { coins: 60, beams: 15, planks: 15 }, maxCount: 1,
        // Уровни склада (ур. 1 — постройка). Ур. 3–4 — «Промышленный склад» Эпохи 2 (план, стр. 1–2).
        levels: [
          null,
          { cap: 100 },
          { cap: 250, cost: { coins: 60, beams: 15, planks: 15 } },
          { cap: 600, cost: { coins: 300, planks: 80, beams: 20 }, era: 2 },
          { cap: 1200, cost: { coins: 900, planks: 150 }, ironCost: 20, era: 2, reqTech: 'narrow_gauge' },   // железо — с Фазы 3 (сноска плана, стр. 2)
        ],
        desc: 'Собирает брёвна с делянки: вместимость 100. Позднее — улучшение до 250. Брёвна принимает только по дороге.'
      },
      carpenter: {
        name: 'Верстак плотника', category: 'production', size: [2, 2], cost: { coins: 20, logs: 10 }, sprite: 'carpenter', reveal: 3, reqTech: 'carpentry', staffSlot: 1, maxCount: 3,
        desc: 'Ставится и без рабочего. Плотник доходит по дороге и тешет брёвна в брус. Снятый плотник не останавливает лесопилку и питомник. Лимит — 3.'
      },
      nursery: {
        name: 'Питомник саженцев', category: 'production', size: [2, 2], cost: { coins: 50, logs: 25, beams: 10 }, sprite: 'nursery', reveal: 5, reqTech: 'forestry', staffSlot: 1, maxCount: 2,
        desc: 'Лесничий доходит по дороге и сажает. Пока он на месте, пни отрастают за 6 с. Плотник на верстаке для этого не нужен. Лимит — 2.'
      },
      water_mill: {
        name: 'Водяная лесопилка', category: 'production', size: [2, 3], cost: { coins: 75, logs: 40, beams: 20 }, sprite: 'water_mill', reveal: 5, reqTech: 'water_wheel', needsWater: true, staffSlot: 1, maxCount: 2,
        desc: 'У реки. Пильщик доходит по дороге и пилит брёвна в доски. Нет брёвен — ждёт сырьё, снятый плотник её не останавливает. У порогов +20%. Лимит — 2.'
      },
      loading: {
        name: 'Погрузочный пункт', category: 'logistics', size: [2, 2], cost: { coins: 35, logs: 20 }, sprite: 'loading', reveal: 4, maxCount: 2,
        desc: 'Работает без клерка: нужна только дорога до склада. Обоз сам вывозит излишки. Лимит — 2 пункта.'
      },
      stone_market: {
        name: 'Рынок камня', category: 'logistics', size: [2, 2], cost: { coins: 60, planks: 40 }, sprite: 'stone_market', reveal: 5, reqTech: 'stone_craft', maxCount: 2,
        desc: 'Работает без приказчика: нужна дорога до склада. Бартер: 25 брёвен → 5 камня. Лимит — 2.'
      },
      road: {
        name: 'Грунтовая дорога', category: 'logistics', size: [1, 1], cost: { coins: 2 }, speedBonus: 0.10, isRoad: true,
        desc: 'Один клик кладёт кратчайшую дорогу от уже лежащей сети. Дровосеки ходят только по ней. Учебные тракты бесплатны, дальше 2 монеты за клетку.'
      },
      stone_road: {
        name: 'Каменная мостовая', category: 'logistics', size: [1, 1], cost: { stone: 1 }, reqTech: 'stone_craft', speedBonus: 0.20, isRoad: true,
        desc: 'Каменная мостовая тракта в Город. Раскрывает туман овалом вдоль пути. Поездка завершает Эпоху 1 и открывает Эпоху 2.'
      },
    },
    // Сниженные, сбалансированные цены технологий и строгая цепочка: Плотницкое дело -> Лесоустройство -> Водяное колесо -> Каменное ремесло
    techs: {
      carpentry: {
        name: 'Плотницкое дело', branch: 'craft', cost: { coins: 25 }, req: [],
        desc: 'Открывает возведение Верстака плотника для производства тёсаного бруса ({i:logs}→{i:beams}).'
      },
      steel_axes: {
        name: 'Стальные топоры', branch: 'craft', cost: { coins: 10 }, req: [],
        desc: 'Оснащает артель стальными топорами: каждое срубленное дровосеком дерево даёт в 2 раза больше брёвен (×2).'
      },
      water_wheel: {
        name: 'Водяное колесо', branch: 'craft', cost: { coins: 80, beams: 20 }, req: ['forestry'],
        desc: 'Требует Лесоустройство и брус. Разблокирует Водяную лесопилку для производства досок.'
      },
      guild_charter: {
        name: 'Гильдейский устав', branch: 'guild', cost: { coins: 35 }, req: ['carpentry'],
        desc: 'Снижает стоимость возведения жилых Хижин рабочих на 20%.'
      },
      forestry: {
        name: 'Лесоустройство', branch: 'guild', cost: { coins: 50, beams: 15 }, req: ['carpentry'],
        desc: 'Обязательная ступень перед Водяным колесом! Открывает Питомник саженцев и профессию Лесничего.'
      },
      wholesale_wagons: {
        name: 'Оптовые обозы', branch: 'trade', cost: { coins: 100, planks: 15 }, req: ['water_wheel'],
        desc: 'Выручка обозов и ручной продажи на Погрузочном пункте ×1,5.'
      },
      stone_craft: {
        name: 'Каменное ремесло', branch: 'trade', cost: { coins: 140, planks: 30 }, req: ['water_wheel'],
        desc: 'Открывает Рынок камня, мощение Каменной мостовой (+20%) и мега-проект «Торговый тракт в Город».'
      },
    },
    megaProject: {
      name: 'Торговый тракт в Город',
      multiplier: 5,
      reqs: {
        storageCap: 250,
        nurseryBuilt: true,
        saplingsPlanted: 5,
        barteredLogs: 250,
        pavedRoadCount: 5,
      },
      desc: 'Финал Эпохи 1 — поездка в Город по каменной мостовой. Сначала склад до 250, питомник с ≥5 саженцами, обмен 250 брёвен и 5 клеток мостовой. Сам выезд обоза и есть переход в Эпоху 2 с доходом ×5.'
    },
  },
  // Эпоха 2 по «Timber Empire - Эпоха 2_ План разработки.pdf». phase — фаза плана, в которой механика оживает.
  // ironCost — железо в цене; включается в Фазе 3 (до неё здания строятся без железа, сноска на стр. 2).
  // sprite — временный спрайт Эпохи 1: своих ассетов у зданий Эпохи 2 пока нет (список — ERA2_PROGRESS.md).
  2: {
    name: 'Эпоха 2: Паровой век и индустриализация (XIX в.)',
    upgrades: {
      forester_hut: { level: 2, name: 'Дом управляющего', sprite: 'house_forester_lvl2', cost: null, coal: 10,
        reveal: [[4, 2], [5, 2], [4, 3], [5, 3], [4, 4], [5, 4], [4, 5]],
        desc: 'Штаб Эпохи 2 на месте Хижины лесника. Открывает ветку «Паровой век», западную промзону и выдаёт 10 угля на первую топку.' },
      stone_market: { level: 2, name: 'Промышленная биржа', cost: { coins: 120, planks: 40, beams: 20 }, phase: 3 },
    },
    buildings: {
      tenement: {
        name: 'Доходный дом', category: 'steam', size: [2, 2], cost: { coins: 150, planks: 50, stone: 10 }, sprite: 'house_workers_old', reveal: 4, workersBonus: 6, maxCount: 4, phase: 1,
        desc: 'Плотная жилая застройка: +6 рабочих. Нужна дорога до Дома управляющего или Склада.'
      },
      boiler: {
        name: 'Угольная котельная', category: 'steam', size: [2, 2], cost: { coins: 300, planks: 80, stone: 15 }, ironCost: 10, sprite: 'stone_market', reveal: 4, reqTech: 'steam_cylinder', staffSlot: 1, maxCount: 3, steamRadius: 10, phase: 1,
        desc: 'Кочегар топит щепой (пар на 2 цеха) или углём (на 4 цеха). Теплосеть — радиус 10 клеток.'
      },
      steam_mill: {
        name: 'Паровая пилорама', category: 'steam', size: [3, 3], cost: { coins: 500, planks: 150, beams: 20 }, ironCost: 15, sprite: 'water_mill', reveal: 5, reqTech: 'steam_cylinder', staffSlot: 2, maxCount: 2, phase: 1,
        recipe: { in: { logs: 3 }, out: { planks: 5, chips: 2 } },
        recipeSleepers: { in: { logs: 3 }, out: { sleepers: 3, chips: 2 } },   // режим «Шпалы» после «Шпалопропитки»
        desc: 'Пильщик и оператор: 3 бревна → 5 досок + 2 щепы. Первая пилорама выводит все Водяные лесопилки. Без пара — 20%.'
      },
      steam_nursery: {
        name: 'Паровой питомник', category: 'steam', size: [2, 2], cost: { coins: 400, planks: 100, beams: 15 }, ironCost: 5, sprite: 'nursery', reveal: 5, staffSlot: 1, maxCount: 2, phase: 1, regrowSec: 2,
        desc: 'Отапливаемая теплица в радиусе Котельной: пни отрастают за 2 с вместо 6 с. Без пара не греет.'
      },
      rail: {
        name: 'Узкоколейка', category: 'steam', size: [1, 1], cost: { coins: 10, stone: 1 }, ironCost: 1, reqTech: 'narrow_gauge', isRoad: true, phase: 1,
        desc: 'Рельсы поверх травы, грунтовки или мостовой: вагонетки +50%, пешие рабочие +30%.'
      },
      pulp_mill: {
        name: 'Целлюлозная фабрика', category: 'steam', size: [3, 3], cost: { coins: 800, planks: 200, stone: 30 }, ironCost: 20, sprite: 'carpenter', reveal: 5, reqTech: 'pulp_cooking', staffSlot: 2, maxCount: 2, phase: 2,
        recipe: { in: { chips: 2, logs: 1 }, out: { paper: 2 } },
        desc: 'Два оператора: 2 щепы + 1 бревно → 2 рулона бумаги. Нужны пар и рельсы до Склада.'
      },
      rail_station: {
        name: 'Ж/д станция', category: 'steam', size: [2, 4], cost: { coins: 1000, planks: 300, stone: 40 }, ironCost: 40, sprite: 'loading', reveal: 6, reqTech: 'narrow_gauge', staffSlot: 1, maxCount: 1, phase: 2,
        desc: 'Машинист отправляет эшелоны досок, шпал и бумаги и привозит уголь и железо оптом.'
      },
      repair_depot: {
        name: 'Ремонтное депо', category: 'steam', size: [2, 2], cost: { coins: 350, planks: 90, beams: 20 }, ironCost: 15, sprite: 'carpenter', reveal: 4, reqTech: 'steam_cylinder', staffSlot: 1, maxCount: 2, phase: 4,
        desc: 'Слесарь сам чинит цеха в рельсовой сети при прочности ниже 50% со скидкой 25%.'
      },
      water_tower: {
        name: 'Водонапорная башня', category: 'steam', size: [2, 2], cost: { coins: 250, planks: 60, stone: 25 }, ironCost: 15, sprite: 'storage', reveal: 6, reqTech: 'sanitary_cut', maxCount: 2, phase: 4,
        desc: 'В радиусе 10 клеток гасит пожары цехов и даёт Котельным +1 слот пара.'
      },
    },
    techs: {
      steam_cylinder: {
        name: 'Паровой цилиндр', branch: 'steam', cost: { coins: 200, beams: 30, planks: 40, stone: 15 }, req: [], reqHQ: true, phase: 1,
        desc: 'Требует Дом управляющего. Открывает Паровую пилораму, Угольную котельную и Ремонтное депо.'
      },
      narrow_gauge: {
        name: 'Узкоколейные пути', branch: 'steam', cost: { coins: 450, beams: 40, stone: 25 }, ironCost: 10, req: ['steam_cylinder'], phase: 1,
        desc: 'Рельсы (+50% вагонетки), стрелки, Ж/д станция и Склад ур. 4.'
      },
      pulp_cooking: {
        name: 'Варка целлюлозы', branch: 'steam', cost: { coins: 800, planks: 80, chips: 60, stone: 20 }, ironCost: 15, req: ['narrow_gauge'], phase: 2,
        desc: 'Открывает Целлюлозную фабрику: 2 щепы + 1 бревно → 2 бумаги.'
      },
      sleeper_treat: {
        name: 'Шпалопропитка', branch: 'steam', cost: { coins: 1500, logs: 120, beams: 60, coal: 20 }, req: ['pulp_cooking'], phase: 2,
        desc: 'Режим шпал на Паровой пилораме, цена шпал +100%.'
      },
      steam_crane: {
        name: 'Паровой кран', branch: 'steam', cost: { coins: 2500, beams: 100, planks: 120, stone: 35 }, ironCost: 30, req: ['narrow_gauge'], phase: 2,
        desc: 'Отгрузка эшелонов и импорт угля и железа быстрее на 75%.'
      },
      sanitary_cut: {
        name: 'Санитарная рубка и гидравлика', branch: 'steam', cost: { coins: 4000, planks: 180, beams: 60, stone: 50, paper: 40 }, req: ['sleeper_treat'], phase: 4,
        desc: 'Водонапорная башня, лесные пожары отключены, +50% лесных делянок.'
      },
      transcontinental: {
        name: 'Трансконтиненталь', branch: 'steam', cost: { coins: 10000, beams: 200, planks: 250, stone: 80, sleepers: 100, paper: 50 }, ironCost: 50, req: ['steam_crane', 'sleeper_treat'], phase: 2,
        desc: 'Открывает мегапроект «Железнодорожная магистраль» (доход ×25).'
      },
    },
    megaProject: {
      name: 'Железнодорожная магистраль',
      multiplier: 25,
      reqs: { coins: 15000, sleepers: 1000, paper: 500 },
      ironReq: 300,                                  // добавляется в Фазе 3
      desc: 'Финал Эпохи 2: 15 000 монет, 1 000 шпал и 500 рулонов бумаги, все цеха связаны рельсами. Отправка состава открывает Эпоху 3 с доходом ×25.'
    },
  },
};
// Общий справочник зданий и технологий всех подключённых эпох (поиск по id). Эпоха — поле era.
TE.BUILDINGS = {};
TE.TECHS = {};
for (const n of Object.keys(TE.ERAS)) {
  for (const [id, d] of Object.entries(TE.ERAS[n].buildings || {})) { d.era = +n; TE.BUILDINGS[id] = d; }
  for (const [id, t] of Object.entries(TE.ERAS[n].techs || {})) { t.era = +n; TE.TECHS[id] = t; }
}
// Мягкие вехи Эпохи 2 (план, стр. 6): строить можно в любом порядке, веха засчитывается сама и открывает чанки.
// Условия проверяет main.js (e2MilestoneItems). Веха 1 «Дом управляющего» — улучшение штаба (upgradeHQ).
TE.ERA2_MILESTONES = [
  { id: 'hq', name: 'Дом управляющего', phase: 0 },
  { id: 'steam', name: 'Энергия пара', phase: 1, reward: { coins: 150 },
    reveal: [[4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1]] },
  { id: 'quarter', name: 'Рабочий квартал', phase: 1, reward: { planks: 20 },
    reveal: [[3, 1], [3, 2], [3, 3], [3, 4], [3, 5]] },
  { id: 'rail', name: 'Узкоколейка и склад', phase: 1, reward: { coins: 200 }, rails: 10,
    reveal: [[10, 1], [11, 1], [10, 2], [11, 2], [10, 3], [11, 3], [10, 4], [11, 4]] },
  { id: 'paper', name: 'Газетная бумага', phase: 2, reward: { coins: 300 }, paper: 50,
    reveal: [[2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [7, 5]] },
  { id: 'trains', name: 'Шпалы и эшелоны', phase: 2, reward: { coins: 500 } },
  { id: 'mega', name: 'Магистраль', phase: 2, manual: true },   // сдаётся кнопкой «Открыть магистраль» (окно Ж/д станции)
];

// Сценарий Торвальда. Каждый жест — отдельный шаг со своей репликой, даже если жест уже был.
// Пока у шага есть allowed, нельзя покупать лишнее и сносить. Окна и «Снять рабочего» не запираются.
TE.QUESTS = [
  {
    id: 'step1_workers',
    title: 'Шаг 1: Наём артели (Старт)',
    hint: 'В разделе «Строительство → Поселение и быт» выбери «Хижину рабочих» (30{i:coins}, 15{i:logs}) и поставь её возле штаба.',
    goal: { type: 'build', id: 'workers_hut' },
    allowed: { builds: ['workers_hut'], techs: [], staff: [], send: false, chop: false, trade: false },
    focusTab: 'build', focusSub: 'settlement',
    reveal: [[9, 3], [9, 4]],
    dialog: [
      'А, вот и новый управляющий! Я — Торвальд. Город ждёт древесину, а лес сам себя не срубит.',
      'Возведи Хижину рабочих рядом со штабом: 30 монет и 15 брёвен. Стрелка покажет кнопку. Реплика игру не останавливает — строй, пока я говорю.',
      'Люди появятся и останутся в хижине. Покупать другие здания и сносить пока нельзя. Окна открывать можно всегда.'
    ],
  },
  {
    id: 'step2_road',
    title: 'Шаг 2: Дорога до моста',
    hint: 'Выбери «Грунтовую дорогу» — эта первая дорога бесплатна. Клади клетки только по подсветке, по порядку номеров: от хижины рабочих строго до моста. Другие дороги потом снова стоят 2{i:coins}.',
    goal: { type: 'road_guide' },
    allowed: { builds: ['road'], techs: [], staff: [], send: false, chop: false, trade: false },
    focusTab: 'build', focusSub: 'logistics',
    reveal: [[9, 3], [8, 3], [7, 3], [9, 4], [8, 4]],
    dialog: [
      'До леса за рекой парни дойдут только по дороге. Я выбрал путь от хижины строго до моста.',
      'В магазине эта дорога бесплатная — и только она. Клади клетки по номерам. Мимо подсветки она не ляжет. Игра при этом идёт: окна открываются, но купить другое и снести нельзя.'
    ],
  },
  {
    id: 'step3_send',
    title: 'Шаг 3: Отправь артель в лес',
    hint: 'Люди сидят в хижине и сами не выйдут. Открой хижину и нажми «Отправить работать» на каждого. Они пойдут через мост.',
    goal: { type: 'send', crew: 2 },
    allowed: { builds: [], techs: [], staff: [], send: true, chop: false, trade: false },
    focusTab: null, focusSub: null,
    reveal: [[6, 3], [6, 4]],
    dialog: [
      'Дорога готова, но дровосеки сами не выходят. Открой хижину рабочих.',
      'Нажми «Отправить работать» дважды — по разу на каждого. Стрелка покажет кнопку. Топор не бери: парни пойдут через мост.',
      'Вернуть одного можно «Отправить отдыхать». Это не пауза: лес и окна на месте. Покупать и сносить всё ещё нельзя.'
    ],
  },
  {
    id: 'step4_logs',
    title: 'Шаг 4: Первая рубка',
    hint: 'Оба дровосека уже в лесу. Ничего не покупай: каждый срубит дерево и встанет с бревном у пня — склада ещё нет, они ждут его. Награда: +15{i:coins} и 10{i:logs} на склад.',
    goal: { type: 'hold', crew: 2 },
    allowed: { builds: [], techs: [], staff: [], send: true, chop: false, trade: false },
    focusTab: null, focusSub: null,
    reward: { coins: 15, logs: 10 },
    dialog: [
      'Оба ушли рубить. Стволы валят они, не ты. Игра не останавливается.',
      'Склада ещё нет, поэтому каждый срубит по дереву и встанет с бревном на месте. Это не поломка — парни ждут склад. Когда оба будут с брёвнами, дам 15 монет и 10 брёвен на склад.'
    ],
  },
  {
    id: 'step4b_storage',
    title: 'Шаг 5: Склад и дорога',
    hint: 'Поставь «Склад древесины» (22{i:coins}, 8{i:logs}) и проложи к нему дорогу от сети до моста. Как только дорога готова, дровосеки сами отнесут брёвна и вернутся в лес. Лимит запасов станет 100.',
    goal: { type: 'build', id: 'storage', link: true },
    allowed: { builds: ['storage', 'road'], techs: [], staff: [], send: true, chop: false, trade: false },
    focusTab: 'build', focusSub: 'settlement',
    reveal: [[8, 3], [9, 3], [8, 4]],
    dialog: [
      'Парни стоят с брёвнами — нести некуда. Поставь Склад: 22 монеты и 8 брёвен, тебе хватает с запасом.',
      'Склад должен быть связан дорогой с мостом — по ней понесут брёвна. Шаг закроется, когда склад стоит и дорога к нему проложена.'
    ],
  },
  {
    id: 'step5_loading',
    title: 'Шаг 6: Погрузочный пункт',
    hint: 'Поставь «Погрузочный пункт» вплотную к дороге (35{i:coins}, 20{i:logs}). Клерк не нужен. Дорога до штаба — грунтовкой или кнопкой в карточке.',
    goal: { type: 'build', id: 'loading' },
    allowed: { builds: ['loading', 'road'], techs: [], staff: ['loading'], send: true, chop: false, trade: false },
    focusTab: 'build', focusSub: 'logistics',
    reveal: [[7, 2], [8, 2], [9, 5]],
    dialog: [
      'Брёвна сами в Город не поедут. Поставь Погрузочный пункт так, чтобы он касался дороги к мосту.',
      'Клерка не сажай: пункт работает без него, если есть дорога до штаба или склада. Красный огонёк — сигнал, не пауза. Лес продолжают рубить.'
    ],
  },
  {
    id: 'step7_carpentry',
    title: 'Шаг 7: Плотницкое дело',
    hint: 'Вкладка «Технологии» → «Инструмент и распил». Изучи «Плотницкое дело» (25{i:coins}). Верстак ещё не строй.',
    goal: { type: 'tech', id: 'carpentry' },
    allowed: { builds: ['road'], techs: ['carpentry'], staff: ['loading'], send: true, chop: false, trade: true },
    focusTab: 'tech', focusSub: 'craft',
    dialog: [
      'Сырое бревно дёшево. Это отдельный шаг: сначала знание. Вкладка «Технологии», раздел «Инструмент и распил», «Плотницкое дело» за 25 монет.',
      'Пока учишься, дровосеки и обоз работают. Окно технологии — не пауза. Другие технологии, здания и снос закрыты.'
    ],
  },
  {
    id: 'step8_bench',
    title: 'Шаг 8: Верстак без плотника',
    hint: 'Поставь «Верстак плотника» у дороги (20{i:coins}, 10{i:logs}). Рабочий для установки не нужен: верстак замигает и поселение не остановится. Награда: +10{i:coins}.',
    goal: { type: 'build', id: 'carpenter' },
    allowed: { builds: ['carpenter', 'road'], techs: [], staff: ['loading'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    reward: { coins: 10 },
    reveal: [[9, 6], [7, 6], [6, 2]],
    dialog: [
      'Теперь поставь верстак у дороги: 20 монет и 10 брёвен. Рабочий для установки не нужен. Пункт и рынок и без того работают без человека.',
      'Верстак замигает красным: нет плотника. Это сигнал, не остановка игры. Лес рубят, обоз ходит. Плотника посадим следующим шагом, и я снова покажу кнопку.'
    ],
  },
  {
    id: 'step9_bench_staff',
    title: 'Шаг 9: Привяжи плотника',
    hint: 'Открой верстак и нажми «Привязать рабочего». Нет свободных — «Отправить отдыхать» в хижине или «Снять рабочего» на пункте. Дождись, пока плотник дойдёт. Награда: +30{i:coins} и 15{i:logs} — на вторую хижину.',
    goal: { type: 'staff', id: 'carpenter' },
    allowed: { builds: ['road'], techs: [], staff: ['carpenter', 'loading'], send: true, chop: false, trade: true },
    reward: { coins: 30, logs: 15 },   // пакет 4 (баланс): ровно на вторую Хижину рабочих, она открывается со следующего шага
    focusTab: 'build', focusSub: 'production',
    dialog: [
      'Тот же жест, что у пункта, повторяю специально. Открой верстак и нажми «Привязать рабочего».',
      'Свободных может не быть: один на обозе, другой в лесу. Лесного забери в хижине — «Отправить отдыхать». Обозного сними в окне пункта — «Снять рабочего». Потом привяжи к верстаку.',
      'Игра не останавливается, пока он идёт. Дороги нет — проложи. Дошёл — пошёл брус. Купить ещё цех или снести пункт нельзя. Дошёл — дам 30 монет и 15 брёвен: на них следующим шагом поставишь вторую хижину.'
    ],
  },
  {
    id: 'step10_forestry',
    title: 'Шаг 10: Лесоустройство',
    hint: '«Технологии» → «Устав и лесничество». Изучи «Лесоустройство» (50{i:coins}, 15{i:beams}). Питомник ещё не строй. С этого шага можно поставить вторую «Хижину рабочих» (30{i:coins}, 15{i:logs}) вплотную к дороге — ещё двое дровосеков; потом «Отправить работать».',
    goal: { type: 'tech', id: 'forestry' },
    allowed: { builds: ['road', 'workers_hut'], techs: ['forestry'], staff: ['carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'tech', focusSub: 'guild',
    dialog: [
      'Лес — не шахта. Снова отдельный шаг на знание: «Лесоустройство», 50 монет и 15 бруса. Брус тешет плотник, так что верстак должен работать.',
      'Если плотника снял — верни его, кнопка та же. Питомник появится следующим шагом. Снос закрыт, игра идёт.',
      'Рук мало: плотник сидит за верстаком, в лесу остался один. С этого шага открыта вторая Хижина рабочих — ещё двое. Третью и четвёртую дам после обучения.'
    ],
  },
  {
    id: 'step11_nursery',
    title: 'Шаг 11: Питомник',
    hint: 'Поставь «Питомник саженцев» у дороги (50{i:coins}, 25{i:logs}, 10{i:beams}). Брус нужен только на постройку. Рабочего посадим следом.',
    goal: { type: 'build', id: 'nursery' },
    allowed: { builds: ['nursery', 'road', 'workers_hut'], techs: [], staff: ['carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    reveal: [[10, 5], [10, 6], [8, 7], [9, 7]],
    dialog: [
      'Поставь питомник у дороги. Для установки рабочий не нужен: нет рук — здание всё равно встанет и замигает.',
      'Питомник сажает сам, ему не нужен плотник на верстаке. Не сноси верстак, чтобы освободить человека: брус ещё пригодится. Снять плотника можно — лесопилка и питомник от этого не встанут.'
    ],
  },
  {
    id: 'step12_forester',
    title: 'Шаг 12: Привяжи лесничего',
    hint: 'Открой питомник и «Привязать рабочего». Рук нет — сними плотника или отправь дровосека отдыхать. Награда: +5{i:beams}.',
    goal: { type: 'staff', id: 'nursery' },
    allowed: { builds: ['road', 'workers_hut'], techs: [], staff: ['nursery', 'carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    reward: { beams: 5 },
    dialog: [
      'Снова привязка, даже если уже делал. Открой питомник и «Привязать рабочего». Лесничий идёт по дороге из хижины.',
      'Оба могут быть заняты. Сними одного: пункт или верстак, кнопка «Снять рабочего». Либо «Отправить отдыхать», если кто-то ещё рубит. Пока лесничий на месте, пни отрастают за 6 секунд.',
      'Игра не ждёт паузы. Снести здание, чтобы освободить руки, нельзя.'
    ],
  },
  {
    id: 'step13_wheel',
    title: 'Шаг 13: Водяное колесо',
    hint: 'Изучи «Водяное колесо» (80{i:coins}, 20{i:beams}). Лесопилку ещё не строй.',
    goal: { type: 'tech', id: 'water_wheel' },
    allowed: { builds: ['road', 'workers_hut'], techs: ['water_wheel'], staff: ['nursery', 'carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'tech', focusSub: 'craft',
    dialog: [
      'Доски пилит колесо. Снова сначала технология: «Водяное колесо», 80 монет и 20 бруса. Нужны брус с верстака и уже изученное Лесоустройство.',
      'Пока копишь брус, никто не стоит на паузе. Снять и вернуть рабочего можно. Лесопилку поставим следующим шагом.'
    ],
  },
  {
    id: 'step14_mill',
    title: 'Шаг 14: Лесопилка',
    hint: 'Поставь «Водяную лесопилку» на правом берегу у реки (75{i:coins}, 40{i:logs}, 20{i:beams}), лучше у порогов. Дорога должна её коснуться. Пильщика посадим следом.',
    goal: { type: 'build', id: 'water_mill' },
    allowed: { builds: ['water_mill', 'road', 'workers_hut'], techs: [], staff: ['nursery', 'carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    dialog: [
      'Поставь лесопилку на правом берегу, лучше у порогов: там +20%. Для установки пильщик не нужен.',
      'Клетка должна касаться дороги. Лесопилка ест брёвна, не брус: снятый плотник её не гасит. Нет брёвен — она просто ждёт. Не сноси верстак. Игра продолжает рубить и возить.'
    ],
  },
  {
    id: 'step15_sawyer',
    title: 'Шаг 15: Привяжи пильщика',
    hint: 'Открой лесопилку и «Привязать рабочего». Нет свободных — сними человека с другого цеха. Дождись, пока пильщик дойдёт.',
    goal: { type: 'staff', id: 'water_mill' },
    allowed: { builds: ['road', 'workers_hut'], techs: [], staff: ['water_mill', 'nursery', 'carpenter', 'loading'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    dialog: [
      'И снова привязка. Открой лесопилку и «Привязать рабочего». Пильщик идёт из хижины по дороге, не по воде.',
      'Рук нет — сними плотника или лесничего. Кнопка «Снять рабочего» работает даже посреди урока. Потом посади пильщика и дождись, пока дойдёт.',
      'Доски идут, пока у лесопилки есть пильщик, дорога и брёвна. Плотник на это не влияет. Снос по-прежнему закрыт.'
    ],
  },
  {
    id: 'step16_unstaff',
    title: 'Шаг 16: Сними плотника',
    hint: 'Открой верстак и нажми «Снять рабочего». Лесопилка продолжит пилить, если у неё есть пильщик и брёвна. Плотника пока не возвращай.',
    goal: { type: 'unstaff', id: 'carpenter' },
    allowed: { builds: ['road', 'workers_hut'], techs: [], staff: ['loading', 'nursery', 'water_mill', 'stone_market'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    dialog: [
      'Открой верстак и нажми «Снять рабочего». Плотник пойдёт домой, брус тесать перестанет.',
      'Лесопилка и питомник от этого не встают: у каждого своё сырьё и свой рабочий. Ничего не сноси и плотника пока не сажай обратно — это следующий шаг.'
    ],
  },
  {
    id: 'step17_chain',
    title: 'Шаг 17: Верни плотника',
    hint: 'Снова «Привязать рабочего» на верстаке. Дождись, пока плотник дойдёт: снова пойдёт брус. Награда: +20{i:coins}.',
    goal: { type: 'chain_lesson' },
    allowed: { builds: ['road', 'workers_hut'], techs: [], staff: ['carpenter', 'loading', 'nursery', 'water_mill', 'stone_market'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'production',
    reward: { coins: 20 },
    dialog: [
      'Верни плотника той же кнопкой «Привязать рабочего». Если его перехватил другой цех — сними оттуда.',
      'Дождись, пока он дойдёт по дороге: верстак снова тешет брус. Лесопилка при этом пилит сама. Дальше — каменный выезд на край карты; если что-то перекроет тракт, снести можно будет только это.'
    ],
  },
  {
    id: 'step17_exit_stone',
    title: 'Шаг 18: Каменный выезд в Город',
    hint: 'Изучи «Каменное ремесло» (140{i:coins}, 30{i:planks}), поставь «Рынок камня» (60{i:coins}, 40{i:planks}) и меняй 25{i:logs} → 5{i:stone}: клетка мостовой — 1{i:stone}, обмен идёт и в счёт финала. Выбери «Каменную мостовую» и кликни подсветку: весь тракт до края карты ляжет для обоза. Перекрытие — снеси здание.',
    goal: { type: 'build_exit', road: 'stone_road' },
    allowed: { builds: ['road', 'stone_road', 'stone_market', 'workers_hut'], techs: ['stone_craft'], staff: ['carpenter', 'loading', 'nursery', 'water_mill', 'stone_market'], send: true, chop: false, trade: true },
    focusTab: 'build', focusSub: 'logistics',
    reveal: [[7, 2], [8, 2], [11, 5], [11, 6]],
    dialog: [
      'До Города повезёт обоз по каменной мостовой. Сначала технология «Каменное ремесло» и камень с рынка — если ещё не готовы.',
      'Я подсветил тракт от погрузочного пункта до края карты. Один клик по подсветке кладёт всю мостовую. Это дорога для выезда, не грунтовка.',
      'Здание на тракте мешает — снеси только его. Остальное не трогай. Когда мостовая дойдёт до края, перейдём к финалу эпохи.'
    ],
  },
  {
    id: 'step18_megaproject',
    title: 'Шаг 19: Торговый тракт в Город',
    hint: 'Все разделы открыты, здания можно сносить. Расширь склад до 250, вырасти в питомнике 5 саженцев, обменяй 250{i:logs} на Рынке камня, доведи мостовую до 5 клеток (выезд в счёт) и нажми «Выехать в Город».',
    goal: { type: 'mega' },
    allowed: null,
    focusTab: 'trade', focusSub: 'mega',
    reveal: [[6, 5], [6, 6], [7, 7], [6, 7], [5, 5], [11, 5], [11, 6]],
    dialog: [
      'Дальше гильдия твоя. Здания можно ставить до лимита и сносить: материалы вернутся, монеты — нет. Сломаешь цепочку — цех замигает красным и встанет, игра при этом не останавливается.',
      'Склад до 250, питомник с 5 саженцами, обмен 250 брёвен и 5 клеток каменной мостовой. Потом садись в обоз. Поездка по мостовой в Город закроет Эпоху 1 и откроет Паровой век, доход ×5.'
    ],
  },
];
