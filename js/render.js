// Рендер: изометрия, камера, слои. Не меняет данные карты.
// Статика (земля, река, края острова) и облака тумана кэшируются в offscreen-канвасы.
TE.Renderer = class {
  constructor(canvas, map, fog, imgs, cfg) {
    Object.assign(this, { canvas, map, fog, imgs, cfg }); this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, zoom: 0.6 }; this.TW = cfg.tile.w; this.TH = cfg.tile.h;
    this.DEPTH = 46; this.BAND = 4.5;     // ширина полосы-подсказки вокруг открытой зоны (клетки)
    this.PAD = 400; this.S = 0.5;          // отступ и масштаб кэш-слоёв
    this.ox = map.H * this.TW / 2 + this.PAD; this.oy = this.PAD;
    this.cw = Math.ceil(((map.W + map.H) * this.TW / 2 + this.PAD * 2) * this.S);
    this.chh = Math.ceil(((map.W + map.H) * this.TH / 2 + this.DEPTH + this.PAD * 2) * this.S);
    this.ghost = null;
    this.workers = [];
    this.siteEffects = [];
    this.popups = [];
    this.buildRiverGeometry(); this.env = new TE.Environment(this);
    this.grassV2 = this.useGrassV2(); this.groundLayer = this.buildGround(); this.fogVer = -1;
  }
  toScreen(x, y) { return { x: (x - y) * this.TW / 2, y: (x + y) * this.TH / 2 }; }
  gridPoint(px, py) {
    const p = this.screenToWorld(px, py);
    return { x: p.x / this.TW + p.y / this.TH, y: p.y / this.TH - p.x / this.TW };
  }
  // Полуоткрытые клетки. Погрешность обратного преобразования у целой границы не должна менять клетку.
  toTile(px, py, w = 1, h = 1) {
    const p = this.gridPoint(px, py);
    return { x: Math.floor(p.x - (w - 1) / 2 + 1e-10), y: Math.floor(p.y - (h - 1) / 2 + 1e-10) };
  }
  footprint(x, y, w, h) {
    const T = this.toScreen(x, y), R = this.toScreen(x + w, y);
    const B = this.toScreen(x + w, y + h), L = this.toScreen(x, y + h);
    return { T, R, B, L, cx: (T.x + B.x) / 2, cy: (T.y + B.y) / 2, span: R.x - L.x };
  }
  centerOn(x, y) { const p = this.toScreen(x, y); this.cam.x = p.x; this.cam.y = p.y; }
  diamond(ctx, sx, sy) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + this.TW / 2, sy + this.TH / 2); ctx.lineTo(sx, sy + this.TH); ctx.lineTo(sx - this.TW / 2, sy + this.TH / 2); ctx.closePath(); }
  mapPath(ctx) { const { W, H } = this.map, a = this.toScreen(0, 0), b = this.toScreen(W, 0), c = this.toScreen(W, H), d = this.toScreen(0, H);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); }
  buildRiverGeometry() { this.river = []; for (let x = -1; x <= this.map.W + 1; x += 0.25) this.river.push({ x, y: TE.riverY(x) }); }
  layerCtx() { const c = document.createElement('canvas'); c.width = this.cw; c.height = this.chh; const g = c.getContext('2d'); g.setTransform(this.S, 0, 0, this.S, this.ox * this.S, this.oy * this.S); return [c, g]; }
  buildGround() {
    const [c, g] = this.layerCtx(), { W, H } = this.map, TH = this.TH, D = this.DEPTH;
    // 1) Края острова: земляные бока (SW и SE)
    const A = this.toScreen(W, 0), B = this.toScreen(W, H), C = this.toScreen(0, H);
    const side = (p, q, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.lineTo(q.x, q.y + D); g.lineTo(p.x, p.y + D); g.closePath(); g.fill(); };
    side(C, B, '#7a4a2a'); side(B, A, '#5e3820');
    g.strokeStyle = 'rgba(40,20,10,.35)'; g.lineWidth = 2; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(C.x, C.y + i * D / 4); g.lineTo(B.x, B.y + i * D / 4); g.lineTo(A.x, A.y + i * D / 4); g.stroke(); }
    // Continuous ground beneath the soft margins of the channel, including the legacy grass switch.
    g.save(); this.mapPath(g); g.clip();
    if (!this.grassV2) {
    const { map } = this, GA = window.GRASS_ANCHORS || {};
    for (let s = 0; s < W + H - 1; s++) for (let x = Math.max(0, s - H + 1); x <= Math.min(s, W - 1); x++) { const t = map.at(x, s - x);
      const key = TE.pickGrass(t), img = this.imgs[key], a = GA[key]; if (!img || !img.width || !a) continue;
      const fw = a.x1 - a.x0, k = this.TW * 1.06 / fw, cyS = a.bottom - fw * 0.366;   // центр верхней грани в пикселях спрайта
      const p = this.toScreen(t.x, t.y); g.drawImage(img, p.x - (a.x0 + fw / 2) * k, p.y + TH / 2 - cyS * k, img.width * k, img.height * k); }
    }
    g.restore();
    return c;
  }
  // Новая трава (grass2_00…15, плоские ромбы TW×TH + поля 4 px, как спрайты дорог). Индекс варианта — тот же TE.pickGrass / TE.GRASS_SETS.
  useGrassV2() { if (TE.GRASS_V2 === false) return false;
    for (let i = 0; i < 16; i++) { const im = this.imgs['grass2_' + String(i).padStart(2, '0')]; if (!im || !im.naturalWidth) return false; } return true; }
  // Кадр: только видимые клетки ближе BAND к открытой зоне (дальше их целиком закрывает непрозрачный слой тумана).
  // Спрайты заранее уменьшены под текущий зум (кэш по ступеням 2^(1/4)), чтобы не пережимать 342 px в каждом кадре.
  grass2Scaled(tw) { const P = 4, step = Math.pow(2, Math.round(Math.log2(Math.max(8, tw)) * 4) / 4);
    const key = Math.round(step); if (this.g2cache && this.g2cache.key === key) return this.g2cache;
    const imgs = {}; for (let i = 0; i < 16; i++) { const k = 'grass2_' + String(i).padStart(2, '0'), im = this.imgs[k];
      let sc = Math.min(1, key / (im.naturalWidth - 2 * P)); if (sc >= 1) { imgs[k] = im; continue; }
      let src = im, w = im.naturalWidth, h = im.naturalHeight;
      // Reuse the exact half-size intermediates between zoom steps. Keys
      // belong to this renderer's fixed grass set, never to map cells or frames.
      while (sc < .5) {
        const levels = this.grassHalves || (this.grassHalves = new WeakMap());
        let c = levels.get(src);
        if (!c) {
          c = document.createElement('canvas');
          c.width = Math.ceil(w / 2); c.height = Math.ceil(h / 2);
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
          g.drawImage(src, 0, 0, c.width, c.height);
          levels.set(src, c);
        }
        src = c; sc *= w / c.width; w = c.width; h = c.height;
      }
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); imgs[k] = c; }
    return (this.g2cache = { key, imgs }); }
  drawGrassV2(ctx=this.ctx) { const { map, TW, TH, canvas } = this, z = this.cam.zoom, im0 = this.imgs.grass2_00, k = TW / (im0.naturalWidth - 8);   // ромб = TW, поля 4 px
    const x0 = this.cam.x - canvas.width / 2 / z - TW, x1 = this.cam.x + canvas.width / 2 / z + TW, y0 = this.cam.y - canvas.height / 2 / z - TH * 2, y1 = this.cam.y + canvas.height / 2 / z + TH;
    if (!this.g2keys) this.g2keys = map.tiles.map(t => 'grass2_' + TE.pickGrass(t).slice(6));
    const set = this.grass2Scaled(TW * z * (window.devicePixelRatio || 1)).imgs, dx = 4 * k, dw = im0.naturalWidth * k, dh = im0.naturalHeight * k;
    ctx.save(); this.mapPath(ctx); ctx.clip();
    const ground=this.fogLayer?.ground;
    for (let i = 0; i < map.tiles.length; i++) { const t = map.tiles[i];
      if (ground && !ground[t.y*map.W+t.x]) continue;
      const p = this.toScreen(t.x, t.y); if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      if (this.D && this.distAt(t.x, t.y) > this.BAND + 1 && !this.fog.get(t.x, t.y)) continue;
      ctx.drawImage(set[this.g2keys[i]], p.x - TW / 2 - dx, p.y - dx, dw, dh); }
    ctx.restore(); }
  // Exact distance to the nearest open centre. Minimise along rows first,
  // then columns. This yields the same Float32 field as scanning every edge.
  fogDistance(P) {
    const { map, fog } = this, W = map.W + 2*P, H = map.H + 2*P;
    const D = new Float32Array(W*H), rows = new Uint16Array(W*H).fill(99*99);
    for (let y=P; y<H-P; y++) {
      let dx = 99;
      for (let x=0; x<W; x++) {
        dx = x>=P && x<W-P && fog.get(x-P,y-P)===2 ? 0 : Math.min(99,dx+1);
        rows[y*W+x] = dx*dx;
      }
      dx = 99;
      for (let x=W-1; x>=0; x--) {
        const i = y*W+x;
        dx = rows[i] ? Math.min(99,dx+1) : 0;
        rows[i] = Math.min(rows[i],dx*dx);
      }
    }
    // Lower envelope of the squared-distance parabolas for each column.
    const row = new Int16Array(H), begins = new Float64Array(H);
    for (let x=0; x<W; x++) {
      let last = -1;
      for (let j=P; j<H-P; j++) {
        const value = rows[j*W+x];
        if (value===99*99) continue;
        let cut = -Infinity;
        while (last>=0) {
          const k = row[last];
          cut = (value+j*j-rows[k*W+x]-k*k)/(2*(j-k));
          if (cut>begins[last]) break;
          last--;
        }
        row[++last] = j;
        begins[last] = cut;
      }
      for (let y=0, i=0; y<H; y++) {
        while (i<last && begins[i+1]<=y) i++;
        const k = row[i];
        D[y*W+x] = last<0 ? 99 : Math.sqrt(rows[k*W+x]+(k-y)**2);
      }
    }
    return { D, W, H, P };
  }
  buildFog(defer) {
    // Keep the original distance field and camera limits independent of the optical contour.
    const { D, W, H, P } = this.fogDistance(12);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (D[y * W + x] > 1) continue;
      const p = this.toScreen(x - P + .5, y - P + .5);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    this.D = { D, W, P }; this.camBounds = { x0, x1, y0, y1 };
    return this.env.contours(defer);
  }
  distAt(x, y) { const o = this.D; return o ? o.D[(y + o.P) * o.W + x + o.P] : 0; }
  clampCamera() { const b = this.camBounds; if (!b) return;
    // B-38: запас за краем — от размера экрана в мировых единицах (не больше прежних 500), чтобы на крупном зуме не уехать в пустоту
    const z = this.cam.zoom || 1, mx = Math.min(500, this.canvas.width / (4 * z)), my = Math.min(500, this.canvas.height / (4 * z));
    this.cam.x = Math.min(b.x1 + mx, Math.max(b.x0 - mx, this.cam.x)); this.cam.y = Math.min(b.y1 + my, Math.max(b.y0 - my, this.cam.y)); }
  screenToWorld(px, py) { const z = this.cam.zoom; return { x: (px - this.canvas.width / 2) / z + this.cam.x, y: (py - this.canvas.height / 2) / z + this.cam.y }; }
  drawLayer(c,ctx=this.ctx) { ctx.drawImage(c, -this.ox, -this.oy, c.width / this.S, c.height / this.S); }

  // The opaque seal and clipped grass do not move with the clouds. Reuse
  // just this viewport after two stationary frames. A new logical layer,
  // sky reply, resize, DPR change or camera move invalidates it immediately.
  drawBacking() {
    const {ctx,canvas,cam,fogLayer:layer}=this, {width:w,height:h}=canvas;
    const draw=g=>{
      this.env.seal(g,layer,true);
      g.save(); g.clip(layer.seen,'evenodd');
      this.drawLayer(this.groundLayer,g);
      if (this.grassV2) this.drawGrassV2(g);
      g.restore();
    };
    const key=[cam.x,cam.y,cam.zoom,w,h,window.devicePixelRatio,this.grassV2].join();
    if (w*h>1600000 || layer.view!==key || layer.under!==layer.sky.basis) {
      layer.view=key; layer.under=layer.sky.basis; layer.cached=false;
      draw(ctx);
      return;
    }
    let c=this.backing;
    if (!c || c.width!==w || c.height!==h) c=this.backing=this.env.surface(w,h);
    if (!layer.cached) {
      const g=c.getContext('2d');
      g.setTransform(ctx.getTransform()); draw(g);
      layer.cached=true;
    }
    ctx.save(); ctx.resetTransform(); ctx.drawImage(c,0,0); ctx.restore();
  }

  draw(now, fogNow = now) {
    const { ctx, canvas, map, fog, TW, TH } = this, O = TE.OBJ, z = this.cam.zoom;
    ctx.setTransform(z, 0, 0, z, canvas.width / 2 - this.cam.x * z, canvas.height / 2 - this.cam.y * z);
    if (this.fogVer !== fog.version) this.env.updateFog(fogNow);
    this.env.advanceFog(fogNow);

    // Build the opaque backing first. Clipping both the dark floor and
    // the rim separately against the terrain leaves a dark AA hairline.
    this.drawBacking();
    // Only anonymous projected water colour crosses the visibility edge.
    this.env.paintChannel(now,this.fogLayer);
    ctx.save(); ctx.clip(this.fogLayer.seen,'evenodd');

    const vx0 = this.cam.x - canvas.width / 2 / z - TW * 2, vx1 = this.cam.x + canvas.width / 2 / z + TW * 2;
    const vy0 = this.cam.y - canvas.height / 2 / z - TH * 5, vy1 = this.cam.y + canvas.height / 2 / z + TH * 3;

    // 1) Дороги и площадки под зданиями рисуются на уровне земли до моста и вертикальных объектов
    for (const b of map.buildings) {
      if (this.distAt(b.x, b.y) <= this.BAND) this.drawBuildingFoundation(b);
    }
    for (let s = 0; s < map.W + map.H - 1; s++) for (let x = Math.max(0, s - map.H + 1); x <= Math.min(s, map.W - 1); x++) {
      const t = map.at(x, s - x);
      if (!TE.isRoadObj(t.obj)) continue;
      if (this.distAt(t.x, t.y) > this.BAND && !fog.get(t.x, t.y)) continue;
      const p = this.toScreen(t.x, t.y);
      if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1) continue;
      this.drawRoadTile(t, p.x, p.y);
    }
    for (const b of map.buildings) {
      if (fog.get(b.x, b.y) === 2) this.drawLanding(b);
    }
    if (this.siteEffects.length) this.drawSiteEffects(now);
    this.drawWagons(now);

    // Finish ground visibility before drawing the silhouettes of visible objects.
    this.env.crossing(map.bridge, now);
    ctx.restore();
    this.env.drawFog(ctx, fogNow, this.fogLayer, this.env.reveals, true);

    // 3) Видимые объекты. Точка переднего угла может быть за краем экрана, пока крыша ещё видна.
    this._badges = [];
    this._labelQ = [];
    const objects = [];
    for (let s = 0; s < map.W + map.H - 1; s++) {
      for (let x = Math.max(0, s - map.H + 1); x <= Math.min(s, map.W - 1); x++) {
        const t = map.at(x, s - x), o = t.obj;
        if (o === O.BUILDING) {
          const b = t.building;
          if (b.x + b.w - 1 !== x || b.y + b.h - 1 !== t.y) continue;
        } else {
          if (o !== O.TREE && o !== O.RARE_TREE && o !== O.STUMP && o !== O.RAPIDS && o !== O.MEGA_RES) continue;
          const p = this.toScreen(x, t.y);
          if (p.x < vx0 || p.x > vx1 || p.y < vy0 || p.y > vy1) continue;
        }
        if (fog.get(x, t.y) === 2) objects.push(t);
      }
    }
    // Пока видимые клетки и занимающие их здания не меняются, порядок можно использовать повторно.
    if (!this._visible || objects.length !== this._visible.length ||
        objects.some((t, i) => t !== this._visible[i] || t.building !== this._occupants[i])) {
      this._visible = objects;
      this._occupants = objects.map(t => t.building);
      this.drawOrder = this.depthOrder(objects);
    }
    // Paint all ground layers before ANY wall, tree or moving character.
    for (const t of this.drawOrder) {
      if (t.obj === O.BUILDING) this.drawBuildingGround(t.building, now);
    }
    for (const t of this.drawOrder) {
      const p = this.toScreen(t.x, t.y);
      const cx = p.x + (t.ox || 0), cy = p.y + TH / 2 + (t.oy || 0);
      if (t.obj === O.TREE) this.drawTree(cx, cy, '#2f7d32', '#1f5e22', t, false);
      else if (t.obj === O.RARE_TREE) this.drawTree(cx, cy, '#c0392b', '#8e2a20', t, true);
      else if (t.obj === O.STUMP) this.drawStump(cx, cy, t, now);
      else if (t.obj === O.RAPIDS) this.drawRapids(p.x, p.y + TH / 2, t, now);
      else if (t.obj === O.MEGA_RES) {
        const rx = p.x, ry = p.y + TH / 2;
        ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(rx, ry + 3, 24, 10, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#9e9e9e'; ctx.beginPath(); ctx.moveTo(rx - 22, ry + 6); ctx.lineTo(rx - 8, ry - 22); ctx.lineTo(rx + 6, ry - 10); ctx.lineTo(rx + 22, ry + 6); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#555'; ctx.stroke();
        this.label(rx, ry - 28, 'Каменная гряда (+20% камня Рынку рядом)', 13, '#e8e2d5', 'stone');
      }
      else if (t.obj === O.BUILDING) this.drawBuilding(t.building, now);
    }
    const lq = this._labelQ; this._labelQ = null;
    this.drawWorkersOccluded(now);
    for (const a of lq) this.label(...a);

    // 3.7) Значки «в здании рабочий» (баг 6) — поверх всех зданий, чтобы их не перекрывали соседние постройки
    for (const [bb, bx, by] of this._badges) this.drawInsideBadge(bb, bx, by);

    // 3.8) Всплывающие индикаторы добычи и выработки над объектами и зданиями
    if (this.popups && this.popups.length) this.drawPopups(now);

    if (this.guideTiles && this.guideTiles.length) this.drawGuide(this.guideTiles, now);

    this.drawSteamZones(now);
    if (this.tutorialLot) this.drawTutorialLot(this.tutorialLot);
    // 4) Превью постройки под курсором (если выбран режим строительства)
    if (this.ghost) this.drawGhost(this.ghost);
  }

  // One-shot feedback belongs to the renderer, never the building/save.
  // Use simulation time and the two near edges of the actual ground plan.
  siteBurst(b, now, upgrade = false) {
    if (document.hidden || this.fog.get(b.x, b.y) !== 2) return;
    this.siteMotion ??= window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (this.siteMotion?.matches) return;
    const { L, B, R } = this.footprint(b.x, b.y, b.w, b.h);
    if (this.siteEffects.length === 4) this.siteEffects.shift();
    // Level-one storage is deliberately inset. Its measured centre post
    // ends 25 world px above B, the two near edges 16 px inside the plan.
    const inset = this.getBuildingSpriteKey(b) === 'storage_lvl1';
    this.siteEffects.push({ b, now, upgrade, L, B, R, inset });
  }

  drawSiteEffects(now) {
    const { ctx, siteEffects } = this;
    if (document.hidden || this.siteMotion?.matches) { siteEffects.length = 0; return; }
    ctx.save();
    ctx.clip(this.fogLayer.open, 'evenodd');
    let n = 0;
    for (const event of siteEffects) {
      const { b, upgrade, L, B, R } = event, age = now - event.now;
      if (age < 0 || age >= (upgrade ? 920 : 660) || this.map.at(b.x, b.y)?.building !== b ||
          this.fog.get(b.x, b.y) !== 2) continue;
      siteEffects[n++] = event;
      if (L.x > this.cam.x + this.canvas.width / (2 * this.cam.zoom) + 80 ||
          R.x < this.cam.x - this.canvas.width / (2 * this.cam.zoom) - 80 ||
          B.y < this.cam.y - this.canvas.height / (2 * this.cam.zoom) - 60 ||
          L.y + R.y - B.y > this.cam.y + this.canvas.height / (2 * this.cam.zoom) + 60) continue;
      // Stagger the highlights from left to right. Dust settles from the centre out.
      for (let i = 0; i < (upgrade ? 5 : 3); i++) {
        const t = (age - i * (upgrade ? 100 : 40)) / (upgrade ? 520 : 580);
        if (t <= 0 || t >= 1) continue;
        const u = upgrade ? (i - 2) * .33 : i === 0 ? 0 : i === 1 ? -.61 : .64;
        const corner = u < 0 ? L : R;
        const x = B.x + (corner.x - B.x) * Math.abs(u);
        const base = event.inset ? (u ? 16 : 25) : (u ? 4 : 8);
        const y = B.y + (corner.y - B.y) * Math.abs(u) - base;
        ctx.save(); ctx.translate(x, y);
        if (upgrade) this.drawBrassGlint(t, i);
        else this.drawSettlingDust(t, Math.sign(u), i);
        ctx.restore();
      }
    }
    siteEffects.length = n;
    ctx.restore();
  }

  drawSettlingDust(t, side, i) {
    const g = this.ctx, drift = t * (2 - t);
    g.save();
    g.translate(side * (5 + 18 * drift), 4 + 12 * drift);
    g.rotate(side * -.38);
    g.scale(13 + 31 * drift, 6 + 13 * drift);
    const cloud = g.createRadialGradient(-.12, -.2, 0, 0, 0, 1);
    cloud.addColorStop(0, '#ffebbb'); cloud.addColorStop(.52, '#f6cf8f9c'); cloud.addColorStop(1, '#d79e5a00');
    g.globalAlpha = .75 * Math.min(1, t * 8) * (1 - t) ** 1.5;
    g.fillStyle = cloud; g.fillRect(-1, -1, 2, 2);
    g.restore();
    // Two thin shavings tumble along small ballistic arcs into the dust.
    for (let j = 0; j < 2; j++) {
      const p = (t - j * .095) / (.68 + .1 * ((i + j) % 2));
      if (p <= 0 || p >= 1) continue;
      const dir = j ? 1 : -1;
      const x = side * (6 + 24 * p) + dir * (4 + 17 * p);
      const ground = 5 + 29 * p, lift = (57 + 11 * j) * p * (1 - p);
      g.save(); g.globalAlpha = Math.min(1, p * 6, (1 - p) * 3);
      g.fillStyle = '#5b391c45'; g.beginPath();
      g.ellipse(x + lift * .23, ground, 4, 1.5, 0, 0, 2 * Math.PI); g.fill();
      g.translate(x, ground - lift);
      g.rotate(dir * (i * 1.7 + p * 5.5)); g.scale(j ? .72 : 1, 1);
      g.fillStyle = '#915026'; g.beginPath(); g.moveTo(-5, -1); g.lineTo(5, -1);
      g.lineTo(2, 2.2); g.lineTo(-4, 1.5); g.fill();
      g.fillStyle = '#ffe1a1'; g.beginPath(); g.moveTo(-5, -1); g.lineTo(4, -2.2);
      g.lineTo(3, 0); g.lineTo(-3, .6); g.fill();
      g.restore();
    }
  }

  drawBrassGlint(t, i) {
    const g = this.ctx, shine = Math.sin(Math.PI * t) ** 2;
    g.translate(0, 15 - 12 * t);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 28);
    glow.addColorStop(0, '#fff3ba'); glow.addColorStop(.34, '#ffc659ad'); glow.addColorStop(1, '#f5ad3800');
    g.globalAlpha = .8 * shine; g.fillStyle = glow; g.fillRect(-28, -28, 56, 56);
    const r = (i % 2 ? 8 : 12) * Math.sqrt(shine);
    g.rotate((t - .5) * .45);
    g.globalAlpha = Math.min(1, 2 * shine); g.fillStyle = '#ffefb4';
    g.beginPath(); g.moveTo(0, -r);
    g.quadraticCurveTo(1, -1, r * .78, 0); g.quadraticCurveTo(1, 1, 0, r);
    g.quadraticCurveTo(-1, 1, -r * .78, 0); g.quadraticCurveTo(-1, -1, 0, -r);
    g.fill();
    g.fillStyle = '#fffef1'; g.beginPath(); g.arc(0, 0, .23 * r, 0, 2 * Math.PI); g.fill();
  }

  drawRapids(cx, cy, t, now) {
    this.env.rapids(cx, cy, t, now);
    this.label(cx, cy - 22, 'Пороги +20%', 14, '#fff', 'rapids');
  }

  // Узкоколейка (Эпоха 2, временно кодом до спрайтов rail_00..15): шпалы и две нитки рельсов от центра клетки к соседям-рельсам.
  // Подушка — спрайт мостовой по маске соседей (рисует drawRoadTile). Одиночная клетка — путь вдоль оси x.
  drawRailTrack(t, sx, sy) {
    const ctx = this.ctx, O = TE.OBJ, TW = this.TW, TH = this.TH, cx = sx, cy = sy + TH / 2;
    const P = (u, v) => ({ x: cx + (u - v) * TW / 2, y: cy + (u + v) * TH / 2 });
    const rail = (nx, ny) => { const n = this.map.at(nx, ny); return !!n && n.obj === O.ROAD_RAIL; };
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dy]) => rail(t.x + dx, t.y + dy));
    if (!dirs.length) dirs.push([1, 0], [-1, 0]);
    else if (dirs.length === 1) dirs.push([-dirs[0][0], -dirs[0][1]]);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [dx, dy] of dirs) {   // шпалы: поперёк пути, 2 на полуклетку
      const px = -dy, py = dx;
      ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 4.2;
      for (const s of [0.16, 0.38]) {
        const a = P(dx * s + px * 0.27, dy * s + py * 0.27), b = P(dx * s - px * 0.27, dy * s - py * 0.27);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    for (const [dx, dy] of dirs) {   // рельсы: тёмный контур + светлая головка
      const px = -dy, py = dx;
      for (const side of [-0.15, 0.15]) {
        const a = P(px * side, py * side), b = P(dx * 0.5 + px * side, dy * 0.5 + py * side);
        ctx.strokeStyle = '#2b2a2e'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = '#b9c1c8'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(a.x, a.y - 0.6); ctx.lineTo(b.x, b.y - 0.6); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Вагонетки (визуально): ходят туда-обратно по рельсам между Паровой пилорамой и Складом, ×1,5 к шагу рабочего
  drawWagons(now) {
    const routes = this.wagonRoutes; if (!routes || !routes.length) return;
    const ctx = this.ctx, TW = this.TW, TH = this.TH, speed = 1.35 * 1.5;
    for (const rt of routes) {
      const p = rt.path, n = p.length - 1; if (n < 1) continue;
      const span = n / speed * 1000, ph = ((now + (rt.uid || 0) * 977) % (2 * span)) / span;
      const pos = ph <= 1 ? ph * n : (2 - ph) * n, i = Math.min(n - 1, Math.floor(pos)), f = pos - i;
      const x = p[i].x + 0.5 + (p[i + 1].x - p[i].x) * f, y = p[i].y + 0.5 + (p[i + 1].y - p[i].y) * f;
      if (this.fog && this.fog.get(Math.floor(x), Math.floor(y)) !== 2) continue;
      const s = this.toScreen(x, y), sy = s.y, loaded = ph <= 1;
      const ax = (p[i + 1].x - p[i].x), ay = (p[i + 1].y - p[i].y);
      const L = { x: (ax - ay) * TW * 0.16, y: (ax + ay) * TH * 0.16 }, Wd = { x: (-ay - ax) * TW * 0.11, y: (-ay + ax) * TH * 0.11 };
      const c = (k, m) => ({ x: s.x + L.x * k + Wd.x * m, y: sy + L.y * k + Wd.y * m });
      const q = [c(1, 1), c(1, -1), c(-1, -1), c(-1, 1)], hgt = 9;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(s.x, sy + 2, 15, 7, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = '#2f1e0f'; ctx.lineWidth = 1.4;
      for (let k = 0; k < 4; k++) {   // стенки, обращённые к камере (середина ребра ниже центра)
        const a = q[k], b = q[(k + 1) % 4];
        if ((a.y + b.y) / 2 <= sy) continue;
        ctx.fillStyle = a.x + b.x > 2 * s.x ? '#4e3520' : '#5d3f24';
        ctx.beginPath(); ctx.moveTo(a.x, a.y - hgt); ctx.lineTo(b.x, b.y - hgt); ctx.lineTo(b.x, b.y); ctx.lineTo(a.x, a.y); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = '#7a5532';
      ctx.beginPath(); q.forEach((v, k) => (k ? ctx.lineTo(v.x, v.y - hgt) : ctx.moveTo(v.x, v.y - hgt))); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (loaded) { ctx.fillStyle = '#e5a764'; ctx.fillRect(s.x - 8, sy - hgt - 6, 16, 5); ctx.strokeRect(s.x - 8, sy - hgt - 6, 16, 5); }
      ctx.restore();
    }
  }

  // Радиус теплосети Котельной: эллипс круга R клеток в изометрии (выбор Котельной или стройка парового цеха)
  drawSteamZones(now) {
    const zones = this.steamZones; if (!zones || !zones.length) return;
    const ctx = this.ctx, TW = this.TW, TH = this.TH;
    ctx.save();
    for (const z of zones) {
      const c = this.toScreen(z.x, z.y), rx = z.R * TW / Math.SQRT2, ry = z.R * TH / Math.SQRT2;
      ctx.beginPath(); ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = z.ghost ? 'rgba(255, 196, 120, 0.13)' : z.on ? 'rgba(255, 236, 200, 0.12)' : 'rgba(160, 160, 170, 0.10)';
      ctx.fill();
      ctx.setLineDash([10, 7]); ctx.lineDashOffset = -now / 60;
      ctx.lineWidth = z.sel || z.ghost ? 3 : 2;
      ctx.strokeStyle = z.ghost ? '#ffc078' : z.on ? '#fff0c8' : '#9aa0a8';
      ctx.stroke();
    }
    ctx.restore();
  }

  // Отрисовка грунтовой и каменной дороги с авто-соединением (auto-tiling) соседних дорожных клеток
  drawRoadTile(t, sx, sy) {
    const ctx = this.ctx, cx = sx, cy = sy + this.TH / 2;
    const O = TE.OBJ, isRail = t.obj === O.ROAD_RAIL, isStone = t.obj === O.ROAD_STONE || isRail;
    const isRoadAt = (nx, ny) => {
      const nt = this.map.at(nx, ny);
      return nt && (TE.isRoadObj(nt.obj) || nt.obj === O.BRIDGE);
    };
    // ROAD_SPRITES: спрайты road_dirt_XX / road_stone_XX (маска соседей NE(-y)=1, SE(+x)=2, SW(+y)=4, NW(-x)=8; мост = дорога).
    // Нет спрайта — старая отрисовка кодом ниже (фоллбэк).
    {
      // Рельсы: свой лист rail_00..15 (маска только по соседям-рельсам, кадр как у дорог); пока его нет — мостовая + рельсы кодом
      if (isRail) {
        const rl = (nx, ny) => { const nt = this.map.at(nx, ny); return !!nt && nt.obj === O.ROAD_RAIL; };
        const rm = (rl(t.x, t.y - 1) ? 1 : 0) | (rl(t.x + 1, t.y) ? 2 : 0) | (rl(t.x, t.y + 1) ? 4 : 0) | (rl(t.x - 1, t.y) ? 8 : 0);
        const ri = this.imgs['rail_' + String(rm).padStart(2, '0')];
        if (ri && ri.complete && ri.naturalWidth) { const P = 4, k = this.TW / (ri.naturalWidth - 2 * P);
          this.ctx.drawImage(ri, sx - this.TW / 2 - P * k, sy - P * k, ri.naturalWidth * k, ri.naturalHeight * k); return; }
      }
      const m = (isRoadAt(t.x, t.y - 1) ? 1 : 0) | (isRoadAt(t.x + 1, t.y) ? 2 : 0) | (isRoadAt(t.x, t.y + 1) ? 4 : 0) | (isRoadAt(t.x - 1, t.y) ? 8 : 0);
      const img = this.imgs[(isStone ? 'road_stone_' : 'road_dirt_') + String(m).padStart(2, '0')];
      // 4 px registration margin. Connected arms overlap only at the shared mouth.
      if (img && img.complete && img.naturalWidth) { const P = 4, k = this.TW / (img.naturalWidth - 2 * P);
        this.ctx.drawImage(img, sx - this.TW / 2 - P * k, sy - P * k, img.naturalWidth * k, img.naturalHeight * k);
        if (!isRail && (m & 9) === 9) this.drawRoadCorner(t, sx, sy, k);
        if (isRail) this.drawRailTrack(t, sx, sy);
        return; }
    }
    const dirs = [
      [1, 0, sx + this.TW / 4, sy + this.TH * 0.75],  // SE (+x)
      [-1, 0, sx - this.TW / 4, sy + this.TH * 0.25], // NW (-x)
      [0, 1, sx - this.TW / 4, sy + this.TH * 0.75],  // SW (+y)
      [0, -1, sx + this.TW / 4, sy + this.TH * 0.25], // NE (-y)
    ];

    ctx.save();
    // 1) Мягкая обочина-основание ромба
    ctx.beginPath();
    ctx.moveTo(sx, sy + 4);
    ctx.lineTo(sx + this.TW / 2 - 8, sy + this.TH / 2);
    ctx.lineTo(sx, sy + this.TH - 4);
    ctx.lineTo(sx - this.TW / 2 + 8, sy + this.TH / 2);
    ctx.closePath();
    ctx.fillStyle = isStone ? 'rgba(98, 104, 112, 0.88)' : 'rgba(116, 80, 46, 0.85)';
    ctx.fill();
    ctx.strokeStyle = isStone ? 'rgba(48, 52, 58, 0.7)' : 'rgba(65, 42, 20, 0.6)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 2) Соединительные рукава к соседним клеткам дорог и мосту
    ctx.lineCap = 'round';
    let connected = 0;
    for (const [dx, dy, ex, ey] of dirs) {
      if (!isRoadAt(t.x + dx, t.y + dy)) continue;
      connected++;
      ctx.strokeStyle = isStone ? '#585d66' : '#5c3c1e';
      ctx.lineWidth = 30;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = isStone ? '#9ea4ad' : '#a87948';
      ctx.lineWidth = 22;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
    }

    // 3) Центральный узел полотна и фактура (брусчатка или колея)
    ctx.fillStyle = isStone ? '#9ea4ad' : '#a87948';
    ctx.beginPath();
    ctx.ellipse(cx, cy, connected ? 20 : 28, connected ? 11 : 13, 0, 0, 7);
    ctx.fill();

    if (isStone) {
      for (let i = -2; i <= 2; i++) {
        for (let j = -1; j <= 1; j++) {
          ctx.fillStyle = (i + j) % 2 ? '#b8bec7' : '#747982';
          ctx.beginPath();
          ctx.ellipse(cx + i * 12 + j * 4, cy + j * 6.5, 5.2, 2.8, 0, 0, 7);
          ctx.fill();
        }
      }
    } else {
      ctx.fillStyle = 'rgba(205, 160, 108, 0.5)';
      ctx.beginPath(); ctx.ellipse(cx, cy, 18, 8, 0, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  // Деревья с исправленной центровкой ствола, прикорневой тенью и дерновой кочкой (без левитации!)
  // Сохраняем порядок диагоналей, но для широких зданий сравниваем целые участки.
  // Если по одной оси есть перекрытие, по второй ближний участок должен рисоваться последним.
  depthOrder(tiles) {
    const behind = new Map(), seen = new Set(), result = [];
    const before = (a, b) => {
      if (!behind.has(b)) behind.set(b, []);
      behind.get(b).push(a);
    };
    for (const t of tiles) {
      if (t.obj !== TE.OBJ.BUILDING) continue;
      const b = t.building;
      for (const u of tiles) {
        if (t === u) continue;
        const p = u.obj === TE.OBJ.BUILDING ? u.building : u;
        const right = p.x + (p.w || 1), end = p.y + (p.h || 1);
        if (p.x < b.x + b.w && right > b.x) {
          if (end <= b.y) before(u, t);
          if (p.y >= b.y + b.h) before(t, u);
        } else if (p.y < b.y + b.h && end > b.y) {
          if (right <= b.x) before(u, t);
          if (p.x >= b.x + b.w) before(t, u);
        }
      }
    }
    const visit = t => {
      if (seen.has(t)) return;
      seen.add(t);
      if (behind.has(t)) behind.get(t).forEach(visit);
      result.push(t);
    };
    tiles.forEach(visit);
    return result;
  }

  drawTree(cx, cy, c1, c2, t, rare) {
    const ctx = this.ctx, s = 0.8 + (t.variant % 7) / 15, h = 70 * s;
    const rect = this.treeSpriteRect(t);
    if (rect) {
      const w = rect.crown;
      // 1) Широкая мягкая тень кроны и плотная корневая тень под стволом
      const gr = ctx.createRadialGradient(cx, cy, 2, cx, cy, w * 0.36);
      gr.addColorStop(0, 'rgba(18,32,12,0.58)');
      gr.addColorStop(0.55, 'rgba(20,38,14,0.32)');
      gr.addColorStop(1, 'rgba(20,38,14,0)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.ellipse(cx, cy + 1, w * 0.36, w * 0.16, 0, 0, 7); ctx.fill();
      // 2) Прикорневая мшисто-земляная подушка под срезом корней
      ctx.fillStyle = '#365824';
      ctx.beginPath(); ctx.ellipse(cx, cy + 1, w * 0.15, w * 0.065, 0, 0, 7); ctx.fill();
      // Траву кладём за стволом, чтобы не перерезать светлые корни.
      ctx.fillStyle = '#4e8c2f';
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.ellipse(cx + i * 4.5, cy + 2 + (i % 2), 3.5, 2, 0, 0, 7);
        ctx.fill();
      }
      ctx.drawImage(rect.img, rect.x, rect.y, rect.w, rect.h);
      if (rare) this.label(cx, rect.y - 6, 'Ценная порода', 16, '#fff', 'gem');
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(cx, cy, 18 * s, 8 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#6d4425'; ctx.fillRect(cx - 4 * s, cy - 18 * s, 8 * s, 18 * s);
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i % 2 ? c2 : c1; ctx.beginPath(); const yb = cy - 12 * s - i * 16 * s, w = (26 - i * 6) * s; ctx.moveTo(cx - w, yb); ctx.lineTo(cx, yb - 30 * s); ctx.lineTo(cx + w, yb); ctx.closePath(); ctx.fill(); }
    if (rare) this.label(cx, cy - h - 6, 'Ценная порода', 16, '#fff', 'gem');
  }

  // Пень и высаженный саженец (sapling) на том же месте, где стояло дерево, с плотной посадкой в землю и анимацией роста
  drawStump(cx, cy, t, now) {
    const ctx = this.ctx, si = this.imgs.stump, sapImg = this.imgs.sapling;
    const totalMs = (t.regrowDur || this.cfg.stumpRegrowSec * 1000);
    const k = Math.min(1, Math.max(0, 1 - Math.max(0, t.growT - now) / totalMs));
    const hasSapling = t.hasSapling || k >= 0.42;

    ctx.fillStyle = 'rgba(18,32,12,0.45)';
    ctx.beginPath(); ctx.ellipse(cx, cy + 2, 16, 7, 0, 0, 7); ctx.fill();
    let ry = cy - 16;

    // Если лесничий посадил саженец (или пень прошёл фазу укоренения) — рисуем молодой саженец с покачиванием на ветру
    if (hasSapling && sapImg && sapImg.width) {
      if (si && si.width && k < 0.72) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.25, 1 - (k - 0.35) * 1.6);
        const stump = this.forestRect(si, cx, cy, 40 / 44);
        ctx.drawImage(si, stump.x, stump.y, stump.w, stump.h);
        ctx.restore();
      }
      const growScale = 0.58 + 0.52 * Math.min(1, Math.max(0, (k - 0.15) / 0.85));
      const sway = Math.sin(now / 380 + t.x * 1.7 + t.y * 2.3) * 0.055;
      const sap = this.forestRect(sapImg, 0, 0, growScale);
      ctx.save();
      ctx.translate(cx, cy + 2);
      ctx.rotate(sway);
      ctx.drawImage(sapImg, sap.x, sap.y, sap.w, sap.h);
      ctx.restore();
      ry = cy + sap.y - 8;
    } else if (si && si.width) {
      const stump = this.forestRect(si, cx, cy, 1);
      ctx.drawImage(si, stump.x, stump.y, stump.w, stump.h);
      ry = stump.y - 8;
    } else {
      ctx.fillStyle = '#7a5230'; ctx.beginPath(); ctx.ellipse(cx, cy, 10, 6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#c99a63'; ctx.beginPath(); ctx.ellipse(cx, cy - 3, 9, 5, 0, 0, 7); ctx.fill();
    }

    ctx.strokeStyle = hasSapling ? '#a8ff78' : '#7fff7f';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, ry, 8, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke();
  }

  // Дворовая площадка под зданием (перекрывает пучки травы и убирает эффект левитации фундамента и утвари)
  // Контактная тень из assets/buildings/shadows в том же прямоугольнике, что и рисунок.
  // ?yard=old — у старых спрайтов снова земляной двор без тени; v2-хижины всегда с тенью.
  buildingShadow(b) {
    const img = this.imgs[this.getBuildingSpriteKey(b)] || this.imgs[b.def.sprite]; if (!img || !img.teKey) return null;
    if (!TE.YARD_V2 && !/_v2$/.test(img.teKey)) return null;
    const sh = this.imgs[window.ART_REGISTRATION?.[img.teKey]?.shadow || img.teKey + '_shadow'];
    return sh && sh.naturalWidth ? sh : null;
  }
  drawBuildingFoundation(b) {
    if (this.buildingShadow(b)) return;   // есть тень — двор не рисуем
    const ctx = this.ctx;
    const { T, R, B, L, cx, cy } = this.footprint(b.x, b.y, b.w, b.h);
    ctx.save();
    // Мягкий внешний контур двора (примятая трава)
    ctx.beginPath();
    ctx.moveTo(T.x, T.y + 4); ctx.lineTo(R.x - 4, R.y); ctx.lineTo(B.x, B.y - 2); ctx.lineTo(L.x + 4, L.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(62, 78, 36, 0.75)';
    ctx.fill();
    // Утрамбованная земляная/каменная площадка двора
    ctx.beginPath();
    ctx.moveTo(T.x, T.y + 9); ctx.lineTo(R.x - 10, R.y); ctx.lineTo(B.x, B.y - 6); ctx.lineTo(L.x + 10, L.y);
    ctx.closePath();
    ctx.fillStyle = '#7c5d3f';
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 30, 16, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Глубокая контактная тень под самим корпусом здания
    const rx = (R.x - L.x) * 0.44, ry = (B.y - T.y) * 0.44;
    const gr = ctx.createRadialGradient(cx, cy + 4, rx * 0.15, cx, cy + 4, rx);
    gr.addColorStop(0, 'rgba(15, 12, 8, 0.65)');
    gr.addColorStop(0.7, 'rgba(20, 15, 10, 0.38)');
    gr.addColorStop(1, 'rgba(20, 15, 10, 0)');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.ellipse(cx, cy + 4, rx, ry, 0, 0, 7); ctx.fill();
    ctx.restore();
  }

  // Подбор рисунка с учётом уровня, включая расширенный склад и дом управляющего.
  getBuildingSpriteKey(b) {
    if (b.type === 'workers_hut' && b.h === 2 && this.imgs.house_workers_old?.width) return 'house_workers_old';
    // Если уровень ещё не загружен — выбираем ближайший нижний.
    for (let lvl = b.level || 1; lvl >= 1; lvl--) {
      const k = `${b.def.sprite}_lvl${lvl}`;
      if (this.imgs[k] && this.imgs[k].width) return k;
    }
    return b.def.sprite;
  }

  // The +x,+y cell renders last. Its top vertex closes a paved 2x2 block
  // once. Require four visible road surfaces before sampling the diagonal.
  drawRoadCorner(t, sx, sy, k) {
    const atlas = this.imgs.road_corners;
    if (!atlas?.naturalWidth) return;
    let mask = 0;
    for (let i = 0; i < 4; i++) {
      const x = t.x - 1 + (i & 1), y = t.y - 1 + (i >> 1);
      if (this.fog.get(x, y) !== 2) return;
      const obj = this.map.at(x, y)?.obj;
      if (obj === TE.OBJ.ROAD_STONE) mask |= 1 << i;
      else if (obj !== TE.OBJ.ROAD_DIRT) return;
    }
    const w = atlas.naturalWidth / 4, h = atlas.naturalHeight / 4;
    this.ctx.drawImage(atlas, (mask & 3) * w, (mask >> 2) * h, w, h,
      sx - k * w / 2, sy - k * h / 2, k * w, k * h);
  }

  // Join only a real step to contiguous visible dirt or stone. Sampling
  // the matching straight tile preserves surface grain at the road mouth.
  drawLanding(b) {
    const img = this.imgs[this.getBuildingSpriteKey(b)] || this.imgs[b.def.sprite];
    const a = window.ART_REGISTRATION?.[img?.teKey], step = a?.step;
    if (!step || b.w !== a.plan[0] || b.h !== a.plan[1]) return;
    const side = step.edge === 'x', [x, y] = step.at, half = step.halfWidth;
    const along = side ? y : x, end = (side ? b.w : b.h) + 0.36;
    const near = (side ? x : y) - 0.035;
    let surface;
    for (let i = Math.floor(along - half); i <= Math.floor(along + half); i++) {
      const cell = this.map.at(b.x + (side ? b.w : i), b.y + (side ? i : b.h));
      if (!cell || this.fog.get(cell.x, cell.y) !== 2 ||
          (cell.obj !== TE.OBJ.ROAD_DIRT && cell.obj !== TE.OBJ.ROAD_STONE) ||
          (surface && surface !== cell.obj)) return;
      surface = cell.obj;
    }
    const image = this.imgs['road_' + (surface === TE.OBJ.ROAD_DIRT ? 'dirt_' : 'stone_') + (side ? '10' : '05')];
    if (!image?.naturalWidth) return;
    const p = side ? this.footprint(b.x + near, b.y + along - half, end - near, 2 * half)
                   : this.footprint(b.x + along - half, b.y + near, 2 * half, end - near);
    const ctx = this.ctx, k = this.TW / (image.naturalWidth - 8);
    ctx.save(); ctx.beginPath(); ctx.moveTo(p.T.x, p.T.y);
    ctx.lineTo(p.R.x, p.R.y); ctx.lineTo(p.B.x, p.B.y); ctx.lineTo(p.L.x, p.L.y);
    ctx.closePath(); ctx.clip();
    ctx.drawImage(image, p.cx - k * image.width / 2, p.cy - k * image.height / 2, k * image.width, k * image.height);
    ctx.restore();
  }

  drawBuildingGround(b, now = 0) {
    const ctx = this.ctx, sh = this.buildingShadow(b);
    const foot = this.footprint(b.x, b.y, b.w, b.h);
    if (sh) {
      const rect = this.buildingSpriteRect(b, foot);
      if (rect && sh === this.imgs.storage_lvl1_shadow) {
        // The open shed's pad centres in its 488px frame are (84,365),
        // (249,428), (401,365). Register the shadow's lobes (75,362),
        // (241,445), (409,362) to the stones. Keep the shared sprite pivot.
        const k = rect.w / 488;
        ctx.drawImage(sh, rect.x + 14 * k, rect.y + 90 * k, 464 * k, 371 * k);
      } else if (rect) ctx.drawImage(sh, rect.x, rect.y, rect.w, rect.h);
    }
    const selected = this.selectedBuilding === b;
    if (!selected && !b.problemBlink) return;
    const { T, R, B, L } = foot, z = this.cam.zoom;
    ctx.save();
    ctx.beginPath(); ctx.moveTo(T.x, T.y); ctx.lineTo(R.x, R.y);
    ctx.lineTo(B.x, B.y); ctx.lineTo(L.x, L.y); ctx.closePath();
    if (b.problemBlink) {
      ctx.globalAlpha = 0.28 + 0.5 * Math.abs(Math.sin(now / 180));
      ctx.fillStyle = b.problemBlink === 'yellow' ? '#ffc428' : b.problemBlink === 'orange' ? '#f0821e' : '#ba1c16';
      ctx.fill();
    }
    if (selected) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255, 213, 106, 0.18)'; ctx.fill();
      ctx.setLineDash([10 / z, 6 / z]); ctx.lineDashOffset = -performance.now() / (60 * z);
      ctx.lineWidth = 3 / z; ctx.strokeStyle = '#ffd56a';
      ctx.shadowColor = 'rgba(255, 200, 80, .9)'; ctx.shadowBlur = 8; ctx.stroke();
    }
    ctx.restore();
  }

  // One rendered pitch of the eight-spoke wheel. Integrate rotor speed exactly
  // between frames. Neither camera motion nor an idle spell resets its phase.
  updateMillWheel(b, now) {
    const atlas = this.imgs.mill_pitch, still = this.imgs.water_mill;
    if (!atlas?.naturalWidth || !still?.naturalWidth) return;
    this._millWheels ||= new WeakMap();
    let m = this._millWheels.get(b);
    if (!m) {
      if (!b.prodWorking) return;
      m = {time:now, phase:0, speed:0, frame:0};
      this._millWheels.set(b, m);
    }
    const dt = Math.max(0, now - m.time), target = b.prodWorking ? 1 : 0;
    m.time = now;
    if (!dt || (!target && !m.speed)) return;
    const tau = target ? 260 : 185;
    const delta = (target - m.speed) * -Math.expm1(-dt / tau);
    m.phase = (m.phase + (target * dt - tau * delta) / 1200) % 1;
    m.speed += delta;
    if (!target && m.speed < .003) m.speed = 0;
    const frame = Math.floor(32 * m.phase);
    if (frame === m.frame) return;
    if (!m.sprite) {
      m.sprite = document.createElement('canvas');
      m.sprite.teKey = still.teKey;
      m.sprite.width = still.width;
      m.sprite.height = still.height;
      m.sprite.getContext('2d').drawImage(still, 0, 0);
    }
    // Replace, never superimpose. Transparent gaps between buckets also
    // replace the baked pixels in the worker occlusion and picking surface.
    const ctx = m.sprite.getContext('2d');
    ctx.clearRect(16, 212, 200, 216);
    ctx.drawImage(atlas, frame % 8 * 200, (frame >> 3) * 216, 200, 216, 16, 212, 200, 216);
    m.frame = frame;
  }

  drawBuilding(b, now = 0) {
    if (b.type === 'water_mill') this.updateMillWheel(b, now);
    const ctx = this.ctx;
    const foot = this.footprint(b.x, b.y, b.w, b.h);
    const { T, R, B, L, cx } = foot;
    const rect = this.buildingSpriteRect(b, foot);
    if (rect) {
      const { img, x, y, w, h, art } = rect;
      const { pile, baked } = art;
      const fx = b.type === img.teKey ? art.fx : null;
      ctx.drawImage(img, x, y, w, h);

      // Пена в месте контакта водяного колеса с рекой.
      if (b.type === 'water_mill') {
        const wx = x + w * (fx?.[0] ?? 0.23), wy = y + h * (fx?.[1] ?? 0.595);
        this.env.wheel(wx, wy, now);
      }
      // Декоративный штабель брёвен возле погрузочного пункта. У склада не рисуем (t68u, «убери брёвна около склада»):
      // на траве рядом со складом ничего не лежит, брёвна учитываются только в запасе.
      if (b.type === 'loading' && baked !== 'logs_pile' && this.imgs.logs_pile && this.imgs.logs_pile.width) {
        const lp = this.imgs.logs_pile;
        const lw = art.pileWidth || 42, lh = lp.height * lw / lp.width;
        ctx.drawImage(lp, pile ? x + w * pile[0] - lw / 2 : B.x - 54, (pile ? y + h * pile[1] : B.y - 27) - lh, lw, lh);
      }
      // Эпоха 2: белый пар над топящейся Котельной и над пилорамой/питомником, которым хватило пара
      const puff = (b.type === 'boiler' && b.burning) || ((b.type === 'steam_mill' || b.type === 'steam_nursery' || b.type === 'pulp_mill') && b.steamOk);
      if (puff) {
        const px = x + w * (fx?.[0] ?? 0.68), py = y + h * (fx?.[1] ?? 0.18);
        ctx.save();
        for (let i = 0; i < 4; i++) {
          const ph = ((now / 1400 + i * 0.25) % 1);
          ctx.fillStyle = `rgba(245, 245, 240, ${(1 - ph) * 0.55})`;
          ctx.beginPath(); ctx.arc(px + Math.sin(ph * 5 + i) * 6 + ph * 10, py - ph * 46, 5 + ph * 11, 0, 7); ctx.fill();
        }
        ctx.restore();
      }
      if ((b.type === 'water_mill' || b.type === 'stone_market' || b.type === 'steam_mill') && baked !== 'planks_pile' && this.imgs.planks_pile && this.imgs.planks_pile.width) {
        const pp = this.imgs.planks_pile;
        const pw = art.pileWidth || 40, ph = pp.height * pw / pp.width;
        ctx.drawImage(pp, pile ? x + w * pile[0] - pw / 2 : B.x + 14, (pile ? y + h * pile[1] : B.y - 27) - ph, pw, ph);
      }
    } else {
      ctx.fillStyle = '#a0522d'; ctx.fillRect(cx - 50, B.y - 100, 100, 80);
    }
    // Подпись «Название (ур. N)» под зданием — скрыта с 2026-11-29; вернуть: TE.SHOW_BUILDING_LABELS = true или ?labels=1
    if (TE.SHOW_BUILDING_LABELS) this.label(cx, B.y + 12, b.level > 1 ? `${b.def.name} (ур. ${b.level})` : b.def.name, 15);
    if (b.problemBlink) {
      const orange = b.problemBlink === 'orange';
      const why = b.problemShort || (b.problemBlink === 'yellow' ? 'Простаивает: нет сырья' : 'Простаивает');
      this.label(cx, T.y - 16, why, 12, b.problemBlink === 'yellow' ? '#ffe066' : orange ? '#ffc078' : '#ffb4a8', orange ? 'steam' : 'warning');
    } else if (b.problemCode === 'en-route') {
      this.label(cx, T.y - 16, b.problemShort || 'В пути', 13, '#d6ecff', 'clock');
    }
    if (b.exitBlock) this.label(cx, T.y - 34, 'Снеси: нет места для тракта', 12, '#ffb4a8', 'close');
    (this._badges || (this._badges = [])).push([b, cx, B.y]); // значок «внутри рабочий» рисуется поверх всех зданий (п. 3.7)
    if (b.nearRapids) {
      this.label(cx, (T.y + B.y) / 2 - 42, 'Пороги +20%', 13, '#ffe066', 'bolt');
    } else if (b.nearStone) {
      this.label(cx, (T.y + B.y) / 2 - 42, 'Каменная гряда +20%', 13, '#ffe066', 'stone');
    }

    // Индикатор прогресса производственного цикла / ожидания сырья над мастерскими
    if (b.type === 'carpenter' || b.type === 'water_mill' || b.type === 'loading' || b.type === 'nursery' || b.type === 'steam_mill' || b.type === 'pulp_mill' || b.type === 'rail_station') {
      const indX = cx + foot.span * 0.28, indY = T.y + 8;
      const isWorking = !!b.prodWorking;
      const prog = Math.max(0, Math.min(1, b.prodProgress || 0));
      ctx.save();
      ctx.fillStyle = 'rgba(28, 18, 10, 0.82)';
      ctx.beginPath(); ctx.arc(indX, indY, 13, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = isWorking ? 'rgba(106, 150, 52, 0.35)' : 'rgba(224, 173, 74, 0.45)';
      ctx.beginPath(); ctx.arc(indX, indY, 10.5, 0, Math.PI * 2); ctx.stroke();
      if (isWorking) {
        ctx.strokeStyle = '#9be15d';
        ctx.beginPath();
        ctx.arc(indX, indY, 10.5, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.stroke();
      }
      const icoName = !isWorking ? 'clock' : (b.type === 'carpenter' ? 'beams' : (b.type === 'water_mill' || b.type === 'steam_mill') ? 'saw' : b.type === 'nursery' ? 'sapling' : b.type === 'pulp_mill' ? 'paper' : 'wagon');
      const icoImg = TE.iconImg ? TE.iconImg(icoName) : null;
      if (icoImg && icoImg.complete && icoImg.naturalWidth) {
        ctx.drawImage(icoImg, indX - 7.5, indY - 7.5, 15, 15);
      }
      ctx.restore();
    }
  }

  drawTutorialLot({x, y, w, h}) {
    const ctx = this.ctx, z = this.cam.zoom;
    const {T, R, B, L} = this.footprint(x, y, w, h);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(T.x, T.y); ctx.lineTo(R.x, R.y);
    ctx.lineTo(B.x, B.y); ctx.lineTo(L.x, L.y); ctx.closePath();
    ctx.fillStyle = 'rgba(255, 208, 77, .26)'; ctx.fill();
    ctx.lineWidth = 4 / z; ctx.strokeStyle = 'rgba(82, 48, 13, .8)'; ctx.stroke();
    ctx.lineWidth = 2 / z; ctx.strokeStyle = '#ffdb75'; ctx.stroke();
    // Trace each shared edge once, even on rectangular plots.
    ctx.beginPath();
    const line = (a, b) => { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); };
    for (let i = 1; i < w; i++) line(this.toScreen(x + i, y), this.toScreen(x + i, y + h));
    for (let j = 1; j < h; j++) line(this.toScreen(x, y + j), this.toScreen(x + w, y + j));
    ctx.lineWidth = 1.5 / z; ctx.strokeStyle = 'rgba(255, 242, 181, .92)'; ctx.stroke();
    ctx.restore();
  }

  drawGuide(tiles, now) {
    const ctx = this.ctx;
    const pulse = 0.22 + 0.18 * Math.sin(now / 220);
    ctx.save();
    tiles.forEach((t, i) => {
      const tile = this.map.at(t.x, t.y);
      const done = tile && (this.guideKind === 'stone_road' ? tile.obj === TE.OBJ.ROAD_STONE : TE.isRoadObj(tile.obj));
      const T = this.toScreen(t.x, t.y), R = this.toScreen(t.x + 1, t.y), B = this.toScreen(t.x + 1, t.y + 1), L = this.toScreen(t.x, t.y + 1);
      ctx.beginPath(); ctx.moveTo(T.x, T.y); ctx.lineTo(R.x, R.y); ctx.lineTo(B.x, B.y); ctx.lineTo(L.x, L.y); ctx.closePath();
      ctx.fillStyle = done ? 'rgba(90, 170, 70, 0.28)' : `rgba(255, 214, 90, ${0.34 + pulse})`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = done ? '#8dcf6a' : '#ffd56a';
      ctx.stroke();
      if (!done) this.label((L.x + R.x) / 2, (T.y + B.y) / 2, String(i + 1), 16, '#fff6d8');
    });
    ctx.restore();
  }

  // Превью размещения постройки на сетке
  // Призрачный силуэт будущего здания: спрайт того же уровня, что у уже построенных такого типа, залитый болотно-зелёным.
  drawGhostSilhouette(g, def) {
    const [w, h] = def.size;
    const rect = this.buildingSpriteRect({ ...g, def, w, h });
    if (!rect) return;
    const sil = this.ghostTint(rect.img.teKey, rect.img);
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.68;
    ctx.drawImage(sil, rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  }
  ghostTint(key, img) {
    const cache = this._ghostSil || (this._ghostSil = {});
    if (cache[key]) return cache[key];
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#56763a';   // болотно-зелёный, один цвет на весь силуэт
    x.fillRect(0, 0, c.width, c.height);
    return (cache[key] = c);
  }

  drawGhost(g) {
    const ctx = this.ctx, def = g.type === 'shovel' ? { size: [1, 1] } : TE.BUILDINGS[g.type]; if (!def) return;
    const [w, h] = def.size;
    const { T, R, B, L } = this.footprint(g.x, g.y, w, h);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(T.x, T.y); ctx.lineTo(R.x, R.y); ctx.lineTo(B.x, B.y); ctx.lineTo(L.x, L.y); ctx.closePath();
    ctx.fillStyle = g.ok ? 'rgba(80, 220, 100, 0.35)' : 'rgba(235, 70, 60, 0.42)';
    ctx.fill();
    ctx.strokeStyle = g.ok ? '#6bff84' : '#ff6b6b';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (g.type !== 'shovel' && !def.isRoad) this.drawGhostSilhouette(g, def);
    const cx = (L.x + R.x) / 2;
    if (g.nearRapids && g.ok) this.label(cx, T.y - 12, 'Бонус порогов +20%!', 14, '#ffe066', 'bolt');
    else if (g.nearStone && g.ok) this.label(cx, T.y - 12, 'Каменная гряда: +20% камня!', 14, '#ffe066', 'stone');
    else if (g.type === 'shovel' && g.ok) { const gt = this.map.at(g.x, g.y), st = gt && gt.obj === TE.OBJ.ROAD_STONE, rl = gt && gt.obj === TE.OBJ.ROAD_RAIL;
      this.label(cx, T.y - 12, rl ? 'Убрать рельсы: +5 монет, +½ камня' : st ? 'Убрать клетку: +½ камня' : 'Убрать клетку: +1 монета', 13, '#d9f5c0', 'shovel'); }
    else if (!g.ok && g.reason) this.label(cx, T.y - 10, g.reason, 13, '#ffb3b3');
    ctx.restore();
  }

  label(x, y, text, size = 16, color = '#fff', icon = null) {
    if (this._labelQ) { this._labelQ.push([x, y, text, size, color, icon]); return; }   // t68u: подписи зданий — после рабочих
    const ctx = this.ctx; ctx.font = `bold ${size}px system-ui`; ctx.textAlign = 'center';
    const img = icon && TE.iconImg ? TE.iconImg(icon) : null;
    if (img && img.complete && img.naturalWidth) {
      // Иконка слева от текста (вместо эмодзи), текст смещается вправо на половину иконки
      const isz = Math.round(size * 1.55), gap = 4, tw = ctx.measureText(text).width;
      const left = x - (tw + isz + gap) / 2, top = y - size * 0.4 - isz / 2;
      ctx.fillStyle = 'rgba(30, 20, 12, 0.72)';
      ctx.beginPath(); ctx.arc(left + isz / 2, top + isz / 2, isz / 2, 0, 7); ctx.fill();
      ctx.drawImage(img, left - 1, top - 1, isz + 2, isz + 2);
      x = left + isz + gap + tw / 2;
    }
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  // Один кадр для здания, тени, предпросмотра, выбора и перекрытия рабочих.
  // ax, ay — точка B в долях кадра. Масштаб единый по обеим осям.
  buildingSpriteRect(b, foot = this.footprint(b.x, b.y, b.w, b.h)) {
    const animated = b.type === 'water_mill' && this._millWheels?.get(b)?.sprite;
    const img = animated || this.imgs[this.getBuildingSpriteKey(b)] || this.imgs[b.def.sprite];
    if (!img || !img.width) return null;
    const a = window.ART_REGISTRATION?.[img.teKey];
    // Запасной рисунок может быть короче участка (старая хижина, запасной пункт для станции).
    // Для старой хижины на длинном участке совмещаем боковую ступень с выходом. Сами клетки прежние.
    if (a?.plan && (a.plan[0] !== b.w || a.plan[1] !== b.h)) {
      const [pw, ph] = a.plan, k = Math.min(b.w / pw, b.h / ph);
      foot = this.footprint(b.x + (b.w - pw * k) / 2, b.y + (b.h - ph * k) * (a.alignY ?? 0.5), pw * k, ph * k);
    }
    const w = foot.span * (a?.scale || 1.18), h = img.height * w / img.width;
    const x = a ? foot.B.x - a.ax * w : foot.cx - w / 2;
    return { img, x, y: foot.B.y - (a?.ay || (b.type === 'carpenter' ? 0.92 : 0.935)) * h, w, h, art: a || {} };
  }
  forestRect(img, cx, cy, sc) {
    const a = window.ART_REGISTRATION?.[img.teKey] || {
      tree_oak: { width: 98, crown: 98, ax: .53, ay: .915 },
      tree_spruce: { width: 72, crown: 72, ax: .53, ay: .91 },
      sapling: { width: 52, ax: .5, ay: .92 }, stump: { width: 44, ax: .51, ay: .76 }
    }[img.teKey];
    const w = a.width * sc, h = w * img.height / img.width;
    return { img, x: cx - w * a.ax, y: cy - h * a.ay, w, h, baseY: cy, crown: (a.crown || a.width) * sc };
  }
  treeSpriteRect(t) {
    const oak = t.obj === TE.OBJ.RARE_TREE || TE.hash2(t.x, t.y, 777) < 0.3, img = this.imgs[oak ? 'tree_oak' : 'tree_spruce'];
    if (!img || !img.width) return null;
    const p = this.toScreen(t.x, t.y);
    return this.forestRect(img, p.x + (t.ox || 0), p.y + this.TH / 2 + (t.oy || 0), 0.84 + (t.variant % 7) / 22);
  }
  spriteHit(rect, p) {
    if (!rect) return false;
    const u = (p.x - rect.x) / rect.w, v = (p.y - rect.y) / rect.h;
    if (!(u >= 0 && v >= 0 && u < 1 && v < 1)) return false;
    if (this._noPixelRead) return false;
    if (!this._pick) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      this._pick = c.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this._pick, img = rect.img;
    ctx.clearRect(0, 0, 1, 1);
    ctx.drawImage(img, Math.floor(u * img.width), Math.floor(v * img.height), 1, 1, 0, 0, 1, 1);
    try { return ctx.getImageData(0, 0, 1, 1).data[3] > 20; }
    catch (e) {
      if (e.name !== 'SecurityError') throw e;
      this._noPixelRead = true; // file:// — выбор по самой клетке
      return false;
    }
  }
  // A ray from the feet towards the camera increases both grid coordinates.
  // Crossing either front face puts the entire pose in front of the lot.
  // At the two side corners use the projected corner depth for eave overlap.
  behindBuilding(w, b) {
    const x = b.x + b.w, y = b.y + b.h;
    if (w.x >= x && w.y < b.y) return w.x - x < b.y - w.y;
    if (w.y >= y && w.x < b.x) return w.y - y < b.x - w.x;
    return w.x < x && w.y < y;
  }
  // Both trades stop at the same .92 waypoint. Frame the hands and axe on
  // opposite sides of the trunk, even if a planter waits for the next cut.
  // The final approach and the return through the tile centre blend the
  // contact offset by distance. Do not write presentation data to the save.
  workerScreen(w) {
    const p = this.toScreen(w.x,w.y);
    if (!TE.WORKER_V2 || !this.imgs.worker2_idle_front?.width) return p;
    const walking = w.state === 'walk';
    const approach = w.target && (!walking || w.pathI === w.movePath?.length - 1);
    if (!approach && (w.job && w.role !== 'forester' || walking && w.pathI !== 0)) return p;
    const t = approach ? w.target : this.map.at(Math.floor(w.x),Math.floor(w.y));
    if (!t || t.side !== 'south' ||
        ![TE.OBJ.TREE,TE.OBJ.RARE_TREE,TE.OBJ.STUMP].includes(t.obj)) return p;
    const d = Math.hypot(t.x+.92-w.x,t.y+.92-w.y);
    // An unrelated walk past a tree must keep the exact route.
    if (!approach && d > .001 && (!walking || !w.movePath ||
        w.movePath[0]?.x !== t.x+.5 || w.movePath[0]?.y !== t.y+.5)) return p;
    const u = 1 - d / Math.hypot(.42,.42);
    if (u <= 0) return p;
    const planting = w.role === 'forester';
    // The rear swing reaches 36 world pixels to the left. The mirrored
    // planting pose extends the root ball 10 px right and 14 px upwards.
    const x = (t.ox || 0) + (planting ? -13 : 35);
    const y = Math.min(14 + (t.oy || 0), 31 - Math.abs(x)*.5);
    p.x += x*u;
    p.y += (y - .42*this.TH)*u;
    if (!walking) p.facing = planting ? 3 : 2;
    return p;
  }

  // Sample the displayed pose on a wall click. Do not advance its walk phase.
  workerHit(w, x, y, now) {
    if (!this._workerPick) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      this._workerPick = c.getContext('2d', { willReadFrequently: true });
    }
    const pick = this._workerPick, keep = this.ctx;
    pick.resetTransform(); pick.clearRect(0, 0, 1, 1);
    pick.translate(-x, -y);
    this.ctx = pick;
    try {
      this.drawWorkers(now, [{ ...w }]);
      return pick.getImageData(0, 0, 1, 1).data[3] > 100;
    } catch (e) {
      // A file:// canvas can be opaque to the sampler. Keep wall picking.
      if (e.name === 'SecurityError') return false;
      throw e;
    } finally { this.ctx = keep; }
  }
  // Only actual foreground silhouettes can cut into the moving sprite.
  drawWorkersOccluded(now) {
    const list = (this.workers || []).filter(w => !w.inHut && !w.insideUid);
    if (!list.length) return;
    list.sort((a, c) => (a.x + a.y) - (c.x + c.y));
    const ctx = this.ctx, m = ctx.getTransform(), fog = this.fog;
    for (const w of list) {
      const p = this.workerScreen(w);
      const bx0 = p.x - 56, by0 = p.y - 104, bw = 112, bh = 120;   // кадр рабочего с бревном и тенью (мировые px при зуме 1)
      if (fog && fog.get(Math.floor(w.x), Math.floor(w.y)) === 0) continue;
      const occ = [], bridge = this.map.bridge;
      if (this.env?.rail && w.x >= bridge.x && w.x < bridge.x + bridge.w &&
          w.y >= Math.floor(bridge.y0) && w.y < Math.ceil(bridge.y1)) occ.push(this.env.rail);
      for (const b of this.map.buildings) {
        if (fog && fog.get && fog.get(b.x + b.w - 1, b.y + b.h - 1) !== 2) continue;   // здание не нарисовано (туман)
        if (!this.behindBuilding(w, b)) continue;
        const r = this.buildingSpriteRect(b); if (!r) continue;
        if (r.x > bx0 + bw || r.x + r.w < bx0 || r.y > by0 + bh || r.y + r.h < by0) continue;
        occ.push(r);
      }
      // t70u: деревья, чья подошва ствола ниже ступней рабочего (ближе к зрителю), закрывают его кроной и стволом.
      // Смотрим только клетки рядом впереди рабочего: крона дерева выше 3 рядов клеток не достаёт.
      const fx = Math.floor(w.x), fy = Math.floor(w.y), O = TE.OBJ;
      for (let ty = fy - 1; ty <= fy + 4; ty++) for (let tx = fx - 1; tx <= fx + 4; tx++) {
        const t = this.map.at(tx, ty);
        if (!t || (t.obj !== O.TREE && t.obj !== O.RARE_TREE)) continue;
        if (fog && fog.get && fog.get(tx, ty) !== 2) continue;
        const r = this.treeSpriteRect(t); if (!r || r.baseY <= p.y + 0.5) continue;
        if (r.x > bx0 + bw || r.x + r.w < bx0 || r.y > by0 + bh || r.y + r.h < by0) continue;
        occ.push(r);
      }
      if (!occ.length) { this.drawWorkers(now, [w]); continue; }
      // Рабочий рисуется в маленький буфер, из него вырезаются (destination-out) пиксели зданий перед ним, буфер — на карту.
      // Так закрытая зданием часть не видна вовсе (без «призрачного» контура), а остальное на карте не перерисовывается.
      const dx = Math.floor(m.a * bx0 + m.e), dy = Math.floor(m.d * by0 + m.f);
      const W = Math.ceil(bw * m.a) + 2, H = Math.ceil(bh * m.d) + 2;
      if (W <= 2 || H <= 2) continue;
      const off = this._occBuf || (this._occBuf = document.createElement('canvas'));
      if (off.width < W) off.width = W; if (off.height < H) off.height = H;
      const o = off.getContext('2d');
      o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, off.width, off.height);
      o.setTransform(m.a, 0, 0, m.d, m.e - dx, m.f - dy);
      const keep = this.ctx; this.ctx = o;
      try { this.drawWorkers(now, [w]); } finally { this.ctx = keep; }
      o.globalCompositeOperation = 'destination-out';
      for (const r of occ) o.drawImage(r.img, r.x, r.y, r.w, r.h);
      o.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(off, 0, 0, W, H, dx, dy, W, H); ctx.restore();
    }
  }

  // Видимые рабочие по диагоналям отрисовки (баг 4). Слот = диагональ клетки под ногами; если рабочий стоит
  // ЗА зданием (x < правого края и y < нижнего края следа, рядом по экрану) — слот меньше диагонали, на которой рисуется здание,
  // если ПЕРЕД ним — не меньше. Внутри здания (insideUid) и в хижине (inHut) рабочих не рисуем.
  workerBuckets(maxS) {
    const out = new Map(); if (!this.workers || !this.workers.length) return out;
    for (const w of this.workers) {
      if (w.inHut || w.insideUid) continue;
      let slot = Math.floor(w.x) + Math.floor(w.y), lo = -1e9, hi = 1e9;
      for (const b of this.map.buildings) {
        if (w.x < b.x - 3 || w.y < b.y - 3 || w.x > b.x + b.w + 1.5 || w.y > b.y + b.h + 1.5) continue;
        const sb = b.x + b.w - 1 + b.y + b.h - 1;
        if (w.x < b.x + b.w && w.y < b.y + b.h) hi = Math.min(hi, sb - 1); else lo = Math.max(lo, sb);
      }
      // Рисуем как можно позже (прямо перед зданием, за которым стоит): деревья и прочие объекты рабочего не прячут,
      // иначе при рубке его закрывали кроны соседних деревьев. Прячут только здания (баг 4).
      slot = hi; void lo;
      slot = Math.max(0, Math.min(maxS, slot));
      if (!out.has(slot)) out.set(slot, []);
      out.get(slot).push(w);
    }
    for (const l of out.values()) l.sort((a, c) => (a.x + a.y) - (c.x + c.y));
    return out;
  }

  // Отрисовка дровосеков и лесничих артели (все 16 кадров woodcutter_00..15 по 4 изометрическим направлениям)
  // Ступни — ровно в точке рабочего (w.x, w.y): центр клетки = клетка + 0.5 (баг 3; раньше добавлялось ещё TH/2 — шли по нижним углам клеток).
  drawWorkers(now, list) {
    const ctx = this.ctx;
    const v2 = TE.WORKER_V2 && this.imgs.worker2_idle_front && this.imgs.worker2_idle_front.width;
    for (const w of (list || this.workers)) {
      if (w.inHut || w.insideUid) continue;
      const p = this.workerScreen(w);
      const sx = p.x, sy = p.y;
      if (v2) { this.drawWorkerV2(w, now, sx, sy, p.facing); continue; }
      const isForester = w.role === 'forester';
      const bob = w.state === 'walk' ? Math.abs(Math.sin(now / 95 + w.id * 2)) * 3.0 : 0;
      const swing = (w.state === 'chop' || w.state === 'plant') ? Math.sin(now / 85 + w.id) * 0.16 : 0;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      const dw0 = Math.round(this.TW * 0.44);
      ctx.beginPath(); ctx.ellipse(sx, sy + 2, Math.round(dw0 * 0.22), Math.round(dw0 * 0.1), 0, 0, 7); ctx.fill();

      // Выбор ряда из 4 изометрических направлений (0: ЮВ, 4: ЮЗ, 8: СЗ, 12: СВ) + 4 фазы шага
      const dirRow = w.dirRow != null ? w.dirRow : (w.dirX < 0 ? 1 : 0);
      const stepIdx = (w.state === 'walk' || w.state === 'chop' || w.state === 'plant')
        ? (Math.floor(now / 145 + w.id * 3) % 4)
        : 0;
      let frameIdx = dirRow * 4 + stepIdx;
      // В листе woodcutter_11 дублирует ЮВ-кадр, поэтому для 4-й фазы СЗ используем кадр 9
      if (frameIdx === 11) frameIdx = 9;
      const frameKey = 'woodcutter_' + String(frameIdx).padStart(2, '0');
      const img = this.imgs[frameKey] || this.imgs.woodcutter_00 || this.imgs.woodcutter_0;

      if (img && img.width) {
        const dw = Math.round(this.TW * 0.44), dh = img.height * dw / img.width;
        ctx.translate(sx, sy - bob);
        if (swing) ctx.rotate(swing);
        ctx.drawImage(img, -dw / 2, -dh * 0.88, dw, dh);

        // Если это Лесничий из Питомника и он несёт саженец — рисуем саженец в руках
        if (isForester && this.imgs.sapling && this.imgs.sapling.width) {
          const sp = this.imgs.sapling;
          const sw = 19, sh = sp.height * sw / sp.width;
          ctx.drawImage(sp, 8, -dh * 0.62, sw, sh);
        }
        // Если дровосек только что срубил дерево — коротко отображаем бревно за плечом
        if (!isForester && w.carryAmount > 0 && this.imgs.logs_pile && this.imgs.logs_pile.width) {
          const lp = this.imgs.logs_pile;
          const lw = 20, lh = lp.height * lw / lp.width;
          ctx.drawImage(lp, -lw * 0.35, -dh * 0.68, lw, lh);
        }
        // При рубке дерева рисуем летящие щепки
        if (w.state === 'chop') {
          for (let c = 0; c < 3; c++) {
            const cp = ((now / 220 + c * 0.33) % 1);
            const cxOff = (c - 1) * 10 * cp, cyOff = -22 - Math.sin(cp * Math.PI) * 12;
            ctx.fillStyle = `rgba(229, 167, 100, ${1 - cp})`;
            ctx.fillRect(cxOff, cyOff, 4, 3);
          }
        }
      } else {
        ctx.fillStyle = isForester ? '#557d2a' : '#d9822b';
        ctx.beginPath(); ctx.arc(sx, sy - 14 - bob, 7, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
  }

  // Рабочие (assets/characters): кадр 168×192 хранится в 2x, ступни в (84,166).
  // front нарисован лицом на ЮЗ (dirRow 1), back — спиной на СЗ (dirRow 2); ЮВ (0) и СВ (3) — зеркало по горизонтали.
  // Ходьба/бревно: фаза по пройденному пути (6 кадров на WALK_CYCLE клетки) — ноги не скользят при любой скорости.
  // Между замахом (1) и ударом (2) лежат позы 3 и 4. Удар и звук остаются на 360 мс.
  // Ожидание: idle (опирается на топор), с бревном — hold (стоит с бревном на плече).
  drawWorkerV2(w, now, sx, sy, facing) {
    const ctx = this.ctx, I = this.imgs;
    const isForester = w.role === 'forester';
    const row = facing ?? w.dirRow ?? (w.dirX < 0 ? 1 : 0);
    const side = (row === 0 || row === 1) ? 'front' : 'back';
    const mirror = row === 0 || row === 3;
    const carrying = !isForester && w.carryAmount > 0;
    // накопление пройденного пути (в клетках) для фазы шага
    if (w._px == null) { w._px = w.x; w._py = w.y; w._walkPh = (w.id || 0) * 0.37; }
    const moved = Math.hypot(w.x - w._px, w.y - w._py);
    if (moved < 0.6) w._walkPh += moved;
    w._px = w.x; w._py = w.y;
    const diagonal = side === 'front' ? 'sw' : 'nw';
    let key, chipAge = -1, pose;
    if (w.state === 'walk') {
      const cyc = carrying ? 1.0 : 1.1;
      const f = Math.floor((w._walkPh % cyc) / cyc * 6) % 6;
      const gait = carrying ? 'carry' : 'walk';
      const dk = `worker2_${gait}_${diagonal}_${f}`;
      key = TE.WORKER_DIRS !== false && I[dk]?.width ? dk : `worker2_${gait}_${side}_${f}`;
      if (isForester) pose = `worker2_plant_${diagonal}_${f}`;
    } else if (w.state === 'chop') {
      const t = (now + (w.id || 0) * 211) % 760;
      const f = t < 90 ? 0 : t < 220 ? 1 : t < 300 ? 3 : t < 360 ? 4 :
                t < 530 ? 2 : t < 615 ? 4 : t < 685 ? 3 : 1;
      key = `worker2_chop_${side}_${f}`;
      if (!I[key]?.width) key = `worker2_chop_${side}_1`;
      if (t >= 360) chipAge = (t - 360) / 400;
    } else {
      key = `worker2_${carrying ? 'hold' : 'idle'}_${side}`;
      if (isForester) {
        const t = Math.max(0, Math.min(1, (w.chopUntil - now) / 720));
        const bend = w.state === 'plant' ? Math.sin(Math.PI * t) ** 2 : 0;
        pose = `worker2_plant_${side}_${bend > .74 ? 2 : bend > .2 ? 1 : 0}`;
      }
    }
    // All cycles are authored left-facing, including the loaded rear views.
    // A planted sapling is part of the pose so it cannot drift off the hands.
    const sprout = pose && I[pose]?.width;
    const img = sprout ? I[pose] : I[key]?.width ? I[key] : I.worker2_idle_front;
    const K = 0.5, AX = 84, AY = 166;                 // кадр в 2x -> мировые px при зуме 1
    ctx.save();
    // одна мягкая тень под ногами (в кадрах тени нет)
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath(); ctx.ellipse(sx, sy + 1, 13, 5.5, 0, 0, 7); ctx.fill();
    ctx.translate(sx, sy);
    // Small, non-synchronous rest gesture. Rotate about the planted foot.
    // A sapling is lowered once in the planting interval, never while walking.
    const phase = (now + (w.id || 0) * 1741) % 6900;
    const idle = w.state === 'idle' && phase < 1580 ? Math.sin(Math.PI * phase / 1580) ** 2 : 0;
    if (mirror) ctx.scale(-1, 1);
    if (idle) ctx.rotate((side === 'front' ? -1 : 1) * .018 * idle);
    ctx.drawImage(img, -AX * K, -AY * K, img.width * K, img.height * K);
    if (isForester && !sprout && I.sapling?.width) {
      const sp = I.sapling, sw = 17, sh = sp.height * sw / sp.width;
      // The held sprout follows the forester. Keep the original lighting.
      ctx.translate(side === 'front' ? -14 : 6, -52);
      if (mirror) ctx.scale(-1, 1);
      ctx.drawImage(sp, -sw / 2, 0, sw, sh);
    }
    ctx.restore();
    const ms = mirror ? -1 : 1;
    // щепки из точки удара (лезвие топора в кадре chop_2)
    if (chipAge >= 0 && chipAge < 1) {
      const hx = sx + ms * (12 - AX) * K, hy = sy + ((side === 'front' ? 146 : 74) - AY) * K;
      for (let c = 0; c < 4; c++) {
        const a = -Math.PI / 2 + (c - 1.5) * 0.55;
        const dist = 6 + chipAge * 16, x = hx + Math.cos(a) * dist * 0.8 + ms * -chipAge * 4, y = hy + Math.sin(a) * dist * 0.7 + chipAge * chipAge * 14;
        ctx.fillStyle = `rgba(229, 167, 100, ${1 - chipAge})`;
        ctx.fillRect(x - 1.5, y - 1, 3.5, 2.5);
      }
    }
  }

  // Occupied building badge shares the DOM icon cache.
  insideIcon() { return TE.iconImg('workerMarker'); }
  drawInsideBadge(b, cx, by) {
    let n = 0; for (const w of this.workers || []) if (w.insideUid === b.uid) n++;
    if (!n) return;
    const ctx = this.ctx, ico = this.insideIcon(), r = 11, x = cx, y = by - this.TH * 0.6; // у переднего угла здания, по центру
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.arc(x + 1, y + 2, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#5c7f2a'; ctx.strokeStyle = '#2f4514'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    if (ico.complete && ico.naturalWidth) ctx.drawImage(ico, x - 8, y - 8.5, 16, 16);
    const slots = (b.def && b.def.staffSlot) || 0;
    if (slots > 1) {
      // Смена из нескольких рабочих: «n/N», неполная — жёлтая плашка
      const txt = `${n}/${slots}`, bx = x + r * 0.85 + 4, bY = y - r * 0.8;
      ctx.font = '800 10px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = n < slots ? '#c98a1e' : '#7a4d0c';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx - 11, bY - 7, 22, 14, 7) : ctx.rect(bx - 11, bY - 7, 22, 14); ctx.fill();
      ctx.fillStyle = '#fff6dc'; ctx.fillText(txt, bx, bY + 0.5);
    } else if (n > 1) {
      ctx.font = '800 11px Nunito, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffe7b0'; ctx.strokeStyle = '#3a2410'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x + r * 0.85, y - r * 0.8, 7.5, 0, 7); ctx.fillStyle = '#7a4d0c'; ctx.fill();
      ctx.fillStyle = '#fff6dc'; ctx.fillText(String(n), x + r * 0.85, y - r * 0.8 + 0.5);
    }
    ctx.restore();
  }

  // Добавление и отрисовка всплывающих индикаторов выработки/добычи над тайлами и зданиями
  addPopup(tx, ty, text, icon = null, color = '#ffe7b0') {
    if (!this.popups) this.popups = [];
    if (this.popups.length > 28) this.popups.shift();
    this.popups.push({
      tx, ty, text, icon, color,
      t0: (window.TE && TE.game && TE.game.simClock) ? TE.game.simClock() : performance.now(),
      dur: 1450,
    });
  }

  drawPopups(now) {
    const ctx = this.ctx;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      const age = now - p.t0;
      if (age >= p.dur) {
        this.popups.splice(i, 1);
        continue;
      }
      const k = age / p.dur;
      const alpha = k < 0.18 ? (k / 0.18) : (1 - Math.pow((k - 0.18) / 0.82, 1.6));
      const lift = 18 + k * 34;
      const scr = this.toScreen(p.tx, p.ty);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      this.label(scr.x, scr.y - lift, p.text, 15, p.color, p.icon);
      ctx.restore();
    }
  }
};
