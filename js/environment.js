// World-space layers only. Tile ownership, paths, placement and the simulation never read these caches.
TE.Environment = class {
  constructor(renderer) {
    this.r = renderer;
    this.art = window.ENVIRONMENT_ART;
    const { map, river } = renderer, R = TE.RIVER_HALF;
    this.axis = river.filter(p => p.x >= 0 && p.x <= map.W);
    this.channel = new Path2D();
    for (const sign of [-1, 1]) {
      for (const p of sign < 0 ? this.axis : this.axis.slice().reverse()) {
        const q = renderer.toScreen(p.x, p.y + sign * R);
        this.channel.lineTo(q.x, q.y);
      }
    }
    this.channel.closePath();
    this.strips = new Map();
    this.clouds = this.cloudField(11, false);
    this.veil = this.cloudField(91, true);
  }

  surface(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  // Cache in grid coordinates at 96 px/cell. Only these narrow 8-cell sections get
  // high resolution. Sample the painted strips along the same piecewise axis as the clip.
  bed(start, end) {
    const { imgs } = this.r, n = 96, R = TE.RIVER_HALF;
    const ys = this.axis.slice(start * 4, end * 4 + 1).map(p => p.y);
    const top = Math.floor(Math.min(...ys) - R - 1.5);
    const bottom = Math.ceil(Math.max(...ys) + R + 1.5);
    const c = this.surface((end - start) * n + 2, (bottom - top) * n), g = c.getContext('2d');
    const column = (im, u, x, y, h) => {
      if (im?.width) g.drawImage(im, Math.floor((u - Math.floor(u)) * im.width), 0, 1, im.height, x, y, 1, h);
    };
    g.fillStyle = '#347877';
    for (let i = 0; i < c.width; i++) {
      const dx = (i - .5) / n, x = start + dx;
      const j = Math.max(0, Math.min(ys.length - 2, Math.floor(dx * 4)));
      const cy = (ys[j] + (ys[j+1] - ys[j]) * (dx * 4 - j) - top) * n;
      const lo = cy - R * n, hi = cy + R * n;
      if (imgs.river_bed?.width) column(imgs.river_bed, x / 8.7, i, lo, 2 * R * n);
      else g.fillRect(i, lo, 1, 2 * R * n);
      // The wet edge on both plates is at v=.68. Vary the thickness away from
      // that fixed line. No translation of the channel or camera-dependent jitter.
      const sun = n * (1.54 + .22 * Math.sin(x * 1.77) + .17 * Math.sin(x * .67));
      const shade = n * (1.49 + .21 * Math.cos(x * 1.34) + .2 * Math.sin(x * .85));
      column(imgs.bank_light, x / 6.55 + .027 * Math.sin(x * 1.04), i, lo - sun * .68, sun);
      column(imgs.bank_dark, x / 7.4 + .43 + .029 * Math.cos(x * .82), i, hi - shade * .32, shade);
    }
    // Project once. Repeated frames then use only axis-aligned blits.
    const X = this.r.TW / 2, Y = this.r.TH / 2, scale = 1.375;
    const margin = R + 1.55;
    const p = this.r.toScreen(start, ys[0]), q = this.r.toScreen(end, ys[ys.length-1]);
    const left = p.x - margin * X, up = p.y - margin * Y;
    const out = this.surface(Math.ceil((q.x-p.x+2*margin*X)*scale), Math.ceil((q.y-p.y+2*margin*Y)*scale));
    const blit = out.getContext('2d');
    blit.setTransform(X*scale,Y*scale,-X*scale,Y*scale,-left*scale,-up*scale);
    blit.drawImage(c, start - 1/n, top, end - start + 2/n, bottom - top);
    c.width = c.height = 0;
    const result = { c: out, left, up, width: out.width / scale, height: out.height / scale };
    this.strips.set(start, result);
    return result;
  }

  river(now) {
    const r = this.r, { ctx, cam, canvas, map, imgs } = r;
    const dx = canvas.width / (cam.zoom * 2), dy = canvas.height / (cam.zoom * 2);
    const visible = (x, margin) => {
      const p = r.toScreen(x, TE.riverY(x));
      return Math.abs(p.x - cam.x) <= dx + margin && Math.abs(p.y - cam.y) <= dy + margin / 2;
    };
    const X = r.TW / 2, Y = r.TH / 2;
    const visibleWater = r.fogLayer.channel;
    if (!visibleWater.some(Boolean)) return;
    ctx.save();
    r.mapPath(ctx); ctx.clip();
    for (let x = 0; x < map.W; x += 8) {
      const end = Math.min(map.W, x + 8);
      if (!visibleWater.slice(x, end).some(Boolean) || !visible((x + end) / 2, 650)) continue;
      const { c, left, up, width, height } = this.strips.get(x) || this.bed(x, end);
      ctx.drawImage(c, left, up, width, height);
    }
    ctx.restore();
    // UV advection. Split the source rectangle at the repeat seam if a strip
    // straddles the wrap. Only the UVs move, never the bank or the water clip.
    const t = now / 1000, R = TE.RIVER_HALF;
    ctx.save(); ctx.clip(this.channel);
    for (let j = 0; j < this.axis.length - 1; j += 6) {
      const a = this.axis[j], b = this.axis[Math.min(j + 6, this.axis.length - 1)];
      if (!visibleWater[Math.floor(a.x + .75)] || !visible(a.x + .75, 265)) continue;
      const slope = (b.y - a.y) / (b.x - a.x);
      ctx.save();
      ctx.transform(X * (1 - slope), Y * (1 + slope), -X, Y, (a.x - a.y) * X, (a.x + a.y) * Y);
      const flow = (img, period, speed, alpha, shift) => {
        if (!img?.width) return;
        const u = (a.x - t * speed) / period, width = b.x - a.x + .006;
        const x = u - Math.floor(u), split = Math.min(width, (1 - x) * period);
        ctx.globalAlpha = alpha;
        const pass = (src, dst, w) => ctx.drawImage(img, src * img.width, 0, w / period * img.width,
          img.height, dst, -R + shift, w, R * 2);
        pass(x, 0, split);
        if (width > split) pass(0, split, width - split);
      };
      flow(imgs.river_bed, 11.2, .245, .32, .11 * Math.sin(t * .63 + a.x * .31));
      flow(imgs.river_ripples, 7.65, .79, .67, .19 * Math.sin(t * .91 + a.x * .21));
      ctx.restore();
    }
    ctx.restore();
    if (visible(map.W, 315)) this.falls(t);
  }

  falls(t) {
    const { ctx, imgs, map, DEPTH, TW, TH } = this.r, R = TE.RIVER_HALF;
    const p = this.r.toScreen(map.W, TE.riverY(map.W) - R);
    ctx.save();
    // Rotate the flow down the exposed lip on the SE wall of the island.
    ctx.transform(0, 1, -1, TH / TW, p.x, p.y);
    ctx.beginPath(); ctx.rect(-1, 0, DEPTH + 1, R * TW); ctx.clip();
    ctx.fillStyle = '#30595d'; ctx.fill();
    for (const [im, speed, alpha] of [[imgs.river_bed, 38, .82], [imgs.river_ripples, 80, .85]]) {
      if (!im?.width) continue;
      const x = (t * speed % 310) - 310;
      ctx.globalAlpha = alpha;
      for (let i = -1; i <= 1; i++) ctx.drawImage(im, x + 310 * i, 0, 310.5, R * TW);
    }
    const shade = ctx.createLinearGradient(0, 0, DEPTH, 0);
    shade.addColorStop(0, '#c5ede960'); shade.addColorStop(.22, '#24465210'); shade.addColorStop(1, '#193c508a');
    ctx.globalAlpha = 1; ctx.fillStyle = shade; ctx.fillRect(0, 0, DEPTH, R * TW);
    ctx.restore();
  }

  // Each wake is painted horizontally in local flow space. Project its velocity
  // along the river derivative at the contact, and fade both ends of each pass.
  wake(px, py, width, id, now) {
    const { ctx, imgs, TW, TH } = this.r, im = imgs.river_wakes;
    if (!im?.width) return;
    const x = px / TW + py / TH, slope = (TE.riverY(x + .1) - TE.riverY(x - .1)) * 5;
    const angle = Math.atan2((1 + slope) * TH, (1 - slope) * TW);
    const cw = im.width / 2, ch = im.height / 2;
    // Limit the expensive antialiased clips to the wake itself.
    ctx.save(); ctx.beginPath();
    ctx.rect(px - width * .6, py - width * .6, width * 1.8, width * 1.8); ctx.clip();
    ctx.clip(this.channel);
    if (this.r.fogLayer) ctx.clip(this.r.fogLayer.open, 'evenodd');
    ctx.translate(px, py); ctx.rotate(angle);
    for (let k = 0; k < 2; k++) {
      const phase = (now / (1720 + id % 3 * 111) + id * .34 + k * .5) % 1;
      const size = width * (.87 + phase * .28), h = size * ch / cw;
      ctx.globalAlpha = .86 * Math.sin(Math.PI * phase) ** 2;
      ctx.drawImage(im, (id % 2) * cw, (id >> 1 & 1) * ch, cw, ch,
        size * (-.37 + .27 * phase), -h / 2, size, h);
    }
    ctx.restore();
  }

  wheel(wx, wy, now) {
    const r = this.r, x = wx / r.TW + wy / r.TH, y = wy / r.TH - wx / r.TW;
    const mid = TE.riverY(x), offset = Math.min(TE.RIVER_HALF - .15, Math.abs(y - mid));
    const q = r.toScreen(x, mid + Math.sign(y - mid) * offset);
    this.wake(q.x, q.y, 74, 2, now);
  }

  rapids(cx, cy, tile, now) {
    const { imgs, ctx } = this.r, im = imgs.river_stones;
    if (!im?.width) {
      const old = imgs.rapids_0;
      if (old?.width) ctx.drawImage(old, cx - 66, cy - 66 * old.height / old.width, 132, 132 * old.height / old.width);
      return;
    }
    const id = (tile.x * 3 + tile.y) % 4;
    const w = [109, 119, 111, 96][id], h = w * im.height / im.width;
    const cw = im.width / 2, ch = im.height / 2;
    this.wake(cx, cy, w * 1.47, id, now);
    ctx.save();
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, w * .52);
    shadow.addColorStop(0, '#102b32b8'); shadow.addColorStop(1, '#102b3200');
    ctx.translate(cx, cy + 4); ctx.scale(1, .26);
    ctx.fillStyle = shadow; ctx.fillRect(-w, -w, w * 2, w * 2);
    ctx.restore();
    ctx.drawImage(im, id % 2 * cw, (id >> 1) * ch, cw, ch, cx - w / 2, cy - h * .62, w, h);
    this.wake(cx + 4, cy + h * .25, w * .83, id + 2, now + 380);
  }

  crossing(b, now) {
    this.rail = null;
    const r = this.r, { imgs, ctx } = r;
    if (!b) return;
    // A partly revealed crossing has the same protection as the ground below.
    // The actual visibility clip is applied after this pass, before the walkers.
    let visible = false;
    for (let i = b.x; i < b.x + b.w; i++)
      for (let j = Math.floor(b.y0); j < b.y1; j++) visible ||= r.fog.get(i, j) > 0;
    if (!visible) return;
    const { cx, cy } = r.footprint(b.x, b.y0, b.w, b.y1 - b.y0);
    const { rect, piles } = this.art.crossing;
    const [left, top, w, h] = rect, x = cx + left, y = cy + top;
    if (Math.abs(cx-r.cam.x) > w/2 + r.canvas.width/(2*r.cam.zoom) ||
        Math.abs(cy-r.cam.y) > h/2 + r.canvas.height/(2*r.cam.zoom)) return;
    const deck = imgs.crossing_deck;
    ctx.save();
    if (deck?.width) {
      if (!this.shadow) {
        this.shadow = this.surface(w / 2, h / 2);
        const g = this.shadow.getContext('2d');
        g.filter = 'blur(3px)'; g.drawImage(deck, 0, 0, w / 2, h / 2);
        g.filter = 'none'; g.globalCompositeOperation = 'source-in';
        g.fillStyle = '#13272c72'; g.fillRect(0, 0, w / 2, h / 2);
      }
      ctx.drawImage(this.shadow, x + 6, y + 12, w, h);
      for (const [dx, dy] of piles) this.wake(cx + dx, cy + dy, 64, 3, now);
      // Use the actual boarding as a short threshold where the painted span
      // ends inside a BRIDGE cell. Neither end occupies a neighbouring road.
      for (const [a, z, offset] of [[Math.floor(b.y0), b.y0, -1], [b.y1, Math.ceil(b.y1), 1]]) {
        const { T, R, B, L } = r.footprint(b.x, a, b.w, z - a);
        ctx.save(); ctx.beginPath(); ctx.moveTo(T.x, T.y);
        for (const p of [R, B, L]) ctx.lineTo(p.x, p.y);
        ctx.closePath(); ctx.clip();
        const shift = offset * (b.y1 - b.y0) * .55;
        ctx.drawImage(deck, x - shift * r.TW / 2, y + shift * r.TH / 2, w, h);
        ctx.restore();
      }
      ctx.drawImage(deck, x, y, w, h);
      if (imgs.crossing_rail?.width) this.rail = { img: imgs.crossing_rail, x, y, w, h };
    } else if (imgs.bridge_wood?.width) {
      // Measured original deck extents in the u=y+x/2, v=y-x/2 basis.
      const u = r.TH * b.w / 69, v = r.TH * (b.y1 - b.y0) / 257;
      ctx.transform((u + v) / 2, (u - v) / 4, u - v, (u + v) / 2, cx, cy);
      ctx.drawImage(imgs.bridge_wood, -212.5, -127.25);
    } else {
      // Both images failed. Keep the complete route legible at the correct elevation.
      ctx.transform(r.TW / 2, r.TH / 2, -r.TW / 2, r.TH / 2, cx, cy);
      const length = Math.ceil(b.y1) - Math.floor(b.y0), count = Math.ceil(length * 4);
      const start = Math.floor(b.y0) - (b.y0 + b.y1) / 2;
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = i % 2 ? '#a57243' : '#c89455';
        ctx.fillRect(-b.w / 2, start + i * length / count, b.w, length / count);
      }
    }
    ctx.restore();
  }

  // Trace only shared-region boundaries. Directed edges also handle holes,
  // islands and cells touching at a single vertex. No internal diamond seams.
  outline(minimum) {
    const r = this.r, { map, fog } = r, { W, H } = map;
    const edges = new Map(), path = new Path2D();
    const included = (x, y) => map.at(x, y) && fog.get(x, y) >= minimum;
    const stride = W + 1;
    const add = (a, b) => {
      if (!edges.has(a)) edges.set(a, []);
      edges.get(a).push(b);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!included(x, y)) continue;
      const t = x + y * stride, l = t + stride;
      if (!included(x, y-1)) add(t, t+1);
      if (!included(x+1, y)) add(t+1, l+1);
      if (!included(x, y+1)) add(l+1, l);
      if (!included(x-1, y)) add(l, t);
    }
    const point = k => r.toScreen(k % stride, Math.floor(k / stride));
    // At an exposed downstream edge include just the physical island wall.
    const wall = (a, b) => (a % stride === W && b % stride === W) ||
      (a >= H * stride && b >= H * stride);
    while (edges.size) {
      const first = edges.keys().next().value, p = point(first);
      let key = first, skirt = false;
      path.moveTo(p.x, p.y);
      do {
        const outgoing = edges.get(key), next = outgoing.pop();
        if (!outgoing.length) edges.delete(key);
        const isWall = wall(key, next);
        if (isWall !== skirt) {
          const at = point(key);
          path.lineTo(at.x, at.y + (isWall ? r.DEPTH : 0));
          skirt = isWall;
        }
        const q = point(next);
        path.lineTo(q.x, q.y + (skirt ? r.DEPTH : 0));
        key = next;
      } while (key !== first);
      path.closePath();
    }
    return path;
  }

  // Reuse just the material of a known edge. A brush of meadow or water
  // breaks up the silhouette without looking up any unknown tile contents.
  pigments(ctx) {
    const r = this.r, water = r.imgs.river_bed, meadow = r.imgs.grass2_13;
    const repeat = (img, fallback, scale) => {
      if (!img?.width) return fallback;
      const pat = ctx.createPattern(img, 'repeat');
      pat.setTransform(new DOMMatrix().scale(scale));
      return pat;
    };
    let grass;
    if (meadow?.width) {
      const c = this.surface(128, 64), g = c.getContext('2d');
      for (const x of [-.5, .5, 1.5]) for (const y of [-.5, .5, 1.5])
        g.drawImage(meadow, x*128 - 67, y*64 - 34, 134, 68);
      for (const x of [0, 128]) for (const y of [0, 64]) g.drawImage(meadow, x-67, y-34,134,68);
      grass = c;
    }
    return { land: repeat(grass,'#82a72a',1.13), water:repeat(water,'#285565',.52) };
  }

  contours() {
    const r = this.r, open = this.outline(2), seen = this.outline(1);
    const inverse = path => {
      const p = new Path2D();
      p.rect(-16384, -16384, 32768, 32768); p.addPath(path);
      return p;
    };
    // Extend only visible edge colours into the opaque cloud field. The samples
    // belong to the inside cell. Nothing behind the curtain is ever copied.
    const s = r.S / 4, w = Math.ceil(r.cw / 4), h = Math.ceil(r.chh / 4);
    const strip = this.surface(w, h), g = strip.getContext('2d');
    g.setTransform(s, 0, 0, s, r.ox * s, r.oy * s);
    g.lineCap = 'round';
    const brush = this.pigments(g);
    for (const { x, y, obj } of r.map.tiles) {
      if (!r.fog.get(x, y)) continue;
      for (const [i, j] of [[1,0], [0,1], [-1,0], [0,-1]]) {
        const neighbor = r.map.at(x+i, y+j);
        if (neighbor && r.fog.get(x+i, y+j)) continue;
        const a = x + (1+i)/2, b = y + (1+j)/2;
        const p = r.toScreen(a-j/2, b+i/2), q = r.toScreen(a+j/2, b-i/2);
        const lip = !neighbor && i+j > 0;
        const water = Math.abs(TE.riverY(a) - b) < TE.RIVER_HALF;
        const hint = r.fog.get(x, y) === 1;
        g.globalAlpha = hint ? .68 : 1;
        g.strokeStyle = water ? brush.water : lip ? '#514339' :
          TE.isRoadObj(obj) ? '#978564' : brush.land;
        g.lineWidth = 39 + 18 * Math.sin(x * 4 + y * 3);
        g.beginPath(); g.moveTo(p.x, p.y + (lip ? r.DEPTH : 0));
        g.lineTo(q.x, q.y + (lip ? r.DEPTH : 0)); g.stroke();
      }
    }
    const rim = this.surface(w, h), band = rim.getContext('2d');
    band.filter = 'blur(3.3px)'; band.drawImage(strip, 0, 0);
    band.filter = 'blur(1.6px)'; band.drawImage(strip, 0, 0);
    // Break up the outer fringe with the same painted wisps as the sky.
    band.filter = 'none'; band.globalCompositeOperation = 'source-atop';
    this.veil.setTransform(new DOMMatrix([.13, 0, 0, .15, 0, 0]));
    band.globalAlpha = .43; band.fillStyle = this.veil; band.fillRect(0, 0, w, h);
    // Preserve a few pixels of material detail close to the open side only.
    band.globalCompositeOperation = 'source-over'; band.globalAlpha = .54;
    band.drawImage(strip, 0, 0);
    // A separate soft mask mutes the outer part of the hints. Its optical density
    // grows with distance outside the open contour, then approaches the cloud bank.
    const hints = this.surface(w, h), q = hints.getContext('2d');
    q.setTransform(s, 0, 0, s, r.ox * s, r.oy * s);
    q.filter = 'blur(3px)'; q.fillStyle = '#dbe7ed'; q.fill(seen, 'evenodd');
    q.lineJoin = 'round'; q.strokeStyle = q.fillStyle; q.lineWidth = 72; q.stroke(seen);
    q.globalCompositeOperation = 'destination-out'; q.filter = 'blur(4px)';
    q.fill(open, 'evenodd'); q.lineWidth = 55; q.stroke(open);
    // Suppress work for fully hidden reaches without affecting reveal rules.
    const channel = Array.from({ length: r.map.W }, (_, x) => {
      const mid = Math.floor(TE.riverY(x + .5));
      for (let a = x-1; a <= x+1; a++) for (let b = mid-4; b <= mid+4; b++)
        if (r.map.at(a, b) && r.fog.get(a, b)) return true;
      return false;
    });
    return { open, outside: inverse(open), hidden: inverse(seen), rim, hints, channel };
  }

  // Two small seamless fields repeated in world pixels. Wrapping every painted
  // sprite across both seams lets the whole volume drift without visible resets.
  cloudField(seed, wisps) {
    const im = this.r.imgs.cloud_banks;
    const c = this.surface(wisps ? 895 : 1080, wisps ? 541 : 650);
    const g = c.getContext('2d'), rand = TE.makeRng(seed);
    if (!wisps) { g.fillStyle = '#8495aa'; g.fillRect(0, 0, c.width, c.height); }
    if (im?.width) {
      const sw = im.width / 2, sh = im.height / 2;
      for (let i = 0; i < (wisps ? 24 : 86); i++) {
        const id = Math.floor(rand() * 2) + (wisps ? 2 : 0);
        const w = (wisps ? 270 : 180) + rand() * 277, h = w * (.43 + rand() * .28);
        const x = rand() * c.width - w / 2, y = rand() * c.height - h / 2;
        g.globalAlpha = .43 + rand() * .53;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const px = x + a * c.width, py = y + b * c.height;
          if (px < c.width && py < c.height && px + w > 0 && py + h > 0)
            g.drawImage(im, id % 2 * sw, (id >> 1) * sh, sw, sh, px, py, w, h);
        }
      }
    }
    return g.createPattern(c, 'repeat');
  }

  drawFog(ctx, now, current, previous, progress) {
    const r = this.r, t = now / 1000, ease = progress ** 2 * (3 - 2 * progress);
    const layer = (pattern, x, y, alpha) => {
      pattern.setTransform(new DOMMatrix([2, 0, 0, 2, x, y]));
      ctx.fillStyle = pattern; ctx.globalAlpha = alpha;
      ctx.fillRect(-16384, -16384, 32768, 32768);
    };
    const edge = (image, opacity) => {
      ctx.globalAlpha = opacity;
      ctx.drawImage(image, -r.ox, -r.oy, image.width * 4 / r.S, image.height * 4 / r.S);
    };
    // The CURRENT world clip encloses the entire composite, including both
    // reveal records. Pattern offsets never translate either protection mask.
    ctx.save(); ctx.clip(current.outside, 'evenodd');
    ctx.save(); ctx.clip(current.hidden, 'evenodd');
    layer(this.clouds, t * 3, Math.cos(t * .075) * 15, 1);
    if (previous) edge(previous.rim, (1 - ease) * .99);
    edge(current.rim, ease * .99);
    ctx.restore();
    if (previous) edge(previous.hints, (1 - ease) * .65);
    edge(current.hints, ease * .73);
    layer(this.veil, t * 7.4, Math.sin(t * .094) * 11, .32);
    ctx.restore();
  }
};
