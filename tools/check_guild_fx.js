// Run with CHROMIUM_PATH=/usr/bin/chromium node tools/check_guild_fx.js.
// Synthetic login, locally served project subpath, no live traffic or player data.
'use strict';
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), base = 'http://127.0.0.1/timber-empire/';

async function fixture(browser, dpr) {
  const page = await browser.newPage({serviceWorkers:'block', deviceScaleFactor:dpr,
    viewport:dpr===1 ? {width:2560,height:1440} : {width:1280,height:800}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {if (m.type()==='error') errors.push(m.text());});
  page.on('response', res => {if (!res.ok()) errors.push(res.url());});
  await page.route('**/*', route => {
    const url = route.request().url();
    const file = path.resolve(root, new URL(url).pathname.slice('/timber-empire/'.length) || 'index.html');
    if (url.startsWith(base) && file.startsWith(root+path.sep)) return route.fulfill({path:file});
    errors.push('unexpected request'); return route.abort();
  });
  await page.addInitScript(() => {
    const raf = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => fn.name === 'loop' ? 0 : raf(fn);
    const localFetch = window.fetch.bind(window);
    window.fetch = async url => {
      if (url.startsWith('assets/audio/')) return localFetch(url);
      if (url.includes('/auth/')) return Response.json({access_token:'mock',refresh_token:'mock',
        user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}});
      if (url.endsWith('/te_claim')) return Response.json({ok:true,epoch:1,token:'mock',username:'Fixture',admin:false,save_data:null});
      if (url.endsWith('/te_session')) return Response.json({ok:true});
      return Response.json([]);
    };
  });
  try {
    await page.goto(base);
    await page.fill('#authLogin','Fixture'); await page.fill('#authPass','dummy'); await page.click('#authSubmit');
    await page.waitForFunction(()=>window.TE?.game?.sel && !document.querySelector('#authOverlay'));
    await page.evaluate(async () => {
      const g=TE.game, {r,map,state}=g;
      g.stopLoop(); await document.fonts.ready;
      while (g.dialogState.open) g.advanceTorvaldDialog();
      g.setPanelCollapsed(true); g.quests.i=TE.QUESTS.length-1;
      Object.assign(state,{planks:20,beams:20,logs:20,coins:100});
      for (let x=29;x<=33;x++) TE.placeBuilding(map,'road',x,17);
      TE.placeBuilding(map,'road',33,18);
      state.dirtRoadCount=6; g.fog.recompute();
      r.centerOn(30,16); r.cam.zoom=g.zoom.target=1.6;
      g.setBuildMode('storage');
      g.actions.tryBuildAt('storage',31,15); g.actions.upgradeStorage();
      if (r.siteEffects.length || state.coins!==100) throw Error('invalid actions');
      r.draw(g.simClock());
    });
    const {width,height}=page.viewportSize();
    await page.mouse.click(width/2,height/2);
    await page.mouse.move(1,height-2);
    for (const upgrade of [false,true]) {
      if (upgrade) await page.evaluate(()=>TE.game.actions.upgradeStorage());
      const result=await page.evaluate(checkEvent,upgrade);
      console.log({dpr,upgrade,...result});
      if (process.env.GUILD_FX_CAPTURE && dpr===1) {
        const name=upgrade?'upgrade':'build';
        for (const show of [false,true]) {
          await page.evaluate(({upgrade,show})=>{
            const {r,simClock}=TE.game, events=r.siteEffects;
            if (!show) r.siteEffects=[];
            r.draw(simClock()+(upgrade?460:215));
            r.siteEffects=events;
          },{upgrade,show});
          const file=path.join(process.env.GUILD_FX_CAPTURE,name+(show?'-on':'-off'));
          // Isolate the game canvas. HUD timers run independently of the frozen scene.
          const style='body > :not(#c){visibility:hidden!important}';
          await page.screenshot({path:file+'.png',style});
          await page.screenshot({path:file+'-crop.png',style,
            clip:{x:width/2-360,y:height/2-336,width:720,height:552}});
        }
      }
      await page.evaluate(upgrade=>{
        const g=TE.game;
        g.r.draw(g.simClock()+(upgrade?920:660));
        if (g.r.siteEffects.length) throw Error('expired effect');
      },upgrade);
    }
    await page.evaluate(() => {
      const {r,map,simClock}=TE.game, b=map.at(29,15).building;
      for (let n=0;n<12;n++) r.siteBurst(b,simClock());
      if (r.siteEffects.length!==4) throw Error('burst cap');
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      r.drawSiteEffects(simClock()+100); r.siteBurst(b,simClock());
      if (r.siteEffects.length) throw Error('hidden tab');
      delete document.hidden;
      r.siteBurst(b,simClock());
      if (r.siteEffects.length!==1) throw Error('visible tab');
    });
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(() => {
      const {r,map,simClock}=TE.game;
      r.drawSiteEffects(simClock()+150); r.siteBurst(map.at(29,15).building,simClock(),true);
      if (r.siteEffects.length) throw Error('motion preference');
    });
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
}

function checkEvent(upgrade) {
  const g=TE.game, {r,state,map}=g, b=map.at(29,15).building;
  const check=(ok,msg)=>{if (!ok) throw Error(msg);};
  const events=r.siteEffects, e=events[0];
  check(b?.type==='storage' && events.length===1 && e.upgrade===upgrade && e.b===b,'action');
  check(state.coins===(upgrade?18:78) && state.logs===12 && state.storageCap===(upgrade?250:100),'payment');
  const save=()=>{const s=g.snapshot(); delete s.savedAt; return JSON.stringify(s);};
  const changed=[];
  let covered=0;
  for (const zoom of [.3,.6,1,1.6]) {
    r.centerOn(zoom===1.6?30:30.41,16); r.cam.zoom=g.zoom.target=zoom;
    const {width,height}=r.canvas, time=e.now+(upgrade?460:215);
    const read=()=>r.ctx.getImageData(width/2-320,height/2-160,640,400).data;
    // The backing cache is installed after two stationary frames.
    r.siteEffects=[]; r.draw(time); r.draw(time); r.draw(time);
    const plain=read(), snapshot=save();
    r.siteEffects=events; r.draw(time); const shown=read();
    check(snapshot===save(),'save changed');
    let pixels=0;
    for (let i=0;i<shown.length;i+=4) {
      if (Math.abs(plain[i]-shown[i])+Math.abs(plain[i+1]-shown[i+1])+Math.abs(plain[i+2]-shown[i+2])<9) continue;
      const x=r.cam.x+(i/4%640-320)/zoom-e.B.x;
      const y=r.cam.y+(Math.floor(i/2560)-160)/zoom-e.B.y;
      check(Math.abs(x)<165 && Math.abs(y+Math.abs(x)/2)<90,'detached effect at '+[zoom,x,y]);
      pixels++;
    }
    check(pixels>15,'invisible event at zoom '+zoom);
    changed.push(pixels);
    if (zoom===1.6) {
      // A loaded worker in the road must hide the shavings at his feet.
      const old=r.workers;
      r.workers=[{x:30.98,y:17.18,state:'walk',role:'woodcutter',id:2,dirRow:1,carryAmount:1}];
      r.siteEffects=[]; r.draw(time); const walking=read();
      r.siteEffects=events; r.draw(time); const walkingFx=read();
      for (let i=0;i<shown.length;i+=4) {
        if (Math.abs(plain[i]-shown[i])<12) continue;
        if (walking[i]===walkingFx[i] && walking[i+1]===walkingFx[i+1] &&
            walking[i+2]===walkingFx[i+2]) covered++;
      }
      check(covered>10,'worker did not occlude ground');
      r.workers=old;
    }
  }
  // Use the actual open-union clip with hidden and hinted ground directly
  // in front of the footprint. A separate test canvas isolates effect alpha.
  const s=g.fog.state.slice(), c=document.createElement('canvas');
  c.width=480; c.height=280;
  s[map.W*17+29]=1; s[map.W*17+30]=0;
  const fx=Object.create(r); fx.ctx=c.getContext('2d');
  fx.fogLayer={open:r.env.outline(2,s)};
  fx.ctx.translate(240-e.B.x,140-e.B.y);
  fx.drawSiteEffects(e.now+(upgrade?340:190));
  const data=fx.ctx.getImageData(0,0,480,280).data;
  let open=0;
  for (let i=3;i<data.length;i+=4) {
    if (!data[i]) continue;
    const u=Math.floor(i/4)%480-239.5, v=Math.floor(i/1920)-139.5;
    const x=31+u/128+v/64, y=17-u/128+v/64;
    if (Math.abs(x-Math.round(x))<.03 || Math.abs(y-Math.round(y))<.03) continue;
    check(s[map.W*Math.floor(y)+Math.floor(x)]===2,'effect under fog'); open++;
  }
  check(open>10,'mask removed all feedback');
  return {changed,open,covered};
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {for (const dpr of [1,2]) await fixture(browser,dpr);}
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
