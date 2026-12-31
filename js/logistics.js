// Дорожная сеть Эпохи 1: кратчайший путь по клеткам дороги, связь со складом и причина простоя цеха.
window.TE = window.TE || {};
TE.Logistics = (function () {
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const key = (x, y) => x + ',' + y;

  function isPathTile(map, x, y) {
    const t = map.at(x, y);
    if (!t) return false;
    const o = t.obj, O = TE.OBJ;
    return o === O.ROAD_DIRT || o === O.ROAD_STONE || o === O.ROAD_RAIL || o === O.BRIDGE;
  }

  // Смена цеха (Эпоха 2, Фаза 0): b.staffList = [{ id, arrived }], слотов — def.staffSlot. У цехов Эпохи 1 слот один,
  // b.staff / b.staffArrived — это первый слот (свойства-обёртки ставит stampBuilding в main.js).
  function crewSlots(b) { return (b && b.def && b.def.staffSlot) || 0; }
  function crewList(b) { return (b && b.staffList) || []; }
  function crewCount(b) { return crewList(b).length; }
  function crewArrived(b) { return crewList(b).filter(s => s.arrived).length; }
  function isCrew(b, wid) { return !!wid && crewList(b).some(s => s.id === wid); }
  // КПД смены: 1/2 рабочих — 50%, 2/2 — 100%. Цех без слотов работает всегда.
  function crewEff(b) { const n = crewSlots(b); return n ? crewArrived(b) / n : 1; }

  // Клетки, ортогонально касающиеся следа здания (дверь на дорогу).
  function neighborsOf(b) {
    const out = [];
    for (let y = b.y; y < b.y + b.h; y++) out.push({ x: b.x - 1, y }, { x: b.x + b.w, y });
    for (let x = b.x; x < b.x + b.w; x++) out.push({ x, y: b.y - 1 }, { x, y: b.y + b.h });
    return out;
  }

  function roadTouches(map, b) {
    return neighborsOf(b).filter(p => isPathTile(map, p.x, p.y));
  }

  // Only adjacent road cells join components. Entering one side of a lot
  // does not make an isolated strip along the opposite wall reachable.
  function connectedRoads(map, starts) {
    const cells = new Set();
    const add = (x,y) => { if (isPathTile(map,x,y)) cells.add(map.at(x,y)); };
    for (const p of starts) add(p.x,p.y);
    for (const t of cells) for (const [dx,dy] of DIRS) add(t.x+dx,t.y+dy);
    return cells;
  }
  function touches(map,b,roads) {
    return !!b && neighborsOf(b).some(p => roads.has(map.at(p.x,p.y)));
  }
  function roadNetwork(map) {
    const br = map.bridge;
    const bridge = connectedRoads(map,br ? [{x:br.x,y:Math.floor(br.y0)}] : []);
    const hq = map.buildings.find(b => b.type === 'forester_hut');
    const local = !touches(map,hq,bridge) && hq;
    // A broken bridge approach stops forestry, not trade within an intact
    // town. Keep the HQ fallback until a warehouse connects to the HQ.
    let supply = local ? connectedRoads(map,roadTouches(map,hq)) : bridge;
    const depot = map.buildings.find(b => b.type === 'storage' && touches(map,b,supply));
    if (local && depot) {
      supply = connectedRoads(map,roadTouches(map,depot).filter(p => supply.has(map.at(p.x,p.y))));
    }
    return {bridge, hq, supply, depot};
  }

  // 0–1 search. Entering an existing road costs zero, new ground costs
  // one cell. This also finds a one-cell repair in a long broken street.
  function planApproach(map, starts, b, canStep, planned = new Set()) {
    const goals = new Set(neighborsOf(b).map(p => map.at(p.x,p.y)));
    const parent = new Map(), paid = new Set();
    let current = [], next = [];
    function visit(x,y,from) {
      const t = map.at(x,y);
      if (!t || parent.has(t) || (x >= b.x && x < b.x+b.w && y >= b.y && y < b.y+b.h)) return;
      if (isPathTile(map,x,y) || planned.has(t)) current.push(t);
      else if (canStep(x,y)) { next.push(t); paid.add(t); }
      else return;
      parent.set(t,from);
    }
    for (const s of starts) visit(s.x,s.y,null);
    while (current.length || next.length) {
      for (const p of current) {
        if (goals.has(p)) {
          const path = [];
          for (let t = p; t; t = parent.get(t)) if (paid.has(t)) path.push({x:t.x,y:t.y});
          return path.reverse();
        }
        for (const [dx,dy] of DIRS) visit(p.x+dx,p.y+dy,p);
      }
      current = next; next = [];
    }
    return null;
  }

  function shortest(map, starts, goalSet, stepOk) {
    const q = [];
    const prev = new Map();
    const seen = new Set();
    for (const s of starts) {
      const k = key(s.x, s.y);
      if (seen.has(k) || !stepOk(s.x, s.y)) continue;
      seen.add(k);
      prev.set(k, null);
      q.push(s);
    }
    let found = null;
    for (let i = 0; i < q.length; i++) {
      const cur = q[i];
      const ck = key(cur.x, cur.y);
      if (goalSet.has(ck)) { found = ck; break; }
      for (const [dx, dy] of DIRS) {
        const nx = cur.x + dx, ny = cur.y + dy, nk = key(nx, ny);
        if (seen.has(nk) || !stepOk(nx, ny)) continue;
        seen.add(nk);
        prev.set(nk, ck);
        q.push({ x: nx, y: ny });
      }
    }
    if (!found) return null;
    const path = [];
    let k = found;
    while (k) {
      const [x, y] = k.split(',').map(Number);
      path.push({ x, y });
      k = prev.get(k);
    }
    path.reverse();
    return path;
  }

  // Кратчайший путь только по уже положенным дорогам и мосту.
  function pathBetween(map, a, b) {
    if (!a || !b) return null;
    const starts = roadTouches(map, a);
    const goals = new Set(roadTouches(map, b).map(p => key(p.x, p.y)));
    if (!starts.length || !goals.size) return null;
    return shortest(map, starts, goals, (x, y) => isPathTile(map, x, y));
  }

  // Учебный маршрут: клетки, куда дорогу ещё можно положить, плюс уже готовые.
  function planGuide(map, fromB, toB, canStep) {
    if (!fromB || !toB) return [];
    const goals = new Set();
    for (const p of neighborsOf(toB)) if (canStep(p.x, p.y) || isPathTile(map, p.x, p.y)) goals.add(key(p.x, p.y));
    const starts = [];
    for (const p of neighborsOf(fromB)) if (canStep(p.x, p.y) || isPathTile(map, p.x, p.y)) starts.push(p);
    if (!starts.length || !goals.size) return [];
    // Мост уже лежит: по нему можно прийти, но в учебный маршрут он не входит — игрок мостит только траву.
    const guideStep = (x, y) => {
      if (canStep(x, y)) return true;
      const t = map.at(x, y);
      return !!(t && (TE.isRoadObj(t.obj)));
    };
    return shortest(map, starts, goals, guideStep) || [];
  }

  function hub(map) {
    const {depot,hq} = roadNetwork(map);
    return depot || hq || map.buildings.find(b => b.type === 'storage') || null;
  }

  // Кратчайшая новая дорога от уже лежащей сети (или штаба) до клетки клика.
  function planClickPath(map, tx, ty, canStep) {
    const O = TE.OBJ;
    // A disconnected stub may be crossed for free, but cannot supply
    // the first cell of a new street by itself.
    const {bridge,supply} = roadNetwork(map);
    const starts = map.tiles.filter(t => bridge.has(t) || supply.has(t));
    if (!starts.length) {
      const hq = map.buildings.find(b => b.type === 'forester_hut') || map.buildings.find(b => b.type === 'workers_hut');
      if (hq) for (const p of neighborsOf(hq)) starts.push(p);
    }
    if (!starts.length) return null;
    const step = (x, y) => canStep(x, y) || isPathTile(map, x, y);
    if (!step(tx,ty)) return null;
    const path = shortest(map, starts, new Set([key(tx, ty)]), step);
    if (!path) return null;
    return path.filter(p => {
      const t = map.at(p.x, p.y);
      return t && !TE.isRoadObj(t.obj) && t.obj !== O.BRIDGE;
    });
  }

  // Рельсы (Эпоха 2): от ближайшей клетки уже лежащих рельсов до клика; идут по траве и поверх грунтовки/мостовой.
  // Рельсов ещё нет — только кликнутая клетка. Возвращает клетки без рельсов.
  function planRailPath(map, tx, ty, canStep) {
    const O = TE.OBJ, starts = map.tiles.filter(t => t.obj === O.ROAD_RAIL);
    const ok = (x, y) => { const t = map.at(x, y); return !!t && (canStep(x, y) || t.obj === O.ROAD_DIRT || t.obj === O.ROAD_STONE || t.obj === O.ROAD_RAIL); };
    if (!ok(tx, ty)) return null;
    if (!starts.length) return [{ x: tx, y: ty }];
    const path = shortest(map, starts, new Set([key(tx, ty)]), ok);
    return path ? path.filter(p => map.at(p.x, p.y).obj !== O.ROAD_RAIL) : null;
  }
  // Путь только по рельсам между двумя зданиями (для вагонеток). null — рельсовой связи нет.
  function railPathBetween(map, a, b) {
    if (!a || !b) return null;
    const O = TE.OBJ, isRail = (x, y) => { const t = map.at(x, y); return !!t && t.obj === O.ROAD_RAIL; };
    const starts = neighborsOf(a).filter(p => isRail(p.x, p.y));
    const goals = new Set(neighborsOf(b).filter(p => isRail(p.x, p.y)).map(p => key(p.x, p.y)));
    if (!starts.length || !goals.size) return null;
    return shortest(map, starts, goals, isRail);
  }

  // Новые клетки грунтовой дороги от узла fromB до цели toB (часто хаб → здание без связи).
  function roadPathSteps(map, sx, sy, gx, gy) {
    const goals = new Set();
    const gx0 = Math.floor(gx), gy0 = Math.floor(gy);
    for (const p of [{ x: gx0 - 1, y: gy0 }, { x: gx0 + 1, y: gy0 }, { x: gx0, y: gy0 - 1 }, { x: gx0, y: gy0 + 1 }]) {
      if (isPathTile(map, p.x, p.y)) goals.add(key(p.x, p.y));
    }
    if (!goals.size) return null;
    let starts = [];
    const onRoad = isPathTile(map, Math.floor(sx), Math.floor(sy));
    if (onRoad) starts.push({ x: Math.floor(sx), y: Math.floor(sy) });
    else {
      let best = null, bestD = 1e9;
      for (let y = 0; y < map.H; y++) for (let x = 0; x < map.W; x++) {
        if (!isPathTile(map, x, y)) continue;
        const d = Math.hypot(x + 0.5 - sx, y + 0.5 - sy);
        if (d < bestD) { bestD = d; best = { x, y }; }
      }
      if (best) starts.push(best);
    }
    if (!starts.length) return null;
    const path = shortest(map, starts, goals, (x, y) => isPathTile(map, x, y));
    return path || null;
  }

  function pathRoute(map, fromX, fromY, toX, toY) {
    const steps = roadPathSteps(map, fromX, fromY, toX, toY);
    return steps ? steps.map(p => ({ x: p.x + 0.5, y: p.y + 0.5 })) : null;
  }

  function planLinkPath(map, fromB, toB, canStep) {
    if (!fromB || !toB || fromB === toB) return null;
    const raw = planGuide(map, fromB, toB, canStep);
    if (!raw || !raw.length) return null;
    const O = TE.OBJ;
    const tiles = raw.filter(p => {
      const t = map.at(p.x, p.y);
      return t && !TE.isRoadObj(t.obj) && t.obj !== O.BRIDGE;
    });
    return tiles.length ? tiles : null;
  }

  function linkedToHub(map, b, network = roadNetwork(map)) {
    if (!b) return false;
    const {bridge,hq,supply} = network;
    if (b.type === 'storage') return touches(map,b,bridge) && (!hq || touches(map,hq,bridge));
    if (b.type === 'workers_hut' || b.type === 'tenement' || b.type === 'forester_hut')
      return touches(map,b,bridge);
    return touches(map,b,supply);
  }

  const TEXT = {
    'no-road': 'Простаивает: нет дороги до склада. Проложи путь от хижины рабочих до этого здания и дальше до склада (пока склада нет — до хижины лесника).',
    'no-worker': 'Простаивает: нет рабочего. Привяжи человека к зданию. Если он несёт брёвна, то сначала сдаст их на склад.',
    'en-route': 'Рабочий идёт по дороге. Чем длиннее путь, тем дольше ждать.',
    'no-logs': 'Простаивает: нет брёвен. Это ожидание сырья, не поломка.',
    'full': 'Склад полон. Продай излишки или расширь склад.',
    'half-crew': 'Неполная смена: цех работает вполсилы. Привяжи ещё одного рабочего.',
    'no-steam': 'Низкое давление пара (КПД 20%): рядом нет работающей Котельной или она перегружена. Проверь кочегара, топливо и радиус 10 клеток.',
    'no-fuel': 'Котельная остыла: нет топлива. Нужен уголь (1 на 4,8 с) или щепа (2 на 4,8 с) с Паровой пилорамы.',
    'no-rail': 'Нет соединения по рельсам со Складом. Сырьё не поступает: проложи узкоколейку от этого здания до Склада.',
    'no-chips': 'Ожидание сырья: нужно 2 щепы и 1 бревно на такт. Щепу даёт Паровая пилорама. Не авария.',
  };
  const SHORT = {
    'no-road': 'Простаивает: нет дороги',
    'no-worker': 'Простаивает: нет рабочего',
    'no-logs': 'Простаивает: нет брёвен',
    'full': 'Склад полон',
    'half-crew': 'Смена неполная',
    'no-steam': 'Нет пара: КПД 20%',
    'no-fuel': 'Нет топлива',
    'no-rail': 'Нет рельсов до склада',
    'no-chips': 'Ждёт щепы',
  };

  // Обоз берёт два бревна сверх резерва при общем запасе от 18.
  const exportMinimum = keep => Math.max(18, (keep || 0) + 2);

  // Дорога и поломка — красные. Нет сырья — жёлтое ожидание. Пункт и рынок работают без рабочего.
  function problemOf(map, state, b, logsReserved, network = roadNetwork(map)) {
    if (!b || !b.def) return null;
    const crew = !!b.def.staffSlot && b.type !== 'loading' && b.type !== 'stone_market';
    if (b.type === 'workers_hut' || b.type === 'tenement') {
      if (linkedToHub(map,b,network)) return null;
      return { ...pack('no-road','red'), text:'Дровосекам не пройти к лесу. Соедини эту хижину с мостом непрерывной дорогой.' };
    }
    if (b.type === 'storage') {
      if (linkedToHub(map,b,network)) return null;
      return { ...pack('no-road','red'), text:'Соедини склад, штаб и мост одной дорогой. Разные стены здания не соединяют улицы.' };
    }
    if (b.type === 'loading' || b.type === 'stone_market') {
      // Keep the logistics codes used by production. Trade waits are not alarms.
      const need = b.type === 'loading' ? exportMinimum(logsReserved) : 25;
      const code = !linkedToHub(map,b,network) ? 'no-road' : (state.logs || 0) < need ? 'no-logs' : 'ok';
      return { code, blink:null, text:'', short:'' };
    }
    if (!crew) return null;
    if (!linkedToHub(map, b, network)) return pack('no-road', 'red');
    if ((b.type === 'pulp_mill' || b.type === 'rail_station') && !b.railOk) return pack('no-rail', 'red');   // railOk ставит main.js раз в секунду
    if (crew && !crewCount(b)) return pack('no-worker', 'red');
    if (crew && !crewArrived(b)) return pack('en-route', null);
    if (crew && crewArrived(b) < crewSlots(b)) return pack('half-crew', 'yellow');
    // Пар (main.js ставит b.steamOk потребителям и b.burning котлам раз в такт)
    if (b.type === 'boiler' && !b.burning && !b.noLoad) return pack('no-fuel', 'yellow');
    if (TE.STEAM && TE.STEAM.consumers.includes(b.type) && !b.steamOk) return pack('no-steam', 'orange');
    const keep = logsReserved || 0;
    if ((b.type === 'carpenter' || b.type === 'water_mill') && (state.logs || 0) - keep < 1) {
      return pack('no-logs', 'yellow');
    }
    if (b.type === 'steam_mill' && (state.logs || 0) - keep < 3) return pack('no-logs', 'yellow');
    if (b.type === 'pulp_mill' && ((state.chips || 0) < 2 || (state.logs || 0) - keep < 1)) return pack('no-chips', 'yellow');
    const millOut = b.mode === 'sleepers' ? 'sleepers' : 'planks';
    if ((b.type === 'carpenter' && state.beams >= state.storageCap) || (b.type === 'water_mill' && state.planks >= state.storageCap)
      || (b.type === 'steam_mill' && state[millOut] >= state.storageCap) || (b.type === 'pulp_mill' && state.paper >= state.storageCap)) {
      return pack('full', 'yellow');
    }
    return pack('ok', null);
  }

  function pack(code, blink) {
    return { code, blink, text: TEXT[code] || '', short: SHORT[code] || '' };
  }

  function ready(p) {
    return !!(p && (p.code === 'ok' || p.code === 'no-logs' || p.code === 'full' || p.code === 'half-crew' || p.code === 'no-steam' || p.code === 'no-chips'));
  }


  // ---- Ходьба рабочих: дорога вне леса, свободно по лесной зоне (южный берег) ----
  function isForestTile(map, x, y) {
    const t = map.at(x, y);
    return !!(t && t.side === 'south' && t.terrain !== TE.TERRAIN.WATER && t.obj !== TE.OBJ.BUILDING);
  }
  function isWalkTile(map, x, y) { return isPathTile(map, x, y) || isForestTile(map, x, y); }

  // Дейкстра по клеткам: дорога/мост — 4 направления, лес — 8 (диагональ только если оба соседа проходимы).
  // starts: [{x,y}], goalSet: Set('x,y'). Возвращает [{x,y}] или null.
  function walkRoute(map, starts, goalSet) {
    const W = map.W, H = map.H, N = W * H;
    const dist = new Float32Array(N).fill(1e9), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const heap = [];
    const push = (d, i) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { let l = 2 * c + 1, rr = l + 1, m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (rr < heap.length && heap[rr][0] < heap[m][0]) m = rr; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    for (const s of starts) { if (!isWalkTile(map, s.x, s.y) && !goalSet.has(key(s.x, s.y))) continue; const i = s.y * W + s.x; dist[i] = 0; push(0, i); }
    let found = -1;
    while (heap.length) {
      const [d, i] = pop(); if (done[i]) continue; done[i] = 1;
      const cx = i % W, cy = (i / W) | 0;
      if (goalSet.has(key(cx, cy))) { found = i; break; }
      const curRoad = isPathTile(map, cx, cy);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const diag = dx && dy;
        const goal = goalSet.has(key(nx, ny));
        if (!isWalkTile(map, nx, ny) && !goal) continue;
        if (diag) {
          if (!(isForestTile(map, cx, cy) && isForestTile(map, nx, ny) && isForestTile(map, cx + dx, cy) && isForestTile(map, cx, cy + dy))) continue;
        }
        const ni = ny * W + nx; if (done[ni]) continue;
        const nd = d + (diag ? 1.414 : 1);
        if (nd < dist[ni]) { dist[ni] = nd; prev[ni] = i; push(nd, ni); }
      }
    }
    if (found < 0) return null;
    const out = []; for (let i = found; i >= 0; i = prev[i]) out.push({ x: i % W, y: (i / W) | 0 });
    return out.reverse();
  }

  return { shortest, crewSlots, crewList, crewCount, crewArrived, isCrew, crewEff, isForestTile, isWalkTile, walkRoute, isPathTile, neighborsOf, roadTouches, pathBetween, planGuide, planClickPath, planRailPath, railPathBetween, planLinkPath, roadPathSteps, pathRoute, hub, linkedToHub, exportMinimum, problemOf, ready, TEXT, SHORT, roadNetwork, planApproach };
})();
