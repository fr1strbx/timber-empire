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
    this.clouds = Array.from({ length: 11 }, (_, i) => this.makePuff(i + 1));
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
    // Only the "seen" outline includes the island wall. Veil its vertical
    // face while protecting the entire horizontal playing surface above it.
    const wall = (a, b) => (a % stride === W && b % stride === W) ||
      (a >= H * stride && b >= H * stride);
    while (edges.size) {
      const first = edges.keys().next().value, p = point(first);
      let key = first, skirt = false;
      path.moveTo(p.x, p.y);
      do {
        const outgoing = edges.get(key), next = outgoing.pop();
        if (!outgoing.length) edges.delete(key);
        const isWall = minimum === 1 && wall(key, next);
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

  // Variations on the original makePuff. Each sprite is a cluster of shaded
  // lobes. Light arrives from the upper left, with cooler undersides and
  // smaller, brighter lobes in front. Blur the cluster once, including its rim.
  makePuff(seed) {
    const random = TE.makeRng(seed), src = this.surface(256, 208);
    const g = src.getContext('2d'), blobs = [];
    for (let i = 0; i < 10; i++) {
      const a = random()*Math.PI*2, d = random()*53;
      const x = 128 + Math.cos(a)*d*1.21, y = 112 + Math.sin(a)*d*.62 - (i>5 ? 24 : 0);
      blobs.push([x, y, 34+random()*26]);
    }
    blobs.sort((a, b) => a[1] - b[1]);
    for (const [x, y, radius] of blobs) {
      const light = g.createRadialGradient(x - radius*.29, y - radius*.46, 0, x, y, radius);
      light.addColorStop(0, '#fbfdff');
      light.addColorStop(.45, '#e9f0f9');
      light.addColorStop(.8, '#b8c9ddf0');
      light.addColorStop(1, '#abbad000');
      g.fillStyle = light;
      g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#ffffff82'; g.lineWidth = radius * .17;
      g.beginPath(); g.arc(x, y + radius*.04, radius*.57, 3.35, 5.19); g.stroke();
    }
    const cloud = this.surface(src.width, src.height), c = cloud.getContext('2d');
    c.filter = 'blur(3.6px)'; c.drawImage(src, 0, 0);
    return cloud;
  }

  // An optical distance field in world space, used only for clouds. The two
  // exact Path2D unions are still the sole authorities for pixel visibility.
  fogField(open, seen) {
    const r = this.r, step = 6, perimeter = [];
    const sides = [[0,1],[1,0],[0,-1],[-1,0]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const {x,y} of r.map.tiles) {
      if (!r.fog.get(x,y)) continue;
      const p = r.toScreen(x+.5, y+.5);
      if (sides.some(([dx,dy]) =>
        !r.map.at(x+dx,y+dy) || !r.fog.get(x+dx,y+dy))) perimeter.push(p);
      x0 = Math.min(x0,p.x); x1 = Math.max(x1,p.x);
      y0 = Math.min(y0,p.y); y1 = Math.max(y1,p.y);
    }
    if (!Number.isFinite(x0)) x0 = y0 = x1 = y1 = 0;
    const left = Math.floor((x0-340)/step)*step, top = Math.floor((y0-340)/step)*step;
    const w = Math.ceil((x1+340-left)/step), h = Math.ceil((y1+340-top)/step);
    const raster = this.surface(w, h), g = raster.getContext('2d', {willReadFrequently:true});
    g.setTransform(1/step,0,0,1/step,-left/step,-top/step);
    g.fillStyle = '#f00'; g.fill(seen,'evenodd');
    g.fillStyle = '#fff'; g.fill(open,'evenodd');
    // This tiny canvas contains only two flat path fills, never game pixels.
    const labels = g.getImageData(0,0,w,h).data;
    const nearest = new Uint32Array(w*h);
    const distance = component => {
      const d = new Float32Array(w*h), diagonal = step*Math.SQRT2;
      for (let i=0; i<d.length; i++) {
        d[i] = labels[4*i+component] > 127 ? 0 : 1e4;
        if (component===3) nearest[i] = i;
      }
      // Two chamfer passes. Only propagate a material from a seen seed.
      for (const sign of [1,-1]) {
        for (let y=sign>0 ? 1 : h-2; y>0 && y<h-1; y+=sign) {
          for (let x=sign>0 ? 1 : w-2; x>0 && x<w-1; x+=sign) {
            const i = y*w+x, j = i-sign*w;
            if (!d[i]) continue;
            let key = i, best = d[i];
            if (d[i-sign]+step < best) { key=i-sign; best=d[key]+step; }
            if (d[j]+step < best) { key=j; best=d[key]+step; }
            if (d[j+1]+diagonal < best) { key=j+1; best=d[key]+diagonal; }
            if (d[j-1]+diagonal < best) { key=j-1; best=d[key]+diagonal; }
            d[i] = best;
            if (component===3) nearest[i] = nearest[key];
          }
        }
      }
      return d;
    };
    // White marks fully open land (green channel). Both red and white
    // contribute to the seen mask (alpha channel).
    const land = distance(1), outer = distance(3);
    const cutaway = this.surface(w,h), fade = cutaway.getContext('2d'), image = fade.createImageData(w,h);
    const pigment = g.createImageData(w,h), grass = g.createImageData(w,h);
    // Low-pass the silhouette, not the displayed scene. A convex corner
    // falls away sooner, while a recessed inlet fills with a longer curl.
    const envelope = this.surface(w,h), soft = envelope.getContext('2d');
    soft.filter='blur(7px)'; soft.drawImage(raster,0,0);
    const volume = soft.getImageData(0,0,w,h).data;
    const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x*x*(3-2*x);
    const near = (x,y) => {
      const a = Math.floor((x-left)/step), b = Math.floor((y-top)/step);
      if (a<0 || b<0 || a>=w || b>=h) return 500;
      return .6*land[b*w+a] + .4*outer[b*w+a];
    };
    // Centre limit only. The outer silhouette consists of the lobes of
    // individual clouds. The rectangular cache ends beyond their reach.
    const inReach = (x,y) => {
      const reach = 549 + TE.noise2(x/287,y/246,235)*292;
      return perimeter.some(p=>(p.x-x)**2 + ((p.y-y)*1.52)**2 < reach**2);
    };
    for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
      const k = j*w+i, a = land[k], b = outer[k];
      if (b > 200) continue;
      if (!a && !land[k-4] && !land[k+4] && !land[k-4*w] && !land[k+4*w]) {
        image.data[4*k+3] = 255;
        continue;
      }
      const x=left+(i+.5)*step, y=top+(j+.5)*step;
      const lobe = .58*TE.noise2(x/97,y/103,19) + .29*TE.noise2(x/52,y/43,38)
        + .13*TE.noise2(x/22,y/26,102);
      const arc = 1-volume[4*k+3]/255;
      const opacity = Math.max(smooth((b-38)/94),
        smooth((arc-lobe*1.04-.05)/.48)*smooth(b/(10+lobe*35)));
      const depth = 24 + 111*lobe;
      const wall = x/r.TW+y/r.TH > r.map.W || y/r.TH-x/r.TW > r.map.H;
      const hint = .25 + .34*smooth((a-b)/47);
      const falloff = wall ? smooth(a/(depth*.38)) :
        hint*smooth((a-3)/depth) + (1-hint)*opacity;
      image.data[4*k+3] = 255*(1-falloff);
      if (b > 115) continue;
      // Carry generic meadow / bank / water colour outwards. Never read the
      // scene or sample a hidden tile. Disperse into blue haze over a short,
      // spatially varying distance, leaving just a shadow at the island lip.
      const seed = nearest[k], u = left+(seed%w+.5)*step, v = top+(Math.floor(seed/w)+.5)*step;
      const gx = u/r.TW+v/r.TH, gy = v/r.TH-u/r.TW;
      const lip = gx > r.map.W || gy > r.map.H;
      const river = Math.abs(TE.riverY(gx)-gy)-TE.RIVER_HALF;
      const kind = smooth((river-.1)/.32);
      const rim = gx<.07 || gy<.07 || lip;
      const alpha = rim ? .47*(1-smooth(b/26)) :
        1-Math.max(smooth((b-3)/101),opacity*.82 + .18*smooth(b/depth));
      pigment.data[4*k] = lip ? 104 : river<0 ? 39 : 91;
      pigment.data[4*k+1] = lip ? 117 : river<0 ? 89 : 90;
      pigment.data[4*k+2] = lip ? 131 : river<0 ? 100 : 47;
      pigment.data[4*k+3] = 255*alpha;
      grass.data[4*k+3] = lip ? 0 : 255*kind;
    }
    fade.putImageData(image,0,0);
    g.putImageData(pigment,0,0);
    soft.putImageData(grass,0,0);
    const haze = this.surface(w,h), mist = haze.getContext('2d');
    mist.filter = 'blur(9px)'; mist.drawImage(cutaway,0,0);
    mist.filter = 'none'; mist.globalCompositeOperation = 'source-in';
    mist.fillStyle = '#b1c3d6'; mist.fillRect(0,0,w,h);
    return { left,top,w:w*step,h:h*step,near,cutaway,raster,envelope,inReach,haze };
  }

  fogSkirt(field) {
    // Only synthetic, landmark-free material touches the hidden side.
    const s = 1/3, w = field.w*s, h = field.h*s, c = this.surface(w,h), g = c.getContext('2d');
    const brush = this.pigments(g);
    g.drawImage(field.envelope,0,0,w,h);
    g.globalCompositeOperation = 'source-in';
    g.setTransform(s,0,0,s,-field.left*s,-field.top*s);
    g.fillStyle = brush.land; g.fillRect(field.left,field.top,field.w,field.h);
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = .35;
    g.fillStyle = brush.water; g.fillRect(field.left,field.top,field.w,field.h);
    g.globalAlpha = 1; g.drawImage(field.raster,field.left,field.top,field.w,field.h);
    g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1;
    g.drawImage(field.raster,field.left,field.top,field.w,field.h);
    // A cushion of cool mist behind the material keeps recesses light.
    g.globalCompositeOperation = 'destination-over';
    g.globalAlpha = .8; g.drawImage(field.haze,field.left,field.top,field.w,field.h);
    return c;
  }

  // Independently seeded world positions prevent a reveal from reshuffling
  // unaffected banks. Keep the centres of the largest bodies well offshore.
  fogVolume(field, front) {
    // Fixed world-pixel origins keep unchanged banks registered across a
    // rebuild. Padding covers the full scatter radius plus each outer lobe.
    const scale = front ? .3 : .22, pad = 855;
    const left = Math.floor((field.left-pad)/50)*50, top = Math.floor((field.top-pad)/50)*50;
    const c = this.surface(Math.ceil((field.w+pad*2)*scale),Math.ceil((field.h+pad*2)*scale));
    const g = c.getContext('2d');
    g.setTransform(scale,0,0,scale,-left*scale,-top*scale);
    const clouds = this.clouds, wisps = this.r.imgs.cloud_banks;
    const scatter = (pitch,seed) => {
      const items = [];
      for (let y=Math.floor((field.top-700)/pitch); y*pitch < field.top+field.h+600; y++) {
        for (let x=Math.floor((field.left-800)/pitch); x*pitch < field.left+field.w+600; x++) {
          const rand = TE.makeRng(TE.hash2(x,y,seed)*4294967296);
          const px = (x+rand()*1.45)*pitch, py = (y+rand()*1.3)*pitch;
          const offset = field.near(px,py);
          if (offset>240 && !field.inReach(px,py)) continue;
          const tide = TE.noise2(px/319,py/235,677);
          let w,h,opacity;
          if (front) {
            if (offset < 25 || rand() < .48-tide*.4) continue;
            w = Math.min(310 + rand()*266, offset*(3.7+rand()*3.1));
            h = w*(.68+rand()*.25);
            opacity = .18+rand()*.36;
          } else {
            if (offset < 46 || rand() < .65-tide*.72) continue;
            w = Math.min(397+rand()*215,offset*5.6);
            h = w*(.68+rand()*.23);
            opacity = .17+rand()*.36;
          }
          items.push({px,py,w,h,opacity,im:clouds[Math.floor(rand()*clouds.length)]});
        }
      }
      items.sort((a,b)=>a.py-b.py);
      for (const {px,py,w,h,opacity,im} of items) {
        g.globalAlpha = opacity;
        g.drawImage(im,px-w/2,py-h/2,w,h);
      }
    };
    scatter(front?73:103,front?53:489);
    if (front && wisps?.width) {
      const sw=wisps.width/2, sh=wisps.height/2;
      for (let y=Math.floor(field.top/48); y*48<field.top+field.h; y++) {
        for (let x=Math.floor(field.left/64); x*64<field.left+field.w; x++) {
          const rand = TE.makeRng(TE.hash2(x,y,643)*4294967296);
          const px=(x+rand()*1.6)*64, py=(y+rand()*1.3)*48;
          const distance = field.near(px,py);
          if (distance<16||distance>123) continue;
          if (distance>32 && rand()<.57) {
            const im=clouds[Math.floor(rand()*clouds.length)], w=194+rand()*198;
            g.globalAlpha=.4+rand()*.47;
            g.drawImage(im,px-w/2,py-w*.38,w,w*.76);
          }
          const width = 142+rand()*240, height = width*(.38+rand()*.16);
          g.globalAlpha=.08+rand()*.23;
          g.drawImage(wisps,rand()<.5 ? 0:sw,sh,sw,sh,px-width/2,py-height/2,width,height);
        }
      }
    }
    // Attenuate the bank on the way in, before the independent hard clip.
    g.globalAlpha=1; g.globalCompositeOperation='destination-out';
    g.drawImage(field.cutaway,field.left,field.top,field.w,field.h);
    return {c,left,top,scale};
  }

  contours() {
    // Construction can increment fog.version without changing a single
    // visibility state. In that case all optical layers are still valid.
    const r = this.r, cached = r.fogLayer;
    if (cached?.state && r.fog.state.every((v,i)=>v===cached.state[i])) return cached;
    const open = this.outline(2), seen = this.outline(1);
    const inverse = path => {
      const p = new Path2D();
      p.rect(-16384, -16384, 32768, 32768); p.addPath(path);
      return p;
    };
    const field = this.fogField(open,seen);
    const rim = this.fogSkirt(field);
    const back = this.fogVolume(field,false), front = this.fogVolume(field,true);
    const origin = { left:field.left, top:field.top, w:field.w, h:field.h };
    // Suppress work for fully hidden reaches without affecting reveal rules.
    const channel = Array.from({ length: r.map.W }, (_, x) => {
      const mid = Math.floor(TE.riverY(x + .5));
      for (let a = x-1; a <= x+1; a++) for (let b = mid-4; b <= mid+4; b++)
        if (r.map.at(a, b) && r.fog.get(a, b)) return true;
      return false;
    });
    return { open, outside: inverse(open), hidden: inverse(seen), rim, origin, back, front, channel,
      state: r.fog.state.slice() };
  }

  // Lift the old clouds only around changed terrain. A conventional
  // source-over crossfade of two translucent skies darkens the entire map
  // mid-reveal. Capture just this small departing bank once, without ground.
  departingBank(previous, current) {
    const { map, TW, TH } = this.r, points = [];
    for (let i=0; i<current.state.length; i++) {
      if (current.state[i] > previous.state[i])
        points.push(this.r.toScreen(i%map.W+.5, Math.floor(i/map.W)+.5));
    }
    if (!points.length) return null;
    const x = points.map(p=>p.x), y = points.map(p=>p.y), scale = .25;
    const left = Math.min(...x)-TW*1.5, top = Math.min(...y)-TH*2;
    const c = this.surface((Math.max(...x)-left+TW*1.5)*scale, (Math.max(...y)-top+TH*2)*scale);
    const g = c.getContext('2d');
    g.setTransform(scale,0,0,scale,-left*scale,-top*scale);
    for (const layer of [previous.back,previous.front])
      g.drawImage(layer.c,layer.left,layer.top,layer.c.width/layer.scale,layer.c.height/layer.scale);
    g.globalCompositeOperation='destination-in';
    g.filter='blur(9px)';
    g.beginPath();
    for (const p of points) g.rect(p.x-TW*.73,p.y-TH,TW*1.46,TH*2);
    g.fill();
    return { c, left, top, scale };
  }

  drawFog(ctx, now, current, previous, progress) {
    const t = now/1000, ease = progress**2*(3-2*progress);
    const {left,top,w,h} = current.origin;
    // One stationary safety clip encloses all moving layers, including old
    // clouds. Nothing ever punches a transparent hole in the game canvas.
    ctx.save(); ctx.clip(current.outside,'evenodd');
    ctx.save(); ctx.clip(current.hidden,'evenodd');
    ctx.fillStyle = '#303c4a'; ctx.fillRect(-16384,-16384,32768,32768);
    ctx.drawImage(current.rim,left,top,w,h);
    ctx.restore();
    ctx.fillStyle = 'rgba(225,234,245,.04)'; ctx.fillRect(-16384,-16384,32768,32768);
    const draw = ({c,left,top,scale},x,y,opacity) => {
      ctx.globalAlpha = opacity;
      ctx.drawImage(c,left+x,top+y,c.width/scale,c.height/scale);
    };
    draw(current.back, Math.sin(.073*t)*7, Math.cos(.083*t)*3, 1);
    draw(current.front, Math.sin(.112*t+1)*13, Math.cos(.105*t)*5, .9);
    if (previous && previous !== current) {
      if (previous.departing === undefined) previous.departing = this.departingBank(previous,current);
      if (previous.departing) draw(previous.departing, 6*ease, -14*ease, .68*(1-ease));
    }
    ctx.restore();
  }
};
