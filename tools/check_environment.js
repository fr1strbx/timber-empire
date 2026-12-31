// Optional Node/Playwright QA. Nothing leaves the browser. All requests, including
// authentication and saves, are answered locally. No real storage state is loaded.
'use strict';
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const url = 'http://127.0.0.1/timber-empire/';

async function check() {
  TE.game.stopLoop();
  const { r, map, fog } = TE.game, env = r.env, cfg = TE.CONFIG;
  const expect = (ok, msg) => { if (!ok) throw Error(msg); };
  const imgs = Object.values(ASSET_DATA).map(src => Object.assign(new Image(), { src }));
  await Promise.all(imgs.map(im => im.decode()));
  expect(TE.RIVER_HALF === 1.9 && env.axis.length === 193, 'channel dimensions');
  expect(env.axis.every(({x,y}, i) => x === i / 4 && y === TE.riverY(x)), 'channel axis');
  const original = fog.owned.slice(), bridge = map.bridge, floor = Math.floor;
  const y0 = floor(bridge.y0), y1 = floor(bridge.y1);
  expect(bridge.x === 33 && bridge.w === 2 && y0 === 19 && y1 === 25, 'crossing');
  const rapids=map.tiles.filter(t=>t.obj===TE.OBJ.RAPIDS);
  expect(rapids.map(t=>[t.x,t.y].join(',')).join(' ')==='40,21 31,23 25,24 4,26 10,29 14,30','remaining rapids');
  const pier=map.at(35,20);
  expect(pier.terrain===TE.TERRAIN.WATER && pier.obj===TE.OBJ.NONE,'plain water at front pier');
  for (const x of [33, 34]) for (const [a, b] of [[y0, y1], [y1, y0]]) {
    const path = TE.Logistics.walkRoute(map, [{x, y:a}], new Set([x + ',' + b]));
    expect(path && path.length === 7 && path.every(p => map.at(p.x, p.y).obj === TE.OBJ.BRIDGE), 'worker lane');
    expect(TE.Logistics.pathRoute(map,x,a,x,b+Math.sign(b-a))?.length === 7, 'road link');
  }

  const c = document.createElement('canvas'), ctx = c.getContext('2d', {willReadFrequently:true});
  const pixels = [0,0,0], bad = [0,0,0], range = [255,0], seen = new Set();
  let frames = 0, first = null;
  const epoch=12000;
  function sample(layer, events, elapsed, x, y, z, width, height) {
    const active = (events||[]).filter(e=>epoch+elapsed>=e.start && epoch+elapsed<env.duration+e.start);
    const time = events ? epoch+elapsed : 17321+frames*991;
    let deltaPixels=0, veil=0;
    const cam = r.toScreen(x,y);
    c.width = width; c.height = height;
    ctx.setTransform(z,0,0,z,width/2-cam.x*z,height/2-cam.y*z);
    let reference;
    if (active.length && layer.hints) {
      env.drawFog(ctx,time,layer);
      reference=ctx.getImageData(0,0,width,height).data;
      ctx.save();ctx.resetTransform();ctx.clearRect(0,0,width,height);ctx.restore();
    }
    env.drawFog(ctx,time,layer,active);
    const data = ctx.getImageData(0,0,width,height).data, { W,H } = map;
    // Test the whole interior, including all internal shared edges. Reject a
    // sample only if its pixel square intersects a DIFFERENT visibility region.
    const eps = (.5 / r.TW + .5 / r.TH) / z + 1e-7;
    for (let py=0; py<height; py++) for (let px=0; px<width; px++) {
      const u = ((px+.5-width/2)/z+cam.x)/r.TW, v = ((py+.5-height/2)/z+cam.y)/r.TH;
      const i=u+v, j=v-u, a=floor(i), b=floor(j);
      if (a<0 || a>=W || b<0 || b>=H) continue;
      const state = fog.get(a,b);
      const left=floor(i-eps), right=floor(i+eps), top=floor(j-eps), bottom=floor(j+eps);
      if (left<0 || right>=W || top<0 || bottom>=H) continue;
      if (left!==right || top!==bottom) {
        if (fog.get(left,top)!==state || fog.get(right,bottom)!==state ||
            fog.get(left,bottom)!==state || fog.get(right,top)!==state) continue;
      }
      const alpha = data[4*(py*width+px)+3];
      pixels[state]++; if (state===2) seen.add(a+b*W);
      if (state===1) { range[0]=Math.min(range[0],alpha); range[1]=Math.max(range[1],alpha); }
      // During a reveal only the actual gain of open cells may carry
      // transient alpha. Settled and reset snapshots always have zero.
      const gained=state===2 && active.some(e=>e.delta[a+b*W]);
      if (gained) { deltaPixels++; veil+=alpha; }
      const hintChanged = state===1 && reference && reference[4*(py*width+px)+3]!==alpha;
      if ((state===2 && !gained && alpha!==0) || (state===0 && alpha!==255) ||
          (state===1 && (hintChanged || !alpha || alpha===255))) {
        bad[state]++; first ??= {frames,px,py,i,j,z,state,alpha};
      }
    }
    frames++;
    return deltaPixels ? +(veil/deltaPixels).toFixed(2) : 0;
  }
  const snap = () => JSON.stringify([map.tiles.map(t=>[t.terrain,t.obj]),bridge,fog.owned,fog.state,
    TE.canPlaceBuilding(map,fog,'water_mill',30,19)]);
  function zone(x,y) {
    const saved = snap(), layer = env.contours();
    for (const z of [.3,.6,1,1.6]) sample(layer,null,1800,x+.235,y+.171,z,748,443);
    expect(saved === snap(), 'render mutated world');
    return layer;
  }
  const milestones = [];
  // Check the whole reveal at one fixed camera as well as during zoom. Count
  // every unambiguous pixel, including newly open and still hidden ground.
  function checkpoints(layer, events, x, y) {
    for (const ms of [0,396,450,550,900,1100,1350,1650,1800,2200]) {
      const before = pixels.slice();
      const mean=sample(layer,events,ms,x,y,.6,963,548);
      const tested = pixels.map((n,i)=>n-before[i]);
      expect(tested.every(Boolean), 'missing visibility class at '+ms);
      milestones.push({ms,tested,mean});
    }
  }
  function checkDrift(layer) {
    c.width=982; c.height=582;
    const p=r.toScreen(32.25,17.4), z=.6;
    const frame = t => {
      ctx.resetTransform(); ctx.clearRect(0,0,c.width,c.height);
      ctx.setTransform(z,0,0,z,c.width/2-p.x*z,c.height/2-p.y*z);
      env.drawFog(ctx,t,layer);
      return ctx.getImageData(0,0,c.width,c.height).data;
    };
    const a=frame(2000), b=frame(15680), repeat=frame(2000);
    let changed=0;
    for (let i=0;i<a.length;i+=4) {
      if (Math.abs(a[i]-b[i])>2) changed++;
      for (let k=i;k<i+4;k++) expect(a[k]===repeat[k],'non-repeatable drift');
    }
    expect(changed>1000,'static clouds');
    return changed;
  }
  r.draw(1000);
  const cached = r.fogLayer;
  fog.recompute();
  expect(cached && env.contours()===cached, 'identical visibility rebuilt');
  const start = zone(32,18);
  const drift = checkDrift(start);
  const waitForSky = async () => {
    for (let i=0; !env.ready && i<1000; i++) await new Promise(done=>setTimeout(done,10));
    expect(env.ready && !env.noWorker,'worker did not deliver the current sky');
  };
  expect(fog.reveal(TE.QUESTS[0].reveal)>0,'quest reveal');
  r.draw(epoch);
  const reward = r.fogLayer, firstEvent = env.reveals[0];
  expect(firstEvent.start===epoch && reward.state.some((v,i)=>v===2 && start.state[i]!==2),'new chunk');
  sample(reward,env.reveals,0,36,16,.6,965,541);
  await waitForSky(); r.draw(epoch+210);
  const instant = () => {
    sample(r.fogLayer,env.reveals,450,36,16,1,708,423);
    return c.toDataURL();
  };
  // The presentation clock, unlike the simulation, also stays at 1x in fast-forward.
  r.draw(epoch+4500,epoch+450);
  expect(env.reveals[0]===firstEvent,'simulation clock accelerated fog');
  const before = instant(), bytes = fog.state.slice(), cell=map.at(32,17), obj=cell.obj;
  expect(TE.canPlaceBuilding(map,fog,'road',32,17).ok,'dirt road lot');
  TE.placeBuilding(map,'road',32,17); fog.recompute();
  // Compare the moving surface at identical simulation AND presentation times.
  r.draw(epoch+4500,epoch+450);
  expect(bytes.every((v,i)=>v===fog.state[i]) && reward===r.fogLayer &&
    firstEvent===env.reveals[0] && r.fadeT0===epoch && before===instant(),'road restarted retreat');
  expect(!fog.reveal(TE.QUESTS[0].reveal),'duplicate reward');
  cell.obj=obj;
  checkpoints(reward,env.reveals,36,16);
  const values=milestones.map(v=>v.mean);
  expect(values[0]>120 && values[4]>15 && values[4]<values[0] && !values.at(-1),'veil did not dissolve');
  for (let i=0;i<=132;i++)
    sample(reward,env.reveals,i*2200/132,36+Math.sin(i*.035),16,.3+1.3*i/132,507,315);
  // Second event begins before the first has finished. Neither event may
  // borrow cells from the other or replace the first event's clock.
  expect(fog.reveal([[10,3],[10,4]])===2,'overlap reward');
  r.draw(epoch+900);
  expect(env.reveals.length===2 && env.reveals[0]===firstEvent &&
    env.reveals[1].start===epoch+900 && firstEvent.start===epoch,'overlap clock');
  expect(env.reveals[1].delta.every((v,i)=>!v||!firstEvent.delta[i]),'overlapping delta');
  sample(r.fogLayer,env.reveals,900,38,16,1.6,787,445);
  await waitForSky(); r.draw(epoch+1100);
  for (let t=1100;t<=3100;t+=50) {
    env.advanceFog(epoch+t);
    sample(r.fogLayer,env.reveals,t,39,16,.6,600,383);
    if (t===2200) expect(env.reveals.length===1,'wrong event retired');
  }
  expect(!env.reveals.length,'unreleased veil');
  fog.owned.fill(1); fog.recompute();
  r.draw(epoch+4000);
  sample(r.fogLayer,env.reveals,4000,24,24,.3,964,557);
  await waitForSky(); r.draw(epoch+6200);
  expect(!env.reveals.length && r.fogLayer.sky.basis===r.fogLayer.state,'full-open settlement');
  const all=zone(33,22);
  sample(all,null,1800,24,24,.3,1890,958);
  expect(seen.size===map.tiles.length, 'map coverage');
  // Pixel test at a bend. Drive the supplied simulation clock, including
  // two identical ticks and the exact wrap of the fine ripple texture.
  const actual = r.ctx, originalCamera = { ...r.cam };
  let motion;
  try {
    r.centerOn(15, TE.riverY(15)); r.cam.zoom=1.6;
    r.fogLayer=all;
    const surf = document.createElement('canvas');
    surf.width=810; surf.height=510;
    const g=surf.getContext('2d',{willReadFrequently:true}), z=r.cam.zoom;
    const px=surf.width/2-r.cam.x*z, py=surf.height/2-r.cam.y*z;
    const snapAt = time=>{
      g.resetTransform(); g.clearRect(0,0,surf.width,surf.height);
      g.setTransform(z,0,0,z,px,py);
      env.river(time);
      return g.getImageData(0,0,surf.width,surf.height).data;
    };
    r.ctx=g;
    const reset=1000*7.65/.79;
    const a=snapAt(reset-1), repeat=snapAt(reset-1), b=snapAt(reset+1), after=snapAt(reset+999);
    let land=0, water=0, still=0, seam=0, maxDelta=0;
    for (let k=0;k<a.length;k+=4) {
      const x=((k/4)%surf.width+.5-px)/z, y=(floor(k/4/surf.width)+.5-py)/z;
      const u=x/r.TW+y/r.TH, v=y/r.TH-x/r.TW;
      const delta=(p,q)=>Math.max(...[0,1,2,3].map(j=>Math.abs(p[k+j]-q[k+j])));
      if(delta(a,repeat)) still++;
      const d=delta(a,b);
      maxDelta=Math.max(maxDelta,d);
      if (d>15) seam++;
      if (delta(a,after)>1) {
        if(Math.abs(v-TE.riverY(u))>TE.RIVER_HALF+.025) land++;
        else water++;
      }
    }
    motion={still,land,water,seam,maxDelta};
    expect(still===0 && land===0 && water>1000 && seam<300, 'motion '+JSON.stringify(motion));
    const calls=[], draw=g.drawImage.bind(g);
    let foam=0;
    g.drawImage=(img,...args)=>{
      if(img===r.imgs.river_stones || img===r.imgs.rapids_0) calls.push(args);
      if(img===r.imgs.river_wakes) foam++;
      draw(img,...args);
    };
    for(const part of rapids) {
      const pos=r.toScreen(part.x+.5,part.y+.5);
      for(const t of [0,50,300,1030,22000]) env.rapids(pos.x,pos.y,part,t);
      expect(foam===20 && calls.length===5 && calls.every(v=>String(v)===String(calls[0])), 'rapids '+[part.x,part.y]);
      calls.length=foam=0;
    }
  } finally { r.ctx=actual; Object.assign(r.cam,originalCamera); }
  const pierMill=TE.canPlaceBuilding(map,fog,'water_mill',35,18);
  expect(pierMill.ok && !pierMill.nearRapids && !TE.canPlaceBuilding(map,fog,'road',35,20).ok, 'front pier placement');
  const drawRapids=r.drawRapids, atlas=r.imgs.river_stones;
  try {
    r.drawRapids=function(x,y,t,now) {
      expect(t!==pier,'unexpected pier foam or label');
      drawRapids.call(this,x,y,t,now);
    };
    r.centerOn(35.5,20.5);
    for(const zoom of [.3,1,1.6]) {
      r.cam.zoom=zoom;
      for(const img of [atlas,null]) { r.imgs.river_stones=img; r.draw(epoch+6600); }
    }
  } finally { r.drawRapids=drawRapids; r.imgs.river_stones=atlas; Object.assign(r.cam,originalCamera); }
  const mill = TE.canPlaceBuilding(map,fog,'water_mill',30,19);
  expect(mill.ok && mill.nearRapids && cfg.rapidsBonus===.2,'water mill');
  TE.placeBuilding(map,'water_mill',30,19,mill.nearRapids);
  fog.owned.fill(0); fog.reveal([[7,3],[7,4],[8,5]]);
  // Reset bypasses the transition and starts with an immediately final sky.
  r.fogVer=-1; r.draw(epoch+7000);
  const beforeRoad = zone(34,18);
  for(let x=27;x<38;x++) TE.placeBuilding(map,x>33?'stone_road':'road',x,18);
  fog.recompute();
  r.draw(epoch+7100);
  expect(!env.reveals.length && r.fogLayer.pendingHint,'hint-only change acquired a veil');
  sample(r.fogLayer,[],7100,34,18,.6,963,548);
  await waitForSky(); r.draw(epoch+7300);
  const afterRoad = zone(34,18);
  expect(afterRoad.state.some((v,i)=>v===1 && beforeRoad.state[i]===0),'stone road hints');
  checkpoints(afterRoad,[],34,18);
  // A corner, an enclosed hole and two separate islands with a tall building.
  for (const [chunks,x,y] of [
    [[[2,2],[2,3],[2,4],[3,2],[3,4],[4,2],[4,3],[4,4]],14,14],
    [[[6,3],[6,4],[7,4],[7,5],[8,5],[9,6]],30,18],
    [[[11,11],[10,11],[11,10]],47,47],
    [[[7,3],[7,4],[8,4],[6,4],[8,5],[8,6],[10,3],[10,4],[8,7]],32,19],
    [[[11,4],[11,5],[11,6],[10,5]],46,22],
    [[[7,3],[7,4],[8,5]],33,19],
    [[[0,0],[0,1],[2,2],[3,3]],3,3]
  ]) {
    fog.owned.fill(0); fog.reveal(chunks); zone(x,y);
  }
  fog.owned.set(original); fog.recompute();
  // A rapid burst before the worker can reply. Only the last sky may
  // install, but all three delta clocks must remain alive until expiry.
  r.fogVer=-1; r.draw(epoch);
  for (const [i,chunks] of [TE.QUESTS[0].reveal,[[10,3],[10,4]],[[11,4],[11,5],[11,6]]].entries()) {
    expect(fog.reveal(chunks)>0,'river reveal');
    r.draw(epoch+i*75);
    sample(r.fogLayer,env.reveals,i*75,42,21,.6,946,525);
  }
  await waitForSky(); r.draw(epoch+450);
  expect(env.reveals.length===3 && r.fogLayer.sky.basis===r.fogLayer.state,'stale sky');
  for(const t of [450,900,1350,1800,2200,2350]) {
    r.draw(epoch+t);
    sample(r.fogLayer,env.reveals,t,46.3,22.2,1.6,870,525);
  }
  expect(!env.reveals.length,'river fade unsettled');
  fog.owned.set(original); fog.recompute();
  r.fogVer=-1; r.draw(epoch+3000);
  expect(!env.reveals.length && !env.weather,'reset retained a previous sky');
  // Verify real and fallback crossing frames, including both approach thresholds.
  const deck = r.imgs.crossing_deck, old = r.imgs.bridge_wood;
  const p = r.toScreen(34, (bridge.y0+bridge.y1)/2);
  const dest = r.ctx;
  c.width=1000; c.height=600;
  try {
    r.ctx=ctx;
    for (let k=0;k<3;k++) {
      if (k===1) r.imgs.crossing_deck=null;
      if (k===2) r.imgs.bridge_wood=null;
      ctx.resetTransform(); ctx.clearRect(0,0,c.width,c.height);
      ctx.translate(500-p.x,300-p.y);
      env.crossing(bridge,1234);
      expect(!!env.rail === (k===0),'rail mask');
      const data = ctx.getImageData(0,0,1000,600).data;
      for(const x of [33.5,34.5]) for(let y=19.5;y<=25.5;y+=.125) {
        const v=r.toScreen(x,y);
        const opacity=data[4*(floor(300+v.y-p.y)*1000+floor(500+v.x-p.x))+3];
        expect(opacity>100,'missing deck '+[x,y,k,opacity]);
      }
    }
  } finally { r.ctx=dest; r.imgs.crossing_deck=deck; r.imgs.bridge_wood=old; }
  return { roadAt450:true, overlap:true, decoded:imgs.length, motion, drift, milestones, frames, pixels, bad, first, hintAlpha:range, cells:seen.size };
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--disable-gpu']});
  try {
    const page=await browser.newPage({serviceWorkers:'block'}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',res=>{if (!res.ok()) errors.push(res.url());});
    page.on('requestfailed',req=>errors.push(req.url()));
    page.on('console',msg=>{if (msg.type()==='error') errors.push(msg.text());});
    await page.route('**/*',async route=>{
      const target=route.request().url();
      if (!target.startsWith(url)) {errors.push(target);return route.abort();}
      const file=path.resolve(root,new URL(target).pathname.slice('/timber-empire/'.length)||'index.html');
      if (!file.startsWith(root+path.sep)) return route.abort();
      return route.fulfill({path:file});
    });
    await page.addInitScript(require('./fixture_cloud'));
    await page.addInitScript(()=>{
      const request=window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame=fn=>fn.name==='loop'?0:request(fn);
    });
    await page.goto(url);
    await page.fill('#authLogin','Fixture'); await page.fill('#authPass','fake');
    await page.click('#authSubmit'); await page.waitForFunction(()=>window.TE?.game?.sel);
    const result=await page.evaluate(check);
    const manifest=require('../art/manifest.json').artwork;
    result.presentation=await page.evaluate(require('./check_presentation.js'),manifest);
    console.log(JSON.stringify(result));
    assert.deepEqual(errors,[]); assert.deepEqual(result.bad,[0,0,0]);
    assert(result.pixels.every(Boolean) && result.hintAlpha[0]>0 && result.hintAlpha[1]<255);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
