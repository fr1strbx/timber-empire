// Audio presentation only. Read the same camera, visible cells and game clock
// used by the sprite renderer. Nothing below writes to the world or a save.
window.TE = window.TE || {};
TE.soundscape = (() => {
  'use strict';
  const audio = TE.audio;
  let lastInteraction = -Infinity, lastFeedback = -Infinity;
  let nextLandscape = 0, nextRiver = 0, nextChop = 0;
  let lastRiver = 0, riverCamera;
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

  function smooth(n) {
    n = Math.max(0, Math.min(1,n));
    return n*n*(3-2*n);
  }
  function listener(r) {
    const {x,y} = r.cam;
    return {x:x/r.TW+y/r.TH, y:y/r.TH-x/r.TW};
  }
  // Ground distances are in grid units. Project only for viewport falloff
  // and pan. This keeps a large monitor from making far-away sources loud.
  function point(r, x, y, ear, radius = 8) {
    const d = Math.hypot(x-ear.x,y-ear.y);
    if (d >= radius) return null;
    const p = r.toScreen(x, y), c = r.cam;
    const u = 2 * (p.x - c.x) * c.zoom / r.canvas.width;
    const v = 2 * (p.y - c.y) * c.zoom / r.canvas.height;
    if (!(Math.abs(u) < 1 && Math.abs(v) < 1)) return null;
    const edge = 1-smooth((Math.max(Math.abs(u),Math.abs(v))-.64)/.36);
    return {pan:reduced?.matches ? 0 : u*.42, level:(1-smooth(d/radius))*edge};
  }
  function physical(r, x, y, base) {
    if (r.fog.get(Math.floor(x),Math.floor(y)) !== 2) return null;
    const p = point(r,x,y,listener(r));
    if (p) p.level *= base*(.025+.975*smooth((r.cam.zoom-.3)/1.3));
    return p;
  }
  function worldCue(key,r,x,y,base) {
    // Track the impact point rather than a worker who may have left the site.
    const follow = () => physical(r,x,y,base);
    const p = follow();
    return !!p && p.level > .001 && audio.cue(key,p.level,p.pan,follow);
  }

  function reply(key, r, b) {
    if (!audio.active()) return;
    const now = performance.now();
    if (key === 'deny' && now - lastInteraction > 350) return;
    if (key === 'quest' && now - lastFeedback < 220) return;
    if (key === 'build' || key === 'upgrade' || key === 'reward') {
      if (b) worldCue(key,r,b.x+b.w/2,b.y+b.h/2,key === 'reward' ? .62 : .60);
    } else {
      audio.cue(key,key === 'deny' ? .39 : .40);
    }
    lastFeedback = now;
  }

  // Each 1/4-cell segment in Renderer.river lies within a single column.
  // Intersect the *whole* channel strip with open rows, not tile centres.
  // Work in grid space so a narrow open sliver is valid on either bank.
  const channels = new WeakMap();
  function channel(r) {
    const old = channels.get(r);
    if (old && old.version === r.fog.version && old.river === r.river && old.fog === r.fog) return old.polys;
    const polys = [], half = TE.RIVER_HALF;
    function clip(poly, y, sign) {
      const out = [];
      let a = poly[poly.length-1];
      for (const b of poly) {
        const inside = sign*(b.y-y) >= 0;
        if ((sign*(a.y-y) >= 0) !== inside)
          out.push({x:a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y),y});
        if (inside) out.push(b);
        a = b;
      }
      return out;
    }
    for (let i=1; i<r.river.length; i++) {
      const a=r.river[i-1], b=r.river[i];
      if (a.x<0 || b.x>r.map.W) continue;
      const slab=[{x:a.x,y:a.y-half},{x:b.x,y:b.y-half},{x:b.x,y:b.y+half},{x:a.x,y:a.y+half}];
      const min=Math.max(0,Math.floor(Math.min(a.y,b.y)-half));
      const end=Math.min(r.map.H,Math.ceil(Math.max(a.y,b.y)+half));
      for (let row=min; row<end; row++) {
        if (r.fog.get(Math.floor(a.x),row)!==2) continue;
        const poly=clip(clip(slab,row,1),row+1,-1);
        if (poly.length>=3) polys.push(poly);
      }
    }
    channels.set(r,{polys,version:r.fog.version,river:r.river,fog:r.fog});
    return polys;
  }
  function riverLevel(r,ear) {
    const focus = smooth((r.cam.zoom-.48)/1.12);
    if (!focus) return 0;
    let strongest=0;
    for (const poly of channel(r)) {
      if (Math.abs(poly[0].x-ear.x)>7.25) continue;
      let inside=true, a=poly[poly.length-1];
      for (const b of poly) {
        const dx=b.x-a.x, dy=b.y-a.y, u=ear.x-a.x, v=ear.y-a.y;
        const length2=dx*dx+dy*dy;
        if (length2) {
          if (dx*v-dy*u < -1e-9) inside=false;
          const t = Math.min(1,Math.max(0,(dx*u+dy*v)/length2));
          const p=point(r,a.x+dx*t,a.y+dy*t,ear,7);
          if (p && p.level>strongest) strongest=p.level;
        }
        a=b;
      }
      if (inside) { strongest=1; break; }
    }
    // One water voice. The nearest visible projection wins, never an amplitude sum.
    return .38*strongest*focus*focus;
  }

  function forestLevel(r, ear) {
    let trees = 0, open = 0;
    for (const t of r.map.tiles) {
      if (Math.abs(t.x+.5-ear.x)>9 || Math.abs(t.y+.5-ear.y)>9 || r.fog.get(t.x,t.y)!==2) continue;
      const p=point(r,t.x+.5,t.y+.5,ear,9);
      if (!p) continue;
      open=Math.max(open,p.level);
      if (t.obj===TE.OBJ.TREE || t.obj===TE.OBJ.RARE_TREE) trees=Math.max(trees,p.level);
    }
    return .085*open+.285*trees*smooth((r.cam.zoom-.3)/1.3);
  }

  function landscape(r, wall) {
    // Follow pan and zoom at up to 30 Hz without increasing the forest scan
    // rate. A static view still checks changes in visibility and viewport.
    const trees = wall >= nextLandscape;
    const {x, y, zoom} = r.cam;
    const water = wall >= nextRiver && (trees || !riverCamera ||
      riverCamera.x !== x || riverCamera.y !== y || riverCamera.zoom !== zoom);
    if (!trees && !water) return;
    const ear = listener(r);
    if (water) {
      nextRiver = wall + 1000/30;
      riverCamera = {x, y, zoom};
      lastRiver = riverLevel(r,ear);
    }
    if (trees) nextLandscape = wall + 90;
    audio.scene({river:lastRiver, forest:trees ? forestLevel(r,ear) : undefined});
  }

  function frame(r, sim, wall) {
    if (!audio.active()) {
      nextLandscape = nextRiver = 0;
      if (watching) { phase = new WeakMap(); watching = false; }
      return;
    }
    audio.updateSpatial();
    landscape(r,wall);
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
      const p = physical(r,w.x,w.y,.52);
      if (!p) { phase.delete(w); continue; }
      const t = sim + (w.id || 0) * 211;
      const previous = phase.get(w);
      phase.set(w,t);
      const since = (t - 360 + 760) % 760;
      if (wall < nextChop || previous == null || t - previous > 240 ||
          since > 130 || since >= t - previous) continue;
      if (!best || p.level > best.level) { best = {level:p.level,x:w.x,y:w.y}; id = w.id || 0; }
    }
    if (best && worldCue('axe',r,best.x,best.y,.52)) {
      nextChop = wall + 2100 + ((id*137 + Math.floor(sim/760)*211) % 1450);
    }
  }
  return {frame, reply};
})();
