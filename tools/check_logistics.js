// node tools/check_logistics.js [--browser]. In-memory game, no real saves.
'use strict';
const assert = require('node:assert/strict');
const {fixture} = require('./check_progression');
const L = TE.Logistics, O = TE.OBJ;
const copy = v => JSON.parse(JSON.stringify(v));
const key = p => p.x+','+p.y;
const tile = (g,w) => g.map.at(Math.floor(w.x),Math.floor(w.y));
const pathKeys = cells => cells.map(key);

async function world(era = 1) {
  const g = await fixture(), {s,q,map,fog} = g;
  q.i = TE.QUESTS.length;
  Object.assign(s,{era,era1Completed:era===1,incomeMult:era===1 ? 1 : 5,coins:1000,stone:100,
    techs:{carpentry:true,stone_craft:true,water_wheel:true},storageCap:250,logs:150,beams:120});
  fog.owned.fill(1); fog.recompute();
  g.road = (x,y,id='road') => {
    const why=TE.canPlaceBuilding(map,fog,id,x,y);
    assert(why.ok, id+' '+x+','+y+' '+why.reason);
    TE.placeBuilding(map,id,x,y);
    if (id==='road') s.dirtRoadCount++; else s.pavedRoadCount++;
  };
  g.remove = (x,y) => {
    const t=map.at(x,y);
    assert(TE.isRoadObj(t.obj)); if(t.obj===O.ROAD_DIRT)s.dirtRoadCount--;else s.pavedRoadCount--;
    t.obj=O.NONE; g.rerouteWorkers(); g.refreshProblems();
  };
  return g;
}

async function accessMatrix() {
  let count = 0;
  for (const [id,def] of Object.entries(TE.BUILDINGS)) {
    if (def.isRoad) continue;
    for (const road of ['road','stone_road']) for (const dir of ['W','E','N','S']) {
      const g=await world(def.era || 1), {map,s}=g;
      // Isolate side contacts independently of placement (including the shore
      // mill and old industrial plans). Real riverside placement is tested below.
      const hq=g.b('forester_hut'), b=id==='forester_hut' ? hq : TE.placeBuilding(map,id,23,8);
      if (b!==hq) for(let y=15;y<19;y++) g.road(33,y,road);
      const neighbors=L.neighborsOf(b), tags=new Set(pathKeys(neighbors));
      const goal=neighbors.find(p=>dir==='N'?p.y<b.y : dir==='S'?p.y===b.y+b.h :
        dir==='W'?p.x<b.x : p.x===b.x+b.w);
      const starts=g.bridgeRoads(), path=L.shortest(map,starts,new Set([key(goal)]),(x,y)=>{
        if(tags.has(x+','+y) && (x!==goal.x || y!==goal.y))return false;
        return L.isPathTile(map,x,y) || TE.canPlaceBuilding(map,g.fog,road,x,y).ok;
      });
      const label=[id,road,dir].join(' ');
      assert(path,label+' path');
      for(const p of path) if(!L.isPathTile(map,p.x,p.y)) g.road(p.x,p.y,road);
      assert.deepEqual(L.roadTouches(map,b),[goal],label);
      assert(L.linkedToHub(map,b),label);
      assert(!g.buildingNeedsRoadLink(b),label);
      assert.equal(g.roadOffer(b),null,label);
      const route=L.walkRoute(map,[goal],new Set(['33,19']));
      assert(route?.every(p=>L.isPathTile(map,p.x,p.y)),label);
      const gap=path.at(-2);
      assert(TE.isRoadObj(map.at(gap.x,gap.y).obj),label);
      g.remove(gap.x,gap.y);
      assert(!L.linkedToHub(map,b),label+' isolated frontage');
      const offer=g.roadOffer(b);
      assert.equal(offer?.path.length,1,label);
      assert.equal(offer.cost.coins,2);
      const coins=s.coins;
      assert(g.layRoadLinkForBuilding(b),label+' repair');
      assert.equal(s.coins,coins-2); assert.equal(g.roadOffer(b),null);
      assert(!g.layRoadLinkForBuilding(b)); assert.equal(s.coins,coins-2);
      count++;
    }
  }
  console.log('Road approaches, false frontage, one-cell repairs, duplicate clicks:',count);
}

