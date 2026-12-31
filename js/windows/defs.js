// Описания окон зданий Эпохи 1. Только существующие механики: окно показывает state и вызывает TE.game.actions.
// Как добавить окно — см. PROJECT_MAP.md, раздел «Окна зданий».
window.TE = window.TE || {};
(function () {
  const W = TE.Windows, Wg = TE.Wg, I = (n) => TE.UI.I(n);
  // Временный отказ объясняет сама команда. Для «Скоро», завершённых
  // шагов и недоступных режимов оставляем обычный Wg.act с disabled.
  const attempt = (label, cls, act, icon, ready, extra = '') =>
    Wg.act(label, cls, act, icon, true, extra + TE.game.sel.availability(ready));
  const E1 = () => TE.ERAS[1];
  const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);
  const artOf = (c, type) => {
    const b = c.b && c.b.type === type ? c.b : c.g.map.buildings.find(x => x.type === type);
    const key = b ? c.sel.spriteKey(b) : (E1().buildings[type] || {}).sprite;
    return key ? c.sel.thumb(key) : '';
  };
  const step = (title) => String(title || '').replace(/^Шаг\s*\d+:\s*/, '');
  const lockNote = (c) => {
    const q = TE.QUESTS[c.g.quests.i];
    return q ? Wg.note(`Сейчас идёт обучение: «${step(q.title)}». Действия вне задания откроются позже.`) : '';
  };
  // Общие строки ресурса склада
  const resBar = (c, key, icon, name) => Wg.bar(Math.floor(c.s[key] || 0), c.s.storageCap, `${I(icon)} ${name}`);
  const roleCounts = (c) => {
    return {
      cutters: c.sel.activeCuttersCount ? c.sel.activeCuttersCount() : (c.g.r.workers || []).filter(w => w.role !== 'forester' && !w.resting).length,
      foresters: c.sel.staffedCount ? c.sel.staffedCount('nursery') : 0,
      carpenters: c.sel.staffedCount ? c.sel.staffedCount('carpenter') : 0,
      sawyers: c.sel.staffedCount ? c.sel.staffedCount('water_mill') : 0,
    };
  };
  const staffActs = (c) => {
    const b = c.b;
    if (!b || !b.def || !b.def.staffSlot) return '';
    const n = c.sel.crewSlots(b);
    if (n > 1) {
      const have = c.sel.crewCount(b), last = b.staffList[b.staffList.length - 1];
      const join = have >= n && c.sel.crewArrived(b) < n
        ? Wg.act('Смена в пути', 'btn-primary btn-sm', 'assign-staff', 'workers', false)
        : attempt(`Привязать рабочего · ${have}/${n}`, 'btn-primary btn-sm', 'assign-staff', 'workers', c.sel.canOfferStaff(b));
      return join
        + (last ? Wg.act(c.sel.staffAction(last), 'btn-secondary btn-sm', 'unassign-staff', 'home', true) : '')
        + attempt('Снести', 'btn-danger btn-sm', 'demolish', 'close', !!(c.sel.canDemolish && c.sel.canDemolish(b)));
    }
    const assign = !b.staff
      ? attempt('Привязать рабочего', 'btn-primary btn-sm', 'assign-staff', 'workers', c.sel.canOfferStaff(b))
      : Wg.act(c.sel.staffAction(b.staffList[0]), 'btn-secondary btn-sm', 'unassign-staff', 'home', true);
    const demo = attempt('Снести', 'btn-danger btn-sm', 'demolish', 'close', !!(c.sel.canDemolish && c.sel.canDemolish(b)));
    return assign + demo;
  };
  const demoAct = (c) => (c.b && !(c.b.def && c.b.def.staffSlot) && c.b.type !== 'forester_hut')
    ? attempt('Снести', 'btn-danger btn-sm', 'demolish', 'close', !!(c.sel.canDemolish && c.sel.canDemolish(c.b))) : '';
  const footBuildFocus = (c, buildId) => {
    const info = c.sel.buildCardInfo(buildId);
    return attempt('Строить ещё', 'btn-secondary btn-sm', 'build', 'hammer', info.ready, `data-arg="${buildId}"`)
      + (c.b ? Wg.act('Показать на карте', 'btn-ghost btn-sm', 'focus', 'target') : '');
  };

  // Эпоха 2, Фаза 0: улучшение Хижины лесника до Дома управляющего (бесплатно) и сводка Парового века
  const hqEra2Sec = (c) => {
    if (c.s.era < 2) return '';
    const up = TE.ERAS[2].upgrades.forester_hut;
    if (c.sel.canUpgradeHQ()) {
      return Wg.sec(`Улучшение: ${up.name}`, `<p class="w-text">${TE.iconize(up.desc)}</p>
        ${Wg.rows([['Стоимость', 'бесплатно'], ['Награда', TE.UI.cost({ coal: up.coal })], ['Открывает', 'вкладку «Паровой век» и 7 чанков на западе']])}
        <div class="w-actions">${Wg.act('Улучшить штаб', 'btn-gold btn-sm', 'upgrade-hq', 'arrow_up', true)}</div>`, 'w-span3 is-target-sec', 'arrow_up');
    }
    if (!c.s.hqUpgraded) return '';
    const done = c.s.e2done || {};
    const miles = TE.ERA2_MILESTONES.filter(m => m.id !== 'hq' && m.phase <= TE.ERA2_PHASE).map(m => {
      const items = c.sel.e2MilestoneItems(m), ok = items.filter(i => i.cur >= i.max).length;
      return [`Веха «${m.name}»`, done[m.id] ? Wg.status(true, 'сдана') : `${ok} из ${items.length}`];
    });
    return Wg.sec('Паровой век', `<p class="w-text">${I('check')} ${up.name} готов. Ветка «Паровой век» открыта в магазине; постройки и технологии оживают по фазам плана Эпохи 2. Условия вех — в журнале заданий.</p>`
      + Wg.rows([['Фаза разработки', `${TE.ERA2_PHASE} из 4`], ...miles, [`${I('coal')} Уголь`, Math.floor(c.s.coal || 0)], ['Пар', c.s.steamReady ? Wg.status(true, 'котлы топятся') : 'котлы холодные'], ['Склад', `ур. ${c.sel.storageLvl()} · ${c.s.storageCap}`]]), 'w-span3', 'crown');
  };

  // ===================== 1. Штаб (Хижина лесника) =====================
  W.define('hq', {
    forTypes: ['forester_hut'], icon: 'home', enter: 'Совет артели',
    title: (c) => (c.s.hqUpgraded ? 'Штаб Эпохи 2' : 'Штаб гильдии'),
    sub: (c) => (c.s.hqUpgraded ? `${TE.ERAS[2].upgrades.forester_hut.name} · Паровой век` : `Хижина лесника · ${E1().name.replace(/^Эпоха 1:\s*/, '')}`),
    tabs: [
      { id: 'quests', label: 'Поручения', icon: 'scroll', render(c) {
        const qi = c.g.quests.i, Q = TE.QUESTS, q = Q[qi];
        const cur = q ? Wg.sec(`Шаг ${qi + 1} из ${Q.length}: ${step(q.title)}`,
          `<p class="w-text">${TE.iconize(q.hint || '')}</p>
           <ul class="w-checks">${c.sel.questItems(q).map(it => Wg.check(it.cur >= it.max, it.name, Wg.bar(it.cur, it.max, '', { goodWhenFull: true, num: true, unit: it.unit }))).join('')}</ul>
           <div class="w-actions">${Wg.act('Слово Гордея', 'btn-secondary btn-sm', 'replay', 'chat', !!q.dialog)}</div>`, 'w-span2', 'flag')
          : Wg.sec('Обучение пройдено', `<p class="w-text">Все поручения Гордея выполнены. Обоз в Городе. Продолжай развивать поселение.</p>
             <div class="w-actions">${Wg.act('К тракту', 'btn-gold btn-sm', 'open', 'door', true, 'data-arg="tract"')}</div>`, 'w-span2', 'crown');
        const list = `<ol class="w-steps">${Q.map((x, i) => `<li class="${i < qi ? 'is-done' : i === qi ? 'is-cur' : ''}"><span class="q-check">${i < qi ? I('check') : ''}</span><span>${i + 1}. ${step(x.title)}</span></li>`).join('')}</ol>`;
        return `<div class="w-grid cols-3">${hqEra2Sec(c)}${cur}${Wg.sec('Журнал поручений', list, '', 'book')}</div>`;
      } },
      { id: 'crew', label: 'Артель', icon: 'workers', render(c) {
        const rc = roleCounts(c), used = c.sel.workersUsed(), free = c.sel.workersFree();
        const roles = Wg.rows([
          [`${I('axe')} Дровосеки (рубка, от Хижин рабочих)`, `${rc.cutters} чел.`],
          [`${I('sapling')} Лесничие (Питомник)`, `${rc.foresters} чел.`],
          [`${I('beams')} Плотники (Верстак)`, `${rc.carpenters} чел.`],
          [`${I('saw')} Пильщики (Лесопилка)`, `${rc.sawyers} чел.`],
        ]);
        const hutInfo = c.sel.buildCardInfo('workers_hut');
        return `<div class="w-grid cols-3">
          ${Wg.sec('Рабочая сила', Wg.kpis([Wg.kpi('workers', c.s.workersTotal, 'всего'), Wg.kpi('hammer', used, 'отправлено работать'), Wg.kpi('check', free, 'свободны', free > 0 ? 'is-ok' : 'is-warn')])
            + Wg.bar(used, c.s.workersTotal, 'Занятость артели', { goodWhenFull: true })
            + Wg.note('Цех ставится и без рук. Рабочий привязывается в окне здания и идёт туда только по дороге. Нет дороги или человека — цех мигает красным.'), '', 'workers')}
          ${Wg.sec('Гильдейские роли', roles, '', 'scroll')}
          ${Wg.sec('Больше рук', `<p class="w-text">Хижина рабочих даёт +2 к лимиту и двух дровосеков.</p>${TE.UI.cost(hutInfo.cost, c.s)}
            <div class="w-actions">${attempt('Построить хижину', 'btn-primary btn-sm', 'build', 'hammer', hutInfo.ready, 'data-arg="workers_hut"')}</div>`, '', 'house')}
        </div>`;
      } },
      { id: 'eco', label: 'Хозяйство', icon: 'chart', render(c) {
        const s = c.s, roads = c.sel.countRoadTiles();
        const saleBonus = Math.round((Math.min(0.3, roads * 0.02) + (s.dirtRoadCount > 0 ? 0.10 : 0)) * 100);
        const blds = Object.entries(TE.BUILDINGS).filter(([id, d]) => !d.isRoad && (d.era || 1) <= s.era).map(([id, d]) => [d.name, `${c.sel.countBuildings(id)}`]);
        const era2 = s.era >= 2 ? resBar(c, 'chips', 'chips', 'Щепа') + resBar(c, 'sleepers', 'sleepers', 'Шпалы') + resBar(c, 'paper', 'paper', 'Бумага') : '';
        const era2Rows = s.era >= 2 ? [[`${I('coal')} Уголь`, Math.floor(s.coal || 0)], [`${I('iron')} Железо`, Math.floor(s.iron || 0)]] : [];
        return `<div class="w-grid cols-3">
          ${Wg.sec('Запасы', resBar(c, 'logs', 'logs', 'Брёвна') + resBar(c, 'beams', 'beams', 'Брус') + resBar(c, 'planks', 'planks', 'Доски') + era2
            + Wg.rows([[`${I('coins')} Монеты`, Math.floor(s.coins)], [`${I('stone')} Камень`, Math.floor(s.stone)], ...era2Rows, [`${I('star')} Множитель дохода`, `×${s.incomeMult}`]]), '', 'storage')}
          ${Wg.sec('Дороги', Wg.rows([
            [`${I('road')} Грунтовая`, `${s.dirtRoadCount} кл.`], [`${I('paving')} Каменная мостовая`, `${s.pavedRoadCount} кл.`],
            ['Скорость рабочих и обозов', `+${(s.dirtRoadCount > 0 ? 10 : 0) + (s.pavedRoadCount > 0 ? 20 : 0)}%`],
            ['Надбавка к продаже партий', `+${saleBonus}%`]]), '', 'road')}
          ${Wg.sec('Постройки', Wg.rows(blds), '', 'hammer')}
        </div>`;
      } },
    ],
    actions: { replay: (c) => c.act.replayDialog(), 'upgrade-hq': (c) => c.act.upgradeHQ() },
    footer: (c) => (c.b ? Wg.act('Показать на карте', 'btn-ghost btn-sm', 'focus', 'target') : '') + demoAct(c),
  });

  // ===================== 1.5. Хижина рабочих (Единое окно управления рабочими) =====================
  W.define('workers_hut', {
    forTypes: ['workers_hut', 'tenement'], icon: 'workers', enter: 'Управление рабочими',
    title: (c) => (c.b && c.b.type === 'tenement' ? c.b.def.name : E1().buildings.workers_hut.name),
    badge: (c) => `Хижин: ${c.sel.countBuildings('workers_hut')}`,
    sub: (c) => `Работает ${c.sel.workersUsed()} из ${c.s.workersTotal} · Свободны ${c.sel.workersFree()}`,
    tabs: [
      { id: 'manage', label: 'Артель и смена', icon: 'workers', render(c) {
        const total = c.s.workersTotal;
        const working = c.sel.workersUsed();
        const free = c.sel.workersFree();
        const cutters = c.sel.activeCuttersCount ? c.sel.activeCuttersCount() : 0;
        const workshops = c.sel.workshopWorkersUsed ? c.sel.workshopWorkersUsed() : 0;
        const sendOk = !c.sel.isSendAllowed || c.sel.isSendAllowed();
        const route = c.sel.roadOffer(c.b);
        const canWork = free > 0 && sendOk && !!c.sel.cutterReady(c.b);
        const canRest = cutters > 0 || (c.act.restableCount ? c.act.restableCount() > 0 : false);
        return `<div class="w-grid cols-3">
          ${Wg.sec('', Wg.art(artOf(c, 'workers_hut'), 'house') + Wg.rows([
            ['Построено хижин', `${c.sel.countBuildings('workers_hut')}`],
            ...(c.s.era >= 2 ? [['Доходных домов (+6)', `${c.sel.countBuildings('tenement')}`]] : []),
            ['Бонус каждой хижины', '+2 рабочих к лимиту'],
          ]), '')}
          ${Wg.sec('Состояние артели',
            Wg.kpis([
              Wg.kpi('workers', total, 'всего рабочих'),
              Wg.kpi('axe', working, 'отправлено работать'),
              Wg.kpi('home', free, 'свободны', free > 0 ? 'is-ok' : ''),
            ])
            + Wg.bar(working, total, 'Отправлено на работы', { goodWhenFull: true, num: true })
            + Wg.rows([
              [`${I('workers')} Всего рабочих в поселении`, `<b>${total} чел.</b>`],
              [`${I('axe')} Отправлено работать (всего)`, `<b>${working} чел.</b>`],
              [`${I('home')} Свободны (отдыхают в хижине)`, `<b>${free} чел.</b>`],
              ['Дровосеки на вырубке леса', `${cutters} чел.`],
              ['Мастера в цехах (верстак / питомник / лесопилка)', `${workshops} чел.`],
            ]), 'w-span2', 'workers')}
          ${Wg.sec('Управление сменой дровосеков',
            `<p class="w-text">Рабочие ждут в хижине и сами не выходят. Нажми <b>«Отправить работать»</b> — свободный пойдёт через мост на делянку. <b>«Отправить отдыхать»</b> вернёт одного дровосека домой. К цеху человека привязывают уже в окне этого цеха.</p>
             <div class="w-actions">
               ${attempt('Отправить работать', 'btn-primary', 'send-work', 'axe', canWork)}
               ${attempt('Отправить отдыхать', 'btn-secondary', 'send-rest', 'home', canRest)}
               ${route ? attempt('Построить дорогу', 'btn-primary', 'road-link', 'road', !route.why) +
                 (route.path ? TE.UI.cost(route.cost,c.s) : '') : ''}
             </div>
             ${route ? Wg.note(Wg.esc(route.why || 'У этой хижины нет пути к мосту. Посмотри маршрут на карте.')) : ''}
             ${!sendOk ? Wg.note('Сначала дострой учебную дорогу до моста. Гордей сам покажет, когда отправлять артель.') : ''}
             ${sendOk && !free ? Wg.note('Все рабочие уже отправлены на работу. Построй ещё одну Хижину рабочих (+2 чел.) или отправь кого-то отдыхать.') : ''}
             ${sendOk && free && !canWork && !route ? Wg.note('Соедини с мостом хижину, где отдыхают рабочие.') : ''}
             ${!canRest ? Wg.note('На делянках сейчас нет дровосеков — все свободны и отдыхают в хижине.') : ''}`,
            'w-span3 is-target-sec', 'axe')}
        </div>`;
      } },
    ],
    actions: {
      'send-work': (c) => c.act.sendWorkerToWork(c.b),
      'send-rest': (c) => c.act.sendWorkerToRest(c.b),
      'road-link': (c) => c.act.layRoadLinkForBuilding(c.b),
    },
    footer: (c) => footBuildFocus(c, c.b && c.b.type === 'tenement' ? 'tenement' : 'workers_hut') + demoAct(c),
  });

  // ===================== 2. Склад древесины =====================
  W.define('storage', {
    forTypes: ['storage'], icon: 'storage', enter: 'Осмотреть склад',
    title: () => E1().buildings.storage.name,
    badge: (c) => `Ур. ${c.sel.storageLvl()} из ${c.sel.storageMaxLevel()}`,
    sub: (c) => `Лимит ${c.s.storageCap} на каждый вид древесины`,
    tabs: [
      { id: 'store', label: 'Хранилище', icon: 'storage', render(c) {
        const s = c.s;
        return `<div class="w-grid cols-3">
          ${Wg.sec('', Wg.art(artOf(c, 'storage'), 'storage') + Wg.rows([['Вместимость', `${s.storageCap}`], ['Камень (без лимита)', Math.floor(s.stone)]]), '')}
          ${Wg.sec('Заполненность', resBar(c, 'logs', 'logs', 'Брёвна') + resBar(c, 'beams', 'beams', 'Брус') + resBar(c, 'planks', 'planks', 'Доски')
            + Wg.note('Лимит общий по уровню склада, но считается отдельно для брёвен, бруса и досок. При полном складе производство этого ресурса останавливается.'), 'w-span2', 'chart')}
        </div>`;
      } },
      { id: 'upgrade', label: 'Улучшение', icon: 'arrow_up', target: (c) => c.s.storageCap < E1().buildings.storage.upgradeCap && c.sel.questGoal && c.sel.questGoal() === 'mega', render(c) {
        const s = c.s, def = E1().buildings.storage, nx = c.sel.storageNext(), lv = c.sel.storageLvl(), max = !nx;
        const cost = nx ? nx.cost : {}, ok = c.sel.canOfferUpgrade(nx);
        const miss = Object.keys(cost).find(k => (s[k] || 0) < cost[k]);
        const second = s.era < 2
          ? Wg.sec('Условие эпохи', Wg.bar(s.storageCap, def.upgradeCap, `Склад до ${def.upgradeCap}`, { goodWhenFull: true }) + Wg.note('Второй склад лимит не повышает — расширяется только улучшением.'), '', 'flag')
          : Wg.sec('Уровни склада', Wg.rows(def.levels.slice(1).map((d, i) => [`Ур. ${i + 1}${i + 1 === lv ? ' · сейчас' : ''}`,
            `${d.cap}${d.reqTech ? ` · нужна «${TE.TECHS[d.reqTech].name}»` : ''}`])) + Wg.note('Лимит общий для брёвен, бруса, досок, щепы, шпал и бумаги. Уголь и железо — без лимита.'), '', 'storage');
        return `<div class="w-grid cols-2">
          ${Wg.sec(max ? `Уровень ${lv} — предел Эпохи ${s.era >= 2 ? 2 : 1}` : `Уровень ${lv} → ${nx.level}`, max ? `<p class="w-text">${I('check')} Склад расширен до ${s.storageCap}.${s.era < 2 ? ' Условие эпохи выполнено.' : ''}</p>`
            : `${Wg.rows([['Вместимость', `${s.storageCap} → <b>${nx.cap}</b>`], ['Стоимость', TE.UI.cost(cost, s)]])}
               ${nx.lock ? Wg.note(nx.lock, 'bad') : miss ? Wg.note(TE.UI.HELP[miss] || 'Не хватает ресурсов.', 'bad') : ''}
               <div class="w-actions">${attempt('Улучшить склад', 'btn-primary', 'upgrade', 'arrow_up', ok)}</div>`, max ? 'is-done' : 'is-target-sec', 'arrow_up')}
          ${second}
        </div>`;
      } },
    ],
    actions: { upgrade: (c) => c.act.upgradeStorage() },
    footer: (c) => (c.b ? Wg.act('Показать на карте', 'btn-ghost btn-sm', 'focus', 'target') : '') + demoAct(c),
  });

  // ===================== 3–4. Верстак плотника и Водяная лесопилка =====================
  W.define('workshop', {
    forTypes: ['carpenter', 'water_mill'], icon: 'saw', enter: 'В мастерскую',
    title: (c) => c.b.def.name,
    badge: (c) => `Ур. ${c.b.level || 1}`,
    sub: (c) => `Производство · 1 рабочий · построено: ${c.sel.countBuildings(c.b.type)}`,
    tabs: [
      { id: 'work', label: 'Производство', icon: 'hammer', render(c) {
        const s = c.s, b = c.b, mill = b.type === 'water_mill';
        const outKey = mill ? 'planks' : 'beams', n = c.sel.countBuildings(b.type);
        const keep = c.sel.logsReserved(), wait = b.problemShort || (b.problemCode === 'en-route' ? 'Рабочий в пути' : '');
        const state = Wg.status(!wait, Wg.esc(wait || 'работает'));
        const cycle = mill ? (b.nearRapids ? '2,4 с · у порогов +20% (иногда 2 доски)' : '2,4 с · без бонуса порогов') : '2,4 с';
        const rec = Wg.recipe({ logs: 1 }, { [outKey]: 1 }, cycle, wait ? '' : 'is-active');
        return `<div class="w-grid cols-3">
          ${Wg.sec('', Wg.art(c.sel.thumb(c.sel.spriteKey(b)), mill ? 'saw' : 'beams') + Wg.rows([
            ['Состояние', state], ['При полной загрузке всех цехов', `+${n}${mill ? '–' + n * 2 : ''} / 2,4 с`], [`${I(outKey)} На складе`, `${Math.floor(s[outKey])} / ${s.storageCap}`]]), '')}
          ${Wg.sec('Рецепт', rec + (wait ? '' : '<div class="w-cycle" style="--cycle:2.4s"><span>Цикл производства</span><i></i></div>')
            + (mill ? Wg.rows([['Бонус порогов', b.nearRapids ? Wg.status(true, '+20% активен') : Wg.status(false, 'нет — ставь у порогов')]]) : ''), '', 'scroll')}
          ${Wg.sec('Запас брёвен', Wg.rows([['На складе', Math.floor(s.logs)], ['Резерв', keep]])
            + Wg.note(Wg.esc(b.problemText || c.sel.logReserveNote(keep))), '', 'logs')}
        </div>`;
      } },
      { id: 'crew', label: 'Рабочие', icon: 'workers', render(c) {
        const mill = c.b.type === 'water_mill', free = c.sel.workersFreeForBuilding();
        return `<div class="w-grid cols-2">
          ${Wg.sec('Профессия', `<div class="w-slots"><div class="w-slot is-on">${I(mill ? 'saw' : 'beams')}<span>${mill ? 'Пильщик' : 'Плотник'}</span></div></div>
            ${Wg.rows([['Рабочих в этом цехе', '1'], ['Всего в таких цехах', `${c.sel.countBuildings(c.b.type)}`]])}`, '', 'workers')}
          ${Wg.sec('Артель', Wg.kpis([Wg.kpi('workers', c.s.workersTotal, 'всего'), Wg.kpi('check', free, 'свободны', free > 0 ? 'is-ok' : 'is-warn')])
            + Wg.note(c.b.staffList[0]?.pending ? Wg.esc(c.b.problemText) : free > 0 ? 'Привяжи рабочего. Если у него есть груз, он сначала сдаст брёвна на склад.' : 'Свободных нет — сними человека с другого цеха или построй ещё хижину.'), '', 'house')}
        </div>`;
      } },
    ],
    footer: (c) => footBuildFocus(c, c.b.type) + staffActs(c),
  });

  // ===================== 5. Питомник саженцев =====================
  W.define('nursery', {
    forTypes: ['nursery'], icon: 'sapling', enter: 'В питомник',
    title: () => E1().buildings.nursery.name,
    badge: (c) => `Ур. ${c.b.level || 1}`,
    sub: () => 'Лесовосстановление · 1 лесничий',
    tabs: [
      { id: 'forest', label: 'Лесовосстановление', icon: 'sapling', render(c) {
        const s = c.s, stumps = c.g.map.tiles.filter(t => t.obj === TE.OBJ.STUMP).length;
        const R = E1().megaProject.reqs.saplingsPlanted;
        return `<div class="w-grid cols-3">
          ${Wg.sec('', Wg.art(c.sel.thumb(c.sel.spriteKey(c.b)), 'sapling') + Wg.rows([['Лесничих на месте', c.sel.crewArrived(c.b)], ['Вид питомника', `ур. ${c.b.level || 1} (5 и 10 саженцев)`]]), '')}
          ${Wg.sec('Посадки', Wg.kpis([Wg.kpi('sapling', s.saplingsPlanted, 'высажено'), Wg.kpi('clock', stumps, 'пней ждут')])
            + Wg.rows([['Отрастание пня', '6 с вместо 18 с, пока лесничий на месте'], ['Лесничий', Wg.esc(c.b.problemText || 'Сажает сам. Ему нужна дорога до склада, плотник не требуется.')]]), '', 'spruce')}
          ${Wg.sec('Условие эпохи', Wg.bar(s.saplingsPlanted, R, 'Высадить саженцы', { goodWhenFull: true }), '', 'flag')}
        </div>`;
      } },
    ],
    footer: (c) => footBuildFocus(c, 'nursery') + staffActs(c),
  });

  // ===================== 6. Торговый двор (Погрузочный пункт + Рынок камня) =====================
  W.define('trade', {
    forTypes: ['loading', 'stone_market'], icon: 'market', enter: (b) => (b.type === 'stone_market' ? 'На рынок' : 'К прилавку'),
    defaultTab: (c) => (c.b && c.b.type === 'stone_market' ? 'barter' : null),
    title: () => 'Торговый двор',
    sub: (c) => `${c.sel.hasBuilding('loading') ? 'Погрузочный пункт' : 'Погрузочного пункта нет'} · ${c.sel.hasBuilding('stone_market') ? 'Рынок камня' : 'Рынка камня нет'}`,
    tabs: [
      { id: 'sell', label: 'Продажа', icon: 'wagon', render(c) {
        const s = c.s, has = c.sel.hasBuilding('loading'), connected = c.sel.connectedBuilding('loading'), allowed = c.sel.isTradeAllowedByTutorial(), keep = c.sel.beamsReserved();
        const okL = connected && allowed && s.logs >= 10, okB = connected && allowed && s.beams >= 5 && !(s.beams - 5 < keep);
        const row = (inp, out, act, ok, why) => `<div class="w-trade">${TE.UI.cost(inp, s)}<span class="xarrow">${I('chevron_right')}</span>${TE.UI.cost(out)}${attempt('Продать', 'btn-primary btn-sm', act, 'wagon', ok)}${why ? `<span class="w-why">${why}</span>` : ''}</div>`;
        return `<div class="w-grid cols-2">
          ${Wg.sec('Партии в Город', !has ? Wg.note('Построй Погрузочный пункт, чтобы продавать древесину.', 'bad')
            : !connected ? Wg.note('Соедини погрузочный пункт с сетью дорог.', 'bad') : row({ logs: 10 }, { coins: c.sel.sellEarn(15) }, 'sell-logs', okL, s.logs < 10 ? 'нужно 10 брёвен' : '')
              + row({ beams: 5 }, { coins: c.sel.sellEarn(22) }, 'sell-beams', okB, keep > 0 && s.beams - 5 < keep ? `брус в резерве: ${keep} на развитие` : (s.beams < 5 ? 'нужно 5 бруса' : ''))
              + (allowed ? '' : lockNote(c)), 'w-span1', 'wagon')}
          ${Wg.sec('Цена партии', Wg.rows([['Оптовые обозы', c.sel.hasTech('wholesale_wagons') ? Wg.status(true, '×1,5') : 'не изучены'],
            ['Дороги', `+${Math.round((Math.min(0.3, c.sel.countRoadTiles() * 0.02) + (s.dirtRoadCount > 0 ? 0.10 : 0)) * 100)}%`], ['Множитель эпохи', `×${s.incomeMult}`]]), '', 'coins')}
          ${s.era >= 2 ? Wg.sec('Уголь для котлов (временно)', `<div class="w-trade">${TE.UI.cost({ coins: TE.STEAM.coalBuy.coins }, s)}<span class="xarrow">${I('chevron_right')}</span>${TE.UI.cost({ coal: TE.STEAM.coalBuy.coal })}${attempt('Купить', 'btn-primary btn-sm', 'buy-coal', 'coal', s.coins >= TE.STEAM.coalBuy.coins)}</div>`
            + Wg.note('До Промышленной биржи (Фаза 3) уголь покупают здесь. Котельная на угле питает 4 цеха, на щепе — 2.'), 'w-span2', 'coal') : ''}
        </div>`;
      } },
      { id: 'export', label: 'Автоэкспорт', icon: 'clock', render(c) {
        const has = c.sel.hasBuilding('loading'), keep = c.sel.logsReserved();
        const connected = c.sel.connectedBuilding('loading');
        return `<div class="w-grid cols-2">
          ${Wg.sec('Обоз работает сам', Wg.rows([['Состояние', !has ? 'Построй погрузочный пункт.' : c.sel.tradeStatus('loading', connected, keep)],
            ['Рейс каждые 2,4 с', `${TE.UI.cost({ logs: 2 })} → ${TE.UI.cost({ coins: c.sel.exportEarn() })}`], ['Порог с учётом резерва', TE.Logistics.exportMinimum(keep)], ['Резерв брёвен', keep ? `${keep}` : 'нет']]), '', 'wagon')}
          ${Wg.sec('Что влияет на доход', Wg.rows([['Оптовые обозы', c.sel.hasTech('wholesale_wagons') ? Wg.status(true, '×1,5') : 'не изучены'], ['Множитель эпохи', `×${s.incomeMult}`]])
            + Wg.note('Соедини пункт со складом. Обоз вывезет два бревна, когда на складе будет хотя бы 18 и хватит запаса на нужды гильдии.'), '', 'star')}
        </div>`;
      } },
      { id: 'barter', label: 'Рынок камня', icon: 'scales', target: (c) => c.sel.questGoal && c.sel.questGoal() === 'mega' && c.s.barteredLogs < 250, render(c) {
        const s = c.s, has = c.sel.hasBuilding('stone_market'), connected = c.sel.connectedBuilding('stone_market'), ok = connected && c.sel.isTradeAllowedByTutorial() && c.sel.hasTech('stone_craft') && s.logs >= 25;
        return `<div class="w-grid cols-2">
          ${Wg.sec('Бартер', !has ? Wg.note(`Построй Рынок камня${c.sel.hasTech('stone_craft') ? '' : ' (нужна технология «Каменное ремесло»)'}.`, 'bad')
            : !connected ? Wg.note('Соедини рынок с сетью дорог.','bad') : `<div class="w-trade">${TE.UI.cost({ logs: 25 }, s)}<span class="xarrow">${I('chevron_right')}</span>${TE.UI.cost({ stone: c.sel.barterOut(5) })}${attempt('Обменять', 'btn-primary btn-sm', 'barter', 'scales', ok)}</div>`
              + Wg.note(c.sel.tradeStatus('stone_market', connected))
              + Wg.rows([[`${I('stone')} Камень на складе`, Math.floor(s.stone)]]), '', 'scales')}
          ${Wg.sec('Условие эпохи', Wg.bar(s.barteredLogs, 250, 'Обменять брёвна на камень', { goodWhenFull: true }) + Wg.note('На каждую клетку мостовой уходит один камень.'), '', 'flag')}
        </div>`;
      } },
    ],
    actions: {
      'sell-logs': (c) => c.act.sellOrder('logs', 10, 15),
      'sell-beams': (c) => c.act.sellOrder('beams', 5, 22),
      barter: (c) => c.act.barterStone(25, 5),
      'buy-coal': (c) => c.act.buyCoal(),
    },
    footer: (c) => (c.b ? Wg.act('Показать на карте', 'btn-ghost btn-sm', 'focus', 'target') : '') + staffActs(c) + demoAct(c),   // B-44: «Снести» и в окне пункта/рынка
  });

  // ===================== 6.5. Ж/д станция (Эпоха 2, Фаза 2): эшелоны, импорт, Магистраль =====================
  W.define('station', {
    forTypes: ['rail_station'], icon: 'wagon', enter: 'На станцию',
    title: () => 'Ж/д станция',
    badge: (c) => `Доход ×${c.s.incomeMult}`,
    sub: (c) => {
      const st = c.b || c.g.map.buildings.find(b => b.type === 'rail_station');
      return st ? `Эшелоны · ${c.sel.stationReady(st) ? 'ходят' : 'стоят'} · отправлено ${c.s.echelons || 0}` : 'Станция не построена';
    },
    tabs: [
      { id: 'trains', label: 'Эшелоны', icon: 'wagon', render(c) {
        const s = c.s, S = TE.STATION, st = c.b || c.g.map.buildings.find(b => b.type === 'rail_station'), ok = c.sel.stationReady(st);
        const why = !st ? 'Построй Ж/д станцию (нужны «Узкоколейные пути»).' : (st.problemText || '');
        const rows = Object.keys(S.batch).map(k => {
          const keep = c.sel.reserveFor(k), have = Math.floor(s[k] || 0), price = c.sel.unitPrice(k) * s.incomeMult;
          return `<div class="w-trade">${TE.UI.cost({ [k]: S.batch[k] }, s)}<span class="xarrow">${I('chevron_right')}</span>${TE.UI.cost({ coins: S.batch[k] * price })}${attempt('Отправить', 'btn-primary btn-sm', 'sell-' + k, 'wagon', ok && have >= S.batch[k])}<span class="w-why">${keep === Infinity ? 'автоэшелон не трогает: копим' : keep ? `резерв ${keep}` : 'без резерва'}</span></div>`;
        }).join('');
        return `<div class="w-grid cols-2">
          ${Wg.sec('Состояние', Wg.rows([['Станция', ok ? Wg.status(true, 'эшелоны ходят') : Wg.status(false, why || 'стоит')],
            ['Цикл', `${(c.sel.stationCycleMs() / 1000).toFixed(1).replace('.', ',')} с${c.sel.hasTech('steam_crane') ? ' · Паровой кран' : ''}`],
            ['Шпалы', c.sel.hasTech('sleeper_treat') ? Wg.status(true, `${c.sel.unitPrice('sleepers')} мон./шт. (пропитка ×2)`) : `${c.sel.unitPrice('sleepers')} мон./шт.`],
            ['Множитель эпохи', `×${s.incomeMult}`]])
            + Wg.note('Автоэшелон каждый цикл везёт по партии досок, шпал и бумаги, если их больше резерва под следующую постройку или технологию.'), '', 'wagon')}
          ${Wg.sec('Ручная отгрузка', rows + `<div class="w-actions">${Wg.act(s.hoardMega ? 'Копим на Магистраль: вкл.' : 'Копить на Магистраль', s.hoardMega ? 'btn-gold btn-sm' : 'btn-secondary btn-sm', 'hoard', 'flag', true)}</div>`
            + Wg.note('«Копить на Магистраль» — автоэшелон не продаёт шпалы и бумагу. Ручная отгрузка работает всегда.'), '', 'coins')}
        </div>`;
      } },
      { id: 'import', label: 'Импорт', icon: 'coal', render(c) {
        const s = c.s, cb = TE.STEAM.coalBuy;
        return `<div class="w-grid cols-2">
          ${Wg.sec('Уголь', `<div class="w-trade">${TE.UI.cost({ coins: cb.coins }, s)}<span class="xarrow">${I('chevron_right')}</span>${TE.UI.cost({ coal: cb.coal })}${attempt('Купить', 'btn-primary btn-sm', 'buy-coal', 'coal', s.coins >= cb.coins)}</div>`
            + Wg.rows([[`${I('coal')} Уголь`, Math.floor(s.coal || 0)]]), '', 'coal')}
          ${Wg.sec('Железо', Wg.note('Импорт железа (60 монет → 5) откроется в Фазе 3 вместе с Промышленной биржей.'), '', 'iron')}
        </div>`;
      } },
      { id: 'mega', label: 'Магистраль', icon: 'flag', target: (c) => c.sel.canCompleteMega2(), render(c) {
        const s = c.s, mp = TE.ERAS[2].megaProject, items = c.sel.megaItems2(), won = s.era >= 3;
        return `<div class="w-grid cols-2">
          ${Wg.sec(mp.name, `<ul class="w-checks">${items.map(it => Wg.check(it.cur >= it.max, it.name, it.max > 1 ? Wg.bar(Math.min(it.cur, it.max), it.max, '', { goodWhenFull: true, num: true }) : '')).join('')}</ul>`, 'w-span1', 'flag')}
          ${Wg.sec('Отправка состава', `<p class="w-text">${won ? 'Магистраль открыта.' : 'Станция продолжает отправлять торговые эшелоны.'}</p>
            <div class="w-actions">${won ? Wg.act('Магистраль открыта · Эпоха 3', 'btn-done', 'noop', 'crown', false) : TE.UI.btn('Скоро', 'btn-done', 'disabled', 'crown')}</div>
            ${Wg.note('Шпалы и бумагу удобнее копить с галкой «Копить на Магистраль» на вкладке «Эшелоны». 1 000 шпал помещаются только на Склад ур. 4.')}`, '', 'crown')}
        </div>`;
      } },
    ],
    actions: {
      'sell-planks': (c) => c.act.sellBatch('planks'),
      'sell-sleepers': (c) => c.act.sellBatch('sleepers'),
      'sell-paper': (c) => c.act.sellBatch('paper'),
      hoard: (c) => c.act.setHoardMega(!c.s.hoardMega),
      'buy-coal': (c) => c.act.buyCoal(),
      mega2: (c) => c.act.completeRailMega(),
    },
    footer: (c) => (c.b ? Wg.act('Показать на карте', 'btn-ghost btn-sm', 'focus', 'target') + staffActs(c) : ''),
  });

  // ===================== 7. Торговый тракт в Город (мега-проект) =====================
  W.define('tract', {
    forTypes: [], icon: 'flag', enter: 'К тракту',
    title: () => E1().megaProject.name,
    badge: () => 'Эпоха 1',
    sub: (c) => (c.s.era >= 2 || c.s.era1Completed ? 'Эпоха 1 завершена' : 'Выезд в Город по каменной мостовой'),
    tabs: [
      { id: 'reqs', label: 'Условия', icon: 'flag', render(c) {
        const s = c.s, items = c.sel.megaItems(), won = s.era >= 2 || s.era1Completed, ready = c.sel.canCompleteMega();
        const go = [
          c.sel.hasBuilding('storage') ? Wg.act('Склад', 'btn-ghost btn-sm', 'open', 'storage', true, 'data-arg="storage" data-type="storage" data-tab="upgrade"') : attempt('Построить склад', 'btn-ghost btn-sm', 'build', 'hammer', c.sel.buildCardInfo('storage').ready, 'data-arg="storage"'),
          c.sel.hasBuilding('nursery') ? Wg.act('Питомник', 'btn-ghost btn-sm', 'open', 'sapling', true, 'data-arg="nursery" data-type="nursery"') : attempt('Построить питомник', 'btn-ghost btn-sm', 'build', 'hammer', c.sel.buildCardInfo('nursery').ready, 'data-arg="nursery"'),
          Wg.act('Рынок камня', 'btn-ghost btn-sm', 'open', 'scales', true, `data-arg="trade" data-type="${c.sel.hasBuilding('stone_market') ? 'stone_market' : 'loading'}" data-tab="barter"`),
          attempt('Мостить', 'btn-ghost btn-sm', 'build', 'paving', c.sel.buildCardInfo('stone_road').ready, 'data-arg="stone_road"'),
        ];
        const list = `<ul class="w-checks">${items.map((it, i) => Wg.check(it.cur >= it.max, it.name, Wg.bar(it.cur, it.max, '', { goodWhenFull: true, num: true, unit: it.unit }), won || it.cur >= it.max ? '' : go[i])).join('')}</ul>`;
        const nDone = items.filter(i => i.cur >= i.max).length;
        return `<div class="w-grid cols-3">
          ${Wg.sec(`Выполнено ${nDone} из ${items.length}`, list, 'w-span2', 'scroll')}
          ${Wg.sec('Поездка', `<p class="w-text">${won ? 'Обоз прибыл. Поселение продолжает работать.' : 'Выполни последнее поручение и отправь обоз в Город. Поездка завершит Эпоху 1.'}</p>
            <div class="w-actions">${won ? TE.UI.btn(s.era >= 2 ? 'Обоз в Городе' : 'Скоро', 'btn-done', 'disabled', 'crown') : attempt(ready ? 'Выехать в Город' : 'Сначала: ' + ((items.find(i => i.cur < i.max) || {}).short || 'условия')   /* B-28: первое невыполненное */, 'btn-gold', 'mega', 'wagon', ready)}</div>`, ready && !won ? 'is-target-sec' : '', 'crown')}
        </div>`;
      } },
    ],
    actions: { mega: (c) => c.act.completeMegaProject() },
  });
})();
