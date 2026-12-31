// No login, API or network. Exercise the real sprite loader paths and Canvas renderer.
'use strict';
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const root = path.resolve(__dirname, '..');
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-gpu'],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const base = 'https://test.invalid/timber-empire/';
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === base)
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html lang="en"><title>Road QA</title></html>',
        });
      const file = url.slice(base.length).split('?')[0];
      if (
        url.startsWith(base) &&
        /^(assets_data\.js|js\/(config|render)\.js|assets\/terrain\/roads\/road_\w+\.png)$/.test(file)
      )
        return route.fulfill({ path: path.join(root, file) });
      errors.push('Unexpected request: ' + url);
      return route.abort();
    });
    await page.goto(base);
    for (const src of ['assets_data.js', 'js/config.js', 'js/render.js'])
      await page.addScriptTag({ url: base + src });
    const res = await page.evaluate(async () => {
      const check = (ok, msg) => {
        if (!ok) throw Error(msg);
      };
      const { ROAD_DIRT: dirt, ROAD_STONE: stone, ROAD_RAIL: rail, BRIDGE: bridge } = TE.OBJ;
      const imgs = {};
      for (const [key, url] of Object.entries(ASSET_DATA))
        if (key.startsWith('road_')) {
          const im = (imgs[key] = new Image());
          im.src = url;
          await im.decode();
          const [width, height] = key === 'road_corners' ? [768, 384] : [264, 136];
          check(im.naturalWidth === width && im.naturalHeight === height, key);
        }
      check(Object.keys(imgs).length === 33, 'Road registry');
      const canvas = document.createElement('canvas');
      canvas.width = 104;
      canvas.height = 72;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const at = (x, y) => ({ x, y, obj: layout[y * 2 + x] });
      let layout = [],
        blocked = -1,
        state = 0;
      const r = Object.assign(Object.create(TE.Renderer.prototype), {
        TW: 128,
        TH: 64,
        imgs,
        ctx,
        map: { at },
        fog: { get: (x, y) => (y * 2 + x === blocked ? state : 2) },
      });
      let exclusions = 0;
      for (let mask = 0; mask < 16; mask++) {
        const cells = Array.from({ length: 4 }, (_, i) => (mask & (1 << i) ? stone : dirt));
        layout = cells.slice();
        blocked = -1;
        const corner = () => {
          const calls = [];
          r.ctx = { drawImage: (...args) => calls.push(args) };
          r.drawRoadCorner(at(1, 1), 0, 0, 0.5);
          return calls;
        };
        const calls = corner();
        check(
          calls.length === 1 &&
            calls[0][0] === imgs.road_corners &&
            calls[0].slice(1).join() ===
              [(mask & 3) * 192, (mask >> 2) * 96, 192, 96, -48, -24, 96, 48].join(),
          'Wrong plaza ' + mask,
        );
        for (let i = 0; i < 4; i++) {
          blocked = i;
          for (state of [0, 1]) {
            check(!corner().length, 'Unseen corner');
            exclusions++;
          }
          blocked = -1;
          for (const obj of [rail, bridge, TE.OBJ.NONE]) {
            layout[i] = obj;
            check(!corner().length, 'Incomplete plaza');
            exclusions++;
          }
          layout[i] = cells[i];
        }
      }
      // Draw every directed arm via the actual bit mapping. Each fixture's diagonal
      // is empty, so there is no corner plate to conceal a bad edge.
      const dirs = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ];
      const arms = [];
      for (const obj of [dirt, stone])
        for (let m = 0; m < 16; m++) {
          const center = { x: 3, y: 3, obj };
          const cells = dirs.map(([x, y], j) => ({
            x: x + 3,
            y: y + 3,
            obj: m & (1 << j) ? (j === 1 ? bridge : stone) : TE.OBJ.NONE,
          }));
          r.map.at = (x, y) => cells.find((t) => t.x === x && t.y === y);
          const calls = [];
          r.ctx = { drawImage: (...args) => calls.push(args) };
          r.drawRoadTile(center, 0, -32);
          const key = 'road_' + (obj === stone ? 'stone_' : 'dirt_') + String(m).padStart(2, '0');
          check(
            calls.length === 1 && calls[0][0] === imgs[key] && calls[0].slice(1).join() === '-66,-34,132,68',
            key + ' registration',
          );
          arms.push({ m, obj, img: calls[0][0] });
        }
      const result = { arms: arms.length, plazas: 16, exclusions, zooms: [] };
      for (const z of [0.3, 0.37, 0.6, 1, 1.25, 1.6, 2]) {
        let joins = 0,
          pixels = 0,
          matched = 0,
          maxChannelError = 0,
          minAlpha = 255;
        for (const [sign, forward, backward] of [
          [1, 2, 8],
          [-1, 4, 1],
        ]) {
          // Fractional camera offset exercises bilinear sampling. At the native
          // 2x texel grid compare the overlap with its unblended extension too.
          const cx = z === 2 ? 52 : 52.31,
            cy = z === 2 ? 36 : 36.57;
          const sampled = [];
          for (let j = 0; j < canvas.height; j++)
            for (let i = 0; i < canvas.width; i++) {
              const u = (i + 0.5 - cx) / z / 128,
                v = (j + 0.5 - cy) / z / 64;
              const along = sign * u + v,
                lateral = v - sign * u;
              if (Math.abs(along) <= 0.042 && Math.abs(lateral) <= 0.23)
                sampled.push(4 * (j * canvas.width + i));
            }
          check(sampled.length > 0, 'Missing seam samples');
          for (const a of arms)
            if (a.m & forward)
              for (const b of arms)
                if (b.m & backward) {
                  ctx.resetTransform();
                  ctx.clearRect(0, 0, canvas.width, canvas.height);
                  ctx.setTransform(z, 0, 0, z, cx, cy);
                  const read = () => ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                  ctx.drawImage(a.img, -66 - 32 * sign, -34 - 16, 132, 68);
                  const gold = z === 2 && a.obj === b.obj ? read() : null;
                  ctx.drawImage(b.img, -66 + 32 * sign, -34 + 16, 132, 68);
                  const data = read();
                  joins++;
                  for (const p of sampled) {
                    minAlpha = Math.min(minAlpha, data[p + 3]);
                    pixels++;
                    if (gold) {
                      for (let c = 0; c < 3; c++)
                        maxChannelError = Math.max(maxChannelError, Math.abs(data[p + c] - gold[p + c]));
                      matched++;
                    }
                  }
                }
        }
        result.zooms.push({ z, joins, pixels, minAlpha, matched, maxChannelError });
      }
      return result;
    });
    console.log(JSON.stringify(res, null, 2));
    for (const record of res.zooms) {
      assert.equal(record.joins, 512);
      assert.equal(record.minAlpha, 255);
      assert.ok(record.maxChannelError <= 2, 'Unexpected colour mismatch through a shared arm');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