async function town(era=1) {
  const g=await world(era);
  for(let y=13;y<=18;y++)g.road(33,y);
  for(let x=26;x<33;x++)g.road(x,13);
  g.road(26,12);
  g.build('workers_hut',{x:26,y:14});
  g.build('carpenter',{x:26,y:10});
  g.build('storage',{x:29,y:11});
  return g;
}
async function networks() {
  const g=await town(), {map, s, b, q}=g;
  const hut=g.build('workers_hut',{x:21,y:14});
  g.road(22,13);g.refreshProblems();
  assert.equal(hut.problemCode,'no-road');
  assert.deepEqual(pathKeys(g.roadOffer(hut).path),['25,13','24,13','23,13']);
  assert.deepEqual(pathKeys(g.clickRoadPlan('road',23,13).path),['25,13','24,13','23,13']);
  for (const worker of g.r.workers) if (worker.homeUid!==hut.uid) worker.resting=false;
  assert(!g.cutterReady(hut));g.sendWorkerToWork(hut);
  assert(g.r.workers.filter(w=>w.homeUid===hut.uid).every(w=>w.inHut));
  s.coins=5;assert(g.roadOffer(hut).why);assert(!g.layRoadLinkForBuilding(hut));assert.equal(s.coins,5);
  s.coins=6;assert(g.layRoadLinkForBuilding(hut));assert.equal(s.coins,0);
  assert(g.cutterReady(hut));g.sendWorkerToWork(hut);g.tick();
  assert(g.r.workers.some(w=>w.homeUid===hut.uid && w.movePhase==='tree'));
  assert.equal(hut.problemCode,null);
  const oldStone=s.stone, oldDirt=s.dirtRoadCount;
  assert.deepEqual(g.clickRoadPlan('stone_road',31,13).path,[{x:31,y:13}]);
  g.tryBuildAt('stone_road',31,13);g.tryBuildAt('stone_road',31,13);
  assert.equal(map.at(31,13).obj,O.ROAD_STONE);assert.equal(s.stone,oldStone-1);
  assert.equal(s.dirtRoadCount,oldDirt-1);assert.equal(s.pavedRoadCount,1);
  assert(!g.shovelCheck(31,13).ok);
  // Invalid endpoints must not spend money building *toward* a blocked target.
  s.coins=1000;
  for(const [x,y] of [[-1,13],[29,11],[33,21],[31,22],[32,27]]) {
    assert(!g.clickRoadPlan('road',x,y).path);
    g.tryBuildAt('road',x,y);assert.equal(s.coins,1000);
  }
  g.fog.owned.fill(0);g.fog.recompute();
  assert(!g.clickRoadPlan('road',8,1).path);
  g.tryBuildAt('road',8,1);assert.equal(s.coins,1000);
  g.fog.owned.fill(1);g.fog.recompute();
  g.remove(33,17);
  for(const t of [hut,b('storage'),b('workers_hut')]) {
    assert.equal(t.problemCode,'no-road');
    assert.deepEqual(pathKeys(g.roadOffer(t).path),['33,17']);
  }
  assert(g.layRoadLinkForBuilding(hut));assert(g.storageLinked());
  // A road on the opposite wall of the warehouse does not pierce the lot.
  g.remove(26,12);
  g.road(28,10); g.road(29,10);
  const shop=b('carpenter');
  assert(L.pathBetween(map,shop,b('storage')));
  assert(!L.linkedToHub(map,shop));assert(!g.assignStaff(shop));
  assert(g.layRoadLinkForBuilding(shop));assert(L.linkedToHub(map,shop));
  assert.deepEqual(g.workerStartTiles({x:28.5,y:13.5,homeUid:b('workers_hut').uid}),[{x:28,y:13}]);
  const mill=g.build('water_mill',{x:30,y:19});
  if (g.roadOffer(mill)) assert(g.layRoadLinkForBuilding(mill));
  assert(L.linkedToHub(map,mill));
  assert(mill.nearRapids);assert(s.era1Completed && s.era===1 && q.i===19);
  const old=await town(), roster=old.r.workers;
  roster.pop();
  assert(old.restoreGame(copy(old.snapshotGame())));
  for(let i=0;i<3;i++)old.sendWorkerToWork();
  old.tick();
  assert.equal(roster.length,old.s.workersTotal);
  assert.equal(new Set(roster.map(w=>w.id)).size,roster.length);
  assert(roster.every(w=>w.movePhase==='tree' && w.homeUid===old.b('workers_hut').uid));
  console.log('Hut dispatch, walls, bridge repairs, blocked targets, stone upgrade and actual riverside mill passed');
}

