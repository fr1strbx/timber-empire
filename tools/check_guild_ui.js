// CHROMIUM_PATH=/usr/bin/chromium node tools/check_guild_ui.js [path-to-site]
// Optional UI_SHOTS directory outside the project. No HTTP server or real account.
// The local fixture checks the shipped DOM, CSS, pointer and keyboard bindings.
// It deliberately doesn't test backend permissions or elapsed simulation time.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const site = 'http://127.0.0.1/timber-empire/';
const shots = process.env.UI_SHOTS;
const sizes = [[1280,720,1],[1024,700,1],[390,844,2],[1920,1080,1],[2560,1440,1]];

function fixture() {
  const q = window.uiFixture = {claims:0, saves:0, stale:false, unexpected:[]};
  // Render the initial world normally, then request one expensive map redraw
  // at each relevant state. UI timelines, handlers and wall time stay native.
  const raf = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = fn => {
    if (fn.name !== 'loop' || !q.hold) return raf(fn);
    q.redraw = fn;
    return 0;
  };
  const message = {id:'m',report_id:'r',sender_role:'admin',read_by_tester:false,
    created_at:'2026-01-01T00:00:00Z',body:'Спасибо за сообщение!'};
  const localFetch = window.fetch.bind(window);
  window.fetch = async (url, opts={}) => {
    if (url.startsWith('assets/audio/')) return localFetch(url,opts);
    const p = new URL(url).pathname;
    if (p === '/auth/v1/token') return Response.json({access_token:'mock',refresh_token:'mock',
      user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}});
    if (p.endsWith('/te8_claim')) {
      q.claims++;
      return Response.json({ok:true,epoch:1,token:'fixture',user_id:'fixture',feedback_id:'proof',admin:false,username:'Fixture',save_data:null});
    }
    if (p.endsWith('/te8_session')) {
      if (q.stale) return Response.json({ok:false,reason:'stale'});
      if (JSON.parse(opts.body).p_save) q.saves++;
      return Response.json({ok:true});
    }
    if (p === '/rest/v1/game_saves') {
      if (opts.method === 'POST') q.saves++;
      return Response.json([]);
    }
    if (p === '/rest/v1/feedback_messages' && opts.method !== 'POST') {
      if (opts.method === 'PATCH') message.read_by_tester = true;
      return Response.json([message]);
    }
    if (p === '/rest/v1/feedback_reports' && !opts.method) return Response.json([{id:'r',title:'Дорога',description:'Дорога к мосту'}]);
    q.unexpected.push(p);
    return Response.json({}, {status:403});
  };
}

