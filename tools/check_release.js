// Chromium, local-only. Exercise the UI and the save boundary in the same client.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'..'), url='http://127.0.0.1/timber-empire/';
async function run(browser,dpr) {
  const ctx=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:dpr,serviceWorkers:'block'});
  const p=await ctx.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('response',r=>{if(!r.ok())errors.push(r.status());});
  await p.route('**/*',route=>{
    const u=route.request().url(), file=path.resolve(root,new URL(u).pathname.slice('/timber-empire/'.length)||'index.html');
    if(u.startsWith(url)&&file.startsWith(root+path.sep))return route.fulfill({path:file});
    errors.push('unexpected request');return route.abort();
  });
  await p.addInitScript(require('./fixture_cloud'));
  await p.addInitScript(()=>{
    const original=window.fetch;
    window.fetch=async (url,opts={})=>{
      if(url.includes('/rest/v1/game_saves?')){
        if (opts.method === 'POST') {
          sessionStorage.saved = JSON.stringify(JSON.parse(opts.body).save_data);
          return new Response(null, {status:201});
        }
        const save = sessionStorage.legacy || sessionStorage.saved;
        return Response.json(save ? [{save_data:JSON.parse(save)}] : []);
      }
      return original(url,opts);
    };
    const raf=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>fn.name==='loop'?0:raf(fn);
  });
  try {
    await p.goto(url+'?era=2#station');
    await p.fill('#authLogin','Fixture');await p.fill('#authPass','dummy');await p.click('#authSubmit');
    const ready=()=>p.waitForFunction(()=>window.TE?.game?.sel&&TE.Cloud.active());
    await ready();
    await p.evaluate(async()=>{
      const g=TE.game;
      g.stopLoop();g.debugCompleteStep();g.completeQuest();g.setSimScale(10);
      if(g.quests.i!==0||g.simScale()!==1||TE.Cloud.isAdmin())throw Error('admin access');
      if(/тестировщик|администратор/i.test(document.querySelector('#cloudDock .cl-user').title)) throw Error('player role label');
      await document.fonts.ready;
      // Zoom back to a known size after moving in both directions. New
      // final tiles must match a cold render and reuse the shared reductions.
      const r=g.r, scale=128*devicePixelRatio;
      const grass=()=>Object.values(r.grass2Scaled(.3*scale).imgs).map(c=>c.toDataURL());
      r.grassHalves=null; r.g2cache=null;
      const first=grass(), half=r.grassHalves.get(r.imgs.grass2_00);
      r.grass2Scaled(.6*scale);r.grass2Scaled(1.6*scale);
      const second=grass();
      if(!half||half!==r.grassHalves.get(r.imgs.grass2_00)||first.length!==16||
          first.some((png,i)=>png!==second[i]))throw Error('grass zoom mismatch');
      const a=document.querySelector('#torvaldAvatar');await a.decode();
      if(a.alt!=='Гордей'||a.naturalWidth!==352||a.naturalHeight!==352)throw Error('portrait');
      const c=document.createElement('canvas');c.width=c.height=352;
      const dc=c.getContext('2d');dc.drawImage(a,0,0);
      const d=dc.getImageData(0,0,352,352).data;
      let clear=0,soft=0,opaque=0;
      for(let i=3;i<d.length;i+=4) d[i]===0?clear++:d[i]===255?opaque++:soft++;
      if(clear<20000||soft<500||opaque<50000||d[3]||d[352*4-1])throw Error('invalid alpha');
      document.body.insertAdjacentHTML('beforeend','<style>#torvaldModal{transition:none!important}</style>');
    });
    for(const [width,height] of [[1280,800],[1080,720],[1024,720],[390,844]]){
      await p.setViewportSize({width,height});
      const data=await p.evaluate(()=>{
        const g=TE.game,dialog=document.querySelector('#torvaldModal');
        let lines=0;const issues=[];
        for(const q of TE.QUESTS){
          g.openTorvaldDialog(q.dialog,q.title);
          for(const line of q.dialog){
            g.advanceTorvaldDialog();
            if(document.querySelector('#torvaldText').textContent!==line||/торвальд|не пауза|игра не останавливается|ручная рубка|игра идёт/i.test(dialog.innerText))throw Error('dialog '+q.id);
            for(const n of dialog.querySelectorAll('.tv-text,.tv-head,.tv-foot,#tvNext')){
              const box=n.getBoundingClientRect();
              if(box.x<0||box.y<0||box.bottom>innerHeight||box.right>innerWidth||n.scrollWidth>n.clientWidth+2)issues.push([q.id,n.className,box.top,n.scrollWidth,n.clientWidth]);
            }
            lines++;g.advanceTorvaldDialog();
          }
        }
        return {quests:TE.QUESTS.length,lines,issues:issues.slice(0,3)};
      });
      console.log({dpr,width,...data});assert.equal(data.quests,19);assert.deepEqual(data.issues,[]);
    }
    await p.setViewportSize({width:1280,height:800});
    await p.waitForFunction(()=>!document.getElementById('authOverlay'));
    for(const kind of ['TREE','RARE_TREE']){
      const tree=await p.evaluate(k=>{
        const g=TE.game,{r,map,fog}=g;
        g.setPanelCollapsed(true);
        const t=map.tiles.find(t=>t.obj===TE.OBJ[k]);
        if(!t)throw Error('tree fixture');
        fog.reveal([fog.chunkOf(t.x,t.y)]);
        r.centerOn(t.x+.5,t.y+.5);r.cam.zoom=g.zoom.target=1.6;
        r.draw(2400);
        document.getElementById('toast').replaceChildren();
        return [t.x,t.y,t.obj,g.state.logs];
      },kind);
      await p.waitForTimeout(350);
      assert(await p.evaluate(()=>document.elementFromPoint(640,400)===TE.game.r.canvas));
      for(let i=0;i<3;i++)await p.mouse.click(640,400);
      assert(await p.evaluate(([x,y,obj,logs])=>{
        const g=TE.game,t=g.map.at(x,y);
        return t.obj===obj&&g.state.logs===logs&&g.fog.get(x,y)===2&&
          document.getElementById('toast').textContent==='';
      },tree),'click on '+kind);
    }
    await p.evaluate(()=>{
      const g=TE.game;
      TE.Windows.open('workers_hut');
      if(!TE.Windows.isOpen())throw Error('crew window');
      if(/ручная рубка|рубка отключена/i.test(document.body.innerText))throw Error('obsolete hint');
      TE.Windows.close();
      const count=g.state.coins;g.quests.i=TE.QUESTS.length-1;g.state.coins=0;TE.placeBuilding(g.map,'loading',29,15);
      g.actions.buyTech('carpentry');
      if(!document.querySelector('#toast.t-error.is-on')?.textContent.includes('Не хватает'))throw Error('missing cost hint '+document.querySelector('#toast').textContent);
      g.state.coins=count;
    });
    const result=await p.evaluate(async()=>{
      const g=TE.game,s=g.state,a=g.actions;
      const check=(ok,id)=>{if(!ok)throw Error(id);};
      const cash=()=>JSON.stringify([s.coins,s.logs,s.planks,s.beams,s.stone,s.coal,s.incomeMult,s.barteredLogs,s.saplingsPlanted,s.pavedRoadCount,s.techs,g.map.buildings.length]);
      g.quests.i=TE.QUESTS.length-1;
      Object.assign(s,{storageCap:250,saplingsPlanted:5,barteredLogs:250,pavedRoadCount:5});
      a.completeMegaProject();check(!g.dialogState.open,'missing nursery');
      TE.placeBuilding(g.map,'nursery',30,17);
      check(g.sel.canCompleteMega(),'requirements');
      a.completeMegaProject();s.barteredLogs--;
      while(g.dialogState.open)g.advanceTorvaldDialog();
      check(!s.era1Completed,'must recheck at arrival');s.barteredLogs++;
      const before=cash();a.completeMegaProject();a.completeMegaProject();
      while(g.dialogState.open)g.advanceTorvaldDialog();
      check(s.era1Completed&&g.quests.i===TE.QUESTS.length&&s.era===1,'finale');
      a.openTab('trade');const soon=document.querySelector('.mega button[disabled]');
      check(soon?.innerText.trim()==='Скоро','disabled finish');soon.click();
      a.completeMegaProject();a.layOptimalRoad('rail',33,18);a.upgradeHQ();a.buyCoal();a.setHoardMega(true);a.completeRailMega();
      for(const [id,t] of Object.entries(TE.TECHS))if(t.era===2)a.buyTech(id);
      for(const [id,d] of Object.entries(TE.BUILDINGS))if(d.era===2){a.setBuildMode(id);a.tryBuildAt(id,30,14);}
      TE.Windows.open('station');
      check(!TE.Windows.isOpen()&&!s.buildMode&&!s.hqUpgraded&&!s.hoardMega&&!g.dialogState.open,'industrial access');
      check(before===cash()&&s.incomeMult===1&&g.quests.done.length===1,'repeated award or charge');
      const old=g.snapshot();old.state.era=2;check(!g.restore(old),'legacy data');
      old.state.era=1;old.state.techs.steam_cylinder=true;
      check(!g.restore(old),'legacy technology');
      await TE.Cloud.saveNow();
      return {completed:s.era1Completed,era:s.era,multiplier:s.incomeMult};
    });
    console.log(result);
    await p.reload();await ready();
    await p.evaluate(()=>{
      const g=TE.game;
      if (!g.state.era1Completed || g.state.era!==1 || g.dialogState.open ||
          !document.querySelector('#qReward').hidden) throw Error('completion must reopen the town');
      TE.Windows.open('tract');
      const soon=[...document.querySelectorAll('#winRoot button')].find(el=>el.textContent.trim()==='Скоро');
      if (!soon?.disabled) throw Error('missing disabled era button');
      soon.click();TE.Windows.close();
      const s=g.snapshot();
      // Old city trips set both era fields, granted ×5 and finished the
      // tutorial without writing the later era1Completed flag.
      s.era=s.state.era=2;delete s.state.era1Completed;
      Object.assign(s.state,{incomeMult:5,hqUpgraded:true,coal:37,coins:521});
      s.state.techs.steam_cylinder=true;
      s.buildings.push({type:'boiler',x:25,y:15,w:2,h:2,uid:++s.state._bid,level:1});
      sessionStorage.legacy=JSON.stringify(s);
    });
    await p.setViewportSize({width:393,height:852});
    await p.reload();await ready();
    await p.waitForSelector('#authOverlay',{state:'detached'});
    await p.evaluate(async()=>{
      const g=TE.game,s=g.state,a=g.actions;
      if(s.era!==2 || s.incomeMult!==5 || !s.hqUpgraded || !s.techs.steam_cylinder ||
          !g.sel.hasBuilding('boiler') || s.coal!==37 || g.quests.i!==TE.QUESTS.length ||
          g.dialogState.open || document.querySelector('#sessionPanel')) throw Error('legacy town blocked or altered');
      a.completeMegaProject();a.completeRailMega();g.debugCompleteStep();
      if(s.era!==2 || g.dialogState.open || s.coins!==521) throw Error('legacy advance');
      a.buyCoal();
      if(s.coal!==37+TE.STEAM.coalBuy.coal || s.coins!==521-TE.STEAM.coalBuy.coins) throw Error('legacy trade');
      sessionStorage.removeItem('legacy');
      if (!await TE.Cloud.saveNow()) throw Error('save rejected');
    });
    await p.reload();await ready();
    assert(await p.evaluate(()=>TE.game.state.era===2 && TE.game.state.incomeMult===5 &&
      TE.game.state.coal===37+TE.STEAM.coalBuy.coal && TE.game.sel.hasBuilding('boiler') && !TE.game.dialogState.open));
    console.log('Mobile legacy town: login, trade, save, reload and transition locks OK');
    assert.deepEqual(errors,[]);
  } finally {await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try{for(const d of [1,2])await run(browser,d);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