async function cargo(era=1) {
  const g=await town(era), {s,r}=g;
  // Isolate a single available worker; keep the second assigned to a real workshop.
  const second=g.build('carpenter',{x:28,y:14});
  s.beams=s.storageCap;
  assert(g.assignStaff(second));g.wait(()=>second.staffArrived,'first commute',12);
  const w=r.workers.find(w=>!w.job);
  Object.assign(w,{x:33.5,y:22.5,carryAmount:5,state:'idle',inHut:false,resting:false,nextPlan:0});
  s.logs=20;g.tick();g.delay(.35);
  assert(g.validDelivery(w));
  const route=copy(w.movePath), i=w.pathI, shop=g.b('carpenter');
  assert(g.assignStaff(shop));assert(!g.assignStaff(shop));
  assert.deepEqual(w.movePath,route);assert.equal(w.pathI,i);
  assert(!w.job && !w.commute && w.pendingJob===shop.uid && !shop.staffArrived);
  g.carrier=()=>r.workers.find(v=>v.id===w.id);
  return g;
}
function checkDropoff(g,w,depot) {
  assert(!tile(g,w).building);
  assert(L.roadTouches(g.map,depot).some(t=>w.x===t.x+.5 && w.y===t.y+.5),'exterior handoff');
}
function complete(g) {
  const w=g.carrier(), shop=g.b('carpenter'), st=g.b('storage'), s=g.s;
  const total=s.logs+w.carryAmount;
  for(let i=0;i<600 && !shop.staffArrived;i++) {
    const x=w.x,y=w.y,loaded=w.carryAmount;g.tick();
    assert(Math.hypot(x-w.x,y-w.y)<.24,'teleport');
    assert.equal(s.logs+w.carryAmount,total,'log conservation');
    if(loaded && !w.carryAmount) {
      checkDropoff(g,w,st);
      assert.equal(w.commute,'toJob');assert(!w.pendingJob && !shop.staffArrived);
    }
    if(w.carryAmount) assert(!w.job && !w.commute && !shop.staffArrived);
  }
  assert(shop.staffArrived && w.insideUid===shop.uid && w.job===shop.uid);
  assert.equal(w.carryAmount,0);assert.equal(s.logs,total);
  g.deliverCarriedLogs(w);g.delay(2);assert.equal(s.logs,total);
}
async function cargoChecks() {
  {
    const g=await cargo(), w=g.carrier(), st=g.b('storage');
    w.movePath.push({x:st.x+st.w/2,y:st.y+st.h/2});
    assert(g.restoreGame(copy(g.snapshotGame())));
    assert(!g.carrier().movePath);
    complete(g);
  }
  for (const era of [1,2]) {
    const g=await cargo(era);
    const before=copy(g.snapshotGame());
    assert.equal(before.v,1);assert(g.restoreGame(before));
    assert.equal(g.s.era,era);assert.equal(g.s.incomeMult,era===1 ? 1 : 5);
    const w=g.carrier(), shop=g.b('carpenter'), route=copy(w.movePath), position=[w.x,w.y];
    assert.equal(w.pendingJob,shop.uid);
    assert(g.unassignStaff(shop));assert(!g.unassignStaff(shop));
    assert.equal(w.pendingJob,undefined);assert.deepEqual(w.movePath,route);
    assert(g.assignStaff(shop));assert.deepEqual([w.x,w.y],position);
    assert.equal(shop.staffList.length,1);
    g.background(700);assert(w.carryAmount && g.validDelivery(w));
    complete(g);
    assert(g.restoreGame(copy(g.snapshotGame())));
    assert.equal(g.s.logs,25);assert(g.b('carpenter').staffArrived);
  }
  {
    const g=await cargo(),w=g.carrier();
    g.s.logs=g.s.storageCap-2;g.delay(15);
    assert.equal(w.carryAmount,3);assert.equal(w.block,'full');assert(!w.job);
    checkDropoff(g,w,g.b('storage'));
    assert.equal(g.s.logs,g.s.storageCap);
    g.s.logs-=10;complete(g);
  }
  {
    const g=await cargo(),w=g.carrier(),pos=[w.x,w.y];
    g.remove(33,17);g.delay(12);
    assert.equal(w.block,'wait-road');assert.equal(w.carryAmount,5);assert.deepEqual([w.x,w.y],pos);
    assert(g.layRoadLinkForBuilding(g.b('storage')));complete(g);
  }
  {
    const g=await cargo(),w=g.carrier();
    g.remove(26,12);g.delay(10);
    assert.equal(w.carryAmount,0);assert.equal(w.commute,'toJob');
    assert.equal(w.block,'no-road-job');assert(!g.b('carpenter').staffArrived);
    assert(g.layRoadLinkForBuilding(g.b('carpenter')));complete(g);
  }
  {
    const g=await cargo(),w=g.carrier(),shop=g.b('carpenter');
    assert(g.demolishBuilding(shop));assert(!w.pendingJob);
    assert(g.validDelivery(w));g.wait(()=>!w.carryAmount,'deliver after cancelled workshop');
    assert.equal(g.s.logs,35); // 20 before + 10 salvage + 5 delivery
  }
  {
    const g=await cargo(),w=g.carrier();
    const alternate=g.build('carpenter',{x:34,y:13}), route=copy(w.movePath);
    assert(g.unassignStaff(g.b('carpenter')));assert(g.assignStaff(alternate));
    assert.deepEqual(w.movePath,route); assert.equal(w.pendingJob,alternate.uid);
    const total=g.s.logs+w.carryAmount;
    g.wait(()=>alternate.staffArrived,'changed workshop',20);
    assert.equal(w.carryAmount,0);assert.equal(g.s.logs,total);
    assert(!g.b('carpenter').staffArrived);
  }
  {
    const g=await cargo();
    g.b('carpenter').staffList=[];
    assert(g.restoreGame(copy(g.snapshotGame())));
    const w=g.carrier();
    assert(!w.pendingJob && !w.job);assert(g.validDelivery(w));
    g.wait(()=>!w.carryAmount,'orphaned reservation',20);
    assert.equal(g.s.logs,25);assert(!g.b('carpenter').staffArrived);
  }
  {
    // The current settlement has one shared inventory. A synthetic legacy
    // town with two depots checks routing, without creating extra capacity.
    const g=await cargo(),w=g.carrier();
    const alt=TE.placeBuilding(g.map,'storage',34,15);
    g.remove(31,13);
    g.wait(()=>!w.carryAmount,'alternative warehouse',20);
    checkDropoff(g,w,alt);
    assert.equal(g.s.logs,25);
    g.tryBuildAt('road',31,13);
    complete(g);
  }
  {
    const g=await cargo(),w=g.carrier();
    g.s.beams=0;
    assert(g.demolishBuilding(g.b('storage')));g.delay(2);
    assert.equal(w.carryAmount,5);assert.equal(w.block,'wait-storage');
    g.build('storage',{x:29,y:11});g.s.beams=g.s.storageCap;
    complete(g);
  }
  {
    const g=await cargo(),w=g.carrier();
    // Pre-fix saves used an immediate job with a load. Never turn that
    // legacy assignment into a remote deposit or productive slot.
    Object.assign(w,{job:w.pendingJob,commute:'toJob',movePhase:null,movePath:null});
    delete w.pendingJob;delete g.b('carpenter').staffList[0].pending;
    assert(g.restoreGame(copy(g.snapshotGame())));
    assert(!g.carrier().job && g.carrier().pendingJob);complete(g);
  }
  console.log('Cargo: both eras, cancellation, changed or stale reservations, repeated clicks, background, interrupted paths, full/alternate/demolished storage, legacy and restore passed');
}

