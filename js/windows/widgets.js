// Блоки разметки для окон зданий (вариант A «Дерево и пергамент»). Только HTML-строки, без состояния.
window.TE = window.TE || {};
(function () {
  const U = () => TE.UI;
  const esc = (s) => TE.UI.esc(String(s));
  const Wg = TE.Wg = {
    // Пергаментная секция с заголовком
    sec(title, inner, cls = '', icon = '') {
      return `<section class="w-sec paper ${cls}">${title ? `<h4 class="w-h">${icon ? U().I(icon) : ''}${title}</h4>` : ''}${inner}</section>`;
    },
    // Строки «параметр — значение»
    rows(list) {
      return `<dl class="w-rows">${list.filter(Boolean).map(([k, v, cls]) => `<div class="${cls || ''}"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
    },
    // Полоса заполнения: cur/max, kind: '' | 'warn' | 'full' | 'done'
    bar(cur, max, label = '', opt = {}) {
      const pct = max > 0 ? Math.max(0, Math.min(100, Math.round(cur / max * 100))) : 0;
      const kind = opt.kind || (pct >= 100 ? (opt.goodWhenFull ? 'done' : 'full') : pct >= 80 && !opt.goodWhenFull ? 'warn' : '');
      return `<div class="w-bar ${kind ? 'is-' + kind : ''}">${label || opt.num ? `<div class="w-bar-top"><span>${label}</span><b>${Math.min(cur, max)} / ${max}${opt.unit ? ' ' + opt.unit : ''}</b></div>` : ''}
        <div class="w-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(cur, max)}"><i style="width:${pct}%"></i></div></div>`;
    },
    // Крупное число с иконкой
    kpi(icon, value, label, cls = '') {
      return `<div class="w-kpi ${cls}">${U().I(icon)}<b>${value}</b><span>${label}</span></div>`;
    },
    kpis(list) { return `<div class="w-kpis">${list.join('')}</div>`; },
    // Рецепт «вход → выход»
    recipe(inp, out, meta = '', cls = 'is-active') {
      return `<div class="w-recipe ${cls}"><div class="w-io">${U().cost(inp)}<span class="xarrow">${U().I('chevron_right')}</span>${U().cost(out)}</div>${meta ? `<div class="w-recipe-meta">${meta}</div>` : ''}</div>`;
    },
    // Пункт чек-листа
    check(done, label, inner = '', action = '') {
      return `<li class="w-check ${done ? 'is-done' : ''}"><span class="q-check">${done ? U().I('check') : ''}</span><div class="w-check-main"><span class="w-check-name">${label}</span>${inner}</div>${action}</li>`;
    },
    note(text, kind = '') { return `<p class="w-note ${kind ? 'is-' + kind : ''}">${U().I(kind === 'bad' ? 'warning' : 'info')}<span>${text}</span></p>`; },
    status(ok, text) { return `<span class="w-status ${ok ? 'is-ok' : 'is-warn'}">${text}</span>`; },
    // Кнопка действия окна (data-wact)
    act(label, cls, act, icon, enabled = true, extra = '') {
      return U().btn(label, cls, enabled ? `data-wact="${act}" ${extra}` : `disabled ${extra}`, icon);
    },
    art(src, fallbackIcon) {
      return `<div class="w-art">${src ? `<img src="${src}" alt="">` : U().I(fallbackIcon || 'house')}</div>`;
    },
    esc,
  };
})();
