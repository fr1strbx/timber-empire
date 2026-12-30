// The resource strip rebuilds its children. The sound control stays alongside it.
(() => {
  'use strict';
  const audio = window.TE.audio;
  const channels = [
    ['master', 'Общая громкость'],
    ['music', 'Музыка'],
    ['sfx', 'Звуки (SFX)'],
    ['ambience', 'Окружение'],
  ];

  audio.mountSettings = function () {
    if (document.getElementById('audioSettingsButton')) return;
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'wood';
    trigger.id = 'audioSettingsButton';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', 'audioSettings');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = 'Звук<small hidden>выкл.</small>';
    document.getElementById('resbar').after(trigger);

    const dialog = document.createElement('dialog');
    dialog.id = 'audioSettings';
    dialog.className = 'wood';
    dialog.setAttribute('aria-labelledby', 'audio-heading');
    dialog.innerHTML = `
      <header><h2 id="audio-heading">Настройки звука</h2></header>
      <div class="paper">
        ${channels.map(([key, label]) => `
          <div class="audio-level">
            <label for="audio-${key}">${label}</label>
            <span aria-hidden="true"></span>
            <input id="audio-${key}" type="range" min="0" max="100" step="1"${key === 'master' ? ' autofocus' : ''}>
          </div>`).join('')}
        <label class="audio-mute"><input id="audio-muted" type="checkbox">Без звука</label>
        <a class="audio-credit" href="assets/audio/CREDITS.txt" target="_blank" rel="noopener noreferrer">Авторы звуков · Coins sounds — Jesús Lastra · CC BY 3.0</a>
      </div>
      <footer>
        <button id="audio-reset" type="button" class="btn btn-secondary">По умолчанию</button>
        <button id="audio-done" type="button" class="btn btn-primary">Готово</button>
      </footer>`;
    document.body.appendChild(dialog);

    const mute = dialog.querySelector('#audio-muted');
    const done = dialog.querySelector('#audio-done');
    const sliders = channels.map(([key]) => {
      const input = dialog.querySelector('#audio-' + key);
      input.addEventListener('input', () => audio.set(key, input.valueAsNumber));
      return {key, input, percent:input.previousElementSibling};
    });
    function refresh() {
      const values = audio.values();
      const silent = values.muted || values.master === 0;
      trigger.querySelector('small').hidden = !silent;
      trigger.title = silent ? 'Настройки звука · звук выключен' : 'Настройки звука';
      mute.checked = values.muted;
      for (const {key, input, percent} of sliders) {
        const value = values[key];
        if (input.valueAsNumber !== value) input.valueAsNumber = value;
        percent.textContent = value + '%';
        input.setAttribute('aria-valuetext', percent.textContent);
        input.style.setProperty('--level', percent.textContent);
      }
    }
    window.addEventListener('te-audio-change', refresh);
    mute.addEventListener('change', () => audio.set('muted', mute.checked));
    dialog.querySelector('#audio-reset').addEventListener('click', () => audio.reset());
    done.addEventListener('click', () => dialog.close());
    trigger.addEventListener('click', () => {
      refresh();
      dialog.showModal();
      trigger.setAttribute('aria-expanded', 'true');
    });
    dialog.addEventListener('close', () => {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus({preventScroll:true});
    });

    // Keep shortcuts (including Gordey’s Space/Enter and build-mode Esc) in
    // their own layer. Native range keys and the dialog's Escape still work.
    for (const type of ['pointerdown','mousedown','wheel','keydown']) {
      dialog.addEventListener(type, e => e.stopPropagation());
      trigger.addEventListener(type, e => {
        if (type !== 'keydown' || e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      });
    }
    dialog.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const first = sliders[0].input;
      if (e.target === (e.shiftKey ? first : done)) {
        e.preventDefault();
        (e.shiftKey ? done : first).focus();
      }
    });
    refresh();
  };
})();
