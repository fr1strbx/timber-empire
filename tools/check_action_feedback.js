// CHROMIUM_PATH=/usr/bin/chromium node tools/check_action_feedback.js
// Play the regular login and UI locally. Freeze time between attempts to compare entire saves.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..'), site = 'http://127.0.0.1/timber-empire/';

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    const p = await browser.newPage({hasTouch:true,viewport:{width:1280,height:800},serviceWorkers:'block'});
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status());});
    await p.route('**/*',route=>{
      const url = route.request().url();
      const file = path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
      if(url.startsWith(site) && file.startsWith(root+path.sep))return route.fulfill({path:file});
      errors.push('unexpected request');return route.abort();
    });
    await p.addInitScript(require('./fixture_cloud'));
    await p.addInitScript(()=>{
      const frame=requestAnimationFrame.bind(window);
      let now=1000,loop;
      window.requestAnimationFrame=fn=>fn.name==='loop'?(loop=fn,0):frame(fn);
      window.step=dt=>{now+=dt;loop(now);}; performance.now=()=>now;
    });
    await p.goto(site);
    await p.fill('#authLogin','Fixture');await p.fill('#authPass','dummy');
    await p.click('#authSubmit');await p.waitForFunction(()=>window.TE?.game?.sel&&!document.querySelector('#authOverlay'));
    await p.click('#tvSkip');
    await p.evaluate(()=>{
      window.g=TE.game;window.s=g.state;window.W=TE.Windows;
      g.quests.i=TE.QUESTS.length-1;
      g.fog.owned.fill(1);g.fog.recompute();g.setPanelCollapsed(true);
      Object.assign(s,{storageCap:100,storageLevel:1,coins:60,beams:15,planks:3,logs:75});
      window.storehouse=TE.placeBuilding(g.map,'storage',29,11);
      step(50);g.selectBuilding(storehouse);
    });
    const snapshot=()=>p.evaluate(()=>{
      const save=g.snapshot();delete save.savedAt;
      return {save,mode:s.buildMode,tab:s.activeTab,pane:W.cur?.id,sub:W.cur?.tab};
    });
    let attempts=0;
    async function denied(selector,why,key) {
      const b=p.locator(selector);
      assert(await b.isEnabled(),selector);
      assert(await b.getAttribute('data-unavailable')!==null,selector);
      const before=await snapshot();
      if(key==='tap')await b.tap();
      else if(key)await b.press(key);
      else await b.click();
      assert.deepEqual(await snapshot(),before,selector+' mutated save or navigation');
      assert.match(await p.locator('#toast.is-on').innerText(),why);
      assert.equal(await p.locator('#toast .t-title').count(),1);
      attempts++;
    }
    const win='#winRoot [data-wact=', card='#infoCard [data-act=', tab='#tabBody button[data-act=';
    const upgrade=win+'upgrade]';
    await denied(card+'upgrade-storage]',/Не хватает 12 досок/);
    await p.evaluate(()=>{window.notice=document.querySelector('#toast .t-title');});
    await denied(card+'upgrade-storage]',/12 досок/,'Enter');
    assert(await p.evaluate(()=>notice===document.querySelector('#toast .t-title')));
    await p.evaluate(()=>{s.coins=48;s.beams=11;W.openFor(storehouse,'upgrade');});
    await denied(upgrade,/12 монет, 4 бруса, 12 досок/,'Space');
    await denied(win+'demolish]',/излишки/);
    await p.setViewportSize({width:390,height:844});
    await denied(upgrade,/12 монет, 4 бруса, 12 досок/,'tap');
    const bounds=await p.locator('#toast').boundingBox();
    assert(bounds.x>=-1 && bounds.x+bounds.width<=391);
    if(process.env.TE_PHONE_SHOT)await p.screenshot({path:process.env.TE_PHONE_SHOT});
    await p.evaluate(()=>{Object.assign(s,{coins:65,beams:18,planks:18});g.renderUI();});
    assert.equal(await p.locator(upgrade).getAttribute('data-unavailable'),null);
    const before=await snapshot();
    await p.evaluate(()=>{
      const active=TE.Cloud.active;
      TE.Cloud.active=()=>false;
      try {document.querySelector('[data-wact=upgrade]').click();} finally {TE.Cloud.active=active;}
    });
    assert.deepEqual(await snapshot(),before,'inactive session upgraded');
    await p.locator(upgrade).tap();
    await p.evaluate(()=>g.actions.upgradeStorage());
    assert.deepEqual(await p.evaluate(()=>[s.storageLevel,s.storageCap,s.coins,s.beams,s.planks]),[2,250,5,3,3]);
    await p.setViewportSize({width:1280,height:800});
    await p.evaluate(()=>{W.close();g.selectBuilding(null);s.logs=0;s.activeSub.build='all';s.activeSub.tech='all';g.actions.openTab('build');});
    await denied('[data-card=carpenter] button',/Плотницкое дело/);
    await denied('[data-card=workers_hut] button',/25 монет, 15 брёвен/);
    await denied('[data-card=storage] button',/Лимит/);
    await p.evaluate(()=>g.actions.openTab('tech'));
    await denied('[data-card="tech:water_wheel"] button',/Лесоустройство/);
    await p.evaluate(()=>g.actions.openTab('trade'));
    await denied(tab+'sell-logs]',/Погрузочный пункт/);
    await denied(tab+'barter]',/Каменное ремесло/);
    await p.evaluate(()=>W.open('tract'));
    await denied(win+'build][data-arg=nursery]',/Лесоустройство/);
    await denied(win+'mega]',/Тракт ещё не готов/);
    await p.evaluate(()=>{
      W.close();g.setPanelCollapsed(true);
      window.dock=TE.placeBuilding(g.map,'loading',29,14);
      window.market=TE.placeBuilding(g.map,'stone_market',31,14);
      window.bench=TE.placeBuilding(g.map,'carpenter',26,10);
      s.techs.stone_craft=true;
      step(100);g.selectBuilding(bench);
    });
    await denied(card+'assign-staff]',/Нет дороги/);
    async function status(name,why) {
      const result=await p.evaluate(name=>{
        const b=window[name];g.selectBuilding(b);
        return [b.problemBlink,b.problemShort,document.querySelector('#infoCard').innerText];
      },name);
      assert.deepEqual(result.slice(0,2),[null,'']);
      assert.doesNotMatch(result[2],/Простаивает|Почему стоит/);
      assert.match(result[2],why);
    }
    await status('dock',/Нет дороги/);await status('market',/Нет дороги/);
    await p.evaluate(()=>{s.logs=27;step(2500);g.selectBuilding(null);g.actions.openTab('trade');});
    assert.equal(await p.evaluate(()=>s.logs),27);
    await denied(tab+'sell-logs]',/Нет дороги/);await denied(tab+'barter]',/Нет дороги/);
    await p.evaluate(()=>{
      g.setPanelCollapsed(true);
      for(let y=13;y<=18;y++)TE.placeBuilding(g.map,'road',33,y);
      for(let x=26;x<33;x++)TE.placeBuilding(g.map,'road',x,13);
      TE.placeBuilding(g.map,'road',26,12);
      s.logs=0;step(2500);g.selectBuilding(bench);
    });
    assert.equal(await p.evaluate(()=>bench.problemBlink),'red');
    await denied(card+'assign-staff]',/Нет свободного рабочего/);
    await status('dock',/0 из 27/);await status('market',/нужно 25/);
    assert.equal(await p.evaluate(()=>s.logs),0);
    await p.evaluate(()=>{s.logs=26;step(2500);});
    assert.equal(await p.evaluate(()=>s.logs),26);
    await status('dock',/26 из 27/);await status('market',/Партия готова/);
    const [coins,earn,stone,out]=await p.evaluate(()=>{
      s.logs=27;step(50);return [s.coins,g.sel.exportEarn(),s.stone,g.sel.barterOut(5)];
    });
    await status('dock',/готов к автоматической отправке/);
    await p.evaluate(()=>{W.openFor(dock,'export');step(2500);g.renderUI();});
    assert.match(await p.locator('#winRoot').innerText(),/25 из 27/);
    assert.deepEqual(await p.evaluate(()=>[s.logs,s.coins]),[25,coins+earn]);
    await p.evaluate(()=>W.openFor(market,'barter'));
    await p.locator(win+'barter]').click();
    await denied(win+'barter]',/Не хватает 25 брёвен/);
    assert.deepEqual(await p.evaluate(()=>[s.logs,s.stone,s.barteredLogs]),[0,stone+out,25]);
    // Once the barter target is met, the ordinary 18-log minimum applies.
    await p.evaluate(()=>{W.close();s.barteredLogs=250;s.logs=17;step(2500);});
    await status('dock',/17 из 18/);
    await p.evaluate(()=>{s.logs=18;step(2500);});
    assert.deepEqual(await p.evaluate(()=>[s.logs,s.coins]),[16,coins+2*earn]);
    await p.evaluate(()=>{W.openFor(dock,'sell');});
    const sale=await p.evaluate(()=>g.sel.sellEarn(15));
    await p.locator(win+'sell-logs]').click();
    await denied(win+'sell-logs]',/Не хватает 4 брёвен/);
    assert.deepEqual(await p.evaluate(()=>[s.logs,s.coins]),[6,coins+2*earn+sale]);
    await p.evaluate(()=>{W.close();g.quests.i=TE.QUESTS.length;s.era1Completed=true;W.open('tract');});
    assert(await p.locator('#winRoot button:has-text("Скоро")').isDisabled());
    await p.evaluate(()=>{W.close();g.actions.openTab('trade');});
    await denied(tab+'barter]',/Не хватает 19 брёвен/);
    // Existing advanced save only. Double click must not buy two upgrades.
    await p.evaluate(()=>{
      Object.assign(s,{era:2,coins:1500,planks:250,beams:150});
      s.techs.narrow_gauge=true;W.openFor(storehouse,'upgrade');
    });
    await p.locator(upgrade).dblclick();
    assert.deepEqual(await p.evaluate(()=>[s.storageLevel,s.coins,s.planks,s.beams]),[3,1200,170,130]);
    await p.evaluate(()=>{s.coins=0;W.openFor(dock,'sell');});
    await denied(win+'buy-coal]',/Не хватает 25 монет/);
    await p.evaluate(()=>W.open('station',null,'trains'));
    await denied(win+'sell-planks]',/Построй Ж.д станцию/);
    assert.deepEqual(errors,[]);
    console.log({attempts,saveChangesOnRejection:0,upgrade:'one payment',exportLogs:4,barteredLogs:25,manualSale:10,errors});
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
