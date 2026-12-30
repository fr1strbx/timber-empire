// Вход, облачное сохранение, «Жалобы и предложения» и панель администратора (Supabase).
// Без внешних библиотек: прямые fetch к Supabase Auth (/auth/v1), PostgREST (/rest/v1) и Storage (/storage/v1).
// В коде только адрес проекта и публикуемый (publishable) ключ — доступ к данным ограничен RLS в базе.
// main.js ждёт TE.Cloud.ready перед созданием мира и вызывает TE.Cloud.attach(TE.game) в конце загрузки.
window.TE = window.TE || {};
TE.Cloud = (function () {
  const SB_URL = 'https://buinmzonlwbfxxwsmvog.supabase.co';
  const SB_KEY = 'sb_publishable_fSKvu2_u5aZsf6Or436lhQ_OuZN2xfX';
  const LS_SESSION = 'te_auth_session';
  const EMAIL_DOMAIN = '@timber-empire.local';
  const BUCKET = 'feedback-attachments';
  const MAX_FILE = 10 * 1024 * 1024, MAX_FILES = 10;
  const ALLOWED_RE = /^(image\/|text\/|application\/pdf$|application\/json$)/;
  const RES_KEYS = ['coins', 'logs', 'beams', 'planks', 'stone'];
  const STATUS = { new: 'Новое', in_progress: 'В работе', resolved: 'Решено' };

  // ---- Минималистичные SVG-иконки (обводка currentColor) ----
  const P = (d, extra) => '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' + (extra || '') + '>' + d + '</svg>';
  const SVG = {
    user: P('<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>'),
    logout: P('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4"/><path d="M6 12h10"/>'),
    login: P('<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M14 16l4-4-4-4"/><path d="M18 12H8"/>'),
    cloud: P('<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18z"/>'),
    cloudOk: P('<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18z"/><path d="M9.5 13.2l1.8 1.8 3.4-3.4"/>'),
    cloudSync: P('<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18z"/><path d="M12 15.5v-4.5"/><path d="M10 12.8l2-2 2 2"/>'),
    cloudOff: P('<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.1 9.1 4.5 4.5 0 0 0 7 18z"/><path d="M12 11v2.6"/><path d="M12 15.6v.1"/>'),
    shield: P('<path d="M12 3l7 3v5.5c0 4.4-3 7.8-7 9.5-4-1.7-7-5.1-7-9.5V6z"/><path d="M9.2 12l2 2 3.6-3.8"/>'),
    message: P('<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-7l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/><path d="M8 9.5h8"/><path d="M8 12.8h5"/>'),
    clip: P('<path d="M20 11.5l-7.8 7.8a4.6 4.6 0 0 1-6.5-6.5l8.2-8.2a3.1 3.1 0 0 1 4.4 4.4L10.2 17a1.5 1.5 0 0 1-2.2-2.2l7.3-7.3"/>'),
    close: P('<path d="M6 6l12 12"/><path d="M18 6L6 18"/>'),
    refresh: P('<path d="M20 11a8 8 0 0 0-14.3-4.6L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.6L20 16"/><path d="M20 20v-4h-4"/>'),
    send: P('<path d="M4 12l16-8-6 16-2.6-6.4z"/><path d="M11.4 13.6L20 4"/>'),
    file: P('<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>'),
    box: P('<path d="M4 8l8-4 8 4-8 4z"/><path d="M4 8v8l8 4 8-4V8"/><path d="M12 12v8"/>'),
    inbox: P('<path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h4.5l1.2 2.4h4.6l1.2-2.4H20"/>'),
    skip: P('<path d="M5 6l7 6-7 6z"/><path d="M13 6l7 6-7 6"/>'),
    spin: P('<path d="M12 3a9 9 0 1 0 9 9"/>', ' class="cl-spin"'),
    trash: P('<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10 11v5"/><path d="M14 11v5"/>'),
    chat: P('<path d="M3.5 5h11v7.5h-6L5.5 15v-2.5h-2z"/><path d="M17 9.5h3.5V17H19v2.5L16 17h-5.5v-2.2"/>'),
    key: P('<circle cx="8" cy="15" r="3.5"/><path d="M10.5 12.5L19 4"/><path d="M16 7l2.5 2.5"/>'),
    reset: P('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>'),
    warn: P('<path d="M12 4L2.8 19.5h18.4z"/><path d="M12 10v4.5"/><path d="M12 17.2v.1"/>'),
  };
  const ico = (n) => '<span class="cl-ico">' + SVG[n] + '</span>';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const stopMapEvents = (node) => ['wheel', 'pointerdown', 'mousedown', 'keydown'].forEach(ev => node.addEventListener(ev, e => e.stopPropagation()));

  // ---- Сессия ----
  let session = null;
  function readSession() { try { const s = JSON.parse(localStorage.getItem(LS_SESSION) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (e) { return null; } }
  function writeSession(s, login = false) {
    const prev = session;
    session = s;
    try {
      const cached = readSession();
      if (!login && prev?.access_token !== cached?.access_token) return;
      if (s) localStorage.setItem(LS_SESSION, JSON.stringify(s));
      else localStorage.removeItem(LS_SESSION);
    } catch (_) { /* без localStorage — только в памяти */ }
  }
  function sessionFrom(d) {
    const meta = (d.user && d.user.app_metadata) || {};
    const email = (d.user && d.user.email) || '';
    return {
      access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: d.expires_at || (Math.floor(Date.now() / 1000) + (d.expires_in || 3600)),
      user: { id: d.user.id, email },
      role: meta.role === 'admin' ? 'admin' : 'tester',
      username: meta.username || email.split('@')[0],
    };
  }
  // Don't expose provider diagnostics or account details in player prompts.
  function playerHelp(action, error) {
    console.warn('[cloud]', action, error?.status || error?.name || 'unknown');
    if (error?.status === 413) return 'Уменьшите размер вложений и повторите.';
    if (error?.status === 429) return 'Подождите минуту и повторите.';
    if (error?.status === 401 || error?.status === 403) return 'Войдите в игру заново.';
    return error instanceof TypeError ? 'Проверьте подключение к сети.' : 'Попробуйте ещё раз через минуту.';
  }
  async function authPost(grant, body) {
    const res = await fetch(SB_URL + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) { const e = new Error(d.error_description || d.msg || d.message || ('HTTP ' + res.status)); e.status = res.status; e.code = d.error_code || d.error; throw e; }
    return sessionFrom(d);
  }
  let refreshing = null;
  function refreshSession() {
    if (!session) return Promise.reject(new Error('Нет сессии'));
    if (!refreshing) refreshing = authPost('refresh_token', { refresh_token: session.refresh_token })
      .then(s => {
        if (ended || !session || s.user.id !== session.user.id) throw new Error('Сессия завершена');
        if (lease?.admin && s.role !== 'admin') {
          stopSession('revoked');
          throw new Error('Права доступа изменились');
        }
        writeSession(s); return s;
      })
      .finally(() => { refreshing = null; });
    return refreshing;
  }
  async function ensureFresh() {
    if (!session) throw new Error('Нет сессии');
    if (session.expires_at * 1000 - Date.now() < 90 * 1000) await refreshSession();
  }
  // Запрос к Supabase с токеном; при 401 — одно обновление токена и повтор
  async function api(path, opts = {}, retried = false) {
    if (ended) throw new Error('Сессия завершена');
    // Storage uses its own policies. Re-check the lease immediately before
    // initiating a blob mutation, without sending a game token to Storage.
    if (path.startsWith('/storage/v1/object/') && !path.startsWith('/storage/v1/object/sign/') && opts.method) {
      if (!active()) throw new Error('Сессия неактивна');
      await leaseRPC('heartbeat');
    }
    await ensureFresh();
    if (ended || (lease && !path.startsWith(RPC_PATH) && !active())) throw new Error('Сессия неактивна');
    const headers = Object.assign({ apikey: SB_KEY, Authorization: 'Bearer ' + session.access_token }, opts.headers || {});
    if (lease && path.startsWith('/rest/v1/feedback_') && opts.method) headers['X-Client-Info'] = 'te-v5/' + lease.feedback;
    const signal = AbortSignal.timeout(path.startsWith(RPC_PATH) ? 9000 : 60000);
    const res = await fetch(SB_URL + path, Object.assign({}, opts, { headers, signal }));
    if (res.status === 401 && !retried) { await refreshSession(); return api(path, opts, true); }
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { const d = await res.json(); msg = d.message || d.msg || d.error || msg; } catch (e) { /* пустой ответ */ }
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return res;
  }
  const isAdmin = () => !!(lease && lease.admin && !ended);
  const canFastForward = isAdmin;
  function loginToEmail(login) {
    const l = String(login || '').trim().toLowerCase();
    return l.includes('@') ? l : l + EMAIL_DOMAIN;
  }

  // Авторизация Supabase и право управлять игрой — разные вещи.
  // Право выдаёт только te_claim при входе/открытии. Оно не попадает
  // ни в localStorage, ни в сообщения соседним вкладкам, ни в снимок игры.
  const PING_MS = 5000, CHECK_MS = 12000, RPC_PATH = '/rest/v1/rpc/';
  let lease = null, seq = 0, ended = false, closing = false, blocked = false;
  let confirmed = 0, confirmedWall = 0, lastPing = 0, checking = null, netVersion = 0;
  let paused = 0, offlineSince = null, leaseTimer, pollTimer, channel, latestEpoch = 0;
  let game = null, pendingSave = null, autosave = false, saving = null, saveAgain = false;
  let resetting = false, lastTick = -Infinity;
  let lastSig = '', dirty = false, firstDirtyAt = 0, lastChangeAt = 0, lastStep = null, lastSavedAt = 0, saveTimer = null;

  // A throttled/frozen tab verifies ownership BEFORE any catch-up. If still
  // valid, elapsed hidden time counts. A known network outage never does.
  function permittedNow() { return (offlineSince ?? performance.now()) - paused; }
  function age() { return Math.max(performance.now() - confirmed, Date.now() - confirmedWall); }
  function active() { return !!lease && !ended && !closing && !resetting && !blocked && age() < CHECK_MS; }
  function panel(text) {
    let node = document.getElementById('sessionPanel');
    if (!text) { if (node) node.remove(); return; }
    if (!node) {
      node = el('<div id="sessionPanel" class="cl-overlay" role="alertdialog" aria-modal="true" aria-labelledby="sessionText" style="z-index:2147483647"><section class="paper" style="padding:30px;text-align:center"><h2 id="sessionText" style="font:26px Kurale,serif;margin:0"></h2></section></div>');
      document.body.appendChild(node);
      if (document.activeElement) document.activeElement.blur();
    }
    node.querySelector('h2').textContent = text;
  }
  for (const type of ['keydown','keyup','keypress','pointerdown','pointerup','pointermove','mousedown','mouseup','click','dblclick','contextmenu','touchstart','touchmove','touchend','wheel','input','submit','paste','drop']) {
    addEventListener(type, e => {
      if (!ended && (!lease || active())) return;
      e.stopImmediatePropagation();
      if (e.cancelable && !e.ctrlKey && !e.metaKey) e.preventDefault();
    }, { capture: true, passive: false });
  }
  function stopSession(reason) {
    if (ended) return;
    ended = true;
    autosave = saveAgain = false;
    clearInterval(leaseTimer); clearInterval(saveTimer); clearInterval(pollTimer);
    if (channel) channel.close();
    if (game) game.stopLoop();
    closeModal('chatModal');
    closeModal('feedbackModal');
    document.getElementById('clLightbox')?.remove();
    if (document.getElementById('adminModal')) closeModal('adminModal');
    if (reason === 'closed') return;
    panel(reason === 'stale' ? 'Вы вошли в другой сессии' :
      reason === 'legacy' ? 'Скоро. Партия сохранена.' :
      reason === 'invalid' ? 'Не удалось подтвердить сохранение. Откройте игру снова.' :
      'Сессия истекла. Откройте игру снова.');
    for (const n of document.body.children) if (n.id !== 'sessionPanel') n.inert = true;
  }
  function unavailable() {
    if (!lease || ended || closing || resetting) return;
    netVersion++;
    blocked = true;
    if (offlineSince === null) offlineSince = performance.now();
    panel('Нет связи с сервером. Игра приостановлена…');
  }
  function confirmLease(started) {
    const now = performance.now();
    if (offlineSince !== null) { paused += now - offlineSince; offlineSince = null; }
    confirmed = started; confirmedWall = Date.now() - (now - started);
    blocked = false;
    panel(null);
  }
  const postJSON = data => ({method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
  function requestBody(op, snap = null) {
    return {p_op:op, p_epoch:lease.epoch, p_token:lease.token, p_seq:op === 'heartbeat' ? 0 : ++seq, p_save:snap};
  }
  async function leaseRPC(op, snap = null, reauth = null) {
    const opts = postJSON(requestBody(op, snap));
    if (reauth) opts.headers.Authorization = 'Bearer ' + reauth.access_token;
    const res = await api(RPC_PATH + 'te_session', opts);
    const out = await res.json();
    if (out && out.ok === true) return;
    const reason = out && out.reason || 'invalid';
    if (!ended && (op === 'close' || op === 'reset' || (!closing && !resetting)) && reason !== 'password') stopSession(reason);
    throw new Error(reason === 'password' ? 'Нужно снова подтвердить пароль.' : 'Сессия не подтверждена');
  }
  function ping(force = false) {
    const t = performance.now();
    if (!lease || ended || closing || resetting || checking || (!force && t-lastPing < PING_MS)) return;
    lastPing = t;
    if (age() >= CHECK_MS) blocked = true;
    const version = netVersion;
    checking = leaseRPC('heartbeat').then(() => {
      if (ended || closing || resetting || version !== netVersion || performance.now()-t >= CHECK_MS) return;
      confirmLease(t);
    }).catch(e => {
      if ([400,401,403].includes(e.status)) stopSession('revoked');
      else unavailable();
    }).finally(() => {
      checking = null;
      if (version !== netVersion && blocked && offlineSince === null) ping(true);
    });
  }
  function revalidate() {
    if (!lease || ended || closing || resetting) return;
    if (checking && !blocked) netVersion++;
    blocked = true;
    ping(true);
  }
  async function acquire() {
    const t = performance.now();
    const res = await api(RPC_PATH + 'te_claim', postJSON({}));
    const data = await res.json();
    if (!data || data.ok !== true || !Number.isSafeInteger(data.epoch) || data.epoch < 1 || !data.token ||
        !Object.hasOwn(data, 'save_data') || (data.user_id && data.user_id !== session.user.id)) {
      throw new Error('Сервер не подтвердил игровую сессию');
    }
    session.username = data.username || session.username;
    session.role = data.admin === true ? 'admin' : 'tester';
    if (channel) channel.postMessage({uid:session.user.id, epoch:data.epoch});
    const s = data.save_data;
    if (data.legacy || (s && (s.era >= 2 || (s.state && s.state.era >= 2)))) {
      showBusy('Скоро. Ваша партия следующей эпохи сохранена.', true);
      overlay.querySelector('#authRetry').hidden = true;
      return false;
    }
    lease = {epoch:data.epoch, token:data.token, feedback:data.feedback_id, admin:data.admin === true};
    if (latestEpoch > lease.epoch) { stopSession('stale'); return false; }
    pendingSave = s;
    confirmLease(t);
    lastPing = t;
    leaseTimer = setInterval(ping, 1000);
    addEventListener('pagehide', leave);
    addEventListener('offline', unavailable);
    addEventListener('online', revalidate);
    addEventListener('focus', revalidate);
    document.addEventListener('resume', revalidate);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) revalidate();
      else if (active() && game) { game.flushElapsed?.(); saveNow(); }
    }, true);
    return true;
  }
  try {
    channel = new BroadcastChannel('te_game_v5');
    channel.onmessage = ({data}) => {
      if (!session || !data || data.uid !== session.user.id || !Number.isSafeInteger(data.epoch)) return;
      latestEpoch = Math.max(latestEpoch, data.epoch);
      if (lease && latestEpoch > lease.epoch) stopSession('stale');
    };
  } catch (_) { /* heartbeat remains authoritative on unsupported browsers */ }

  // Снимки идут по очереди. При закрытии увеличенный p_seq делает более
  // раннюю, задержанную в сети запись безвредной даже при обгоне запроса.
  function sigOf(snap) {
    return JSON.stringify([snap.state, snap.quests, snap.buildings, snap.tiles, snap.fog], (k, v) => (k === 'prodProgress' || k === 'growT' || k === 'nextRun' || k === 'burnLeft') ? undefined : v);
  }
  async function saveNow(snap) {
    if (!game || !autosave || !active()) return false;
    if (saving) { saveAgain = true; return saving; }
    snap = snap || game.snapshot();
    setCloudStatus('sync');
    saving = leaseRPC('save', snap).then(() => {
      dirty = false; firstDirtyAt = 0; lastSavedAt = Date.now(); lastSig = sigOf(snap);
      setCloudStatus('ok');
      return true;
    }).catch(e => {
      if (!ended) { dirty = true; setCloudStatus('error',playerHelp('save',e)); unavailable(); }
      return false;
    }).finally(() => {
      saving = null;
      if (saveAgain) { saveAgain = false; setTimeout(() => saveNow(), 300); }
    });
    return saving;
  }
  function autosaveTick() {
    ping();
    if (!game || !autosave || !active() || performance.now()-lastTick < 1250) return;
    lastTick = performance.now();
    const snap = game.snapshot(), now = Date.now();
    if (lastStep !== null && snap.step !== lastStep) { lastStep = snap.step; saveNow(snap); return; }
    lastStep = snap.step;
    const sig = sigOf(snap);
    if (sig !== lastSig) { lastSig = sig; lastChangeAt = now; if (!dirty) { dirty = true; firstDirtyAt = now; } }
    if (!saving && ((dirty && (now-lastChangeAt >= 4000 || now-firstDirtyAt >= 15000)) ||
        (lastSavedAt && now-lastSavedAt >= 30000))) saveNow(snap);
  }
  function leave() {
    if (ended || !lease || closing || resetting) return;
    if (game && active()) game.flushElapsed?.();
    const autosaveOnClose = autosave;
    closing = true;
    stopSession('closed');
    // Never resume a closed page from bfcache or claim on focus/thaw.
    addEventListener('pageshow', ev => { if (ev.persisted) panel('Сессия завершена. Откройте игру снова.'); });
    try {
      let snap = null;
      if (autosaveOnClose && game) snap = game.snapshot();
      const req = requestBody('close',snap);
      if (new Blob([JSON.stringify(req)]).size > 60000) req.p_save = null;
      const opts = postJSON(req);
      opts.keepalive = true;
      Object.assign(opts.headers,{apikey:SB_KEY, Authorization:'Bearer '+session.access_token});
      fetch(SB_URL + RPC_PATH + 'te_session',opts).catch(() => {});
    } catch (_) { /* сервер закроет право по истечении 90 с */ }
  }

  // ---- Окно входа ----
  let readyResolve;
  const ready = new Promise(res => { readyResolve = res; });
  let overlay = null;
  const BOOT_LOGO = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l5 6.5h-2.6L18 14h-3l3.5 4.5h-13L9 14H6l3.6-4.5H7z"/><path d="M12 18.5V21"/></svg>';
  function busyCardHTML(text) {
    return '<div id="authBusy" class="cl-boot-card"><span class="cl-boot-logo">' + BOOT_LOGO + '</span><h2 class="cl-boot-title">Timber Empire</h2><span class="cl-boot-sub">Эпоха 1 · Гильдии и Ремесло</span>' +
      '<span id="authBusyText" class="cl-boot-text">' + esc(text) + '</span><span class="cl-boot-bar"></span>' +
      '<span class="cl-boot-btns"><button id="authRetry" class="btn btn-secondary btn-sm" type="button" hidden>' + ico('refresh') + '<span>Повторить</span></button>' +
      '<button id="authOut" class="btn btn-ghost btn-sm" type="button" hidden>' + ico('logout') + '<span>Выйти</span></button></span></div>';
  }
  // Экран загрузки #authOverlay уже есть в index.html (виден с первого кадра) — переиспользуем его, без пересоздания
  function buildLogin() {
    overlay = document.getElementById('authOverlay');
    if (!overlay) { overlay = el('<div id="authOverlay" class="cl-overlay cl-boot"></div>'); document.body.insertBefore(overlay, document.body.firstChild); }
    const cur = overlay.querySelector('#authBusyText');
    const formHTML = '<form id="authForm" class="cl-auth paper" autocomplete="on" novalidate hidden>' +
      '<header class="cl-auth-head"><span class="cl-auth-logo">' + BOOT_LOGO + '</span><div><h2>Timber Empire</h2><span>Вход в тестовую сборку</span></div></header>' +
      '<label class="cl-field"><span>Логин</span><input id="authLogin" name="username" autocomplete="username" spellcheck="false" autocapitalize="off"></label>' +
      '<label class="cl-field"><span>Пароль</span><input id="authPass" name="password" type="password" autocomplete="current-password"></label>' +
      '<div id="authErr" class="cl-err" role="alert"></div>' +
      '<button id="authSubmit" class="btn btn-primary cl-auth-btn" type="submit">' + ico('login') + '<span>Войти</span></button>' +
      '<p class="cl-auth-note">Прогресс сохраняется в облаке и привязан к аккаунту.</p>' +
      '</form>';
    overlay.insertAdjacentHTML('afterbegin', formHTML);
    const old = overlay.querySelector('#authBusy');
    const fresh = el(busyCardHTML(cur ? cur.textContent : 'Загрузка игры…'));
    if (old) old.replaceWith(fresh); else overlay.appendChild(fresh);
    stopMapEvents(overlay);
    const form = overlay.querySelector('#authForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const login = overlay.querySelector('#authLogin').value, pass = overlay.querySelector('#authPass').value;
      const errEl = overlay.querySelector('#authErr'), btn = overlay.querySelector('#authSubmit');
      errEl.textContent = '';
      if (!login.trim() || !pass) { errEl.textContent = 'Введите логин и пароль.'; return; }
      btn.disabled = true;
      try {
        const s = await authPost('password', { email: loginToEmail(login), password: pass });
        writeSession(s, true);
        overlay.querySelector('#authPass').value = '';
        await afterLogin();
      } catch (err) {
        if (err.status === 400 || err.status === 401 || err.code === 'invalid_credentials') errEl.textContent = 'Неверный логин или пароль.';
        else if (err instanceof TypeError) errEl.textContent = 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
        else if (err.status === 429) errEl.textContent = 'Слишком много попыток. Подождите минуту.';
        else errEl.textContent = 'Не удалось войти. ' + playerHelp('login', err);
      } finally { btn.disabled = false; }
    });
    overlay.querySelector('#authRetry').addEventListener('click', () => afterLogin());
    overlay.querySelector('#authOut').addEventListener('click', () => { writeSession(null); location.reload(); });
  }
  function showForm() {
    overlay.querySelector('#authForm').hidden = false;
    overlay.querySelector('#authBusy').hidden = true;
    setTimeout(() => { const i = overlay.querySelector('#authLogin'); if (i) i.focus(); }, 30);
  }
  function showBusy(text, failed) {
    overlay.querySelector('#authForm').hidden = true;
    const b = overlay.querySelector('#authBusy');
    b.hidden = false; b.classList.toggle('is-failed', !!failed);
    const bar = b.querySelector('.cl-boot-bar'); if (bar) bar.hidden = !!failed;
    overlay.querySelector('#authBusyText').textContent = text;
    overlay.querySelector('#authRetry').hidden = !failed;
    overlay.querySelector('#authOut').hidden = !failed;
  }
  async function afterLogin() {
    showBusy('Загружаем сохранение «' + session.username + '»…');
    try {
      if (!await acquire()) return;
    } catch (e) {
      if (e.status === 401 || e.status === 403) { writeSession(null); showForm(); overlay.querySelector('#authErr').textContent = 'Сессия истекла. Войдите снова.'; return; }
      showBusy('Не удалось загрузить сохранение. ' + playerHelp('load', e), true);
      return;   // без загрузки игру не стартуем, чтобы не затереть облачный прогресс новой партией
    }
    applyRoleGating();
    showBusy('Загрузка мира…');
    buildDock();
    readyResolve();   // main.js строит мир; экран загрузки убирает attach() после первого кадра
  }

  // ---- Права: «Пропустить шаг» и панель администратора только у Admin ----
  function applyRoleGating() {
    document.body.classList.toggle('cl-admin', isAdmin());
    if (!isAdmin()) document.querySelectorAll('#qDebug, .btn-debug').forEach(n => n.remove());
    else document.querySelectorAll('#qDebug').forEach(n => { n.hidden = false; });
  }

  // ---- Панель аккаунта в интерфейсе ----
  let dock = null;
  function buildDock() {
    dock = el('<div id="cloudDock" class="wood">' +
      '<div class="cl-user" title="Аккаунт: ' + esc(session.username) + (isAdmin() ? ' (администратор)' : '') + '">' + ico('user') + '<span class="cl-uname">' + esc(session.username) + '</span></div>' +
      '<button id="cloudStatus" class="btn btn-icon cl-dbtn" title="Облачное сохранение">' + ico('cloud') + '</button>' +
      '<button id="feedbackBtn" class="btn btn-icon cl-dbtn" title="Жалобы и предложения">' + ico('message') + '</button>' +
      (canFastForward() ? '<button id="ffBtn" class="btn btn-icon cl-dbtn cl-ff" type="button" title="Перемотка ×10">×1</button>' : '') +
      (!isAdmin() ? '<button id="chatBtn" class="btn btn-icon cl-dbtn" title="Ответы на обращения" hidden>' + ico('chat') + '<b id="chatBadge" class="cl-badge" hidden>0</b></button>' : '') +
      (isAdmin() ? '<button id="adminBtn" class="btn btn-icon cl-dbtn" title="Панель администратора">' + ico('shield') + '<b id="adminBadge" class="cl-badge" hidden>0</b></button>' : '') +
      '<button id="logoutBtn" class="btn btn-icon cl-dbtn" title="Выйти (прогресс сохранится)">' + ico('logout') + '</button>' +
      '</div>');
    document.body.appendChild(dock);
    stopMapEvents(dock);
    dock.querySelector('#cloudStatus').addEventListener('click', () => saveNow());
    dock.querySelector('#feedbackBtn').addEventListener('click', openFeedback);
    const ffBtn = dock.querySelector('#ffBtn');
    if (ffBtn) ffBtn.addEventListener('click', () => {
      const g = window.TE && TE.game;
      if (!g || !g.setSimScale) return;
      const next = g.setSimScale(g.simScale && g.simScale() === 10 ? 1 : 10);
      const on = next === 10;
      ffBtn.textContent = on ? '×10' : '×1';
      ffBtn.classList.toggle('is-on', on);
      ffBtn.title = on ? 'Идёт перемотка ×10. Нажми ещё раз — обычная скорость' : 'Перемотка ×10';
    });
    dock.querySelector('#logoutBtn').addEventListener('click', logout);
    if (isAdmin()) dock.querySelector('#adminBtn').addEventListener('click', () => openAdmin('res'));
    else dock.querySelector('#chatBtn').addEventListener('click', openPlayerChat);
    placeDock();
    addEventListener('resize', placeDock);
    setCloudStatus('idle');
    buildResetDock();
  }

  // ---- Сброс прогресса (кнопка слева снизу, подтверждение + пароль аккаунта) ----
  let resetDock = null;
  function buildResetDock() {
    resetDock = el('<div id="resetDock" class="wood"><button id="resetBtn" class="btn btn-icon cl-dbtn" type="button" title="Сбросить прогресс" aria-label="Сбросить прогресс">' + ico('reset') + '</button></div>');
    document.body.appendChild(resetDock);
    stopMapEvents(resetDock);
    resetDock.querySelector('#resetBtn').addEventListener('click', openReset);
    const later = () => { placeReset(); setTimeout(placeReset, 220); setTimeout(placeReset, 460); };   // панель «Магазина» сворачивается с анимацией .38 с
    addEventListener('resize', later);
    const watch = (id, attrs) => { const n = document.getElementById(id); if (n) new MutationObserver(later).observe(n, { attributes: true, attributeFilter: attrs }); return n; };
    watch('panel', ['class', 'hidden', 'style']); watch('infoCard', ['hidden', 'class']); watch('zoomCtl', ['class', 'style']);
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => placeReset()); ['panel', 'infoCard', 'cloudDock'].forEach(id => { const n = document.getElementById(id); if (n) ro.observe(n); }); }
    later();
  }
  // Слева снизу; если развёрнута нижняя панель — над ней; если под панелью аккаунта нет места (низкие экраны) — справа от её низа, не заходя на карточку здания
  function placeReset() {
    if (!resetDock) return;
    const GAP = 8, H = innerHeight;
    const me = resetDock.getBoundingClientRect(), h = me.height || 62, w = me.width || 64;
    const panel = document.getElementById('panel');
    const pr = panel && !panel.classList.contains('is-collapsed') && getComputedStyle(panel).display !== 'none' ? panel.getBoundingClientRect() : null;
    const floor = pr && pr.height && pr.top < H ? pr.top - GAP : H - 10.5;   // нижняя граница кнопки
    let left = 10.5, top = floor - h;
    const dr = dock ? dock.getBoundingClientRect() : null;
    if (dr && dr.height && top < dr.bottom + GAP) {
      left = dr.right + GAP; top = Math.min(dr.bottom - h, floor - h);
      const ic = document.getElementById('infoCard');
      if (ic && !ic.hidden) {
        const r = ic.getBoundingClientRect();
        if (r.width && r.left < left + w && r.right > left && r.top < top + h && r.bottom > top) left = r.right + GAP;
      }
    }
    resetDock.style.left = Math.round(left * 2) / 2 + 'px';
    resetDock.style.top = Math.round(top) + 'px';
    resetDock.style.bottom = 'auto';
  }
  function openReset() {
    if (!active()) return;
    const u = session.username;
    const m = openModal('resetModal', 'Сброс прогресса', 'warn',
      '<form id="rsForm" class="cl-form" novalidate autocomplete="on">' +
      '<div class="cl-rs-warn">' + ico('reset') + '<p>Весь игровой прогресс аккаунта <b>' + esc(u) + '</b> (здания, ресурсы, обучение и облачное сохранение) будет удалён без возможности восстановления. Ваши обращения и переписка с администратором сохранятся.</p></div>' +
      '<input type="text" name="username" autocomplete="username" value="' + esc(u) + '" hidden readonly>' +
      '<label class="cl-check"><input id="rsConfirm" type="checkbox"><span>Подтверждаю полный сброс прогресса</span></label>' +
      '<label class="cl-field"><span>Пароль</span><input id="rsPass" name="password" type="password" autocomplete="current-password" placeholder="Пароль от аккаунта" required></label>' +
      '<div id="rsErr" class="cl-err" role="alert"></div>' +
      '<footer class="cl-mfoot"><span class="cl-ctx">После сброса игра начнётся заново с первого шага.</span>' +
      '<button type="button" class="btn btn-ghost btn-sm cl-ghost" data-close>Отмена</button>' +
      '<button id="rsSubmit" type="submit" class="btn btn-danger btn-sm" disabled>' + ico('reset') + '<span>Сбросить прогресс</span></button></footer>' +
      '</form>');
    const chk = m.querySelector('#rsConfirm'), pass = m.querySelector('#rsPass'), btn = m.querySelector('#rsSubmit'), err = m.querySelector('#rsErr');
    const label = btn.innerHTML;
    let busy = false;
    const sync = () => { btn.disabled = busy || !chk.checked || !pass.value; };
    chk.addEventListener('change', () => { err.textContent = ''; sync(); });
    pass.addEventListener('input', () => { err.textContent = ''; sync(); });
    const setBusy = (on, text) => {
      busy = on; m.dataset.locked = on ? '1' : '';
      chk.disabled = on; pass.disabled = on;
      m.querySelectorAll('[data-close]').forEach(b => { b.disabled = on; });
      btn.innerHTML = on ? ico('spin') + '<span>' + esc(text) + '</span>' : label;
      sync();
    };
    m.querySelector('#rsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy || resetting) return;
      if (!chk.checked) { err.textContent = 'Отметьте подтверждение сброса.'; return; }
      if (!pass.value) { err.textContent = 'Введите пароль от аккаунта.'; pass.focus(); return; }
      err.textContent = '';
      setBusy(true, 'Проверяем пароль…');
      const res = await resetProgress(pass.value, (t) => setBusy(true, t));
      if (res !== true) {
        setBusy(false);
        err.textContent = res;
        if (res === 'Неверный пароль') { pass.value = ''; sync(); pass.focus(); }
      }
    });
    setTimeout(() => pass.focus(), 30);
  }
  // true — сохранение удалено и страница перезагружается; иначе текст ошибки (ничего не сброшено)
  async function resetProgress(password, onStage) {
    if (!active()) return 'Сессия неактивна.';
    const uid = session.user.id;
    const email = (session.user.email || (session.username.toLowerCase() + EMAIL_DOMAIN)).toLowerCase();
    // 1) пароль — напрямую в Supabase Auth; неверный пароль ничего не трогает
    let fresh;
    try {
      fresh = await authPost('password', { email, password });
    } catch (e) {
      if (e.status === 400 || e.status === 401 || e.code === 'invalid_credentials') return 'Неверный пароль';
      if (e instanceof TypeError) return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
      if (e.status === 429) return 'Слишком много попыток. Подождите минуту.';
      return 'Не удалось проверить пароль. ' + playerHelp('password', e);
    }
    if (!fresh || !fresh.user || fresh.user.id !== uid) return 'Неверный пароль';
    if (!active()) return 'Сессия неактивна.';
    resetting = true;
    saveAgain = false;
    if (saving) await saving;
    onStage && onStage('Сбрасываем прогресс…');
    try {
      // Both a fresh password login and the current fence are required. The
      // server deletes the save and closes this exact lease atomically.
      await leaseRPC('reset', null, fresh);
    } catch (e) {
      resetting = false;
      revalidate(); // a lost response might mean the reset already committed
      return 'Не удалось подтвердить сброс. ' + playerHelp('reset', e);
    }
    if (ended) return 'Сессия завершена.';
    writeSession(fresh);
    stopSession('closed');
    onStage && onStage('Начинаем заново…');
    try { sessionStorage.setItem('te_reset_done', '1'); } catch (e) { /* без тоста */ }
    location.reload();
    return true;
  }
  function placeDock() {
    if (!dock) return;
    const z = document.getElementById('zoomCtl');
    const rc = z ? z.getBoundingClientRect() : null;
    dock.style.top = Math.round(rc && rc.height ? rc.bottom + 8 : 240) + 'px';
  }
  function setCloudStatus(kind, msg) {
    const b = dock && dock.querySelector('#cloudStatus');
    if (!b) return;
    const t = lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    const map = {
      idle: ['cloud', 'Облачное сохранение'],
      ok: ['cloudOk', 'Сохранено в облаке' + (t ? ' в ' + t : '') + '. Нажмите, чтобы сохранить сейчас'],
      sync: ['cloudSync', 'Сохраняем в облако…'],
      error: ['cloudOff', 'Не удалось сохранить в облако' + (msg ? ': ' + msg : '') + '. Нажмите, чтобы повторить'],
      off: ['cloudOff', msg || 'Автосохранение выключено'],
    }[kind] || ['cloud', ''];
    b.innerHTML = ico(map[0]);
    b.title = map[1];
    b.dataset.state = kind;
  }
  async function logout() {
    if (!active()) return;
    if (game) game.flushElapsed?.();
    closing = true;
    try {
      await leaseRPC('close', game && autosave ? game.snapshot() : null);
    } catch (e) {
      closing = false;
      if (!ended) { setCloudStatus('error',playerHelp('save',e)); unavailable(); }
      return;
    }
    if (ended) return;
    stopSession('closed');
    const current = readSession();
    if (!current || current.access_token === session.access_token) {
      try {
        await fetch(SB_URL + '/auth/v1/logout?scope=local', {method:'POST', signal:AbortSignal.timeout(4000),
          headers:{apikey:SB_KEY,Authorization:'Bearer '+session.access_token}});
      } catch (_) { /* explicit game close already succeeded */ }
    }
    writeSession(null);
    if (readSession()) panel('Вы вышли из игры. Откройте игру снова.');
    else location.reload();
  }

  // ---- Подключение к игре (вызывает main.js) ----
  function hideOverlay() {
    if (!overlay) return;
    const o = overlay; overlay = null;
    o.classList.add('is-hiding');
    setTimeout(() => o.remove(), 400);
  }
  async function attach(g) {
    game = g;
    // Loading a large map can outlast the verification window. Never let
    // temporary loss of connectivity turn an existing save into a new game.
    while (!ended && !active()) {
      ping();
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (ended) { game.stopLoop(); return; }
    // экран загрузки — до первого нарисованного кадра (main.js запускает цикл сразу после attach)
    requestAnimationFrame(() => requestAnimationFrame(hideOverlay));
    let restoredOk = true;
    if (pendingSave !== null) {
      try {
        restoredOk = !!(pendingSave && pendingSave.state && pendingSave.quests &&
          pendingSave.fog && Array.isArray(pendingSave.fog.owned) && Array.isArray(pendingSave.tiles) &&
          Array.isArray(pendingSave.workers) && game.restore(pendingSave));
      } catch (e) { console.error('[cloud] восстановление не удалось:', e); restoredOk = false; }
      if (!restoredOk) {
        if (game.showToast) game.showToast('Облачное сохранение не загрузилось', 'error', 'Автосохранение выключено, чтобы не затереть прогресс. Сообщите через «Жалобы и предложения».');
        setCloudStatus('off', 'Сохранение не загрузилось — автосохранение выключено, облачный прогресс не тронут');
        return;
      }
      lastSavedAt = Number.isFinite(pendingSave.savedAt) ? pendingSave.savedAt : 0;
      setCloudStatus('ok');
    }
    pendingSave = null;
    autosave = true;
    try { if (sessionStorage.getItem('te_reset_done')) { sessionStorage.removeItem('te_reset_done'); if (game.showToast) game.showToast('Прогресс сброшен', 'success', 'Начата новая игра.'); } } catch (e) { /* без тоста */ }
    try { const s0 = game.snapshot(); lastSig = sigOf(s0); lastStep = s0.step; } catch (e) { /* первый тик посчитает */ }
    if (!lastSavedAt) { dirty = true; firstDirtyAt = Date.now() - 12000; }   // новая партия — первое сохранение через пару секунд
    saveTimer = setInterval(autosaveTick, 1500);
    if (isAdmin()) { refreshNewCount(); pollTimer = setInterval(refreshNewCount, 20000); }
    else { pollChat(); pollTimer = setInterval(pollChat, 15000); }
  }

  // ---- Общие модальные окна ----
  function openModal(id, title, iconName, bodyHTML, wide) {
    closeModal(id);
    const m = el('<div id="' + id + '" class="cl-overlay cl-modal-wrap">' +
      '<section class="cl-modal paper' + (wide ? ' is-wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<header class="cl-mhead">' + ico(iconName) + '<h3>' + esc(title) + '</h3><button class="btn btn-icon cl-x" data-close title="Закрыть (Esc)">' + ico('close') + '</button></header>' +
      '<div class="cl-mbody">' + bodyHTML + '</div></section></div>');
    document.body.appendChild(m);
    stopMapEvents(m);
    m.addEventListener('click', e => { if (e.target === m || (e.target.closest && e.target.closest('[data-close]'))) closeModal(id); });
    return m;
  }
  const modalHooks = {};
  function closeModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (m.dataset.locked === '1') return;   // идёт сброс прогресса — окно не закрывается
    m.remove();
    if (modalHooks[id]) { modalHooks[id](); delete modalHooks[id]; }
  }
  addEventListener('keydown', e => {   // Esc вне полей ввода тоже закрывает верхнее окно
    if (e.key !== 'Escape') return;
    const lb = document.getElementById('clLightbox');
    if (lb) { lb.remove(); return; }
    const top = [...document.querySelectorAll('.cl-modal-wrap')].pop();
    if (top) closeModal(top.id);
  }, true);

  // ---- «Жалобы и предложения» ----
  function gameContext() {
    const g = game || TE.game, st = g && g.state;
    if (!st) return null;
    const q = TE.QUESTS && g.quests ? TE.QUESTS[g.quests.i] : null;
    const res = {}; RES_KEYS.forEach(k => { if (typeof st[k] === 'number') res[k] = Math.round(st[k] * 100) / 100; });
    const blds = {}; (g.map && g.map.buildings || []).forEach(b => { if (!b.def || !b.def.isRoad) blds[b.type] = (blds[b.type] || 0) + 1; });
    return {
      era: st.era || 1, step: g.quests ? g.quests.i + 1 : null, stepId: q ? q.id : 'done', stepTitle: q ? q.title : '',
      resources: res, storageCap: st.storageCap, workersTotal: st.workersTotal, buildings: blds,
      url: location.origin + location.pathname, userAgent: navigator.userAgent, viewport: innerWidth + 'x' + innerHeight, clientTime: new Date().toISOString(),
    };
  }
  function guessType(name) {
    const ext = (String(name).split('.').pop() || '').toLowerCase();
    return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
      txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', pdf: 'application/pdf' })[ext] || '';
  }
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + '-' + p(d.getMinutes()) + '-' + p(d.getSeconds()); };
  const fmtSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ';
  function openFeedback() {
    if (!active()) return;
    const files = [];
    const m = openModal('feedbackModal', 'Жалобы и предложения', 'message',
      '<form id="fbForm" class="cl-form" novalidate>' +
      '<label class="cl-field"><span>Заголовок</span><input id="fbTitle" maxlength="160" placeholder="Коротко: что случилось или что предложить"></label>' +
      '<label class="cl-field"><span>Описание</span><textarea id="fbDesc" rows="6" maxlength="8000" placeholder="Подробно: что делали, что ожидали, что произошло"></textarea></label>' +
      '<div class="cl-field"><span>Вложения</span>' +
      '<div id="fbDrop" class="cl-drop" tabindex="0">' + ico('clip') + '<div><b>Выбрать файлы</b> или перетащить сюда<br><small>Скриншот из буфера — Ctrl+V. Изображения, текст, PDF, JSON до 10 МБ.</small></div>' +
      '<input id="fbFiles" type="file" multiple hidden accept="image/*,text/*,.log,.txt,.md,.csv,.json,.pdf,application/pdf,application/json"></div>' +
      '<div id="fbChips" class="cl-chips"></div></div>' +
      '<div id="fbErr" class="cl-err" role="alert"></div>' +
      '<footer class="cl-mfoot"><span class="cl-ctx">К обращению приложим шаг обучения и ресурсы.</span>' +
      '<button type="button" class="btn btn-ghost btn-sm cl-ghost" data-close>Отмена</button>' +
      '<button id="fbSend" type="submit" class="btn btn-primary btn-sm">' + ico('send') + '<span>Отправить</span></button></footer>' +
      '</form>');
    const chips = m.querySelector('#fbChips'), err = m.querySelector('#fbErr'), input = m.querySelector('#fbFiles'), drop = m.querySelector('#fbDrop');
    function render() {
      chips.innerHTML = files.map((f, i) => '<div class="cl-chip" title="' + esc(f.name) + ' · ' + fmtSize(f.blob.size) + '">' +
        (f.url ? '<img src="' + f.url + '" alt="">' : ico('file')) + '<span>' + esc(f.name) + '</span>' +
        '<button type="button" class="cl-chip-x" data-rm="' + i + '" title="Убрать">' + ico('close') + '</button></div>').join('');
    }
    function add(blob, name) {
      const type = blob.type || guessType(name);
      if (files.length >= MAX_FILES) { err.textContent = 'Не больше ' + MAX_FILES + ' вложений.'; return; }
      if (blob.size > MAX_FILE) { err.textContent = '«' + name + '» больше 10 МБ.'; return; }
      if (!ALLOWED_RE.test(type)) { err.textContent = '«' + name + '»: такой тип файла не принимается (нужны изображения, текст, PDF или JSON).'; return; }
      err.textContent = '';
      files.push({ blob, name, type, url: /^image\//.test(type) ? URL.createObjectURL(blob) : '' });
      render();
    }
    chips.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('[data-rm]');
      if (!b) return;
      const f = files.splice(+b.dataset.rm, 1)[0];
      if (f && f.url) URL.revokeObjectURL(f.url);
      render();
    });
    drop.addEventListener('click', () => input.click());
    drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', () => { [...input.files].forEach(f => add(f, f.name)); input.value = ''; });
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('is-over'); [...(e.dataTransfer.files || [])].forEach(f => add(f, f.name)); });
    const onPaste = (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      let n = 0;
      for (const it of items) {
        if (it.kind === 'file' && /^image\//.test(it.type)) {
          const blob = it.getAsFile();
          if (blob) { n++; add(blob, 'screenshot_' + stamp() + (n > 1 ? '_' + n : '') + '.png'); }
        }
      }
      if (n) e.preventDefault();
    };
    document.addEventListener('paste', onPaste);
    modalHooks.feedbackModal = () => { document.removeEventListener('paste', onPaste); files.forEach(f => f.url && URL.revokeObjectURL(f.url)); };
    m.querySelector('#fbForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = m.querySelector('#fbTitle').value.trim(), desc = m.querySelector('#fbDesc').value.trim();
      if (!title) { err.textContent = 'Заполните заголовок.'; m.querySelector('#fbTitle').focus(); return; }
      if (!desc) { err.textContent = 'Заполните описание.'; m.querySelector('#fbDesc').focus(); return; }
      const btn = m.querySelector('#fbSend');
      btn.disabled = true; err.textContent = '';
      const sendLabel = btn.innerHTML;
      try {
        const atts = [];
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          btn.innerHTML = ico('spin') + '<span>Загрузка ' + (i + 1) + ' из ' + files.length + '…</span>';
          const safe = f.name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(-80) || 'file';
          const path = session.user.id + '/' + Date.now() + '_' + i + '_' + safe;
          await api('/storage/v1/object/' + BUCKET + '/' + path.split('/').map(encodeURIComponent).join('/'), {
            method: 'POST', headers: { 'Content-Type': f.type, 'x-upsert': 'false', 'cache-control': '3600' }, body: f.blob,
          });
          atts.push({ path, name: f.name, type: f.type, size: f.blob.size });
        }
        btn.innerHTML = ico('spin') + '<span>Отправка…</span>';
        await api('/rest/v1/feedback_reports', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ user_id: session.user.id, username: session.username, title, description: desc, attachments: atts, game_context: gameContext() }),
        });
        closeModal('feedbackModal');
        const g = game || TE.game;
        if (g && g.showToast) g.showToast('Обращение отправлено', 'success', 'Спасибо за помощь гильдии!');
        if (isAdmin()) refreshNewCount();
      } catch (ex) {
        err.textContent = 'Обращение не отправлено. ' + playerHelp('report', ex);
        btn.innerHTML = sendLabel; btn.disabled = false;
      }
    });
    setTimeout(() => m.querySelector('#fbTitle').focus(), 30);
  }

  // ---- Панель администратора ----
  let newCount = 0;
  async function refreshNewCount() {
    if (!isAdmin()) return;
    try {
      const H = { headers: { Accept: 'application/json' } };
      const [r1, r2] = await Promise.all([
        api('/rest/v1/feedback_reports?select=id&status=eq.new', H),
        api('/rest/v1/feedback_messages?select=id&sender_role=eq.tester&read_by_admin=eq.false', H),
      ]);
      newCount = (await r1.json()).length + (await r2.json()).length;
      const b = document.getElementById('adminBadge');
      if (b) { b.textContent = newCount > 99 ? '99+' : String(newCount); b.hidden = !newCount; b.title = 'Новые обращения и ответы игроков'; }
      const tb = document.getElementById('admTabBadge');
      if (tb) { tb.textContent = String(newCount); tb.hidden = !newCount; }
    } catch (e) { /* бейдж обновится позже */ }
  }
  function openAdmin(tab) {
    if (!active() || !isAdmin()) return;
    const m = openModal('adminModal', 'Панель администратора', 'shield',
      '<nav class="cl-tabs"><button class="cl-tab" data-tab="res">' + ico('box') + '<span>Ресурсы</span></button>' +
      '<button class="cl-tab" data-tab="fb">' + ico('inbox') + '<span>Обращения</span><b id="admTabBadge" class="cl-badge" hidden>0</b></button></nav>' +
      '<div id="admBody" class="cl-admbody"></div>', true);
    m.querySelectorAll('.cl-tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
    function showTab(t) {
      m.querySelectorAll('.cl-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === t));
      if (t === 'res') renderResources(m.querySelector('#admBody')); else renderReports(m.querySelector('#admBody'));
    }
    showTab(tab || 'res');
    refreshNewCount();
    const iv = setInterval(() => { if (!document.getElementById('adminModal')) return clearInterval(iv); const body = m.querySelector('#admBody'); if (body && body.dataset.view === 'res') updateResValues(body); }, 700);
  }
  function resName(k) { return (TE.UI && TE.UI.RES && TE.UI.RES[k] && TE.UI.RES[k].name) || k; }
  function renderResources(body) {
    body.dataset.view = 'res';
    const st = game && game.state;
    if (!st) { body.innerHTML = '<p class="cl-empty">Игра ещё загружается…</p>'; return; }
    const q = TE.QUESTS[game.quests.i];
    body.innerHTML = '<div class="cl-res-top"><div><b>Шаг обучения:</b> ' + (q ? (game.quests.i + 1) + ' из ' + TE.QUESTS.length + ' · ' + esc(String(q.title).replace(/^Шаг\s*\d+\s*:\s*/, '')) : 'обучение пройдено') +
      ' · <b>Эпоха:</b> ' + (st.era || 1) + ' · <b>Склад:</b> ' + (st.storageCap || 0) + '</div>' +
      '<button id="admSkip" class="btn btn-secondary btn-sm"' + (q ? '' : ' disabled') + '>' + ico('skip') + '<span>Пропустить шаг</span></button></div>' +
      '<div class="cl-res-list">' + RES_KEYS.map(k => '<div class="cl-res-row" data-k="' + k + '">' +
        '<span class="cl-res-name">' + (TE.icon ? TE.icon(k) : '') + '<span>' + esc(resName(k)) + '</span></span>' +
        '<b class="cl-res-val" data-val="' + k + '">' + Math.floor(st[k] || 0) + '</b>' +
        '<span class="cl-res-btns">' + [10, 50, 250].map(n => '<button class="btn btn-secondary btn-sm" data-add="' + n + '">+' + n + '</button>').join('') +
        '<input type="number" class="cl-num" min="-100000" max="100000" step="1" placeholder="кол-во">' +
        '<button class="btn btn-primary btn-sm" data-give>Выдать</button></span></div>').join('') + '</div>' +
      '<p class="cl-note">Выдача мгновенно меняет ресурсы партии Admin и сохраняется в облако. Лимит склада не проверяется.</p>';
    body.querySelector('#admSkip').addEventListener('click', () => {
      if (game && game.debugCompleteStep) { game.debugCompleteStep(); setTimeout(() => { renderResources(body); saveNow(); }, 150); }
    });
    body.querySelectorAll('.cl-res-row').forEach(row => {
      const k = row.dataset.k;
      const give = (n) => {
        if (!active() || !isAdmin() || !Number.isFinite(n) || !n) return;
        game.state[k] = Math.max(0, (game.state[k] || 0) + n);
        if (game.renderUI) game.renderUI();
        updateResValues(body);
        if (game.showToast) game.showToast('Выдано: ' + (n > 0 ? '+' : '') + n + ' ' + resName(k).toLowerCase(), 'reward', 'Панель администратора');
        dirty = true; saveNow();
      };
      row.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => give(+b.dataset.add)));
      const inp = row.querySelector('.cl-num');
      row.querySelector('[data-give]').addEventListener('click', () => { give(Math.round(+inp.value)); inp.value = ''; });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { give(Math.round(+inp.value)); inp.value = ''; } });
    });
  }
  function updateResValues(body) {
    if (!game || !game.state) return;
    body.querySelectorAll('[data-val]').forEach(n => { const v = String(Math.floor(game.state[n.dataset.val] || 0)); if (n.textContent !== v) n.textContent = v; });
  }
  function reportFiles(row) {
    if (!row.user_id || !Array.isArray(row.attachments)) return [];
    return row.attachments.filter(a => typeof a?.path === 'string' &&
      a.path.startsWith(row.user_id + '/') && /^\d+_\d+_[A-Za-z0-9._-]+$/.test(a.path.slice(row.user_id.length + 1)));
  }
  async function renderReports(body) {
    if (!active() || !isAdmin()) return;
    body.dataset.view = 'fb';
    body.innerHTML = '<div class="cl-fb-top"><span id="fbCount">Загрузка…</span><button id="fbRefresh" class="btn btn-secondary btn-sm">' + ico('refresh') + '<span>Обновить</span></button></div><div id="fbList" class="cl-fb-list"></div>';
    body.querySelector('#fbRefresh').addEventListener('click', () => renderReports(body));
    const list = body.querySelector('#fbList'), count = body.querySelector('#fbCount');
    let rows; const msgStat = {};
    try {
      const res = await api('/rest/v1/feedback_reports?select=*&order=created_at.desc', { headers: { Accept: 'application/json' } });
      rows = await res.json();
      const mres = await api('/rest/v1/feedback_messages?select=report_id,sender_role,read_by_admin', { headers: { Accept: 'application/json' } });
      (await mres.json()).forEach(m => { const c = msgStat[m.report_id] || (msgStat[m.report_id] = { n: 0, unread: 0 }); c.n++; if (m.sender_role === 'tester' && !m.read_by_admin) c.unread++; });
    } catch (e) { count.textContent = 'Не удалось загрузить обращения: ' + e.message; return; }
    const nNew = rows.filter(r => r.status === 'new').length;
    count.textContent = rows.length ? 'Всего: ' + rows.length + (nNew ? ' · новых: ' + nNew : '') : 'Обращений пока нет.';
    const paths = rows.flatMap(r => reportFiles(r).map(a => a.path));
    const signed = {};
    if (paths.length) {
      try {
        const res = await api('/storage/v1/object/sign/' + BUCKET, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 3600, paths }) });
        (await res.json()).forEach(s => {
          if (!s || s.error || !s.signedURL) return;
          signed[s.path] = SB_URL + (s.signedURL.startsWith('/storage/v1') ? '' : '/storage/v1') + s.signedURL;
        });
      } catch (e) { console.warn('[cloud] подписи вложений не получены:', e.message); }
    }
    list.innerHTML = rows.map(r => {
      const c = r.game_context || {};
      const when = new Date(r.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      const ctx = [c.era ? 'Эпоха ' + c.era : '', c.step ? 'шаг ' + c.step + (c.stepTitle ? ' «' + c.stepTitle + '»' : '') : '', c.viewport ? 'экран ' + c.viewport : ''].filter(Boolean).join(' · ');
      const resLine = c.resources ? Object.keys(c.resources).filter(k => c.resources[k]).map(k => esc(resName(k)) + ' ' + esc(c.resources[k])).join(', ') : '';
      const atts = reportFiles(r).map(a => {
        const u = signed[a.path];
        if (!u) return '<span class="cl-att is-missing" title="Файл недоступен">' + ico('file') + '<span>' + esc(a.name) + '</span></span>';
        if (/^image\//.test(a.type || '')) return '<button class="cl-att cl-thumb" data-full="' + esc(u) + '" title="' + esc(a.name) + ' — открыть"><img src="' + esc(u) + '" alt="' + esc(a.name) + '" loading="lazy"></button>';
        return '<a class="cl-att" href="' + esc(u) + '" target="_blank" rel="noopener" download="' + esc(a.name) + '">' + ico('file') + '<span>' + esc(a.name) + '</span></a>';
      }).join('');
      return '<article class="cl-fb is-' + esc(r.status) + '" data-id="' + esc(r.id) + '">' +
        '<header><b class="cl-fb-title">' + esc(r.title) + '</b>' +
        '<select class="cl-status" data-id="' + esc(r.id) + '">' + Object.keys(STATUS).map(s => '<option value="' + s + '"' + (r.status === s ? ' selected' : '') + '>' + STATUS[s] + '</option>').join('') + '</select></header>' +
        '<div class="cl-fb-meta">' + ico('user') + '<b>' + esc(r.username) + '</b><span>' + esc(when) + '</span>' + (ctx ? '<span>' + esc(ctx) + '</span>' : '') + '</div>' +
        '<p class="cl-fb-desc">' + esc(r.description) + '</p>' +
        (resLine ? '<div class="cl-fb-res">Ресурсы: ' + resLine + '</div>' : '') +
        (atts ? '<div class="cl-atts">' + atts + '</div>' : '') +
        '<div class="cl-fb-actions" data-id="' + esc(r.id) + '">' + chatBtnHTML(msgStat[r.id]) + '<span class="cl-del-box"><button class="btn btn-ghost btn-sm cl-ghost cl-del" data-del>' + ico('trash') + '<span>Удалить</span></button></span></div></article>';
    }).join('');
    list.querySelectorAll('.cl-status').forEach(sel => sel.addEventListener('change', async () => {
      sel.disabled = true;
      try {
        await api('/rest/v1/feedback_reports?id=eq.' + sel.dataset.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ status: sel.value }) });
        const art = sel.closest('.cl-fb'); art.className = 'cl-fb is-' + sel.value;
        refreshNewCount();
      } catch (e) { if (game && game.showToast) game.showToast('Статус не сохранён', 'error', e.message); }
      sel.disabled = false;
    }));
    const rowById = {}; rows.forEach(r => { rowById[r.id] = r; });
    list.querySelectorAll('.cl-fb-actions').forEach(box => {
      const id = box.dataset.id, row = rowById[id], delBox = box.querySelector('.cl-del-box');
      box.querySelector('[data-chat]').addEventListener('click', () => openAdminChat(row, () => renderReports(body)));
      const reset = () => { delBox.innerHTML = '<button class="btn btn-ghost btn-sm cl-ghost cl-del" data-del>' + ico('trash') + '<span>Удалить</span></button>'; bind(); };
      function bind() {
        delBox.querySelector('[data-del]').addEventListener('click', () => {
          delBox.innerHTML = '<span class="cl-confirm">Удалить вместе с перепиской и вложениями?</span><button class="btn btn-danger btn-sm" data-yes>Да</button><button class="btn btn-ghost btn-sm cl-ghost" data-no>Отмена</button>';
          delBox.querySelector('[data-no]').addEventListener('click', reset);
          delBox.querySelector('[data-yes]').addEventListener('click', async (ev) => {
            ev.target.disabled = true; ev.target.textContent = 'Удаляем…';
            try {
              const clean = await deleteReport(row);
              if (!active()) return;
              await renderReports(body); refreshNewCount();
              game?.showToast?.('Обращение удалено', clean ? 'success' : 'info',
                clean ? 'Вместе с перепиской и вложениями.' : 'Часть вложений могла остаться в хранилище.');
            }
            catch (e) { reset(); if (game && game.showToast) game.showToast('Не удалось удалить', 'error', e.message); }
          });
        });
      }
      bind();
    });
    list.querySelectorAll('.cl-thumb').forEach(b => b.addEventListener('click', () => {
      const lb = el('<div id="clLightbox" class="cl-lightbox" title="Закрыть"><img src="' + esc(b.dataset.full) + '" alt=""><button class="btn btn-icon cl-x">' + ico('close') + '</button></div>');
      lb.addEventListener('click', () => lb.remove());
      stopMapEvents(lb);
      document.body.appendChild(lb);
    }));
  }

  // ---- Удаление обращения (файлы из Storage + строка; сообщения удаляются каскадом) ----
  function chatBtnHTML(st) {
    st = st || { n: 0, unread: 0 };
    return '<button class="btn btn-secondary btn-sm cl-chatbtn" data-chat>' + ico('chat') + '<span>' + (st.n ? 'Чат' : 'Ответить') + '</span>' +
      (st.n ? '<b class="cl-cnt">' + st.n + '</b>' : '') + (st.unread ? '<b class="cl-badge cl-unread" title="Новые ответы игрока">' + st.unread + '</b>' : '') + '</button>';
  }
  async function deleteReport(row) {
    if (!active() || !isAdmin() || !row?.id) throw new Error('Недоступно');
    // Never remove files on a denied, stale, or ambiguous report deletion.
    const res = await api('/rest/v1/feedback_reports?id=eq.' + encodeURIComponent(row.id), {
      method: 'DELETE', headers: { Prefer: 'return=representation', Accept: 'application/json' }
    });
    const gone = await res.json();
    if (gone.length !== 1 || gone[0].id !== row.id) throw new Error('нет прав или обращение уже удалено');
    const removed = gone[0];
    if (removed.user_id !== row.user_id) return false;
    if (!removed.attachments) return true;
    const paths = reportFiles(removed).map(a => a.path);
    if (paths.length !== removed.attachments.length) return false;
    if (!paths.length) return true;
    try {
      const stored = await api('/storage/v1/object/' + BUCKET, { method: 'DELETE',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });
      return (await stored.json()).length === paths.length;
    } catch { return false; }
  }

  // ---- Диалог по обращению (админ ↔ автор) ----
  let chatKnown = null, chatReportIds = [];
  const fmtWhen = (iso) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  async function markRead(reportId) {
    const col = isAdmin() ? 'read_by_admin' : 'read_by_tester', other = isAdmin() ? 'tester' : 'admin';
    await api('/rest/v1/feedback_messages?report_id=eq.' + reportId + '&sender_role=eq.' + other + '&' + col + '=eq.false', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ [col]: true }) });
  }
  // threads: [{ id, title, description, author }]; selId — открытая ветка
  function openChat(threads, selId, title, onClose) {
    if (!active()) return;
    let cur = threads.find(t => t.id === selId) || threads[0], timer = null, lastKey = '', busy = false;
    const sel = threads.length > 1 ? '<label class="cl-field cl-chat-sel"><span>Обращение</span><select id="chSel" class="cl-status">' +
      threads.map(t => '<option value="' + esc(t.id) + '"' + (t.id === cur.id ? ' selected' : '') + '>' + esc(t.title) + '</option>').join('') + '</select></label>' : '';
    const m = openModal('chatModal', title, 'chat',
      '<div class="cl-chat">' + sel + '<div id="chSum" class="cl-chat-sum"></div><div id="chLog" class="cl-chat-log"></div>' +
      '<form id="chForm" class="cl-chat-form" novalidate><textarea id="chText" rows="2" maxlength="4000" placeholder="Напишите сообщение… (Enter — отправить, Shift+Enter — новая строка)"></textarea>' +
      '<button id="chSend" type="submit" class="btn btn-primary btn-sm">' + ico('send') + '<span>Отправить</span></button></form><div id="chErr" class="cl-err" role="alert"></div></div>');
    const log = m.querySelector('#chLog'), err = m.querySelector('#chErr'), txt = m.querySelector('#chText');
    function summary() {
      m.querySelector('#chSum').innerHTML = '<b>' + esc(cur.title) + '</b>' + (cur.author ? ' <span>· ' + esc(cur.author) + '</span>' : '') + '<p>' + esc(String(cur.description || '').slice(0, 400)) + '</p>';
    }
    async function load(force) {
      if (busy || !active() || !m.isConnected) return;
      const requested = cur.id;
      busy = true;
      try {
        const res = await api('/rest/v1/feedback_messages?select=*&report_id=eq.' + cur.id + '&order=created_at.asc', { headers: { Accept: 'application/json' } });
        const rows = await res.json();
        if (!active() || !m.isConnected || cur.id !== requested) return;
        const key = cur.id + ':' + rows.map(r => r.id + (isAdmin() ? r.read_by_tester : r.read_by_admin)).join(',');
        if (force || key !== lastKey) {
          const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60 || !lastKey;
          lastKey = key;
          log.innerHTML = rows.length ? rows.map(r => {
            const mine = r.sender_id === session.user.id;
            return '<div class="cl-msg ' + (mine ? 'is-mine' : 'is-their') + '"><div class="cl-msg-h"><b>' + esc(r.sender_role === 'admin' ? 'Администратор' : r.sender_username) + '</b><span>' + esc(fmtWhen(r.created_at)) + '</span></div><div class="cl-msg-b">' + esc(r.body) + '</div></div>';
          }).join('') : '<p class="cl-empty">' + (isAdmin() ? 'Сообщений пока нет. Напишите автору обращения.' : 'Сообщений пока нет.') + '</p>';
          if (atBottom) log.scrollTop = log.scrollHeight;
        }
        const other = isAdmin() ? 'tester' : 'admin', col = isAdmin() ? 'read_by_admin' : 'read_by_tester';
        if (rows.some(r => r.sender_role === other && !r[col])) { await markRead(cur.id); if (isAdmin()) refreshNewCount(); else pollChat(); }
      } catch (e) { err.textContent = 'Не удалось обновить переписку. ' + playerHelp('chat', e); }
      finally { busy = false; if (requested !== cur.id) load(true); }
    }
    const selEl = m.querySelector('#chSel');
    if (selEl) selEl.addEventListener('change', () => { cur = threads.find(t => t.id === selEl.value) || cur; lastKey = ''; log.replaceChildren(); summary(); load(true); });
    async function send() {
      const body = txt.value.trim();
      if (!body) return;
      const btn = m.querySelector('#chSend'); btn.disabled = true; err.textContent = '';
      try {
        await api('/rest/v1/feedback_messages', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ report_id: cur.id, sender_id: session.user.id, sender_username: session.username, sender_role: isAdmin() ? 'admin' : 'tester', body }) });
        txt.value = '';
        lastKey = ''; await load(true); log.scrollTop = log.scrollHeight;
      } catch (e) { err.textContent = 'Сообщение не отправлено. ' + playerHelp('chat', e); }
      btn.disabled = false; txt.focus();
    }
    m.querySelector('#chForm').addEventListener('submit', e => { e.preventDefault(); send(); });
    txt.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    summary(); load(true);
    timer = setInterval(() => load(false), 5000);
    modalHooks.chatModal = () => { clearInterval(timer); if (onClose && active()) onClose(); };
    setTimeout(() => txt.focus(), 40);
  }
  function openAdminChat(row, onClose) {
    openChat([{ id: row.id, title: row.title, description: row.description, author: row.username }], row.id, 'Диалог с ' + row.username + ' · ' + row.title, onClose);
  }
  async function openPlayerChat() {
    try {
      const ids = chatReportIds.length ? chatReportIds : [];
      if (!ids.length) return;
      const res = await api('/rest/v1/feedback_reports?select=id,title,description&id=in.(' + ids.join(',') + ')', { headers: { Accept: 'application/json' } });
      const byId = {}; (await res.json()).forEach(r => { byId[r.id] = r; });
      const threads = ids.filter(id => byId[id]).map(id => ({ id, title: byId[id].title, description: byId[id].description, author: '' }));
      if (threads.length) openChat(threads, threads[0].id, 'Ответы на обращения', pollChat);
    } catch (e) { if (game && game.showToast) game.showToast('Чат не открылся', 'error', playerHelp('chat', e)); }
  }
  // Игрок: ветки, где администратор уже писал. Кнопка в панели появляется только после первого сообщения администратора.
  async function pollChat() {
    if (!active() || isAdmin() || !session || !dock) return;
    try {
      const res = await api('/rest/v1/feedback_messages?select=id,report_id,read_by_tester&sender_role=eq.admin&order=created_at.desc', { headers: { Accept: 'application/json' } });
      const rows = await res.json();
      if (!active()) return;
      const ids = []; rows.forEach(r => { if (!ids.includes(r.report_id)) ids.push(r.report_id); });
      chatReportIds = ids;
      const unread = rows.filter(r => !r.read_by_tester).length;
      const btn = dock.querySelector('#chatBtn'), bd = dock.querySelector('#chatBadge');
      btn.hidden = !ids.length;
      bd.textContent = unread > 99 ? '99+' : String(unread); bd.hidden = !unread;
      btn.title = unread ? 'Ответы на обращения — новых сообщений: ' + unread : 'Ответы на обращения';
      const fresh = rows.filter(r => !r.read_by_tester && chatKnown && !chatKnown.has(r.id));
      if (fresh.length && game && game.showToast && !document.getElementById('chatModal')) game.showToast('Пришёл ответ на обращение', 'info', 'Откройте «Ответы на обращения» на панели слева.');
      chatKnown = new Set(rows.map(r => r.id));
    } catch (e) { /* повторим через 15 с */ }
  }

  // ---- Старт: восстановить сессию или показать окно входа ----
  function boot() {
    buildLogin();
    session = readSession();
    if (!session) { showForm(); return; }
    showBusy('Входим как «' + session.username + '»…');
    ensureFresh().then(afterLogin).catch(e => {
      if (e instanceof TypeError) { showBusy('Нет связи с сервером входа', true); return; }
      writeSession(null); showForm();
      overlay.querySelector('#authErr').textContent = 'Сессия истекла. Войдите снова.';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  return {
    ready, attach, active, permittedNow, keepalive: () => ping(), tick: autosaveTick, isAdmin, pollChat, saveNow: () => { dirty = true; return saveNow(); }, logout, openFeedback, openAdmin, openReset,
    get resetting() { return resetting; },
    get session() { return session ? { username: session.username, role: session.role, userId: session.user.id } : null; },
  };
})();
