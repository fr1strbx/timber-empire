// Offline Playwright test. Optionally pass a second, untouched checkout for comparison:
// CHROMIUM_PATH=/usr/bin/chromium node tools/check_depth.js ../baseline
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { createHash } = require('node:crypto');
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const root = path.resolve(__dirname, '..'), url = 'http://127.0.0.1/timber-empire/';

function world(dir) {
  const scope = {};
  scope.window = scope;
  for (const name of ['config','rng','mapgen','fog','logistics','render'])
    vm.runInNewContext(fs.readFileSync(path.join(dir,'js',name+'.js'),'utf8'),scope);
  const T = scope.TE, map = T.generateMap(T.CONFIG), fog = new T.Fog(map,T.CONFIG);
  const terrain = digest(map.tiles), states = [], lanes = [];
  const sample = () => {
    const sites = [];
    for (const id of Object.keys(T.BUILDINGS)) for (const p of map.tiles)
      sites.push(T.canPlaceBuilding(map,fog,id,p.x,p.y));
    states.push([sites.length,digest([fog.owned,fog.state,sites])]);
  };
  sample();
  fog.reveal(T.QUESTS[0].reveal); sample();
  fog.owned.fill(1); fog.recompute(); sample();
  for (const x of [33,34]) for (const [y,end] of [[19,25],[25,19]]) {
    const route = T.Logistics.walkRoute(map,[{x,y}],new Set([x+','+end]));
    assert.equal(route.length,7);
    lanes.push(route);
  }
  const mill = T.canPlaceBuilding(map,fog,'water_mill',30,19);
  assert(mill.ok && mill.nearRapids && T.CONFIG.rapidsBonus===.2);
  T.placeBuilding(map,'water_mill',30,19,true);
  for (let x=27;x<=37;x++) T.placeBuilding(map,x<=33?'road':'stone_road',x,18);
  fog.owned.fill(0); fog.reveal([[7,3],[7,4],[8,5]]); sample();

  // A view ray runs along (+x,+y). If two footprints can cross the same
  // ray and one ends before the other starts, its walls must be drawn first.
  const renderer = Object.create(T.Renderer.prototype);
  const plans = [...new Set(Object.values(T.BUILDINGS).map(b=>b.size.join('x')))]
    .map(s=>s.split('x').map(Number));
  const random = T.makeRng(442);
  let ordered = 0, corners = 0;
  for (let i=0;i<2000;i++) {
    const cells = [], objects = [];
    for (let n=0;n<22;n++) {
      const x=Math.floor(random()*10), y=Math.floor(random()*10);
      const [w,h]=plans[Math.floor(random()*plans.length)];
      if (cells.some(b=>x<b.x+b.w && b.x<x+w && y<b.y+b.h && b.y<y+h)) continue;
      const lot={x,y,w,h}; cells.push(lot);
      // The 1×1 standing object is a tree. Roads and rails are ground only.
      objects.push(w===1 ? {...lot,obj:T.OBJ.TREE} :
        {x:x+w-1,y:y+h-1,obj:T.OBJ.BUILDING,building:lot});
    }
    objects.sort((a,b)=>(a.x+a.y)-(b.x+b.y)||a.x-b.x);
    const order=renderer.depthOrder(objects).map(t=>t.building||t);
    assert.equal(new Set(order).size,cells.length);
    for (let j=0;j<order.length;j++) for (const b of order.slice(j+1)) {
      const a=order[j];
      if (a.x-a.y-a.h>=b.x-b.y+b.w || b.x-b.y-b.h>=a.x-a.y+a.w) continue;
      assert(!(b.x+b.w<=a.x || b.y+b.h<=a.y),'reversed overlap '+JSON.stringify({a,b}));
      if (a.x+a.w===b.x && a.y+a.h===b.y) corners++;
      ordered++;
    }
  }
  assert(corners>0);
  return {terrain,states,bridge:digest([map.bridge,lanes]),ordered,corners};
}

