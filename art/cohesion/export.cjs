// Run with Node + sharp at the repository root after rendering. No runtime dependencies.
const fs = require('node:fs'),
  sharp = require('sharp'),
  crypto = require('node:crypto');
const { readFileSync: read, writeFileSync: write } = fs;
const source = process.env.TE_ART_OUT;
if (!source) throw Error('Set TE_ART_OUT to the render directory.');
const manifest = JSON.parse(read('art/manifest.json')),
  art = manifest.artwork;
const inventory = read('assets/inventory.tsv', 'utf8')
  .trimEnd()
  .split('\n')
  .map((l) => l.split('\t'));
const rows = new Map(inventory.slice(1).map((r) => [r[0], r]));
const registry = read('assets_data.js', 'utf8');
const round = (x) => +x.toFixed(6);
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
async function store(key, path, buf) {
  const {
    data,
    info: { width: w, height: h },
  } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let min = 255,
    max = 0,
    left = w,
    right = 0,
    top = h,
    bottom = 0;
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    min = Math.min(min, a);
    max = Math.max(max, a);
    if (a < 8) continue;
    left = Math.min(left, i % w);
    right = Math.max(right, (i % w) + 1);
    top = Math.min(top, Math.floor(i / w));
    bottom = Math.max(bottom, Math.floor(i / w) + 1);
  }
  const rec = { path, sha256: hash(buf), size: [w, h], bytes: buf.length, alpha: [min, max] };
  write(path, buf);
  if (key) {
    const row = rows.get(key);
    if (path !== row[2]) throw Error(key);
    row.splice(3, 7, buf.length, rec.sha256, w, h, 'RGBA', min, max);
  }
  return [rec, right - left, bottom - top];
}
// Distance to the structural base and discrete supports, in game units.
// Both lobes are clipped to the real lot. No opaque shadow above a wall.
async function shadow(k, item, m) {
  const {
    ax,
    ay,
    scale,
    plan: [w, h],
  } = item.registration;
  const width = scale * 64 * (w + h),
    n = Math.round(width * 0.82);
  const raw = Buffer.alloc(n * n * 4);
  const [[a, c], [b], [, d]] = m.plan;
  const pad = Math.min(0.13, (b - a) * 0.09);
  // Exposed supports and detached service props on the same map plane.
  const supports =
    {
      carpenter_lvl2: [
        [0.45, 1.17, 1.26, 1.58],
        [0.5, 1.412, 0.46, 0.92],
        [1.46, 1.7, 0.47, 1.08],
      ],
      water_mill: [
        [0.777, 0.99, 2.68, 2.89],
        [1.55, 1.78, 2.68, 2.89],
      ],
      loading_lvl3: [
        [0.235, 0.45, 1.81, 1.93],
        [0.53, 0.84, 1.65, 1.79],
      ],
      house_forester_v2: [[1.55, 1.937, 0.184, 0.971]],
      steam_mill: [
        [2.15, 2.5, 0.33, 0.75],
        [2.2, 2.47, 1.845, 2.061],
      ],
      pulp_mill: [
        [2.14, 2.95, 0.54, 1.33],
        [2.31, 2.81, 1.69, 2.14],
      ],
    }[k] || [];
  const field = (x, y, l, r, t, b) => Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b));
  for (let i = 0; i < n * n; i++) {
    const sx = (((i % n) + 0.5) / n - ax) * width,
      sy = ((Math.floor(i / n) + 0.5) / n - ay) * width;
    const x = w + (sy + sx * 0.5) / 64,
      y = h + (sy - sx * 0.5) / 64;
    const inside = Math.min(x, y, w - x, h - y);
    if (inside <= 0) continue;
    const base = field(x, y, a, b, c, d);
    let foot = base;
    if (k.startsWith('carpenter') || k === 'storage_lvl1') {
      foot = Infinity;
      for (const p of [a, b - pad])
        for (const q of [c, d - pad]) foot = Math.min(foot, field(x, y, p, p + pad, q, q + pad));
    }
    if (m.entry) {
      const [u, v] = m.entry;
      foot = Math.min(
        foot,
        u > b ? field(x, y, b, u, v - 0.32, v + 0.32) : field(x, y, u - 0.29, u + 0.29, d, v),
      );
    }
    let soft = field(x - 0.094, y - 0.012, a, b, c, d);
    let broad = base;
    if (k === 'carpenter_lvl2') soft = broad = foot = Infinity;
    for (const [p, q, r, s] of supports) {
      foot = Math.min(foot, field(x, y, p, q, r, s));
      soft = Math.min(soft, field(x - 0.045, y - 0.012, p, q, r, s));
      broad = Math.min(broad, foot);
    }
    const alpha = Math.min(
      204,
      105 * Math.exp(-390 * foot * foot) +
        84 * Math.exp(-41 * soft * soft) +
        19 * Math.exp(-39 * broad * broad),
    );
    const byte = Math.round(alpha * Math.min(1, inside / 0.055));
    if (byte) raw.set([34, 26, 13, byte], i * 4);
  }
  const png = await sharp(raw, { raw: { width: n, height: n, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  [item.shadow] = await store(k + '_shadow', item.shadow.path, png);
}
(async () => {
  const keys = process.argv.slice(2);
  for (const k of keys) {
    const item = art[k];
    if (k === 'storage_lvl1') {
      // Measured ranges on the existing shed, including the four stone feet.
      await shadow(k, item, {
        plan: [
          [0.256, 0.247],
          [1.744, 0.247],
          [1.744, 1.753],
          [0.256, 1.753],
        ],
      });
      continue;
    }
    const m = JSON.parse(read(source + '/' + k + '.json'));
    const buf = read(source + '/' + k + '.png');
    if (m.resolution !== 2048) throw Error('draft ' + k);
    const [l, t, span] = m.frame;
    function uv([x, y, z = 0]) {
      return [(64 * (x - y) - l) / span, (32 * (x + y) - 32 * Math.sqrt(6) * z - t) / span];
    }
    const contact = (p) => uv(p).map((a) => round(a * m.resolution));
    const size = Math.ceil(span * 0.8) * 2;
    const png = await sharp(buf)
      .resize(size, size, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const [rt, ww, hh] = await store(k, item.runtime.path, png);
    [item.master] = await store(null, item.master.path, buf);
    if (item.master.size.some((d) => d !== 2048)) throw Error('wrong frame');
    const registration = { ...item.registration, ...m.registration };
    for (const [id, pos] of Object.entries(m.attachments)) registration[id] = uv(pos).map(round);
    // A visual apron uses the actual front step, never a road-graph node.
    if (m.entry && k !== 'water_mill') {
      const [x, y] = m.entry,
        [w, h] = registration.plan;
      const edge = w - x < h - y ? 'x' : 'y';
      registration.step = { edge, at: m.entry, halfWidth: k === 'house_workers_v2' ? 0.234 : 0.1875 };
    }
    if (k === 'water_mill') registration.baked = 'planks_pile';
    Object.assign(item, {
      runtime: rt,
      registration,
      groundContacts: m.plan.map(contact),
      entry: m.entry && contact(m.entry),
      visibleWorld: [ww, hh].map((d) => round((d * span) / size)),
      sourceRectInRuntime: [0, 0, size, size],
    });
    for (const [id, v] of Object.entries(art))
      if (v.aliasOf === k) {
        [v.runtime] = await store(id, v.runtime.path, png);
        v.registration = { ...registration, shadow: k + '_shadow' };
      }
    await shadow(k, item, m);
    console.log(k, size, rt.bytes, item.visibleWorld);
  }
  const url = Object.fromEntries([...rows].map(([k, r]) => [k, r[2] + '?v=' + r[4].slice(0, 12)]));
  const reg = Object.fromEntries(Object.entries(art).map(([k, v]) => [k, v.registration]));
  write('assets/inventory.tsv', inventory.map((r) => r.join('\t')).join('\n') + '\n');
  write(
    'assets_data.js',
    registry
      .replace(
        /window\.ASSET_DATA = [^;]+;/,
        'window.ASSET_DATA = ' + JSON.stringify(url, null, 2) + ';',
      )
      .replace(
        /window\.ART_REGISTRATION = [^;]+;/,
        'window.ART_REGISTRATION = ' + JSON.stringify(reg, null, 2) + ';',
      ),
  );
  write('art/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
