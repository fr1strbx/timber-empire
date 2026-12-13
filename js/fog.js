// Туман войны. Состояния тайла: 0 — скрыт (густой туман), 1 — лёгкий туман (виден рельеф, ценное скрыто), 2 — открыт.
// Покупки нет: зона открывается наградами за квесты (TE.QUESTS в config.js).
TE.Fog = class {
  constructor(map, cfg) {
    this.map = map; this.cfg = cfg; this.C = cfg.map.chunk; this.cw = map.W / this.C; this.ch = map.H / this.C;
    this.owned = new Uint8Array(this.cw * this.ch); this.state = new Uint8Array(map.W * map.H); this.bought = 0;
    const s = cfg.start; for (let j = 0; j < s.chunks; j++) for (let i = 0; i < s.chunks; i++) this.owned[(s.chunkY + j) * this.cw + s.chunkX + i] = 1;
    (cfg.extraOwnedChunks || []).forEach(([cx, cy]) => { if (cx >= 0 && cy >= 0 && cx < this.cw && cy < this.ch) this.owned[cy * this.cw + cx] = 1; });
    this.recompute();
  }
  // Открыть чанки (награда за квест)
  reveal(chunks) { let n = 0; for (const [cx, cy] of chunks) if (cx >= 0 && cy >= 0 && cx < this.cw && cy < this.ch && !this.owned[cy * this.cw + cx]) { this.owned[cy * this.cw + cx] = 1; n++; } if (n) this.recompute(); return n; }

  isOwned(cx, cy) { return cx >= 0 && cy >= 0 && cx < this.cw && cy < this.ch && this.owned[cy * this.cw + cx] === 1; }
  chunkOf(x, y) { return [Math.floor(x / this.C), Math.floor(y / this.C)]; }

  recompute() {
    this.version = (this.version || 0) + 1;
    const map = this.map, { W, H } = map, st = this.state, O = TE.OBJ;
    st.fill(0);
  // Купленные чанки — полностью открыты (как до овалов)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [cx, cy] = this.chunkOf(x, y);
      if (this.isOwned(cx, cy)) st[y * W + x] = 2;
    }
    // Каменная мостовая — лёгкий обзор вдоль дороги за пределами чанков
    for (const t of map.tiles) {
      if (t.obj !== O.ROAD_STONE) continue;
      let dx = 0, dy = 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = map.at(t.x + ox, t.y + oy);
        if (n && (TE.isRoadObj(n.obj) || n.obj === O.BRIDGE)) { dx += ox; dy += oy; }
      }
      const along = Math.abs(dx) >= Math.abs(dy);
      const ax = along ? 3.2 : 2.0, ay = along ? 2.0 : 3.2;
      const bx = t.x + 0.5, by = t.y + 0.5;
      for (let y = Math.max(0, Math.floor(by - ay)); y <= Math.min(H - 1, Math.ceil(by + ay)); y++)
        for (let x = Math.max(0, Math.floor(bx - ax)); x <= Math.min(W - 1, Math.ceil(bx + ax)); x++) {
          const nx = (x + 0.5 - bx) / ax, ny = (y + 0.5 - by) / ay;
          if (nx * nx + ny * ny <= 1 && st[y * W + x] === 0) st[y * W + x] = 1;
        }
    }
    // Обзор вокруг зданий (кромка, не полное открытие)
    for (const b of map.buildings) {
      const r = b.def.reveal || 0, bx = b.x + b.w / 2, by = b.y + b.h / 2;
      for (let y = Math.floor(by - r); y <= by + r; y++) for (let x = Math.floor(bx - r); x <= bx + r; x++) {
        const t = map.at(x, y);
        if (t && Math.hypot(x + 0.5 - bx, y + 0.5 - by) <= r && st[y * W + x] === 0) st[y * W + x] = 1;
      }
    }
  }
  get(x, y) { return this.state[y * this.map.W + x]; }
};