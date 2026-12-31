// One presentation-only Web Audio graph. No game state, sim timers or game RNG.
// The relative URL manifest is separate so tests can also install in-memory probes.
window.TE = window.TE || {};
TE.audio = (function () {
  'use strict';
  const storageKey = 'te_audio_v1';
  const defaults = {master:45, music:35, sfx:55, ambience:50, muted:false};
  const channels = Object.keys(defaults);
  const loops = ['forest', 'river'];
  const cooldown = {axe:160, build:160, reward:300, click:80, quest:400, deny:330, upgrade:320};
  const cues = Object.keys(cooldown);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const valid = (key, value) => key === 'muted' ? typeof value === 'boolean' : Number.isFinite(value);
  const level = (key, value) => key === 'muted' ? value : clamp(Math.round(value), 0, 100);

  function read() {
    const result = {...defaults};
    try {
      const data = JSON.parse(localStorage.getItem(storageKey));
      for (const key of channels) {
        if (data && valid(key, data[key])) result[key] = level(key, data[key]);
      }
    } catch (_) { /* Browser storage is optional. */ }
    return result;
  }
  let prefs = read();
  function apply(next, persist) {
    if (channels.every(key => next[key] === prefs[key])) return;
    prefs = next;
    if (persist) {
      try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch (_) {}
    }
    sync();
    window.dispatchEvent(new CustomEvent('te-audio-change', {detail:{...prefs}}));
  }
  function set(key, value) {
    if (channels.includes(key) && valid(key, value)) apply({...prefs, [key]:level(key,value)}, true);
  }
  window.addEventListener('storage', e => {
    // Re-read the latest value so delayed events cannot undo a newer local change.
    if (e.key === storageKey || e.key === null) apply(read(), false);
  });

  let context, entrance, master, music, ambience, sfx;
  let entranceAt = null;
  let active = false, unlocked = false, away = false, focused = document.hasFocus();
  let bank = null, pauseTimer, suspended = false, hasCues = false;
  const running = new Map(), voices = new Set(), last = new Map(), sequence = new Map();
  const mix = {forest:0, river:0};
  let files = TE.audioFiles;
  const requested = new Set();
  const bus = key => key === 'music' ? 'music' : loops.includes(key) ? 'ambience' : 'sfx';
  function enabled() {
    return active && unlocked && focused && !away && !document.hidden && !prefs.muted &&
      prefs.master > 0 && ((prefs.music && bank?.music) || (prefs.ambience && (bank?.forest || bank?.river)) ||
        (prefs.sfx && hasCues) || (files && Object.keys(files).some(k => prefs[bus(k)] > 0)));
  }
  const audible = () => Boolean(enabled() && context?.state === 'running');
  function gain(output, value = 0) {
    const node = context.createGain();
    node.gain.value = value;
    node.connect(output);
    return node;
  }
  function fade(node, target, duration = 0.04) {
    const param = node.gain, now = context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else {
      const value = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(value, now);
    }
    param.linearRampToValueAtTime(target, now + duration);
  }
  // A new linear ramp after cancelAndHoldAtTime can momentarily reset a
  // playing river to zero in Chromium. Keep the river on one automation type
  // from launch through resume. Each target starts at the actual sample-clock
  // gain, including during a quick reversal or a long frame.
  function setBed(name, volume, duration) {
    if (name === 'river') volume.gain.setTargetAtTime(mix.river, context.currentTime, .1);
    else fade(volume, mix[name], duration);
  }
  function open() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    try {
      context = new Audio();
      // Control rare coincident transients, e.g. a quest completing on an axe strike.
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 5;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      limiter.connect(context.destination);
      // The entrance envelope belongs to the entire audible mix. Neither
      // slider automation nor a focus change can overwrite its silence.
      entrance = gain(limiter);
      master = gain(entrance);
      music = gain(master, prefs.music / 100);
      ambience = gain(master, prefs.ambience / 100);
      sfx = gain(master, prefs.sfx / 100);
      return true;
    } catch (_) {
      if (context) context.close().catch(() => {});
      context = null;
      return false;
    }
  }
  function scene({forest, river}) {
    for (const name of ['forest','river']) {
      const value = name === 'river' ? river : forest;
      if (!Number.isFinite(value)) continue;
      const next = name === 'river' ? clamp(value, 0, 1) : Math.round(clamp(value, 0, 1) * 1000) / 1000;
      if (mix[name] === next) continue;
      mix[name] = next;
      if (running.has(name) && enabled()) setBed(name, running.get(name).volume, 0.18);
    }
  }
  // Keep only compressed music between plays. Decode a single track during
  // its gap. Ambient buffers and short effects stay ready for the session.
  async function load(key, paths, manifest) {
    requested.add(key);
    const pending = paths.map(async path => {
      try {
        const response = await fetch(path, {credentials:'omit', mode:'same-origin'});
        if (!response.ok) return null;
        const bytes = await response.arrayBuffer();
        return key === 'music' ? bytes : await context.decodeAudioData(bytes);
      } catch (_) { return null; } // A missing or unsupported file must not block gameplay.
    });
    // Shuffle promises, not download completion order. The first selection
    // can decode without waiting for either of the other two recordings.
    if (key === 'music') {
      bank ??= Object.create(null);
      bank.music = pending;
      return;
    }
    const samples = await Promise.all(pending);
    if (manifest !== files) return;
    const valid = samples.filter(Boolean);
    if (!valid.length) return;
    bank ??= Object.create(null);
    bank[key] = valid;
    if (bus(key) === 'sfx') hasCues = true;
    startLoops();
  }

  const draw = () => window.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  let bag = [], previous = null, slot = null, due = null;
  const bad = new Set();
  function startMusic() {
    if (slot || !bank?.music || !prefs.music || !audible()) return;
    if (!bag.length) bag = bank.music.filter(track => !bad.has(track));
    // Uniform draws without replacement, excluding the previous last track
    // at the bag boundary. A lone surviving track plays once, never on repeat.
    const choices = bag.filter(track => track !== previous);
    if (!choices.length) return;
    const track = choices[choices.length === 1 ? 0 : Math.floor(draw() * choices.length)];
    bag.splice(bag.indexOf(track), 1);
    const turn = slot = {source:null};
    function schedule(buffer) {
      if (slot !== turn) return; // Logout or a replacement bank during decoding.
      const source = turn.source = context.createBufferSource();
      source.buffer = buffer;
      const start = Math.max(context.currentTime, due);
      if (!previous && start > entranceAt) {
        // A slow download or a music bus enabled later missed the shared fade.
        turn.intro = gain(music);
        turn.intro.gain.setValueAtTime(0, start);
        turn.intro.gain.linearRampToValueAtTime(1, start + 0.85);
      }
      source.connect(turn.intro || music);
      const end = start + buffer.duration;
      source.onended = () => {
        source.disconnect();
        turn.intro?.disconnect();
        if (slot !== turn) return;
        slot = null;
        previous = track;
        // Anchor to the sample clock, not callback latency, wall time or game speed.
        // A suspended context also freezes the remaining silence.
        due = end + 3 + draw() * 3;
        startMusic();
      };
      source.start(start);
    }
    if (track instanceof AudioBuffer) schedule(track);
    else track.then(bytes => {
      if (slot !== turn) return;
      if (!bytes) throw Error('Missing music track');
      return context.decodeAudioData(bytes.slice(0));
    }).then(schedule, () => {
      if (slot !== turn) return;
      slot = null;
      bad.add(track);
      startMusic();
    });
  }
  function clearMusic() {
    const source = slot?.source;
    if (source) { source.onended = null; source.stop(); source.disconnect(); }
    slot?.intro?.disconnect();
    slot = previous = null;
    bag = []; due = null;
    bad.clear();
  }
  function startLoops() {
    if (!enabled() || context.state !== 'running') return;
    // Begin the one-off lead-in on the first playable, unlocked audio frame.
    if (entranceAt === null) {
      const now = context.currentTime;
      entranceAt = now + 3;
      const mixGain = entrance.gain;
      mixGain.cancelScheduledValues(now);
      mixGain.setValueAtTime(0, now);
      mixGain.setValueAtTime(0, entranceAt);
      // Approximate smoothstep with short, continuous sample-clock ramps.
      for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        mixGain.linearRampToValueAtTime(t * t * (3 - 2 * t), entranceAt + 1.2 * t);
      }
    }
    due ??= entranceAt;
    if (files) {
      for (const key of ['music',...cues,...loops]) {
        if (files[key] && prefs[bus(key)] && !requested.has(key)) load(key, files[key], files);
      }
    }
    if (!bank) return;
    startMusic();
    for (const name of loops) {
      if (!bank[name] || running.has(name)) continue;
      const source = context.createBufferSource();
      // Prepare full-length seamless masters offline. Native looping keeps sample
      // boundaries continuous even when the main thread misses a frame.
      source.buffer = bank[name][0];
      source.loop = true;
      const volume = gain(ambience);
      source.connect(volume);
      running.set(name, {source, volume});
      source.start();
      setBed(name, volume, 0.55);
    }
  }
  function clearLoops(next) {
    for (const [name, {source, volume}] of running) {
      if (next?.[name]?.[0] === source.buffer) continue;
      source.stop();
      source.disconnect();
      volume.disconnect();
      running.delete(name);
    }
  }
  function release(voice) {
    voices.delete(voice);
    voice.source.onended = null;
    voice.source.disconnect();
    voice.volume.disconnect();
    if (voice.panner) voice.panner.disconnect();
  }
  function silenceCues() {
    for (const voice of voices) {
      voice.source.stop();
      release(voice);
    }
    last.clear();
  }
  function cue(key, volume = 1, pan = 0, follow = null) {
    if (!audible() || !prefs.sfx || !cues.includes(key) ||
        !bank?.[key] || !Number.isFinite(volume) || volume <= 0 || !Number.isFinite(pan) ||
        voices.size >= 8) return false;
    const now = context.currentTime;
    if (last.has(key) && (now - last.get(key)) * 1000 < cooldown[key]) return false;
    let count = 0;
    for (const voice of voices) if (voice.key === key && ++count >= 2) return false;

    const i = sequence.get(key) || 0, variants = bank[key];
    const source = context.createBufferSource();
    source.buffer = variants[i % variants.length];
    // No game RNG. Limit small pitch changes to physical impacts.
    if (key === 'axe' || key === 'build') source.playbackRate.value = [1, 0.985, 1.012][i % 3];
    const node = gain(sfx, Math.min(volume, 1));
    const panner = (pan || follow) && context.createStereoPanner ? context.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = clamp(pan, -1, 1);
      source.connect(panner);
      panner.connect(node);
    } else source.connect(node);
    const voice = {key, source, volume:node, panner, follow, level:volume, pan};
    voices.add(voice);
    source.onended = () => release(voice);
    source.start();
    last.set(key, now);
    sequence.set(key, i + 1);
    return true;
  }

  // Only retarget already playing voices. Panning cannot trigger an event.
  function updateSpatial() {
    for (const v of voices) {
      if (!v.follow) continue;
      const p = v.follow(), level = p?.level || 0, pan = p?.pan || 0;
      if (Math.abs(level - v.level) > .0005 || (!level && v.level)) {
        fade(v.volume, level, .065);
        v.level = level;
      }
      if (v.panner && Math.abs(pan - v.pan) > .001) {
        fade({gain:v.panner.pan}, pan, .065);
        v.pan = pan;
      }
    }
  }
  function pause() {
    if (enabled() || suspended) return;
    suspended = true;
    context.suspend().catch(() => { suspended = false; });
  }
  function sync() {
    clearTimeout(pauseTimer);
    if (!enabled()) {
      if (!context) return;
      silenceCues();
      fade(master, 0, 0.025);
      // A frozen page may never run a delayed task. Suspend it immediately.
      if (away || document.hidden || !active || (!bank && !files)) pause();
      else if (!suspended) pauseTimer = setTimeout(pause, 35);
      return;
    }
    if (!context && !open()) return;
    if (!prefs.sfx) silenceCues();
    fade(master, prefs.master / 100);
    fade(music, prefs.music / 100);
    fade(ambience, prefs.ambience / 100);
    fade(sfx, prefs.sfx / 100);
    for (const [name, track] of running) {
      setBed(name, track.volume, 0.32);
    }
    // Resume also after a just-requested suspend, even before its promise settles.
    if (suspended || context.state !== 'running') {
      suspended = false;
      context.resume().then(startLoops, () => {}); // retry on the next trusted gesture
    } else startLoops();
  }
  function install(input) {
    const next = Object.create(null);
    if (window.AudioBuffer && input) {
      for (const key of ['music', ...loops, ...cues]) {
        const samples = Array.isArray(input[key]) ? input[key] : [input[key]];
        const isLoop = loops.includes(key);
        const buffers = samples.slice(0, isLoop ? 1 : 8).filter(b =>
          b instanceof AudioBuffer && b.numberOfChannels <= 2 && (isLoop || key === 'music' || b.duration <= 6));
        if (buffers.length) next[key] = buffers;
      }
    }
    // Keep the exact playhead when attaching additional samples or the same bank.
    files = null;
    const oldTracks = bank?.music || [], newTracks = next.music || [];
    if (oldTracks.length !== newTracks.length || oldTracks.some((t,i) => t !== newTracks[i])) clearMusic();
    clearLoops(next);
    for (const voice of voices) {
      if (next[voice.key]?.includes(voice.source.buffer)) continue;
      voice.source.stop();
      release(voice);
    }
    bank = Object.keys(next).length ? next : null;
    hasCues = cues.some(key => next[key]);
    sync();
  }
  function start() {
    if (!active) { active = true; sync(); }
  }
  function stop() {
    active = false;
    sync();
    clearMusic();
    entranceAt = null;
    clearLoops();
    sequence.clear();
    mix.river = mix.forest = 0;
  }
  function gesture(e) {
    if (!e.isTrusted || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Escape') return;
    if (unlocked && (!enabled() || context?.state === 'running')) return;
    unlocked = true;
    sync();
  }
  for (const type of ['pointerdown','touchend','keydown','click']) {
    window.addEventListener(type, gesture, {capture:true, passive:true});
  }
  window.addEventListener('blur', () => { focused = false; sync(); });
  window.addEventListener('focus', () => { focused = true; sync(); });
  window.addEventListener('pagehide', () => { away = true; sync(); });
  window.addEventListener('pageshow', () => { away = false; focused = document.hasFocus(); sync(); });
  document.addEventListener('visibilitychange', () => { focused = document.hasFocus(); sync(); });

  return {active:audible, values:() => ({...prefs}), set, reset:() => apply({...defaults}, true),
    install, start, stop, scene, cue, updateSpatial};
})();