async function connect(page,dir) {
  const errors = [];
  page.on('pageerror',e=>errors.push(e.stack));
  page.on('requestfailed',req=>errors.push(req.url()));
  page.on('response',res=>{if(!res.ok())errors.push(res.url());});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/*',route=>{
    const u=route.request().url();
    if (!u.startsWith(url)) return route.abort();
    const file=path.resolve(dir,new URL(u).pathname.slice('/timber-empire/'.length)||'index.html');
    return file.startsWith(dir+path.sep) ? route.fulfill({path:file}) : route.abort();
  });
  await page.addInitScript(require('./fixture_cloud'));
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if (fn.name!=='loop') return raf(fn);
      window.step=fn; return 0;
    };
    window.ms=1500;
    performance.now=()=>window.ms;
    Math.random=()=>.4;
  });
  await page.goto(url);
  await page.fill('#authLogin','Fixture'); await page.fill('#authPass','fake');
  await page.click('#authSubmit'); await page.waitForFunction(()=>window.TE?.game?.sel);
  if (await page.isVisible('#tvSkip')) await page.click('#tvSkip');
  await page.evaluate(()=>{
    window.g=TE.game;
    window.tick=dt=>{ window.ms+=dt; window.step(); };
    window.view=(x,y,z)=>{
      g.r.centerOn(x,y); g.zoom.target=g.r.cam.zoom=z; tick(0);
    };
    g.setPanelCollapsed(true);
    g.quests.i=TE.QUESTS.length-1;
    Object.assign(g.state,{coins:1000,logs:100,storageCap:100});
    g.state.techs.carpentry=true;
    g.fog.owned.fill(1); g.fog.recompute(); g.r.fogVer=-1;
    view(29,13.5,.6);
  });
  return errors;
}

// The actual input handler centers the whole plan at the pointer, even for
// an odd length. Use CSS pixels at both DPRs and move the camera first.
async function place(page) {
  await page.mouse.move(640,380); await page.mouse.down();
  await page.mouse.move(679,402,{steps:3}); await page.mouse.up();
  const pan = await page.evaluate(()=>{
    const {r}=g,p=r.toScreen(29,13.5);
    return [(p.x-r.cam.x)*r.cam.zoom,(p.y-r.cam.y)*r.cam.zoom].map(Math.round);
  });
  assert.deepEqual(pan,[39,22]);
  await page.mouse.wheel(0,-120);
  await page.waitForFunction(()=>TE.game.zoom.target>.6);
  assert(await page.evaluate(()=>{tick(0);return g.r.cam.zoom>.6;}));
  await page.setViewportSize({width:1152,height:704});
  await page.waitForFunction(()=>TE.game.r.canvas.width===1152 && TE.game.r.canvas.height===704);
  for (const [id,x,y,z] of [['road',27,12,.3],['storage',25,12,.6],
    ['rail_station',19,12,1],['steam_mill',22,12,1.6],['workers_hut',28,12,1.6]]) {
    await page.evaluate(([id,x,y,z])=>{
      const [w,h]=TE.BUILDINGS[id].size;
      g.setBuildMode(id);
      if (TE.BUILDINGS[id].era > 1) {
        if (TE.Cloud.active && g.state.buildMode === id) throw Error('industrial build mode unlocked');
        // Isolate the retained renderer geometry after verifying the release gate.
        g.state.buildMode = id;
      }
      view(x+w/2,y+h/2,z);
    },[id,x,y,z]);
    await page.mouse.move(577,352); await page.mouse.move(576,352);
    const ghost=await page.evaluate(()=>{
      const {type,x,y,ok}=g.r.ghost;
      tick(0);return [type,x,y,ok];
    });
    assert.deepEqual(ghost.slice(0,3),[id,x,y]);
    if (id==='workers_hut') assert(ghost[3]);
  }
  await page.mouse.click(576,352);
  assert.deepEqual(await page.evaluate(()=>{
    const {r,map}=g,b=map.at(28,12).building;
    tick(0);return [b.type,b.x,b.y,b.w,b.h,map.tiles.filter(t=>t.building===b).length,r.ghost];
  }),['workers_hut',28,12,2,3,6,null]);
  await page.evaluate(()=>g.setBuildMode('storage'));
  await page.mouse.move(577,352);
  assert.equal(await page.evaluate(()=>g.r.ghost.ok),false);
  await page.evaluate(()=>g.setBuildMode(null));
}

// Isolate the status/selection paint by toggling it over exactly the same frame.
// Ignore the label above the lot. Measure only opaque sprite pixels below it.
function paintDelta(mode) {
  const {r,map}=g, foreground=mode==='foreground';
  const hut=foreground ? map.at(31,15).building : map.at(28,12).building;
  if (foreground) {
    g.state.hqUpgraded=true;
    hut.level=2;
    if (r.getBuildingSpriteKey(hut)!=='house_forester_lvl2') throw Error('wrong HQ level');
    for (let x=30;x<34;x++) TE.placeBuilding(map,'road',x,17);
    r.workers=[{id:6,role:'woodcutter',state:'walk',x:31.77,y:17.5,dirRow:2,carryAmount:1}];
  }
  view(hut.x+hut.w/2,hut.y+hut.h/2,1.6);
  const {width:w,height:h}=r.canvas, {ctx}=r;
  const read=()=>ctx.getImageData(0,0,w,h).data;
  const first=read(), saved=hut.problemBlink;
  if (mode==='status') hut.problemBlink=null; else g.selectBuilding(hut);
  tick(0);
  const other=read(), rect=r.buildingSpriteRect(hut), transform=ctx.getTransform();
  const wall=document.createElement('canvas');
  wall.width=w;wall.height=h;
  const c=wall.getContext('2d',{willReadFrequently:true});
  c.setTransform(transform); c.drawImage(rect.img,rect.x,rect.y,rect.w,rect.h);
  const alpha=c.getImageData(0,0,w,h).data;
  let pose;
  if (foreground) {
    c.resetTransform(); c.clearRect(0,0,w,h); c.setTransform(transform);
    r.ctx=c;
    try {r.drawWorkersOccluded(g.simClock());} finally {r.ctx=ctx;}
    pose=c.getImageData(0,0,w,h).data;
  }
  const top=r.toScreen(hut.x,hut.y).y+16;
  let count=0, changed=0, ground=0, worker=0, marked=0;
  for (let p=4*w*Math.ceil(h/2+(top-r.cam.y)*r.cam.zoom);p<first.length;p+=4) {
    // Allow 7 levels of underpaint through a 248/255 body plus rounding.
    const diff=Math.max(Math.abs(first[p]-other[p]),Math.abs(first[p+1]-other[p+1]),
      Math.abs(first[p+2]-other[p+2]));
    if (pose && pose[p+3]>=248) {worker++; if (diff>9) marked++;}
    if (alpha[p+3]>=248) {count++;if(diff>9) changed++;}
    else if (!alpha[p+3] && diff>5) ground++;
  }
  g.selectBuilding(null); hut.problemBlink=saved; tick(0);
  return {count,changed,ground,worker,marked};
}

function commute() {
  const {r,state,map,fog,actions}=g;
  const hut=map.at(28,12).building, shop=map.at(34,15).building;
  if (actions.assignStaff(shop)) throw Error('disconnected assignment');
  const pave=(x,y)=>{
    if (!TE.canPlaceBuilding(map,fog,'road',x,y).ok) throw Error('bad road site');
    TE.placeBuilding(map,'road',x,y);
  };
  for (const [x,y] of [[30,13],[32,13],[33,13],[33,14],[33,15]]) pave(x,y);
  // This original street links the hut and workshop but stops short of
  // the bridge. Only the current rules warn about the missing forest route.
  if (TE.Logistics.roadNetwork && TE.Logistics.problemOf(map,state,hut)?.code !== 'no-road')
    throw Error('false forest connection');
  for (const y of [16,17,18]) pave(33,y);
  fog.recompute(); view(32,14,.6); tick(50);
  const path=TE.Logistics.pathBetween(map,hut,shop), before=shop.problemCode;
  if (hut.problemCode || !actions.assignStaff(shop)) throw Error('connected assignment');
  const w=r.workers[0], entry=w.path.at(-1), samples=[];
  function trace(worker) {
    tick(100);
    samples.push([worker.x,worker.y,worker.dirRow,worker.commute,worker.insideUid,worker.inHut]);
  }
  for (let i=0;i<60 && !(w.insideUid && state.beams);i++) trace(w);
  const forward=[before,shop.problemCode,shop.uid,w.insideUid,state.beams,state.logs];
  const save=g.snapshot();
  if (!g.restore(JSON.parse(JSON.stringify(save)))) throw Error('restore failed');
  const resumed=g.snapshot(); delete save.savedAt; delete resumed.savedAt;
  const returning=r.workers[0];
  actions.sendWorkerToRest(null,returning);
  for (let i=0;i<60 && !returning.inHut;i++) trace(returning);
  return {path,entry,samples,forward,save,resumed,home:returning.inHut};
}

// Find a genuine intersection of opaque wall and worker pixels, not an
// assumed screen coordinate. Choose a point well inside both silhouettes.
function target({rear,z}) {
  const {r,map}=g, hut=map.at(28,12).building;
  g.selectBuilding(null); document.getElementById('toast').textContent='';
  // Stay clear of the neighboring HQ's eave, which legitimately hides
  // the right shoulder of a walker at the far end of the front street.
  const worker={x:28.8,y:rear?11.5:15.5,state:'walk',role:'woodcutter',id:6,dirRow:2};
  r.workers=[worker]; view(worker.x,worker.y,z);
  const rect=r.buildingSpriteRect(hut);
  const c=document.createElement('canvas'); c.width=c.height=240;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const sample=draw=>{
    ctx.resetTransform();ctx.clearRect(0,0,240,240);
    ctx.setTransform(z,0,0,z,120-r.cam.x*z,120-r.cam.y*z);
    const saved=r.ctx; r.ctx=ctx;
    try { draw(); } finally {r.ctx=saved;}
    return ctx.getImageData(0,0,240,240).data;
  };
  const raw=sample(()=>r.drawWorkers(g.simClock()));
  const wall=sample(()=>ctx.drawImage(rect.img,rect.x,rect.y,rect.w,rect.h));
  const shown=sample(()=>r.drawWorkersOccluded(g.simClock()));
  let point=null, hits=0, best=Infinity;
  for (let dy=-Math.floor(64*z);dy<0;dy++) for (let dx=-Math.floor(21*z);dx<21*z;dx++) {
    const i=4*((dy+120)*240+dx+120)+3;
    if (![0,4,-4,960,-960].every(d=>wall[i+d]>=245 && raw[i+d]>=245)) continue;
    if (rear?shown[i]>12:shown[i]!==raw[i]) throw Error('worker depth mismatch');
    hits++;
    const dist=Math.hypot(dx,dy+30*z);
    if (dist<best) {best=dist;point=[r.canvas.width/2+dx,r.canvas.height/2+dy];}
  }
  if (!point || document.elementFromPoint(...point)!==r.canvas) throw Error('unreachable worker target');
  return {point,hits};
}

// Front-to-back alpha picking in a dense street. Choose an actual double
// hit on two buildings, then repeat at different scales and fractional pans.
function street() {
  g.selectBuilding(null);
  const {r,map,fog}=g;
  r.workers=[];
  const lots=[['workers_hut',20,9],['tenement',22,10],['rail_station',20,12],['steam_mill',22,12]]
    .map(([id,x,y])=>{
      if (!TE.canPlaceBuilding(map,fog,id,x,y).ok) throw Error('street fixture '+id);
      return Object.assign(TE.placeBuilding(map,id,x,y),{uid:100+map.buildings.length,staffList:[]});
    });
  const order=[];
  for(const [x,y,z] of [[22,12,.3],[21.018,12.135,.6],[22.215,11.8,1],[22,12,1.6]]) {
    view(x,y,z);
    order.push(r.drawOrder.map(t=>lots.indexOf(t.building)).filter(i=>i>=0));
  }
  const rects=order.at(-1).map(i=>r.buildingSpriteRect(lots[i]));
  const c=document.createElement('canvas'); c.width=480;c.height=320;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const layers=rects.map(rect=>{
    ctx.resetTransform(); ctx.clearRect(0,0,c.width,c.height);
    ctx.setTransform(1.6,0,0,1.6,240-r.cam.x*1.6,160-r.cam.y*1.6);
    ctx.drawImage(rect.img,rect.x,rect.y,rect.w,rect.h);
    return ctx.getImageData(0,0,c.width,c.height).data;
  });
  for(let dy=-112;dy<110;dy+=3) for(let dx=-172;dx<172;dx+=3) {
    const pixel=((160+dy)*c.width+240+dx)*4+3;
    const opaque=layers.filter(data=>data[pixel]>245);
    if (opaque.length<2 || opaque.at(-1)!==layers.at(-1)) continue;
    const point=[r.canvas.width/2+dx,r.canvas.height/2+dy];
    if(document.elementFromPoint(...point)===r.canvas) return {point,order};
  }
  throw Error('street test missed overlapping artwork');
}

// V5 starts production at the game clock (1500 in this fixture), instead
// of starting at navigation time. Walking now starts AND ends at the door
// facing the road. Compare the full sampled traces across DPR, and the shared
// road cells, direction changes, save and inventory across versions.
function commonTrip(trip) {
  const {samples,save}=trip, current=Object.hasOwn(save,'productionMs');
  assert.equal(save.perf,current ? 1500 + 2 * 2400 : 3 * 2400);
  if (current) assert.equal(save.productionMs,0);
  const cells=[], turns=[], times=[];
  for (const [i,[x,y,row,phase,inside,home]] of samples.entries()) {
    const cell=Math.floor(x)+','+Math.floor(y);
    if (cell!==cells.at(-1)) cells.push(cell);
    if (row!==turns.at(-1)) turns.push(row);
    if (phase!==times.at(-1)?.[0]) times.push([phase,0]);
    times.at(-1)[1]++;
    assert.equal(inside,phase==='atJob' ? 3 : 0);
    assert.equal(home,i===samples.length-1);
    if (i && !home) {
      const [px,py]=samples[i-1];
      assert(Math.hypot(x-px,y-py)<=.155251,'worker skipped a road segment');
    }
  }
  assert.deepEqual(times,[['toJob',current?40:39],['atJob',current?7:17],['toHome',current?40:36],[null,1]]);
  const lane=trip.path.map(p=>p.x+','+p.y);
  assert.deepEqual(cells,[...lane,'34,15',...lane.reverse(),'29,13']);
  assert.deepEqual(turns,[0,1,0,3,2]);
  if (current) {
    assert.equal(samples[0][1],13.5);
    assert(samples[0][0]<30.02 && samples.at(-2)[0]<30.04,'missing hut approach');
    assert.equal(save.workers[0].block,null);
    assert.equal(save.workers[0].nextPlan,0);
  }
  // snapshot === resumed has already been asserted, including every timer.
  const copy=structuredClone(save);
  delete copy.productionMs; delete copy.perf;
  for (const k of ['_px','_py','_walkPh','block','nextPlan']) delete copy.workers[0][k];
  return {path:trip.path,entry:trip.entry,forward:trip.forward,home:trip.home,cells,turns,save:copy};
}

async function run(browser,dir,dpr,baseline=false) {
  const page=await browser.newPage({serviceWorkers:'block',deviceScaleFactor:dpr,viewport:{width:1280,height:760}});
  try {
    const errors=await connect(page,dir);
    await place(page);
    const warning=await page.evaluate(()=>{
      g.actions.tryBuildAt('carpenter',34,15);
      TE.placeBuilding(g.map,'road',31,13); tick(50);
      const b=g.map.at(28,12).building;
      return [b.problemCode,b.problemBlink,b.problemShort];
    });
    assert.deepEqual(warning,['no-road','red','Простаивает: нет дороги']);
    const status=await page.evaluate(paintDelta,'status');
    const trip=await page.evaluate(commute);
    assert.deepEqual(trip.save,trip.resumed);
    assert.deepEqual(trip.forward,['no-worker','ok',3,3,1,74]);
    assert.equal(trip.path.length,6); assert(trip.home);
    assert.deepEqual(new Set(trip.samples.map(w=>w[2])),new Set([0,1,2,3]));
    const selection=await page.evaluate(paintDelta,'selection'), picks=[];
    const foreground=await page.evaluate(paintDelta,'foreground');
    await page.evaluate(()=>{
      for(const y of [11,15]) for(let x=28;x<30;x++) TE.placeBuilding(g.map,'road',x,y);
    });
    for(const z of [.6,1.6]) for (const rear of [false,true]) {
      const {point,hits}=await page.evaluate(target,{rear,z});
      await page.mouse.click(...point);
      const [building,worker]=await page.evaluate(()=>[g.sel.selected()?.type||null,
        document.getElementById('toast').textContent.includes('Рабочий №6')]);
      picks.push({z,rear,hits,building,worker});
    }
    const {order,point}=await page.evaluate(street);
    for (const actual of order) {
      assert.deepEqual(actual,order[0]);assert.equal(actual[0],0); assert.equal(actual.at(-1),3);
    }
    await page.mouse.click(...point);
    assert.equal(await page.evaluate(()=>g.sel.selected()?.type),'steam_mill');
    assert.deepEqual(errors,[]);
    const common=commonTrip(trip);
    const signature=digest(trip);
    console.log(JSON.stringify({baseline,dpr,status,selection,foreground,picks,order:order[0],frames:trip.samples.length,signature}));
    if (!baseline) {
      assert(foreground.worker>500 && !foreground.marked,'selection crosses the log carrier');
      for (const effect of [status,selection,foreground]) {
        assert(effect.count>10000 && effect.ground>500,'ground effect missing');
        assert.equal(effect.changed,0,'ground tint changed opaque building pixels');
      }
      for (const p of picks) {
        assert.equal(p.worker,!p.rear); assert.equal(p.building,p.rear?'workers_hut':null);
      }
    }
    return {common,signature};
  } finally { await page.close(); }
}

(async()=>{
  const baseline=process.argv[2] && path.resolve(process.argv[2]);
  const result=world(root);
  if (baseline) assert.deepEqual(result,world(baseline));
  console.log(JSON.stringify(result));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    const before=baseline && await run(browser,baseline,1,true);
    const after=await run(browser,root,1);
    if (before) assert.deepEqual(after.common,before.common,'worker path, output or save drift');
    assert.equal((await run(browser,root,2)).signature,after.signature,'DPR changes gameplay');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
