// node tools/check_progression.js. Real simulation at normal 50 ms steps.
// UI and wall-clock loop replaced in memory only. No account, network or save files.
'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve((require.main===module && process.argv[2]) || path.join(__dirname, '..'));
global.window = global;
for (const file of ['config', 'rng', 'mapgen', 'fog', 'logistics']) require(path.join(root, 'js', file));
const noop = () => {};
const el = {addEventListener: noop, classList:{toggle: noop,add:noop,remove:noop}, style:{}, dataset:{}};
global.document = { getElementById: () => el, querySelectorAll: () => [], addEventListener: noop };
global.addEventListener = noop;
TE.UI = { I: () => '', RES: {} };
TE.loadAssets = () => ({});
TE.Renderer = class { workers = []; cam = {x:0,y:0,zoom:1}; centerOn(){} };
TE.Cloud = { isAdmin: () => false };
Math.random = TE.makeRng(1337);
const source = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
const marker = '  let savedCollapsed';
assert(source.includes(marker));
const create = Function('performance', 'return ' + source.slice(source.indexOf('(async function'),source.indexOf(marker)).replace('  renderQuest(true);\n\n  function checkQuest', '  function checkQuest') + `
  const messages = [];
  showToast = (...args) => { messages.push(args); };
  renderUI = renderInfoCard = renderQuestPanel = setBuildMode = selectBuilding = () => {};
  renderQuest = () => ensureGuideRoad();
  openTorvaldDialog = (lines, title, fn) => {dialogState.onFinish = fn;};
  return { state, r, map, fog, quests, messages, canCompleteMega, sellOrder, barterStone, buyTech,
    tryBuildAt, layOptimalRoad, shovelAt, assignStaff, unassignStaff, sendWorkerToWork, sendWorkerToRest,
    demolishBuilding, suggestBuildTile, getBuildingCost, canAfford, workersFree, logsReserved,
    upgradeStorage, refreshProblems, rerouteWorkers, ensureExitRoad, storageLinked, roadLinkPlan,
    layRoadLinkForBuilding, snapshotGame, restoreGame, checkQuest, activeCuttersCount,
    repairPlan, repairSupply, deliverCarriedLogs, logsReserved, canDemolish, shovelCheck, completeMegaProject,
    roadOffer, clickRoadPlan, buildingNeedsRoadLink, workerStartTiles, validDelivery, cutterReady,
    background(ms) { advanceSim(simLast+ms,50,'bgSteps'); },
    debugCompleteStep, debugArrive, setSimScale, sellEarn, exportEarn, bridgeRoads,
    finishDialog: () => dialogState.onFinish?.(),
    step() { simLast += 50; stepSimulation(simLast); }
  };
})();`);
async function fixture() {
  let t = 0;
  const g = await create({now:() => t});
  const {map, fog, state:s, quests:q, r} = g;
  const b = id => map.buildings.find(e=>e.type===id);
  const summary = () => [t/1000, q.i+1, s.coins, s.logs, s.beams, s.planks, s.stone, s.saplingsPlanted, s.barteredLogs];
  const fail = msg => {throw Error(msg+' '+JSON.stringify({summary:summary(),messages:g.messages.slice(-3), buildings:map.buildings.map(e=>[e.type,e.x,e.y,e.problemCode]),workers:r.workers.map(w=>[w.id,w.x,w.y,w.job,w.commute,w.state,w.block,w.carryAmount])}));};
  function tick() {
    t+=50;g.step();
    for(const k of ['logs','beams','planks','coins','stone'])assert(Number.isSafeInteger(s[k])&&s[k]>=0,k);
    for(const k of TE.WOOD_KEYS)assert(s[k]<=s.storageCap,k);
    assert(r.workers.length<=s.workersTotal);
  }
  function wait(fn,why,max=3600) {
    const end=t+max*1000;
    while(!fn()) {if(t>=end)fail('Timed out '+why);tick();}
  }
  const delay = seconds => {const until=t+seconds*1000;wait(()=>t>=until,'delay');};
  function build(id,spot=g.suggestBuildTile(id)) {
    if(!spot)fail('No spot for '+id);
    const c = map.buildings.length;
    g.tryBuildAt(id,spot.x,spot.y);
    if(c===map.buildings.length)fail('Cannot build '+id+' '+JSON.stringify(spot));
    tick();
    return map.buildings.at(-1);
  }
  return Object.assign(g,{b,summary,fail,tick,wait,delay,build,s,q,elapsed:()=>t/1000});
}
const clone = o => JSON.parse(JSON.stringify(o));
const cut = (g,id) => { if(g.b(id)?.staff)assert(g.unassignStaff(g.b(id))); };
async function journey(mode) {
  const fast = mode==='efficient', poor=mode==='recovery';
  const g=await fixture(), {b,s,q,r,map,wait,delay,build,fail,tick}=g;
  const points={}, saves={};
  function work() {
    for(let k=0;k<8&&g.workersFree();k++)g.sendWorkerToWork();
    tick();
  }
  function staff(id) {
    if(!g.assignStaff(b(id)))fail('assign '+id);
    wait(()=>b(id).staffArrived,'staff '+id);
  }
  function connect(e) {
    const path=g.roadLinkPlan(e);
    if(!path?.length)return;
    wait(()=>s.coins>=path.length*2,'link '+e.type);
    const t=path.at(-1);
    if (TE.QUESTS[q.i].goal.id===e.type) g.tryBuildAt('road',t.x,t.y);
    else g.layRoadLinkForBuilding(e);
    tick();
    if(g.roadLinkPlan(e))fail('Incomplete link '+e.type);
  }
  function pay(id) {
    const cost=TE.TECHS[id]?.cost||g.getBuildingCost(id);
    wait(()=>{
      if(fast && s.coins<cost.coins && s.logs>=(cost.logs||0)+10 && q.i>=6)g.sellOrder('logs',10,15);
      return g.canAfford(cost);
    },'pay '+id);
    if(TE.TECHS[id]) {g.buyTech(id);assert(s.techs[id]);tick();}
    else {const e=build(id);connect(e);tick();}
  }
  const report=name=>{
    points[name]=g.elapsed();
    if(mode==='ordinary')saves[name]=clone(g.snapshotGame());
  };
  tick();
  g.debugCompleteStep();
  assert.equal(q.i,0);assert.equal(g.setSimScale(10),1);
  g.tryBuildAt('road',33,18);g.buyTech('steel_axes');
  assert.equal(s.coins,100);assert.equal(s.logs,15);
  build('workers_hut');
  const hut=b('workers_hut');assert(!g.demolishBuilding(hut));
  for(const {x,y} of s.guideRoad)g.tryBuildAt('road',x,y);
  assert.equal(s.coins,70);
  work();wait(()=>q.i===4,'hold');
  assert(r.workers.every(w=>w.carryAmount>0));
  report('hold');
  const depot=build('storage');
  for(let i=0;i<10;i++)g.tryBuildAt('road',28,12);
  assert.equal(s.coins,63);
  connect(depot); assert(g.storageLinked());report('depot');
  pay('loading');assert.equal(q.i,6); report('dock');
  assert(TE.Logistics.linkedToHub(map,b('loading')));
  if(poor) {
    // Ordinary purchases take every last coin after the loading station.
    g.tryBuildAt('road',39,13);
    for(const t of map.tiles){
      if(!s.coins)break;
      if(TE.canPlaceBuilding(map,g.fog,'road',t.x,t.y).ok)g.tryBuildAt('road',t.x,t.y);
    }
    assert.equal(s.coins,0);assert.equal(s.logs,0);
    g.sendWorkerToRest();g.sendWorkerToRest();delay(20);work();
    assert(!g.shovelAt(s.guideRoad[0].x,s.guideRoad[0].y));
  }
  pay('carpentry');pay('carpenter');
  const bench=b('carpenter');
  g.tryBuildAt('road',bench.x,bench.y);
  assert(!g.demolishBuilding(bench));
  g.debugArrive(bench);assert(!bench.staff);
  staff('carpenter');report('carpenter');
  pay('workers_hut');work();
  pay('forestry');pay('nursery');staff('nursery');report('nursery');
  if(fast) {wait(()=>s.saplingsPlanted>=5,'plants');cut(g,'nursery');}
  pay('water_wheel');pay('water_mill');staff('water_mill');report('mill');
  cut(g,'carpenter');wait(()=>r.workers.some(w=>!w.commute),'return');
  staff('carpenter');report('chain');
  if(fast)cut(g,'carpenter');
  pay('stone_craft');pay('stone_market');report('market');
  if(fast) {
    cut(g,'water_mill');
    if(!b('carpenter').staff)staff('carpenter');
  }
  for(let i=0;i<10;i++){
    wait(()=>s.logs>=25,'barter');
    const before=s.logs;
    g.barterStone(25,5);assert.equal(s.logs,before-25);tick();
    if(i===0 && poor) {
      g.ensureExitRoad();g.tryBuildAt('stone_road',s.exitRoad[0].x,s.exitRoad[0].y);
      assert.equal(s.stone,0);assert.equal(q.i,17);
    }
  }
  assert.equal(s.barteredLogs,250);
  g.ensureExitRoad();g.tryBuildAt('stone_road',s.exitRoad[0].x,s.exitRoad[0].y);tick();
  assert.equal(q.i,18);report('exit');
  if(fast && !b('water_mill').staff)staff('water_mill');
  wait(()=>g.canAfford(TE.BUILDINGS.storage.upgradeCost),'upgrade');
  g.upgradeStorage();tick();
  wait(()=>g.canCompleteMega(),'mega');report('finish');
  assert.equal(new Set(q.done).size,18);
  const before=g.summary().slice(2);
  g.completeMegaProject();g.completeMegaProject();g.finishDialog();g.finishDialog();
  assert(s.era1Completed);assert.equal(s.era,1);assert.equal(s.incomeMult,1);
  assert.deepEqual(g.summary().slice(2),before);
  const end=clone(g.snapshotGame());assert(g.restoreGame(end));
  assert(s.era1Completed);assert.equal(q.done.length,19);
  console.log(mode,JSON.stringify(points),'seconds',s.pavedRoadCount,'stone tiles');
  return saves;
}
// Additional fault injection starts from earned snapshots; no state mutation above
// was used to manufacture the elapsed times for the three normal-speed journeys.
async function regressions(saves) {
  {
    // A v1 reload before the first hut used to recycle the HQ ID. Also
    // exercise a v1 snapshot saved *after* both cutters spawned at the HQ.
    const g = await fixture();
    const start = clone(g.snapshotGame());
    delete start.buildings[0].uid; start.state._bid = 0;
    assert(g.restoreGame(start));
    const hut = g.build('workers_hut'), hq = g.b('forester_hut');
    assert.notEqual(hq.uid, hut.uid);
    for (const p of g.s.guideRoad) g.tryBuildAt('road',p.x,p.y);
    g.sendWorkerToWork(); g.sendWorkerToWork(); g.tick();
    const stale = clone(g.snapshotGame());
    stale.buildings.find(b=>b.type==='forester_hut').uid = hut.uid;
    for (const w of stale.workers) Object.assign(w,{
      x:hq.x+1,y:hq.y+1.8,state:'idle',block:'no-road',target:null,
      movePath:null,movePhase:null,carryAmount:0
    });
    assert(g.restoreGame(stale));
    assert.notEqual(g.b('forester_hut').uid, hut.uid);
    assert(g.r.workers.every(w=>w.homeUid===hut.uid && !w.carryAmount));
    assert.equal(g.s.logs,0);
    g.wait(()=>g.q.i===4,'legacy hut spawn',20);
    assert(g.r.workers.every(w=>w.carryAmount>0));
    assert.equal(g.s.coins,85);
    assert.equal(g.s.logs,10);
  }
  async function at(name) {
    const g=await fixture();
    assert(g.restoreGame(clone(saves[name])));
    return g;
  }
  {
    const g=await at('chain'), {r,s,map,b}=g;
    const w=r.workers.find(w=>w.role==='forester'), t=map.at(32,26);
    // Stale reservation with a saved "no-stumps" block used to suppress the watchdog.
    Object.assign(t,{obj:TE.OBJ.STUMP,hasSapling:false,growT:18000});
    Object.assign(w,{x:32.5,y:25.5,target:t,movePath:null,movePhase:'stump',state:'idle',block:'no-stumps',nextPlan:0,insideUid:0});
    const count=s.saplingsPlanted;
    g.wait(()=>t.hasSapling,'resume planting',4);
    assert.equal(s.saplingsPlanted,count+1);
    const pos=[w.x,w.y];
    cut(g,'nursery');
    assert.deepEqual([w.x,w.y],pos); // A field forester may not jump to a nursery wall.
    assert.equal(w.target,null);assert.equal(w.movePath,null);
    assert(w.path.some(p=>map.at(Math.floor(p.x),Math.floor(p.y))?.obj===TE.OBJ.BRIDGE));
    g.wait(()=>!w.commute,'forester return',35);
    const bench=b('carpenter');
    cut(g,'carpenter');g.delay(15);assert(g.assignStaff(bench));
    const staff=r.workers.find(w=>w.id===bench.staff);
    staff.path=null;g.tick();assert(!bench.staffArrived);
    g.wait(()=>bench.staffArrived,'stale path replanned',35);
    bench.staffList.push({id:99999,arrived:true});
    g.tick();assert.equal(bench.staffList.length,1);
    bench.staffList.length=0;
    g.tick();assert(!staff.job&&!staff.insideUid);
    assert(g.assignStaff(bench));g.tick();
    const assigned=r.workers.find(w=>w.id===bench.staff);
    const old=TE.Logistics.roadTouches(map,bench).map(p=>map.at(p.x,p.y));
    const objs=old.map(t=>t.obj);
    old.forEach(t=>t.obj=TE.OBJ.NONE);
    g.rerouteWorkers();g.delay(2);
    assert.equal(assigned.block,'no-road-job');assert(!bench.staffArrived);
    cut(g,'carpenter');
    old.forEach((t,i)=>t.obj=objs[i]);
    g.wait(()=>!assigned.commute,'cancel while road missing',30);
  }
  {
    const g=await at('dock'), {r,s,map}=g;
    // A stale save with a broken bridge approach and zero purse.
    const gate=map.at(34,18);
    assert.equal(gate.obj,TE.OBJ.ROAD_DIRT);
    assert(!g.shovelAt(gate.x,gate.y));
    gate.obj=TE.OBJ.NONE;s.dirtRoadCount--;s.coins=0;g.fog.recompute();
    g.rerouteWorkers();
    assert(g.repairPlan()?.path?.length);
    for(let i=0;i<4&&g.repairPlan();i++)g.repairSupply();
    assert(s.guildDebt.coins>0);assert(g.storageLinked());
    g.wait(()=>!s.guildDebt,'repair funded by exports',400);
    assert(!g.repairPlan());
    // No standing trees: correctly wait for regrowth, then harvest.
    const trees=map.tiles.filter(t=>[TE.OBJ.TREE,TE.OBJ.RARE_TREE,TE.OBJ.STUMP].includes(t.obj)&&g.fog.get(t.x,t.y)===2);
    for(const t of trees)Object.assign(t,{obj:TE.OBJ.STUMP,growT:g.elapsed()*1000+18000,hasSapling:false});
    for(const w of r.workers){w.target=null;w.movePhase=null;w.movePath=null;w.nextPlan=0;}
    g.delay(12);assert(r.workers.some(w=>w.block==='no-trees'));
    g.wait(()=>r.workers.some(w=>w.carryAmount),'forest regenerated',30);
    const worker=r.workers.find(w=>w.carryAmount), carried=worker.carryAmount;
    s.logs=s.storageCap;
    g.deliverCarriedLogs(worker);assert.equal(worker.carryAmount,carried);
    g.sellOrder('logs',10,15);
    const logs=s.logs;
    g.deliverCarriedLogs(worker); // still on the far bank
    assert.equal(s.logs,logs);assert.equal(worker.carryAmount,carried);
    const depot=g.b('storage');
    const dropoff=TE.Logistics.roadTouches(g.map,depot)[0];
    worker.x=dropoff.x+.5;worker.y=dropoff.y+.5;
    g.deliverCarriedLogs(worker);g.deliverCarriedLogs(worker);
    assert.equal(s.logs,logs+carried);assert.equal(worker.carryAmount,0);
  }
  {
    const g=await at('finish'), {s,b}=g;
    assert(!g.repairPlan());
    const before=clone(s);
    for(let i=0;i<20;i++){
      g.sellOrder('logs',-10,15);g.sellOrder('coins',0,999);g.sellOrder('logs',10,1e9);
      g.barterStone(0,5);g.barterStone(-25,5);g.barterStone(25,1e6);
      g.repairSupply();
    }
    assert.deepEqual(clone(s),before);
    // Genuine demolition returns materials only. Paying twice must not duplicate them.
    const dock=b('loading'), coins=s.coins, logs=s.logs;
    assert(g.demolishBuilding(dock));assert(!g.demolishBuilding(dock));
    assert.equal(s.logs,logs+20);assert.equal(s.coins,coins);
    const storage=b('storage');assert(g.demolishBuilding(storage));
    // Restore a legacy save whose remaining consumables have all been exhausted.
    Object.assign(s,{coins:0,logs:0,stone:0,beams:0,planks:0});
    assert(g.restoreGame(clone(g.snapshotGame())));
    for(let k=0;k<6&&g.repairPlan();k++)g.repairSupply();
    assert(b('loading')&&b('storage')&&g.storageLinked());
    assert.equal(s.storageCap,250);
    assert(s.guildDebt.coins>=57);assert.equal(s.guildDebt.logs,28);
    assert.equal(s.coins,0);assert.equal(s.logs,0);
    assert(!g.demolishBuilding(b('loading')));
    const debt=clone(s.guildDebt);
    for(let i=0;i<12;i++)g.repairSupply();
    assert.deepEqual(s.guildDebt,debt);
    assert(g.restoreGame(clone(g.snapshotGame())));
    assert.deepEqual(s.guildDebt,debt);
    for(const type of ['water_mill','carpenter','nursery'])cut(g,type);
    g.wait(()=>!s.guildDebt,'deliver debt in kind',800);
    assert(g.canCompleteMega());
    assert.equal(g.repairPlan(),null);
    assert.equal(g.shovelAt(s.exitRoad[0].x,s.exitRoad[0].y),false);
  }
  console.log('OK: stale/invalid jobs, cut roads, exhausted trees, storage, trade inputs, demolition, advances and save round trips');
}

module.exports = {fixture};
if (require.main===module) (async()=>{
  const saves=await journey('ordinary');
  await regressions(saves);
  await journey('efficient');
  await journey('recovery');
})().catch(e=>{console.error(e);process.exitCode=1;});
