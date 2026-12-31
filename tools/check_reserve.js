// CHROMIUM_PATH=/usr/bin/chromium node tools/check_reserve.js
// Exercise the actual HUD, card and workshop with an in-memory settlement.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const site = 'http://127.0.0.1/timber-empire/';

function checkSettlement() {
  const g = TE.game;
  g.stopLoop();
  const base = g.snapshot();
  base.quests.i = TE.QUESTS.findIndex(q => q.id === 'step17_exit_stone');
  Object.assign(base.state, {coins:200, logs:35, planks:0, storageCap:100, workersTotal:4,
    techs:{carpentry:true, forestry:true, water_wheel:true}});
  for (const [x,y] of [[32,14],[33,14],[34,14],[35,14],[35,15],[35,16],[35,17],[35,18],[34,18],[33,18]]) {
    base.tiles.push([y*g.map.W+x, {obj:TE.OBJ.ROAD_DIRT}]);
  }
  function add(save, type, x, y, staffed = false) {
    const [w,h] = TE.BUILDINGS[type].size, uid = ++save.state._bid;
    save.buildings.push({type,x,y,w,h,uid,staffList:staffed ? [{id:uid,arrived:true}] : []});
    if (staffed) save.workers.push({id:uid,job:uid,jobType:type,commute:'atJob',x,y,
      state:'idle',role:type==='nursery'?'forester':'woodcutter'});
  }
  add(base,'storage',33,12);
  add(base,'nursery',31,12,true);
  add(base,'carpenter',36,15,true);
  add(base,'water_mill',35,20,true);
  function read(state,{market,absent,disconnect,type='water_mill'}={}) {
    const save = structuredClone(base);
    Object.assign(save.state,state);
    if (disconnect) save.tiles = save.tiles.filter(([i])=>Math.floor(i/g.map.W)!==18);
    if (market) {
      save.state.techs.stone_craft = true;
      add(save,'stone_market',35,12);
    }
    if (absent) {
      const b = save.buildings.find(b=>b.type===absent);
      b.staffList = [];
      save.workers = save.workers.filter(w=>w.job!==b.uid);
    }
    if (!g.restore(save)) throw Error('Could not restore settlement');
    const get = type => g.map.buildings.find(b=>b.type===type);
    const b = get(type);
    g.selectBuilding(b);
    const card = document.getElementById('infoCard').innerText;
    TE.Windows.openFor(b,'work');
    const body = document.querySelector('.w-body');
    const status = body.querySelector('.w-status').innerText;
    if (b.problemText && (!card.includes(b.problemText) || !body.innerText.includes(b.problemText))) {
      throw Error('Card and workshop must show the same explanation as the map');
    }
    if (!!body.querySelector('.w-cycle') === !!b.problemText || status !== (b.problemShort || 'работает')) {
      throw Error('Cycle and status disagree with map label: ' + status);
    }
    TE.Windows.close();
    const nursery = get('nursery');
    TE.Windows.openFor(nursery);
    const forest = document.querySelector('.w-body').innerText;
    if (!forest.includes(nursery.problemText || 'плотник не требуется')) throw Error('Nursery explanation missing');
    TE.Windows.close();
    return {status, reason:b.problemText, nursery:nursery.problemCode, keep:g.sel.logsReserved()};
  }
  return {
    clear:read({}), noCarpenter:read({},{absent:'carpenter'}), noSawyer:read({},{absent:'water_mill'}),
    bench:read({},{type:'carpenter'}), noForester:read({},{absent:'nursery'}), road:read({},{disconnect:true}),
    empty:read({logs:0}), full:read({planks:100}), debt:read({guildDebt:{coins:15}}),
    craft:read({logs:8,coins:15}), sale:read({logs:12,coins:15,planks:30}),
    barter:read({logs:25},{market:true}), surplus:read({logs:26},{market:true}),
    settled:read({logs:25,barteredLogs:250},{market:true})
  };
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    const page = await browser.newPage({serviceWorkers:'block'}), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url=r.request().url(), file=path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
      if (url.startsWith(site) && file.startsWith(root+path.sep)) return r.fulfill({path:file});
      errors.push('Unexpected external request');
      return r.abort();
    });
    await page.addInitScript(require('./fixture_cloud'));
    await page.goto(site);
    await page.fill('#authLogin','Fixture');
    await page.fill('#authPass','dummy');
    await page.click('#authSubmit');
    await page.waitForFunction(()=>window.TE?.game?.restore && !document.getElementById('authOverlay'));
    const r = await page.evaluate(checkSettlement);
    assert.deepEqual(errors,[]);
    assert.equal(r.clear.status,'работает');
    assert.equal(r.clear.nursery,'ok');
    assert.deepEqual(r.noCarpenter,r.clear);
    assert.match(r.noSawyer.reason,/нет рабочего/);
    assert.match(r.bench.reason,/доски для цели/);
    assert.equal(r.noForester.nursery,'no-worker');
    assert.match(r.road.reason,/нет дороги/);
    assert.match(r.empty.reason,/кончились брёвна/);
    assert.match(r.full.reason,/нет места для досок/);
    assert.match(r.debt.reason,/долг/);
    assert.match(r.craft.reason,/Каменное ремесло.*10 брёвен/);
    assert.match(r.sale.reason,/140 монет/);
    assert.match(r.barter.reason,/обмена на камень.*25 брёвен/);
    assert.equal(r.surplus.status,'работает');
    assert.equal(r.settled.keep,0);
    console.log('Workshop map label, card and window agree in',Object.keys(r).length,'states');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
