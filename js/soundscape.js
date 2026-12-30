// Audio presentation only. Read the same camera, visible cells and game clock
// used by the sprite renderer. Nothing below writes to the world or a save.
window.TE = window.TE || {};
TE.soundscape = (() => {
  'use strict';
  const audio = TE.audio;
  let lastInteraction = -Infinity, lastFeedback = -Infinity;
  let nextLandscape = 0, nextChop = 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let phase = new WeakMap(), watching = false;

  // Escape, slider changes, hovering, automated toasts and passive income are silent.
  const interaction = e => {
    if (e.isTrusted && !e.repeat) lastInteraction = performance.now();
  };
  document.addEventListener('keydown', interaction, true);
  document.addEventListener('pointerdown', interaction, true);
  document.addEventListener('click', e => {
    if (!e.isTrusted || !audio.active()) return;
    interaction(e);
    const b = e.target.closest?.('button:enabled');
    if (!b || b.closest('#audioSettings,#audioSettingsButton,#logoutBtn,#authOverlay')) return;
    // The same press can open a panel or complete a transaction. Let its
    // specific reply take precedence over the generic button sound.
    const at = performance.now();
    setTimeout(() => {
      if (lastFeedback < at && performance.now() - at < 150) audio.cue('click', .33);
    }, 0);
  }, true);

  function point(r, x, y) {
    const p = r.toScreen(x, y), c = r.cam;
    const u = 2 * (p.x - c.x) * c.zoom / r.canvas.width;
    const v = 2 * (p.y - c.y) * c.zoom / r.canvas.height;
    if (!(Math.abs(u) < 1 && Math.abs(v) < 1)) return null;
    return {pan:reduced?.matches ? 0 : u * .65, level:Math.min(1, c.zoom) * (1 - u*u) * (1 - v*v)};
  }

  function reply(key, r, b) {
    if (!audio.active()) return;
    const now = performance.now();
    if (key === 'deny' && now - lastInteraction > 350) return;
    if (key === 'quest' && now - lastFeedback < 220) return;
    if (b) {
      if (r.fog.get(b.x,b.y) !== 2) return;
      const p = point(r,b.x+b.w/2,b.y+b.h/2);
      if (!p) return;
      audio.cue(key,.60*p.level,p.pan);
    } else {
      audio.cue(key,key === 'deny' ? .39 : key === 'quest' ? .40 : .62);
    }
    lastFeedback = now;
  }

  function landscape(r) {
    // Centre samples of actual water tiles, including the water under the
    // bridge. The hint strip cannot disclose the location of resources.
    const {cam,canvas,map,fog} = r;
    const dx = 2 * cam.zoom / canvas.width, dy = 2 * cam.zoom / canvas.height;
    let river = 0, trees = 0, open = 0;
    for (const t of map.tiles) {
      if (fog.get(t.x,t.y) !== 2) continue;
      const u = ((t.x - t.y)*r.TW/2 - cam.x)*dx;
      const v = ((t.x + t.y + 1)*r.TH/2 - cam.y)*dy;
      if (Math.abs(u) >= 1 || Math.abs(v) >= 1) continue;
      const w = (1-u*u)*(1-v*v);
      open = Math.max(open,w);
      if (t.terrain === TE.TERRAIN.WATER) river = Math.max(river,w);
      if (t.obj === TE.OBJ.TREE || t.obj === TE.OBJ.RARE_TREE) trees = Math.max(trees,w);
    }
    audio.scene({forest:.21*open + .16*trees, river:.38*river*Math.min(1,cam.zoom)});
  }

  function frame(r, sim, wall) {
    if (!audio.active()) {
      nextLandscape = 0;
      if (watching) { phase = new WeakMap(); watching = false; }
      return;
    }
    if (wall >= nextLandscape) {
      nextLandscape = wall + 220;
      landscape(r);
    }
    if (reduced?.matches) {
      if (watching) { phase = new WeakMap(); watching = false; }
      return;
    }
    watching = true;
    // Match drawWorkerV2's axe contact at 360 ms in a 760 ms cycle.
    // Never play a backlog at 10x, after suspension, or on entering the view.
    let best = null, id = 0;
    for (const w of r.workers) {
      if (w.state !== 'chop' || w.inHut || w.insideUid ||
          r.fog.get(Math.floor(w.x),Math.floor(w.y)) !== 2) {
        phase.delete(w);
        continue;
      }
      const p = point(r,w.x,w.y);
      if (!p) { phase.delete(w); continue; }
      const t = sim + (w.id || 0) * 211;
      const previous = phase.get(w);
      phase.set(w,t);
      const since = (t - 360 + 760) % 760;
      if (wall < nextChop || previous == null || t - previous > 240 ||
          since > 130 || since >= t - previous) continue;
      if (!best || p.level > best.level) { best = p; id = w.id || 0; }
    }
    if (best && audio.cue('axe',.52*best.level,best.pan)) {
      nextChop = wall + 2100 + ((id*137 + Math.floor(sim/760)*211) % 1450);
    }
  }
  return {frame, reply};
})();