async function pierWater() {
  // One former rapid, a mill directly on it, and the neighbouring genuine rapid.
  for(const [x,y,bonus] of [[36,18,false],[35,18,false],[30,19,true]]) {
    const g=await town();
    const mill=g.build('water_mill',{x,y});
    assert.equal(mill.nearRapids,bonus);
    if(g.roadOffer(mill))assert(g.layRoadLinkForBuilding(mill));
    assert(g.assignStaff(mill));
    g.wait(()=>mill.staffArrived,'sawyer',60);
    const save=copy(g.snapshotGame()), old=save.buildings.find(b=>b.type==='water_mill');
    old.nearRapids=true; old.progressBonus=.8;
    if(x===36)save.tiles.push([20*g.map.W+35,{obj:O.RAPIDS}]);
    save.productionMs=0;
    assert(g.restoreGame(save));
    assert.equal(g.b('water_mill').nearRapids,bonus);
    assert.equal(g.b('water_mill').progressBonus,bonus ? .8 : 0);
    assert.equal(g.map.at(35,20).obj,x===35?O.BUILDING:O.NONE);
    assert.equal(g.s.planks,save.state.planks);
    assert(g.restoreGame(copy(g.snapshotGame())));
    const {planks,logs}=g.s;
    g.delay(12);
    assert.equal(g.s.logs,logs-5);
    assert.equal(g.s.planks,planks+(bonus?6:5));
  }
  console.log('Pier water: old saves, occupied tile, five normal boards and six at surviving rapids OK');
}

