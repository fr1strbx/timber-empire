// Связка: состояние игры, сценарий обучения с Гордеем (анимация печатания диалогов по ЛКМ), дровосеки на карте, экономика Эпохи 1.
// Интерфейс — вариант A «Дерево и пергамент» (css/ui.css, js/ui.js, иконки js/icons_data.js).
(async function () {
  const cfg = TE.CONFIG, canvas = document.getElementById('c');
  // Вход и облачное сохранение (js/cloud.js): игра стартует только после входа в аккаунт
  if (TE.Cloud && TE.Cloud.ready) await TE.Cloud.ready;
  const map = TE.generateMap(cfg), fog = new TE.Fog(map, cfg), imgs = await TE.loadAssets();
  // The cloud lease, including time held while reconnecting, also governs
  // programmatic actions and queued callbacks after visibility changes.
  const activeSession = () => !TE.Cloud?.active || TE.Cloud.active();
  const adminSession = () => activeSession() && TE.Cloud?.isAdmin?.() === true;
  const clock = () => TE.Cloud?.permittedNow?.() ?? performance.now();
  const state = Object.assign({}, cfg.startResources, {
    techs: {},
    buildMode: null,
    activeTab: 'build',
    activeSub: { build: 'all', tech: 'all' },
    guideRoad: null,
    chainSaw: false,
    _bid: 0,
  });
  // Статичные подписи из index.html: токены {i:name} -> PNG-иконки
  document.querySelectorAll('[data-iconize]').forEach(el => { el.innerHTML = TE.iconize(el.innerHTML); });
  const U = TE.UI;
  const $ = (id) => document.getElementById(id);
  const r = new TE.Renderer(canvas, map, fog, imgs, cfg);
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; layoutFloating(); };
  addEventListener('resize', resize);
  // Шаг 1: Камера центрируется на «Хижине лесника» (31, 15) и прилегающем мосте/лесе
  r.centerOn(32, 18);

  // ---- Миниатюры спрайтов для карточек (обрезка прозрачных полей, ≤128 px) ----
  const thumbs = {};
  function thumb(key) {
    if (thumbs[key] !== undefined) return thumbs[key];
    const img = imgs[key];
    if (!img || !img.width) return (thumbs[key] = '');
    const c = document.createElement('canvas'), k = Math.min(1, 256 / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    try {
      const d = g.getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    } catch (e) {
      // Local files can taint the canvas. Use the original game's cached crop
      // for building cards, including the selected old/v2 sprite alias.
      if (e.name === 'SecurityError' && location.protocol === 'file:') {
        const url = window.ASSET_DATA[img.teKey];
        return (thumbs[key] = url.replace(/^assets\/buildings\/([^/]+)$/, 'assets/ui/thumbs/$1'));
      }
      x0 = 0; y0 = 0; x1 = c.width - 1; y1 = c.height - 1;
    }
    if (x1 < x0) { x0 = 0; y0 = 0; x1 = c.width - 1; y1 = c.height - 1; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, s = Math.min(1, 128 / Math.max(w, h));
    const o = document.createElement('canvas'); o.width = Math.round(w * s); o.height = Math.round(h * s);
    o.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height);
    return (thumbs[key] = o.toDataURL('image/png'));
  }
  const ROAD_ICON = { road: 'road', stone_road: 'paving', rail: 'sleepers' };
  function artHTML(type) {
    const def = TE.BUILDINGS[type];
    const src = def && def.sprite ? thumb(r.getBuildingSpriteKey({ type, def, level: visualLevel(type) })) : '';
    return src ? `<img src="${src}" alt="">` : U.I(ROAD_ICON[type] || 'house');
  }

  // ---- Всплывающие сообщения (успех / награда / ошибка / подсказка) ----
  const toastEl = $('toast');
  let toastTimer = null;
  const TOAST_ICON = { success: 'check', reward: 'star', error: 'warning', info: 'info' };
  function guessToastType(msg) {
    if (/^(Награда|Обоз|Изучена|Бартер)/.test(msg)) return 'reward';
    if (/^Построено|расширен|построен!/.test(msg)) return 'success';
    if (/^Пороги/.test(msg)) return 'info';
    return 'error';
  }
  let lastNotice = '';
  function showToast(msg, type, sub) {
    type = type || guessToastType(msg);
    const notice = type === 'error' || type === 'info' ? [type, msg, sub].join('|') : '';
    if (notice && notice === lastNotice && toastEl.classList.contains('is-on')) return;
    lastNotice = notice;
    if (type === 'error') TE.soundscape?.reply('deny');
    let title = msg;
    if (sub == null) {
      const m = msg.length > 44 && msg.match(/^(.{8,60}?)(?:: |! )(.+)$/);
      if (m) { title = m[1] + (msg.charAt(m[1].length) === '!' ? '!' : ''); sub = m[2]; }
    }
    toastEl.className = 'paper t-' + type;
    toastEl.innerHTML = `<span class="t-ico">${U.I(TOAST_ICON[type])}</span><div><b class="t-title">${TE.iconize(title)}</b>${sub ? `<span class="t-sub">${TE.iconize(sub)}</span>` : ''}</div>`;
    void toastEl.offsetWidth;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.classList.remove('is-on'); }, type === 'error' ? 3600 : 3200);
  }

  // ---- Диалоговое окно Гордея с анимацией печатания (Typewriter), кнопками и переключением по ЛКМ в любом месте экрана ----
  const torvaldModal = $('torvaldModal');
  const torvaldAvatar = $('torvaldAvatar');
  const torvaldText = $('torvaldText');
  const torvaldCursor = $('torvaldCursor');
  const torvaldStepTag = $('torvaldStepTag');
  const torvaldSubInfo = $('torvaldSubInfo');

  const tvNext = $('tvNext'), tvSkip = $('tvSkip');

  if (window.ASSET_DATA && window.ASSET_DATA.torvald) {
    torvaldAvatar.src = window.ASSET_DATA.torvald;
  }

  const dialogState = {
    open: false,
    lines: [],
    lineIdx: 0,
    charIdx: 0,
    typingTimer: null,
    isTyping: false,
    stepTitle: '',
    onFinish: null,
  };
  function setNextLabel(label) {
    tvNext.innerHTML = `${U.I('chevron_right')}<span class="btn-label">${label}</span>`;
  }

  function startTypingCurrentLine() {
    clearInterval(dialogState.typingTimer);
    const full = dialogState.lines[dialogState.lineIdx] || '';
    dialogState.charIdx = 0;
    dialogState.isTyping = true;
    torvaldText.textContent = '';
    torvaldCursor.style.display = 'inline-block';
    torvaldStepTag.textContent = `Реплика ${dialogState.lineIdx + 1} из ${dialogState.lines.length}`;
    torvaldSubInfo.textContent = dialogState.stepTitle || 'Наставление мастера гильдии';
    setNextLabel('Показать целиком');

    dialogState.typingTimer = setInterval(() => {
      dialogState.charIdx += 1;
      torvaldText.textContent = full.slice(0, dialogState.charIdx);
      if (dialogState.charIdx >= full.length) {
        finishTypingCurrentLine();
      }
    }, 20);
  }

  function finishTypingCurrentLine() {
    clearInterval(dialogState.typingTimer);
    const full = dialogState.lines[dialogState.lineIdx] || '';
    torvaldText.textContent = full;
    dialogState.isTyping = false;
    torvaldCursor.style.display = 'none';
    const isLast = dialogState.lineIdx >= dialogState.lines.length - 1;
    if (isLast) setNextLabel('Понятно');
    else setNextLabel('Дальше');
  }

  function openTorvaldDialog(lines, stepTitle = '', onFinish = null) {
    if (!lines || !lines.length) {
      if (onFinish) onFinish();
      return;
    }
    // B-13: окно здания закрываем, иначе реплика оказывалась под его затемнением и не нажималась
    if (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()) TE.Windows.close();
    dialogState.open = true;
    dialogState.lines = lines;
    dialogState.lineIdx = 0;
    dialogState.stepTitle = stepTitle;
    dialogState.onFinish = onFinish;
    torvaldModal.classList.remove('hidden');
    tvSkip.hidden = lines.length < 2;
    startTypingCurrentLine();
  }

  function closeTorvaldDialog() {
    clearInterval(dialogState.typingTimer);
    dialogState.open = false;
    dialogState.isTyping = false;
    torvaldModal.classList.add('hidden');
    const cb = dialogState.onFinish;
    dialogState.onFinish = null;
    if (cb) cb();
  }

  function advanceTorvaldDialog() {
    if (!dialogState.open) return;
    if (dialogState.isTyping) {
      finishTypingCurrentLine();
      return;
    }
    if (dialogState.lineIdx < dialogState.lines.length - 1) {
      dialogState.lineIdx++;
      startTypingCurrentLine();
    } else {
      closeTorvaldDialog();
    }
  }

  // Реплика не перехватывает карту и окна: клик по самой плашке листает текст, остальной экран живой.
  torvaldModal.addEventListener('pointerdown', e => {
    if (!dialogState.open) return;
    if (e.target && e.target.closest && (e.target.closest('#tvSkip') || e.target.closest('#tvNext'))) return;
    if (e.button === 0 || e.pointerType === 'touch') advanceTorvaldDialog();
  });
  tvNext.addEventListener('click', e => { e.stopPropagation(); advanceTorvaldDialog(); });
  // «Пропустить» — закрыть все реплики сразу (эффект тот же, что после последней реплики)
  tvSkip.addEventListener('click', e => { e.stopPropagation(); if (dialogState.open) closeTorvaldDialog(); });

  $('qReplayDialog').addEventListener('click', () => {
    const q = TE.QUESTS[quests.i];
    if (q && q.dialog) openTorvaldDialog(q.dialog, q.title);
  });

  // ---- Вспомогательные функции экономики и цепочек Эпохи 1 ----
  function countBuildings(type) {
    return map.buildings.filter(b => b.type === type).length;
  }
  function hasBuilding(type) {
    return countBuildings(type) > 0;
  }
  function connectedBuilding(type) {
    return map.buildings.find(b => b.type === type && TE.Logistics.linkedToHub(map,b));
  }
  function hasTech(id) {
    return !!state.techs[id];
  }
  const { crewSlots, crewCount, crewArrived, isCrew } = TE.Logistics;
  function workshopWorkersUsed() {
    let u = 0;
    for (const b of map.buildings) u += crewCount(b);
    return u;
  }
  function activeCuttersCount() {
    return r.workers.filter(w => w.role === 'woodcutter' && !w.job && !w.pendingJob && !w.commute && !w.resting).length;
  }
  function staffedCount(type) {
    return map.buildings.filter(b => b.type === type).reduce((n, b) => n + crewArrived(b), 0);
  }
  function workersWorking() {
    return r.workers.filter(w => w.job || w.commute || w.role === 'forester' || (w.role === 'woodcutter' && !w.resting)).length;
  }
  function workersUsed() {
    return workersWorking();
  }
  function workersFree() {
    return Math.max(0, state.workersTotal - workersWorking());
  }
  const availableForShift = w => !w.job && !w.pendingJob && !w.commute && w.role !== 'forester';
  function workersFreeForBuilding() {
    return r.workers.filter(availableForShift).length;
  }
  function getBuildingCost(type) {
    const def = TE.BUILDINGS[type];
    if (!def || !def.cost) return {};
    const c = Object.assign({}, def.cost);
    if (type === 'workers_hut' && hasTech('guild_charter')) {
      c.coins = Math.round(c.coins * 0.8);
      c.logs = Math.round(c.logs * 0.8);
    }
    if (type === 'road' && guideActive()) return {};
    return c;
  }
  function exitRoadKind() {
    const q = TE.QUESTS[quests.i];
    if (!q || !q.goal || q.goal.type !== 'build_exit') return null;
    return q.goal.road || 'road';
  }
  function canAfford(cost) {
    if (!cost) return true;
    for (const [k, v] of Object.entries(cost)) if ((state[k] || 0) < v) return false;
    return true;
  }
  function payCost(cost) {
    if (!cost) return;
    for (const [k, v] of Object.entries(cost)) state[k] = (state[k] || 0) - v;
  }
  const resGen = k => (U.RES[k] && U.RES[k].gen) || k;
  function formatCost(cost) {
    if (!cost) return 'бесплатно';
    return Object.entries(cost).map(([k, v]) => `${v} ${resGen(k)}`).join(', ');
  }
  // После «не хватает» у чисел на 1 (кроме 11) — единственное число.
  const singleGen = {coins:'монеты', logs:'бревна', planks:'доски', sleepers:'шпалы'};
  // Чего именно не хватает: «8 бруса, 12 досок»
  function missingText(cost) {
    return Object.entries(cost || {}).filter(([k, v]) => (state[k] || 0) < v).map(([k, v]) => {
      const n = v - (state[k] || 0);
      const unit = n % 10 === 1 && n % 100 !== 11 && singleGen[k] || resGen(k);
      return n.toLocaleString('ru-RU') + ' ' + unit;
    }).join(', ');
  }
  // Монеты сами не копятся: до пункта их негде взять, после — их даёт продажа брёвен (обращение 8).
  function shortResourceHint(cost) {
    const miss = missingText(cost);
    const needCoins = !!(cost && cost.coins && (state.coins || 0) < cost.coins);
    if (!needCoins) return `Копи ресурсы: нужно ещё ${miss}`;
    const n = cost.coins - Math.floor(state.coins || 0);
    const rest = Object.entries(cost).filter(([k, v]) => k !== 'coins' && (state[k] || 0) < v).map(([k, v]) => `${v - (state[k] || 0)} ${resGen(k)}`).join(', ');
    if (!hasBuilding('loading')) return rest ? `Нужно ещё ${n} монет (их даст Погрузочный пункт) и ${rest}` : `Нужно ещё ${n} монет. Их даст Погрузочный пункт, копить заранее негде.`;
    return rest ? `Продай брёвна на погрузочном пункте: нужно ещё ${n} монет и ${rest}` : `Продай брёвна на погрузочном пункте: нужно ещё ${n} монет`;
  }
  // B-23: возвращает, сколько реально легло на склад (остальное — потеря при полном складе)
  function addWoodResource(key, amount) {
    const before = state[key] || 0;
    state[key] = TE.WOOD_KEYS.includes(key) ? Math.min(state.storageCap, before + amount) : before + amount;
    return Math.max(0, state[key] - before);
  }
  const WOOD_NAMES = { logs: 'брёвен', beams: 'бруса', planks: 'досок', chips: 'щепы', sleepers: 'шпал', paper: 'бумаги' };
  // Положить несколько видов сразу; если склад полон — один тост «склад полон: потеряно …»
  function addWoodBundle(bundle, why) {
    const lost = [];
    for (const k of TE.WOOD_KEYS) {
      if (!bundle || !bundle[k]) continue;
      const put = addWoodResource(k, bundle[k]);
      if (put < bundle[k]) lost.push(`${bundle[k] - put} ${WOOD_NAMES[k]}`);
    }
    if (lost.length) showToast('Склад полон: часть пропала', 'error', `${why ? why + ': ' : ''}потеряно ${lost.join(', ')}. Продай излишки или расширь склад.`);
    return lost.length === 0;
  }
  // B-6: сквозной номер рабочего — никогда не из длины массива
  function nextWorkerId() {
    const maxId = r.workers.reduce((m, w) => Math.max(m, w.id || 0), 0);
    state._wid = Math.max(state._wid || 0, maxId) + 1;
    return state._wid;
  }

  // Защита от софтлока на старте (Шаги 1–3) и строгая блокировка действий не по текущему шагу туториала (Шаги 1–6)
  function getActiveTutorialAllowed() {
    const q = TE.QUESTS[quests.i];
    return (q && q.allowed) ? q.allowed : null;
  }
  const TUTORIAL_HUT_CAP = 2;
  function isBuildAllowedByTutorial(id) {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    // Баланс (пакет 4): с шага 10 открыта вторая Хижина рабочих, но в обучении — не больше двух (лимит 4 — после него)
    if (id === 'workers_hut' && quests.i > 0 && countBuildings('workers_hut') >= TUTORIAL_HUT_CAP) return false;
    // Older saves could lose a workshop by clicking it with the road tool.
    if (['carpenter','water_mill','nursery'].includes(id) && !hasBuilding(id) &&
        TE.QUESTS.slice(0,quests.i).some(q => q.goal.type === 'build' && q.goal.id === id)) return true;
    return Array.isArray(al.builds) && al.builds.includes(id);
  }
  function isTechAllowedByTutorial(id) {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    return Array.isArray(al.techs) && al.techs.includes(id);
  }
  function isChopAllowedByTutorial() {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    return !!al.chop;
  }
  function isTradeAllowedByTutorial() {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    return !!al.trade;
  }
  function showTutorialLockToast() {
    const q = TE.QUESTS[quests.i];
    if (q) showToast('Сначала выполни поручение Гордея', 'info', q.title);
  }

  function isCoinSpendBlockedByTutorial(cost, actionType, targetId) {
    if (!preIncome()) return false;
    if (actionType === 'build' && targetId === 'loading') return false;
    if (actionType === 'build' && targetId === 'workers_hut' && !hasBuilding('workers_hut')) return false;
    const coinCost = (cost && cost.coins) || 0;
    if (coinCost > 0 && state.coins - coinCost < 35) {
      return 'Оставь 35{i:coins} на постройку Погрузочного пункта, чтобы не остаться без дохода!';
    }
    return false;
  }

  // t68u: до первого дохода (Погрузочный пункт ещё не стоит, идёт обучение) монеты тратятся только на обязательное:
  // хижина → склад и дорога к нему → пункт и дорога к нему. Лишние дороги, лопата и снос закрыты, а место склада/пункта
  // принимается, только если на его дорогу и на пункт хватит монет (см. PROJECT_MAP, «Деньги до первого дохода»).
  const LOADING_RESERVE = 35;
  function preIncome() { return !!getActiveTutorialAllowed() && !hasBuilding('loading'); }
  function preIncomeLinkTargets() {
    return map.buildings.filter(b => (b.type === 'storage' || b.type === 'loading') && buildingNeedsRoadLink(b));
  }
  // Цена дороги, которую придётся проложить к зданию type, если поставить его в (x, y): здание ставится на миг и убирается
  function plannedLinkCost(type, x, y) {
    const [sw, sh] = TE.BUILDINGS[type].size, saved = [];
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) { const t = map.at(x + i, y + j); if (t) saved.push([t, t.obj, t.building]); }
    const g = TE.placeBuilding(map, type, x, y);
    let plan = null, need = false;
    try { need = buildingNeedsRoadLink(g); plan = need ? roadLinkPlan(g) : []; }
    finally {
      for (const [t, o, bb] of saved) { t.obj = o; t.building = bb; }
      const k = map.buildings.indexOf(g); if (k >= 0) map.buildings.splice(k, 1);
    }
    if (need && (!plan || !plan.length)) return { coins: Infinity, n: 0 };
    const unit = (getBuildingCost('road') || {}).coins || 0;
    return { coins: (plan || []).length * unit, n: (plan || []).length };
  }
  function preIncomePlaceBlock(type, x, y, cost) {
    if (!preIncome() || (type !== 'storage' && type !== 'loading')) return '';
    const after = state.coins - ((cost && cost.coins) || 0);
    const link = plannedLinkCost(type, x, y);
    const reserve = type === 'storage' ? LOADING_RESERVE : 0;
    if (link.coins === Infinity) return 'Отсюда дорогу не проложить. Поставь здание вплотную к дороге.';
    if (link.coins + reserve > after) {
      const what = type === 'storage' ? ` и ${LOADING_RESERVE} на Погрузочный пункт` : '';
      return `Слишком далеко от дороги: дорога сюда — ${link.n} кл. (${link.coins} мон.), после покупки останется ${after}. Нужны деньги на дорогу${what}, а заработать их пока негде. Поставь ближе к дороге.`;
    }
    return '';
  }

  // ---- Автономные дровосеки и лесничие артели на карте (появляются после постройки Хижины рабочих и Питомника) ----
  let spawnedHutsCount = 0;

  // Дверь хижины рабочих: в доме (home) и у порога (spawn). Хижина 2×3 (w=2, h=3): дверь на длинном фасаде SE (грань x = w),
  // у=1.45 — замер по спрайту house_workers_v2 (2026-11-29). Старые 2×2 — прежние смещения.
  // B-8: цель улучшения склада — одно число из конфига (250 по документу Эпохи 1)
  function storageUpCap() { return TE.ERAS[1].buildings.storage.upgradeCap; }
  function hutDoor(hut) {
    const w = hut.w || 2, h = hut.h || 2;
    if (h > w) return { hx: hut.x + w - 0.4, hy: hut.y + 1.45, sx: hut.x + w + 0.05, sy: hut.y + 1.45, ax: 0, ay: 1, px: hut.x + 1, py: hut.y + 0.9 };
    return { hx: hut.x + 1, hy: hut.y + 1.6, sx: hut.x + 1, sy: hut.y + 1.8, ax: 1, ay: 0, px: hut.x + 1, py: hut.y + 0.8 };
  }
  // Жильё рабочих: Хижина рабочих (+2) и Доходный дом Эпохи 2 (+6) — общие дверь, отдых и окно артели
  const HOME_TYPES = ['workers_hut', 'tenement'];
  const isHome = b => !!b && HOME_TYPES.includes(b.type);
  function syncWorkers() {
    for (const b of map.buildings) stampBuilding(b);
    const huts = map.buildings.filter(isHome);

    // При постройке каждого нового жилья из его дверей выходят рабочие (хижина — 2, доходный дом — 6)
    while (spawnedHutsCount < huts.length) {
      const hut = huts[spawnedHutsCount] || { x: 31, y: 15 };
      spawnedHutsCount++;
      const n = (hut.def && hut.def.workersBonus) || 2;
      for (let k = 0; k < n; k++) {
        if (workersWorking() >= state.workersTotal) break;
        r.workers.push({
          id: nextWorkerId(),
          role: 'woodcutter',
          x: hutDoor(hut).sx + ((k % 2) * 0.4 - 0.2) * hutDoor(hut).ax,
          y: hutDoor(hut).sy + ((k % 2) * 0.4 - 0.2) * hutDoor(hut).ay,
          homeX: hutDoor(hut).hx,
          homeY: hutDoor(hut).hy,
          homeUid: hut.uid || 0,
          target: null,
          state: 'idle',
          resting: true,
          inHut: true,
          chopUntil: 0,
          carryAmount: 0,
          carryUntil: 0,
          movePath: null,
          movePhase: null,
          pathI: 0,
          dirX: 1,
          dirRow: 0,
        });
      }
    }

    while (workersWorking() > state.workersTotal) {
      const active = r.workers.find(w => w.role === 'woodcutter' && !w.job && !w.commute && !w.resting);
      if (!active) break;
      active.resting = true;
      active.inHut = true;
      active.target = null;
      active.state = 'idle';
    }
  }

  // Отправить свободного рабочего из Хижины рабочих на вырубку леса
  function hutDeparture(hut) {
    const roads = bridgeRoads();
    const gate = TE.Logistics.roadTouches(map,hut).find(p => roads.includes(map.at(p.x,p.y)));
    return buildingDoor(hut, gate && {x:gate.x+.5, y:gate.y+.5});
  }
  function cutterReady(preferredHut) {
    const roads = bridgeRoads();
    const idle = r.workers.filter(w => availableForShift(w) && w.resting);
    const reachable = idle.filter(w => {
      const home = hutOf(w);
      if (!home || !onNetwork(home,roads)) return false;
      return w.inHut || workerStartTiles(w).some(p =>
        roads.includes(map.at(p.x,p.y)) || TE.Logistics.isForestTile(map,p.x,p.y));
    });
    const worker = reachable.find(w => w.homeUid === preferredHut?.uid) || reachable.find(w => w.inHut) || reachable[0];
    if (worker) return {worker, hut:hutOf(worker)};
    // Старые сохранения могут хранить размер артели без всех записей рабочих.
    // Восстанавливаем лишь оплаченное свободное место в доступной хижине.
    if (r.workers.length >= state.workersTotal) return null;
    const vacancies = map.buildings.filter(h => isHome(h) && onNetwork(h,roads) &&
      r.workers.filter(w => hutOf(w) === h).length < (h.def.workersBonus || 2));
    const hut = vacancies.includes(preferredHut) ? preferredHut : vacancies[0];
    return hut ? {hut} : null;
  }
  function sendWorkerToWork(preferredHut) {
    if (!hasBuilding('workers_hut')) {
      showToast('Сначала построй Хижину рабочих', 'error');
      return;
    }
    if (!isSendAllowed()) { showTutorialLockToast(); return; }
    if (workersFree() <= 0) {
      showToast('Все рабочие уже отправлены на работу', 'info', 'Свободных рук в хижине сейчас нет.');
      return;
    }
    const ready = cutterReady(preferredHut);
    if (!ready) { showToast('Нет выхода к мосту', 'error', 'Соедини с мостом хижину, где отдыхают рабочие.'); return; }
    const {hut} = ready;
    let w = ready.worker;
    if (!w) {
      w = {id:nextWorkerId(), role:'woodcutter', inHut:true, carryAmount:0, carryUntil:0, chopUntil:0, dirX:1, dirRow:0};
      r.workers.push(w);
    }
    if (w.inHut) {
      const d = hutDeparture(hut);
      w.x = d.x; w.y = d.y;
    }
    w.movePath = null; w.movePhase = null; w.nextPlan = 0; w.pathI = 0;
    if (!w.homeUid) { w.homeUid = hut.uid || 0; w.homeX = hutDoor(hut).hx; w.homeY = hutDoor(hut).hy; }
    w.resting = false;
    w.inHut = false;
    w.restAfter = false;
    w.block = null;
    w.target = null;
    w.state = 'walk';
    if (r.addPopup) r.addPopup(hutDoor(hut).px, hutDoor(hut).py, 'На вырубку!', 'axe', '#b8f58e');
    renderUI();
  }

  // Кто «снаружи и виден», но не рубит: лесничий, рабочий цеха на пути, отдыхающий, застрявший вне хижины (WRK stuck: раньше «Отправить отдыхать» их не видел)
  function restableWorkers() {
    return r.workers.filter(w => {
      if (w.inHut) return false;
      if (w.insideUid) { const jb = map.buildings.find(b => b.uid === w.insideUid); return !!(jb && isCrew(jb, w.id) && jb.problemCode && !['ok', 'no-logs', 'full', 'en-route', 'half-crew', 'no-steam', 'no-chips'].includes(jb.problemCode)); }   // ждёт внутри простаивающего цеха
      return !!(w.job || w.pendingJob || w.commute || (w.resting && w.block) || w.role === 'forester');
    });
  }
  function restableCount() {
    return activeCuttersCount() + restableWorkers().length;
  }
  // Одного конкретного рабочего — отдыхать в его хижину: по дорогам, из любого состояния (дровосек, лесничий, цех, застрявший)
  function restWorker(w, why) {
    if (!w) return false;
    if (w.pendingJob) {
      const b = map.buildings.find(x => x.uid === w.pendingJob);
      if (b) unassignStaff(b,w.id);
      delete w.pendingJob;
    }
    if (w.job) {
      const jb = map.buildings.find(x => x.uid === w.job);
      if (jb && isCrew(jb, w.id)) { w.restAfter = true; unassignStaff(jb, w.id); return true; }   // дойдёт домой по дороге и ляжет отдыхать
      w.job = 0; w.jobType = null; w.insideUid = 0;   // «осиротевшая» привязка: здания нет или слот у другого
    }
    w.commute = null; w.path = null; w.insideUid = 0; w.commuteWait = false; w.restAfter = false;
    w.role = 'woodcutter';
    const hut = hutOf(w);
    if (hut && !w.homeUid) { w.homeUid = hut.uid || 0; w.homeX = hutDoor(hut).hx; w.homeY = hutDoor(hut).hy; }
    w.resting = true;
    w.inHut = false;
    w.target = null;
    w.state = 'return_home';
    w.block = null;
    w.movePath = null; w.movePhase = null; w.nextPlan = 0;
    return true;
  }
  // Отправить одного работающего дровосека отдыхать обратно в Хижину рабочих
  function sendWorkerToRest(preferredHut, onlyWorker) {
    const activeList = r.workers.filter(w => w.role === 'woodcutter' && !w.job && !w.pendingJob && !w.commute && !w.resting);
    let w = null;
    if (onlyWorker) w = onlyWorker;
    else if (activeList.length) {
      // B-7: отдыхать идёт в СВОЮ хижину (из окна хижины — сначала её рабочие); B-21: сперва тот, кто без бревна
      const pref = isHome(preferredHut) ? preferredHut : null;
      const ordered = activeList.slice().sort((a, c) => ((pref && a.homeUid === pref.uid ? 0 : 2) + (a.carryAmount ? 1 : 0)) - ((pref && c.homeUid === pref.uid ? 0 : 2) + (c.carryAmount ? 1 : 0)));
      w = ordered[0];
    } else {
      // Дровосеков на делянке нет — берём любого, кто стоит/ходит снаружи (лесничий, застрявший, идущий в цех); сначала тех, кто стоит
      const cand = restableWorkers().filter(x => !(x.resting && x.movePhase === 'home' && x.movePath)).sort((a, c) => ((a.insideUid ? 2 : 0) + (a.state === 'idle' ? 0 : 1)) - ((c.insideUid ? 2 : 0) + (c.state === 'idle' ? 0 : 1)));
      w = cand[0] || null;
    }
    if (!w) {
      showToast('Никто из рабочих сейчас не работает снаружи', 'info', 'Все отдыхают в хижине или работают внутри цехов. Рабочего цеха снимают в окне цеха.');
      return;
    }
    restWorker(w, 'ui');
    if (r.addPopup) r.addPopup(w.x, w.y, 'В хижину', 'home', '#ffe7b0');
    renderUI();
  }

  function stampBuilding(b) {
    if (!b || !b.def || b.def.isRoad) return b;
    if (!b.uid) b.uid = ++state._bid;
    if (!b.staffList) {
      // Смена — b.staffList; b.staff / b.staffArrived читают первый слот (весь код Эпохи 1 работает с одним рабочим)
      b.staffList = [];
      Object.defineProperty(b, 'staff', { configurable: true, enumerable: true, get() { return this.staffList[0] ? this.staffList[0].id : 0; } });
      Object.defineProperty(b, 'staffArrived', { configurable: true, enumerable: true,
        get() { return !!(this.staffList[0] && this.staffList[0].arrived); },
        set(v) { if (this.staffList[0]) this.staffList[0].arrived = !!v; } });
    }
    return b;
  }
  function guideActive() {
    const q = TE.QUESTS[quests.i];
    return !!(q && q.goal && q.goal.type === 'road_guide');
  }
  function exitActive() {
    const q = TE.QUESTS[quests.i];
    return !!(q && q.goal && q.goal.type === 'build_exit');
  }
  // Клетки запланированной дороги (учебная / тракт) под следом здания w×h с углом (x, y)
  function plannedRoadUnder(list, x, y, w, h) {
    return (list || []).some(t => t.x >= x && t.x < x + w && t.y >= y && t.y < y + h);
  }
  function canLayGuide(x, y) {
    const t = map.at(x, y);
    if (!t) return false;
    const O = TE.OBJ, Tn = TE.TERRAIN;
    if (TE.isRoadObj(t.obj)) return true;
    if (t.obj === O.BRIDGE || t.terrain === Tn.WATER) return false;
    if (t.side === 'south') return false; // лесная зона: дорог нет
    if (t.obj === O.BUILDING || t.obj === O.MEGA_RES || t.obj === O.TREE || t.obj === O.RARE_TREE || t.obj === O.STUMP) return false;
    return true;
  }
  // B-4 (прим.): ручная/«Построить дорогу» — только по открытым клеткам. Раньше путь шёл через туман, paveList молча
  // пропускал эти клетки, и здание (питомник) оставалось на обрывке дороги: «Рабочий на месте» + «нет дороги до склада».
  function canLayOpen(x, y) {
    if (!canLayGuide(x, y)) return false;
    const t = map.at(x, y);
    return TE.isRoadObj(t.obj) || fog.get(x, y) === 2;
  }
  function revealTiles(tiles) {
    const chunks = [];
    for (const t of tiles || []) chunks.push([Math.floor(t.x / cfg.map.chunk), Math.floor(t.y / cfg.map.chunk)]);
    if (chunks.length) fog.reveal(chunks);
  }
  function bridgeGate() {
    const br = map.bridge || { x: cfg.bridge.x, w: 2, y0: 18 };
    return { x: br.x, y: Math.floor(br.y0), w: br.w || 2, h: 1 };
  }
  function ensureGuideRoad() {
    if (!guideActive()) return;
    if (state.guideRoad && state.guideRoad.length) return;
    const hut = map.buildings.find(b => b.type === 'workers_hut');
    if (!hut || !map.bridge) return;
    const raw = TE.Logistics.planGuide(map, hut, bridgeGate(), canLayGuide) || [];
    state.guideRoad = raw.filter(t => {
      const tile = map.at(t.x, t.y);
      return tile && tile.obj !== TE.OBJ.BRIDGE;
    });
    revealTiles(state.guideRoad);
    if (!state.guideRoad.length) showToast('Нет прохода к мосту', 'error', 'Между хижиной и мостом сплошной лес. Поставь хижину на открытой траве ближе к мосту.');
  }
  function exitGate() {
    const Tn = TE.TERRAIN;
    for (let y = 1; y < map.H - 1; y++) {
      const t = map.at(map.W - 2, y);
      if (t && t.side === 'north' && t.terrain !== Tn.WATER) return { x: map.W - 2, y, w: 1, h: 1 };
    }
    return { x: map.W - 2, y: 8, w: 1, h: 1 };
  }
  function ensureExitRoad() {
    if (!exitActive()) return;
    const loading = map.buildings.find(b => b.type === 'loading');
    const from = loading || map.buildings.find(b => b.type === 'workers_hut') || map.buildings.find(b => b.type === 'forester_hut');
    const fromKey = from ? `${from.type}:${from.uid || 0}:${from.x},${from.y}` : '';
    if (state.exitPlanned && state.exitRoad && state.exitFromKey === fromKey) return;
    const gate = exitGate();
    const raw = (from && TE.Logistics.planGuide(map, from, gate, canLayGuide)) || [];
    state.exitRoad = raw.filter(t => {
      const tile = map.at(t.x, t.y);
      return tile && tile.obj !== TE.OBJ.BRIDGE;
    });
    if (state.exitRoad.length && !state.exitRoad.some(t => t.x === gate.x && t.y === gate.y) && canLayGuide(gate.x, gate.y)) {
      state.exitRoad.push({ x: gate.x, y: gate.y });
    }
    state.exitBlockers = [];
    for (const b of map.buildings) b.exitBlock = false;
    if (!state.exitRoad.length && from) {
      const through = TE.Logistics.planGuide(map, from, gate, (x, y) => {
        const t = map.at(x, y);
        if (!t || t.terrain === TE.TERRAIN.WATER || t.obj === TE.OBJ.BRIDGE) return false;
        if (t.obj === TE.OBJ.BUILDING) return true;
        return canLayGuide(x, y);
      }) || [];
      const seen = new Set();
      for (const p of through) {
        const t = map.at(p.x, p.y);
        if (t && t.building && !seen.has(t.building.uid || t.building)) {
          seen.add(t.building.uid || t.building);
          state.exitBlockers.push(t.building.uid || 0);
          t.building.exitBlock = true;
        }
      }
    }
    revealTiles(state.exitRoad);
    state.exitPlanned = true;
    state.exitFromKey = fromKey;
    if (!state.exitRoad.length && state.exitBlockers.length) showToast('Нет места для тракта', 'error', 'На пути здание. Снеси его — подсветка проложится до края карты.');
    else if (!state.exitRoad.length) showToast('Нет прохода к краю карты', 'error', 'Дорога кладётся на траву. Сплошной лес до края не пробить.');
  }
  function hutOf(w) {
    if (w.homeUid) {
      const byId = map.buildings.find(b => b.uid === w.homeUid);
      if (byId) return byId;
    }
    return map.buildings.find(b => isHome(b) && Math.abs(hutDoor(b).hx - w.homeX) < 1.2 && Math.abs(hutDoor(b).hy - w.homeY) < 1.2)
      || map.buildings.find(isHome);
  }
  function isSendAllowed() {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    return !!al.send;
  }
  function isStaffAllowed(type) {
    const al = getActiveTutorialAllowed();
    if (!al) return true;
    return Array.isArray(al.staff) && al.staff.includes(type);
  }
  function staffAction(slot) {
    return slot?.pending ? 'Отменить назначение' : slot?.arrived ? 'Снять рабочего' : 'Вернуть с дороги';
  }
  // A reservation occupies one slot, but confers neither a job nor production.
  // The worker's current delivery route, position and phase survive this call.
  function reserveAfterDelivery(w, b, slot) {
    slot.pending = true; slot.arrived = false;
    w.pendingJob = b.uid;
    w.job = 0; w.jobType = null; w.commute = null; w.commuteWait = false; w.path = null;
    w.insideUid = 0; w.restAfter = false; w.resting = false;
    w.role = 'woodcutter'; w.target = null;
    if (w.movePhase !== 'carry' || !w.movePath?.length) {
      w.movePath = null; w.movePhase = null; w.pathI = 0; w.state = 'idle'; w.nextPlan = 0;
    }
    w.inHut = false;
  }
  function startShift(w,b,slot,path) {
    if (w.carryAmount > 0) return;
    delete slot.pending; delete w.pendingJob;
    w.job = b.uid; w.jobType = b.type; w.commute = 'toJob';
    w.path = path ? pathIntoBuilding(path,b) : null;
    w.pathI = 0; w.commuteWait = !path;
    if (w.inHut && path) {
      const door = buildingDoor(hutOf(w),w.path[0]);
      w.x = door.x; w.y = door.y;
    }
    w.insideUid = 0; w.inHut = false; w.restAfter = false; w.resting = false;
    w.role = 'woodcutter'; w.target = null; w.movePath = null; w.movePhase = null;
    w.block = path ? null : 'no-road-job'; w.state = path ? 'walk' : 'idle'; w.nextPlan = 0;
  }
  function resumeAfterDelivery(w) {
    if (!w.pendingJob || w.carryAmount > 0) return;
    const b = map.buildings.find(x => x.uid === w.pendingJob);
    const slot = b?.staffList?.find(s => s.id === w.id && s.pending);
    if (!slot) { delete w.pendingJob; return; }
    const goals = new Set(TE.Logistics.roadTouches(map,b).map(p => p.x+','+p.y));
    startShift(w,b,slot,goals.size ? workerRoute(w,goals) : null);
  }
  function assignStaff(b) {
    if (!b || !b.def || !b.def.staffSlot || !map.buildings.includes(b)) return false;
    if (!isStaffAllowed(b.type)) { showTutorialLockToast(); return false; }
    if (crewCount(b) >= crewSlots(b)) {
      const one = crewSlots(b) === 1;
      showToast(one ? 'Место занято' : 'Смена укомплектована', 'info', one ? (b.staffArrived ? 'Сначала сними рабочего.' : b.staffList[0].pending ? 'Сначала рабочий сдаст брёвна на склад.' : 'Он уже в пути.') : 'Все места заняты. Сначала сними кого-нибудь.');
      return false;
    }
    if (!TE.Logistics.linkedToHub(map,b)) { showToast('Нет дороги', 'error', 'Сначала соедини здание с сетью дорог.'); return false; }
    const pool = r.workers.filter(availableForShift);
    pool.sort((a, c) => (a.resting === c.resting ? 0 : a.resting ? 1 : -1));
    if (!pool.length) { showToast('Нет свободного рабочего', 'error', 'Построй ещё хижину (+2) или сними человека с другого цеха.'); return false; }
    // B-10: путь от того места, где рабочий сейчас (лес, мост, дорога), без прыжка к хижине; берём ближайшего.
    // A carrier cut off from a depot may still reserve a shift and wait
    // for repairs. Prefer someone with a clear route in that case.
    let chosen = null, path = null, best = 1e9;
    const goalsB = new Set(TE.Logistics.roadTouches(map, b).map(p => p.x + ',' + p.y));
    for (const w of pool) {
      const h = hutOf(w);
      const p = (w.inHut || !goalsB.size) ? (h && TE.Logistics.pathBetween(map, h, b)) : workerRoute(w, goalsB);
      if (!p?.length && !w.carryAmount) continue;
      const score = (p?.length || map.tiles.length) + (w.carryAmount ? 3 : 0) + (w.resting ? 0.5 : 0);
      if (score < best) { best = score; chosen = w; path = p; }
    }
    if (!chosen) { showToast('Нет дороги', 'error', 'Проложи дорогу от хижины этого рабочего до здания. Без дороги он не выйдет.'); return false; }
    stampBuilding(b);
    const slot = {id:chosen.id,arrived:false};
    b.staffList.push(slot);
    if (chosen.carryAmount > 0) reserveAfterDelivery(chosen,b,slot);
    else startShift(chosen,b,slot,path);
    refreshProblems();
    renderUI();
    return true;
  }
  // wid — снять конкретного рабочего смены; без него снимается последний привязанный
  function unassignStaff(b, wid) {
    if (!b || !map.buildings.includes(b) || !crewCount(b)) return false;
    const k = wid ? b.staffList.findIndex(s => s.id === wid) : b.staffList.length - 1;
    if (k < 0) return false;
    const slot = b.staffList.splice(k, 1)[0];
    const w = r.workers.find(x => x.id === slot.id);
    if (slot.pending) {
      if (w?.pendingJob === b.uid) delete w.pendingJob;
      refreshProblems(); checkQuest(); renderUI();
      return true;
    }
    if (w) {
      const hut = hutOf(w);
      const wasInside = w.insideUid === b.uid;   // A forester may be working across the river.
      // B-32: «Вернуть с дороги» — путь домой от клетки, где рабочий сейчас, а не по прямой от цеха сквозь здания
      let back = (hut && wasInside) ? TE.Logistics.pathBetween(map, b, hut) : null;
      if (!wasInside && hut) {
        const goalsH = new Set(TE.Logistics.roadTouches(map, hut).map(p => p.x + ',' + p.y));
        const fromHere = goalsH.size ? workerRoute(w, goalsH) : null;
        if (fromHere && fromHere.length) back = fromHere;
      }
      w.job = 0;
      w.jobType = null;
      w.role = 'woodcutter';
      w.target = null;
      w.resting = false;
      w.inHut = false;
      w.insideUid = 0;
      // Выходит из ЭТОГО здания (баг 6): с двери, обращённой к дороге, а не из своей хижины
      const first = back && back.length ? { x: back[0].x + 0.5, y: back[0].y + 0.5 } : null;
      if (wasInside && first) { const d = buildingDoor(b, first); w.x = d.x; w.y = d.y; }
      w.movePath = null; w.movePhase = null; w.pathI = 0; w.block = null;
      w.commuteWait = false; w.nextPlan = 0; w.state = 'idle';
      if (back && back.length) {
        w.commute = 'toHome';
        w.path = pathIntoBuilding(back, hut);
      } else {
        w.commute = 'toHome'; w.commuteWait = true; w.path = null;
        workerBlock(w, simLast, 'no-road-home');
        showToast('Рабочий ждёт у дороги','info','Соедини хижину с рабочим. Он продолжит путь сам.');
      }
    }
    checkQuest();
    renderUI();
    return true;
  }
  const NO_STORAGE_CAP = 50;   // лимит без склада (прежнее число из demolishBuilding, не меняли)
  // Почему здание нельзя снести по правилам эпохи (не урока): последняя хижина, склад с запасами выше лимита без склада
  function demolishBlockReason(b) {
    if (!b) return '';
    if (isHome(b) && r.workers.some(w => hutOf(w) === b && w.carryAmount > 0))
      return 'Дождись, пока рабочие этой хижины сдадут брёвна на склад.';
    if (state.era === 1 && ['storage','loading','workers_hut'].includes(b.type)) {
      if (state.guildDebt?.coins || state.guildDebt?.logs) return 'Сначала погаси аванс гильдии поставками леса и выручкой.';
      if (b.type === 'workers_hut' && onNetwork(b, bridgeRoads()) &&
          !map.buildings.some(h => h !== b && h.type === b.type && onNetwork(h, bridgeRoads()))) {
        return 'Сначала соедини с мостом другую хижину рабочих.';
      }
    }
    if (b.type === 'workers_hut' && map.buildings.filter(x => x.type === 'workers_hut').length <= 1) {
      return 'Последнюю хижину рабочих сносить нельзя: без неё не будет ни людей, ни дохода.';
    }
    if (b.type === 'storage' && map.buildings.filter(x => x.type === 'storage').length <= 1) {
      const over = TE.WOOD_KEYS.filter(k => (state[k] || 0) > NO_STORAGE_CAP);
      if (over.length) return `На складе больше ${NO_STORAGE_CAP} (${over.map(k => WOOD_NAMES[k]).join(', ')}). Продай или пусти в дело излишки — иначе они пропадут.`;
    }
    return '';
  }
  function canDemolish(b) {
    if (!b || !b.def || b.def.noDemolish || b.type === 'forester_hut') return false;
    if (demolishBlockReason(b)) return false;
    if (!getActiveTutorialAllowed()) return true;
    if (preIncome()) return false;   // t68u: снос монеты не возвращает, а до пункта их не заработать
    return exitActive() && (state.exitBlockers || []).includes(b.uid);
  }
  function demolishBuilding(b) {
    if (!b || !map.buildings.includes(b)) return false;
    if (b.def.noDemolish || b.type === 'forester_hut') { showToast('Штаб сносить нельзя', 'error'); return false; }
    const why = demolishBlockReason(b);
    if (why) { showToast('Снести нельзя', 'error', why); return false; }
    if (!canDemolish(b)) { showToast('Снос закрыт на время урока', 'info', b.exitBlock ? '' : 'Снести можно здание, которое перекрыло тракт до края карты, и всё — после обучения.'); return false; }
    if (exitActive()) { state.exitPlanned = false; state.exitRoad = null; }
    for (let n = crewCount(b); n > 0; n--) unassignStaff(b);
    const def = b.def;
    if (isHome(b)) {
      state.workersTotal = Math.max(0, state.workersTotal - (def.workersBonus || 0));
      // B-7: только рабочие ЭТОЙ хижины (по homeUid; по координатам — лишь у старых без homeUid)
      const mine = r.workers.filter(w => w.homeUid ? w.homeUid === b.uid : (Math.abs(w.homeX - hutDoor(b).hx) < 1.2 && Math.abs(w.homeY - hutDoor(b).hy) < 1.2));
      for (const w of mine) {
        if (w.job) {
          const job = map.buildings.find(x => x.uid === w.job);
          if (job && job.staffList) job.staffList = job.staffList.filter(s => s.id !== w.id);
        }
        const i = r.workers.indexOf(w);
        if (i >= 0) r.workers.splice(i, 1);
      }
    }
    for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) {
      const t = map.at(b.x + i, b.y + j);
      if (t && t.building === b) { t.obj = TE.OBJ.NONE; t.building = null; }
    }
    const idx = map.buildings.indexOf(b);
    if (idx >= 0) map.buildings.splice(idx, 1);
    if (isHome(b)) spawnedHutsCount = map.buildings.filter(isHome).length;
    const cost = b.paid || def.cost || {};   // B-22: 100% от заплаченного, а не от полной цены
    // B-9: склад сносится только при запасах ≤ лимита без склада, улучшение (state.storageUpgraded) сохраняется
    if (b.type === 'storage' && !hasBuilding('storage')) state.storageCap = NO_STORAGE_CAP;
    const fullOk = addWoodBundle(cost, 'Возврат за снос');   // B-23: при полном складе — тост с потерей
    if (cost.stone) state.stone += cost.stone;
    if (selected === b) selectBuilding(null);
    if (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()) TE.Windows.close();
    const where = hasBuilding('storage') ? 'на склад' : 'к штабу';
    if (fullOk) showToast(`Снесено: ${def.name}`, 'info', `Материалы вернулись ${where}. Монеты не возвращаются.`);
    fog.recompute();
    rerouteWorkers(); refreshProblems();
    if (state.era === 1 && ['storage','loading','workers_hut'].includes(b.type) && repairPlan()) {
      showToast('Снабжение нарушено', 'info', 'Открой «Торговля» для восстановления. Недостающее гильдия примет из следующих поставок.');
    }
    syncBuildingLevels();
    checkQuest();
    renderUI();
    return true;
  }
  function refreshProblems() {
    const keep = logsReserved();
    const network = TE.Logistics.roadNetwork(map);
    for (const w of r.workers) if (w.pendingJob) {
      const b = map.buildings.find(x => x.uid === w.pendingJob);
      if (w.job || !crewSlots(b) || !isCrew(b,w.id)) delete w.pendingJob;
    }
    for (const b of map.buildings) {
      // A slot in an old save is only valid if its worker still reports here.
      if (b.staffList?.length) {
        for (let i = b.staffList.length - 1; i >= 0; i--) {
          const slot = b.staffList[i];
          const w = r.workers.find(w => w.id === slot.id && (w.job === b.uid || w.pendingJob === b.uid));
          if (!w || b.staffList.findIndex(s => s.id === slot.id) !== i) b.staffList.splice(i,1);
          else if (w.carryAmount > 0 && (w.job || !slot.pending || w.inHut || w.resting || w.commute)) reserveAfterDelivery(w,b,slot);
          else if (w.pendingJob === b.uid) {
            slot.arrived = false; slot.pending = true;
            if (!w.carryAmount) resumeAfterDelivery(w);
          }
          else if (w.commute !== 'atJob' && w.commute !== 'toJob') {
            slot.arrived = false; w.commute = 'toJob'; w.commuteWait = true; w.nextPlan = 0; w.insideUid = 0;
          } else { delete slot.pending; slot.arrived = w.commute === 'atJob'; }
        }
      }
      const p = guideActive() && isHome(b) ? null : TE.Logistics.problemOf(map, state, b, keep, network);
      if (p?.code === 'en-route') {
        const incoming = r.workers.find(w => w.pendingJob === b.uid || (w.job === b.uid && w.commuteWait));
        if (incoming?.pendingJob) {
          p.short = 'Сначала доставка';
          p.text = 'Рабочий придёт после сдачи брёвен. ' + (BLOCK_TEXT[incoming.block] || 'Груз в пути') + '.';
        } else if (incoming) {
          p.short = 'Рабочий ждёт дорогу';
          p.text = 'Соедини рабочего с цехом. Он продолжит путь сам.';
        }
      }
      b.problemCode = p ? p.code : null;
      b.problemBlink = p ? p.blink : null;
      b.problemText = p ? p.text : '';
      b.problemShort = p ? p.short : '';
      // Карта, карточка и окно цеха показывают одну причину. Код логистики не меняем.
      if (isReady(b) && (b.type === 'carpenter' || b.type === 'water_mill')) {
        const wait = workshopWait(b, keep);
        if (!wait) continue;
        [b.problemShort, b.problemText] = wait;
        b.problemBlink = 'yellow';
      }
    }
  }
  function isReady(b) {
    return !!(b && (b.problemCode === 'ok' || b.problemCode === 'no-logs' || b.problemCode === 'full' || b.problemCode === 'half-crew' || b.problemCode === 'no-steam' || b.problemCode === 'no-chips'));
  }
  function nurseryActive() {
    return map.buildings.some(b => b.type === 'nursery' && b.staffArrived && TE.Logistics.linkedToHub(map, b));
  }
  function stepAlongRoad(w, dt) {
    const dest = w.path && w.path[w.pathI];
    // A missing route in an old save is not proof of arrival.
    if (!dest) { w.commuteWait = true; w.nextPlan = 0; return; }
    const dx = dest.x - w.x, dy = dest.y - w.y, dist = Math.hypot(dx, dy);
    const speed = 1.35 * getWorkerTileSpeedMult(w.x, w.y);
    if (dist < 0.08) {
      w.x = dest.x; w.y = dest.y; w.pathI++;
      if (!w.path || w.pathI >= w.path.length) finishCommute(w);
      return;
    }
    const step = Math.min(dist, speed * dt);
    w.x += (dx / dist) * step;
    w.y += (dy / dist) * step;
    w.state = 'walk';
    const la = lookAhead(w, w.path, w.pathI);
    if (!bridgeFace(w, pathGoalY(w.path), la.dy)) faceAlong(w, la.dx, la.dy, dt);
  }
  // Лесничему нужен путь от питомника до склада. Верстак в этой цепочке не участвует.
  function nurseryBlocked(b) {
    return !!(b && b.problemCode && !isReady(b));
  }
  function finishCommute(w) {
    if (w.commute === 'toJob') {
      const b = map.buildings.find(x => x.uid === w.job);
      w.path = null; w.pathI = 0;
      if (!b) { w.commute = null; w.job = 0; w.role = 'woodcutter'; return; }
      w.commute = 'atJob';
      w.role = b.type === 'nursery' ? 'forester' : 'woodcutter';
      w.state = 'idle';
      // Зашёл в здание: на карте не виден, над зданием значок рабочего (лесничий питомника работает снаружи)
      if (w.role !== 'forester' || nurseryBlocked(b)) w.insideUid = b.uid;   // лесничий при простое питомника ждёт внутри (скрыт, значок на здании), а не стоит в лесу
      if (w.role === 'forester') { w.movePath = null; w.movePhase = null; w.target = null; w.nextPlan = 0; }
      const slot = (b.staffList || []).find(s => s.id === w.id);
      const wasArrived = !!(slot && slot.arrived);
      if (slot) slot.arrived = true;
      if (!wasArrived && r.addPopup) r.addPopup(b.x + 0.6, b.y + 0.2, 'На месте', 'flag', '#cfe7a6');
      checkQuest();
      renderUI();
    } else {
      w.commute = null; w.job = 0; w.jobType = null; w.path = null;
      w.role = 'woodcutter'; w.resting = false; w.inHut = false; w.state = 'idle'; w.target = null;
      // B-4: пришёл домой — встаёт у двери своей хижины, чтобы следующий путь начинался со всех дорог хижины
      const home = hutOf(w);  // The path ends at the actual entrance, with no jump to another wall.
      if (w.restAfter) {   // «Отправить отдыхать» рабочему цеха/лесничему: дошёл домой — отдыхает в хижине
        w.restAfter = false;
        if (home) { w.x = hutDoor(home).hx; w.y = hutDoor(home).hy; w.resting = true; w.inHut = true; if (r.addPopup) r.addPopup(w.homeX, w.homeY - 0.3, 'Отдыхает', 'home', '#cfe7a6'); }
      }
      checkQuest();
    }
  }
  function debugPave(a, bld) {
    if (!a || !bld) return;
    const path = TE.Logistics.planGuide(map, a, bld, canLayGuide) || [];
    revealTiles(path);
    for (const t of path) {
      const tile = map.at(t.x, t.y);
      if (!tile || TE.isRoadObj(tile.obj) || tile.obj === TE.OBJ.BRIDGE) continue;
      if (!TE.canPlaceBuilding(map, fog, 'road', t.x, t.y).ok) continue;
      TE.placeBuilding(map, 'road', t.x, t.y);
      state.dirtRoadCount++;
    }
  }
  function debugArrive(b) {
    if (!adminSession()) return;
    if (!b) return;
    stampBuilding(b);
    const hut = map.buildings.find(h => h.type === 'workers_hut');
    const hubB = TE.Logistics.hub(map);
    debugPave(hut, b);
    if (hubB) debugPave(b, hubB);
    while (crewCount(b) < crewSlots(b) && assignStaff(b)) { /* добираем смену */ }
    for (const s of b.staffList) {
      if (s.pending) continue;
      const w = r.workers.find(x => x.id === s.id);
      if (w) {
        w.commute = 'atJob'; w.path = null; w.resting = false; w.inHut = false;
        w.x = b.x + b.w / 2; w.y = b.y + b.h / 2;
        w.role = b.type === 'nursery' ? 'forester' : 'woodcutter';
      }
      s.arrived = true;
    }
  }

  // Автоматическое обновление визуальных уровней зданий (lvl1..3) по мере развития гильдии
  // Одинаковый уровень рисунка на этапе выбора места и после постройки.
  function visualLevel(type, current = 1) {
    if (type === 'storage') {
      const lv = storageLvl();
      return lv >= 3 ? lv : (lv === 2 ? (state.era >= 2 ? 3 : 2) : 1);
    }
    if (type === 'forester_hut') return state.hqUpgraded ? 2 : 1;
    if (type === 'loading') return state.era >= 2 ? 3 : (hasTech('wholesale_wagons') ? 2 : 1);
    if (type === 'carpenter') return hasTech('water_wheel') ? 3 : (hasTech('forestry') ? 2 : 1);
    if (type === 'nursery') return state.saplingsPlanted >= 10 ? 3 : (state.saplingsPlanted >= 5 ? 2 : 1);
    return current;
  }
  function syncBuildingLevels() {
    for (const b of map.buildings) b.level = visualLevel(b.type, b.level);
  }

  function findNearestOpenTree(wx, wy, takenSet) {
    const O = TE.OBJ;
    let best = null, bestD = 1e9;
    for (const t of map.tiles) {
      if (t.obj !== O.TREE && t.obj !== O.RARE_TREE) continue;
      if (fog.get(t.x, t.y) !== 2) continue;
      const key = `${t.x},${t.y}`;
      if (takenSet.has(key)) continue;
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  function findNearestStumpForPlanting(wx, wy, takenSet) {
    const O = TE.OBJ;
    let best = null, bestD = 1e9;
    for (const t of map.tiles) {
      if (t.obj !== O.STUMP || t.hasSapling) continue;
      if (fog.get(t.x, t.y) !== 2) continue;
      const key = `${t.x},${t.y}`;
      if (takenSet.has(key)) continue;
      const d = Math.hypot(t.x - wx, t.y - wy);
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  // Сколько дровосеков на вырубке держат бревно (шаг 4: «срубили и ждут склад»)
  function holdingCuttersCount() {
    return r.workers.filter(w => w.role === 'woodcutter' && !w.job && !w.resting && (w.carryAmount || 0) > 0).length;
  }
  // Склад связан дорогой с мостом — дровосеки могут донести брёвна
  function storageLinked() {
    return !!connectedBuilding('storage');
  }
  function storageDepot() {
    return map.buildings.find(b => b.type === 'storage');
  }
  // Never switch components just because a walker is next to a hut.
  // The active doorway is the road-facing point just inside the footprint.
  function workerStartTiles(w) {
    const x = Math.floor(w.x), y = Math.floor(w.y);
    if (TE.Logistics.isWalkTile(map, x, y)) return [{ x, y }];
    const b = map.at(x,y)?.building;
    if (b) {
      const exits = TE.Logistics.roadTouches(map,b);
      const doorway = exits.find(p => Math.hypot(p.x+.5-w.x,p.y+.5-w.y) < .64);
      return doorway ? [doorway] : exits;  // old saves may be inside the warehouse
    }
    // Клетку под ногами убрали лопатой: сходит на соседнюю проходимую
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).filter(p => TE.Logistics.isWalkTile(map, p.x, p.y));
  }
  // Кратчайший путь: свободно по лесу (южный берег), вне леса — только дорога и мост
  function workerRoute(w, goalSet) {
    const starts = workerStartTiles(w);
    if (!starts.length) return null;
    return TE.Logistics.walkRoute(map, starts, goalSet);
  }
  // Рубка/посадка: ступни у переднего (нижнего на экране) угла клетки дерева — дерево не перекрывает рабочего.
  // Рабочий рисуется ступнями ровно в своей точке (баг 3), поэтому последняя точка пути — не центр клетки дерева, а её передний угол.
  function standInFront(path, t) {
    if (!path || !path.length) return;
    path[path.length - 1] = { x: t.x + 0.92, y: t.y + 0.92 };
  }
  // Дверь здания для входа/выхода (баг 6): точка на краю следа здания, ближайшая к клетке дороги, чуть внутри.
  function buildingDoor(b, from) {
    const fx = from ? from.x : b.x + b.w / 2, fy = from ? from.y : b.y + b.h + 0.5;
    return { x: Math.min(b.x + b.w - 0.12, Math.max(b.x + 0.12, fx)), y: Math.min(b.y + b.h - 0.12, Math.max(b.y + 0.12, fy)) };
  }
  // Путь в здание: клетки дороги (центры) + дверь здания в конце
  function pathIntoBuilding(path, b) {
    const pts = path.map(p => ({ x: p.x + 0.5, y: p.y + 0.5 }));
    if (b && pts.length) pts.push(buildingDoor(b, pts[pts.length - 1]));
    return pts;
  }
  function setWorkerMovePath(w, goalSet, finalPt) {
    const path = workerRoute(w, goalSet);
    if (!path || !path.length) { w.movePath = null; w.pathI = 0; return false; }
    w.movePath = path.map(p => ({ x: p.x + 0.5, y: p.y + 0.5 }));
    if (finalPt) w.movePath.push(finalPt);
    w.pathI = 0;
    return true;
  }
  const BLOCK_TEXT = {
    'full': 'Склад полон',
    'no-road': 'Нет дороги до склада',
    'no-depot': 'Нет склада',
    'no-trees': 'Нет деревьев',
    'no-road-home': 'Нет дороги до хижины',
    'wait-storage': 'Ждёт склад',
    'no-road-job': 'Нет дороги до цеха',
    'wait-road': 'Ждёт дорогу до склада',
    'no-stumps': 'Нет пней для посадки',
    'nursery-idle': 'Питомник простаивает',
  };
  const BLOCK_CALM = { 'wait-storage': 1, 'wait-road': 1, 'no-stumps': 1 };
  function workerBlock(w, now, code) {
    w.state = 'idle';
    w.block = code;
    if (!w.blockPopupAt || now - w.blockPopupAt > 5000) {
      w.blockPopupAt = now;
      if (r.addPopup) r.addPopup(w.x, w.y - 0.5, BLOCK_TEXT[code] || code, BLOCK_CALM[code] ? 'logs' : 'axe', BLOCK_CALM[code] ? '#ffe7b0' : '#ffb3a0');
    }
  }
  function walkWoodcutterToward(w, dt, finalX, finalY, br, bridgeX0, bridgeX1, speed, onArrive) {
    const laneX = br.x + (w.id % 2 === 0 ? 0.65 : 1.35);
    const rMid = TE.riverY(laneX);
    const northGateY = rMid - TE.RIVER_HALF - 0.85;
    const southGateY = rMid + TE.RIVER_HALF + 0.85;
    const wRiverY = TE.riverY(w.x);
    const destRiverY = TE.riverY(finalX);
    const onBridgeX = (w.x >= bridgeX0 && w.x <= bridgeX1);
    let tx = finalX, ty = finalY;
    if (w.y < wRiverY && finalY > destRiverY) {
      if (!onBridgeX && w.y < northGateY + 0.4) { tx = laneX; ty = northGateY; }
      else if (w.y < southGateY - 0.15) { tx = laneX; ty = southGateY; }
    } else if (w.y > wRiverY && finalY < destRiverY) {
      if (!onBridgeX && w.y > southGateY - 0.4) { tx = laneX; ty = southGateY; }
      else if (w.y > northGateY + 0.15) { tx = laneX; ty = northGateY; }
    }
    const dx = tx - w.x, dy = ty - w.y, dist = Math.hypot(dx, dy);
    const isFinalGoal = (tx === finalX && ty === finalY);
    if (isFinalGoal && dist < 0.35) { onArrive(); return; }
    if (dist > 1e-4) {
      w.state = 'walk';
      const step = Math.min(dist, speed * dt);
      let nx = w.x + (dx / dist) * step;
      let ny = w.y + (dy / dist) * step;
      const nRiverY = TE.riverY(nx);
      const waterMargin = TE.RIVER_HALF + 0.25;
      if ((nx < bridgeX0 || nx > bridgeX1) && Math.abs(ny - nRiverY) < waterMargin) {
        ny = (w.y <= wRiverY) ? (nRiverY - waterMargin) : (nRiverY + waterMargin);
      }
      w.x = nx;
      w.y = ny;
      if (!bridgeFace(w, finalY, dy)) faceAlong(w, dx, dy, dt);
    }
  }

  function stepWorkerMove(w, dt) {
    if (!w.movePath || w.pathI >= w.movePath.length) return true;
    const dest = w.movePath[w.pathI];
    const dx = dest.x - w.x, dy = dest.y - w.y, dist = Math.hypot(dx, dy);
    const speed = 3.0 * getWorkerTileSpeedMult(w.x, w.y);
    if (dist < 0.08) {
      w.x = dest.x; w.y = dest.y; w.pathI++;
      if (w.pathI >= w.movePath.length) { w.movePath = null; return true; }
      return false;
    }
    const step = Math.min(dist, speed * dt);
    w.x += (dx / dist) * step;
    w.y += (dy / dist) * step;
    w.state = 'walk';
    const la = lookAhead(w, w.movePath, w.pathI);
    if (!bridgeFace(w, pathGoalY(w.movePath), la.dy)) faceAlong(w, la.dx, la.dy, dt);
    return false;
  }
  // All storage levels use the same lot. Its adjacent road centre leaves
  // half a tile of clearance for the boots and keeps the exit on this road.
  function depotAt(p) {
    if (!p) return null;
    const x = p.x - .5, y = p.y - .5;
    if (!Number.isInteger(x) || !Number.isInteger(y) || !TE.Logistics.isPathTile(map,x,y)) return null;
    return map.buildings.find(b => b.type === 'storage' &&
      TE.Logistics.roadTouches(map,b).some(t => t.x === x && t.y === y)) || null;
  }
  function planDelivery(w) {
    const goals = new Set();
    for (const b of map.buildings) if (b.type === 'storage') {
      for (const p of TE.Logistics.roadTouches(map,b)) goals.add(p.x+','+p.y);
    }
    const path = goals.size && workerRoute(w,goals);
    if (!path) return false;
    w.movePath = path.map(p => ({x:p.x+.5,y:p.y+.5}));
    w.pathI = 0; w.movePhase = 'carry'; w.state = 'walk'; w.block = null;
    return true;
  }
  // Recheck restored routes and road edits. Do not drop cargo into a
  // replacement warehouse from a workshop or from the far bank.
  function validDelivery(w) {
    const route = w.movePath;
    if (!w.carryAmount || !route?.length || !(w.pathI >= 0 && w.pathI < route.length)) return false;
    // Old saves may still point inside the shed. Replan from the current position.
    if (!depotAt(route[route.length-1])) return false;
    let x = Math.floor(w.x), y = Math.floor(w.y);
    for (let i = w.pathI; i < route.length; i++) {
      const p = route[i], nx = Math.floor(p.x), ny = Math.floor(p.y);
      if (!TE.Logistics.isWalkTile(map,nx,ny)) return false;
      if (Math.abs(nx-x)+Math.abs(ny-y) > 1) {
        if (i === w.pathI && map.at(x,y)?.building) {
          if (!workerStartTiles(w).some(t => t.x === nx && t.y === ny)) return false;
        } else if (Math.abs(nx-x) !== 1 || Math.abs(ny-y) !== 1 ||
          !TE.Logistics.isForestTile(map,x,y) || !TE.Logistics.isForestTile(map,nx,ny) ||
          !TE.Logistics.isForestTile(map,x,ny) || !TE.Logistics.isForestTile(map,nx,y)) return false;
      }
      x = nx; y = ny;
    }
    return true;
  }
  function deliverCarriedLogs(w) {
    if (!w.carryAmount) return;
    const st = depotAt(w);
    if (!st) { w.block = storageDepot() ? 'wait-road' : 'wait-storage'; return; }
    w.carryAmount = payInvoice('logs', w.carryAmount);
    const put = Math.min(w.carryAmount, Math.max(0, state.storageCap - state.logs));
    if (put > 0) {
      w.carryAmount -= addWoodResource('logs', put);
      if (r.addPopup) r.addPopup(st.x + 1, st.y + 0.5, `+${put}`, 'logs', '#e8f5c8');
    }
    if (w.carryAmount > 0) w.block = 'full';
    else {
      w.carryUntil = 0; w.block = null;
      resumeAfterDelivery(w);
    }
    renderUI();
  }
  function fellTree(t) {
    const O = TE.OBJ;
    if (!t || (t.obj !== O.TREE && t.obj !== O.RARE_TREE)) return 0;
    const baseYield = t.obj === O.RARE_TREE ? 5 : 1;
    const mult = hasTech('steel_axes') ? 2 : 1;
    const amount = baseYield * mult;
    t.wasRare = (t.obj === O.RARE_TREE);
    t.obj = O.STUMP;
    t.hasSapling = false;
    // Деревья отрастают быстрее: базово 18 с, а с Питомником саженцев — 6 с
    const regrowMs = (steamNurseryActive() ? TE.BUILDINGS.steam_nursery.regrowSec : nurseryActive() ? 6 : cfg.stumpRegrowSec) * 1000;
    t.regrowDur = regrowMs;
    t.growT = simLast + regrowMs;
    if (r.addPopup) r.addPopup(t.x + 0.5, t.y + 0.2, 'Срублено', 'axe', t.wasRare ? '#ffd56a' : '#e8f5c8');
    return amount;
  }

  // Взгляд рабочего (баги 1–2, 2026-11-29): направление берётся не из шага к ближайшей точке пути, а из точки
  // ~1.6 клетки вперёд по пути, и меняется с гистерезисом: сторона (лево/право) — только при заметной горизонтальной
  // составляющей на экране, держащейся > 0.18 с; при почти вертикальном движении по экрану сторона сохраняется (по умолчанию — влево).
  function lookAhead(w, path, i, dist) {
    let px = w.x, py = w.y, left = dist || 1.6, ex = w.x, ey = w.y;
    for (let k = i; path && k < path.length && left > 0; k++) {
      const q = path[k], d = Math.hypot(q.x - px, q.y - py);
      if (d >= left) { ex = px + (q.x - px) * left / d; ey = py + (q.y - py) * left / d; left = 0; break; }
      left -= d; px = ex = q.x; py = ey = q.y;
    }
    return { dx: ex - w.x, dy: ey - w.y };
  }
  function faceAlong(w, dx, dy, dt) {
    const sx = dx - dy, sy = (dx + dy) * 0.5, len = Math.hypot(sx, sy);
    if (len < 1e-4) return;
    if (w.faceH == null) { w.faceH = Math.abs(sx) > 0.35 * len ? Math.sign(sx) : -1; w.faceV = sy >= 0 ? 1 : -1; w.faceHT = 0; w.faceVT = 0; }
    const wantH = Math.abs(sx) > 0.38 * len ? Math.sign(sx) : w.faceH;
    const wantV = Math.abs(sy) > 0.22 * len ? Math.sign(sy) : w.faceV;
    if (wantH !== w.faceH) { w.faceHT += dt; if (w.faceHT > 0.18) { w.faceH = wantH; w.faceHT = 0; } } else w.faceHT = 0;
    if (wantV !== w.faceV) { w.faceVT += dt; if (w.faceVT > 0.18) { w.faceV = wantV; w.faceVT = 0; } } else w.faceVT = 0;
    w.dirX = w.faceH;
    w.dirRow = w.faceV > 0 ? (w.faceH > 0 ? 0 : 1) : (w.faceH < 0 ? 2 : 3);
  }
  // Мост (t64u): на пролёте взгляд один на весь переход — по оси моста на экране и направлению хода
  // (вверх — к зданиям, вниз — к лесу), без сглаживания и без переключений. Вне моста — faceAlong.
  function onBridgeSpan(x, y) {
    const b = map.bridge; if (!b) return false;
    // границы — по клеткам моста (O.BRIDGE ставится на floor(y0)..floor(y1))
    return x >= b.x - 0.05 && x <= b.x + b.w + 0.05 && y >= Math.floor(b.y0) - 0.05 && y <= Math.floor(b.y1) + 1.05;
  }
  function bridgeFace(w, goalY, fallbackDy) {
    if (!onBridgeSpan(w.x, w.y)) return false;
    const b = map.bridge;
    let dir = goalY != null && Math.abs(goalY - w.y) > 0.3 ? Math.sign(goalY - w.y) : Math.sign(fallbackDy || 0);
    if (!dir) return false;
    // экранный вектор оси моста от северного конца к южному, умноженный на направление хода
    const ax = 0, ay = (b.y1 - b.y0) * dir;
    const sx = ax - ay, sy = (ax + ay) * 0.5;
    w.faceH = sx > 0 ? 1 : -1; w.faceV = sy > 0 ? 1 : -1; w.faceHT = 0; w.faceVT = 0;
    w.dirX = w.faceH;
    w.dirRow = w.faceV > 0 ? (w.faceH > 0 ? 0 : 1) : (w.faceH < 0 ? 2 : 3);
    return true;
  }
  function pathGoalY(path) { const q = path && path[path.length - 1]; return q ? q.y : null; }
  function calcIsoDirRow(dx, dy) {
    const sx = dx - dy, sy = dx + dy;
    if (sy >= 0) return sx >= 0 ? 0 : 1; // 0: ЮВ (вправо-вниз), 1: ЮЗ (влево-вниз)
    return sx < 0 ? 2 : 3;              // 2: СЗ (влево-вверх), 3: СВ (вправо-вверх)
  }

  let lastWorkerTime = performance.now();
  let simLast = performance.now();   // часы симуляции (мс, шкала performance.now()): продвигаются шагами stepSimulation, в фоне — от Web Worker
  // Перемотка ×10 (только администратор, кнопка в cloud.js). Часы симуляции бегут в simScale раз быстрее стены.
  // Якоря переставляются при включении, выключении и загрузке сохранения, чтобы не было скачка.
  let simScale = 1, simWallAnchor = clock(), simTimeAnchor = simLast;
  function simTargetNow() { return simTimeAnchor + (clock() - simWallAnchor) * simScale; }
  function setSimScale(scale) {
    if (!adminSession()) return simScale;
    const next = scale === 10 ? 10 : 1;
    simTimeAnchor = simLast;
    simWallAnchor = clock();
    simScale = next;
    return simScale;
  }
  function syncSimClock(now) {
    simLast = now;
    lastWorkerTime = now;
    simTimeAnchor = now;
    simWallAnchor = clock();
  }
  function getWorkerTileSpeedMult(wx, wy) {
    const baseNet = 1 + (state.dirtRoadCount > 0 ? 0.10 : 0) + (state.pavedRoadCount > 0 ? 0.20 : 0);
    const tile = map.at(Math.floor(wx), Math.floor(wy));
    if (!tile) return baseNet;
    if (tile.obj === TE.OBJ.ROAD_RAIL) return baseNet + 0.30;   // план Эпохи 2: пешие по рельсам +30%
    if (tile.obj === TE.OBJ.ROAD_STONE) return baseNet + 0.25;
    if (tile.obj === TE.OBJ.ROAD_DIRT || tile.obj === TE.OBJ.BRIDGE) return baseNet + 0.15;
    return baseNet;
  }

  // ---- Сторожевой таймер рабочих (баг t72u: лесничий стоял в лесу «работая», отдыхать его отправить было нельзя) ----
  // Прогресс = идёт / рубит / сажает / скрыт в хижине или цехе. Нет прогресса без объяснимой причины (block) дольше WD_MS:
  //   1) сбросить цель и выбрать работу заново; 2) идти домой по дорогам; нет пути — ждать восстановления без телепортации.
  const WD_MS = 9000;
  const WD_EXPLAINED = { 'no-road-home': 1, 'wait-storage': 1, 'wait-road': 1, 'full': 1, 'no-stumps': 1, 'no-trees': 1, 'no-road': 1, 'no-depot': 1 };
  function wdLog(w, msg) { try { console.log('[watchdog] рабочий #' + w.id + ' ' + msg + ' (' + w.x.toFixed(1) + ',' + w.y.toFixed(1) + ' state=' + w.state + ' role=' + w.role + ' job=' + (w.job || 0) + ' commute=' + (w.commute || '-') + ' block=' + (w.block || '-') + ')'); } catch (e) {} }
  function releaseOrphan(w) { w.job = 0; w.jobType = null; w.commute = null; w.path = null; w.insideUid = 0; w.commuteWait = false; w.role = 'woodcutter'; w.target = null; w.movePath = null; w.movePhase = null; }
  function workerWatchdog(w, now) {
    // Привязки к зданию, которого нет (снесено / слот у другого), и забытый insideUid
    if (w.job) {
      const jb = map.buildings.find(b => b.uid === w.job);
      if (!jb || !isCrew(jb, w.id)) { wdLog(w, 'привязан к несуществующему/чужому цеху → освобождён'); releaseOrphan(w); w.resting = false; w.inHut = false; w.state = 'idle'; w.nextPlan = 0; }
    } else if (w.commute === 'atJob' || w.commute === 'toJob') { wdLog(w, 'commute без цеха → сброшен'); releaseOrphan(w); w.state = 'idle'; }
    if (w.insideUid && (!w.job || !map.buildings.some(b => b.uid === w.insideUid))) { wdLog(w, 'insideUid без здания → вышел'); w.insideUid = 0; }
    if (w.inHut && !w.resting) w.inHut = false;
    const d = w.wd || (w.wd = { x: w.x, y: w.y, t: now, m: now, lvl: 0 });
    const hidden = w.inHut || w.insideUid;
    const acting = (w.state === 'chop' || w.state === 'plant') && now <= (w.chopUntil || 0) + 800;
    if (hidden || acting) { d.x = w.x; d.y = w.y; d.t = now; d.m = now; d.lvl = 0; return false; }
    if (Math.hypot(w.x - d.x, w.y - d.y) > 0.5) {   // двигается; ступень эскалации сбрасываем, только если ушёл далеко от места, где застрял
      d.x = w.x; d.y = w.y; d.t = now; d.m = now;
      if (d.lvl && Math.hypot(w.x - (d.ax || 0), w.y - (d.ay || 0)) > 1.5) d.lvl = 0;
      return false;
    }
    if (w.block && WD_EXPLAINED[w.block]) { d.t = now; return false; }
    if (w.commute === 'atJob' && w.role !== 'forester') { d.t = now; return false; }
    if (w.commuteWait && w.block) { d.t = now; return false; }   // «Нет дороги до цеха»: причина видна, рабочего можно снять/отправить отдыхать
    if (w.role === 'forester' && w.block === 'no-road-job') { d.t = now; return false; }
    if (now - d.t < WD_MS) return false;
    d.t = now; if (!d.lvl) { d.ax = w.x; d.ay = w.y; }
    d.lvl++;
    if (d.lvl === 1) { wdLog(w, 'стоит без дела ' + WD_MS / 1000 + ' с → выбирает работу заново'); w.target = null; w.movePath = null; w.movePhase = null; w.pathI = 0; w.state = 'idle'; w.nextPlan = 0; if (w.commute === 'toJob' || w.commute === 'toHome') w.commuteWait = true; return false; }
    wdLog(w, 'снова без дела → строит путь домой');
    restWorker(w, 'watchdog'); d.lvl = 0;
    return false;
  }
  function validTask(w, taken) {
    const t = w.target, planting = w.role === 'forester';
    if (w.resting || w.insideUid || (w.commute && w.commute !== 'atJob')) return false;
    if (map.at(t.x,t.y) !== t || fog.get(t.x,t.y) !== 2 || taken.has(t.x + ',' + t.y)) return false;
    if (planting ? (t.obj !== TE.OBJ.STUMP || t.hasSapling) :
        (w.carryAmount || (t.obj !== TE.OBJ.TREE && t.obj !== TE.OBJ.RARE_TREE))) return false;
    return w.state === (planting ? 'plant' : 'chop') ||
      (w.state === 'walk' && w.movePhase === (planting ? 'stump' : 'tree') && w.movePath?.length > w.pathI);
  }

  function updateWorkers(now) {
    const dt = Math.min(0.1, (now - lastWorkerTime) / 1000);
    lastWorkerTime = now;
    if (!r.workers.length) return;

    // Геометрия деревянного моста (x = 33..34): рабочие переходят реку СТРОГО по мосту
    const br = map.bridge || { x: 33, w: 2 };
    const bridgeX0 = br.x + 0.15, bridgeX1 = br.x + br.w - 0.15;
    const taken = new Set();
    for (const w of r.workers) {
      if (!w.target) continue;
      if (validTask(w,taken)) taken.add(w.target.x + ',' + w.target.y);
      else {
        w.target = null; w.nextPlan = 0;
        if (w.movePhase === 'stump' || w.movePhase === 'tree') {
          w.movePath = null; w.movePhase = null; w.state = 'idle';
        }
      }
    }

    for (const w of r.workers) {
      if (workerWatchdog(w, now)) continue;
      if (w.commute === 'toJob' || w.commute === 'toHome') { if (w.commuteWait) { replanCommute(w, now); w.state = 'idle'; } else stepAlongRoad(w, dt); continue; }
      if (w.commute === 'atJob' && w.role !== 'forester') { w.state = 'idle'; continue; }
      if (w.commute === 'atJob' && w.role === 'forester') {
        const job = map.buildings.find(b => b.uid === w.job);
        if (nurseryBlocked(job)) {
          // Питомник простаивает: лесничий не замирает там, где стоял, а возвращается в питомник и ждёт внутри (скрыт). Пока питомник не работает — не сажает.
          if (w.insideUid) { w.state = 'idle'; continue; }
          w.target = null; w.movePath = null; w.movePhase = null;
          if (w.block === 'no-road-job' && now < w.nextPlan) continue;
          w.nextPlan = now + 1000;
          const goals = new Set(TE.Logistics.roadTouches(map, job).map(p => p.x + ',' + p.y));
          const path = goals.size ? workerRoute(w, goals) : null;
          if (path) { w.commute = 'toJob'; w.path = pathIntoBuilding(path, job); w.pathI = 0; w.commuteWait = false; w.block = null; w.state = 'walk'; }
          else if (Math.hypot(w.x - (job.x + job.w / 2), w.y - (job.y + job.h / 2)) < Math.max(job.w, job.h) / 2 + 0.7) { w.insideUid = job.uid; w.state = 'idle'; w.block = null; }
          else workerBlock(w, now, 'no-road-job');
          continue;
        }
        if (w.insideUid) { w.insideUid = 0; w.block = null; }   // питомник заработал — лесничий выходит на посадку
      }
      if (w.resting && w.inHut) continue;
      const isForester = w.role === 'forester';
      const localRoadMult = getWorkerTileSpeedMult(w.x, w.y);
      const speed = 3.0 * localRoadMult;

      // Отдыхающий возвращается в хижину: по лесу свободно, вне леса — только по дороге
      if (w.resting && !w.inHut) {
        if (w.movePhase !== 'home' || !w.movePath) {
          if (w.block === 'no-road-home' && now < w.nextPlan) continue;
          w.nextPlan = now + 1000;
          const hut = hutOf(w);
          const goals = hut ? new Set(TE.Logistics.roadTouches(map, hut).map(p => p.x + ',' + p.y)) : new Set();
          if (hut && goals.size && setWorkerMovePath(w, goals, { x: w.homeX, y: w.homeY })) { w.movePhase = 'home'; w.block = null; }   // B-21: бревно остаётся в руках, донесёт после отдыха
          else { w.state = 'idle'; workerBlock(w, now, 'no-road-home'); continue; }
        }
        if (stepWorkerMove(w, dt)) {
          w.inHut = true; w.state = 'idle'; w.movePhase = null; w.block = null;
          if (r.addPopup) r.addPopup(w.homeX, w.homeY - 0.3, 'Отдыхает', 'home', '#cfe7a6');
          renderUI();
        }
        continue;
      }

      if (w.state === 'chop' || w.state === 'plant') {
        if (isForester) {
          if (!w.target || w.target.obj !== TE.OBJ.STUMP || w.target.hasSapling) { w.target = null; w.state = 'idle'; continue; }
          if (now >= w.chopUntil) {
            w.target.hasSapling = true;
            w.target.growT = Math.min(w.target.growT, now + 3500);
            state.saplingsPlanted++;
            if (r.addPopup) r.addPopup(w.target.x + 0.5, w.target.y + 0.2, '+1 саженец', 'sapling', '#b8f58e');
            syncBuildingLevels();
            renderUI();
            w.target = null; w.state = 'idle';
          }
          continue;
        }
        if (!w.target || (w.target.obj !== TE.OBJ.TREE && w.target.obj !== TE.OBJ.RARE_TREE)) { w.target = null; w.state = 'idle'; continue; }
        if (now >= w.chopUntil) {
          const amount = fellTree(w.target);
          w.target = null; w.state = 'idle'; w.movePhase = null;
          if (amount > 0) { w.carryAmount = amount; w.carryUntil = now + 99999999; w.nextPlan = 0; checkQuest(); }
        }
        continue;
      }

      if (w.state === 'walk' && w.movePath) {
        if (stepWorkerMove(w, dt)) {
          const ph = w.movePhase; w.movePhase = null;
          if (ph === 'carry') { w.state = 'idle'; deliverCarriedLogs(w); }
          else if (ph === 'tree' && w.target) { w.state = 'chop'; w.chopUntil = now + 1750 / getWorkerTileSpeedMult(w.x, w.y); }
          else if (ph === 'stump' && w.target) { w.state = 'plant'; w.chopUntil = now + 1100 / localRoadMult; }
          else w.state = 'idle';
        }
        continue;
      }

      // Решения принимаем не чаще раза в 0.4 с
      if (w.nextPlan && now < w.nextPlan) continue;
      w.nextPlan = now + 400;

      if (isForester) {
        if (!w.target || w.target.obj !== TE.OBJ.STUMP || w.target.hasSapling) {
          w.target = null;
          const goals = new Set();
          for (const t of map.tiles) if (t.obj === TE.OBJ.STUMP && !t.hasSapling && fog.get(t.x, t.y) === 2 && !taken.has(`${t.x},${t.y}`)) goals.add(t.x + ',' + t.y);
          const pr = goals.size ? workerRoute(w, goals) : null;
          if (pr) {
            const last = pr[pr.length - 1];
            w.target = map.at(last.x, last.y);
            taken.add(`${last.x},${last.y}`);
            w.movePath = pr.map(p => ({ x: p.x + 0.5, y: p.y + 0.5 })); standInFront(w.movePath, last); w.pathI = 0; w.movePhase = 'stump'; w.state = 'walk'; w.block = null;
          } else { w.state = 'idle'; workerBlock(w, now, goals.size ? 'no-road' : 'no-stumps'); }
        }
        continue;
      }

      // Дровосек: с брёвном — несёт на склад по дороге; склада или дороги нет — ждёт с брёвном у пня.
      // Без брёвна — рубит следующее дерево (до склада — одно, потом ждёт), со складом — пока склад не полон.
      const depot = storageDepot();
      if (w.carryAmount > 0) {
        if (!depot) { workerBlock(w, now, 'wait-storage'); continue; }
        if (state.logs >= state.storageCap && !state.guildDebt?.logs) { workerBlock(w, now, 'full'); continue; }
        if (depotAt(w)) deliverCarriedLogs(w);
        else if (!planDelivery(w)) workerBlock(w, now, 'wait-road');
        continue;
      }
      if (depot) {
        let carried = 0;
        for (const o of r.workers) if (!o.resting && !o.job && !o.commute && o.block !== 'wait-road') carried += o.carryAmount || 0;
        if (state.logs + carried >= state.storageCap) { workerBlock(w, now, 'full'); continue; }
      }
      const tGoals = new Set();
      for (const t of map.tiles) if ((t.obj === TE.OBJ.TREE || t.obj === TE.OBJ.RARE_TREE) && fog.get(t.x, t.y) === 2 && !taken.has(`${t.x},${t.y}`)) tGoals.add(t.x + ',' + t.y);
      const pr = tGoals.size ? workerRoute(w, tGoals) : null;
      if (pr) {
        const last = pr[pr.length - 1];
        w.target = map.at(last.x, last.y);
        taken.add(`${last.x},${last.y}`);
        w.movePath = pr.map(p => ({ x: p.x + 0.5, y: p.y + 0.5 })); standInFront(w.movePath, last); w.pathI = 0; w.movePhase = 'tree'; w.state = 'walk'; w.block = null;
      } else { w.state = 'idle'; workerBlock(w, now, tGoals.size ? 'no-road' : 'no-trees'); }
    }
  }

  // ---- Зум: плавный, к курсору, фиксированные пределы ----
  const ZOOM = { min: 0.3, max: 1.6 };
  const zoom = { target: r.cam.zoom, ax: 0, ay: 0, wx: 0, wy: 0 };
  function setZoomTarget(z, px, py) {
    zoom.target = Math.min(ZOOM.max, Math.max(ZOOM.min, z));
    zoom.ax = px; zoom.ay = py; const w = r.screenToWorld(px, py); zoom.wx = w.x; zoom.wy = w.y;
  }
  function applyZoom(z) {
    r.cam.zoom = z;
    r.cam.x = zoom.wx - (zoom.ax - canvas.width / 2) / z;
    r.cam.y = zoom.wy - (zoom.ay - canvas.height / 2) / z;
    r.clampCamera();   // B-38: после зума камера не уезжает за край
  }
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    let dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= canvas.height;
    const speed = e.ctrlKey ? 0.01 : 0.0015;
    dy = Math.max(-150, Math.min(150, dy));
    setZoomTarget(zoom.target * Math.exp(-dy * speed), e.clientX, e.clientY);
  }, { passive: false });
  addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  addEventListener('keydown', e => {
    // B-37: реплика Гордея — Enter/пробел листают, Esc закрывает все реплики
    if (dialogState.open && !(e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); advanceTorvaldDialog(); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeTorvaldDialog(); return; }
    }
    if (e.key === 'Escape') {
      if (TE.Windows && TE.Windows.isOpen()) TE.Windows.close();
      else if (state.buildMode) setBuildMode(null);
      else if (selected) selectBuilding(null);
    }
  });

  // ---- Кнопки масштаба (−, %, +, к штабу) ----
  const zoomPctEl = $('zoomPct');
  function zoomByStep(f) { setZoomTarget(zoom.target * f, canvas.width / 2, canvas.height / 2); }
  function centerOnHQ() {
    const hq = map.buildings.find(b => b.type === 'forester_hut');
    const hx = hq ? hq.x + 1 : 32, hy = hq ? hq.y + 1 : 18;
    zoom.target = r.cam.zoom;
    r.centerOn(hx, hy); r.clampCamera();
  }
  $('zoomIn').addEventListener('click', () => zoomByStep(1.2));
  $('zoomOut').addEventListener('click', () => zoomByStep(1 / 1.2));
  $('zoomReset').addEventListener('click', () => {
    setZoomTarget(0.6, canvas.width / 2, canvas.height / 2);
  });
  $('zoomHome').addEventListener('click', centerOnHQ);
  addEventListener('keydown', e => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (TE.Windows && TE.Windows.isOpen()) return; // под окном карта не масштабируется
    if (e.key === '+' || e.key === '=') zoomByStep(1.2);
    else if (e.key === '-' || e.key === '_') zoomByStep(1 / 1.2);
  });
  let lastZoomPct = -1;
  function updateZoomIndicator() {
    const pct = Math.round(r.cam.zoom * 100);
    if (pct === lastZoomPct) return;
    lastZoomPct = pct;
    zoomPctEl.textContent = pct + '%';
    $('zoomIn').disabled = zoom.target >= ZOOM.max - 1e-3;
    $('zoomOut').disabled = zoom.target <= ZOOM.min + 1e-3;
  }

  // ---- Пан, превью постройки и клики ----
  let drag = null, moved = false;
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;   // B-48: карта двигается только левой кнопкой
    drag = { x: e.clientX, y: e.clientY, cx: r.cam.x, cy: r.cam.y };
    moved = false; canvas.setPointerCapture(e.pointerId); zoom.target = r.cam.zoom;
  });
  // B-5: в режиме стройки здание центрируется на курсоре (стрелка «Поставь сюда» указывает в центр следа),
  // раньше клетка под курсором была северным углом — здание вставало на клетку правее/ниже показанного
  function buildAnchor(sx, sy) {
    const def = state.buildMode && TE.BUILDINGS[state.buildMode];
    if (!def || def.isRoad || state.buildMode === 'shovel') return r.toTile(sx, sy);
    return r.toTile(sx, sy, ...def.size);
  }
  canvas.addEventListener('pointermove', e => {
    const tp = state.buildMode ? buildAnchor(e.clientX, e.clientY) : r.toTile(e.clientX, e.clientY);
    if (state.buildMode === 'shovel') {
      const ck = shovelCheck(tp.x, tp.y);
      r.roadPreview = null;
      r.ghost = { type: 'shovel', x: tp.x, y: tp.y, ok: ck.ok, reason: ck.reason };
    } else if (state.buildMode) {
      const check = TE.canPlaceBuilding(map, fog, state.buildMode, tp.x, tp.y);
      let ok = check.ok, reason = check.reason;
      if (state.buildMode === 'road' && guideActive()) {
        ensureGuideRoad();
        const next = (state.guideRoad || []).find(t => !TE.isRoadObj(map.at(t.x,t.y)?.obj));
        if (!next || next.x !== tp.x || next.y !== tp.y) { ok = false; reason = 'Клади дорогу по номерам'; }
      }
      if (exitActive()) {
        const kind = exitRoadKind() || 'road';
        if (state.buildMode === kind) {
          ensureExitRoad();
          const hit = (state.exitRoad || []).some(t => t.x === tp.x && t.y === tp.y);
          if (!hit) { ok = false; reason = 'Только подсветка тракта до края карты'; }
        } else if (state.buildMode === 'road') { ok = false; reason = 'Нужна каменная мостовая'; }
      }
      if (ok && (state.buildMode === 'road' || state.buildMode === 'stone_road') && !guideActive() && !exitActive()) {
        const plan = clickRoadPlan(state.buildMode,tp.x,tp.y);
        r.roadPreview = plan.path;
        if (plan.why) { ok = false; reason = plan.why; }
      } else r.roadPreview = null;
      const type = state.buildMode, def = TE.BUILDINGS[type];
      const block = def.isRoad ? tutorialPlaceBlock(type, tp.x, tp.y) : siteBlock(type, tp.x, tp.y)?.[1];
      if (block) { ok = false; reason = block; }
      if (ok && !def.isRoad) {
        const pre = preIncomePlaceBlock(type, tp.x, tp.y, getBuildingCost(type));
        if (pre) { ok = false; reason = pre; }
      }
      r.ghost = { type, level: visualLevel(type), x: tp.x, y: tp.y, ok, reason, nearRapids: check.nearRapids, nearStone: check.nearStone };
    } else {
      r.ghost = null;
      const hover = pickObject(tp, e.clientX, e.clientY)?.building;
      if (hover && hover.problemText && fog.get(hover.x, hover.y) === 2 && !tipKey) {
        tipEl.innerHTML = `<b>${hover.def.name}</b><p class="tip-desc">${hover.problemText}</p>`;
        tipEl.classList.add('is-on');
        tipEl.style.left = Math.min(innerWidth - 230, e.clientX + 16) + 'px';
        tipEl.style.top = Math.min(innerHeight - 80, e.clientY + 16) + 'px';
      } else if (!tipKey) hideTip();
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    r.cam.x = drag.cx - dx / r.cam.zoom; r.cam.y = drag.cy - dy / r.cam.zoom; r.clampCamera();
  });
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (state.buildMode) setBuildMode(null); });   // B-48
  canvas.addEventListener('pointerup', e => {
    if (drag && !moved && e.button === 0) onClick(state.buildMode ? buildAnchor(e.clientX, e.clientY) : r.toTile(e.clientX, e.clientY), e.clientX, e.clientY);
    drag = null;
  });

  // Двойной клик по зданию — открыть его окно
  canvas.addEventListener('dblclick', e => {
    if (state.buildMode || !TE.Windows) return;
    const b = pickObject(r.toTile(e.clientX, e.clientY), e.clientX, e.clientY)?.building;
    if (b && fog.get(b.x, b.y) === 2 && TE.Windows.hasFor(b)) TE.Windows.openFor(b);
  });

  // От ближнего силуэта к дальнему. Прозрачные поля не перекрывают выбор соседнего объекта.
  function pickObject(tile, sx, sy) {
    if (sx != null && r.drawOrder) {
      const p = r.screenToWorld(sx, sy), O = TE.OBJ;
      for (let i = r.drawOrder.length - 1; i >= 0; i--) {
        const t = r.drawOrder[i];
        if (t.obj === O.BUILDING && r.spriteHit(r.buildingSpriteRect(t.building), p)) return t;
        if ((t.obj === O.TREE || t.obj === O.RARE_TREE) && r.spriteHit(r.treeSpriteRect(t), p)) return t;
      }
    }
    return tile ? map.at(tile.x, tile.y) : null;
  }

  // Клик по рабочему: стоит без дела → отправить отдыхать; иначе — подсказка о том, что он делает
  function workerStatusText(w) {
    if (w.state === 'chop') return 'рубит дерево';
    if (w.state === 'plant') return 'сажает саженец';
    if (w.block && BLOCK_TEXT[w.block]) return BLOCK_TEXT[w.block].toLowerCase();
    if (w.state === 'walk') return w.carryAmount ? 'несёт бревно на склад' : (w.movePhase === 'home' || w.commute === 'toHome' ? 'идёт в хижину' : 'идёт работать');
    return w.role === 'forester' ? 'лесничий ждёт' : 'стоит';
  }
  function pickWorkerAt(sx, sy, sprite) {
    // Согласовано с drawWorkersOccluded. Рабочий за непрозрачным фасадом не перехватывает клик.
    const building = sprite?.obj === TE.OBJ.BUILDING && sprite.building;
    const tree = sprite && !building && r.treeSpriteRect(sprite);
    const { x: wx, y: wy } = r.screenToWorld(sx, sy);
    let best = null, bestD = 1e9;
    for (const w of r.workers) {
      if (w.inHut || w.insideUid || !fog.get(Math.floor(w.x), Math.floor(w.y))) continue;
      if (building && r.behindBuilding(w, building)) continue;
      const p = r.workerScreen(w);
      if (tree && tree.baseY > p.y + 0.5) continue;
      if (Math.abs(wx - p.x) > 22 || wy < p.y - 66 || wy > p.y + 10) continue;
      // Over a wall, accept only the visible worker, not empty space around the pose.
      if (building && !r.workerHit(w, wx, wy, simLast)) continue;
      const d = Math.hypot(wx - p.x, wy - (p.y - 30));
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }
  function onWorkerClick(w) {
    const stalled = w.state === 'idle' && !w.movePath && !(w.resting && w.inHut) && (!w.wd || simLast - (w.wd.m || 0) > 2000);   // стоит на месте дольше 2 с
    if (stalled && !w.pendingJob) { restWorker(w, 'click'); if (r.addPopup) r.addPopup(w.x, w.y, 'В хижину', 'home', '#ffe7b0'); renderUI(); }
    else showToast('Рабочий №' + w.id + ': ' + workerStatusText(w), 'info');
  }

  function onClick(p, screenX, screenY) {
    if (state.buildMode === 'shovel') { shovelAt(p.x, p.y); return; }
    if (state.buildMode) {
      tryBuildAt(state.buildMode, p.x, p.y);
      return;
    }
    const sprite = pickObject(null, screenX, screenY);
    if (screenX != null) { const cw = pickWorkerAt(screenX, screenY, sprite); if (cw) { onWorkerClick(cw); return; } }
    const O = TE.OBJ, t = sprite || map.at(p.x, p.y);
    if (t && t.obj === O.BUILDING && fog.get(t.building.x, t.building.y) === 2) { selectBuilding(t.building); return; }
    if (!t) { selectBuilding(null); return; }
    if (fog.get(t.x, t.y) !== 2) { selectBuilding(null); return; }
    if (t.obj === O.TREE || t.obj === O.RARE_TREE) return;
    if (t.obj === O.RAPIDS) {
      showToast('Пороги +20%', 'info', 'Поставь лесопилку у порогов, чтобы получать на 20% больше досок.');
    } else if (t.obj === O.MEGA_RES) {
      showToast('Каменная гряда (+20% Рынку)', 'info', 'Построй Рынок камня рядом с грядой — он будет давать на 20% больше булыжников за бартер!');
    } else {
      selectBuilding(null);
    }
  }

  function setBuildMode(type) {
    if (type && TE.BUILDINGS[type]?.era > state.era) return;
    state.buildMode = type;
    if (type) hideTip();   // B-39: подсказка карточки не закрывает полосу стройки
    r.ghost = null;
    r.roadPreview = null;
    if (type) selectBuilding(null, false);
    if (type && TE.BUILDINGS[type] && !TE.BUILDINGS[type].isRoad) {
      const g = (TE.QUESTS[quests.i] || {}).goal;
      if (g && g.id === type && !hasBuilding(type)) {
        const spot = suggestBuildTile(type);
        if (spot) { r.centerOn(spot.x + spot.w / 2, spot.y + spot.h / 2); if (r.clampCamera) r.clampCamera(); }
      }
    }
    $('cancelBuild').hidden = !type;
    $('cancelKbd').hidden = !type;
    renderBuildHint();
    renderUI();
  }
  $('cancelBuild').addEventListener('click', () => setBuildMode(null));

  function bridgeRoads() {
    return [...TE.Logistics.roadNetwork(map).bridge];
  }
  function onNetwork(b, roads) {
    return TE.Logistics.roadTouches(map,b).some(p => roads.includes(map.at(p.x,p.y)));
  }
  function approach(b, starts = bridgeRoads(), planned) {
    return TE.Logistics.planApproach(map,starts,b,canLayOpen,planned);
  }
  function tutorialConnection(goal) {
    if (!goal || goal.type !== 'build' || goal.id === 'workers_hut') return null;
    const b = map.buildings.find(t => t.type === goal.id);
    return b && buildingNeedsRoadLink(b) ? b : null;
  }
  function buildingNeedsRoadLink(b, network) {
    if (!b || !b.def || b.def.isRoad) return false;
    if (b.type === 'forester_hut' && preIncome()) return false;
    return !TE.Logistics.linkedToHub(map,b,network);
  }
  function storageBridgeGap(b) {
    return !!(b && b.type === 'storage' && preIncome() && !storageLinked());
  }
  function settlementSpine() {
    const hq = map.buildings.find(b => b.type === 'forester_hut');
    // Approach the outer face: the short inner route can be boxed in by
    // the hut and the first two workshops, with no outlet to the bank.
    const north = (x,y) => y <= hq.y + hq.h + 1 && canLayOpen(x,y) && x >= hq.x + hq.w - (y < hq.y ? 1 : 0);
    return TE.Logistics.planGuide(map, bridgeGate(), hq, north);
  }
  function storageBridgePlan(b, network) {
    const {bridge,hq} = network;
    // Keep the guided outer street from step 5: it leaves space for the
    // next workshops. A restored settlement can need two separate repairs.
    if (preIncome()) {
      const spine = settlementSpine();
      const missing = spine.filter(p => !TE.Logistics.isPathTile(map,p.x,p.y));
      if (missing.length && TE.Logistics.neighborsOf(b).some(n =>
        spine.some(p => n.x === p.x && n.y === p.y))) return missing;
    }
    function join(first,second) {
      const path = approach(first,bridge);
      if (!path || !second) return path;
      const planned = new Set(path.map(p => map.at(p.x,p.y)));
      const rest = approach(second,bridge,planned);
      return rest && path.concat(rest);
    }
    const viaHq = hq && join(hq,b), viaDepot = join(b,hq);
    return !viaDepot || (viaHq && viaHq.length < viaDepot.length) ? viaHq : viaDepot;
  }
  function roadLinkPlan(b) {
    const net = TE.Logistics.roadNetwork(map);
    if (!buildingNeedsRoadLink(b,net)) return null;
    if (b.type === 'storage') return storageBridgePlan(b,net);
    if (isHome(b) || b === net.hq) return approach(b,net.bridge);
    return approach(b,net.supply.size || !net.hq ? net.supply : TE.Logistics.neighborsOf(net.hq));
  }
  function updateRoadPreviewForSelection() {
    if (state.buildMode) return;
    r.roadPreview = selected && !guideActive() ? roadLinkPlan(selected) : null;
  }
  function roadOffer(b) {
    if (!b || !map.buildings.includes(b) || !buildingNeedsRoadLink(b) || guideActive()) return null;
    const path = roadLinkPlan(b), cost = roadLinkCost(path);
    const allowed = isBuildAllowedByTutorial('road') && (!preIncome() || b.type === 'storage' || b.type === 'loading');
    const why = !allowed ? 'Дороги откроются по заданию Гордея.' :
      !path?.length ? 'Для дороги нет прохода. Освободи клетки между зданием и сетью.' :
      !canAfford(cost) ? 'Не хватает ' + missingText(cost) + '.' :
      isCoinSpendBlockedByTutorial(cost,'build','road') ? 'Оставь 35 монет на Погрузочный пункт.' : '';
    return {path,cost,why,manual:allowed && !exitActive()};
  }
  function roadLinkCost(path) {
    if (!path || !path.length) return null;
    const unit = getBuildingCost('road');
    if (!unit || !Object.keys(unit).length) return {};
    const out = {};
    for (const [k, v] of Object.entries(unit)) out[k] = v * path.length;
    return out;
  }
  function layRoadLinkForBuilding(b) {
    const offer = roadOffer(b);
    if (!offer) return false;
    if (offer.why) { showToast('Дорогу пока не построить','error',offer.why); return false; }
    const {path} = offer;
    if (!path.every(p => TE.canPlaceBuilding(map,fog,'road',p.x,p.y).ok)) return false;
    const laid = paveList('road', path);
    updateRoadPreviewForSelection();
    renderInfoCard();
    return laid === path.length && !buildingNeedsRoadLink(b);
  }
  function startManualRoad() {
    if (!isBuildAllowedByTutorial('road')) { showTutorialLockToast(); return; }
    state.activeSub.build = 'logistics';
    openTab('build');
    setBuildMode('road');
  }

  function paveList(type, tiles) {
    if (!TE.BUILDINGS[type]?.isRoad || contentLock(TE.BUILDINGS[type])) return 0;
    let n = 0, short = false, told = false, why = '';
    const O = TE.OBJ, rail = type === 'rail';
    for (const t of tiles || []) {
      const tile = map.at(t.x, t.y);
      if (!tile || tile.obj === O.BRIDGE || tile.obj === O.ROAD_RAIL) continue;
      if (tile.obj === O.ROAD_STONE && !rail) continue;
      // B-3: мостовая кладётся и поверх грунтовки (1 камень за клетку), иначе тракт шага 18 застревал на «22/26»
      // Рельсы ложатся поверх грунтовки и мостовой (план Эпохи 2), счётчик прежней дороги уменьшается
      const overDirt = tile.obj === O.ROAD_DIRT, overStone = tile.obj === O.ROAD_STONE;
      if (overDirt && type === 'road') continue;
      const cost = getBuildingCost(type);
      if (isCoinSpendBlockedByTutorial(cost, 'build', type)) {
        showToast('Отложи монеты на Погрузочный пункт', 'error', 'Оставь 35 монет на пункт.');
        told = true;
        break;
      }
      if (!canAfford(cost)) { short = true; break; }
      const place = TE.canPlaceBuilding(map, fog, type, t.x, t.y);
      if (!place.ok) { if (!why) why = place.reason || ''; continue; }
      payCost(cost);
      TE.placeBuilding(map, type, t.x, t.y);
      tile.freeRoad = !Object.keys(cost).some(k => cost[k] > 0);   // B-33
      if (overDirt) state.dirtRoadCount = Math.max(0, state.dirtRoadCount - 1);
      if (overStone) state.pavedRoadCount = Math.max(0, state.pavedRoadCount - 1);
      if (rail) state.railCount = (state.railCount || 0) + 1;
      else if (type === 'road') state.dirtRoadCount++; else state.pavedRoadCount++;
      n++;
    }
    if (n) {
      // New dirt/stone cannot invalidate movement. Wake only blocked plans.
      if (rail) rerouteWorkers();
      else for (const w of r.workers) if (w.block || w.commuteWait) w.nextPlan = 0;
      refreshProblems();
    }
    // B-4 (прим.): если монет не хватило, не пишем «целиком» поверх предупреждения — игрок видит, что дорога оборвана
    if (!n && !short && !told) showToast('Дорога не легла', 'error', why || 'Клетки заняты зданием, водой или уже являются дорогой. Снеси преграду или проложи путь вручную.');
    else if (short && type === 'stone_road') showToast('Не хватает камня', 'error', `Уложено ${n} кл. Обменяй 25 брёвен на 5 камня и продолжай с подсветки.`);
    else if (short) showToast('Монет хватило не на весь путь', 'error', `Положено ${n} кл. Дорога оборвана — проложи остаток, когда будут монеты.`);
    else if (n > 1) showToast(rail ? 'Рельсы проложены' : 'Дорога проложена', 'success', 'Протяжённость — ' + n + ' кл.');
    fog.recompute();
    checkQuest();
    renderUI();
    return n;
  }
  // ---- Лопата: убрать одну клетку дороги (возврат 50% её цены тем же ресурсом: грунт +1 монета, мостовая +½ камня) ----
  const SHOVEL_REFUND = 0.5;
  // Нельзя: мост; во время обучения — учебную дорогу хижина→мост; на шаге тракта — подсвеченный тракт до края.
  function shovelCheck(x, y) {
    const t = map.at(x, y), O = TE.OBJ;
    if (!t || fog.get(x, y) !== 2) return { ok: false, reason: 'Клетка в тумане' };
    if (t.obj === O.BRIDGE) return { ok: false, reason: 'Мост убрать нельзя' };
    if (!TE.isRoadObj(t.obj)) return { ok: false, reason: 'Лопатой убирают только дорогу' };
    const on = list => (list || []).some(p => p.x === x && p.y === y);
    if (getActiveTutorialAllowed() && on(state.guideRoad)) return { ok: false, reason: 'Учебная дорога к мосту нужна до конца обучения' };
    if (preIncome()) return { ok: false, reason: 'Сначала построй Погрузочный пункт. За снятие дороги вернётся лишь половина цены.' };
    if ((exitActive() || (state.era === 1 && !state.era1Completed)) && on(state.exitRoad)) return { ok: false, reason: 'До выезда в Город сохрани каменный тракт' };
    if (state.era === 1) {
      // Do not strand someone on an island with no road back, especially on a
      // free tutorial tile whose removal would return nothing at zero coins.
      if (r.workers.some(w => !w.inHut && !w.insideUid && Math.floor(w.x) === x && Math.floor(w.y) === y))
        return { ok: false, reason: 'Дождись, пока рабочий пройдёт' };
      const before = bridgeRoads(), old = t.obj;
      if (before.includes(t)) {
        const essential = ['forester_hut','workers_hut','storage','loading'];
        const linked = (type, road) => map.buildings.some(b => b.type === type && onNetwork(b,road));
        const required = essential.filter(type => linked(type,before));
        const busy = map.buildings.filter(b => crewCount(b) && onNetwork(b,before));
        try {
          t.obj = O.NONE;
          const after = bridgeRoads();
          // A worker in a workshop must be able to leave it as well.
          if (required.some(type => !linked(type,after)) ||
              busy.some(b => !onNetwork(b,after)) ||
              r.workers.some(w => {
                const cell = map.at(Math.floor(w.x), Math.floor(w.y));
                return !w.inHut && !w.insideUid && before.includes(cell) && !after.includes(cell);
              })) return { ok:false, reason:'Это единственная дорога снабжения. Сначала проложи объезд.' };
        } finally { t.obj = old; }
      }
    }
    return { ok: true };
  }
  function shovelAt(x, y) {
    const ck = shovelCheck(x, y);
    if (!ck.ok) { showToast('Здесь копать нельзя', 'error', ck.reason); return false; }
    const t = map.at(x, y), O = TE.OBJ;
    const stoneRoad = t.obj === O.ROAD_STONE, railRoad = t.obj === O.ROAD_RAIL;
    if (railRoad) state.railCount = Math.max(0, (state.railCount || 0) - 1);
    else if (stoneRoad) state.pavedRoadCount = Math.max(0, state.pavedRoadCount - 1);
    else state.dirtRoadCount = Math.max(0, state.dirtRoadCount - 1);
    t.obj = O.NONE;
    // B-33: за бесплатную учебную клетку возврата нет
    if (t.freeRoad) { t.freeRoad = false; if (r.addPopup) r.addPopup(x + 0.5, y + 0.2, '0', 'coins', '#cfc6b4'); rerouteWorkers(); fog.recompute(); refreshProblems(); checkQuest(); renderUI(); return true; }
    // Возврат — тем ресурсом, из которого клетка сделана, в той же доле, что и раньше (грунт: 2 монеты → +1 = 50%).
    // Мостовая стоит 1 камень → 50% = ½ камня: половинки копятся, целый камень приходит каждые 2 клетки (баг 5).
    const cost = (TE.BUILDINGS[railRoad ? 'rail' : stoneRoad ? 'stone_road' : 'road'].cost) || {};
    for (const k of Object.keys(cost)) {
      const frac = (state.shovelFrac && state.shovelFrac[k] || 0) + cost[k] * SHOVEL_REFUND;
      const whole = Math.floor(frac + 1e-9);
      state.shovelFrac = Object.assign({}, state.shovelFrac, { [k]: frac - whole });
      if (whole) state[k] = (state[k] || 0) + whole;
      const ico = k === 'coins' ? 'coins' : k;
      if (r.addPopup) r.addPopup(x + 0.5, y + 0.2, whole ? `+${whole}` : '+½', ico, k === 'stone' ? '#e3e0d8' : '#ffd56a');
    }
    rerouteWorkers();
    fog.recompute();
    refreshProblems();
    checkQuest();
    renderUI();
    return true;
  }
  // После изменения дорог: все идущие рабочие строят путь заново с текущей клетки
  function rerouteWorkers() {
    const now = simLast;
    for (const w of r.workers) {
      if (w.commute === 'toJob' || w.commute === 'toHome') { w.commuteWait = true; w.nextPlan = 0; replanCommute(w, now); continue; }
      if (w.movePhase === 'carry' && validDelivery(w)) continue;
      if (w.block) w.nextPlan = 0;
      if (w.movePath) {
        if (w.movePhase === 'tree' || w.movePhase === 'stump') w.target = null;
        w.movePath = null; w.pathI = 0; w.movePhase = null; w.state = 'idle'; w.nextPlan = 0;
      }
    }
  }
  // Путь в цех/домой заново; нет пути — ждёт на месте с причиной
  function replanCommute(w, now) {
    if (w.nextPlan && now < w.nextPlan) return;
    w.nextPlan = now + 400;
    const dest = w.commute === 'toJob' ? map.buildings.find(b => b.uid === w.job) : hutOf(w);
    if (!dest) { w.commuteWait = false; w.path = []; w.pathI = 0; return; }
    const goals = new Set(TE.Logistics.roadTouches(map, dest).map(p => p.x + ',' + p.y));
    const path = goals.size ? workerRoute(w, goals) : null;
    if (path) {
      w.path = pathIntoBuilding(path, dest); w.pathI = 0; w.commuteWait = false; w.block = null;
    } else workerBlock(w, now, w.commute === 'toJob' ? 'no-road-job' : 'no-road-home');
  }

  // One path for pointer preview and click, including tutorial links and
  // single-tile stone upgrades on an existing dirt street.
  function clickRoadPlan(type,x,y) {
    const target = TE.canPlaceBuilding(map,fog,type,x,y);
    if (!target.ok) return {path:null,why:target.reason};
    const current = tutorialConnection(TE.QUESTS[quests.i]?.goal);
    if (current && type === 'road') {
      const offer = roadOffer(current);
      if (offer?.path?.some(p => p.x === x && p.y === y)) return {...offer,building:current};
    }
    if (preIncome()) {
      const targets = preIncomeLinkTargets();
      for (const b of targets) {
        const offer = roadOffer(b);
        if (offer?.path?.some(p => p.x === x && p.y === y)) return {...offer,building:b};
      }
      if (!targets.some(b => storageBridgeGap(b) && !roadLinkPlan(b)?.length)) {
        return {path:targets.length ? roadLinkPlan(targets[0]) : null,
          why:'До первой продажи строй только дорогу к зданию поручения.'};
      }
    }
    const upgrade = type === 'stone_road' && map.at(x,y).obj === TE.OBJ.ROAD_DIRT;
    const path = upgrade ? [{x,y}] : TE.Logistics.planClickPath(map,x,y,canLayOpen);
    return {path,why:path?.length ? '' : 'Путь перекрыт водой, лесом, зданиями или туманом.'};
  }
  function layOptimalRoad(type, x, y) {
    const def = TE.BUILDINGS[type];
    if (!def?.isRoad || contentLock(def) || (def.reqTech && !hasTech(def.reqTech))) return;
    if (!isBuildAllowedByTutorial(type)) { showTutorialLockToast(); return; }
    if (type === 'rail') {
      const path = TE.Logistics.planRailPath(map, x, y, canLayOpen);
      if (!path) { showToast('Рельсы сюда не лягут', 'error', 'Рельсы кладут по открытой траве, грунтовке или мостовой — не через лес, воду и здания.'); return; }
      if (!path.length) { showToast('Здесь уже рельсы', 'info'); return; }
      r.roadPreview = null;
      paveList('rail', path);
      return;
    }
    if (type === 'road' && guideActive()) {
      ensureGuideRoad();
      const guide = state.guideRoad || [];
      const next = guide.find(t => {
        const tile = map.at(t.x, t.y);
        return tile && !TE.isRoadObj(tile.obj);
      });
      if (!next || next.x !== x || next.y !== y) {
        const n = next ? guide.indexOf(next) + 1 : 0;
        showToast('Следуй по номерам', 'error', next ? `Сейчас клетка №${n}.` : 'Все клетки уложены.');
        return;
      }
      paveList(type, [next]);
      return;
    }
    if (exitActive()) {
      const kind = exitRoadKind() || 'road';
      if (type !== kind) {
        showToast(kind === 'stone_road' ? 'Нужна каменная мостовая' : 'Нужна грунтовая дорога', 'error', 'На этом шаге клади дорогу указанного типа.');
        return;
      }
      if (kind === 'stone_road' && !hasTech('stone_craft')) {
        showToast('Сначала «Каменное ремесло»', 'error', 'Без технологии мостовую не положить.');
        return;
      }
      ensureExitRoad();
      if ((state.exitBlockers || []).length && !(state.exitRoad || []).length) {
        showToast('Сначала снеси здание на тракте', 'error', 'Без свободных клеток дорога до края карты не ляжет.');
        return;
      }
      if (!(state.exitRoad || []).some(t => t.x === x && t.y === y)) {
        showToast('Клади по подсветке', 'error', 'Тракт до края — только по подсвеченным клеткам.');
        return;
      }
      paveList(type, state.exitRoad);
      return;
    }
    const {path,why,building} = clickRoadPlan(type,x,y);
    if (why) { r.roadPreview = path; showToast('Дорогу не построить','error',why); return; }
    r.roadPreview = null;
    if (building) { layRoadLinkForBuilding(building); return; }
    paveList(type, path);
  }
  // Пока шаг обучения — «поставь это здание», другие клетки не принимаются: игрок не тратит монеты
  // и не перекрывает дорогу (обращения 2, 3, 6). После шага ограничение снимается.
  function tutorialPlaceBlock(type, x, y) {
    if (!type || !TE.BUILDINGS[type] || TE.BUILDINGS[type].isRoad) return '';
    const g = (TE.QUESTS[quests.i] || {}).goal;
    if (!g || g.id !== type) return '';
    if (g.type !== 'build' && g.type !== 'build_staff' && g.type !== 'build_exit') return '';
    if (hasBuilding(type)) return '';
    const spot = suggestBuildTile(type);
    if (!spot) return 'Свободного места у дороги нет. Снеси здание, которое закрыло путь, и поставь на стрелку.';
    if (x !== spot.x || y !== spot.y) return 'В обучении здание ставится только туда, куда указывает стрелка.';
    return '';
  }
  function pointAtClosedSpot() {
    const bad = [...map.buildings].reverse().find(b => b.type !== 'forester_hut');
    if (bad) { pointAtFoot(bad.x, bad.y, bad.w, bad.h, 'Снеси: закрыло место'); return; }
    const el = $('tutorArrow'); if (el) el.hidden = true;
  }
  function siteBlock(type, x, y) {
    const spot = tutorialPlaceBlock(type, x, y);
    if (spot) return ['Сюда нельзя', spot];
    if (type === 'workers_hut' && getActiveTutorialAllowed() && hasBuilding(type)) {
      const [w,h] = TE.BUILDINGS[type].size;
      if (!onNetwork({x,y,w,h},bridgeRoads())) return ['Нет выхода к мосту','Поставь вторую хижину у дороги, связанной с мостом.'];
    }
    const [w, h] = TE.BUILDINGS[type].size;
    if (exitActive()) {
      ensureExitRoad();
      if (plannedRoadUnder(state.exitRoad, x, y, w, h))
        return ['Эта клетка — тракт', 'Поставь пункт рядом с подсветкой, не на ней.'];
    }
    if (guideActive() && plannedRoadUnder(state.guideRoad, x, y, w, h))
      return ['Здесь пройдёт учебная дорога', 'Поставь здание рядом с подсветкой, не на ней.'];
    return null;
  }
  function tryBuildAt(type, x, y) {
    const def = TE.BUILDINGS[type];
    if (!def) return;
    const lock = contentLock(def);
    if (lock) { showToast(`${def.name}: пока закрыто`, 'info', lock); return; }
    if (!isBuildAllowedByTutorial(type)) {
      showTutorialLockToast();
      return;
    }
    if (def.reqTech && !hasTech(def.reqTech)) {
      showToast(`Нужна технология «${TE.TECHS[def.reqTech].name}»`, 'error', 'Открой вкладку «Технологии».');
      return;
    }
    if (def.maxCount && !def.isRoad && countBuildings(type) >= def.maxCount) {
      showToast(`Лимит: ${def.maxCount}`, 'error', `${def.name}: больше поставить нельзя.`);
      return;
    }
    if (def.isRoad) { layOptimalRoad(type, x, y); return; }
    const blocked = siteBlock(type, x, y);
    if (blocked) { showToast(blocked[0], 'error', blocked[1]); return; }
    const cost = getBuildingCost(type);
    const blockMsg = isCoinSpendBlockedByTutorial(cost, 'build', type);
    if (blockMsg) { showToast('Отложи монеты на Погрузочный пункт', 'error', 'Оставь 35 {i:coins} на постройку Погрузочного пункта, чтобы не остаться без дохода.'); return; }
    if (!canAfford(cost)) {
      showToast(`Не хватает: ${missingText(cost)}`, 'error', `${def.name}: нужно ${formatCost(cost)}.`);
      return;
    }
    const check = TE.canPlaceBuilding(map, fog, type, x, y);
    if (!check.ok) {
      showToast(check.reason || 'Здесь нельзя строить', 'error', 'Выбери другую клетку — подсказка видна прямо на карте.');
      return;
    }
    const pre = preIncomePlaceBlock(type, x, y, cost);
    if (pre) { showToast('Пока нет дохода — сюда нельзя', 'error', pre); return; }
    payCost(cost);
    installBuilding(type, x, y, def, check, cost);
  }
  function installBuilding(type, x, y, def, check, cost) {
    const b = stampBuilding(TE.placeBuilding(map, type, x, y, check.nearRapids, check.nearStone));
    b.paid = Object.assign({}, cost);   // B-22: возврат при сносе — от реально заплаченного (скидка устава)
    // B-33: бесплатная (учебная) клетка дороги помечается — лопата за неё ничего не возвращает
    if (def.isRoad) { const tt = map.at(x, y); if (tt) tt.freeRoad = !Object.keys(cost).some(k => cost[k] > 0); }
    if (type === 'loading' && exitActive()) { state.exitPlanned = false; state.exitRoad = null; state.exitFromKey = ''; }
    if (def.workersBonus) state.workersTotal += def.workersBonus;
    if (def.storageCap && state.storageCap < def.storageCap) state.storageCap = def.storageCap;
    if (type === 'storage' && state.storageCap < storageLevelDef().cap) state.storageCap = storageLevelDef().cap;   // B-9: уровень помнится после сноса
    if (type === 'road') state.dirtRoadCount++;
    if (type === 'stone_road') state.pavedRoadCount++;
    syncWorkers();
    fog.recompute();
    if (type === 'steam_mill') retireWaterMills();
    if (!def.isRoad) { rerouteWorkers(); refreshProblems(); }   // B-1: подстраховка — новые пути у идущих рабочих
    if (!def.isRoad) { setBuildMode(null); r.siteBurst?.(b, simLast); TE.soundscape?.reply('build', r, b); }
    if (b.nearRapids) showToast(`Построено: ${def.name}`, 'success', '{i:bolt} Пороги дают на 20% больше досок.');
    else if (b.nearStone) showToast(`Построено: ${def.name}`, 'success', '{i:stone} Каменная гряда рядом: +20% камня за бартер!');
    else showToast(`Построено: ${def.name}`, 'success', def.workersBonus ? `+${def.workersBonus} рабочих` : '');
    checkQuest();
    renderUI();
  }

  // A guild advance is a dedicated repair invoice, never spendable currency.
  // Only replace something actually reached, at its normal cost. Deficits are
  // repaid in kind from delivered logs and *earned* sales, including auto-export.
  function repairPlan() {
    if (state.era !== 1 || quests.i < 4) return null;
    const goal = TE.QUESTS[quests.i]?.goal;
    // Before the first depot avoid suggesting an unrelated HQ road.
    const firstDepot = goal?.id === 'storage' && !storageDepot();
    const roads = bridgeRoads();
    const core = ['workers_hut','forester_hut','storage','loading'];
    for (const type of core) {
      if (firstDepot && type === 'forester_hut') continue;
      const entries = map.buildings.filter(b => b.type === type);
      if (!entries.length) {
        if (type === 'forester_hut') continue;
        const reached = TE.QUESTS.slice(0,quests.i).some(q => q.goal.type === 'build' && q.goal.id === type);
        const required = TE.QUESTS[quests.i]?.goal.id === type;
        if (!reached && !required) continue;
        const spot = suggestBuildTile(type);
        if (!spot) return { blocked:true, type };
        const cost = getBuildingCost(type);
        if (!reached) {
          // Old pre-income saves can lack the 35-coin reserve or the first
          // depot's logs. Never skip the first 20 logs earned by the cutters.
          if (type === 'loading' && state.logs < cost.logs) continue;
          const reserve = type === 'storage' ? LOADING_RESERVE : 0;
          const connection = plannedLinkCost(type,spot.x,spot.y);
          if (state.coins >= cost.coins + connection.coins + reserve && state.logs >= cost.logs) continue;
        }
        return {type, spot, cost};
      }
      if (entries.some(b => onNetwork(b,roads))) continue;
      // Current step 5 already has a budgeted, guided connection.
      if (quests.i === 4 && state.coins >= LOADING_RESERVE + (roadLinkPlan(storageDepot())?.length || 0) * 2) continue;
      const routes = entries.map(b => approach(b,roads)).filter(p => p?.length).sort((a,b) => a.length - b.length);
      if (!routes.length) return {blocked:true, type};
      const path = routes[0];
      return {type, path, cost:roadLinkCost(path)};
    }
    return null;
  }
  function payInvoice(key, amount) {
    const debt = state.guildDebt;
    if (!debt || !debt[key]) return amount;
    const paid = Math.min(debt[key],amount);
    debt[key] -= paid;
    if (!debt.logs && !debt.coins) {
      delete state.guildDebt;
      showToast('Аванс гильдии погашен','success');
    }
    return amount - paid;
  }
  function repairSupply() {
    if (!activeSession()) return;
    const plan = repairPlan();
    if (!plan || plan.blocked) return;
    const {type, spot, path, cost} = plan;
    if (path && !path.every(t => TE.canPlaceBuilding(map,fog,'road',t.x,t.y).ok)) return;
    const check = spot && TE.canPlaceBuilding(map,fog,type,spot.x,spot.y);
    if (spot && !check.ok) return;
    const debt = state.guildDebt || {coins:0,logs:0};
    for (const [k, n] of Object.entries(cost)) {
      const paid = Math.min(state[k],n);
      state[k] -= paid;
      debt[k] += n - paid;
    }
    if (debt.coins || debt.logs) state.guildDebt = debt;
    if (path) {
      for (const t of path) {
        TE.placeBuilding(map,'road',t.x,t.y);
        map.at(t.x,t.y).freeRoad = false;
        state.dirtRoadCount++;
      }
      fog.recompute(); rerouteWorkers(); refreshProblems(); checkQuest();
    } else installBuilding(type, spot.x, spot.y, TE.BUILDINGS[type], check, cost);
    showToast('Восстановлено: ' + TE.BUILDINGS[type].name, 'success',
      state.guildDebt ? 'К возврату из поставок и выручки: ' + formatCost(debt) : 'Оплачено из запасов гильдии.');
    renderUI();
  }
  function repairCard() {
    const plan = repairPlan(), debt = state.guildDebt;
    if (!plan && !debt) return '';
    const note = debt ? 'К возврату: ' + formatCost(debt) + '. ' : '';
    const target = plan && TE.BUILDINGS[plan.type].name;
    const action = !plan ? 'Отправь дровосеков в лес и возобнови торговлю.' :
      plan.blocked ? 'Освободи место под ' + target + ' или дорогу к мосту.' :
      (plan.path ? 'Дорога к зданию «' + target + '»' : target) + ' · ' + formatCost(plan.cost) +
      U.btn('Восстановить', 'btn-primary btn-sm', 'data-act="repair"', 'hammer');
    return '<article class="xcard paper is-target"><h4 class="bcard-name">Снабжение</h4><p class="bcard-desc">' +
      note + 'Недостающее гильдия удержит из следующих поставок брёвен и продаж.</p>' + action + '</article>';
  }

  // ---- Изучение технологий ----
  function buyTech(id) {
    const tech = TE.TECHS[id];
    if (!tech || hasTech(id)) return;
    const lock = contentLock(tech);
    if (lock) { showToast(`«${tech.name}»: пока закрыто`, 'info', lock); return; }
    if (!isTechAllowedByTutorial(id)) {
      showTutorialLockToast();
      return;
    }
    for (const reqId of (tech.req || [])) {
      if (!hasTech(reqId)) {
        showToast(`Сначала изучи «${TE.TECHS[reqId].name}»`, 'error');
        return;
      }
    }
    const blockMsg = isCoinSpendBlockedByTutorial(tech.cost, 'tech', id);
    if (blockMsg) { showToast('Отложи монеты на Погрузочный пункт', 'error', 'Оставь 35 {i:coins} на постройку Погрузочного пункта, чтобы не остаться без дохода.'); return; }
    if (!canAfford(tech.cost)) {
      showToast('Не хватает ' + missingText(tech.cost), 'error');
      return;
    }
    payCost(tech.cost);
    state.techs[id] = true;
    syncBuildingLevels();
    showToast(`Изучена технология «${tech.name}»`, 'success', tech.desc);
    checkQuest();
    renderUI();
  }

  // ---- Торговля, улучшение Склада и сдача Мега-проекта ----
  function upgradeStorage() {
    const stBld = map.buildings.find(b => b.type === 'storage');
    if (!stBld) { showToast('Сначала построй склад древесины', 'error'); return; }
    if (getActiveTutorialAllowed()) { showToast('Улучшение склада откроется в последнем поручении Гордея', 'info'); return; }
    const nx = storageNext();
    if (!nx) { showToast('Склад на пределе эпохи', 'info'); return; }
    if (nx.lock) { showToast(`Склад ур. ${nx.level}: пока закрыто`, 'info', nx.lock); return; }
    const cost = nx.cost;
    if (!canAfford(cost)) { showToast('Не хватает ' + missingText(cost), 'error'); return; }
    payCost(cost);
    state.storageLevel = nx.level;   // B-9: уровень склада помнится и после сноса/новой постройки
    state.storageUpgraded = true;
    state.storageCap = Math.max(state.storageCap, nx.cap);
    syncBuildingLevels();
    r.siteBurst?.(stBld, simLast, true);
    TE.soundscape?.reply('upgrade', r, stBld);
    showToast(`Склад древесины расширен до ${nx.cap}`, 'success', nx.level === 2 ? 'Запас для мегапроекта готов.' : `Уровень ${nx.level} из ${storageMaxLevel()}.`);
    checkQuest();
    renderUI();
  }
  // Уровни склада: def.levels[n] = { cap, cost, era, reqTech }. Уровень — в state.storageLevel (у старых партий — по storageUpgraded).
  function storageLvl() {
    const L = TE.BUILDINGS.storage.levels;
    let n = Math.max(1, state.storageLevel || 0, state.storageUpgraded ? 2 : 1);
    for (let i = 1; i < L.length; i++) if (state.storageCap >= L[i].cap) n = Math.max(n, i);   // лимит, выставленный в обход улучшения (отладка)
    return n;
  }
  function storageLevelDef() { return TE.BUILDINGS.storage.levels[storageLvl()]; }
  function storageMaxLevel() {
    const L = TE.BUILDINGS.storage.levels;
    let n = 1;
    for (let i = 2; i < L.length; i++) if ((L[i].era || 1) <= state.era) n = i;
    return n;
  }
  // Следующий уровень склада или null, если предел эпохи; lock — почему пока нельзя
  function storageNext() {
    const n = storageLvl() + 1, d = TE.BUILDINGS.storage.levels[n];
    if (!d || n > storageMaxLevel()) return null;
    let lock = '';
    if (d.reqTech && !hasTech(d.reqTech)) lock = `Нужна технология «${TE.TECHS[d.reqTech].name}».`;
    return { level: n, cap: d.cap, cost: d.cost, lock };
  }
  // Контент Эпохи 2 виден в магазине, но работает только с текущей фазы плана (TE.ERA2_PHASE)
  function contentLock(d) {
    if (!d) return '';
    if ((d.era || 1) > state.era) return `Откроется в Эпохе ${d.era}.`;
    if ((d.phase || 0) > TE.ERA2_PHASE) return `Фаза ${d.phase} плана Эпохи 2 · в разработке.`;
    if (d.reqHQ && !state.hqUpgraded) return 'Сначала улучши Хижину лесника до Дома управляющего.';
    return '';
  }
  function buildingName(b) {
    if (!b || !b.def) return '';
    if (b.type === 'forester_hut' && state.hqUpgraded) return TE.ERAS[2].upgrades.forester_hut.name;
    return b.def.name;
  }

  // Эпоха 2, Фаза 0: бесплатное улучшение Хижины лесника до Дома управляющего (штаб новой эпохи)
  function canUpgradeHQ() { return state.era >= 2 && !state.hqUpgraded && hasBuilding('forester_hut'); }
  function upgradeHQ() {
    if (!canUpgradeHQ()) return false;
    const up = TE.ERAS[2].upgrades.forester_hut;
    const hq = map.buildings.find(b => b.type === 'forester_hut');
    state.hqUpgraded = true;
    state.coal = (state.coal || 0) + (up.coal || 0);
    fog.reveal(up.reveal.map(c => c.slice()));
    fog.recompute();
    syncBuildingLevels();
    if (hq && r.addPopup) r.addPopup(hq.x + hq.w / 2, hq.y, up.name, 'arrow_up', '#ffe7b0');
    showToast(`${up.name} готов`, 'reward', `Открыта западная промзона и ветка «Паровой век». +${up.coal} {i:coal}`);
    if (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()) TE.Windows.close();
    checkQuest();
    renderUI();
    return true;
  }

  // Anti-stuck: одна упорядоченная цепочка вех. Резерв = стоимость ближайшей невыполненной вехи
  // (сначала закрываем нехватку бруса, потом брёвен; при нехватке монет оставляем 10{i:logs} на продажу).
  function nextMilestone() {
    const E = TE.ERAS[1];
    const steps = [
      // Пакет 4: на шаге 10 награда шага 9 (30 монет, 15 брёвен) бережётся под вторую хижину — обоз её не вывозит
      { done: () => (TE.QUESTS[quests.i] || {}).id !== 'step10_forestry' || countBuildings('workers_hut') >= TUTORIAL_HUT_CAP, cost: getBuildingCost('workers_hut'), label: E.buildings.workers_hut.name },
      { done: () => hasTech('forestry'), cost: E.techs.forestry.cost, label: E.techs.forestry.name },
      { done: () => hasBuilding('nursery'), cost: E.buildings.nursery.cost, label: E.buildings.nursery.name },
      { done: () => hasTech('water_wheel'), cost: E.techs.water_wheel.cost, label: E.techs.water_wheel.name },
      { done: () => hasBuilding('water_mill'), cost: E.buildings.water_mill.cost, label: E.buildings.water_mill.name },
      { done: () => hasBuilding('storage'), cost: E.buildings.storage.cost, label: E.buildings.storage.name },
    ];
    if (state.era === 1 && !state.era1Completed) {
      steps.push(
        { done: () => hasTech('stone_craft'), cost: E.techs.stone_craft.cost, label: E.techs.stone_craft.name },
        { done: () => hasBuilding('stone_market'), cost: E.buildings.stone_market.cost, label: E.buildings.stone_market.name },
        { done: () => state.storageCap >= storageUpCap(), cost: E.buildings.storage.upgradeCost, label: E.buildings.storage.name }
      );
    }
    return steps.find(s => !s.done()) || null;
  }
  // B-18: бруса на ближайшую веху уже хватает, а монет нет — верстак не ест брёвна, они уходят обозом за монетами
  function benchHold() {
    if (state.guildDebt?.coins > 0) return true;
    const m = nextMilestone();
    if (!m || !m.cost) return false;
    // Do not consume the last log every cycle while the sawmill is starved.
    if (m.cost.planks && state.beams >= (m.cost.beams || 0) &&
        (state.planks < m.cost.planks || state.coins < m.cost.coins)) return true;
    return !!m.cost.beams && state.beams >= m.cost.beams && state.coins < m.cost.coins;
  }
  function millHold() {
    if (state.guildDebt?.coins > 0) return true;
    const c = nextMilestone()?.cost;
    return !!c?.planks && state.planks >= c.planks && state.coins < c.coins;
  }
  function logReserveNote(keep) {
    if (!keep) return 'Цех берёт по одному бревну со склада.';
    const purpose = keep > milestoneLogsReserved() ? 'для обмена на камень' : 'для цели «' + nextMilestone().label + '»';
    return `Резерв ${purpose} — ${keep} брёвен. Цех берёт по одному сверх резерва.`;
  }
  function workshopWait(b, keep) {
    const mill = b.type === 'water_mill';
    if ((mill ? state.planks : state.beams) >= state.storageCap) {
      return ['Склад полон', mill ? 'На складе нет места для досок.' : 'На складе нет места для бруса.'];
    }
    if (state.guildDebt?.coins > 0) return ['Погашение аванса', 'Сначала гильдия получит долг из продаж.'];
    if (state.logs < 1) return ['Нет брёвен', 'На складе кончились брёвна. Отправь дровосеков в лес.'];
    if (state.logs <= keep) return [`Резерв · ${keep} брёвен`, logReserveNote(keep)];
    if (mill ? millHold() : benchHold()) {
      const m = nextMilestone();
      if (!mill && state.planks < m.cost.planks) {
        return ['Брёвна на доски', `Сначала нужны доски для цели «${m.label}». Пусть лесопилка заготовит их.`];
      }
      return ['Нужны монеты', `На цель «${m.label}» нужно ${m.cost.coins} монет. Продай брёвна во вкладке «Торговля и тракт».`];
    }
    return null;
  }
  function beamsReserved() {
    const m = nextMilestone();
    return (m && m.cost && m.cost.beams) || 0;
  }
  function logsReserved() {
    // Прогон t67u: на шагах 18–19 обоз вывозил всё сверх 17 брёвен, а рынку камня нужна партия 25 — обмен не начинался никогда.
    // Пока обмен 250 не закрыт, держим на складе одну партию для рынка.
    const barterKeep = (hasBuilding('stone_market') && state.barteredLogs < TE.ERAS[1].megaProject.reqs.barteredLogs) ? 25 : 0;
    return Math.max(barterKeep, milestoneLogsReserved());
  }
  function milestoneLogsReserved() {
    const m = nextMilestone();
    if (!m || !m.cost) return 0;
    const c = m.cost;
    const needCoins = c.coins || 0;
    // Пока не хватает бруса на эту веху — не блокируем плотника полным резервом брёвен
    if ((c.beams || 0) > 0 && state.beams < c.beams) {
      return (needCoins > 0 && state.coins < needCoins) ? 10 : 0;
    }
    let r = c.logs || 0;
    if (needCoins > 0 && state.coins < needCoins) r = Math.max(r, 10);
    return r;
  }

  // Выручка за партию (та же формула, что и при продаже)
  // Выручка одного рейса автоэкспорта (формула прежняя, вынесена для окон)
  function exportEarn() {
    const roadBonus = 1 + (state.dirtRoadCount > 0 ? 0.10 : 0) + (state.pavedRoadCount > 0 ? 0.20 : 0);
    const wagonMult = hasTech('wholesale_wagons') ? 1.5 : 1;
    return Math.max(3, Math.round(3 * roadBonus * wagonMult * state.incomeMult));
  }
  function sellEarn(baseCoins) {
    const wagonMult = hasTech('wholesale_wagons') ? 1.5 : 1;
    const roadBonus = 1 + Math.min(0.3, countRoadTiles() * 0.02) + (state.dirtRoadCount > 0 ? 0.10 : 0);
    return Math.round(baseCoins * wagonMult * roadBonus * state.incomeMult);
  }
  function sellOrder(resKey, qty, baseCoins) {
    if (!isTradeAllowedByTutorial()) { showTutorialLockToast(); return; }
    if (!(resKey === 'logs' && qty === 10 && baseCoins === 15) &&
        !(resKey === 'beams' && qty === 5 && baseCoins === 22)) return;
    if (!hasBuilding('loading')) { showToast('Нужен Погрузочный пункт', 'error'); return; }
    const loadBld = connectedBuilding('loading');
    if (!loadBld) {
      showToast('Нет дороги к погрузочному пункту', 'error', 'Соедини пункт с дорожной сетью склада или штаба.');
      return;
    }
    if ((state[resKey] || 0) < qty) { showToast('Не хватает ' + missingText({[resKey]: qty}), 'error'); return; }
    if (resKey === 'beams') {
      const reserved = beamsReserved();
      if (state.beams - qty < reserved) {
        showToast(`Оставь ${reserved} бруса на развитие`, 'error', 'Брус нужен для Лесоустройства, Питомника и Лесопилки.');
        return;
      }
    }
    state[resKey] -= qty;
    const earned = payInvoice('coins',sellEarn(baseCoins));
    state.coins += earned;
    state.tradeEarned = (state.tradeEarned || 0) + earned;
    TE.soundscape?.reply('reward', r, loadBld);
    if (loadBld && r.addPopup) r.addPopup(loadBld.x + 1, loadBld.y + 0.5, `+${earned}`, 'coins', '#ffd56a');
    showToast(`Обоз отправлен в Город: +${earned} {i:coins}`, 'reward');
    renderUI();
  }

  function countRoadTiles() {
    let c = 0;
    for (const t of map.tiles) if (TE.isRoadObj(t.obj)) c++;
    return c;
  }

  // Пункт отправляет обоз сам. Рынок ждёт решения игрока, даже при полном складе.
  function tradeStatus(type, connected, keep = logsReserved()) {
    if (!connected) return 'Нет дороги. Соедини здание с дорожной сетью склада или штаба.';
    if (type === 'loading') {
      const need = TE.Logistics.exportMinimum(keep);
      if (state.logs >= need) return 'Обоз готов к автоматической отправке.';
      return `Ждём брёвна · ${state.logs} из ${need}.` + (keep ? ` В резерве ${keep}.` : '');
    }
    if (!isTradeAllowedByTutorial()) return 'Сначала выполни поручение Гордея.';
    if (!hasTech('stone_craft')) return 'Изучи «Каменное ремесло».';
    return state.logs < 25 ? `Для обмена вручную нужно 25 брёвен. На складе ${state.logs}.`
      : 'Партия готова. Нажми «Обменять» в Торговом дворе.';
  }

  // Каменная гряда: Рынок камня, поставленный рядом с ней (canPlaceBuilding → nearStone), даёт +20% камня за бартер
  function stoneRidgeBonus() { return map.buildings.some(b => b.type === 'stone_market' && b.nearStone); }
  function barterOut(stoneOut) { return stoneRidgeBonus() ? Math.round(stoneOut * (1 + (TE.CONFIG.stoneRidgeBonus || 0.2))) : stoneOut; }
  function barterStone(logsQty, stoneOut) {
    if (logsQty !== 25 || stoneOut !== 5) return;
    if (!isTradeAllowedByTutorial()) { showTutorialLockToast(); return; }
    if (!hasTech('stone_craft')) { showToast('Сначала изучи «' + TE.TECHS.stone_craft.name + '»', 'error'); return; }
    if (!hasBuilding('stone_market')) { showToast('Построй Рынок камня', 'error'); return; }
    const mkt = connectedBuilding('stone_market');
    if (!mkt) {
      showToast('Нет дороги к рынку', 'error', 'Соедини рынок с дорожной сетью склада или штаба.');
      return;
    }
    if (state.logs < logsQty) { showToast('Не хватает ' + missingText({logs: logsQty}), 'error'); return; }
    stoneOut = barterOut(stoneOut);
    state.logs -= logsQty;
    state.stone += stoneOut;
    state.barteredLogs += logsQty;
    if (mkt && r.addPopup) r.addPopup(mkt.x + 1, mkt.y + 0.5, `+${stoneOut}`, 'stone', '#d8dee8');
    showToast(`Бартер: −${logsQty} {i:logs} → +${stoneOut} {i:stone}`, 'reward', `Обменяно ${state.barteredLogs} из 250 брёвен.`);
    checkQuest();
    renderUI();
  }

  function canCompleteMega() {
    if (state.era !== 1 || state.era1Completed || TE.QUESTS[quests.i]?.goal.type !== 'mega') return false;
    const reqs = TE.ERAS[1].megaProject.reqs;
    return (
      state.storageCap >= reqs.storageCap &&
      hasBuilding('nursery') &&
      state.saplingsPlanted >= reqs.saplingsPlanted &&
      state.barteredLogs >= reqs.barteredLogs &&
      state.pavedRoadCount >= reqs.pavedRoadCount
    );
  }

  // Задание на выбор после Эпохи 1 (баг 7, 2026-11-29): цели на текущую экономику вместо «ещё мостовой» и «ещё хижины».
  // metric() — счётчик, прирост которого от момента выбора считается прогрессом.
  const BONUS_QUESTS = [
    { id: 'planks30', name: 'Напилить 30 досок на Водяной лесопилке', max: 30, unit: 'шт.', reward: { coins: 40 }, metric: () => state.madePlanks || 0 },
    { id: 'trade150', name: 'Заработать 150 монет продажей и вывозом в Город', max: 150, unit: 'мон.', reward: { beams: 10 }, metric: () => state.tradeEarned || 0 },
    { id: 'sap10', name: 'Восстановить лес: лесничий сажает 10 саженцев', max: 10, unit: 'шт.', reward: { coins: 30 }, metric: () => state.saplingsPlanted || 0 },
  ];
  const bonusDef = id => BONUS_QUESTS.find(q => q.id === id);
  function bonusRewardText(rw) { return rw && rw.coins ? `+${rw.coins} монет` : rw && rw.beams ? `+${rw.beams} бруса` : ''; }
  function bonusProgress() {
    const d = bonusDef(state.bonusId); if (!d) return { cur: 0, max: 1, unit: '' };
    const base = (state.bonusBase || {})[d.id] || 0;
    return { cur: Math.max(0, Math.min(d.max, d.metric() - base)), max: d.max, unit: d.unit };
  }
  function offerBonus() {
    if (state.bonusOffer) return;
    state.bonusOffer = BONUS_QUESTS.map(q => ({ id: q.id, name: q.name, reward: q.reward }));
  }
  // The stone route is established in the previous quest. The final
  // dialogue can be interrupted, so recheck its requirements at arrival.
  function arriveInCity() {
    if (!activeSession() || !canCompleteMega()) return;
    state.era1Completed = true;
    checkQuest();
    showToast('Обоз прибыл в Город', 'reward', 'Эпоха 1 завершена. Можно продолжать игру в своём поселении.');
    renderUI();
    TE.Windows?.refresh?.();
    TE.Cloud?.tick?.();
  }
  function pickBonus(id) {
    if (state.era < 2) return;
    if (state.bonusId || state.bonusDone) return;
    const offer = (state.bonusOffer || []).find(o => o.id === id);
    if (!offer) return;
    state.bonusId = id;
    const d = bonusDef(id);
    state.bonusBase = d ? { [id]: d.metric() } : {};
    lastQuestHTML = '';
    renderQuestPanel();
  }
  function checkBonus() {
    if (state.era < 2) return;
    if (!state.bonusId || state.bonusDone) return;
    if (!bonusDef(state.bonusId)) return;
    const pr = bonusProgress();
    if (pr.cur < pr.max) return;
    state.bonusDone = true;
    const offer = (state.bonusOffer || []).find(o => o.id === state.bonusId);
    if (offer && offer.reward.coins) state.coins += offer.reward.coins;
    if (offer && offer.reward.beams) addWoodBundle({ beams: offer.reward.beams }, 'Награда');
    showToast('Награда за выбор', 'reward', offer ? offer.name : '');
    lastQuestHTML = '';
    renderQuestPanel();
    renderUI();
  }
  function completeMegaProject() {
    if (!activeSession() || state.era !== 1 || state.era1Completed || dialogState.onFinish === arriveInCity) return;
    if (!canCompleteMega()) {
      const next = megaItems().find(item => item.cur < item.max);
      if (TE.QUESTS[quests.i]?.goal.type !== 'mega') showTutorialLockToast();
      else if (next) showToast('Тракт ещё не готов', 'info', next.name + ' · ' + next.cur + '/' + next.max);
      return;
    }
    if (TE.Windows && TE.Windows.isOpen()) TE.Windows.close();
    openTorvaldDialog([
      'Каменная мостовая выложена. Обоз стоит на тракте.',
      'Обоз прибыл в Город! Первая эпоха завершена. Твоя артель продолжает работать.'
    ], 'Поездка в Город', arriveInCity);
  }

  // =====================================================================
  // ---- Интерфейс: нижняя панель (вкладки, подкатегории, карточки) ----
  // =====================================================================
  const E1 = TE.ERAS[1];
  const tabBody = $('tabBody');
  const subTabsEl = $('subTabs');
  const panelEl = $('panel');
  const toggleBtn = $('togglePanelBtn');
  const shopOpenBtn = $('shopOpenBtn');

  // Свернуть / развернуть нижнюю панель (при сворачивании остаётся одна кнопка «Магазин»)
  const LS_COLLAPSED = 'te_era1_panelCollapsed';
  function setPanelCollapsed(c, save = true) {
    requestAnimationFrame(() => { fitInfoCard(); fitQuestPanel(); });   // B-17
    panelEl.classList.toggle('is-collapsed', c);
    panelEl.classList.toggle('collapsed', c);
    if (shopOpenBtn) {
      shopOpenBtn.hidden = false;
      shopOpenBtn.classList.toggle('is-visible', c);
    }
    toggleBtn.innerHTML = c ? `${U.I('chevron_up')}<span class="btn-label">Магазин</span>` : `${U.I('chevron_down')}<span class="btn-label">Свернуть</span>`;
    toggleBtn.title = c ? 'Развернуть магазин' : 'Свернуть магазин в кнопку';
    toggleBtn.setAttribute('aria-expanded', String(!c));
    if (save) { try { localStorage.setItem(LS_COLLAPSED, c ? '1' : '0'); } catch (e) {} }
    hideTip();
    layoutFloating();
  }
  toggleBtn.addEventListener('click', () => setPanelCollapsed(!panelEl.classList.contains('is-collapsed')));
  if (shopOpenBtn) {
    shopOpenBtn.addEventListener('click', () => setPanelCollapsed(false));
  }

  // Подкатегории: Строительство — по def.category, Технологии — по t.branch
  const SUBTABS = {
    build: [
      { id: 'all', name: 'Все' },
      { id: 'settlement', name: 'Поселение и быт' },
      { id: 'production', name: 'Лесные промыслы' },
      { id: 'logistics', name: 'Пути и фактории' },
      { id: 'steam', name: 'Паровой век', era: 2 },
    ],
    tech: [
      { id: 'all', name: 'Все' },
      { id: 'craft', name: 'Инструмент и распил' },
      { id: 'guild', name: 'Устав и лесничество' },
      { id: 'trade', name: 'Торговля' },
      { id: 'steam', name: 'Паровой век', era: 2 },
    ],
  };
  const BRANCH_NAME = { craft: 'Инструмент и распил', guild: 'Устав и лесничество', trade: 'Торговля', steam: 'Паровой век' };
  const BUILD_META = {
    workers_hut: '+2 рабочих', storage: 'Склад до 100', carpenter: 'Брёвна → брус', nursery: 'Пни растут ×3 быстрее',
    water_mill: 'Доски, у порогов +20%', loading: 'Обозы в Город', stone_market: 'Брёвна → камень',
    road: 'Сеть для дровосеков', stone_road: 'Тракт в Город',
    tenement: '+6 рабочих', boiler: 'Пар для цехов', steam_mill: 'Доски + щепа · смена 2', steam_nursery: 'Пни за 2 с',
    rail: 'Вагонетки +50%', pulp_mill: 'Щепа → бумага', rail_station: 'Эшелоны', repair_depot: 'Ремонт цехов', water_tower: 'Тушит пожары',
  };
  // Здания и технологии открытых эпох (Промышленная эпоха доступна только в прежних партиях)
  function buildList() {
    return Object.entries(TE.BUILDINGS).filter(([id, d]) => id !== 'forester_hut' && (d.era || 1) <= state.era && !(id === 'water_mill' && state.millsRetired));
  }
  function techList() {
    return Object.entries(TE.TECHS).filter(([, t]) => (t.era || 1) <= state.era);
  }
  function itemsForTab(tab) {
    if (tab === 'build') return buildList().map(([id, d]) => ({ id, cat: d.category }));
    if (tab === 'tech') return techList().map(([id, t]) => ({ id, cat: t.branch }));
    return [];
  }
  function phaseLockLabel(d) {
    if ((d.phase || 0) > TE.ERA2_PHASE) return `Фаза ${d.phase} · в разработке`;
    if (d.reqHQ && !state.hqUpgraded) return 'Нужен Дом управляющего';
    return 'Закрыто';
  }

  // Цель текущего шага обучения (для подсветки карточек, вкладок и подкатегорий — только UI)
  function questTargets() {
    const q = TE.QUESTS[quests.i];
    const out = { build: new Set(), tech: new Set(), trade: new Set() };
    if (!q) return out;
    const g = q.goal;
    const wantTech = id => {
      const miss = (TE.TECHS[id].req || []).find(rId => !hasTech(rId));
      if (miss) wantTech(miss); else out.tech.add(id);
    };
    const wantBuild = id => {
      const d = TE.BUILDINGS[id];
      if (d.reqTech && !hasTech(d.reqTech)) wantTech(d.reqTech); else out.build.add(id);
    };
    if (g.type === 'build' || g.type === 'build_staff') { if (!hasBuilding(g.id)) wantBuild(g.id); else if (g.type === 'build_staff' || g.link) out.build.add('road'); }
    else if (g.type === 'build_exit') {
      const rk = g.road || 'road';
      if (g.id && !hasBuilding(g.id)) wantBuild(g.id);
      if (g.road === 'stone_road' && !hasTech('stone_craft')) wantTech('stone_craft');
      out.build.add(rk);
    }
    else if (g.type === 'build_all') g.ids.filter(id => !hasBuilding(id)).forEach(wantBuild);
    else if (g.type === 'road_dirt' || g.type === 'road_guide' || g.type === 'staff') out.build.add('road');
    else if (g.type === 'tech') { if (!hasTech(g.id)) wantTech(g.id); }
    else if (g.type === 'mega') {
      if (!hasBuilding('water_mill')) wantBuild('water_mill');
      if (!hasBuilding('storage')) wantBuild('storage');
      else if (state.storageCap < storageUpCap()) out.trade.add('storage');
      if (!hasBuilding('nursery')) wantBuild('nursery');
      if (!hasBuilding('stone_market')) wantBuild('stone_market');
      else if (state.barteredLogs < 250) out.trade.add('market');
      if (state.pavedRoadCount < 5) wantBuild('stone_road');
      if (canCompleteMega()) out.trade.add('mega');
    }
    return out;
  }

  document.querySelectorAll('#panel .tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      if (panelEl.classList.contains('is-collapsed')) setPanelCollapsed(false);
      hideTip();
      renderUI();
    });
  });
  function openTab(tab) {
    if (!['build', 'trade', 'tech'].includes(tab)) return;
    state.activeTab = tab;
    if (panelEl.classList.contains('is-collapsed')) setPanelCollapsed(false);
    renderUI();
  }

  function subFilter(cat) {
    const s = state.activeSub[state.activeTab];
    return !s || s === 'all' || s === cat;
  }
  function renderSubTabs(targets) {
    const defs = (SUBTABS[state.activeTab] || []).filter(st => (st.era || 1) <= state.era);
    if (!defs.length) return '';
    const items = itemsForTab(state.activeTab);
    const tset = targets[state.activeTab];
    return defs.map(st => {
      const list = st.id === 'all' ? items : items.filter(it => it.cat === st.id);
      const cls = 'subtab' + (state.activeSub[state.activeTab] === st.id ? ' is-active' : '')
        + (st.id !== 'all' && list.some(it => tset.has(it.id)) ? ' has-target' : '');
      return `<button class="${cls}" data-sub="${st.id}" title="${st.id === 'all' ? 'Показать все' : st.name}">${st.name}<span class="subtab-n">${list.length}</span></button>`;
    }).join('');
  }
  subTabsEl.addEventListener('click', e => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    state.activeSub[state.activeTab] = b.dataset.sub;
    hideTip();
    renderUI();
  });

  // Только игровое условие. Кнопка остаётся в Tab-порядке и вызывает
  // обычную команду с проверкой текущего состояния, без доверия к DOM.
  const availability = ready => ready ? '' : ' data-unavailable aria-description="Нажми, чтобы узнать причину"';
  const actionAttrs = (act, ready, id) =>
    `data-act="${act}"` + (id ? ` data-id="${id}"` : '') + availability(ready);
  const unreleased = d => (d.era || 1) > state.era || (d.phase || 0) > TE.ERA2_PHASE;
  const canOfferUpgrade = nx => !!nx && !getActiveTutorialAllowed() && hasBuilding('storage') && !nx.lock && canAfford(nx.cost);
  function canOfferStaff(b) {
    return isStaffAllowed(b.type) && crewCount(b) < crewSlots(b) && r.workers.some(availableForShift) && TE.Logistics.linkedToHub(map, b);
  }

  // ---- Карточки ----
  function buildCardInfo(id) {
    const def = TE.BUILDINGS[id];
    const cost = getBuildingCost(id);
    const techOk = !def.reqTech || hasTech(def.reqTech);
    const workerOk = true;
    const afford = canAfford(cost);
    const count = id === 'road' ? state.dirtRoadCount : (id === 'stone_road' ? state.pavedRoadCount : countBuildings(id));
    const atMax = !!(def.maxCount && !def.isRoad && count >= def.maxCount);
    const ready = !contentLock(def) && isBuildAllowedByTutorial(id) && !atMax && techOk && afford;
    return { id, def, cost, techOk, workerOk, afford, count, atMax, ready };
  }
  function buildCardHTML(id, targets) {
    const c = buildCardInfo(id), def = c.def;
    const sel = state.buildMode === id, target = targets.build.has(id);
    const tutAllowed = isBuildAllowedByTutorial(id);
    const lock = contentLock(def);
    let st = (lock || !tutAllowed) ? 'locked' : (c.atMax ? 'locked' : (!c.techOk ? 'locked' : (!c.afford ? 'short' : 'ok')));
    const attrs = actionAttrs('build', c.ready, id);
    let action;
    if (lock) action = U.btn(phaseLockLabel(def), 'btn-primary', unreleased(def) ? 'disabled' : attrs, 'lock');
    else if (!tutAllowed && c.count > 0 && !def.isRoad)
      action = U.btn(def.maxCount > 1 ? `Построено ${c.count} из ${def.maxCount}` : 'Построено', 'btn-done', def.maxCount > c.count ? attrs : 'disabled', 'check');
    else if (!tutAllowed) action = U.btn('По заданию позже', 'btn-primary', attrs, 'lock');
    else if (c.atMax) action = U.btn(`Лимит ${def.maxCount}`, 'btn-primary', attrs, 'lock');
    else if (sel && c.ready) action = U.btn('Ставь на карту', 'btn-primary is-active', attrs, 'target');
    else if (!c.techOk) action = U.btn(TE.TECHS[def.reqTech].name, 'btn-primary', attrs, 'lock');
    else action = U.btn('Построить', 'btn-primary', attrs);
    const cls = 'bcard paper' + (sel ? ' is-selected' : '') + (st === 'locked' ? ' is-locked' : '') + (st === 'short' ? ' is-short' : '') + (target ? ' is-target' : '');
    const meta = (id === 'road' && guideActive()) ? 'Бесплатно · только подсветка' : (BUILD_META[id] || '');
    const capNote = def.maxCount && !def.isRoad ? ` <span class="bcard-count">до ${def.maxCount}</span>` : '';
    return `<article class="${cls}" data-card="${id}" data-tip="b:${id}" ${st === 'ok' && !sel ? `data-act="build" data-id="${id}"` : ''}>
      <div class="bcard-art">${artHTML(id)}${c.count ? `<span class="bcard-count" title="Построено">×${c.count}${def.maxCount && !def.isRoad ? '/' + def.maxCount : ''}</span>` : ''}
        ${st === 'locked' ? `<span class="bcard-lock">${U.I('lock')}</span>` : ''}${target ? '<span class="bcard-flag">Задание</span>' : ''}</div>
      <div class="bcard-body">
        <h4 class="bcard-name">${def.name}${capNote}</h4>
        <div class="bcard-cost">${U.cost(c.cost, st === 'locked' ? null : state)}</div>
        <div class="bcard-meta">${meta}</div>
        <div class="bcard-act">${action}${id === 'road' ? U.btn('', 'btn-secondary bcard-shovel' + (state.buildMode === 'shovel' ? ' is-active' : ''), 'data-act="shovel" title="Лопата: убрать клетку дороги (грунт +1 монета, мостовая +½ камня). Esc или ПКМ — выйти" aria-label="Лопата"', 'shovel') : ''}</div>
      </div></article>`;
  }
  function techCardHTML(id, targets) {
    const t = TE.TECHS[id];
    const done = hasTech(id);
    const tutAllowed = isTechAllowedByTutorial(id);
    const reqsMet = (t.req || []).every(rId => hasTech(rId));
    const reqNames = (t.req || []).map(rId => TE.TECHS[rId].name).join(', ');
    const afford = canAfford(t.cost), target = targets.tech.has(id);
    const lock = !done && contentLock(t);
    const attrs = actionAttrs('tech', !lock && tutAllowed && reqsMet && afford, id);
    const action = done ? U.btn('Изучено', 'btn-done', 'disabled', 'check')
      : lock ? U.btn(phaseLockLabel(t), 'btn-primary', unreleased(t) ? 'disabled' : attrs, 'lock')
      : !tutAllowed ? U.btn('По заданию позже', 'btn-primary', attrs, 'lock')
      : !reqsMet ? U.btn(`Сначала: ${reqNames}`, 'btn-primary', attrs, 'lock')
      : U.btn('Изучить', 'btn-primary', attrs);
    const cls = 'tcard paper' + (done ? ' is-done' : '') + ((lock || !reqsMet || !tutAllowed) && !done ? ' is-locked' : '') + (target ? ' is-target' : '');
    return `<article class="${cls}" data-card="tech:${id}" data-tip="t:${id}">
      <div class="tcard-top"><span class="tcard-branch">${BRANCH_NAME[t.branch] || ''}</span>${target ? '<span class="bcard-flag">Задание</span>' : ''}</div>
      <h4 class="tcard-name">${t.name}</h4>
      ${done ? '' : `<div class="bcard-cost">${U.cost(t.cost, (reqsMet && tutAllowed && !lock) ? state : null)}</div>`}
      <p class="bcard-desc">${TE.iconize(t.desc)}${reqNames && !done ? ` <span class="tcard-req">Требует: ${reqNames}</span>` : ''}</p>
      <div class="bcard-act">${action}</div></article>`;
  }
  function tradeHTML(targets) {
    const hasLoad = hasBuilding('loading'), dock = connectedBuilding('loading');
    const beamKeep = beamsReserved();
    const sellLogsOk = dock && isTradeAllowedByTutorial() && state.logs >= 10;
    const sellBeamsOk = dock && isTradeAllowedByTutorial() && state.beams >= 5 && !(state.beams - 5 < beamKeep);
    const arrow = `<span class="xarrow">${U.I('chevron_right')}</span>`;
    const c1 = `<article class="xcard paper${hasLoad ? '' : ' is-locked'}">
      <h4 class="bcard-name"><span class="xcard-ico">${artHTML('loading')}</span>Погрузочный пункт <span class="pill${dock ? ' pill-ok' : ''}">${dock ? 'Есть дорога' : hasLoad ? 'Нет дороги' : 'Не построен'}</span></h4>
      <p class="bcard-desc">${dock ? 'Повозка сама вывозит излишки брёвен. Продай партию вручную, если монеты нужны сейчас.' : hasLoad ? 'Соедини пункт с сетью дорог.' : 'Построй Погрузочный пункт, чтобы продавать древесину в Город.'}</p>
      <div class="xcard-rows">
        <div class="xrow">${U.cost({ logs: 10 })}${arrow}${U.cost({ coins: sellEarn(15) })}${U.btn('Продать', 'btn-primary btn-sm', actionAttrs('sell-logs', sellLogsOk), 'wagon')}</div>
        <div class="xrow" ${beamKeep > 0 && state.beams - 5 < beamKeep ? `title="Резерв ${beamKeep} бруса на развитие"` : ''}>${U.cost({ beams: 5 })}${arrow}${U.cost({ coins: sellEarn(22) })}${U.btn('Продать', 'btn-primary btn-sm', actionAttrs('sell-beams', sellBeamsOk), 'wagon')}</div>
        ${beamKeep > 0 && state.beams - 5 < beamKeep ? `<span class="xnote">Брус в резерве: ${beamKeep} на развитие</span>` : ''}
      </div></article>`;
    const hasSt = hasBuilding('storage'), stNx = storageNext(), stMax = !stNx;
    const stGoal = state.era >= 2 ? (stNx ? stNx.cap : state.storageCap) : storageUpCap();
    const stOk = canOfferUpgrade(stNx);
    const stDesc = !hasSt ? 'Сначала построй Склад древесины в обучении.'
      : state.era < 2 ? `Условие эпохи №1: расширить склад до ${storageUpCap()} (кнопка в инфокарточке склада).`
      : `Уровень ${storageLvl()} из ${storageMaxLevel()}.${stNx ? ` Следующий — до ${stNx.cap}.${stNx.lock ? ' ' + stNx.lock : ''}` : ' Предел Эпохи 2.'}`;
    const c2 = `<article class="xcard paper${targets.trade.has('storage') ? ' is-target' : ''}">
      <h4 class="bcard-name"><span class="xcard-ico">${artHTML('storage')}</span>Склад древесины <span class="pill${stMax ? ' pill-ok' : ''}">${state.storageCap}/${stGoal}</span></h4>
      <p class="bcard-desc">${stDesc}</p>
      <div class="xrow">${stMax ? `<span class="i-ok"><b>Расширен до ${state.storageCap}</b></span>${U.btn('Готово', 'btn-done btn-sm', 'disabled', 'check')}`
        : `${U.cost(stNx.cost, hasSt ? state : null)}${U.btn('Расширить', 'btn-primary btn-sm', actionAttrs('upgrade-storage', stOk), hasSt && !stNx.lock ? 'arrow_up' : 'lock')}`}</div>
      </article>`;
    const hasM = hasBuilding('stone_market'), market = connectedBuilding('stone_market');
    const c3 = `<article class="xcard paper${hasM ? '' : ' is-locked'}${targets.trade.has('market') ? ' is-target' : ''}">
      <h4 class="bcard-name"><span class="xcard-ico">${artHTML('stone_market')}</span>Рынок камня <span class="pill${state.barteredLogs >= 250 ? ' pill-ok' : ''}">${state.barteredLogs}/250</span></h4>
      <p class="bcard-desc">${market ? 'Меняй брёвна на камень партиями — камень нужен для мостовой.' : hasM ? 'Соедини рынок с сетью дорог.' : `Сначала построй Рынок камня${hasTech('stone_craft') ? '' : ' (нужна технология «Каменное ремесло»)'}.`}</p>
      <div class="xrow">${U.cost({ logs: 25 }, hasM ? state : null)}${arrow}${U.cost({ stone: barterOut(5) })}${U.btn('Обменять', 'btn-primary btn-sm', actionAttrs('barter', market && hasTech('stone_craft') && isTradeAllowedByTutorial() && state.logs >= 25), hasM ? 'scales' : 'lock')}</div>
      </article>`;
    const mp = E1.megaProject, items = megaItems(), nDone = items.filter(i => i.cur >= i.max).length, ready = canCompleteMega(), won = state.era >= 2 || state.era1Completed;
    const c4 = `<article class="xcard paper mega${ready && !won ? ' is-ready' : ''}${won ? ' is-won' : ''}">
      <h4 class="bcard-name"><span class="xcard-ico">${U.I(won ? 'crown' : 'flag')}</span>${mp.name} <span class="pill pill-gold">Эпоха 1</span></h4>
      <ul class="mega-list">${items.map(i => `<li class="${i.cur >= i.max ? 'is-done' : ''}"><span class="q-check">${i.cur >= i.max ? U.I('check') : ''}</span>${i.short}<b>${Math.min(i.cur, i.max)}/${i.max}</b></li>`).join('')}</ul>
      <div class="bcard-act">${won ? U.btn(state.era >= 2 ? 'Обоз в Городе' : 'Скоро', 'btn-done', 'disabled', 'crown')
        : U.btn(ready ? 'Выехать в Город' : `К выезду · готово ${nDone} из ${items.length}`, 'btn-gold', actionAttrs('mega', ready), 'wagon')}
        ${U.btn('К тракту', 'btn-ghost btn-sm', 'data-act="open-window" data-win="tract"', 'door')}</div>
      </article>`;
    const cb = TE.STEAM.coalBuy;
    const c5 = state.era < 2 ? '' : `<article class="xcard paper">
      <h4 class="bcard-name"><span class="xcard-ico">${U.I('coal')}</span>Уголь для котлов <span class="pill">временно</span></h4>
      <p class="bcard-desc">До Промышленной биржи (Фаза 3) уголь покупают здесь. Котельная на угле питает 4 цеха, на щепе — 2.</p>
      <div class="xrow">${U.cost({ coins: cb.coins }, state)}${arrow}${U.cost({ coal: cb.coal })}${U.btn('Купить', 'btn-primary btn-sm', actionAttrs('buy-coal', state.coins >= cb.coins), 'coal')}</div>
      </article>`;
    let c6 = '';
    if (state.era >= 2 && TE.ERA2_PHASE >= 2) {
      const mp2 = TE.ERAS[2].megaProject, its = megaItems2(), won2 = state.era >= 3;
      c6 = `<article class="xcard paper mega${won2 ? ' is-won' : ''}">
      <h4 class="bcard-name"><span class="xcard-ico">${U.I(won2 ? 'crown' : 'flag')}</span>${mp2.name} <span class="pill pill-gold">Эпоха 2</span></h4>
      <ul class="mega-list">${its.map(i => `<li class="${i.cur >= i.max ? 'is-done' : ''}"><span class="q-check">${i.cur >= i.max ? U.I('check') : ''}</span>${i.short}<b>${i.max === 1 ? (i.cur >= i.max ? 'да' : 'нет') : `${Math.min(i.cur, i.max)}/${i.max}`}</b></li>`).join('')}</ul>
      <div class="bcard-act">${won2 ? U.btn('Магистраль открыта · Эпоха 3', 'btn-done', 'disabled', 'crown')
        : U.btn('Скоро', 'btn-done', 'disabled', 'crown')}
        ${stationOf() ? U.btn('К станции', 'btn-ghost btn-sm', 'data-act="open-window" data-win="station"', 'door') : ''}</div>
      </article>`;
    }
    return repairCard() + c1 + c2 + c3 + c4 + c5 + c6;
  }
  function megaItems() {
    const R = E1.megaProject.reqs;
    return [
      { name: `Склад древесины до ${R.storageCap}`, short: `Склад до ${R.storageCap}`, cur: state.storageCap, max: R.storageCap },
      { name: hasBuilding('nursery') ? 'Высадить саженцы' : 'Питомник и саженцы', short: 'Саженцы', cur: hasBuilding('nursery') ? state.saplingsPlanted : 0, max: R.saplingsPlanted },
      { name: 'Обменять брёвна на камень', short: 'Бартер брёвен', cur: state.barteredLogs, max: R.barteredLogs },
      { name: 'Каменная мостовая — путь в Город', short: 'Мостовая в Город', cur: state.pavedRoadCount, max: R.pavedRoadCount, unit: 'кл.' },
    ];
  }

  tabBody.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || el.disabled || !activeSession()) return;
    const act = el.dataset.act, id = el.dataset.id;
    if (act === 'upgrade-storage' && e.detail > 1) return;
    if (act === 'build') { if (checkBuildStart(id) && state.buildMode !== id) setBuildMode(id); }
    else if (act === 'shovel') setBuildMode(state.buildMode === 'shovel' ? null : 'shovel');
    else if (act === 'tech') buyTech(id);
    else if (act === 'repair') repairSupply();
    else if (act === 'sell-logs') sellOrder('logs', 10, 15);
    else if (act === 'sell-beams') sellOrder('beams', 5, 22);
    else if (act === 'upgrade-storage') upgradeStorage();
    else if (act === 'buy-coal') buyCoal();
    else if (act === 'mega2') completeRailMega();
    else if (act === 'barter') barterStone(25, 5);
    else if (act === 'mega') completeMegaProject();
    else if (act === 'open-window' && TE.Windows) TE.Windows.open(el.dataset.win);
  });

  let lastBodyKey = null, lastBodyHTML = '', lastSubHTML = '';
  function renderUI() {
    const targets = questTargets();
    const tab = state.activeTab;
    const anyTarget = (targets.build && targets.build.size > 0) || (targets.tech && targets.tech.size > 0) || (targets.trade && targets.trade.size > 0);
    if (shopOpenBtn) shopOpenBtn.classList.toggle('has-target', !!anyTarget);
    document.querySelectorAll('#panel .tab').forEach(b => {
      b.classList.toggle('is-active', b.dataset.tab === tab);
      b.classList.toggle('has-target', b.dataset.tab !== tab && targets[b.dataset.tab] && targets[b.dataset.tab].size > 0);
    });
    panelEl.classList.toggle('tab-build', tab === 'build');
    panelEl.classList.toggle('tab-tech', tab === 'tech');
    panelEl.classList.toggle('tab-trade', tab === 'trade');
    const sub = renderSubTabs(targets);
    if (sub !== lastSubHTML) { subTabsEl.innerHTML = sub; lastSubHTML = sub; }
    subTabsEl.hidden = !sub;
    let html = '';
    if (tab === 'build') {
      for (const [id, def] of buildList()) if (subFilter(def.category)) html += buildCardHTML(id, targets);
      tabBody.style.setProperty('--cols', 9);
    } else if (tab === 'tech') {
      for (const [id, t] of techList()) if (subFilter(t.branch)) html += techCardHTML(id, targets);
      tabBody.style.setProperty('--cols', 7);
    } else {
      html = tradeHTML(targets);
    }
    if (html !== lastBodyHTML) {
      // Смена вкладки/сабтаба — новая разметка (карточки появляются с анимацией cardPopIn).
      // Тот же раздел — точечное обновление: карточки не «подпрыгивают», кнопка под курсором не пересоздаётся.
      const bodyKey = state.activeTab + '|' + (state.activeSub[state.activeTab] || '');
      if (bodyKey !== lastBodyKey || !TE.morph) tabBody.innerHTML = html; else TE.morph(tabBody, html);
      lastBodyKey = bodyKey;
      lastBodyHTML = html;
      if (tipKey) refreshTip();
    }
    renderBuildHint();
    layoutFloating();
    if (TE.Windows) TE.Windows.refresh();
  }

  // ---- Тултип карточек: описание + каких ресурсов не хватает ----
  const tipEl = $('tooltip');
  let tipKey = null;
  function tipHTML(key) {
    const [kind, id] = key.split(':');
    if (kind === 'b') {
      const c = buildCardInfo(id), def = c.def;
      let rows = U.tipRows(c.cost, state);
      if (def.workersUsed) rows += `<div class="tip-row ${c.workerOk ? 'is-ok' : 'is-short'}"><span>${U.I('workers')}Рабочие</span><span>${workersFree()} / ${def.workersUsed}${c.workerOk ? '' : '<em>нет свободных</em>'}</span></div>`;
      let help;
      const lock = contentLock(def);
      if (def.ironCost) rows += `<div class="tip-row"><span>${U.I('iron')}Железо (с Фазы 3)</span><span>${def.ironCost}</span></div>`;
      if (lock) help = `<p class="tip-help is-bad">${U.I('lock')} ${lock}</p>`;
      else if (!c.techOk) help = `<p class="tip-help is-bad">${U.I('lock')} Нужна технология «${TE.TECHS[def.reqTech].name}» (вкладка «Технологии»).</p>`;
      else if (!c.workerOk) help = '<p class="tip-help">Построй Хижину рабочих — она даёт +2 рабочих.</p>';
      else if (!c.afford) { const k = Object.keys(c.cost).find(k => (state[k] || 0) < c.cost[k]); help = `<p class="tip-help">${U.HELP[k] || ''}</p>`; }
      else help = `<p class="tip-help">Нажми, затем кликни ЛКМ по карте.${def.isRoad ? ' Дорога остаётся выбранной — клади клетки подряд.' : ''}</p>`;
      return `<b class="tip-title">${def.name}</b><p class="tip-desc">${TE.iconize(def.desc)}</p>${rows}${help}`;
    }
    if (kind === 't') {
      const t = TE.TECHS[id], done = hasTech(id);
      const missReq = (t.req || []).filter(rId => !hasTech(rId)).map(rId => TE.TECHS[rId].name);
      let help = '';
      const lock = !done && contentLock(t);
      if (done) help = '<p class="tip-help">Уже изучено.</p>';
      else if (lock) help = `<p class="tip-help is-bad">${U.I('lock')} ${lock}</p>`;
      else if (missReq.length) help = `<p class="tip-help is-bad">${U.I('lock')} Сначала изучи: ${missReq.join(', ')}.</p>`;
      else if (!canAfford(t.cost)) { const k = Object.keys(t.cost).find(k => (state[k] || 0) < t.cost[k]); help = `<p class="tip-help">${U.HELP[k] || ''}</p>`; }
      return `<b class="tip-title">${t.name}</b><p class="tip-desc">${TE.iconize(t.desc)}</p>${done ? '' : U.tipRows(t.cost, state)}${help}`;
    }
    return '';
  }
  function positionTip(anchor) {
    const a = anchor.getBoundingClientRect();
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    const pr = panelEl.getBoundingClientRect();
    let x = a.left + a.width / 2 - tw / 2;
    let y = Math.min(a.top, pr.top) - th - 12;
    x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    y = Math.max(8, y);
    const blocks = ['questBody', 'qToggle', 'infoCard', 'resbar', 'buildHint'].map(id => $(id)).filter(Boolean);
    for (let n = 0; n < 6; n++) {
      const r = { left: x, top: y, right: x + tw, bottom: y + th };
      const hit = blocks.find(el => {
        const b = el.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) return false;
        return r.right > b.left + 4 && r.left < b.right - 4 && r.bottom > b.top + 4 && r.top < b.bottom - 4;
      });
      if (!hit) break;
      const b = hit.getBoundingClientRect();
      const left = b.left - tw - 10, right = b.right + 10;
      x = (Math.abs(left - r.left) < Math.abs(right - r.left) ? left : right);
      x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    }
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
    tipEl.style.setProperty('--arrow-x', Math.max(14, Math.min(tw - 14, a.left + a.width / 2 - x)) + 'px');
  }
  function showTip(el) {
    tipKey = el.dataset.tip;
    tipEl.innerHTML = tipHTML(tipKey);
    tipEl.classList.add('is-on');
    positionTip(el);
  }
  function refreshTip() {
    const el = tabBody.querySelector(`[data-tip="${tipKey}"]`);
    if (!el || !el.matches(':hover')) { hideTip(); return; }
    tipEl.innerHTML = tipHTML(tipKey);
    positionTip(el);
  }
  function hideTip() { tipKey = null; tipEl.classList.remove('is-on'); }
  tabBody.addEventListener('mouseover', e => {
    const el = e.target.closest('[data-tip]');
    if (!el || state.buildMode) { if (tipKey) hideTip(); return; }
    if (el.dataset.tip !== tipKey) showTip(el);
  });
  tabBody.addEventListener('mouseleave', hideTip);

  // ---- Полоса режима стройки: что выбрано, ЛКМ — поставить, Esc — отмена ----
  const hintEl = $('buildHint');
  let lastHintType = undefined;
  function renderBuildHint() {
    const type = state.buildMode;
    const hintKey = type + (type === 'road' && guideActive() ? ':free' : '');
    if (hintKey === lastHintType) return;
    lastHintType = hintKey;
    if (!type) { hintEl.hidden = true; return; }
    if (type === 'shovel') {
      hintEl.innerHTML = `<span class="h-what"><span class="h-ico">${U.I('shovel')}</span>Лопата · грунт +1 монета, мостовая +½ камня</span>
        <span><kbd>ЛКМ</kbd> убрать клетку дороги</span><span><kbd>Esc</kbd>/<kbd>ПКМ</kbd> закончить</span>`;
      hintEl.hidden = false; layoutFloating(); return;
    }
    const def = TE.BUILDINGS[type];
    const freeNote = type === 'road' && guideActive() ? ' · бесплатно, только номера' : '';
    hintEl.innerHTML = `<span class="h-what"><span class="h-ico">${artHTML(type)}</span>${def.name}${freeNote}</span>
      <span><kbd>ЛКМ</kbd> ${def.isRoad ? 'класть клетки' : 'поставить'}</span><span><kbd>Esc</kbd> ${def.isRoad ? 'закончить' : 'отмена'}</span>`;
    hintEl.hidden = false;
    layoutFloating();
  }
  function layoutFloating() {
    if (!panelEl) return;
    if (panelEl.classList.contains('is-collapsed')) {
      hintEl.style.bottom = '72px';
      return;
    }
    const top = panelEl.getBoundingClientRect().top;
    hintEl.style.bottom = Math.round(innerHeight - top + 10) + 'px';
  }

  // =====================================================================
  // ---- Карточка выбранного здания (клик по зданию на карте) ----
  // =====================================================================
  const infoEl = $('infoCard');
  let selected = null, lastInfoRender = 0, lastInfoHTML = '';
  function selectBuilding(b, render = true) {
    selected = b || null;
    lastInfoHTML = '';
    updateRoadPreviewForSelection();
    if (render) renderInfoCard();
    else infoEl.hidden = !selected;
  }
  function infoStats(b) {
    const t = b.type, rows = [];
    const row = (k, v) => rows.push(`<div><dt>${k}</dt><dd>${v}</dd></div>`);
    if (t === 'forester_hut') {
      const cuttersCount = activeCuttersCount();
      const forestersCount = staffedCount('nursery');
      const carpentersCount = staffedCount('carpenter');
      const sawyersCount = staffedCount('water_mill');
      row('Работает / Всего', `${workersUsed()} из ${state.workersTotal}`);
      row('Свободны (отдыхают)', `${workersFree()} чел.`);
      row(`${U.I('axe')} Дровосеки (рубка)`, `${cuttersCount} чел.`);
      row(`${U.I('sapling')} Лесничие (посадки)`, `${forestersCount} чел.`);
      row(`${U.I('beams')} Плотники (верстак)`, `${carpentersCount} чел.`);
      row(`${U.I('saw')} Пильщики (лесопилка)`, `${sawyersCount} чел.`);
    } else if (t === 'workers_hut') {
      row('Всего рабочих', `${state.workersTotal} чел.`);
      row('Отправлено работать', `${workersUsed()} чел.`);
      row('Свободны (отдыхают)', `${workersFree()} чел.`);
      row(`${U.I('axe')} Дровосеки на вырубке`, `${activeCuttersCount()} чел.`);
    } else if (t === 'storage') {
      const pct = Math.round(state.logs / state.storageCap * 100), nx = storageNext();
      row('Вместимость', nx ? `${state.storageCap} → <b>${nx.cap}</b>` : String(state.storageCap));
      row('Заполнено', `${state.logs} брёвен <span class="i-pct">${pct}%</span>`);
      if (state.era < 2) row('Условие эпохи', state.storageCap >= storageUpCap() ? '<span class="i-ok">выполнено</span>' : `нужно ${storageUpCap()} (улучшение в финале)`);
      else row('Уровень', `${storageLvl()} из ${storageMaxLevel()}`);
    } else if (t === 'carpenter') {
      const keep = logsReserved(), working = isReady(b) && !benchHold() && state.logs - keep >= 1 && state.beams < state.storageCap;
      row('Профессия гильдии', `${U.I('beams')} Плотник (1 раб.)`);
      row('Производство', '+1 брус за 2,4 с');
      row('Брус на складе', `${state.beams} / ${state.storageCap}`);
      row('Состояние', working ? '<span class="i-ok">работает</span>' : U.esc(b.problemShort || 'ждёт сырья'));
    } else if (t === 'nursery') {
      row('Профессия гильдии', `${U.I('sapling')} Лесничий (1 раб.)`);
      row('Высажено саженцев', `${state.saplingsPlanted}`);
      row('Отрастание пней', '6 с вместо 18 с, пока лесничий на месте');
      row('Условие эпохи', state.saplingsPlanted >= 5 ? '<span class="i-ok">выполнено</span>' : `${state.saplingsPlanted} из 5`);
    } else if (t === 'water_mill') {
      row('Профессия гильдии', `${U.I('saw')} Пильщик (1 раб.)`);
      row('Производство', '1 бревно → 1–2 доски за 2,4 с');
      row('Бонус порогов', b.nearRapids ? '<span class="i-ok">+20% активен</span>' : 'нет (ставь у порогов)');
      row('Доски на складе', `${state.planks} / ${state.storageCap}`);
    } else if (t === 'loading') {
      row('Автоэкспорт', tradeStatus(t, TE.Logistics.linkedToHub(map,b)));
      row('Обоз', `−2 бревна → +${exportEarn()} монет`);
      row('Партия вручную', `10 брёвен → ${sellEarn(15)} монет`);
    } else if (t === 'stone_market') {
      row('Состояние', tradeStatus(t, TE.Logistics.linkedToHub(map,b)));
      row('Обмен', `25 брёвен → ${barterOut(5)} камня`);
      row('Обменяно', `${state.barteredLogs} / 250`);
      row('Камень', state.stone);
    } else if (t === 'tenement') {
      row('Жильцы', `+${b.def.workersBonus} рабочих`);
      row('Всего рабочих', `${state.workersTotal} чел.`);
      row('Свободны (отдыхают)', `${workersFree()} чел.`);
    } else if (t === 'boiler') {
      const S = TE.STEAM;
      row('Профессия', `${U.I('workers')} Кочегар (1 раб.)`);
      row('Топка', b.burning ? `<span class="i-ok">${b.fuelUsed === 'coal' ? 'уголь' : 'щепа'} · ${b.burning} слота пара</span>` : (b.noLoad ? 'ждёт: в радиусе нет цеха со сменой' : '<span class="i-warn">холодная</span>'));
      row('Занято слотов', `${b.slotsUsed || 0} из ${b.burning || 0}`);
      row('Топливо', b.fuel === 'chips' ? 'только щепа (уголь бережём)' : 'сначала уголь, потом щепа');
      row('Расход за 4,8 с', `${S.coalPerBurn} угля → ${S.coalSlots} слота или ${S.chipsPerBurn} щепы → ${S.chipsSlots}`);
      row(`${U.I('coal')} Уголь / ${U.I('chips')} щепа`, `${Math.floor(state.coal || 0)} / ${Math.floor(state.chips || 0)}`);
      row('Радиус теплосети', `${b.def.steamRadius} кл.`);
    } else if (t === 'steam_mill') {
      const sl = b.mode === 'sleepers' && hasTech('sleeper_treat');
      const R = sl ? b.def.recipeSleepers : b.def.recipe;
      row('Смена', 'Пильщик + Оператор (2 раб.)');
      row('Режим', sl ? 'Шпалы' : 'Доски');
      row('Рецепт за 2,4 с', sl ? `${R.in.logs} бревна → ${R.out.sleepers} шпалы + ${R.out.chips} щепы` : `${R.in.logs} бревна → ${R.out.planks} досок + ${R.out.chips} щепы`);
      row('Пар', b.steamOk ? '<span class="i-ok">есть</span>' : '<span class="i-warn">нет — КПД 20%</span>');
      row('Доски на складе', `${state.planks} / ${state.storageCap}`);
      row('Рельсы до склада', TE.Logistics.railPathBetween(map, b, storageDepot()) ? '<span class="i-ok">есть, вагонетки ходят</span>' : 'нет');
    } else if (t === 'pulp_mill') {
      const R = b.def.recipe;
      row('Смена', 'Два оператора (2 раб.)');
      row('Рецепт за 2,4 с', `${R.in.chips} щепы + ${R.in.logs} бревно → ${R.out.paper} рулона бумаги`);
      row('Пар', b.steamOk ? '<span class="i-ok">есть</span>' : '<span class="i-warn">нет — КПД 20%</span>');
      row('Рельсы до склада', b.railOk ? '<span class="i-ok">есть</span>' : '<span class="i-warn">нет — цех стоит</span>');
      row(`${U.I('paper')} Бумага на складе`, `${Math.floor(state.paper || 0)} / ${state.storageCap}`);
    } else if (t === 'rail_station') {
      row('Профессия', `${U.I('workers')} Машинист (1 раб.)`);
      row('Рельсы до склада', b.railOk ? '<span class="i-ok">есть</span>' : '<span class="i-warn">нет — эшелоны не ходят</span>');
      row('Эшелон', `раз в ${(stationCycleMs() / 1000).toFixed(1).replace('.', ',')} с${hasTech('steam_crane') ? ' (Паровой кран)' : ''}`);
      row('Отправлено эшелонов', `${state.echelons || 0}`);
      row('Копить на Магистраль', state.hoardMega ? 'да — шпалы и бумага не продаются' : 'нет');
    } else if (t === 'steam_nursery') {
      row('Профессия', `${U.I('sapling')} Лесничий (1 раб.)`);
      row('Пар', b.steamOk ? '<span class="i-ok">есть — пни за 2 с</span>' : '<span class="i-warn">нет — теплица не греет</span>');
      row('Отрастание пней', `${b.def.regrowSec} с при паре (без него — как раньше)`);
    }
    if (b.def && crewSlots(b) > 1) {
      const n = crewSlots(b), here = crewArrived(b), way = crewCount(b) - here;
      row('Смена', `<span class="${here >= n ? 'i-ok' : 'i-warn'}">${here}/${n} на месте</span>${way ? ` · ${way} в пути` : ''}${here && here < n ? ' · КПД 50%' : ''}`);
    } else if (b.def && b.def.staffSlot) {
      row('Рабочий', b.staffArrived ? '<span class="i-ok">на месте</span>' : (b.staff ? (b.staffList[0]?.pending ? 'сдаёт брёвна' : 'идёт по дороге') : '<span class="i-warn">не привязан</span>'));
    }
    if (b.problemText) row('Почему стоит', b.problemText);
    if (isHome(b) && demolishBlockReason(b)) row('Снос', U.esc(demolishBlockReason(b)));
    if (b.def && b.def.maxCount) row('Лимит', `${countBuildings(b.type)} из ${b.def.maxCount}`);
    return `<dl class="i-stats">${rows.join('')}</dl>`;
  }
  function renderInfoCard() {
    lastInfoRender = performance.now();
    if (!selected || !map.buildings.includes(selected)) { selected = null; infoEl.hidden = true; lastInfoHTML = ''; return; }
    if (TE.Windows && TE.Windows.isOpen()) { infoEl.hidden = true; return; }
    const b = selected, def = b.def;
    const isStorage = b.type === 'storage';
    const lvl = b.level || 1;
    let extra = '', actions = '', roadBlock = '';
    const offer = roadOffer(b);
    if (offer) {
      const {path,cost,why,manual} = offer;
      const target = isHome(b) || b.type === 'forester_hut' ? 'к мосту' :
        b.type === 'storage' ? 'к мосту и штабу' : 'к сети';
      if (path?.length) {
        roadBlock = `<div class="i-road-link"><span class="i-up-label">Дорога ${target} · ${path.length} кл.</span>${U.cost(cost,state)}</div>`;
      }
      if (why) roadBlock += `<p class="i-why">${U.I('info')}<span>${U.esc(why)}</span></p>`;
      actions = U.btn('Построить дорогу','btn-primary',actionAttrs('road-link', !why),'road')
        + (manual ? U.btn('Вручную','btn-secondary','data-act="road-manual"','hammer') : '');
    }
    if (isStorage) {
      const nx = storageNext();
      if (!nx) extra = `<div class="i-max">${U.I('check')} Максимальная вместимость Эпохи ${state.era >= 2 ? 2 : 1}</div>`;
      else if (!getActiveTutorialAllowed()) {
        const c = nx.cost, ok = canOfferUpgrade(nx);
        const k = Object.keys(c).find(k => (state[k] || 0) < c[k]);
        const why = nx.lock || (ok ? '' : U.HELP[k] || '');
        extra = `<div class="i-upgrade"><span class="i-up-label">Улучшение до ${nx.cap} ед. · уровень ${nx.level}</span>${U.cost(c, state)}</div>
          ${why ? `<p class="i-why">${U.I(nx.lock ? 'lock' : 'info')}<span>${why}</span></p>` : ''}`;
        actions = U.btn('Улучшить склад', 'btn-primary', actionAttrs('upgrade-storage', ok), 'arrow_up') + actions;
      } else {
        extra = `<p class="i-why">${U.I('info')}<span>Прокачка до ${storageUpCap()} — на финальном шаге эпохи.</span></p>`;
      }
    } else if (b.type === 'boiler') {
      const cb = TE.STEAM.coalBuy;
      actions = U.btn(b.fuel === 'chips' ? 'Топить и углём' : 'Только щепа', 'btn-secondary', `data-act="boiler-fuel" data-mode="${b.fuel === 'chips' ? 'auto' : 'chips'}"`, 'chips')
        + U.btn(`${cb.coal} угля за ${cb.coins}`, 'btn-secondary', actionAttrs('buy-coal', state.coins >= cb.coins), 'coal')
        + U.btn('Строить ещё', 'btn-secondary', actionAttrs('build-more', buildCardInfo(b.type).ready, b.type), 'hammer') + actions;
    } else if (b.type === 'steam_mill') {
      const sl = b.mode === 'sleepers';
      actions = U.btn(sl ? 'Режим: доски' : 'Режим: шпалы', 'btn-secondary', actionAttrs('mill-mode', hasTech('sleeper_treat')) + ` data-mode="${sl ? 'planks' : 'sleepers'}"`, sl ? 'planks' : 'sleepers')
        + U.btn('Строить ещё', 'btn-secondary', actionAttrs('build-more', buildCardInfo(b.type).ready, b.type), 'hammer') + actions;
    } else if (b.type === 'forester_hut' && canUpgradeHQ()) {
      const up = TE.ERAS[2].upgrades.forester_hut;
      extra = `<div class="i-upgrade"><span class="i-up-label">${up.name} · бесплатно</span>${U.cost({ coal: up.coal })}</div>
        <p class="i-why">${U.I('info')}<span>${up.desc}</span></p>`;
      actions = U.btn('Улучшить штаб', 'btn-gold', 'data-act="upgrade-hq"', 'arrow_up') + actions;
    } else if (b.type === 'loading' || b.type === 'stone_market') {
      // B-12: кнопки «Построить дорогу» / «Вручную» не затираются (раньше здесь было «actions =»)
      actions = U.btn(b.type === 'loading' ? 'Продать партию' : 'Обменять на камень', 'btn-secondary', 'data-act="open-trade"', 'scales')
        + U.btn('Строить ещё', 'btn-secondary', actionAttrs('build-more', buildCardInfo(b.type).ready, b.type), 'hammer') + actions;
    } else if (b.def && b.def.maxCount > 1) {
      actions = U.btn('Строить ещё', 'btn-secondary', actionAttrs('build-more', buildCardInfo(b.type).ready, b.type), 'hammer') + actions;
    }
    if (b.def && crewSlots(b) > 1) {
      const last = b.staffList[b.staffList.length - 1];
      const staffBtn = (crewCount(b) < crewSlots(b) ? U.btn(`Привязать рабочего · ${crewCount(b)}/${crewSlots(b)}`, 'btn-primary', actionAttrs('assign-staff', canOfferStaff(b)), 'workers') : '')
        + (last ? U.btn(staffAction(last), 'btn-secondary', 'data-act="unassign-staff"', 'home') : '');
      actions = staffBtn + actions;
    } else if (b.def && b.def.staffSlot) {
      const staffBtn = b.staff
        ? U.btn(staffAction(b.staffList[0]), 'btn-secondary', 'data-act="unassign-staff"', 'home')
        : U.btn('Привязать рабочего', 'btn-primary', actionAttrs('assign-staff', canOfferStaff(b)), 'workers');
      actions = staffBtn + actions;
    }
    if (b.type !== 'forester_hut') {
      actions += U.btn('Снести', 'btn-danger', actionAttrs('demolish', canDemolish(b)), 'close');
    }
    if (TE.Windows && TE.Windows.hasFor(b)) actions = U.btn(U.esc(TE.Windows.labelFor(b)), 'btn-gold', 'data-act="open-window" title="Двойной клик по зданию — то же самое"', 'door') + actions;
    const html = `<header class="i-head"><div class="i-art">${def.sprite ? `<img src="${thumb(r.getBuildingSpriteKey ? r.getBuildingSpriteKey(b) : def.sprite)}" alt="">` : U.I('house')}</div>
        <div class="i-titles"><h3 class="i-name">${buildingName(b)}</h3><span class="i-level">${isStorage ? `Уровень ${storageLvl()} из ${storageMaxLevel()}` : (b.type === 'forester_hut' ? (state.hqUpgraded ? 'Штаб Эпохи 2' : 'Штаб поселения') : `Уровень ${lvl} · Построено: ${countBuildings(b.type)}`)}</span></div>
        <button class="icon-btn i-close" data-act="close" title="Закрыть (Esc)">${U.I('close')}</button></header>
      <p class="i-desc">${TE.iconize(def.desc)}</p>
      ${infoStats(b)}${roadBlock}${extra}${actions ? `<div class="i-actions">${actions}</div>` : ''}`;
    if (html !== lastInfoHTML) {
      infoEl.innerHTML = html; lastInfoHTML = html;
      const roadBtn = infoEl.querySelector('[data-act="road-link"], [data-act="road-manual"]');
      if (roadBtn && roadBtn.scrollIntoView) roadBtn.scrollIntoView({ block: 'nearest' });
    }
    infoEl.hidden = false;
    fitInfoCard();
  }
  // B-12 (прим.): длинная карточка уходила под нижнюю панель — кнопки «Построить дорогу»/«Снести» нельзя было нажать.
  // Ограничиваем высоту до верха панели, остальное прокручивается.
  function fitInfoCard() {
    if (infoEl.hidden) return;
    const panel = $('panel');
    const rc = infoEl.getBoundingClientRect();
    const k = infoEl.offsetHeight ? rc.height / infoEl.offsetHeight : 1;
    const bottom = panel && !panel.hidden ? panel.getBoundingClientRect().top : innerHeight;
    const room = Math.max(160, (bottom - rc.top - 8) / (k || 1));
    const v = Math.floor(room) + 'px';
    if (infoEl.style.maxHeight !== v) { infoEl.style.maxHeight = v; infoEl.style.overflowY = 'auto'; infoEl.style.overflowX = 'hidden'; }
  }
  // B-17: журнал заданий тоже не уходит под нижнюю панель (900×640, масштаб 125%) — прокручивается
  function fitQuestPanel() {
    const q = $('questBody'), panel = $('panel');
    if (!q) return;
    const rq = q.getBoundingClientRect();
    const k = q.offsetHeight ? rq.height / q.offsetHeight : 1;
    let bottom = panel && !panel.hidden ? panel.getBoundingClientRect().top : innerHeight;
    if (!hintEl.hidden) {
      const hint = hintEl.getBoundingClientRect();
      if (hint.right > rq.left) bottom = Math.min(bottom, hint.top);
    }
    const v = Math.floor(Math.max(80, (bottom - rq.top - 12) / (k || 1))) + 'px';
    if (q.style.maxHeight !== v || q.style.overflowX !== 'hidden') { q.style.maxHeight = v; q.style.overflowY = 'auto'; q.style.overflowX = 'hidden'; }
  }
  addEventListener('resize', () => { fitInfoCard(); fitQuestPanel(); });
  infoEl.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || el.disabled || !activeSession()) return;
    const act = el.dataset.act;
    if (act === 'upgrade-storage' && e.detail > 1) return;
    if (act === 'close') selectBuilding(null);
    else if (act === 'upgrade-storage') { upgradeStorage(); renderInfoCard(); }
    else if (act === 'upgrade-hq') { upgradeHQ(); renderInfoCard(); }
    else if (act === 'boiler-fuel' && selected) setBoilerFuel(selected, el.dataset.mode);
    else if (act === 'mill-mode' && selected) setMillMode(selected, el.dataset.mode);
    else if (act === 'buy-coal') { buyCoal(); renderInfoCard(); }
    else if (act === 'open-trade') { selectBuilding(null); openTab('trade'); }
    else if (act === 'open-window') { if (selected && TE.Windows) TE.Windows.openFor(selected); }
    else if (act === 'build-more') buildMore(el.dataset.id);
    else if (act === 'assign-staff' && selected) assignStaff(selected);
    else if (act === 'unassign-staff' && selected) unassignStaff(selected);
    else if (act === 'demolish' && selected) demolishBuilding(selected);
    else if (act === 'road-link' && selected) layRoadLinkForBuilding(selected);
    else if (act === 'road-manual') startManualRoad();
  });
  // «Строить ещё»: те же проверки, что и раньше в инфокарточке; используется и окнами
  function checkBuildStart(id) {
    const c = buildCardInfo(id), lock = contentLock(c.def);
    if (lock) { showToast(lock, 'info'); return false; }
    if (!isBuildAllowedByTutorial(id)) { showTutorialLockToast(); return false; }
    if (c.atMax) { showToast(`Лимит: ${c.def.maxCount}`, 'error', `${c.def.name}: больше поставить нельзя.`); return false; }
    if (!c.techOk) { showToast('Сначала изучи «' + TE.TECHS[c.def.reqTech].name + '»', 'error'); return false; }
    if (!c.afford) { showToast('Не хватает ' + missingText(c.cost), 'error'); return false; }
    return true;
  }
  function buildMore(id) {
    if (!checkBuildStart(id)) return false;
    openTab('build'); setBuildMode(id);
    return true;
  }
  // Показать здание на карте (камера + выделение)
  function focusBuilding(b) {
    if (!b) return;
    zoom.target = r.cam.zoom;
    r.centerOn(b.x + b.w / 2, b.y + b.h / 2); r.clampCamera();
    selectBuilding(b);
  }
  // =====================================================================
  // ---- Верхняя полоса ресурсов (обновляется только при изменениях) ----
  // =====================================================================
  const resbarEl = $('resbar');
  let lastHUDKey = '', prevVals = {};
  let resPage = 1;
  try { resPage = localStorage.getItem('te_resbar_page') === '2' ? 2 : 1; } catch (e) { /* без localStorage — первая страница */ }
  resbarEl.addEventListener('click', e => {
    if (e.target.closest('[data-act="res-page"]')) {
      resPage = resPage === 2 ? 1 : 2;
      try { localStorage.setItem('te_resbar_page', String(resPage)); } catch (err) { /* не сохраняем */ }
      renderHUD();
      return;
    }
    if (e.target.closest('[data-act="coin-src"]')) { e.stopPropagation(); toggleCoinPop(); }
  });
  document.addEventListener('pointerdown', e => {
    const pop = $('coinPop');
    if (!pop || pop.hidden) return;
    if (e.target.closest('#coinPop') || e.target.closest('[data-act="coin-src"]')) return;
    pop.hidden = true;
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const pop = $('coinPop'); if (pop) pop.hidden = true; } });
  function renderHUD() {
    const wu = workersUsed();
    const wf = workersFree();
    const cuttersCount = activeCuttersCount();
    const forestersCount = staffedCount('nursery');
    const carpentersCount = staffedCount('carpenter');
    const sawyersCount = staffedCount('water_mill');
    const rolesTitle = `Работает ${wu} из ${state.workersTotal} рабочих (Свободно: ${wf}) · Дровосеки: ${cuttersCount} · Лесничие: ${forestersCount} · Плотники: ${carpentersCount} · Пильщики: ${sawyersCount}`;
    const page2 = state.era >= 2 && resPage === 2;
    const key = [state.era, state.incomeMult, state.coins, state.logs, state.beams, state.planks, state.stone, state.storageCap, wu, wf, state.workersTotal, cuttersCount, forestersCount, carpentersCount, sawyersCount, state.saplingsPlanted,
      page2, state.chips, state.coal, state.iron, state.paper, state.sleepers].join('|');
    if (key === lastHUDKey) { if (coinPopOpen()) fillCoinPop(); return; }
    lastHUDKey = key;
    const cap = state.storageCap;
    // Эпоха 2: ресурсов девять — бар листается между лесной и промышленной группой (монеты видны всегда)
    const woodGroup = `
        ${U.resItem('logs', 'logs', state.logs, { label: 'Брёвна', cap, title: `Брёвна: ${state.logs} из ${cap} (лимит склада)` })}
        ${U.resItem('beams', 'beams', state.beams, { label: 'Брус', cap, title: `Брус: ${state.beams} из ${cap}` })}
        ${U.resItem('planks', 'planks', state.planks, { label: 'Доски', cap, title: `Доски: ${state.planks} из ${cap}` })}
        ${U.resItem('stone', 'stone', state.stone, { label: 'Камень', title: 'Камень (Рынок камня)' })}`;
    const steamGroup = `
        ${U.resItem('chips', 'chips', state.chips, { label: 'Щепа', cap, title: `Щепа: ${state.chips} из ${cap} (лимит склада)` })}
        ${U.resItem('sleepers', 'sleepers', state.sleepers, { label: 'Шпалы', cap, title: `Шпалы: ${state.sleepers} из ${cap}` })}
        ${U.resItem('paper', 'paper', state.paper, { label: 'Бумага', cap, title: `Бумага: ${state.paper} из ${cap}` })}
        ${U.resItem('coal', 'coal', state.coal, { label: 'Уголь', title: 'Уголь — топливо Котельной, без лимита склада' })}
        ${U.resItem('iron', 'iron', state.iron, { label: 'Железо', title: 'Железо — для построек Эпохи 2, без лимита склада' })}`;
    const pager = state.era >= 2 ? `<button class="rb-page" data-act="res-page" title="${page2 ? 'Показать лесные ресурсы' : 'Показать промышленные ресурсы'}">${U.I(page2 ? 'logs' : 'coal')}<span>${page2 ? '2/2' : '1/2'}</span></button>` : '';
    resbarEl.innerHTML = `
      <div class="rb-brand"><span class="rb-title">Timber Empire</span><span class="rb-era">${state.era === 1 ? 'Эпоха 1 · Гильдии и Ремесло' : state.era === 2 ? 'Эпоха 2 · Паровой век' : 'Эпоха 3 · Моторизация и Химия'}</span><span class="rb-mult" title="Множитель дохода">×${state.incomeMult}</span></div>
      <div class="rb-group">${U.resItem('coins', 'coins', state.coins, { label: 'Монеты', title: 'Нажми — откуда берётся прибыль', act: 'coin-src' })}</div>
      <div class="rb-group${page2 ? ' rb-steam' : ''}">${page2 ? steamGroup : woodGroup}${pager}
      </div>
      <div class="rb-group rb-people">
        ${U.resItem('workers', 'workers', wu, { label: 'Работает', text: `${wu}<span class="res-cap">/${state.workersTotal}</span>`, title: rolesTitle })}
        ${U.resItem('saplings', 'sapling', state.saplingsPlanted, { label: 'Саженцы', title: 'Высажено саженцев Лесничим' })}
      </div>`;
    const now = { coins: state.coins, logs: state.logs, beams: state.beams, planks: state.planks, stone: state.stone,
      chips: state.chips, coal: state.coal, iron: state.iron, paper: state.paper, sleepers: state.sleepers };
    for (const k of Object.keys(now)) {
      const d = now[k] - (prevVals[k] == null ? now[k] : prevVals[k]);
      if (d && (k === 'coins' || Math.abs(d) >= 5)) flashDelta(k, d);
    }
    prevVals = now;
    applyDeltas();
    if (coinPopOpen()) fillCoinPop();
  }
  function coinPopOpen() { const pop = $('coinPop'); return !!(pop && !pop.hidden); }
  function ensureCoinPop() {
    let pop = $('coinPop');
    if (pop) return pop;
    pop = document.createElement('div');
    pop.id = 'coinPop';
    pop.className = 'wood nails';
    pop.hidden = true;
    document.body.appendChild(pop);
    return pop;
  }
  function toggleCoinPop() {
    const pop = ensureCoinPop();
    pop.hidden = !pop.hidden;
    if (!pop.hidden) fillCoinPop();
  }
  function coinRow(ok, title, text) {
    return `<p class="cp-row ${ok ? 'is-on' : 'is-off'}"><b>${U.esc(title)}</b>${text}</p>`;
  }
  // Откуда капают монеты: обоз пункта, ручная продажа и (в Эпохе 2) эшелон станции.
  function fillCoinPop() {
    const pop = ensureCoinPop();
    const per = exportEarn();
    const docks = map.buildings.filter(b => b.type === 'loading');
    const ready = docks.filter(b => isReady(b));
    const keep = logsReserved();
    const rolling = ready.length && state.logs >= TE.Logistics.exportMinimum(keep);
    let wagon;
    if (!docks.length) wagon = coinRow(false, 'Обоз', 'Погрузочного пункта нет. Сами монеты не копятся — их привозит обоз из Города, когда пункт стоит и на складе есть брёвна.');
    else wagon = coinRow(!!rolling, rolling ? 'Обоз готов' : 'Автоэкспорт', `${tradeStatus('loading',ready.length,keep)} Рейс — 2 бревна за <b>${per}</b> монет.`);
    const manual = ready.length
      ? coinRow(true, 'Продажа вручную', `Не сама: вкладка «Торговля и тракт». 10 брёвен → <b>${sellEarn(15)}</b> монет, 5 бруса → <b>${sellEarn(22)}</b> монет.`)
      : '';
    const bits = [];
    if (state.dirtRoadCount > 0) bits.push('грунтовые дороги +10%');
    if (state.pavedRoadCount > 0) bits.push('мостовая +20%');
    if (hasTech('wholesale_wagons')) bits.push('оптовые обозы ×1,5');
    bits.push(`множитель эпохи ×${state.incomeMult}`);
    const bonus = `<p class="cp-row cp-note"><b>Почему столько</b>${bits.join(', ')}. База рейса — 3 монеты, меньше трёх после надбавок не бывает.</p>`;
    let train = '';
    if (state.era >= 2) {
      const st = stationOf();
      const sec = (stationCycleMs() / 1000).toFixed(1).replace('.', ',');
      if (!st) train = coinRow(false, 'Эшелон', 'Ж/д станции нет. Доски, шпалы и бумагу в монеты переводит станция.');
      else if (!stationReady(st)) train = coinRow(false, 'Эшелон стоит', U.esc(st.problemText || 'Нужны машинист и рельсы до склада.'));
      else {
        const B = TE.STATION.batch;
        const parts = Object.keys(B).map(k => {
          const price = Math.round(B[k] * unitPrice(k) * state.incomeMult);
          const free = (state[k] || 0) - reserveFor(k);
          const go = free >= B[k];
          return `${B[k]} ${U.esc(resGen(k))} → +${price}${go ? '' : ' — сейчас не хватает или держим в резерве'}`;
        });
        train = coinRow(true, 'Эшелон', `Каждые ${sec} с, если товара больше резерва: ${parts.join('; ')}.`);
      }
    }
    pop.innerHTML = `<h3>Откуда прибыль</h3>${wagon}${manual}${train}${bonus}`;
    const chip = resbarEl.querySelector('[data-res="coins"]');
    if (!chip) return;
    const box = chip.getBoundingClientRect();
    const width = pop.offsetWidth || 320;
    let left = box.left;
    if (left + width > innerWidth - 8) left = innerWidth - 8 - width;
    if (left < 8) left = 8;
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(box.bottom + 8) + 'px';
  }
  const deltaTimers = {};
  const deltaShown = {};
  function flashDelta(k, d) {
    deltaShown[k] = { d, until: performance.now() + 1400 };
    applyDeltas();
    clearTimeout(deltaTimers[k]);
    deltaTimers[k] = setTimeout(() => { delete deltaShown[k]; applyDeltas(); }, 1450);
  }
  function applyDeltas() {
    for (const [k, v] of Object.entries(deltaShown)) {
      const el = resbarEl.querySelector(`[data-res="${k}"] .res-delta`);
      if (!el) continue;
      el.textContent = (v.d > 0 ? '+' : '−') + Math.abs(v.d);
      el.classList.toggle('is-neg', v.d < 0);
      el.classList.add('is-on');
    }
  }


  // ---- Сценарий обучения (Tutorial Flow) и квесты ----
  const quests = { i: 0, done: [], transitioning: false };
  function completeQuest() {
    const q = TE.QUESTS[quests.i];
    if (!activeSession() || !q || quests.transitioning || (q.goal.type === 'mega' && !state.era1Completed)) return;
    quests.transitioning = true;

    if (q.reward) {
      const bits = [];
      if (q.reward.coins) { state.coins += q.reward.coins; bits.push(`+${q.reward.coins} монет`); }
      if (q.reward.logs) bits.push(`+${q.reward.logs} брёвен`);
      if (q.reward.beams) bits.push(`+${q.reward.beams} бруса`);
      if (bits.length) showToast(`Награда: ${bits.join(', ')}`, 'reward', `«${q.title}» выполнен`);
      addWoodBundle({ logs: q.reward.logs || 0, beams: q.reward.beams || 0 }, 'Награда');   // B-23: тост о потере — поверх
    }
    if (q.reveal) fog.reveal(q.reveal);
    quests.done.push(q.id);
    TE.soundscape?.reply('quest');

    const proceedToNext = () => {
      quests.i++;
      quests.transitioning = false;
      // Сбрасываем режим стройки: иначе «Грунтовая дорога» остаётся выбранной и клики по лесу
      // тратят монеты на лишние тайлы вместо рубки (софтлок перед шагом 6).
      setBuildMode(null);
      renderQuest(true);
      renderUI();
    };

    proceedToNext();
  }

  function debugCompleteStep() {
    if (!adminSession()) return;   // «Пропустить шаг» — только для аккаунта Admin
    const q = TE.QUESTS[quests.i]; if (!q) return;
    quests.transitioning = false;
    const g = q.goal;
    if (g.type === 'hold') {
      for (const w of r.workers) if (w.role === 'woodcutter' && !w.job && !w.resting && !(w.carryAmount > 0)) { w.carryAmount = 1; w.movePath = null; w.state = 'idle'; }
    }
    if (g.type === 'logs') state.logs = Math.max(state.logs, g.n);
    else if (g.type === 'send') {
      let guard = 0;
      while (activeCuttersCount() < (g.crew || 2) && guard++ < 8) {
        const before = activeCuttersCount();
        sendWorkerToWork();
        if (activeCuttersCount() === before) break;
      }
    } else if (g.type === 'unstaff') {
      const bench = map.buildings.find(b => b.type === g.id);
      if (bench && bench.staff) unassignStaff(bench);
      if (g.id === 'carpenter') state.chainSaw = true;
    } else if (g.type === 'send_chop') {
      let guard = 0;
      while (activeCuttersCount() < (g.crew || 2) && workersFree() > 0 && guard++ < 6) sendWorkerToWork();
      state.logs = Math.max(state.logs, g.n);
    } else if (g.type === 'tech') state.techs[g.id] = true;
    else if (g.type === 'road_guide') {
      ensureGuideRoad();
      const tiles = state.guideRoad || [];
      if (!tiles.length) {
        debugPave(map.buildings.find(b => b.type === 'workers_hut'), bridgeGate());
      } else {
        for (const t of tiles) {
          const tile = map.at(t.x, t.y);
          if (tile && !TE.isRoadObj(tile.obj)) {
            TE.placeBuilding(map, 'road', t.x, t.y);
            state.dirtRoadCount++;
          }
        }
      }
    } else if (g.type === 'road_dirt') {
      while (state.dirtRoadCount < g.n) {
        autoPlaceForDebug('road');
        state.dirtRoadCount++;
      }
    } else if (g.type === 'build_exit') {
      if (g.road === 'stone_road') state.techs.stone_craft = true;
      ensureExitRoad();
      for (const id of (state.exitBlockers || []).slice()) {
        const b = map.buildings.find(x => x.uid === id);
        if (b) demolishBuilding(b);
      }
      state.exitPlanned = false;
      state.exitRoad = null;
      state.exitFromKey = '';
      ensureExitRoad();
      const paveType = g.road === 'stone_road' ? 'stone_road' : 'road';
      for (const t of state.exitRoad || []) {
        const tile = map.at(t.x, t.y);
        if (tile && !TE.isRoadObj(tile.obj)) {
          if (TE.canPlaceBuilding(map, fog, paveType, t.x, t.y).ok) {
            TE.placeBuilding(map, paveType, t.x, t.y);
            if (paveType === 'road') state.dirtRoadCount++; else state.pavedRoadCount++;
          }
        }
      }
      if (g.id && !hasBuilding(g.id)) autoPlaceForDebug(g.id);
    } else if (g.type === 'build') {
      if (g.id === 'carpenter') state.techs.carpentry = true;
      if (g.id === 'nursery') { state.techs.carpentry = true; state.techs.forestry = true; }
      if (g.id === 'water_mill') { state.techs.carpentry = true; state.techs.forestry = true; state.techs.water_wheel = true; }
      autoPlaceForDebug(g.id);
      if (g.link) { const st = map.buildings.find(b => b.type === g.id); if (st) debugPave(st, bridgeGate()); }
    } else if (g.type === 'build_staff' || g.type === 'staff') {
      if (g.id === 'carpenter') state.techs.carpentry = true;
      if (g.id === 'nursery') { state.techs.carpentry = true; state.techs.forestry = true; }
      if (g.id === 'water_mill') { state.techs.carpentry = true; state.techs.forestry = true; state.techs.water_wheel = true; }
      autoPlaceForDebug(g.id);
    } else if (g.type === 'chain_lesson') {
      state.techs.carpentry = true; state.techs.forestry = true; state.techs.water_wheel = true;
      if (!hasBuilding('carpenter')) autoPlaceForDebug('carpenter');
      if (!hasBuilding('water_mill')) autoPlaceForDebug('water_mill');
      state.chainSaw = true;
    } else if (g.type === 'build_all') {
      for (const id of g.ids) autoPlaceForDebug(id);
    } else if (g.type === 'mega') {
      // A debug skip must never synthesise a trip or grant the next era.
      completeMegaProject();
      return;
    }
    syncWorkers();
    if (g.type === 'build_staff' || g.type === 'staff') debugArrive(map.buildings.find(b => b.type === g.id));
    if (g.type === 'chain_lesson') {
      const bench = map.buildings.find(b => b.type === 'carpenter');
      debugArrive(bench);
      state.chainSaw = true;
    }
    completeQuest();
  }

  function autoPlaceForDebug(type) {
    if (!TE.BUILDINGS[type].isRoad && hasBuilding(type)) return;
    const def = TE.BUILDINGS[type];
    for (let y = 12; y < map.H - 6; y++) {
      for (let x = 25; x < map.W - 6; x++) {
        const check = TE.canPlaceBuilding(map, fog, type, x, y);
        if (check.ok) {
          stampBuilding(TE.placeBuilding(map, type, x, y, check.nearRapids, check.nearStone));
          if (def.workersBonus) state.workersTotal += def.workersBonus;
          if (def.storageCap && state.storageCap < def.storageCap) state.storageCap = def.storageCap;
          fog.recompute();
          return;
        }
      }
    }
  }

  function renderQuest(openDialog = false) {
    const q = TE.QUESTS[quests.i];
    if ($('qDebug')) $('qDebug').disabled = !q;   // кнопки нет в DOM у не-администраторов (js/cloud.js)
    $('qReplayDialog').disabled = !q;
    ensureGuideRoad();
    if (q && q.focusTab) {
      state.activeTab = q.focusTab;
      if (q.focusSub && state.activeSub[q.focusTab] !== undefined) {
        state.activeSub[q.focusTab] = q.focusSub;
      }
    }
    lastQuestHTML = '';
    renderQuestPanel();
    questEl.classList.remove('is-flash'); void questEl.offsetWidth; questEl.classList.add('is-flash');
    if (openDialog && q && q.dialog) {
      openTorvaldDialog(q.dialog, q.title);
    }
  }
  if ($('qDebug')) $('qDebug').addEventListener('click', debugCompleteStep);

  // ---- Панель поручения: условия шага с прогрессом и наградой ----
  const questEl = $('quest');
  const LS_QCOLLAPSED = 'te_era1_questCollapsed';
  let lastQuestHTML = '';
  function setQuestCollapsed(c, save = true) {
    const t = $('qToggle'), page = $('questBody');
    if (save) questEl.classList.add('motion');
    if (c && page.contains(document.activeElement)) t.focus({preventScroll:true});
    page.inert = c;
    questEl.classList.toggle('is-collapsed', c);
    t.title = c ? 'Развернуть поручение' : 'Свернуть поручение';
    t.ariaLabel = t.title;
    t.ariaExpanded = String(!c);
    if (!c && save) fitQuestPanel();
    if (save) { try { localStorage.setItem(LS_QCOLLAPSED, c ? '1' : '0'); } catch (e) {} }
  }
  $('qToggle').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  $('qToggle').addEventListener('click', () => setQuestCollapsed(!questEl.classList.contains('is-collapsed')));
  questEl.addEventListener('click', e => {
    const b = e.target.closest('[data-bonus]');
    if (b) pickBonus(b.dataset.bonus);
    if (e.target.closest('[data-hq-up]')) upgradeHQ();
    if (e.target.closest('[data-mega2]')) completeRailMega();
  });
  try { setQuestCollapsed(localStorage.getItem(LS_QCOLLAPSED) === '1', false); } catch (e) { setQuestCollapsed(false, false); }

  function questItems(q) {
    const g = q.goal, B = TE.BUILDINGS;
    const items = [];
    const techStep = (bid) => {
      const d = B[bid];
      if (d.reqTech) items.push({ name: `Изучить «${TE.TECHS[d.reqTech].name}»`, cur: hasTech(d.reqTech) ? 1 : 0, max: 1 });
    };
    const paved = (t) => { const tile = map.at(t.x, t.y); return tile && (TE.isRoadObj(tile.obj)); };
    if (g.type === 'logs') items.push({ name: 'Заготовить брёвна', cur: Math.min(state.logs, g.n), max: g.n });
    else if (g.type === 'send' || g.type === 'send_chop') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      items.push({ name: 'Отправить рабочих на вырубку', cur: Math.min(activeCuttersCount(), need), max: need });
      if (g.type === 'send_chop') items.push({ name: 'Заготовить брёвна', cur: Math.min(state.logs, g.n), max: g.n });
    } else if (g.type === 'unstaff') {
      const b = map.buildings.find(x => x.type === g.id);
      items.push({ name: `Снять рабочего: ${B[g.id].name}`, cur: b && !b.staff ? 1 : 0, max: 1 });
    }
    else if (g.type === 'hold') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      items.push({ name: 'Дровосеки срубили и ждут с брёвнами', cur: Math.min(holdingCuttersCount(), need), max: need });
    }
    else if (g.type === 'build') {
      techStep(g.id); items.push({ name: `Построить: ${B[g.id].name}`, cur: hasBuilding(g.id) ? 1 : 0, max: 1 });
      if (g.link || tutorialConnection(g)) items.push({ name: g.link ? 'Дорога к мосту и штабу' : 'Подвести дорогу', cur: hasBuilding(g.id) && !tutorialConnection(g) ? 1 : 0, max: 1 });
    }
    else if (g.type === 'build_exit') {
      const stone = g.road === 'stone_road';
      if (g.id) {
        techStep(g.id);
        items.push({ name: `Построить: ${B[g.id].name}`, cur: hasBuilding(g.id) ? 1 : 0, max: 1 });
        const dock = map.buildings.find(x => x.type === g.id);
        items.push({ name: 'Дорога пункта до штаба', cur: dock && TE.Logistics.linkedToHub(map, dock) ? 1 : 0, max: 1 });
      }
      if (stone) {
        items.push({ name: 'Технология «Каменное ремесло»', cur: hasTech('stone_craft') ? 1 : 0, max: 1 });
      }
      const tiles = state.exitRoad || [];
      const tileOk = (t) => {
        const tile = map.at(t.x, t.y);
        if (!tile) return false;
        return stone ? tile.obj === TE.OBJ.ROAD_STONE : (TE.isRoadObj(tile.obj));
      };
      const done = tiles.filter(tileOk).length;
      items.push({ name: stone ? 'Каменная мостовая до края' : 'Дорога до края карты', cur: done, max: Math.max(1, tiles.length), unit: 'кл.' });
      if ((state.exitBlockers || []).length) items.push({ name: 'Снести здание на тракте', cur: 0, max: 1 });
    }
    else if (g.type === 'road_guide') {
      const tiles = state.guideRoad || [];
      const done = tiles.filter(paved).length;
      items.push({ name: 'Учебная дорога по подсветке', cur: done, max: Math.max(1, tiles.length), unit: 'кл.' });
    }
    else if (g.type === 'build_staff') {
      techStep(g.id);
      const b = map.buildings.find(x => x.type === g.id);
      items.push({ name: `Построить: ${B[g.id].name}`, cur: b ? 1 : 0, max: 1 });
      items.push({ name: 'Дорога до склада', cur: b && TE.Logistics.linkedToHub(map, b) ? 1 : 0, max: 1 });
      items.push({ name: 'Рабочий дошёл', cur: b && b.staffArrived ? 1 : 0, max: 1 });
    }
    else if (g.type === 'staff') {
      const b = map.buildings.find(x => x.type === g.id && x.staffArrived);
      items.push({ name: `Рабочий на месте: ${B[g.id].name}`, cur: b ? 1 : 0, max: 1 });
    }
    else if (g.type === 'chain_lesson') {
      const bench = map.buildings.find(x => x.type === 'carpenter');
      items.push({ name: 'Снять плотника', cur: state.chainSaw ? 1 : 0, max: 1 });
      items.push({ name: 'Вернуть плотника', cur: state.chainSaw && bench && bench.staffArrived ? 1 : 0, max: 1 });
    }
    else if (g.type === 'road_dirt') items.push({ name: 'Грунтовая дорога', cur: Math.min(state.dirtRoadCount, g.n), max: g.n, unit: 'кл.' });
    else if (g.type === 'build_all') g.ids.forEach(id => items.push({ name: `Построить: ${B[id].name}`, cur: hasBuilding(id) ? 1 : 0, max: 1 }));
    else if (g.type === 'tech') items.push({ name: `Изучить «${TE.TECHS[g.id].name}»`, cur: hasTech(g.id) ? 1 : 0, max: 1 });
    else if (g.type === 'mega') return megaItems().map(i => ({ name: i.name, cur: Math.min(i.cur, i.max), max: i.max, unit: i.unit }));
    return items;
  }
  function questRewardLine(rw) {
    const bits = Object.keys(U.RES).filter(k => rw[k]).map(k => `+${rw[k]} ${resGen(k)}`);
    return bits.length ? `${U.I('star')} Награда: ${bits.join(', ')}` : '';
  }
  // Веха Эпохи 2 (Фаза 0): Дом управляющего. Виден в журнале при любом пост-обучающем состоянии.
  function hqMilestoneHTML() {
    const name = TE.ERAS[2].upgrades.forester_hut.name;
    if (state.hqUpgraded) return `<li class="q-item is-done"><span class="q-check">${U.I('check')}</span><span class="q-name">Веха: ${name}</span><span class="q-num">готово</span><span class="q-bar"><i style="width:100%"></i></span></li>`;
    return `<li class="q-choice"><button type="button" class="btn btn-gold q-choice-btn" data-hq-up="1"><span class="q-choice-name">Веха: ${name}</span><span class="q-choice-rw">${U.I('arrow_up')} Бесплатно · ветка «Паровой век», западная промзона, +10 угля</span></button></li>`;
  }
  // Вехи Эпохи 2 в журнале: сданные — одной строкой, открытые — с условиями
  function e2MilestonesHTML() {
    let html = hqMilestoneHTML();
    if (!state.hqUpgraded) return html;
    const done = state.e2done || {};
    for (const m of TE.ERA2_MILESTONES) {
      if (m.id === 'hq' || m.phase > TE.ERA2_PHASE) continue;
      const items = e2MilestoneItems(m), ok = items.filter(i => i.cur >= i.max).length;
      if (done[m.id]) { html += `<li class="q-item is-done"><span class="q-check">${U.I('check')}</span><span class="q-name">Веха: ${m.name}</span><span class="q-num">готово</span><span class="q-bar"><i style="width:100%"></i></span></li>`; continue; }
      html += `<li class="q-item q-mile"><span class="q-check"></span><span class="q-name">Веха: ${m.name}</span><span class="q-num">${ok}/${items.length}</span>
        <span class="q-bar"><i style="width:${Math.round(ok / items.length * 100)}%"></i></span></li>`;
      for (const it of items) {
        const fin = it.cur >= it.max, p = Math.round(Math.min(1, it.cur / it.max) * 100);
        html += `<li class="q-item q-sub${fin ? ' is-done' : ''}"><span class="q-check">${fin ? U.I('check') : ''}</span><span class="q-name">${it.name}</span>
          <span class="q-num">${it.max === 1 ? (fin ? 'готово' : '—') : `${Math.min(it.cur, it.max)}/${it.max}${it.unit ? ' ' + it.unit : ''}`}</span><span class="q-bar"><i style="width:${p}%"></i></span></li>`;
      }
      if (m.id === 'mega') {
        html += `<li class="q-choice">${U.btn('Скоро', 'btn-done', 'disabled', 'crown')}</li>`;
      } else html += `<li class="q-sub q-rw">${U.I('star')} ${e2RewardText(m.reward)}${m.reveal ? ' · новая земля' : ''}</li>`;
    }
    return html;
  }
  function renderQuestPanel() { renderQuestPanelInner(); fitQuestPanel(); }
  function renderQuestPanelInner() {
    const q = TE.QUESTS[quests.i];
    const total = TE.QUESTS.length;
    let html;
    if (!q) {
      if (state.era === 1 && state.era1Completed) {
        html = { step: 'Эпоха 1 завершена', title: 'Обоз прибыл в Город', hint: 'Продолжай строить, заготавливать лес и торговать.', items: [], reward: '' };
      } else if (state.bonusOffer && !state.bonusDone && !state.bonusId) {
        html = { step: 'После Эпохи 1', title: 'Одно задание на выбор', hint: '', items: [], reward: '', choice: true };
      } else if (state.bonusId && !state.bonusDone) {
        const offer = state.bonusOffer.find(o => o.id === state.bonusId);
        const { cur, max, unit } = bonusProgress();
        const rw = bonusRewardText(offer && offer.reward);
        html = { step: 'Задание на выбор', title: offer ? offer.name : '', hint: '', items: [{ name: 'Прогресс', cur, max, unit }], reward: rw ? `${U.I('star')} Награда: ${rw}` : '' };
      } else {
        html = { step: 'Обучение пройдено', title: state.era >= 3 ? 'Эпоха 3 открыта!' : (state.bonusDone ? 'Выбор закрыт' : 'Торговый тракт'), hint: `Доход ×${state.incomeMult}.`, items: [],
          reward: `${U.I('crown')} ${state.bonusDone ? `Награда выдана. Доход ×${state.incomeMult}.` : `Множитель дохода ×${state.incomeMult} активен`}` };
      }
    } else {
      const m = q.title.match(/^Шаг\s*(\d+):\s*(.+)$/);
      const reward = q.goal.type === 'mega' ? `${U.I('star')} Финал Эпохи 1`
        : q.reward ? questRewardLine(q.reward) : '';   // B-24: все ключи награды, а не только монеты
      html = { step: m ? `Шаг ${m[1]} из ${total}` : '', title: m ? m[2] : q.title, hint: q.hint, items: questItems(q), reward };
    }
    // Кнопки выбора: на всю ширину панели, текст переносится, награда отдельной строкой (баг 7)
    const list = (html.choice ? (state.bonusOffer || []).filter(o => bonusDef(o.id)).map(o => {
      const rw = bonusRewardText(o.reward);
      return `<li class="q-choice"><button type="button" class="btn btn-secondary q-choice-btn" data-bonus="${o.id}"><span class="q-choice-name">${o.name}</span><span class="q-choice-rw">${U.I('star')} ${rw}</span></button></li>`;
    }).join('') : html.items.map(it => {
      const p = Math.round(Math.min(1, it.cur / it.max) * 100), done = it.cur >= it.max;
      return `<li class="q-item${done ? ' is-done' : ''}"><span class="q-check">${done ? U.I('check') : ''}</span>
        <span class="q-name">${it.name}</span><span class="q-num">${it.max === 1 ? (done ? 'готово' : '—') : `${it.cur}/${it.max}${it.unit ? ' ' + it.unit : ''}`}</span>
        <span class="q-bar"><i style="width:${p}%"></i></span></li>`;
    }).join('')) + (!q && state.era >= 2 ? e2MilestonesHTML() : '');
    const key = html.step + html.title + list + html.reward;
    if (key === lastQuestHTML) return;
    lastQuestHTML = key;
    $('qStep').textContent = html.step;
    $('qTitle').textContent = html.title;
    $('qHint').innerHTML = TE.iconize(html.hint);
    $('qList').innerHTML = list;
    $('qReward').innerHTML = html.reward;
    $('qReward').hidden = !html.reward;
  }
  renderQuest(true);

  function checkQuest() {
    if (quests.transitioning) return;
    const q = TE.QUESTS[quests.i];
    checkE2Milestones();
    renderQuestPanel();
    if (!q) return;
    const g = q.goal;
    if (g.type === 'logs') {
      if (state.logs >= g.n) completeQuest();
    } else if (g.type === 'send') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      if (activeCuttersCount() >= need) completeQuest();
    } else if (g.type === 'send_chop') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      if (activeCuttersCount() >= need && state.logs >= g.n) completeQuest();
    } else if (g.type === 'unstaff') {
      const b = map.buildings.find(x => x.type === g.id);
      if (b && !b.staff) {
        if (g.id === 'carpenter') state.chainSaw = true;
        completeQuest();
      }
    } else if (g.type === 'hold') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      if (holdingCuttersCount() >= need) completeQuest();
    } else if (g.type === 'build') {
      if (hasBuilding(g.id) && !tutorialConnection(g)) completeQuest();
    } else if (g.type === 'build_exit') {
      ensureExitRoad();
      const tiles = state.exitRoad || [];
      const stone = g.road === 'stone_road';
      const paved = tiles.length && tiles.every(t => {
        const tile = map.at(t.x, t.y);
        if (!tile) return false;
        return stone ? tile.obj === TE.OBJ.ROAD_STONE : (TE.isRoadObj(tile.obj));
      });
      let buildingOk = true;
      if (g.id) {
        const dock = map.buildings.find(b => b.type === g.id);
        buildingOk = hasBuilding(g.id) && dock && TE.Logistics.linkedToHub(map, dock);
      }
      if (buildingOk && paved && !(state.exitBlockers || []).length
          && (!stone || hasTech('stone_craft'))) {
        if (state.buildMode === 'road' || state.buildMode === 'stone_road') setBuildMode(null);
        completeQuest();
      }
    } else if (g.type === 'road_guide') {
      ensureGuideRoad();
      const tiles = state.guideRoad || [];
      if (tiles.length && tiles.every(t => {
        const tile = map.at(t.x, t.y);
        return tile && (TE.isRoadObj(tile.obj));
      })) {
        if (state.buildMode === 'road') setBuildMode(null);
        completeQuest();
      }
    } else if (g.type === 'road_dirt') {
      if (state.dirtRoadCount >= g.n) {
        if (state.buildMode === 'road') setBuildMode(null);
        completeQuest();
      }
    } else if (g.type === 'build_staff') {
      if (map.buildings.some(b => b.type === g.id && b.staffArrived && TE.Logistics.linkedToHub(map, b))) completeQuest();
    } else if (g.type === 'staff') {
      if (map.buildings.some(b => b.type === g.id && b.staffArrived)) completeQuest();
    } else if (g.type === 'chain_lesson') {
      const mill = map.buildings.find(b => b.type === 'water_mill');
      const bench = map.buildings.find(b => b.type === 'carpenter');
      if (mill && bench && !bench.staff) state.chainSaw = true;
      if (state.chainSaw && bench && bench.staffArrived) completeQuest();
    } else if (g.type === 'build_all') {
      const doneCount = g.ids.filter(id => hasBuilding(id)).length;
      if (doneCount === g.ids.length) completeQuest();
    } else if (g.type === 'tech') {
      if (hasTech(g.id)) completeQuest();
    } else if (g.type === 'mega') {
      if (state.era1Completed) completeQuest();
    }
  }


  // ---- Производственный цикл зданий (Верстак -> брус, Погрузочный пункт -> авто-экспорт, Питомник -> посадки, Водяная лесопилка -> доски) ----
  let lastProdTick = simLast;
  function updateBuildingIndicators(now) {
    const cycleFrac = Math.min(1, Math.max(0, (now - lastProdTick) / 2400));
    const logKeep = logsReserved();
    for (const b of map.buildings) {
      if (b.type === 'carpenter') {
        b.prodWorking = isReady(b) && !benchHold() && state.logs - logKeep >= 1 && state.beams < state.storageCap;
        b.prodProgress = b.prodWorking ? cycleFrac : 0;
      } else if (b.type === 'water_mill') {
        b.prodWorking = isReady(b) && !millHold() && state.logs - logKeep >= 1 && state.planks < state.storageCap;
        b.prodProgress = b.prodWorking ? cycleFrac : 0;
      } else if (b.type === 'loading') {
        b.prodWorking = isReady(b) && state.logs >= TE.Logistics.exportMinimum(logKeep);
        b.prodProgress = b.prodWorking ? cycleFrac : 0;
      } else if (b.type === 'nursery') {
        const hasStumps = map.tiles.some(t => t.obj === TE.OBJ.STUMP);
        b.prodWorking = isReady(b) && (hasStumps || state.saplingsPlanted < 5);
        b.prodProgress = b.prodWorking ? cycleFrac : 0;
      } else if (b.type === 'steam_mill') {
        b.prodProgress = b.prodWorking ? cycleFrac : 0;   // prodWorking ставит такт пилорамы (updateSteamProduction)
      }
    }
  }

  function updateProduction(now) {
    updateBuildingIndicators(now);
    if (state.era >= 2) updateStation(now);
    if (now - lastProdTick < 2400) return;
    lastProdTick += 2400;   // keep the fractional remainder across slow frames
    let changed = false;

    // 1) Погрузочный пункт (Шаг 3): стоянка повозки ведёт стабильный экспорт излишков сырой древесины в Город
    for (const loadBld of map.buildings.filter(b => b.type === 'loading' && isReady(b))) {
      if (state.logs >= TE.Logistics.exportMinimum(logsReserved())) {
        state.logs -= 2;
        const earned = payInvoice('coins',exportEarn());
        state.coins += earned;
        state.tradeEarned = (state.tradeEarned || 0) + earned;
        if (r.addPopup) r.addPopup(loadBld.x + 1, loadBld.y + 0.4, `+${earned}`, 'coins', '#ffd56a');
        changed = true;
      }
    }

    // 2) Верстак плотника (Шаг 4): 1{i:logs} -> 1{i:beams} брус (с резервом брёвен под туториал/продажу)
    const carpBlds = map.buildings.filter(b => b.type === 'carpenter' && isReady(b));
    const logKeep = logsReserved();
    if (carpBlds.length > 0 && !benchHold() && state.logs - logKeep >= 1 && state.beams < state.storageCap) {
      let avail = Math.min(carpBlds.length, state.logs - logKeep, state.storageCap - state.beams);
      for (const cb of carpBlds) {
        if (avail <= 0) break;
        state.logs -= 1;
        state.beams += 1;
        avail -= 1;
        if (r.addPopup) r.addPopup(cb.x + 0.5, cb.y + 0.2, '+1', 'beams', '#f2d09b');
        changed = true;
      }
    }

    // 3) Водяная лесопилка (Шаг 7): 1{i:logs} -> 1..2{i:planks} обрезные доски (рядом с Порогами +20% производительность выше!)
    const mills = map.buildings.filter(b => b.type === 'water_mill');
    for (const m of mills) {
      if (!isReady(m)) continue;
      if (!millHold() && state.logs - logsReserved() >= 1 && state.planks < state.storageCap) {
        state.logs -= 1;
        m.progressBonus = (m.progressBonus || 0) + (m.nearRapids ? cfg.rapidsBonus : 0);
        let out = 1;
        if (m.progressBonus >= 1) { out += 1; m.progressBonus -= 1; }
        const put = addWoodResource('planks', out);   // B-35: в задание идут только доски, которые легли на склад
        state.madePlanks = (state.madePlanks || 0) + (typeof put === 'number' ? put : out);
        if (r.addPopup) r.addPopup(m.x + 1, m.y + 0.5, `+${out}`, 'planks', out > 1 ? '#ffe066' : '#f5dcb0');
        changed = true;
      }
    }

    // 4) Питомник саженцев (Шаг 6): ускоряет восстановление вырубок, а реальную посадку саженцев ведёт Лесничий на карте
    // (фоновый резерв срабатывает только если на карте вообще не осталось пней и ещё не набрано 5 саженцев)
    if (nurseryActive()) {
      const stumps = map.tiles.filter(t => t.obj === TE.OBJ.STUMP);
      if (stumps.length > 0) {
        stumps[0].growT -= 3000;
      } else if (state.saplingsPlanted < 5) {
        state.saplingsPlanted++;
        const nur = map.buildings.find(b => b.type === 'nursery');
        if (nur && r.addPopup) r.addPopup(nur.x + 1, nur.y + 0.4, '+1', 'sapling', '#b8f58e');
        syncBuildingLevels();
        changed = true;
      }
    }

    // 5) Эпоха 2: теплосеть, Паровая пилорама, Паровой питомник
    if (state.era >= 2 && updateSteamProduction()) changed = true;

    if (changed) renderUI();
  }

  // =====================================================================
  // ---- Эпоха 2, Фаза 1: пар, Паровая пилорама, Паровой питомник, рельсы, вехи ----
  // =====================================================================
  function bCenter(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
  function inSteamRange(boiler, b) {
    const a = bCenter(boiler), c = bCenter(b);
    return Math.hypot(a.x - c.x, a.y - c.y) <= (boiler.def.steamRadius || 10);
  }
  function boilerStaffed(b) { return crewArrived(b) > 0 && TE.Logistics.linkedToHub(map, b); }
  // Раз в такт: котлы со сменой берут топливо (уголь — 4 слота, щепа — 2) на burnTicks тактов и раздают слоты
  // цехам со сменой в своём радиусе. Котёл без цеха со сменой в радиусе не топится — топливо не сгорает впустую.
  function updateSteam() {
    const S = TE.STEAM;
    const boilers = map.buildings.filter(b => b.type === 'boiler');
    const consumers = map.buildings.filter(b => S.consumers.includes(b.type))
      .sort((a, c) => S.consumers.indexOf(a.type) - S.consumers.indexOf(c.type));
    for (const b of boilers) {
      b.slotsUsed = 0;
      b.noLoad = !consumers.some(c => crewArrived(c) && inSteamRange(b, c));
      if (!boilerStaffed(b)) { b.burning = 0; b.burnLeft = 0; continue; }
      b.burnLeft = (b.burnLeft || 0) - 1;
      if (b.burnLeft > 0) continue;
      b.burning = 0;
      if (b.noLoad) continue;
      if (b.fuel !== 'chips' && (state.coal || 0) >= S.coalPerBurn) { state.coal -= S.coalPerBurn; b.burning = S.coalSlots; b.fuelUsed = 'coal'; }
      else if ((state.chips || 0) >= S.chipsPerBurn) { state.chips -= S.chipsPerBurn; b.burning = S.chipsSlots; b.fuelUsed = 'chips'; }
      if (b.burning) b.burnLeft = S.burnTicks;
    }
    for (const c of consumers) {
      c.steamOk = false; c.steamBy = 0;
      if (!crewArrived(c)) continue;
      const bo = boilers.find(x => x.burning && x.slotsUsed < x.burning && inSteamRange(x, c));
      if (bo) { bo.slotsUsed++; c.steamOk = true; c.steamBy = bo.uid; }
    }
    state.steamReady = boilers.some(b => b.burning);
  }
  function steamNurseryActive() {
    return map.buildings.some(b => b.type === 'steam_nursery' && b.steamOk && isReady(b));
  }
  function updateSteamProduction() {
    const S = TE.STEAM;
    let changed = false;
    updateSteam();
    // Паровая пилорама: 3 бревна → 5 досок + 2 щепы за такт; смена 1/2 — через такт (50%), без пара — 1 такт из 5 (20%)
    for (const m of map.buildings.filter(b => b.type === 'steam_mill')) {
      m.prodWorking = false;
      if (!isReady(m)) continue;
      m.tick = (m.tick || 0) + 1;
      if (crewArrived(m) < crewSlots(m) && m.tick % 2) continue;
      if (!m.steamOk && m.tick % S.lowEvery) continue;
      const sl = m.mode === 'sleepers' && hasTech('sleeper_treat');
      const R = sl ? m.def.recipeSleepers : m.def.recipe, outKey = sl ? 'sleepers' : 'planks';
      if (state.logs - logsReserved() < R.in.logs || state[outKey] >= state.storageCap) continue;
      state.logs -= R.in.logs;
      const put = addWoodResource(outKey, R.out[outKey]);
      addWoodResource('chips', R.out.chips);
      if (!sl) state.madePlanks = (state.madePlanks || 0) + put;
      m.prodWorking = true;
      if (r.addPopup) r.addPopup(m.x + 1.5, m.y + 0.6, `+${R.out[outKey]}`, outKey, m.steamOk ? '#ffe066' : '#f5dcb0');
      changed = true;
    }
    // Целлюлозная фабрика: 2 щепы + 1 бревно → 2 бумаги за такт; нужны рельсы до склада; смена и пар — как у пилорамы
    for (const p of map.buildings.filter(b => b.type === 'pulp_mill')) {
      p.prodWorking = false;
      if (!isReady(p) || p.problemCode === 'no-chips') continue;
      p.tick = (p.tick || 0) + 1;
      if (crewArrived(p) < crewSlots(p) && p.tick % 2) continue;
      if (!p.steamOk && p.tick % S.lowEvery) continue;
      const R = p.def.recipe;
      if ((state.chips || 0) < R.in.chips || state.logs - logsReserved() < R.in.logs || (state.paper || 0) >= state.storageCap) continue;
      state.chips -= R.in.chips; state.logs -= R.in.logs;
      const put = addWoodResource('paper', R.out.paper);
      state.madePaper = (state.madePaper || 0) + put;
      p.prodWorking = true;
      if (r.addPopup) r.addPopup(p.x + 1.5, p.y + 0.6, `+${R.out.paper}`, 'paper', p.steamOk ? '#ffe066' : '#f5dcb0');
      changed = true;
    }
    // Паровой питомник в теплосети: каждый такт подгоняет один пень (как Питомник Эпохи 1), отрастание — 2 с
    if (steamNurseryActive()) {
      const stump = map.tiles.find(t => t.obj === TE.OBJ.STUMP);
      if (stump) stump.growT -= 3000;
    }
    return changed;
  }
  // Первая Паровая пилорама выводит все Водяные лесопилки (план, стр. 3): пильщики свободны, возврат 50% заплаченного
  function retireWaterMills() {
    if (state.millsRetired) return;
    state.millsRetired = true;
    const mills = map.buildings.filter(b => b.type === 'water_mill');
    if (!mills.length) return;
    const refund = {};
    for (const m of mills) {
      for (let n = crewCount(m); n > 0; n--) unassignStaff(m);
      for (const [k, v] of Object.entries(m.paid || m.def.cost || {})) refund[k] = (refund[k] || 0) + Math.round(v * 0.5);
      for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
        const t = map.at(m.x + i, m.y + j);
        if (t && t.building === m) { t.obj = TE.OBJ.NONE; t.building = null; }
      }
      const k = map.buildings.indexOf(m);
      if (k >= 0) map.buildings.splice(k, 1);
      if (selected === m) selectBuilding(null);
    }
    if (refund.coins) state.coins += refund.coins;
    if (refund.stone) state.stone += refund.stone;
    addWoodBundle(refund, 'Возврат за лесопилки');
    if (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()) TE.Windows.close();
    rerouteWorkers(); refreshProblems(); fog.recompute();
    showToast('Речные лесопилки выведены — распил переведён на пар', 'info', `Возврат 50%: ${formatCost(refund)}. Пильщики свободны.`);
  }
  // Временный уголь до Фазы 3: 25 монет → 10 угля (окно Рынка камня / Погрузочного пункта, вкладка «Торговля», Котельная)
  function buyCoal() {
    const c = TE.STEAM.coalBuy;
    if (state.era < 2) return;
    if (state.coins < c.coins) { showToast('Не хватает ' + missingText({coins:c.coins}), 'error'); return; }
    state.coins -= c.coins;
    state.coal = (state.coal || 0) + c.coal;
    showToast(`Куплено ${c.coal} угля`, 'success', 'Временная закупка до Промышленной биржи (Фаза 3).');
    renderUI();
  }
  // ---- Эпоха 2, Фаза 2: Ж/д станция, эшелоны, Магистраль, режим шпал ----
  function setMillMode(b, mode) {
    if (state.era < 2) return;
    if (!b || b.type !== 'steam_mill') return;
    if (mode === 'sleepers' && !hasTech('sleeper_treat')) { showToast('Нужна «Шпалопропитка»', 'error', 'Режим шпал открывает технология «Шпалопропитка».'); return; }
    b.mode = mode === 'sleepers' ? 'sleepers' : 'planks';
    renderInfoCard();
  }
  function stationOf() { return map.buildings.find(b => b.type === 'rail_station'); }
  function stationReady(st) { return !!(st && isReady(st) && crewArrived(st) > 0 && st.railOk); }
  function unitPrice(key) {
    const S = TE.STATION;
    return (S.price[key] || 0) * (key === 'sleepers' && hasTech('sleeper_treat') ? S.sleeperTreatMult : 1);
  }
  // Резерв под развитие: самая большая цена этого ресурса среди ещё не купленного контента Эпохи 2 текущей фазы
  // (здания, которых нет, неизученные технологии, следующий уровень склада). «Копить на Магистраль» держит шпалы и бумагу целиком.
  function reserveFor(key) {
    if (state.hoardMega && (key === 'sleepers' || key === 'paper')) return Infinity;
    let keep = 0;
    const take = c => { if (c && c[key]) keep = Math.max(keep, c[key]); };
    for (const [id, d] of Object.entries(TE.BUILDINGS)) if (d.era === 2 && !contentLock(d) && !countBuildings(id)) take(d.cost);
    for (const [id, t] of Object.entries(TE.TECHS)) if (t.era === 2 && !contentLock(t) && !hasTech(id)) take(t.cost);
    const nx = storageNext(); if (nx && !nx.lock) take(nx.cost);
    return keep;
  }
  function stationCycleMs() { return (hasTech('steam_crane') ? TE.STATION.craneSec : TE.STATION.cycleSec) * 1000; }
  // Раз в цикл станция со сменой и рельсами до склада отправляет эшелон: по партии каждого ресурса сверх резерва
  function updateStation(now) {
    const st = stationOf();
    if (!st) return;
    if (!stationReady(st)) { st.nextRun = 0; st.prodWorking = false; st.prodProgress = 0; return; }
    const cyc = stationCycleMs();
    if (!st.nextRun) st.nextRun = now + cyc;
    st.prodWorking = true;
    st.prodProgress = Math.max(0, Math.min(1, 1 - (st.nextRun - now) / cyc));
    if (now < st.nextRun) return;
    st.nextRun = now + cyc;
    const B = TE.STATION.batch, bits = [];
    let earned = 0;
    for (const key of Object.keys(B)) {
      if ((state[key] || 0) - reserveFor(key) < B[key]) continue;
      state[key] -= B[key];
      const c = B[key] * unitPrice(key) * state.incomeMult;
      earned += c; bits.push(`${B[key]} ${resGen(key)}`);
    }
    if (!earned) return;
    state.coins += earned;
    state.tradeEarned = (state.tradeEarned || 0) + earned;
    state.echelons = (state.echelons || 0) + 1;
    if (r.addPopup) r.addPopup(st.x + 1, st.y + 1, `+${earned}`, 'coins', '#ffd56a');
    checkQuest();
    renderUI();
  }
  function sellBatch(key) {
    if (state.era < 2) return;
    const st = stationOf(), B = TE.STATION.batch;
    if (!B[key]) return;
    if (!stationReady(st)) { showToast('Станция стоит', 'error', (st && st.problemText) || 'Построй Ж/д станцию, привяжи машиниста и проложи рельсы до Склада.'); return; }
    if ((state[key] || 0) < B[key]) { showToast('Не хватает ' + missingText({[key]:B[key]}), 'error'); return; }
    state[key] -= B[key];
    const earned = B[key] * unitPrice(key) * state.incomeMult;
    state.coins += earned;
    state.tradeEarned = (state.tradeEarned || 0) + earned;
    state.echelons = (state.echelons || 0) + 1;
    TE.soundscape?.reply('reward', r, st);
    showToast(`Эшелон ушёл: +${earned} {i:coins}`, 'reward', `${B[key]} ${resGen(key)} по ${unitPrice(key)} × ${state.incomeMult}.`);
    checkQuest();
    renderUI();
  }
  function setHoardMega(on) {
    if (state.era < 2) return;
    state.hoardMega = !!on; renderUI();
  }
  // Мегапроект Эпохи 2: технология, ресурсы и рельсовая связь цехов и станции со Складом (план, стр. 4 и 6)
  function megaItems2() {
    const R = TE.ERAS[2].megaProject.reqs, st = stationOf();
    const works = map.buildings.filter(b => b.type === 'steam_mill' || b.type === 'pulp_mill');
    const linked = works.filter(b => b.railOk).length;
    return [
      { name: 'Изучить «Трансконтиненталь»', short: 'Трансконтиненталь', cur: hasTech('transcontinental') ? 1 : 0, max: 1 },
      { name: `Склад ур. 4 (${TE.BUILDINGS.storage.levels[4].cap})`, short: 'Склад ур. 4', cur: Math.min(storageLvl(), 4), max: 4 },
      { name: 'Монеты', short: 'Монеты', cur: Math.floor(state.coins), max: R.coins },
      { name: 'Шпалы', short: 'Шпалы', cur: Math.floor(state.sleepers || 0), max: R.sleepers },
      { name: 'Рулоны бумаги', short: 'Бумага', cur: Math.floor(state.paper || 0), max: R.paper },
      { name: 'Ж/д станция на рельсах до Склада', short: 'Станция на рельсах', cur: st && st.railOk ? 1 : 0, max: 1 },
      { name: 'Пилорамы и целлюлоза на рельсах до Склада', short: 'Цеха на рельсах', cur: works.length && linked === works.length ? 1 : 0, max: 1 },
    ];
  }
  // Keep the existing railway economy, but never debit a legacy town
  // for an unreleased era. Old UI events still have a safe target.
  function canCompleteMega2() { return false; }
  function completeRailMega() { return false; }
  function setBoilerFuel(b, mode) {
    if (!b || b.type !== 'boiler') return;
    b.fuel = mode === 'chips' ? 'chips' : 'auto';
    renderInfoCard();
  }
  // Вехи Эпохи 2: условия и автоматическая сдача
  function e2MilestoneItems(m) {
    const B = TE.BUILDINGS, T = TE.TECHS;
    const tech = id => ({ name: `Изучить «${T[id].name}»`, cur: hasTech(id) ? 1 : 0, max: 1 });
    const bld = id => ({ name: `Построить: ${B[id].name}`, cur: hasBuilding(id) ? 1 : 0, max: 1 });
    if (m.id === 'hq') return [{ name: 'Улучшить Хижину лесника', cur: state.hqUpgraded ? 1 : 0, max: 1 }];
    if (m.id === 'steam') return [tech('steam_cylinder'), bld('boiler'), bld('steam_mill')];
    if (m.id === 'quarter') {
      const best = map.buildings.filter(b => b.type === 'steam_mill').reduce((n, b) => Math.max(n, crewArrived(b)), 0);
      return [bld('tenement'), { name: 'Смена 2/2 на Паровой пилораме', cur: best, max: 2 }];
    }
    if (m.id === 'rail') return [tech('narrow_gauge'), { name: 'Рельсы', cur: Math.min(state.railCount || 0, m.rails), max: m.rails, unit: 'кл.' },
      { name: 'Склад ур. 3 (600)', cur: Math.min(storageLvl(), 3), max: 3 }];
    if (m.id === 'paper') return [tech('pulp_cooking'), bld('pulp_mill'), { name: 'Выпустить рулоны бумаги', cur: Math.min(state.madePaper || 0, m.paper), max: m.paper }];
    if (m.id === 'trains') {
      const st = stationOf();
      return [tech('sleeper_treat'), { name: 'Ж/д станция на рельсах до Склада', cur: st && st.railOk ? 1 : 0, max: 1 },
        { name: 'Первая отгрузка эшелоном', cur: Math.min(state.echelons || 0, 1), max: 1 }];
    }
    if (m.id === 'mega') return megaItems2().map(i => ({ name: i.name, cur: Math.min(i.cur, i.max), max: i.max }));
    return [];
  }
  // Для рендера: радиус теплосети (выбрана Котельная или ставится паровой цех) и маршруты вагонеток по рельсам
  let wagonCheckT = 0;
  function updateSteamVisuals(now) {
    const zones = [];
    const R = TE.BUILDINGS.boiler.steamRadius;
    const ghostOn = r.ghost && r.ghost.type === state.buildMode;
    if (state.buildMode === 'boiler' && ghostOn) {
      const [w, h] = TE.BUILDINGS.boiler.size;
      zones.push({ x: r.ghost.x + w / 2, y: r.ghost.y + h / 2, R, ghost: true });
    }
    if ((selected && selected.type === 'boiler') || TE.STEAM.consumers.includes(state.buildMode) || state.buildMode === 'boiler'
      || (selected && TE.STEAM.consumers.includes(selected.type))) {
      for (const b of map.buildings) if (b.type === 'boiler') zones.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, R, on: !!b.burning, sel: b === selected });
    }
    r.steamZones = zones;
    if (now - wagonCheckT > 1000) {
      wagonCheckT = now;
      const st = storageDepot(), routes = [];
      for (const m of map.buildings) {
        if (m.type !== 'steam_mill' && m.type !== 'pulp_mill' && m.type !== 'rail_station') continue;
        const p = st ? TE.Logistics.railPathBetween(map, m, st) : null;
        m.railOk = !!p;
        if (p && p.length > 1 && m.type !== 'rail_station') routes.push({ uid: m.uid, path: p });
      }
      r.wagonRoutes = routes;
    }
  }
  function e2RewardText(rw) { return Object.keys(rw || {}).map(k => `+${rw[k]} ${resGen(k)}`).join(', '); }
  function checkE2Milestones() {
    if (state.era < 2) return;
    state.e2done = state.e2done || {};
    for (const m of TE.ERA2_MILESTONES) {
      if (m.id === 'hq' || m.manual || state.e2done[m.id] || m.phase > TE.ERA2_PHASE || !state.hqUpgraded) continue;
      if (!e2MilestoneItems(m).every(i => i.cur >= i.max)) continue;
      state.e2done[m.id] = true;
      const rw = m.reward || {};
      if (rw.coins) state.coins += rw.coins;
      addWoodBundle(rw, `Веха «${m.name}»`);
      if (m.reveal) { fog.reveal(m.reveal.map(c => c.slice())); fog.recompute(); }
      showToast(`Веха: ${m.name}`, 'reward', `${e2RewardText(rw)}. Открыта новая земля.`);
      lastQuestHTML = '';
    }
  }

  let lastWinRender = 0;
  let arrowScrollFor = '';
  let suggestCache = { key: '', tile: null };
  function boxOf(node, pad = 0) {
    const a = node.getBoundingClientRect();
    return { left: a.left - pad, top: a.top - pad, right: a.right + pad, bottom: a.bottom + pad };
  }
  function hintObstacles() {
    const nodes = document.querySelectorAll('button, a, input, h1, h2, h3, h4, p, li, label, .bcard-name, .bcard-cost, .bcard-meta, .bcard-desc, .w-text, .w-note, .q-hint, .q-title, .tv-text, #resbar, #buildHint');
    const out = [];
    for (const n of nodes) {
      if (n.closest('#tutorArrow') || n.closest('#tooltip')) continue;
      const a = n.getBoundingClientRect();
      if (a.width < 2 || a.height < 2) continue;
      if (a.bottom < 0 || a.right < 0 || a.top > innerHeight || a.left > innerWidth) continue;
      out.push({ left: a.left - 4, top: a.top - 4, right: a.right + 4, bottom: a.bottom + 4 });
    }
    return out;
  }
  function overlapArea(r, obstacles) {
    let area = 0;
    for (const o of obstacles) {
      const w = Math.min(r.right, o.right) - Math.max(r.left, o.left);
      const h = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
      if (w > 0 && h > 0) area += w * h;
    }
    return area;
  }
  function pickHintSpot(tx, ty, lw, lh, avoid, preferDown) {
    const m = 8, gap = 12;
    const obstacles = hintObstacles();
    if (avoid) obstacles.push(avoid);
    const slots = [];
    const shifts = [0, -40, 40, -80, 80, -140, 140, -210, 210, -280, 280];
    const add = (side, x, y) => slots.push({ side, x, y });
    for (const shift of shifts) {
      const ax = avoid ? avoid.left : tx, bx = avoid ? avoid.right : tx;
      const ay = avoid ? avoid.top : ty, by = avoid ? avoid.bottom : ty;
      add('left', ax - gap - lw, ty - lh / 2 + shift);
      add('right', bx + gap, ty - lh / 2 + shift);
      add('above', tx - lw / 2 + shift, ay - gap - lh);
      add('below', tx - lw / 2 + shift, by + gap);
    }
    for (const host of [panelEl, document.querySelector('.win'), $('infoCard'), $('quest')]) {
      if (!host) continue;
      const h = host.getBoundingClientRect();
      if (h.width < 2 || h.height < 2) continue;
      if (tx < h.left - 20 || tx > h.right + 20 || ty < h.top - 20 || ty > h.bottom + 20) continue;
      add('above', tx - lw / 2, h.top - gap - lh);
      add('below', tx - lw / 2, h.bottom + gap);
      add('left', h.left - gap - lw, ty - lh / 2);
      add('right', h.right + gap, ty - lh / 2);
    }
    let best = null;
    for (const s of slots) {
      const x = Math.max(m, Math.min(innerWidth - lw - m, s.x));
      const y = Math.max(m, Math.min(innerHeight - lh - m, s.y));
      const rect = { left: x, top: y, right: x + lw, bottom: y + lh };
      const area = overlapArea(rect, obstacles);
      const dist = Math.hypot(x + lw / 2 - tx, y + lh / 2 - ty);
      const clamp = Math.abs(x - s.x) + Math.abs(y - s.y);
      let score = area * 10000 + dist + clamp * 40;
      if (area === 0 && ((preferDown && s.side === 'above') || (!preferDown && s.side === 'left'))) score -= 36;
      if (!best || score < best.score) best = { x, y, score };
    }
    return best || { x: m, y: m };
  }
  function edgeToward(rect, tx, ty) {
    const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
    const dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return { x: tx, y: ty };
    const sx = ((rect.right - rect.left) / 2) / Math.abs(dx);
    const sy = ((rect.bottom - rect.top) / 2) / Math.abs(dy);
    const s = Math.min(sx, sy);
    return { x: cx + dx * s, y: cy + dy * s };
  }
  function aimArrow(targetX, targetY, text, down, avoid) {
    const el = $('tutorArrow');
    if (!el) return;
    el.hidden = false;
    const label = $('tutorArrowText');
    const pointer = el.querySelector('.ta-pointer');
    const stem = $('tutorArrowStem');
    if (label.textContent !== text) label.textContent = text;
    const spot = pickHintSpot(targetX, targetY, label.offsetWidth, label.offsetHeight, avoid, !!down);
    label.style.left = Math.round(spot.x) + 'px';
    label.style.top = Math.round(spot.y) + 'px';
    const lw = label.offsetWidth, lh = label.offsetHeight;
    const from = edgeToward({ left: spot.x, top: spot.y, right: spot.x + lw, bottom: spot.y + lh }, targetX, targetY);
    const dx = targetX - from.x, dy = targetY - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    pointer.style.left = Math.round(targetX - 9) + 'px';
    pointer.style.top = Math.round(targetY) + 'px';
    pointer.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
    const stemLen = len - 16;
    if (stemLen < 8) stem.hidden = true;
    else {
      stem.hidden = false;
      stem.style.left = from.x + 'px';
      stem.style.top = (from.y - 1.5) + 'px';
      stem.style.width = stemLen + 'px';
      stem.style.transform = `rotate(${ang}rad)`;
    }
  }
  function pointAt(node, text, down) {
    const el = $('tutorArrow');
    if (!el || !node) { if (el) el.hidden = true; return false; }
    const a = node.getBoundingClientRect();
    if (a.width < 2 || a.height < 2) { el.hidden = true; return false; }
    arrowInWindow = !!(node.closest && node.closest('#winRoot'));
    const avoid = boxOf(node, 6);
    if (down) aimArrow(a.left + a.width / 2, a.top + 2, text, true, avoid);
    else aimArrow(a.left + 2, a.top + a.height / 2, text, false, avoid);
    return true;
  }
  function footCenter(x, y, w = 1, h = 1) {
    const { cx, cy } = r.footprint(x, y, w, h), z = r.cam.zoom;
    return { x: (cx - r.cam.x) * z + canvas.width / 2, y: (cy - r.cam.y) * z + canvas.height / 2 };
  }
  function pointAtFoot(x, y, w, h, text) {
    const c = footCenter(x, y, w, h);
    const avoid = { left: c.x - 36, top: c.y - 22, right: c.x + 36, bottom: c.y + 22 };
    aimArrow(c.x, c.y, text, true, avoid);
  }
  // Подсказка и ограничение учебного шага используют один участок.
  // Курсор привязывается к центру постройки, а не к её передней вершине.
  function pointAtLot(type) {
    const spot = suggestBuildTile(type);
    if (!spot || !TE.canPlaceBuilding(map, fog, type, spot.x, spot.y).ok) return pointAtClosedSpot();
    r.tutorialLot = spot;
    const {x, y, w, h} = spot, c = footCenter(x, y, w, h);
    const {T, R, B, L} = r.footprint(x, y, w, h), z = r.cam.zoom;
    const dx = (R.x - L.x) * z / 2, dy = (B.y - T.y) * z / 2;
    aimArrow(c.x, c.y, 'Поставь сюда', true, {
      left: c.x - dx, top: c.y - dy, right: c.x + dx, bottom: c.y + dy
    });
  }
  function visibleEl(selector) {
    return [...document.querySelectorAll(selector)].find(n => {
      const a = n.getBoundingClientRect();
      return a.width > 2 && a.height > 2 && n.offsetParent !== null;
    }) || null;
  }
  function needCard(id, text) {
    if (panelEl.classList.contains('is-collapsed')) return pointAt($('shopOpenBtn'), 'Открой магазин', true);
    const card = document.querySelector(`[data-card="${id}"]`);
    if (!card) {
      // B-15: карточки нет на экране — показываем нужную вкладку, а если она уже открыта — подвкладку «Все»
      const tabId = String(id).startsWith('tech:') ? 'tech' : 'build';
      const tab = document.querySelector(`#panel .tab[data-tab="${tabId}"]`);
      if (tab && !tab.classList.contains('is-active')) return pointAt(tab, tabId === 'tech' ? 'Открой «Технологии»' : 'Открой «Строительство»', true);
      const all = document.querySelector('#panel .subtab[data-sub="all"]');
      if (all && !all.classList.contains('is-active')) return pointAt(all, 'Раздел «Все»', true);
      return pointAt(tab || $('panel'), text, true);
    }
    const key = (TE.QUESTS[quests.i] || {}).id + ':' + id;
    if (arrowScrollFor !== key) { arrowScrollFor = key; card.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    const live = card.querySelector('button:not([disabled],[data-unavailable],.bcard-shovel)');
    // B-26: кнопка неактивна — не «Нажми „Построить“», а чего не хватает
    if (!live) {
      const cost = String(id).startsWith('tech:') ? (TE.TECHS[String(id).slice(5)] || {}).cost : getBuildingCost(id);
      const miss = cost ? missingText(cost) : '';
      if (miss) return pointAt(card.querySelector('button') || card, shortResourceHint(cost), false);
    }
    const btn = live || card.querySelector('button') || card;
    return pointAt(btn, text, false);
  }
  function suggestBuildTile(type) {
    const def = TE.BUILDINGS[type];
    if (!def || def.isRoad) return null;
    const key = quests.i + ':' + fog.version + ':' + type + ':' + state.dirtRoadCount + ':' + state.pavedRoadCount + ':' + map.buildings.length + ':' + ((state.guideRoad || []).length) + ':' + ((state.exitRoad || []).length);
    if (suggestCache.key === key) return suggestCache.tile;
    const [w, h] = def.size;
    const hut = map.buildings.find(b => b.type === 'workers_hut');
    const anchor = hut || map.buildings.find(b => b.type === 'forester_hut') || { x: 31, y: 15 };
    const roads = [];
    const spine = type === 'storage' && preIncome() ? settlementSpine() : [];
    const network = bridgeRoads();
    if (spine.length) roads.push(...spine);
    else for (const t of network) if (TE.isRoadObj(t.obj)) roads.push(t);
    let best = null, bestD = Infinity;
    const fallback = [];
    const x0 = Math.max(1, anchor.x - 14), x1 = Math.min(map.W - w - 1, anchor.x + 16);
    const y0 = Math.max(1, anchor.y - 14), y1 = Math.min(map.H - h - 1, anchor.y + 16);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!TE.canPlaceBuilding(map, fog, type, x, y).ok) continue;
      if (plannedRoadUnder(spine, x, y, w, h) || plannedRoadUnder(state.guideRoad, x, y, w, h) || plannedRoadUnder(state.exitRoad, x, y, w, h)) continue;
      // B-31: перед дверью хижины — свободная клетка (не другое здание и не вода), иначе рабочие выходят сквозь штаб
      if (type === 'workers_hut') {
        const d = hutDoor({ x, y, w, h }), dt = map.at(Math.floor(d.sx), Math.floor(d.sy));
        if (!dt || dt.obj === TE.OBJ.BUILDING || dt.terrain === TE.TERRAIN.WATER || dt.obj === TE.OBJ.BRIDGE) continue;
      }
      if (roads.length && (type !== 'workers_hut' || countBuildings('workers_hut') > 0)) {   // вторая хижина — тоже у дороги, иначе её рабочие стоят «Нет дороги»
        const ghost = { x, y, w, h };
        const touch = TE.Logistics.neighborsOf(ghost).some(p => roads.some(rd => rd.x === p.x && rd.y === p.y));
        if (!touch) {
          if (!spine.length) fallback.push(ghost);
          continue;
        }
      }
      const d = Math.hypot(x - anchor.x, y - anchor.y);
      if (d < bestD) { bestD = d; best = { x, y, w, h }; }
    }
    // Search roads only if no adjacent lot exists; never edit terrain while previewing.
    if (!best) for (const ghost of fallback) {
      const path = approach(ghost,network);
      if (!path) continue;
      const d = path.length * (map.W + map.H) + Math.hypot(ghost.x-anchor.x,ghost.y-anchor.y);
      if (d < bestD) { bestD = d; best = ghost; }
    }
    suggestCache = { key, tile: best };
    return best;
  }
  // B-14: стрелка не рисуется поверх реплики Гордея и поверх окна, если цель не внутри окна
  let arrowInWindow = false;
  function updateTutorArrow() {
    r.tutorialLot = null;
    const el = $('tutorArrow');
    if (!el) return;
    if (dialogState.open) { el.hidden = true; return; }
    arrowInWindow = false;
    updateTutorArrowInner();
    if (!el.hidden && TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen() && !arrowInWindow) el.hidden = true;
    if (el.hidden) r.tutorialLot = null;
  }
  function updateTutorArrowInner() {
    const el = $('tutorArrow');
    const q = TE.QUESTS[quests.i];
    if (!q) { el.hidden = true; return; }
    const g = q.goal;
    if (g.type === 'logs' || g.type === 'hold') { el.hidden = true; return; }
    const link = tutorialConnection(g);
    if (link) {
      if (state.buildMode !== 'road') { needCard('road', 'Проложи дорогу'); return; }
      const path = roadLinkPlan(link);
      if (path?.length) {
        const t = path[path.length - 1];
        pointAtFoot(t.x,t.y,1,1,'Подведи дорогу · ' + (roadLinkCost(path).coins || 0) + ' мон.');
      } else el.hidden = true;
      return;
    }
    if (g.type === 'tech') {
      if (!hasTech(g.id)) { needCard('tech:' + g.id, 'Изучи это'); return; }
      el.hidden = true; return;
    }
    if (g.type === 'unstaff') {
      const b = map.buildings.find(x => x.type === g.id);
      if (!b) { el.hidden = true; return; }
      if (!b.staff) { el.hidden = true; return; }
      const btn = visibleEl('[data-act="unassign-staff"], [data-wact="unassign-staff"]');
      if (btn && (selected === b || (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()))) { pointAt(btn, 'Сними рабочего', false); return; }
      const openBtn = selected === b ? visibleEl('#infoCard [data-act="open-window"]') : null;
      if (openBtn) { pointAt(openBtn, 'Открой здание', false); return; }
      pointAtFoot(b.x, b.y, b.w, b.h, 'Сними рабочего'); return;
    }
    if (g.type === 'send' || g.type === 'send_chop') {
      const need = Math.min(g.crew || 2, Math.max(1, state.workersTotal));
      if (activeCuttersCount() >= need) { el.hidden = true; return; }
      const sendBtn = visibleEl('[data-wact="send-work"]');
      if (sendBtn) { pointAt(sendBtn, 'Отправить работать', false); return; }
      const openBtn = selected && selected.type === 'workers_hut' ? visibleEl('#infoCard [data-act="open-window"]') : null;
      if (openBtn) { pointAt(openBtn, 'Открой хижину', false); return; }
      const hut = map.buildings.find(b => b.type === 'workers_hut');
      if (hut) { pointAtFoot(hut.x, hut.y, hut.w, hut.h, 'Открой хижину'); return; }
      el.hidden = true; return;
    }
    if (g.type === 'road_guide') {
      if (state.buildMode !== 'road') { needCard('road', 'Бесплатная дорога'); return; }
      const next = (state.guideRoad || []).find(t => {
        const tile = map.at(t.x, t.y);
        return tile && !TE.isRoadObj(tile.obj);
      });
      if (next) { pointAtFoot(next.x, next.y, 1, 1, 'Кликни эту клетку'); return; }
      el.hidden = true; return;
    }
    if (g.type === 'build_exit') {
      const kind = g.road === 'stone_road' ? 'stone_road' : 'road';
      if (g.road === 'stone_road' && !hasTech('stone_craft')) {
        needCard('tech:stone_craft', 'Изучи каменное дело'); return;
      }
      ensureExitRoad();
      const block = map.buildings.find(b => b.exitBlock);
      if (block) { pointAtFoot(block.x, block.y, block.w, block.h, 'Снеси: нет места'); return; }
      if (g.id && !hasBuilding(g.id)) {
        if (state.buildMode === g.id) {
          return pointAtLot(g.id);
        }
        needCard(g.id, 'Нажми «Построить»'); return;
      }
      if (state.buildMode !== kind) { needCard(kind, kind === 'stone_road' ? 'Каменный выезд' : 'Дорога до края'); return; }
      const next = (state.exitRoad || []).find(t => {
        const tile = map.at(t.x, t.y);
        if (!tile) return false;
        return kind === 'stone_road' ? tile.obj !== TE.OBJ.ROAD_STONE : (!TE.isRoadObj(tile.obj));
      });
      if (next) {
        pointAtFoot(next.x, next.y, 1, 1, kind === 'stone_road' ? 'Кликни — вся мостовая до края' : 'Кликни — весь тракт');
        return;
      }
      el.hidden = true; return;
    }
    if ((g.type === 'build' || g.type === 'build_staff') && !hasBuilding(g.id)) {
      const d = TE.BUILDINGS[g.id];
      if (d.reqTech && !hasTech(d.reqTech)) { needCard('tech:' + d.reqTech, 'Изучи это'); return; }
      if (state.buildMode === g.id) {
        return pointAtLot(g.id);
      }
      needCard(g.id, 'Нажми «Построить»'); return;
    }
    if (g.type === 'build_staff' || g.type === 'staff') {
      const b = map.buildings.find(x => x.type === g.id && !x.staffArrived) || map.buildings.find(x => x.type === g.id);
      if (!b) { el.hidden = true; return; }
      if (!TE.Logistics.linkedToHub(map, b)) {
        if (state.buildMode === 'road') {
          // B-27: на свободную клетку у здания (конец кратчайшего пути), а не на клетку под зданием
          const plan = roadLinkPlan(b); const end = plan && plan.length ? plan[plan.length - 1] : null;
          if (end) { pointAtFoot(end.x, end.y, 1, 1, 'Доведи дорогу сюда'); return; }
          pointAtFoot(b.x, b.y, b.w, b.h, 'Доведи дорогу сюда'); return;
        }
        needCard('road', 'Доведи дорогу'); return;
      }
      if (!b.staffArrived) {
        const loose = r.workers.some(w => !w.job && !w.commute && w.role !== 'forester');
        if (!b.staff && !loose) {
          const donor = map.buildings.find(x => x.staff && x.type !== g.id);
          if (donor) {
            const take = visibleEl('[data-act="unassign-staff"], [data-wact="unassign-staff"]');
            if (take && selected === donor) { pointAt(take, 'Сними рабочего', false); return; }
            const door = selected === donor ? visibleEl('#infoCard [data-act="open-window"]') : null;
            if (door) { pointAt(door, 'Освободи рабочего', false); return; }
            pointAtFoot(donor.x, donor.y, donor.w, donor.h, 'Сними рабочего'); return;
          }
        }
        const btn = visibleEl('[data-act="assign-staff"], [data-wact="assign-staff"]');
        if (btn) { pointAt(btn, b.staff ? 'Дождись рабочего' : 'Привяжи рабочего', false); return; }
        const openBtn = selected === b ? visibleEl('#infoCard [data-act="open-window"]') : null;
        if (openBtn) { pointAt(openBtn, 'Открой здание', false); return; }
        pointAtFoot(b.x, b.y, b.w, b.h, 'Открой здание'); return;
      }
    }
    if (g.type === 'chain_lesson') {
      const bench = map.buildings.find(x => x.type === 'carpenter');
      if (!bench) { el.hidden = true; return; }
      if (!state.chainSaw) {
        const btn = visibleEl('[data-act="unassign-staff"], [data-wact="unassign-staff"]');
        if (btn) { pointAt(btn, 'Сними плотника', false); return; }
        const openBtn = selected === bench ? visibleEl('#infoCard [data-act="open-window"]') : null;
        if (openBtn) { pointAt(openBtn, 'Открой верстак', false); return; }
        pointAtFoot(bench.x, bench.y, bench.w, bench.h, 'Открой верстак'); return;
      }
      if (!bench.staffArrived) {
        const btn = visibleEl('[data-act="assign-staff"], [data-wact="assign-staff"]');
        if (btn) { pointAt(btn, 'Верни плотника', false); return; }
        pointAtFoot(bench.x, bench.y, bench.w, bench.h, 'Верни плотника'); return;
      }
    }
    if (g.type === 'mega' && canCompleteMega()) {
      const btn = document.querySelector('[data-act="mega"]');
      if (btn) { pointAt(btn, 'Выезжай в Город'); return; }
    }
    el.hidden = true;
  }

  // ---- Игровой цикл: симуляция отдельно от отрисовки ----
  // Время симуляции simLast идёт по часам performance.now() и продвигается мелкими шагами SIM_STEP:
  //  • вкладка видна — из requestAnimationFrame (шаг + кадр канваса);
  //  • вкладка скрыта/свёрнута (rAF встаёт) — из тикера на Web Worker (при заморозке может остановиться и он), БЕЗ отрисовки канваса;
  //  • при возврате на вкладку недостающее время догоняется теми же шагами (не больше SIM_CATCHUP_MAX).
  // Останавливается только stopLoop(): выход из аккаунта (cloud.js) или закрытие вкладки.
  const SIM_STEP = 50;                    // мс — шаг симуляции
  const SIM_CATCHUP_MAX = 30 * 60 * 1000; // не догоняем больше 30 мин простоя
  const BG_TICK_MS = 200;                 // период тикера Web Worker
  let loopRunning = true, rafId = 0, lastRafAt = performance.now(), lastBgHud = 0;
  let bgWorker = null, bgTimer = 0;
  const simStats = { backend: 'none', bgTicks: 0, bgSteps: 0, rafSteps: 0, maxStepMs: 0, lagResets: 0 };

  function stepSimulation(now) {
    refreshProblems();
    if (exitActive()) ensureExitRoad();
    checkBonus();
    checkQuest();
    updateWorkers(now);
    updateProduction(now);
    for (const t of map.tiles) {
      if (t.obj === TE.OBJ.STUMP && now >= t.growT) {
        t.obj = t.wasRare ? TE.OBJ.RARE_TREE : TE.OBJ.TREE;
      }
    }
    updateSteamVisuals(now);   // ставит railOk (нужен симуляции) и данные для отрисовки
  }
  // Продвигает симуляцию до target мелкими шагами; budgetMs — потолок реального времени на вызов (остаток догоним следующим вызовом)
  function advanceSim(target, budgetMs, counter) {
    if (!activeSession() || !Number.isFinite(target)) return 0;
    if (target - simLast > SIM_CATCHUP_MAX) {
      // Discard excess wall time, never jump past production or worker deadlines.
      simTimeAnchor -= target - simLast - SIM_CATCHUP_MAX;
      target = simLast + SIM_CATCHUP_MAX;
      simStats.lagResets++;
    }
    const t0 = performance.now();
    let n = 0;
    while (simLast < target) {
      simLast = Math.min(target, simLast + SIM_STEP);
      const s0 = performance.now();
      stepSimulation(simLast);
      const d = performance.now() - s0; if (d > simStats.maxStepMs) simStats.maxStepMs = d;
      n++;
      if (performance.now() - t0 > budgetMs) break;
    }
    simStats[counter] += n;
    return n;
  }
  function renderFrame(wallNow) {
    r.guideTiles = guideActive() ? (state.guideRoad || []) : r.roadPreview || (exitActive() ? state.exitRoad || [] : null);
    r.guideKind = r.roadPreview ? state.buildMode || 'road' : exitRoadKind();
    if (Math.abs(r.cam.zoom - zoom.target) > 1e-4) {
      const z = r.cam.zoom + (zoom.target - r.cam.zoom) * 0.25;
      applyZoom(Math.abs(z - zoom.target) < 1e-3 ? zoom.target : z);
    }
    r.selectedBuilding = selected;
    updateTutorArrow();
    r.draw(simLast, wallNow);   // рубка, пни, река — по часам симуляции, чтобы при ×10 картинка не отставала от расчёта
    updateZoomIndicator();
    renderHUD();
    if (selected && wallNow - lastInfoRender > 500) { updateRoadPreviewForSelection(); renderInfoCard(); }
    if (TE.Windows && TE.Windows.isOpen() && wallNow - lastWinRender > 500) { lastWinRender = wallNow; TE.Windows.refresh(); }
  }
  function loop() {
    if (!loopRunning) return;
    if (document.hidden || !activeSession()) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    const wall = performance.now();
    lastRafAt = wall;
    const target = simTargetNow();
    // ×10: за кадр надо пройти ~10 шагов; бюджет чуть выше, иначе скорость не дотягивает до десяти
    advanceSim(target, target - simLast > 2000 ? 40 : (simScale > 1 ? 28 : 12), 'rafSteps');
    renderFrame(wall);
    TE.soundscape?.frame(r, simLast, wall);
    rafId = requestAnimationFrame(loop);
  }
  // Тик фона: rAF не идёт (вкладка скрыта/свёрнута) — двигаем симуляцию и автосохранение, канвас не рисуем
  function bgTick() {
    if (!loopRunning) return;
    const now = performance.now();
    if (!document.hidden && now - lastRafAt < 1000) return;   // вкладка видна и кадры идут — всё делает rAF
    TE.Cloud?.keepalive?.();
    if (!activeSession()) return;
    simStats.bgTicks++;
    try {
      advanceSim(simTargetNow(), simScale > 1 ? 280 : 250, 'bgSteps');
      if (!document.hidden && now - lastBgHud >= 1000) { lastBgHud = now; renderHUD(); }
      if (TE.Cloud && TE.Cloud.tick) TE.Cloud.tick();   // автосохранение не должно ждать душимый таймер главного потока
    } catch (e) { console.error('[bgTick]', e); }
  }
  function startBgTicker() {
    if (bgWorker || bgTimer) return;
    const fallback = () => {
      if (bgWorker) { try { bgWorker.terminate(); } catch (e) {} bgWorker = null; }
      if (!bgTimer && loopRunning) { bgTimer = setInterval(bgTick, BG_TICK_MS); simStats.backend = 'interval'; }
    };
    try {
      const src = 'var id=setInterval(function(){postMessage(1)},' + BG_TICK_MS + ');onmessage=function(e){if(e.data==="stop"){clearInterval(id);close();}};';
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      bgWorker = new Worker(url);
      let first = true;
      bgWorker.onmessage = () => { if (first) { first = false; try { URL.revokeObjectURL(url); } catch (e) {} } bgTick(); };
      bgWorker.onerror = () => { console.warn('[loop] Web Worker недоступен — тикер на setInterval'); fallback(); };
      simStats.backend = 'worker';
    } catch (e) { fallback(); }
  }
  function stopLoop() {   // выход из аккаунта: останавливаем rAF и фоновый тикер
    loopRunning = false;
    TE.audio?.stop();
    if (rafId) cancelAnimationFrame(rafId);
    if (bgWorker) { try { bgWorker.postMessage('stop'); bgWorker.terminate(); } catch (e) {} bgWorker = null; }
    if (bgTimer) { clearInterval(bgTimer); bgTimer = 0; }
    simStats.backend = 'stopped';
  }
  document.addEventListener('visibilitychange', () => {
    if (!loopRunning || document.hidden || !activeSession()) return;
    lastRafAt = performance.now();
    advanceSim(simTargetNow(), 150, 'bgSteps');   // быстро догоняем остаток до первого кадра
  });
  addEventListener('pagehide', () => { if (bgWorker) { try { bgWorker.terminate(); } catch (e) {} } });

  // ---- Облачное сохранение (js/cloud.js, Supabase): снимок и восстановление партии ----
  // Снимок — чистый JSON: state, квесты, туман, здания, отличия клеток от исходной карты, рабочие.
  // Ссылки на здания/клетки/рабочих кодируются индексами; времена от performance.now() сдвигаются при загрузке.
  const SAVE_VER = 1;
  const SAVE_SKIP_STATE = { buildMode: 1, activeTab: 1, activeSub: 1 };
  const SAVE_TIME_KEYS = { growT: 1, chopUntil: 1, carryUntil: 1, nextPlan: 1, blockPopupAt: 1, faceVT: 1, faceHT: 1, nextRun: 1, until: 1 };
  const SAVE_TILE_KEYS = ['obj', 'growT', 'wasRare', 'hasSapling', 'regrowDur', 'freeRoad'];
  let saveBaseMap = null;
  function saveBase() { return saveBaseMap || (saveBaseMap = TE.generateMap(cfg)); }
  function saveDefKey(v) { for (const k in TE.BUILDINGS) if (TE.BUILDINGS[k] === v) return k; return null; }
  function saveEncoder() {
    const bIdx = new Map(map.buildings.map((b, i) => [b, i]));
    const wSet = new Set(r.workers);
    const enc = (v, depth, key, top) => {
      if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
      if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: v > 0 ? 'inf' : v < 0 ? '-inf' : 'nan' };
      if (typeof v !== 'object' || depth > 14) return undefined;
      if (!top && bIdx.has(v)) return { $b: bIdx.get(v) };
      if (depth > 0 && wSet.has(v)) return { $w: v.id };
      if (typeof v.x === 'number' && typeof v.y === 'number' && v.terrain !== undefined && map.at(v.x, v.y) === v) return { $t: v.y * map.W + v.x };
      if (v instanceof Set) return { $set: [...v].map(x => enc(x, depth + 1)) };
      if (v instanceof Map) return { $map: [...v].map(([k, x]) => [enc(k, depth + 1), enc(x, depth + 1)]) };
      if (ArrayBuffer.isView(v) || (typeof Node !== 'undefined' && v instanceof Node)) return undefined;
      if (Array.isArray(v)) return v.map(x => { const e = enc(x, depth + 1); return e === undefined ? null : e; });
      const dk = v.size && v.name !== undefined ? saveDefKey(v) : null;
      if (dk) return { $def: dk };
      const o = {};
      for (const k of Object.keys(v)) {
        if (k === 'def' || k === 'staff' || k === 'staffArrived' || k === 'wd' || k === 'typingTimer') continue;
        const e = enc(v[k], depth + 1, k);
        if (e !== undefined) o[k] = e;
      }
      return o;
    };
    return enc;
  }
  function snapshotGame() {
    const enc = saveEncoder(), base = saveBase();
    const st = {};
    for (const k of Object.keys(state)) if (!SAVE_SKIP_STATE[k]) { const e = enc(state[k], 1, k); if (e !== undefined) st[k] = e; }
    const tiles = [];
    map.tiles.forEach((t, i) => {
      const bt = base.tiles[i], d = {};
      let diff = false;
      for (const k of SAVE_TILE_KEYS) if (t[k] !== bt[k] && !(t[k] == null && bt[k] == null)) { d[k] = t[k] === undefined ? null : t[k]; diff = true; }
      if (diff) tiles.push([i, d]);
    });
    const q = TE.QUESTS[quests.i];
    return {
      v: SAVE_VER, savedAt: Date.now(), perf: simLast,
      productionMs: Math.max(0, Math.min(2399, simLast - lastProdTick)),
      era: state.era || 1, step: quests.i, stepId: q ? q.id : 'done', stepTitle: q ? q.title : '',
      state: st, quests: { i: quests.i, done: quests.done.slice() },
      fog: { owned: Array.from(fog.owned), bought: fog.bought || 0 },
      buildings: map.buildings.map(b => Object.assign(enc(b, 1, null, true), { type: b.type })),
      tiles, workers: r.workers.map(w => enc(w, 0)),
      cam: { x: r.cam.x, y: r.cam.y, zoom: r.cam.zoom },
    };
  }
  function restoreGame(s, initialLoad = false) {
    if (!activeSession() || !s || s.v !== SAVE_VER || !s.state || !Array.isArray(s.buildings)) return false;
    // The authenticated load may resume an older industrial town. A public
    // restore within a running game is never an era upgrade or downgrade.
    const era = s.state.era ?? s.era ?? 1;
    if (![1, 2, 3].includes(era) || s.buildings.some(b => !b || !TE.BUILDINGS[b.type])) return false;
    if (!initialLoad && (era !== state.era || (s.era ?? era) !== era ||
        (era === 1 && (s.state.hqUpgraded || (s.state.incomeMult ?? 1) !== 1 ||
          Object.keys(s.state.techs || {}).some(k => TE.TECHS[k]?.era > 1) ||
          s.buildings.some(b => TE.BUILDINGS[b.type].era > 1))))) return false;
    const delta = performance.now() - (s.perf || 0), base = saveBase();
    const blds = [], wById = {};
    const dec = (v, key) => {
      if (v === null || typeof v !== 'object') return (typeof v === 'number' && key && SAVE_TIME_KEYS[key] && v > 0) ? v + delta : v;
      if (Array.isArray(v)) return v.map(x => dec(x));
      if (v.$n) return v.$n === 'inf' ? Infinity : v.$n === '-inf' ? -Infinity : NaN;
      if (v.$b !== undefined) return blds[v.$b] || null;
      if (v.$t !== undefined) return map.tiles[v.$t] || null;
      if (v.$w !== undefined) return { $wref: v.$w };
      if (v.$def) return TE.BUILDINGS[v.$def] || null;
      if (v.$set) return new Set(v.$set.map(x => dec(x)));
      if (v.$map) return new Map(v.$map.map(([k, x]) => [dec(k), dec(x)]));
      const o = {};
      for (const k of Object.keys(v)) o[k] = dec(v[k], k);
      return o;
    };
    const fixW = (o, seen) => {   // ссылки на рабочих — после того, как все рабочие созданы
      if (!o || typeof o !== 'object' || seen.has(o)) return o;
      seen.add(o);
      for (const k of Object.keys(o)) {
        const x = o[k];
        if (x && typeof x === 'object' && x.$wref !== undefined) o[k] = wById[x.$wref] || null;
        else if (x && typeof x === 'object' && !blds.includes(x) && !map.tiles.includes(x)) fixW(x, seen);
      }
      return o;
    };
    if (dialogState.open) { dialogState.onFinish = null; closeTorvaldDialog(); }
    if (TE.Windows && TE.Windows.isOpen && TE.Windows.isOpen()) TE.Windows.close();
    setBuildMode(null);
    selectBuilding(null);
    // Карта: исходные клетки + отличия из снимка
    map.buildings.length = 0;
    map.tiles.forEach((t, i) => {
      const bt = base.tiles[i];
      for (const k of SAVE_TILE_KEYS) { if (bt[k] === undefined) delete t[k]; else t[k] = bt[k]; }
      delete t.building;
    });
    for (const [i, d] of s.tiles || []) { const t = map.tiles[i]; if (t) for (const k of Object.keys(d)) t[k] = k === 'growT' && d[k] > 0 ? d[k] + delta : d[k]; }
    // Здания: сначала пустые объекты (на них могут ссылаться другие поля), затем свойства
    for (const e of s.buildings) {
      const def = TE.BUILDINGS[e.type];
      const b = { type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, def, level: 1 };
      blds.push(b);
    }
    s.buildings.forEach((e, i) => {
      const b = blds[i];
      if (!b.def) return;
      stampBuilding(b);
      for (const k of Object.keys(e)) if (k !== 'type') b[k] = dec(e[k], k);
      if (!Array.isArray(b.staffList)) b.staffList = [];
    });
    for (const b of blds) {
      if (!b.def) continue;
      map.buildings.push(b);
      if (!b.def.isRoad) for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) { const t = map.at(b.x + i, b.y + j); if (t) { t.obj = TE.OBJ.BUILDING; t.building = b; } }
    }
    TE.clearPierRapid(map, base);
    // Состояние: ключи интерфейса оставляем, остальное — из снимка
    for (const k of Object.keys(state)) if (!SAVE_SKIP_STATE[k] && !(k in s.state)) delete state[k];
    for (const k of Object.keys(s.state)) state[k] = dec(s.state[k], k);
    // Some v1 snapshots predate the first HQ stamp. Never take an ID
    // already referenced by a worker for a home or a workplace.
    let high = Number.isSafeInteger(state._bid) ? state._bid : 0;
    for (const b of blds) if (Number.isSafeInteger(b.uid)) high = Math.max(high, b.uid);
    const hq = blds.find(b => b.type === 'forester_hut');
    const duplicateHome = hq && blds.find(b => isHome(b) && b.uid === hq.uid);
    if (hq && (!hq.uid || blds.some(b => b !== hq && b.uid === hq.uid))) hq.uid = ++high;
    state._bid = high;
    state.era = era;
    state.incomeMult ??= 1;
    if (!state.techs) state.techs = {};
    // Туман
    if (s.fog && s.fog.owned && s.fog.owned.length === fog.owned.length) fog.owned.set(s.fog.owned);
    fog.bought = (s.fog && s.fog.bought) || 0;
    // Рабочие
    r.workers.length = 0;
    for (const e of s.workers || []) { const w = dec(e); r.workers.push(w); if (w.id != null) wById[w.id] = w; }
    const seen = new Set();
    for (const w of r.workers) fixW(w, seen);
    for (const b of blds) fixW(b, seen);
    fixW(state, seen);
    for (const w of r.workers) if (w.movePhase === 'carry' && !validDelivery(w)) {
      w.movePath = null; w.movePhase = null; w.pathI = 0; w.nextPlan = 0; w.state = 'idle';
    }
    // A duplicate HQ ID in old saves could put empty cutters inside the HQ
    // instead of their hut. Repair just that invalid spawn before the first
    // frame. Never move people on a road, assigned to a task or carrying cargo.
    if (duplicateHome) for (const w of r.workers) {
      if (w.homeUid !== duplicateHome.uid || w.role !== 'woodcutter' || w.inHut || w.insideUid ||
          w.job || w.commute || w.carryAmount || w.target || w.movePath?.length ||
          map.at(Math.floor(w.x),Math.floor(w.y))?.building !== hq) continue;
      const door = hutDeparture(duplicateHome);
      w.x = door.x; w.y = door.y; w.block = null; w.nextPlan = 0;
      w.movePhase = null; w.pathI = 0;
    }
    spawnedHutsCount = map.buildings.filter(isHome).length;
    // Квесты
    quests.i = Math.max(0, Math.min(TE.QUESTS.length, (s.quests && s.quests.i) || 0));
    quests.done = (s.quests && Array.isArray(s.quests.done)) ? s.quests.done.slice() : [];
    quests.transitioning = false;
    const nowT = performance.now();
    if (era === 1 && quests.done.includes('step18_megaproject')) state.era1Completed = true;
    if (era >= 2 || state.era1Completed === true) quests.i = TE.QUESTS.length;
    else if (quests.i === TE.QUESTS.length) quests.i--; // old incomplete finale
    syncSimClock(nowT);
    lastProdTick = nowT - (Number.isFinite(s.productionMs) ? Math.min(2399, Math.max(0, s.productionMs)) : 0);
    fog.recompute();
    if (s.cam && Number.isFinite(s.cam.x) && Number.isFinite(s.cam.y)) {
      r.cam.x = s.cam.x; r.cam.y = s.cam.y;
      if (Number.isFinite(s.cam.zoom)) { r.cam.zoom = s.cam.zoom; zoom.target = s.cam.zoom; }
      if (r.clampCamera) r.clampCamera();
    }
    try { refreshProblems(); } catch (e) { /* без проблем-подсказок */ }
    lastQuestHTML = ''; lastHUDKey = '';
    renderQuest(false);
    renderUI();
    return true;
  }

  let savedCollapsed = false;
  try { savedCollapsed = localStorage.getItem(LS_COLLAPSED) === '1'; } catch (e) {}
  setPanelCollapsed(savedCollapsed, false);
  resize();
  renderUI();
  renderQuestPanel();
  window.TE.game = { stopLoop, simClock: () => simLast, simScale: () => simScale, setSimScale, simStats, map, fog, state, r, zoom, ZOOM, quests, renderUI, setPanelCollapsed, selectBuilding, setBuildMode, completeQuest: debugCompleteStep, debugCompleteStep, openTorvaldDialog, advanceTorvaldDialog, dialogState, showToast };
  // API для окон зданий (js/windows/*): только чтение состояния и вызов существующих действий, без своей экономики
  window.TE.game.actions = {
    upgradeStorage, sellOrder, barterStone, completeMegaProject, buyTech, openTab, setBuildMode, selectBuilding, buildMore, focusBuilding,
    sendWorkerToWork, sendWorkerToRest, restableCount, assignStaff, unassignStaff, demolishBuilding, upgradeHQ, buyCoal,
    tryBuildAt, layOptimalRoad, layRoadLinkForBuilding, debugArrive, sellBatch, setHoardMega, completeRailMega, setMillMode,
    replayDialog: () => { const q = TE.QUESTS[quests.i]; if (q && q.dialog) openTorvaldDialog(q.dialog, q.title); },
  };
  window.TE.game.sel = {
    countBuildings, hasBuilding, connectedBuilding, hasTech, workersFree, workersUsed, BLOCK_TEXT, activeCuttersCount, workshopWorkersUsed, workersFreeForBuilding, staffedCount,
    canDemolish, demolishBlockReason, isReady, isSendAllowed, cutterReady, roadOffer, staffAction, questGoal: () => { const q = TE.QUESTS[quests.i]; return q && q.goal ? q.goal.type : ''; },
    logsReserved, logReserveNote, beamsReserved, nextMilestone, sellEarn, exportEarn, tradeStatus, barterOut, stoneRidgeBonus,
    availability, canOfferUpgrade, canOfferStaff, canAfford, canCompleteMega, megaItems, questItems, buildCardInfo, countRoadTiles, formatCost, missingText, thumb, artHTML,
    isBuildAllowedByTutorial, isTechAllowedByTutorial, isTradeAllowedByTutorial, selected: () => selected,
    canUpgradeHQ, buildingName, storageLvl, storageMaxLevel, storageNext, contentLock, crewSlots, crewCount, crewArrived,
    e2MilestoneItems, steamNurseryActive, megaItems2, canCompleteMega2, reserveFor, unitPrice, stationReady, stationCycleMs,
    spriteKey: (b) => (r.getBuildingSpriteKey ? r.getBuildingSpriteKey(b) : b.def.sprite),
  };
  for (const [name, fn] of Object.entries(TE.game.actions)) {
    TE.game.actions[name] = (...args) => activeSession() && fn(...args);
  }
  TE.game.flushElapsed = () => loopRunning && activeSession() && advanceSim(simTargetNow(), 30, 'bgSteps');
  window.TE.game.snapshot = snapshotGame;
  window.TE.game.restore = s => restoreGame(s);
  if (TE.Cloud && TE.Cloud.attach) await TE.Cloud.attach(window.TE.game, s => restoreGame(s, true));
  if (loopRunning && activeSession()) {
    TE.audio?.mountSettings();
    TE.audio?.start();
    rafId = requestAnimationFrame(loop);
    startBgTicker();
  }
})();
