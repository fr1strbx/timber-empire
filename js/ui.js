// Интерфейс Эпохи 1 (вариант A «Дерево и пергамент»): чистые функции-шаблоны HTML. Состояние игры передаёт main.js.
window.TE = window.TE || {};
TE.UI = (function () {
  const I = (n) => TE.icon(n);
  const RES = {
    coins: { name: 'Монеты', gen: 'монет', icon: 'coins' },
    logs: { name: 'Брёвна', gen: 'брёвен', icon: 'logs' },
    beams: { name: 'Брус', gen: 'бруса', icon: 'beams' },
    planks: { name: 'Доски', gen: 'досок', icon: 'planks' },
    stone: { name: 'Камень', gen: 'камня', icon: 'stone' },
    // Эпоха 2
    chips: { name: 'Щепа', gen: 'щепы', icon: 'chips' },
    coal: { name: 'Уголь', gen: 'угля', icon: 'coal' },
    iron: { name: 'Железо', gen: 'железа', icon: 'iron' },
    paper: { name: 'Бумага', gen: 'бумаги', icon: 'paper' },
    sleepers: { name: 'Шпалы', gen: 'шпал', icon: 'sleepers' },
  };
  // Откуда взять ресурс — подсказка в тултипе при нехватке
  const HELP = {
    coins: 'Монеты: продай брёвна во вкладке «Торговля и тракт» или дождись обоза Погрузочного пункта.',
    logs: 'Брёвна заготавливают дровосеки из Хижин рабочих. Управляй артелью через Хижину рабочих.',
    beams: 'Брус делает Верстак плотника (+1 за цикл 2,4 с на каждый верстак).',
    planks: 'Доски пилит Водяная лесопилка у реки (у порогов +20%).',
    stone: 'Камень — обмен брёвен на Рынке камня (вкладка «Торговля и тракт»).',
    chips: 'Щепа — отход Паровой пилорамы (Эпоха 2, Фаза 1).',
    coal: 'Уголь — 10 даёт Дом управляющего; закупка на Ж/д станции и Бирже — в следующих фазах Эпохи 2.',
    iron: 'Железо закупают на Промышленной бирже и Ж/д станции (Эпоха 2, Фаза 3).',
    paper: 'Бумагу варит Целлюлозная фабрика из щепы и брёвен (Эпоха 2, Фаза 2).',
    sleepers: 'Шпалы — режим Паровой пилорамы после «Шпалопропитки» (Эпоха 2, Фаза 2).',
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function cost(c, have, opts = {}) {
    if (!c || !Object.keys(c).length) return '<span class="cost"><span class="cost-item">Бесплатно</span></span>';
    return `<span class="cost">${Object.entries(c).map(([k, v]) => {
      const miss = have ? Math.max(0, v - (have[k] || 0)) : 0;
      return `<span class="cost-item${miss ? ' is-short' : ''}" title="${RES[k] ? RES[k].name : k}">${I(RES[k] ? RES[k].icon : k)}<b>${v}</b>${miss && opts.showMiss !== false ? `<em>−${miss}</em>` : ''}</span>`;
    }).join('')}</span>`;
  }
  function btn(label, cls = 'btn-primary', attrs = '', icon = '') {
    return `<button class="btn ${cls}" ${attrs}>${icon ? I(icon) : ''}${label ? `<span class="btn-label">${label}</span>` : ''}</button>`;
  }
  function resItem(kind, icon, val, o = {}) {
    const pct = o.cap ? Math.round(val / o.cap * 100) : null;
    const lvl = pct == null ? '' : pct >= 100 ? ' is-full' : pct >= 80 ? ' is-warn' : '';
    const zero = !o.text && val === 0 ? ' is-zero' : '';
    const click = o.act ? ' is-click' : '';
    const act = o.act ? ` data-act="${esc(o.act)}"` : '';
    return `<div class="res res-${kind}${lvl}${zero}${click}" data-res="${kind}"${act} title="${esc(o.title || o.label)}">${I(icon)}
      <span class="res-text"><span class="res-label">${o.label}</span>
      <span class="res-val">${o.text != null ? o.text : val}${o.cap ? `<span class="res-cap">/${o.cap}</span>` : ''}<span class="res-delta"></span></span></span>
      ${pct != null ? `<span class="res-bar"><i style="width:${Math.min(100, pct)}%"></i></span>` : ''}</div>`;
  }
  function tipRows(c, have) {
    return Object.entries(c || {}).map(([k, v]) => {
      const h = have[k] || 0, miss = Math.max(0, v - h);
      const R = RES[k] || { icon: 'info', name: k };
      return `<div class="tip-row ${miss ? 'is-short' : 'is-ok'}"><span>${I(R.icon)}${R.name}</span><span>${h} / ${v}${miss ? `<em>не хватает ${miss}</em>` : ''}</span></div>`;
    }).join('');
  }
  return { RES, HELP, I, esc, cost, btn, resItem, tipRows };
})();