(async()=>{
  if (process.argv.includes('--cargo-only')) return cargoChecks();
  await accessMatrix();
  await networks();
  await pierWater();
  await cargoChecks();
  if(process.argv.includes('--browser'))await browserChecks();
})().catch(e=>{console.error(e);process.exitCode=1;});

async function browserChecks() {
  const {chromium}=require('playwright'), path=require('node:path');
  const root=path.resolve(__dirname,'..'), site='http://127.0.0.1/timber-empire/';
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1280,height:720}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    page.on('response',r=>{if(r.status()>=400)errors.push(r.status());});
    await page.route('**/*',r=>{
      const url=r.request().url(), file=path.resolve(root,new URL(url).pathname.slice(15)||'index.html');
      if(url.startsWith(site) && file.startsWith(root+path.sep))return r.fulfill({path:file});
      errors.push('unexpected request');return r.abort();
    });
    await page.addInitScript(require('./fixture_cloud'));
    // Control the simulation clock independently of real pointer clicks.
    await page.addInitScript(()=>{
      const frame=requestAnimationFrame.bind(window);let now=1000,loop;
      window.requestAnimationFrame=fn=>fn.name==='loop'?(loop=fn,0):frame(fn);
      window.tick=dt=>{now+=dt;loop(now);}; performance.now=()=>now;
    });
    await page.goto(site);await page.fill('#authLogin','Fixture');await page.fill('#authPass','dummy');
    await page.click('#authSubmit');
    await page.waitForFunction(()=>window.TE?.game?.sel&&!document.querySelector('#authOverlay'));
    if(await page.isVisible('#tvSkip'))await page.click('#tvSkip');
    const g=await town();
    g.build('workers_hut',{x:21,y:14});g.road(22,13);g.s.coins=5;g.refreshProblems();
    const road=page.locator('#infoCard [data-act="road-link"]');
    const cells=await page.evaluate(save=>{
      const game=window.game=TE.game;
      if(!game.restore(save))throw Error('restore');
      game.setPanelCollapsed(true);
      window.hut=game.map.at(21,14).building;
      game.r.centerOn(24,14);game.zoom.target=game.r.cam.zoom=1;
      game.selectBuilding(hut);tick(50);
      return game.r.roadPreview;
    },g.snapshotGame());
    assert.deepEqual(pathKeys(cells),['25,13','24,13','23,13']);
    assert(await road.isEnabled());assert.match(await road.innerText(),/Построить дорогу/);
    assert.notEqual(await road.getAttribute('data-unavailable'),null);
    await road.click();
    assert.match(await page.innerText('#toast'),/Не хватает 1 монеты/);
    assert.equal(await page.evaluate(()=>game.state.coins),5);
    assert.deepEqual(pathKeys(await page.evaluate(()=>game.r.roadPreview)),pathKeys(cells));
    await page.evaluate(()=>{game.state.coins=6;game.selectBuilding(hut);tick(50);});
    assert.equal(await road.getAttribute('data-unavailable'),null);
    await page.click('#infoCard [data-act="open-window"]');
    await page.click('#winRoot [data-wact="road-link"]');
    await page.click('#winRoot .w-close');
    await page.evaluate(()=>tick(550)); // refresh the map card after closing the window
    assert.deepEqual(await page.evaluate(()=>[game.state.coins,hut.problemCode,game.r.roadPreview]),[0,null,null]);
    assert.equal(await road.count(),0);
    await page.evaluate(()=>{
      game.selectBuilding(null);game.r.centerOn(31.5,13.5);game.actions.setBuildMode('stone_road');tick(50);
    });
    await page.mouse.move(640,360);assert.deepEqual(await page.evaluate(()=>game.r.roadPreview),[{x:31,y:13}]);
    await page.mouse.click(640,360);
    assert.deepEqual(await page.evaluate(()=>[game.map.at(31,13).obj,game.state.stone]),[O.ROAD_STONE,99]);
    await page.evaluate(save=>{
      if(!game.restore(save))throw Error('road restoration');
      game.selectBuilding(game.map.at(21,14).building);game.state.coins=6;tick(650);
    },g.snapshotGame());
    await road.click();
    assert.equal(await page.evaluate(()=>game.state.coins),0);
    const c=await cargo();
    c.unassignStaff(c.b('carpenter'));
    await page.evaluate(save=>{
      if(!game.restore(save))throw Error('cargo restoration');
      game.r.centerOn(30,13);game.selectBuilding(game.map.at(26,10).building);tick(50);
    },c.snapshotGame());
    await page.click('#infoCard [data-act="assign-staff"]');
    await page.evaluate(()=>tick(550));
    assert.match(await page.innerText('#infoCard'),/Отменить назначение/);
    await page.click('#infoCard [data-act="unassign-staff"]');
    await page.evaluate(()=>tick(550));
    await page.click('#infoCard [data-act="assign-staff"]');
    const result=await page.evaluate(()=>{
      const before=game.snapshot();
      if(!game.restore(before))throw Error('pending reload');
      const worker=game.r.workers.find(w=>w.pendingJob);
      if(!worker)throw Error('no pending delivery');
      let unloaded=false;
      for(let i=0;i<75 && !worker.insideUid;i++){
        tick(200);
        if(worker.carryAmount>0 && (worker.job || worker.commute))throw Error('early shift');
        if(game.state.logs+worker.carryAmount!==25)throw Error('incorrect quantity');
        if(!worker.carryAmount && !worker.insideUid)unloaded=true;
      }
      return [worker.carryAmount,worker.commute,unloaded,game.map.at(26,10).building.staffArrived];
    });
    assert.deepEqual(result,[0,'atJob',true,true]);assert.deepEqual(errors,[]);
    console.log('Browser: login, rejected/active cost, card, management window, pointer upgrade, assignment, cancellation and mid-carry restore OK');
  } finally {await browser.close();}
}
