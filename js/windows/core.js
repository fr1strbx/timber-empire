// Менеджер окон зданий: одно окно за раз, затемнение фона, вкладки, Esc, фокус, обновление по тику.
// Окна только читают TE.game.state / TE.game.sel и вызывают TE.game.actions — своей экономики здесь нет.
window.TE = window.TE || {};
// Точечное обновление DOM: меняет только отличающиеся атрибуты и тексты, сохраняя сами элементы.
// Кнопка под курсором не пересоздаётся (клик не теряется), анимации появления не перезапускаются.
TE.morph = function (el, html) {
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  const sync = (a, b) => {
    const an = a.childNodes, bn = [...b.childNodes];
    for (let i = 0; i < bn.length; i++) {
      const o = an[i], n = bn[i];
      if (!o) { a.appendChild(n); continue; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { a.replaceChild(n, o); continue; }
      if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
      if (o.nodeType !== 1) continue;
      for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
      for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
      if (o.nodeName === 'svg' || o.namespaceURI === 'http://www.w3.org/2000/svg') { if (o.innerHTML !== n.innerHTML) o.innerHTML = n.innerHTML; continue; }
      sync(o, n);
    }
    while (an.length > bn.length) a.removeChild(a.lastChild);
  };
  sync(el, tpl.content);
};
(function () {
  const LS_TAB = 'te_era1_win_tab_';
  const W = TE.Windows = {
    defs: {},          // id -> описание окна (js/windows/defs.js)
    byType: {},        // тип здания -> id окна
    cur: null,         // { id, def, b, tab }
    _cache: {},
    _lastFocus: null,

    define(id, def) {
      def.id = id;
      W.defs[id] = def;
      for (const t of (def.forTypes || [])) W.byType[t] = id;
    },
    // Подпись кнопки входа для здания (инфокарточка): своя у каждого окна, «по-гильдейски»
    labelFor(b) { const d = b && W.defs[W.byType[b.type]]; if (!d) return ''; return typeof d.enter === 'function' ? d.enter(b) : (d.enter || 'Войти'); },
    hasFor(b) { return !!(b && W.byType[b.type]); },
    openFor(b, tab) { if (W.hasFor(b)) W.open(W.byType[b.type], b, tab); },
    isOpen() { return !!W.cur; },

    open(id, b = null, tab = null) {
      const def = W.defs[id]; if (!def) return;
      const g = TE.game; if (!g) return;
      if ((id === 'station' && g.state.era < 2) || (b && TE.BUILDINGS[b.type]?.era > g.state.era)) return;
      if (g.state.buildMode) g.actions.setBuildMode(null);
      const tip = document.getElementById('tooltip'); if (tip) tip.classList.remove('is-on');
      if (!W.cur) W._lastFocus = document.activeElement;
      const tabs = def.tabs.map(t => t.id);
      let saved = null; try { saved = localStorage.getItem(LS_TAB + id); } catch (e) {}
      const first = tab || (def.defaultTab && def.defaultTab(W.ctx(b))) || (tabs.includes(saved) ? saved : tabs[0]);
      W.cur = { id, def, b, tab: tabs.includes(first) ? first : tabs[0] };
      W._cache = {};
      W._ensureDom();
      W.root.hidden = false;
      document.body.classList.add('has-window');
      W.render(true);
      const info = document.getElementById('infoCard'); if (info) info.hidden = true;
      requestAnimationFrame(() => { const f = W.root.querySelector('.w-tab.is-active') || W.root.querySelector('[data-wact="close"]'); if (f) f.focus({ preventScroll: true }); });
    },

    close() {
      if (!W.cur) return;
      W.cur = null; W._cache = {};
      W.root.hidden = true; W.root.innerHTML = ''; W._built = false;
      document.body.classList.remove('has-window');
      const f = W._lastFocus; W._lastFocus = null;
      if (f && f.focus && document.contains(f)) f.focus({ preventScroll: true });
      if (TE.game) TE.game.renderUI();
    },

    setTab(tab) {
      if (!W.cur || W.cur.tab === tab) return;
      W.cur.tab = tab;
      try { localStorage.setItem(LS_TAB + W.cur.id, tab); } catch (e) {}
      W.render(true);
    },

    ctx(b) {
      const g = TE.game;
      return { g, s: g.state, sel: g.sel, act: g.actions, b: b || null, U: TE.UI, Wg: TE.Wg };
    },

    // Перерисовка: каждая часть окна сравнивается со своим прошлым HTML и меняется только при отличии
    refresh() { if (W.cur) W.render(false); },
    render(force) {
      const cur = W.cur; if (!cur || !W._built) return;
      // Здание могло исчезнуть (новая игра и т.п.) — закрываем окно
      if (cur.b && TE.game.map.buildings.indexOf(cur.b) < 0) { W.close(); return; }
      const c = W.ctx(cur.b), def = cur.def;
      const parts = {
        head: W._head(def, c),
        tabs: W._tabs(def, c),
        body: (def.tabs.find(t => t.id === cur.tab) || def.tabs[0]).render(c),
        foot: W._foot(def, c),
      };
      for (const k in parts) {
        if (force || W._cache[k] !== parts[k]) {
          const el = W.root.querySelector(`[data-wpart="${k}"]`);
          const fk = W._focusKey(el);
          if (force) el.innerHTML = parts[k]; else TE.morph(el, parts[k]);
          W._cache[k] = parts[k];
          if (fk && document.activeElement && !el.contains(document.activeElement)) W._restoreFocus(el, fk);
        }
      }
      const win = W.root.querySelector('.win');
      win.dataset.window = cur.id;
      win.setAttribute('aria-labelledby', 'winTitle');
    },
    _focusKey(el) {
      const a = document.activeElement;
      if (!el || !a || !el.contains(a)) return null;
      return a.dataset.wact ? `[data-wact="${a.dataset.wact}"]${a.dataset.arg ? `[data-arg="${a.dataset.arg}"]` : ''}` : (a.dataset.wtab ? `[data-wtab="${a.dataset.wtab}"]` : null);
    },
    _restoreFocus(el, sel) { const n = el.querySelector(sel); if (n && !n.disabled) n.focus({ preventScroll: true }); },

    _head(def, c) {
      const U = TE.UI;
      return `<span class="w-icon">${U.I(def.icon || 'house')}</span>
        <div class="w-titles"><h2 class="w-title" id="winTitle">${def.title(c)}${def.badge ? ` <span class="w-badge">${def.badge(c)}</span>` : ''}</h2>
        <div class="w-sub">${def.sub ? def.sub(c) : ''}</div></div>
        ${TE.UI.btn('Выйти <kbd>Esc</kbd>', 'btn-ghost btn-sm w-close', 'data-wact="close" title="Вернуться к карте (Esc)" aria-label="Вернуться к карте"', 'close')}`;
    },
    _tabs(def, c) {
      if (def.tabs.length < 2) return '';
      return def.tabs.map(t => {
        const on = t.id === W.cur.tab, dot = t.target && t.target(c);
        return `<button class="tab w-tab${on ? ' is-active' : ''}${dot && !on ? ' has-target' : ''}" role="tab" aria-selected="${on}" tabindex="${on ? 0 : -1}" data-wtab="${t.id}">${TE.UI.I(t.icon)} ${t.label}</button>`;
      }).join('');
    },
    _foot(def, c) {
      const extra = def.footer ? def.footer(c) : '';
      return `${extra}<span class="w-foot-hint">Время идёт · <kbd>Tab</kbd> переход · <kbd>Esc</kbd> к карте</span>`;
    },

    _ensureDom() {
      if (!W.root) W.root = document.getElementById('winRoot');
      if (W._built) return;
      W.root.innerHTML = `<div class="win-scrim" data-wact="close"></div>
        <section class="win wood nails" role="dialog" aria-modal="true">
          <header class="w-head" data-wpart="head"></header>
          <nav class="w-tabs" role="tablist" data-wpart="tabs"></nav>
          <div class="w-body" data-wpart="body" role="tabpanel"></div>
          <footer class="w-foot" data-wpart="foot"></footer>
        </section>`;
      W._built = true;
    },

    _onClick(e) {
      if (!W.cur) return;
      const t = e.target.closest('[data-wtab]');
      if (t) { W.setTab(t.dataset.wtab); return; }
      const a = e.target.closest('[data-wact]'); if (!a || a.disabled) return;
      const act = a.dataset.wact, arg = a.dataset.arg, c = W.ctx(W.cur.b), g = TE.game;
      if (act === 'upgrade' && e.detail > 1) return;
      if (act === 'close') { W.close(); return; }
      if (act === 'open') { W.open(arg, arg === W.cur.id ? W.cur.b : (a.dataset.type ? g.map.buildings.find(b => b.type === a.dataset.type) : null), a.dataset.tab || null); return; }
      if (act === 'focus') { const b = W.cur.b; W.close(); g.actions.focusBuilding(b); return; }
      if (act === 'build') { if (g.actions.buildMore(arg)) W.close(); return; }
      if (act === 'assign-staff') { g.actions.assignStaff(W.cur.b); W.refresh(); return; }
      if (act === 'unassign-staff') { g.actions.unassignStaff(W.cur.b); W.refresh(); return; }
      if (act === 'demolish') { g.actions.demolishBuilding(W.cur.b); return; }
      const fn = W.cur.def.actions && W.cur.def.actions[act];
      if (fn) { fn(c, arg, a); W.refresh(); }
    },

    _onKey(e) {
      if (!W.cur) return;
      if (e.key === 'Tab') {
        const f = [...W.root.querySelectorAll('.win button:not([disabled]), .win [tabindex="0"]')].filter(n => n.offsetParent !== null);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && document.activeElement && document.activeElement.dataset.wtab) {
        const ids = W.cur.def.tabs.map(t => t.id), i = ids.indexOf(W.cur.tab);
        const n = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
        W.setTab(n);
        const el = W.root.querySelector(`[data-wtab="${n}"]`); if (el) el.focus();
        e.preventDefault();
      }
    },
  };
  document.addEventListener('DOMContentLoaded', () => {
    W.root = document.getElementById('winRoot');
    if (!W.root) return;
    W.root.addEventListener('click', W._onClick);
    W.root.addEventListener('keydown', W._onKey);
    // Колесо и жесты над окном не доходят до карты
    W.root.addEventListener('wheel', e => { if (!e.target.closest('.w-body')) e.preventDefault(); e.stopPropagation(); }, { passive: false });
  });
})();
