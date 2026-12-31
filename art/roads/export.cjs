// Offline projection of the two painted surfaces. No JavaScript texture work at runtime.
'use strict';
const sharp = require('sharp');
const path = require('node:path');
const fs = require('node:fs');
const W = 264,
  H = 136,
  pad = 4,
  cell = W - 2 * pad,
  samples = 3;
const { abs, min, max, floor, hypot, round, cos, sin, PI } = Math;
const output = process.env.TE_ART_OUT || path.join(__dirname, '../../assets/terrain/roads');
const unit = (x) => x - floor(x);
const mix = (a, b, t) => a + (b - a) * t;
function smooth(a, b, v) {
  const k = min(1, max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

// Paver joints measured on the original sheet. Avoid incomplete edge pieces.
const joints = [
  [0, 888, 1046, 1170, 1350, 1538, 1650, 1773],
  [100, 989, 1216, 1277, 1425, 1581, 1704],
  [197, 926, 1049, 1224, 1348, 1451, 1573, 1730],
  [295, 991, 1206, 1363, 1484, 1666],
  [393, 915, 1127, 1325, 1414, 1597, 1701],
  [491, 969, 1104, 1267, 1385, 1561, 1724],
  [589, 1033, 1223, 1343, 1441, 1604, 1718],
  [687, 931, 1107, 1275, 1386, 1526, 1658],
  [784, 1043, 1218, 1369, 1483, 1656],
  [885],
];
const blocks = joints.flatMap(([top, ...row], i) =>
  row.slice(1).map((right, j) => [row[j] - 1, top - 1, right - row[j] + 2, joints[i + 1][0] - top + 2]),
);
let rgb;
function paint(x, y, c) {
  return rgb[3 * (round(max(0, y)) * 1774 + round(x)) + c];
}
// Periodic continuity on both axes with a smooth 20% blend across the cut.
function clay(x, y, c) {
  const u = unit(x + 0.21),
    v = unit(y + 0.32);
  const a = 14 + 710 * u,
    b = 10 + 710 * v;
  const k = smooth(0, 0.2, u),
    l = smooth(0, 0.2, v);
  let p = paint(a, b, c);
  if (k < 1) p = mix(paint(a + 710, b, c), p, k);
  if (l < 1) {
    let q = paint(a, b + 710, c);
    if (k < 1) q = mix(paint(a + 710, b + 710, c), q, k);
    p = mix(q, p, l);
  }
  return p;
}

// All four arms end on the same road profile. The metric is the distance to
// the nearest connected half-axis, with a little rounding in re-entrant turns.
function profile(m, x, y) {
  const a = abs(x),
    b = abs(y);
  const i = m & (x > 0 ? 2 : 8),
    j = m & (y > 0 ? 4 : 1);
  if (i && j) return min(a, b) - 0.016 * max(0, 1 - abs(a - b) / 0.064) ** 2;
  return i ? b : j ? a : hypot(x, y);
}
function shade(m, stone, x, y, acc, plaza = false) {
  const edge = max(abs(x), abs(y));
  if (edge > 0.625) return;
  const d = plaza ? 0 : profile(m, x, y);
  if (d > 0.398) return;
  const u = 2 * PI * x,
    v = 2 * PI * y;
  const fleck = 0.47 * sin(11 * u + 13 * v) + 0.39 * cos(13 * u - 17 * v) + 0.24 * sin(19 * u + 25 * v);
  const grit = clay(x, y, 1) - 127;
  const waviness = 0.008 * sin(4 * u - 3 * v) + 0.005 * cos(5 * u + 7 * v) + 0.011 * fleck + 0.00051 * grit;
  const r = d + waviness;
  let alpha = 1 - smooth(0.299, 0.369, r);
  if (!alpha) return;

  // +x and +y cells render later. For an edge target T and next arm F*T,
  // the earlier shoulder is (T-F*T)/(1-F*T), so source-over gives T.
  // Opaque cores use extra bleed for minification. An irregular start on
  // the incoming arm feathers mixed material joins without a new sprite.
  if (!plaza && edge > 0.407) {
    const s = abs(x) > abs(y) ? x : y;
    const t = smooth(-0.058, 0.046, (s < 0 ? edge - 0.5 : 0.5 - edge) + 0.6 * waviness);
    if (s < 0) alpha *= 1 - t;
    else if (alpha < 1) alpha *= t / (1 - alpha * (1 - t));
    else alpha *= 1 - smooth(0.592, 0.625, edge);
  }
  // Sample the whole texel in the central overlap. Both sides then supply
  // identical straight RGB even where incoming subpixel alpha changes.
  if (!alpha && d > 0.255) return;

  // Two faint compacted wheel lines, worn centre, cut rim, earthen shoulder.
  const run = m === 5 || m === 10 ? 1 : m ? smooth(0.06, 0.24, taper(m, x, y)) : 0;
  const wheel = run * (15 * smooth(0.042, 0, abs(r - 0.162)) - 7 * smooth(0.028, 0, abs(r - 0.2)));
  const shade =
    10 * smooth(0.24, 0.04, r) -
    wheel -
    21 * smooth(0.19, 0.3, r) -
    28 * smooth(0.023, 0, abs(r - 0.286)) -
    6 * smooth(0.3, 0.36, r);
  const mortar = stone ? smooth(0.309, 0.29, d + 0.36 * waviness) : 0;

  // Globally registered courses. Vary the phase in the interior only so that
  // the border row ends exactly on the line where the dressed edging starts.
  let block, weight, lit;
  if (mortar) {
    const py = 10 * unit(y) + 0.016 * sin(7 * u + v);
    const px =
      10 * unit(x) + 0.024 * cos(u - 4 * v) + (floor(py) & 1 ? 0.38 : 0) * smooth(0.23, 0.14, abs(x));
    const i = floor(px + 10) % 10,
      j = floor(py + 10) % 10;
    const id = (i * 47 + j * 29 + i * j * 7 + j * j * 3) % blocks.length;
    block = blocks[id];
    const [l, top, w, h] = block;
    const bx = l + unit(px) * w,
      by = top + unit(py) * h;
    weight = [paint(bx, by, 0), paint(bx, by, 1), paint(bx, by, 2)];
    const border = profile(
      m,
      abs(x) > 0.41 ? x : (floor(x * 10) + 0.5) / 10,
      abs(y) > 0.41 ? y : (floor(y * 10) + 0.5) / 10,
    );
    lit = (!plaza && border > 0.2 ? 17 : 0) - 28 * smooth(0.273, 0.302, d);
  }
  for (let c = 0; c < 3; c++) {
    const base = c === 1 ? 127 + grit : clay(x, y, c);
    const earth = base + [-1, 10, 10][c] + shade;
    const p = mortar ? mix(earth, (weight[c] - 118) * 1.14 + [143, 145, 141][c] + lit, mortar) : earth;
    acc[c] += min(255, max(0, p));
  }
  acc[3] += alpha;
  if (acc.length > 4) acc[4]++;
}
function taper(m, x, y) {
  const a = m & (x > 0 ? 2 : 8) ? abs(x) : 0;
  const b = m & (y > 0 ? 4 : 1) ? abs(y) : 0;
  return max(a, b);
}
// A filled 2x2 square needs a corner treatment. The four-neighbour mask
// alone cannot distinguish a right-angle bend from a continuous paved yard.
// Use the same global material phase at each common vertex. Interpolate the
// four possible materials in the same order as the ordinary painted arms.
async function plazas() {
  const w = 192,
    h = 96;
  const data = Buffer.alloc(4 * 16 * w * h);
  for (let i = 0; i < w * h; i++) {
    const colors = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
    for (let s = 0; s < samples; s++)
      for (let t = 0; t < samples; t++) {
        const a = ((i % w) + (s + 0.5) / samples - w / 2) / cell;
        const b = (2 * (floor(i / w) + (t + 0.5) / samples - h / 2)) / cell;
        const x = a + b,
          y = b - a;
        const alpha = 1 - smooth(0.249, 0.356, max(abs(x), abs(y)));
        if (!alpha) continue;
        const u = unit(x) - 0.5,
          v = unit(y) - 0.5;
        const earth = [0, 0, 0, 0],
          block = [0, 0, 0, 0];
        shade(0, false, u, v, earth, true);
        shade(0, true, u, v, block, true);
        const tx = smooth(-0.046, 0.058, x),
          ty = smooth(-0.046, 0.058, y);
        for (let mask = 0; mask < 16; mask++) {
          const k = mix(mix(mask & 1, (mask >> 1) & 1, tx), mix((mask >> 2) & 1, (mask >> 3) & 1, tx), ty);
          for (let c = 0; c < 3; c++) colors[mask][c] += mix(earth[c], block[c], k) * alpha;
          colors[mask][3] += alpha;
        }
      }
    for (let mask = 0; mask < 16; mask++) {
      const p = 4 * ((i % w) + (mask % 4) * w + 4 * w * (floor(i / w) + h * floor(mask / 4)));
      const col = colors[mask];
      if (col[3]) {
        for (let c = 0; c < 3; c++) data[p + c] = round(col[c] / col[3]);
        data[p + 3] = round((255 * col[3]) / (samples * samples));
      }
    }
  }
  await sharp(data, { raw: { width: w * 4, height: h * 4, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(path.join(output, 'road_corners.png'));
}
async function build() {
  fs.mkdirSync(output, { recursive: true });
  const source = await sharp(path.join(__dirname, 'material.png'))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (source.info.width !== 1774 || source.info.height !== 887) throw Error('Wrong road material sheet');
  rgb = source.data;
  await plazas();
  for (const material of ['dirt', 'stone'])
    for (let m = 0; m < 16; m++) {
      const data = Buffer.alloc(4 * W * H);
      for (let i = 0; i < W * H; i++) {
        const acc = [0, 0, 0, 0, 0];
        for (let s = 0; s < samples; s++)
          for (let t = 0; t < samples; t++) {
            const a = ((i % W) + (s + 0.5) / samples - W / 2) / cell;
            const b = (2 * (floor(i / W) + (t + 0.5) / samples - H / 2)) / cell;
            shade(m, material === 'stone', a + b, b - a, acc);
          }
        const alpha = round((255 * acc[3]) / (samples * samples));
        if (alpha) {
          for (let c = 0; c < 3; c++) data[4 * i + c] = round(acc[c] / acc[4]);
          data[4 * i + 3] = alpha;
        }
      }
      const key = 'road_' + material + '_' + String(m).padStart(2, '0');
      await sharp(data, { raw: { width: W, height: H, channels: 4 } })
        .png({ compressionLevel: 9 })
        .toFile(path.join(output, key + '.png'));
    }
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
