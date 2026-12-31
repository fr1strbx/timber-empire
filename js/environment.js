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
    this.reveals = [];
    this.duration = 2200;
    this.requestId = 0;
    // Cache the original filaments at their maximum width on the local
    // motion layer. Avoid filtering the full atlas for every curl at 60 Hz.
    const strands = renderer.imgs.cloud_banks;
    if (strands?.width) {
      this.strands = this.surface(288,112);
      this.strands.getContext('2d').drawImage(strands,0,strands.height/2,
        strands.width,strands.height/2,0,0,288,112);
    }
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
      // The public pigment pass only needs the actual projected strip,
      // not the large transparent triangles in its bounding rectangle.
      let touches=false;
      for (let i=x*4;i<=end*4;i++) {
        const p=this.axis[i];
        if (Math.abs((p.x-p.y)*X-cam.x)<=dx+4*X &&
            Math.abs((p.x+p.y)*Y-cam.y)<=dy+4*Y) { touches=true; break; }
      }
      if (!touches) continue;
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
    // At the front pier only, the whitewater itself marks the rapid.
    // Its gameplay tile, both foam passes and the bonus label remain.
    const foamOnly = tile.x === 35 && tile.y === 20;
    if (!im?.width && !foamOnly) {
      const old = imgs.rapids_0;
      if (old?.width) ctx.drawImage(old, cx - 66, cy - 66 * old.height / old.width, 132, 132 * old.height / old.width);
      return;
    }
    const id = (tile.x * 3 + tile.y) % 4;
    const w = [109, 119, 111, 96][id], h = w * (im?.width ? im.height / im.width : 184 / 448);
    this.wake(cx, cy, w * 1.47, id, now);
    if (!foamOnly) {
      const cw = im.width / 2, ch = im.height / 2;
      ctx.save();
      const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, w * .52);
      shadow.addColorStop(0, '#102b32b8'); shadow.addColorStop(1, '#102b3200');
      ctx.translate(cx, cy + 4); ctx.scale(1, .26);
      ctx.fillStyle = shadow; ctx.fillRect(-w, -w, w * 2, w * 2);
      ctx.restore();
      ctx.drawImage(im, id % 2 * cw, (id >> 1) * ch, cw, ch, cx - w / 2, cy - h * .62, w, h);
    }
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
  outline(minimum, state) {
    const r = this.r, { map, fog } = r, { W, H } = map;
    const edges = new Map(), path = new Path2D();
    const included = (x, y) => map.at(x, y) && (state ? state[y*W+x] : fog.get(x, y)) >= minimum;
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

  // Decorative topology only. True visibility always comes from state.
  // Trace continuous visible regions, close narrow bays bracketed by the
  // SAME region, then flood only unseen ground reachable from the map rim.
  // Separate settlements must not create an imaginary link across a gap.
  bankEnvelope(state) {
    const {W,H}=this.r.map, n=state.length, labels=new Uint16Array(n);
    const queue=new Uint16Array(n), envelope=state.map(v=>v===2 ? 2 : 0);
    const flood=(start,id,visible)=>{
      const visit=i=>{
        if (!labels[i] && !!envelope[i]===visible) {
          labels[i]=id; queue[end++]=i;
        }
      };
      let end=0;
      visit(start);
      for (let j=0;j<end;j++) {
        const i=queue[j], x=i%W;
        if (x) visit(i-1);
        if (x<W-1) visit(i+1);
        if (i>=W) visit(i-W);
        if (i<n-W) visit(i+W);
      }
    };
    for (let i=0;i<n;i++) if (envelope[i] && !labels[i]) flood(i,i+1,true);
    // At most two chunks (4 cells each), enough for a channel bounded by a
    // river unlock on one side and the stone exit route on the other.
    // The two passes consult the original labels, never chain synthetic bays.
    const bayWidth=8;
    const close=(start,stride,count)=>{
      let last=-1;
      for (let j=0;j<count;j++) {
        const i=start+j*stride;
        if (!labels[i]) continue;
        if (last>=0 && j-last-1<=bayWidth && labels[i]===labels[start+last*stride])
          for (let k=last+1;k<j;k++) envelope[start+k*stride]=2;
        last=j;
      }
    };
    for (let x=0;x<W;x++) close(x,W,H);
    for (let y=0;y<H;y++) close(y*W,1,W);
    // Resolve holes in the open union first, including the hints inside
    // them. Then account for islands surrounded by the hint band alone.
    const fillHoles=()=>{
      labels.fill(0);
      for (let i=0;i<n;i++) if (!envelope[i] && !labels[i] &&
        (i<W || i>=n-W || i%W===0 || i%W===W-1)) flood(i,1,false);
      for (let i=0;i<n;i++) if (!labels[i] && !envelope[i]) envelope[i]=2;
    };
    fillHoles();
    if (state.includes(1)) {
      for (let i=0;i<n;i++) if (!envelope[i]) envelope[i]=state[i];
      fillHoles();
    }
    return envelope.every((v,i)=>state[i]===v) ? state : envelope;
  }

  // A repeatable, landmark-free meadow for sealed inlets. This painter has
  // no access to terrain IDs, the world seed, resources or other scene data.
  meadow(ctx) {
    if (this.meadowBrush) return this.meadowBrush;
    const {TW,TH,imgs}=this.r, c=this.surface(6*TW,6*TH), g=c.getContext('2d');
    g.fillStyle='#82a72a'; g.fillRect(0,0,c.width,c.height);
    const mix=['00','00','02','07','09','09','11','13'];
    g.imageSmoothingQuality='high';
    for (let j=0;j<=12;j++) for (let i=j%2;i<=12;i+=2) {
      const variant=mix[Math.floor(TE.hash2(i%12,j%12,385)*mix.length)];
      const image=imgs['grass2_'+variant];
      if (!image?.width) continue;
      const margin=4*TW/(image.width-8);
      g.drawImage(image,(i-1)*TW/2-margin,(j-1)*TH/2-margin,TW+2*margin,TH+2*margin);
    }
    return this.meadowBrush=ctx.createPattern(c,'repeat');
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
  fogField(open, seen, mask) {
    const r = this.r, step = 6, perimeter = [];
    const sides = [[0,1],[1,0],[0,-1],[-1,0]];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const {x,y} of r.map.tiles) {
      if (!mask[y*r.map.W+x]) continue;
      const p = r.toScreen(x+.5, y+.5);
      if (sides.some(([dx,dy]) =>
        !r.map.at(x+dx,y+dy) || !mask[(y+dy)*r.map.W+x+dx])) perimeter.push(p);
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
      const gx0=x/r.TW+y/r.TH, gy0=y/r.TH-x/r.TW;
      const wet = gx0>=0 && gx0<=r.map.W ? smooth(TE.RIVER_HALF+1.3-Math.abs(TE.riverY(gx0)-gy0)) : 0;
      // Shallow holes in the river need a few wisps even when a distant
      // puff is clipped on all sides. Leave inland silhouettes unchanged.
      const falloff = wall ? smooth(a/(depth*.38)) :
        Math.max(hint*smooth((a-3)/depth) + (1-hint)*opacity,
          wet*smooth((b-2)/(35+60*lobe))*.88);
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

  paintFog(open, seen, mask=this.bankEnvelope(this.r.fog.state)) {
    // The same envelope is derived in the worker from the visibility bytes.
    if (!mask.every((v,i)=>v===this.r.fog.state[i])) {
      open=this.outline(2,mask); seen=this.outline(1,mask);
    }
    const field=this.fogField(open,seen,mask);
    const rim = this.fogSkirt(field);
    const back = this.fogVolume(field,false), front = this.fogVolume(field,true);
    const origin = { left:field.left, top:field.top, w:field.w, h:field.h };
    return { rim:{c:rim, left:origin.left, top:origin.top, scale:1/3}, back, front };
  }

  contours(defer = false) {
    const r = this.r, cached = r.fogLayer;
    if (cached?.state && cached.sky.basis===cached.state &&
        r.fog.state.every((v,i)=>v===cached.state[i])) return cached;
    const state = r.fog.state.slice();
    const open = this.outline(2), seen = this.outline(1);
    const inverse = path => {
      const p = new Path2D();
      p.rect(-16384, -16384, 32768, 32768); p.addPath(path);
      return p;
    };
    const mask=this.bankEnvelope(state), pockets=mask.map((v,i)=>state[i] ? 0 : v);
    const hasBays=pockets.some(Boolean);
    const coast=hasBays ? this.outline(1,mask) : seen;
    const outside=inverse(open), hidden=inverse(seen);
    const banks=mask===state ? outside : inverse(this.outline(2,mask));
    // Suppress work for fully hidden reaches without affecting reveal rules.
    const channel = Array.from({ length: r.map.W }, (_, x) => {
      const mid = Math.floor(TE.riverY(x + .5));
      for (let a = x-1; a <= x+1; a++) for (let b = mid-4; b <= mid+4; b++)
        if (r.map.at(a,b) && mask[b*r.map.W+a]) return true;
      return false;
    });
    // A grass sprite has a small bleed across a shared edge. Only the
    // visible cells and their immediate neighbours can survive the seal.
    const ground=state.slice(), {W,H}=r.map;
    for (let i=0;i<state.length;i++) if (state[i]) {
      const x=i%W, y=Math.floor(i/W);
      for (let j=Math.max(0,y-1);j<=Math.min(H-1,y+1);j++)
        ground.fill(1,j*W+Math.max(0,x-1),j*W+Math.min(W,x+2));
    }
    // Fade the stale bank from the entire new optical edge, including bays.
    // During a burst its source can predate the last logical snapshot.
    const prior=defer && (cached.sky.basis===cached.state ? cached.mask : this.bankEnvelope(cached.sky.basis));
    const gained=defer && this.changes(prior,mask,true);
    const gains=gained?.length ? this.outline(2,mask.map((v,i)=>v===2 && prior[i]!==2 ? 2 : 0)) : null;
    return { open, seen, outside, hidden, channel, ground,
      water:this.wetMargins(mask,coast), banks, offshore:hasBays ? inverse(coast) : hidden, mask,
      pocket:hasBays ? this.outline(2,pockets) : null,
      edge:hasBays ? this.outline(1,pockets) : null,
      state, hints:state.includes(1),
      gains, pendingBounds:gains && this.bounds(gained,160),
      pendingHint:defer && state.some((v,i)=>v===1 && !cached.sky.basis[i]),
      sky:defer ? cached.sky : { ...this.paintFog(open,seen,mask), basis:state } };
  }

  // Small, soft material masks along the *seen* boundary. Use only public
  // art and projection, never a copy of the world, tile data or a hidden
  // object. Build with the logical delta so delayed sky replies are harmless.
  wetMargins(state,seen) {
    const r=this.r, {W,H}=r.map, patches=new Map(), contour=new Path2D();
    const allowed=new Path2D(seen);
    // Only a narrow ribbon outside known water gets the same public
    // pigment. Patches tile in world coordinates with a blur gutter.
    const size=320, pad=48, reach=80;
    const add=(x,y,u,v)=>{
      const a=r.toScreen(x,y), b=r.toScreen(u,v);
      contour.moveTo(a.x,a.y); contour.lineTo(b.x,b.y);
      for (let j=Math.floor((Math.min(a.y,b.y)-reach)/size); j*size<Math.max(a.y,b.y)+reach; j++)
        for (let i=Math.floor((Math.min(a.x,b.x)-reach)/size); i*size<Math.max(a.x,b.x)+reach; i++) {
          const id=i+','+j;
          if (!patches.has(id)) {
            patches.set(id,{left:i*size,top:j*size});
            allowed.rect(i*size,j*size,size,size);
          }
        }
    };
    for (let x=0;x<W;x++) {
      const mid=Math.floor(TE.riverY(x+.5));
      for (let y=Math.max(0,mid-4);y<=Math.min(H-1,mid+4);y++) {
        const k=y*W+x;
        if (!state[k]) continue;
        if (x && !state[k-1]) add(x,y,x,y+1);
        if (x<W-1 && !state[k+1]) add(x+1,y,x+1,y+1);
        if (y && !state[k-W]) add(x,y,x+1,y);
        if (y<H-1 && !state[k+W]) add(x,y+1,x+1,y+1);
      }
    }
    return {patches:[...patches.values()],allowed,contour,size,pad};
  }

  // Build the stationary reverse feather once, including pixels on the far
  // side of each cache seam. The painter never sees the underlying scene.
  edgePatch(layer,m) {
    const {size,pad,contour}=layer.water, scale=.25, d=size+2*pad;
    const {c,g}=this.stamp(m.left-pad,m.top-pad,d,d,scale);
    // A water patch can include *dry* ground. Restore exactly the same
    // backing as the viewport, including its temporary new-shore pigment,
    // rather than the old sky's dark underside under a newly closed inlet.
    this.seal(g,layer,true);
    g.lineCap='round';g.lineWidth=65;
    g.globalCompositeOperation='destination-out';g.filter='blur(3px)';
    g.stroke(contour);
    m.basis=layer.sky.basis;
    return m.c=c;
  }

  // The real terrain is already sealed before the public water plate is
  // painted. Fade the plate back into the same anonymous sky underpaint.
  // Roads, buildings, stones and other scene data never enter this pass.
  paintChannel(now,layer) {
    const {ctx}=this.r,{patches,allowed,size,pad}=layer.water;
    ctx.save();
    ctx.clip(allowed);
    this.river(now);
    ctx.restore();
    if (!patches.length) return;
    const {a:z,e:tx,f:ty}=ctx.getTransform();
    ctx.save();ctx.clip(layer.offshore,'evenodd');ctx.resetTransform();
    for (const m of patches) {
      const u=tx+z*m.left,v=ty+z*m.top,x=Math.round(u),y=Math.round(v);
      const w=Math.round(u+size*z)-x,h=Math.round(v+size*z)-y;
      if (x>=ctx.canvas.width || y>=ctx.canvas.height || x+w<=0 || y+h<=0) continue;
      const c=m.c && m.basis===layer.sky.basis ? m.c : this.edgePatch(layer,m);
      const k=.25/z;
      ctx.drawImage(c,pad*.25+(x-u)*k,pad*.25+(y-v)*k,w*k,h*k,x,y,w,h);
    }
    ctx.restore();
  }

  // Logical masks, camera and water culling change synchronously. Only the
  // decorative cache can arrive later. Never restart the clock on a no-op.
  updateFog(now) {
    const r = this.r, previous = r.fogVer < 0 ? null : r.fogLayer;
    r.fogVer = r.fog.version;
    if (previous && r.fog.state.every((v,i)=>v===previous.state[i])) return;
    const distance = r.D, next = r.buildFog(!!previous);
    this.requestId++;
    if (this.ready) this.releaseSky(this.ready.sky);
    this.ready = null;
    if (!previous) {
      this.reveals = [];
      this.weather = null;
      if (!this.painter && !this.warming) {
        this.warming = true;
        const warm = ()=>{
          const layer = r.fogLayer;
          // A save may begin with the entire island visible. Replace that
          // initial dense canvas with packed runs once the page is idle.
          const large = layer.sky.rim.c.width*layer.sky.rim.c.height>1900000;
          this.prepareSky(layer,large && layer.sky.basis===layer.state ? this.requestId : 0);
        };
        if (window.requestIdleCallback) requestIdleCallback(warm,{timeout:1200});
        else setTimeout(warm,100);
      }
    } else if (previous.sky.basis === previous.state &&
               this.reveals.every(e=>e.haze) &&
               next.mask.every((v,i)=>v===previous.mask[i] && next.state[i]>=previous.state[i])) {
      // Unlocking a sheltered inlet can leave the entire optical contour
      // unchanged. Keep the current volumes and their drift. The only
      // atmospheric pixels on that land are the 4% hint wash. Fade those
      // in place, with no capture, curl atlas or duplicate worker render.
      next.sky = {...previous.sky, basis:next.state};
      const delta = next.state.map((v,i)=>v===2 && previous.state[i]===1 ? 2 : 0);
      if (delta.some(Boolean)) this.reveals.push({start:now,delta,haze:this.outline(2,delta)});
    } else {
      const reveal = this.makeTransition(previous,next,distance,now);
      if (reveal) {
        this.reveals.push(reveal);
        r.fadeT0 = now;
      }
      // A single AA edge joins the dissolving veil and its matching
      // exterior colour. Only this event's 0/1 -> 2 cells can gain alpha.
      // The rest of the pass is already opaque. Exclude *all* hints and
      // other open cells, also when a later reward adds another delta.
      for (const event of this.reveals) {
        for (let i=0; i<next.state.length; i++) if (next.state[i]!==2) event.delta[i]=0;
        if (event.haze) {
          event.haze = this.outline(2,event.delta);
          continue;
        }
        const protectedCells = next.state.map((v,i)=>v===1 ||
          (v===2 && !event.delta[i]) || (!v && next.mask[i]===2 && !event.enclosed[i]) ? 2 : 0);
        const pass = new Path2D();
        pass.rect(-16384,-16384,32768,32768);
        event.protection = this.outline(2,protectedCells);
        pass.addPath(event.protection);
        event.pass = pass;
        // The exact pass is only a safety clip. Thin the volume *before*
        // the boundary so neither a translated cloud nor a curl hits it.
        const {left,top}=event.film;
        const guard=this.stamp(left,top,event.w,event.h,Math.min(.16,event.body.scale));
        guard.g.fill(event.protection,'evenodd');
        this.feather(guard.g,event.protection,'source-over');
        event.guard=guard;
      }
      this.prepareSky(next, this.requestId);
    }
    r.fogLayer = next;
  }

  // The worker receives only a visibility bitmap, the projection and public
  // pigments. The river is sampled at the exact abscissae of the 6px field.
  async prepareSky(layer, id) {
    const r = this.r;
    const synchronous = () => {
      if (id && id === this.requestId) this.ready = { id, sky:this.paintFog(layer.open,layer.seen) };
    };
    if (location.protocol === 'file:' || !window.Worker || !window.OffscreenCanvas ||
        !window.createImageBitmap || this.noWorker) return synchronous();
    try {
      if (!this.painter) {
        const worker = new Worker('js/fog-worker.js?v=world-cohesion-v4');
        worker.onmessage = ({data}) => {
          if (data.strip) {
            if (this.strips.has(data.x)) data.strip.c.close();
            else this.strips.set(data.x,data.strip);
            return;
          }
          this.busy = false;
          if (this.queued) {
            if (this.queued.id===this.requestId) this.queueSky(this.queued);
            this.queued = null;
          }
          if (data.id === this.requestId) this.ready = data;
          else this.releaseSky(data.sky);
        };
        worker.onerror = () => {
          // Fall back to the same renderer if the browser cannot paint offscreen.
          this.noWorker = true;
          worker.terminate();
          this.painter = null;
          const current = r.fogLayer;
          this.ready = { id:this.requestId, sky:this.paintFog(current.open,current.seen) };
        };
        this.painter = worker;
        const { W,H } = r.map, { TW,TH,DEPTH } = r;
        const river = Float64Array.from({length:(W+8)*TW},(_,i)=>TE.riverY(i/TW-4));
        // A newly unmasked channel would otherwise pay for the first
        // projection of its adjacent strip in the reveal frame. Warm only
        // immediate neighbours with the same bed() function and assets.
        const imgs = {}, warm = [], channel = layer.channel;
        for (let x=0; x<W; x+=8) {
          if (!channel.slice(x,x+8).some(Boolean) &&
              channel.slice(Math.max(0,x-8),x+16).some(Boolean)) warm.push(x);
        }
        this.initialized = Promise.all(['grass2_13','river_bed','cloud_banks','bank_light','bank_dark'].map(async k=>{
          if (r.imgs[k]?.width) imgs[k] = await createImageBitmap(r.imgs[k]);
        })).then(()=>worker.postMessage({W,H,TW,TH,DEPTH,imgs,river,half:TE.RIVER_HALF,warm,axis:this.axis},
          [...Object.values(imgs),river.buffer]));
      }
      await this.initialized;
      if (id === this.requestId) this.queueSky({ id, state:layer.state });
    } catch {
      this.noWorker = true;
      synchronous();
    }
  }

  // Keep just the latest waiting job during a burst. Each departing bank
  // still has its own timestamp, even when a paint request is superseded.
  queueSky(job) {
    if (this.busy) { this.queued = job; return; }
    this.busy = true;
    this.painter.postMessage(job);
  }

  releaseSky(sky) {
    for (const c of [sky.rim.c, sky.back.c, sky.front.c]) c.close?.();
  }

  advanceFog(now) {
    const current = this.r.fogLayer;
    if (this.reveals.length) this.reveals = this.reveals.filter(e=>now-e.start<this.duration);
    if (this.weather && now >= this.weather.end) this.weather = null;
    if (!this.ready) return;
    const { sky, id } = this.ready;
    this.ready = null;
    if (id !== this.requestId) return this.releaseSky(sky);
    // Only the local *exterior colour* recedes here. It sits on an opaque
    // floor, and cannot change the alpha of a hint or a gameplay cell.
    this.weather = this.exterior(current,now);
    sky.basis = current.state;
    this.releaseSky(current.sky);
    current.sky = sky;
    current.draft=current.verge=null;
  }

  ease(t) { return t<=0 ? 0 : t>=1 ? 1 : t*t*(3-2*t); }

  changes(a,b,onlyOpen=false) {
    const points = [], r = this.r, W = r.map.W;
    for (let i=0; i<b.length; i++) if (a[i]!==b[i] && (!onlyOpen || b[i]===2)) {
      const x = i%W, y = Math.floor(i/W);
      points.push({i,x,y,p:r.toScreen(x+.5,y+.5)});
    }
    return points;
  }

  bounds(points,pad) {
    const x = points.map(t=>t.p.x), y = points.map(t=>t.p.y);
    const left = Math.min(...x)-pad, top = Math.min(...y)-pad;
    return {left,top,w:Math.max(...x)-left+pad,h:Math.max(...y)-top+pad};
  }

  makeTransition(old,layer,distance,now) {
    const points = this.changes(old.state,layer.state,true);
    if (!points.length) return null;
    // Joining opposite banks can turn a still-sealed bay into an interior
    // pocket. Retire its OLD decorative volume on the same clock. It never
    // joins the playable delta and remains opaque through the whole event.
    const enclosed=layer.mask.map((v,i)=>v===2 && !layer.state[i] && old.mask[i]!==2 ? 2 : 0);
    if (enclosed.some(Boolean)) points.push(...this.changes(old.mask,enclosed,true));
    const r = this.r, delta = new Uint8Array(layer.state.length);
    const {left,top,w,h} = this.bounds(points,200);
    const scale = Math.min(1/3,Math.sqrt(840000/(w*h)));
    const body = this.stamp(left,top,w,h,scale);
    // Only clouds, including earlier wisps. Exclude the stationary opaque
    // safety floor, meadow, bank pigment and projected water even at t=0.
    this.drawFog(body.g,now,old,this.reveals,true);
    const {D,W,P} = distance, at = (x,y)=>D[(y+P)*W+x+P] ?? 99;
    const curls = [];
    let far = 1, dx = 0, dy = 0;
    for (const {i,x,y,p} of points) {
      if (!enclosed[i]) delta[i]=2;
      // Already sheltered cells have no dense cloud to disperse.
      if (old.mask[i]===2) continue;
      const a = at(x+1,y)-at(x-1,y), b = at(x,y+1)-at(x,y-1);
      const angle = Math.atan2((a+b)*r.TH,(a-b)*r.TW);
      dx += Math.cos(angle); dy += Math.sin(angle);
      far = Math.max(far,at(x,y));
      const rnd = TE.makeRng(TE.hash2(x,y,906)*4294967296);
      if (rnd()>Math.min(.8,42/points.length)) continue;
      const heading = angle+(rnd()-.5)*1.65, speed = 55+rnd()*113;
      curls.push({ x:p.x, y:p.y, vx:Math.cos(heading)*speed, vy:Math.sin(heading)*speed,
        alpha:.28+rnd()*.34, size:120+rnd()*160, phase:rnd()*.21,
        im:this.clouds[Math.floor(rnd()*this.clouds.length)], strand:rnd() });
    }
    const base = Math.max(1,points.length);
    const mask = ()=>this.travelMask(left,top,w,h,at,far);
    return { start:now, delta, enclosed, body, mask, curls,
      dx:dx/base, dy:dy/base, film:this.stamp(left,top,w,h,scale), w,h };
  }

  // Rank the mist by distance from the old frontier plus two octaves of
  // world-space variation. Bake small alpha keyframes once. Playback blends
  // neighbours continuously and never reads a pixel from the display.
  travelMask(left,top,w,h,at,far) {
    const r=this.r, cols=Math.ceil(w/10), rows=Math.ceil(h/10), steps=16;
    const atlas=this.surface(cols,(rows+2)*(steps+1)), g=atlas.getContext('2d');
    const picture=g.createImageData(atlas.width,atlas.height);
    for (let j=0; j<rows; j++) for (let i=0; i<cols; i++) {
      const x=left+(i+.5)*w/cols, y=top+(j+.5)*h/rows;
      const u=x/r.TW+y/r.TH-.5, v=y/r.TH-x/r.TW-.5;
      const a=Math.floor(u), b=Math.floor(v), du=u-a, dv=v-b;
      const d=(1-dv)*((1-du)*at(a,b)+du*at(a+1,b))+dv*((1-du)*at(a,b+1)+du*at(a+1,b+1));
      const wave=.68*TE.noise2(x/105,y/86,29)+.32*TE.noise2(x/41,y/42,144);
      const onset=Math.max(0,Math.min(.51,.47*d/far+.35*(wave-.53)-.065));
      // Fade the outer, colour-only skirt before reaching the local texture
      // border. The whole newly open footprint has unit weight here.
      const edge=this.ease(Math.min(x-left,left+w-x,y-top,top+h-y)/120);
      const duration=Math.min(1-onset,.47+.20*wave);
      for (let n=0; n<=steps; n++) {
        const k=((rows+2)*n+j+1)*cols+i;
        picture.data[4*k+3]=255*edge*(1-this.ease((n/steps-onset)/duration));
      }
    }
    g.putImageData(picture,0,0);
    const mix=this.surface(cols,rows);
    return {atlas,cols,rows,steps,mix};
  }

  retreat(ctx,e,now) {
    const p = (now-e.start)/this.duration;
    if (p>=1 || p<0) return;
    if (e.haze) {
      ctx.save();
      ctx.globalAlpha *= 1-this.ease(p);
      ctx.fillStyle='rgba(225,234,245,.04)';
      ctx.fill(e.haze,'evenodd');
      ctx.restore();
      return;
    }
    const {film,body,dx,dy,w,h} = e, {g,left,top} = film, q = this.ease(p);
    const transform = ctx.getTransform();
    if ((left+w)*transform.a+transform.e<0 || (top+h)*transform.d+transform.f<0 ||
        left*transform.a+transform.e>=ctx.canvas.width || top*transform.d+transform.f>=ctx.canvas.height) return;
    ctx.save(); ctx.clip(e.pass,'evenodd');

    g.clearRect(left,top,w+1,h+1);
    this.blit(g,body,dx*46*q,dy*46*q);
    const veil = this.strands;
    for (const a of e.curls) {
      const f = this.ease((p-a.phase)/(1-a.phase));
      if (!f) continue;
      const x=a.x+a.vx*f, y=a.y+a.vy*f, s=a.size;
      g.globalAlpha=a.alpha*Math.sin(f*Math.PI);
      g.drawImage(a.im,x-s*.5,y-s*.38,s,s*.76);
      if (veil?.width) {
        const sw=veil.width/2, sh=veil.height;
        g.globalAlpha*=.76;
        g.drawImage(veil,a.strand<.5?0:sw,0,sw,sh,x-s*.68+a.vx*f*.4,y-s*.18,s*1.36,s*.44);
      }
    }
    // The first frame needs the same feathered border as every later
    // frame, otherwise the local capture leaves a one-frame rectangle.
    {
      const mask = e.frames || (e.frames=e.mask());
      const {atlas,cols,rows,steps,mix}=mask, m=mix.getContext('2d');
      const u=p*steps, i=Math.floor(u);
      m.globalCompositeOperation='copy'; m.globalAlpha=1-(u-i);
      m.drawImage(atlas,0,i*(rows+2)+1,cols,rows,0,0,cols,rows);
      m.globalCompositeOperation='lighter'; m.globalAlpha=u-i;
      m.drawImage(atlas,0,(i+1)*(rows+2)+1,cols,rows,0,0,cols,rows);
      g.globalCompositeOperation='destination-in'; g.globalAlpha=1;
      g.drawImage(mix,left,top,w,h);
      g.globalCompositeOperation='source-over';
    }
    // Reserve the AA and sampling footprint on the *new* side. Adjacent
    // old and new cells are both state 2 and share no logical mask edge.
    // Only the local veil is erased. Never erase the scene.
    g.save();
    g.globalCompositeOperation='destination-out'; g.globalAlpha=1;
    this.blit(g,e.guard);
    g.restore();
    this.blit(ctx,film);
    ctx.restore();
  }

  // Rounded alpha ramp on an offscreen cloud layer only. The exact
  // visibility path still runs after the final world-space offset.
  feather(g,path,mode='destination-out') {
    g.save();
    g.globalCompositeOperation=mode;
    g.lineJoin='round';
    let last=0;
    for (let n=12;n>=0;n--) {
      const t=this.ease(1-n/13);
      g.globalAlpha=(t-last)/(1-last);
      g.lineWidth=12+n*8;
      g.stroke(path);
      last=t;
    }
    g.restore();
  }

  stamp(left,top,w,h,scale) {
    const c = this.surface(Math.ceil(w*scale),Math.ceil(h*scale));
    const g = c.getContext('2d');
    g.setTransform(scale,0,0,scale,-left*scale,-top*scale);
    return {c,g,left,top,scale};
  }

  blit(ctx, {c,left,top,scale,runs}, x=0, y=0, opacity=1) {
    ctx.globalAlpha = opacity;
    if (!runs) {
      ctx.drawImage(c,left+x,top+y,c.width/scale,c.height/scale);
      return;
    }
    // Snap only the run boundaries, compensating in texture coordinates.
    // The underlying artwork keeps its continuous, subpixel world position.
    const {a,d,e,f} = ctx.getTransform(), sx=a/scale, sy=d/scale;
    const bx=(left+x)*a+e, by=(top+y)*d+f;
    ctx.save(); ctx.resetTransform();
    for (const r of runs) {
      const u=bx+r.x*sx, v=by+r.y*sy, px=Math.round(u), py=Math.round(v);
      const w=Math.round(u+r.w*sx)-px, h=Math.round(v+r.h*sy)-py;
      if (px+w<=0 || px>=ctx.canvas.width || py+h<=0 || py>=ctx.canvas.height) continue;
      ctx.drawImage(c,r.u+(px-u)/sx,r.v+(py-v)/sy,w/sx,h/sy,px,py,w,h);
    }
    ctx.restore();
  }

  drift(ctx,sky,now,cap=1) {
    const t = now/1000;
    this.blit(ctx,sky.back, Math.sin(.073*t)*7, Math.cos(.083*t)*3, cap);
    this.blit(ctx,sky.front, Math.sin(.112*t+1)*13, Math.cos(.105*t)*5, .9*cap);
  }

  seal(ctx,layer,backdrop=false) {
    ctx.save();
    ctx.globalAlpha = 1;
    if (!backdrop) ctx.clip(layer.hidden,'evenodd');
    ctx.fillStyle='#303c4a'; ctx.fillRect(-16384,-16384,32768,32768);
    this.blit(ctx,layer.sky.rim);
    if (layer.pocket) {
      // Extend just the empty physical island wall, then the anonymous plate.
      ctx.fillStyle='#623e22'; ctx.fill(layer.edge,'evenodd');
      ctx.fillStyle=this.meadow(ctx); ctx.fill(layer.pocket,'evenodd');
      if (!layer.tint) {
        const {left,top,w,h}=this.bounds(this.changes(layer.state,layer.mask),64);
        const tint=this.stamp(left,top,w,h,.1);
        tint.g.fillStyle='rgba(97,136,163,.19)'; tint.g.fill(layer.pocket,'evenodd');
        this.feather(tint.g,layer.pocket);
        layer.tint=tint;
      }
      this.blit(ctx,layer.tint);
    }
    // While the old sky is in flight its dark inner edge can now be in
    // the middle of the new bank. Underlay a sample of anonymous meadow
    // just beyond that edge. Water is always projected after this pass.
    if (layer.gains && layer.sky.basis!==layer.state) {
      if (!layer.verge) {
        const {left,top,w,h}=layer.pendingBounds;
        const plate=this.stamp(left,top,w,h,Math.min(.25,Math.sqrt(240000/(w*h))));
        const g=plate.g;
        g.lineJoin='round'; g.strokeStyle=this.pigments(g).land;
        this.feather(g,layer.gains,'source-over');
        layer.verge=plate;
      }
      this.r.mapPath(ctx);ctx.clip();this.blit(ctx,layer.verge);
    }
    ctx.restore();
  }

  atmosphere(ctx,layer,now,hints=false,isolated=false) {
    const {sky} = layer;
    ctx.globalAlpha = 1;
    // Until the painter replies the old sky and departing film both
    // contain the same bank. Feather the old side too, on a bounded
    // atmosphere-only surface. Never punch a hole in the game canvas.
    const stale=layer.gains && sky.basis!==layer.state;
    if (stale && !isolated) {
      const {a:z,e:x,f:y}=ctx.getTransform();
      const w=ctx.canvas.width/z,h=ctx.canvas.height/z;
      const s=Math.min(.3,Math.sqrt(620000/(w*h)));
      let d=layer.draft;
      if (!d || d.c.width!==Math.ceil(w*s) || d.c.height!==Math.ceil(h*s)) {
        d=layer.draft=this.stamp(-x/z,-y/z,w,h,s);
      }
      d.left=-x/z; d.top=-y/z; d.scale=s;
      d.g.setTransform(s,0,0,s,-d.left*s,-d.top*s);
      d.g.clearRect(d.left,d.top,w+1/s,h+1/s);
      this.atmosphere(d.g,layer,now,false,true);
      this.blit(ctx,d);
      return;
    }
    this.drift(ctx,sky,now);
    if (this.weather && now<this.weather.end) {
      const e = this.weather;
      const t = this.ease((now-e.start)/(e.end-e.start));
      if (hints) { ctx.save(); ctx.clip(layer.hidden,'evenodd'); }
      this.blit(ctx,e,1.6*t,-.8*t,1-t);
      if (hints) ctx.restore();
    }
    if (stale) this.feather(ctx,layer.gains);
  }

  exterior(layer,now) {
    const points = this.changes(this.bankEnvelope(layer.sky.basis),layer.mask);
    if (!points.length) return null;
    // The furthest centre is 841 world pixels from a changed tile. Include
    // its largest lobe and drift, but leave the rest of the map untouched.
    const {left,top,w,h} = this.bounds(points,1180);
    const patch = this.stamp(left,top,w,h,Math.min(.2,Math.sqrt(980000/(w*h))));
    this.atmosphere(patch.g,layer,now,false,true);
    if (layer.hints) this.feather(patch.g,layer.seen);
    patch.start = now;
    patch.end = now+1350;
    return patch;
  }

  drawFog(ctx, now, layer, reveals=[], cloudsOnly=false) {
    // First cover hidden land with a permanent, fully opaque floor.
    // Current.open and all hints are outside that floor. Suppress stale
    // opaque art only for newly hinted cells until their own sky arrives.
    const pending = layer.pendingHint && layer.sky.basis!==layer.state;
    const shared = layer.hints && !pending;
    if (!cloudsOnly) this.seal(ctx,layer);
    if (layer.hints) {
      ctx.save(); ctx.clip(layer.outside,'evenodd');
      ctx.fillStyle='rgba(225,234,245,.04)';ctx.fill(layer.seen,'evenodd');
      ctx.restore();
    }
    ctx.save(); ctx.clip(shared ? layer.banks : layer.offshore,'evenodd');
    this.atmosphere(ctx,layer,now,shared);
    ctx.restore();
    if (pending) {
      ctx.save(); ctx.clip(layer.seen,'evenodd'); ctx.clip(layer.outside,'evenodd');
      ctx.clip(layer.banks,'evenodd');
      this.drift(ctx,layer.sky,now,.68);
      ctx.restore();
    }
    // Over state zero this changes only the colour of the sealed sky.
    for (const event of reveals || []) this.retreat(ctx,event,now);
  }
};