async function test(browser, [width,height,deviceScaleFactor]) {
  const label = width+'x'+height+'@'+deviceScaleFactor;
  const ctx = await browser.newContext({viewport:{width,height},deviceScaleFactor,serviceWorkers:'block'});
  const p = await ctx.newPage(), errors = [];
  p.setDefaultTimeout(9000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('response',r=>{if(!r.ok())errors.push(r.status());});
  await ctx.route('**/*',route=>{
    const url=route.request().url();
    const file=path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
    if (process.env.TE_SESSION_TEST==='v8' && url.startsWith(site) && file===path.join(root,'index.html'))
      return route.fulfill({body:require('./staged_cloud')(),contentType:'text/html'});
    if (url.startsWith(site) && file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
    errors.push('Blocked URL or missing asset: '+new URL(url).pathname);
    return route.abort();
  });
  await p.addInitScript(fixture);
  const click = s=>p.locator(s).click();
  const esc = ()=>p.keyboard.press('Escape');
  const visible = s=>p.locator(s).isVisible();
  const snap = async name=>{
    if (shots) await p.screenshot({timeout:30000,path:path.join(shots,label+'-'+name+'.png')});
  };
  // Check elements that must fit without scrolling. Individual lists may scroll.
  async function inspect(name, selectors, targets='') {
    const issues=await p.evaluate(async ({selectors,targets})=>{
      await document.fonts.ready;
      const nodes=[...document.querySelectorAll(selectors)];
      const issues=selectors.split(',').filter(s=>!document.querySelector(s)).map(s=>[s,'missing']);
      const motion=nodes.flatMap(n=>n.getAnimations({subtree:false})).filter(a=>a.effect.getTiming().iterations===1);
      await Promise.allSettled(motion.map(a=>a.finished));
      for(const n of nodes) {
        const r=n.getBoundingClientRect(), key=n.id||n.dataset.res||n.className;
        if (!r.width || !r.height || !n.checkVisibility({opacityProperty:true}) ||
            r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1)
          issues.push([key,'bounds',...[r.x,r.y,r.right,r.bottom].map(Math.round)]);
        // Buttons have a translated shine pseudo-element and protruding badges.
        if (!n.matches('button') && n.clientWidth && n.scrollWidth>n.clientWidth+2 && !['auto','scroll'].includes(getComputedStyle(n).overflowX))
          issues.push([key,'overflow',n.scrollWidth-n.clientWidth]);
        if (targets && n.matches(targets)) {
          const hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          if(!n.contains(hit)) issues.push([key,'covered by',hit?.closest('[id]')?.id||hit?.tagName]);
        }
      }
      return issues;
    },{selectors,targets});
    if (issues.length) errors.push({name,issues});
    await snap(name);
  }
  try {
    await p.goto(site);
    await inspect('login','#authForm,#authLogin,#authPass,#authSubmit','#authLogin,#authPass,#authSubmit');
    await click('#authSubmit');
    assert(await visible('#authErr'));
    await p.fill('#authLogin','Fixture');
    await p.keyboard.press('Tab');
    assert(await p.evaluate(()=>document.activeElement.id==='authPass'));
    await p.fill('#authPass','dummy');
    await p.keyboard.press('Enter');
    await p.waitForFunction(()=>window.TE?.game?.sel && !document.getElementById('authOverlay'),null,{timeout:45000});
    const fenced=await p.evaluate(()=>{uiFixture.hold=true;return uiFixture.claims===1;});
    await p.waitForFunction(()=>uiFixture.redraw!==undefined);
    await click('#tvSkip');
    await click('#qToggle'); await p.locator('#qHint').waitFor({state:'hidden'});
    assert(await p.evaluate(()=>questBody.inert && qToggle.getAttribute('aria-expanded')==='false'));
    await click('#qToggle');
    await click('#qReplayDialog');
    await click('#tvNext');
    assert((await p.innerText('#torvaldText')).length);
    await inspect('guide','.tv-main,.tv-head,.tv-text,.tv-foot,#tvNext,#tvSkip','#tvNext,#tvSkip');
    await esc();
    assert(await p.evaluate(()=>!TE.game.dialogState.open));
    const dock='#cloudStatus,#feedbackBtn,#chatBtn,#logoutBtn,#resetBtn';
    const tabs='[data-tab=build],[data-tab=trade],[data-tab=tech],#togglePanelBtn';
    const hud='#resbar,.res,#quest,#qToggle,#zoomCtl,#cloudDock,#resetDock,#panel,'+dock+','+tabs;
    assert.equal(await p.locator('.res-val').count(),7);
    assert.match(await p.innerText('.res-logs .res-val'),/^15\s*\/20/);
    const locked='[data-card=storage] button[data-unavailable]';
    assert(await p.isEnabled(locked));
    await click(locked);
    assert.match(await p.innerText('#toast'), /поручение Гордея/);
    assert.equal(await p.evaluate(()=>TE.game.state.buildMode), null);
    await inspect('build',hud,dock+','+tabs+',#qToggle');
    await click('.res-coins');
    await inspect('profit','#coinPop');
    await esc(); assert(!await visible('#coinPop'));
    await click('#togglePanelBtn'); await click('#shopOpenBtn');
    for (const tab of ['tech','trade','build']) {
      await click('[data-tab='+tab+']');
      assert.equal(await p.evaluate(()=>TE.game.state.activeTab),tab);
      if(tab!=='trade') await click('[data-sub=all]');
      const count=await p.locator('#tabBody article').count();
      if(tab!=='trade') assert.equal(count,tab==='build'?9:7);
      else assert(await visible('#tabBody .mega'));
      await inspect(tab+'-all',hud+',#tabBody',dock+','+tabs);
    }
    await click('[data-sub=settlement]');
    await click('button[data-id=workers_hut]');
    await inspect('placement','#buildHint,#cancelBuild,#togglePanelBtn','#cancelBuild,#togglePanelBtn');
    await esc(); assert(!await visible('#buildHint'));
    await click('#togglePanelBtn');
    await click('#cloudStatus');
    await p.waitForFunction(()=>uiFixture.saves>0);
    await click('#feedbackBtn');
    await inspect('feedback','.cl-modal,#fbTitle,#fbDesc,#fbSend','#fbSend');
    await click('#fbSend'); assert(await visible('#fbErr'));
    await esc();
    await click('#chatBtn');
    await p.waitForSelector('#chLog .cl-msg');
    await inspect('reply','.cl-modal,#chText,#chSend','#chSend');
    await esc();
    await click('#resetBtn'); assert(await p.isDisabled('#rsSubmit'));
    await inspect('reset','.cl-modal,#rsPass,#rsSubmit','#rsPass');
    await click('#rsForm [data-close]');
    await click('#zoomHome');
    const center=async(build=false)=>{
      assert(await p.evaluate(()=>document.elementFromPoint(innerWidth/2,innerHeight/2)===TE.game.r.canvas),'map center blocked');
      await p.mouse.move(width/2,height/2);
      await p.evaluate(()=>uiFixture.redraw());
      if(build){
        await p.waitForFunction(()=>TE.game.r.ghost?.ok&&TE.game.r.ghost.type==='workers_hut');
        await snap('preview');
      }
      await p.mouse.click(width/2,height/2);
    };
    await center();
    assert.equal(await p.evaluate(()=>TE.game.sel.selected()?.type),'forester_hut');
    await inspect('context','#infoCard,#infoCard .i-close','#infoCard .i-close');
    await click('#infoCard [data-act=open-window]');
    await p.waitForFunction(()=>document.activeElement.dataset.wtab==='quests');
    await p.keyboard.press('ArrowRight');
    assert.equal(await p.evaluate(()=>TE.Windows.cur.tab),'crew');
    await inspect('crew','.win,.w-head,.w-tabs,.w-body,.w-close','.w-close');
    await click('[data-wtab=eco]'); await click('[data-wtab=quests]');
    await esc(); assert(!await visible('#winRoot'));
    await esc();
    await click('#shopOpenBtn'); await click('button[data-id=workers_hut]');
    await click('#togglePanelBtn'); await p.waitForSelector('#shopOpenBtn.is-visible');
    await center(true);
    assert.deepEqual(await p.evaluate(()=>[TE.game.sel.countBuildings('workers_hut'),TE.game.state.logs,TE.game.state.coins]),[1,0,70]);
    await esc();
    // Separate late-Era fixture. Inventory, purchase and payment use real controls.
    await p.evaluate(()=>{
      const g=TE.game;
      g.quests.i=TE.QUESTS.length-1;
      Object.assign(g.state,{coins:120,logs:75,planks:50,beams:40,storageCap:100});
      const t=g.map.tiles.find(t=>TE.canPlaceBuilding(g.map,g.fog,'storage',t.x,t.y).ok);
      const storage=TE.placeBuilding(g.map,'storage',t.x,t.y);
      g.renderUI(); g.selectBuilding(storage); uiFixture.redraw();
    });
    await click('#infoCard [data-act=open-window]');
    await click('[data-wtab=store]');
    await inspect('store','.win,.w-head,.w-tabs,.w-body,.w-close');
    await click('[data-wtab=upgrade]');
    await inspect('upgrade','.win,.w-tabs,.w-body,[data-wact=upgrade]','[data-wact=upgrade]');
    await click('[data-wact=upgrade]');
    assert.deepEqual(await p.evaluate(()=>{const s=TE.game.state;return [s.storageCap,s.coins,s.planks,s.beams];}),[250,60,35,25]);
    await p.evaluate(()=>uiFixture.redraw());
    await p.waitForFunction(()=>document.querySelector('.res-coins .res-val').firstChild.textContent==='60');
    await inspect('toast','#toast.is-on');
    await esc();
    assert(await p.evaluate(()=>[...document.images].every(n=>n.complete&&n.naturalWidth)));
    if (fenced) {
      await p.evaluate(async()=>{uiFixture.stale=true;await TE.Cloud.saveNow();});
      await p.waitForSelector('#sessionPanel');
      await esc(); await p.keyboard.press('Tab');
      await inspect('stale','#sessionPanel section,#sessionText');
      assert.equal(await p.innerText('#sessionText'),'Вы вошли под другой сессией');
      assert.equal(await p.locator('#sessionPanel button').count(),0);
      assert(await p.evaluate(()=>!TE.Cloud.active()&&TE.game.r.canvas.inert));
    }
    assert.deepEqual(await p.evaluate(()=>uiFixture.unexpected),[]);
    assert(!errors.length,'layout or network errors');
    console.log(label, fenced?'guild + stale UI passed':'legacy UI passed (no session RPC)');
  } catch(e) {
    await snap('failed'); console.error(label, JSON.stringify(errors),e.message); process.exitCode=1;
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.CHROMIUM,args:['--disable-gpu']});
  try {for (const size of sizes) await test(browser,size);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
