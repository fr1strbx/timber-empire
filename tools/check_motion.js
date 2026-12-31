// CHROMIUM_PATH=/usr/bin/chromium node tools/check_motion.js
// No remote requests or real saves. Exercise the actual HTML, handlers and decoded images.
'use strict';
const {chromium} = require('playwright');
const path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const site = 'http://127.0.0.1/timber-empire/';

async function run(browser,admin) {
  const p = await browser.newPage({viewport:{width:1280,height:720},hasTouch:admin,
    deviceScaleFactor:admin?2:1,serviceWorkers:'block'});
  const issues=[];
  p.setDefaultTimeout(18000);
  p.on('pageerror',e=>issues.push(e.message));
  p.on('console',m=>{if (m.type()==='error') issues.push(m.text());});
  p.on('response',r=>{if (r.status()>=400) issues.push(r.status());});
  await p.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    const file=path.resolve(root,u.pathname.slice('/timber-empire/'.length)||'index.html');
    if (req.url().startsWith(site) && file.startsWith(root+path.sep)) return route.fulfill({path:file});
    const send=json=>route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
    if (u.pathname.startsWith('/auth/v1/')) {
      const user={id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Артель',role:admin?'admin':'tester'}};
      return send(u.pathname.endsWith('/user')?user:{access_token:'mock',refresh_token:'mock',user});
    }
    if (/^\/rest\/v1\/(game_saves|feedback_messages|feedback_reports)$/.test(u.pathname)) return send([]);
    issues.push('unexpected '+u.pathname); return route.abort();
  });
  const ready=async()=>{
    await p.waitForFunction(()=>window.TE?.game?.sel && !document.querySelector('#authOverlay'));
    await p.waitForSelector('#tvSkip');
    await p.click('#tvSkip');
  };
  const settled=()=>p.evaluate(async()=>{
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(quest.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished));
  });
  const check=async collapsed=>{
    await settled();
    const result=await p.evaluate(c=>{
      const r=qToggle.getBoundingClientRect(), b=questBody.getBoundingClientRect();
      return [
        qToggle.getAttribute('aria-expanded')===String(!c),
        questBody.inert===c,
        (getComputedStyle(questBody).visibility==='hidden')===c,
        qToggle.contains(document.elementFromPoint(r.left+16,r.top+24)),
        r.left>=0 && r.right>=innerWidth-360 && r.top>resbar.getBoundingClientRect().bottom && r.bottom<=innerHeight,
        c?b.left>=innerWidth:b.right<=innerWidth && b.bottom<=panel.getBoundingClientRect().top,
        qToggle.querySelectorAll('.ico img').length===2,
        !c || !document.getElementById('qDebug') || !qDebug.checkVisibility({visibilityProperty:true})
      ];
    },collapsed);
    assert(result.every(Boolean),JSON.stringify({size:p.viewportSize(),collapsed,result}));
  };
  try {
    await p.goto(site);await p.fill('#authLogin','Fixture');await p.fill('#authPass','fixture');
    await p.click('#authSubmit');await ready();
    assert.equal(await p.locator('#qDebug').count(),+admin);
    const first=await p.innerText('#qTitle');
    for (const [width,height] of [[1280,720],[1920,1080],[320,640],[390,844],[1024,700]]) {
      await p.setViewportSize({width,height});
      await p.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'});
      await check(false);
      if (admin) await p.tap('#qToggle'); else await p.click('#qToggle');
      await check(true);
      await p.focus('#qToggle');await p.keyboard.press('Tab');
      assert(!await p.evaluate(()=>questBody.contains(document.activeElement)));
      await p.focus('#qToggle');await p.keyboard.press('Space');
      await check(false);
      assert.equal(await p.innerText('#qTitle'),first);
    }
    await p.keyboard.press('Enter');await check(true);
    assert.equal(await p.evaluate(()=>TE.game.quests.i),0);
    await p.reload();await ready();await check(true);
    assert.equal(await p.evaluate(()=>TE.game.quests.i),0);
    if (!admin) {
      await p.evaluate(()=>TE.game.debugCompleteStep());
      assert.equal(await p.evaluate(()=>TE.game.quests.i),0);
    }
    await p.evaluate(()=>TE.game.actions.tryBuildAt('workers_hut',33,15));
    await p.waitForFunction(()=>TE.game.quests.i===1);
    await p.waitForSelector('#tvSkip');await p.click('#tvSkip');
    await check(true);await p.click('#qToggle');await check(false);
    assert.notEqual(await p.innerText('#qTitle'),first);
    if (admin) assert(await p.isVisible('#qDebug'));
    assert.deepEqual(issues,[]);
    console.log(admin?'Admin':'Player','toggle, Tab, Space, Enter, hidden progression and reload OK');
    if (admin) return;
    const wheels=await p.evaluate(()=>{
      const r=TE.game.r, b={type:'water_mill',def:TE.BUILDINGS.water_mill,x:35,y:20,w:2,h:3};
      const fresh=()=>({...b,prodWorking:true});
      const spin=hz=>{
        const obj=fresh();
        for(let n=0;n<=hz*5;n++)r.updateMillWheel(obj,n*1000/hz);
        return r._millWheels.get(obj);
      };
      const stats=[24,60,120].map(hz=>spin(hz).phase);
      const img=r.imgs.water_mill, atlas=r.imgs.mill_pitch;
      r.updateMillWheel(b,0);
      if(r.buildingSpriteRect(b).img!==img)throw Error('idle wheel');
      b.prodWorking=true;
      r.updateMillWheel(b,20);
      const m=r._millWheels.get(b), frames=new Set();
      for(let t=40;t<=2600;t+=20){r.updateMillWheel(b,t);frames.add(m.frame);}
      const before=m.phase;
      b.prodWorking=false;
      r.updateMillWheel(b,2640);
      if(!(m.speed>0&&m.speed<1&&m.phase!==before))throw Error('no coast');
      r.updateMillWheel(b,4100);const idle=m.phase;
      r.updateMillWheel(b,6500);
      if(m.speed!==0||m.phase!==idle)throw Error('idle spin');
      b.prodWorking=true;r.updateMillWheel(b,6550);
      if(!(m.speed>0&&m.speed<.3&&m.phase!==idle))throw Error('restart');
      if(m.sprite!==r.buildingSpriteRect(b).img)throw Error('picking surface');
      const c=document.createElement('canvas');c.width=c.height=img.width;
      const ctx=c.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(img,0,0);
      const still=ctx.getImageData(0,0,c.width,c.height).data;
      const moving=m.sprite.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let changed=0;
      for(let j=0;j<moving.length;j++)if(moving[j]!==still[j]){
        const x=(j>>2)%c.width, y=Math.floor((j>>2)/c.width);
        if(x<16||x>=216||y<212||y>=428)throw Error('moving structure');
        changed++;
      }
      ctx.clearRect(0,0,c.width,c.height);
      ctx.drawImage(atlas,m.frame%8*200,(m.frame>>3)*216,200,216,0,0,200,216);
      const sample=ctx.getImageData(0,0,200,216).data;
      for(let i=0;i<200*216;i++)if(sample[i*4+3]!==moving[((212+Math.floor(i/200))*488+16+i%200)*4+3])throw Error('baked alpha');
      return {stats,frames:frames.size,changed};
    });
    assert(Math.max(...wheels.stats)-Math.min(...wheels.stats)<1e-10);
    assert(wheels.changed>1000 && wheels.frames===32);
    console.log('Mill 24/60/120 Hz, alpha, idle, coast and restart OK',wheels);
    const coverage=await p.evaluate(()=>{
      const seen=new Set(), render=TE.game.r;
      const test=Object.create(render);
      const ctx=document.createElement('canvas').getContext('2d');
      test.ctx=ctx;
      let sprite, flipped, point;
      ctx.drawImage=(img,x,y)=>{
        if (!img.teKey?.startsWith('worker2_')) throw Error('unexpected overlay');
        if (sprite) throw Error('multiple worker frames');
        sprite=img.teKey; flipped=ctx.getTransform().a<0; point=[x,y];
        if (img.naturalWidth!==168 || img.naturalHeight!==192) throw Error(sprite);
        seen.add(sprite);
      };
      const sample=(row,state,role,carried,phase,time,expected)=>{
        sprite=null;
        const w={id:0,state,role,x:0,y:0,_px:0,_py:0,_walkPh:phase,dirRow:row,carryAmount:carried,chopUntil:720};
        test.drawWorkerV2(w,time,100,100);
        if (sprite!=='worker2_'+expected || flipped!==(row===0||row===3) || point[0]!==-42 || point[1]!==-83)
          throw Error(JSON.stringify({sprite,row,expected,flipped,point}));
      };
      const old=TE.WORKER_DIRS;
      try {
        for (const dirs of [true,false]) {
          TE.WORKER_DIRS=dirs;
          for(let row=0;row<4;row++) {
            const side=row<2?'front':'back', diag=row<2?'sw':'nw';
            for(let i=0;i<6;i++){
              const phase=(i+.5)/6;
              sample(row,'walk','woodcutter',0,phase*1.1,0,'walk_'+(dirs?diag:side)+'_'+i);
              sample(row,'walk','woodcutter',5,phase,0,'carry_'+(dirs?diag:side)+'_'+i);
              sample(row,'walk','forester',0,phase*1.1,0,'plant_'+diag+'_'+i);
            }
            sample(row,'idle','woodcutter',0,0,0,'idle_'+side);
            sample(row,'idle','woodcutter',1,0,0,'hold_'+side);
            for(const [i,t] of [0,90,220,300,360,530,615,685,760].entries())
              sample(row,'chop','woodcutter',0,0,t,'chop_'+side+'_'+[0,1,3,4,2,4,3,1,0][i]);
            for(const [i,t] of [0,180,360,540,720].entries())
              sample(row,'plant','forester',0,0,t,'plant_'+side+'_'+[0,1,2,1,0][i]);
          }
        }
      } finally { TE.WORKER_DIRS=old; }
      return seen.size;
    });
    assert.equal(coverage,80);
    console.log(coverage,'worker poses, pivots and mirrored directions OK');
    const stance=await p.evaluate(()=>{
      const r=TE.game.r;
      for (const ox of [-13,0,13]) for (const oy of [-6,0,6]) {
        const t={x:34,y:26,side:'south',obj:TE.OBJ.TREE,ox,oy};
        const base=r.toScreen(t.x+.5,t.y+.5);
        const ax={x:t.x+.92,y:t.y+.92,state:'chop',role:'woodcutter',target:t};
        const plant={...ax,state:'plant',role:'forester'};
        const a=r.workerScreen(ax),b=r.workerScreen(plant);
        if(a.facing!==2||b.facing!==3||a.x-b.x<46||Math.abs(a.x-36-base.x-ox)>2||
          Math.abs(b.x+10-base.x-ox)>4) return 'tool registration';
        for(const foot of [a,b]) if(Math.abs(foot.x-base.x)*.5+Math.abs(foot.y-base.y)>32) return 'off tile';
        const start=r.workerScreen({...ax,state:'walk',x:t.x+.5,y:t.y+.5,movePath:[ax],pathI:0});
        if(start.x!==base.x||start.y!==base.y) return 'approach';
        if(ax.x!==34.92 || ax.y!==26.92) return 'simulation';
      }
      return 'ok';
    });
    assert.equal(stance,'ok');
    console.log('Shared forest tile, blade contact, root placement and projected feet OK');
    // Click both silhouettes at the same underlying coordinate. Freeze
    // simulation so a legitimate change of job cannot race the pointer.
    const targets=await p.evaluate(()=>{
      const g=TE.game, r=g.r, t=g.map.at(35,25);
      g.stopLoop();g.setBuildMode(null);g.selectBuilding(null);g.setPanelCollapsed(true);
      t.obj=TE.OBJ.TREE;
      const a={id:71,x:35.92,y:25.92,state:'chop',role:'woodcutter',target:t};
      r.workers=[a,{...a,id:72,role:'forester',state:'plant',chopUntil:g.simClock()+630}];
      r.centerOn(35.5,25.5);r.cam.zoom=1.6;r.draw(g.simClock());
      return r.workers.map(w=>{
        const p=r.workerScreen(w);
        return [w.id,r.canvas.width/2+(p.x-r.cam.x)*r.cam.zoom,r.canvas.height/2+(p.y-32-r.cam.y)*r.cam.zoom];
      });
    });
    for (const [id,x,y] of targets) {
      await p.mouse.click(x,y);
      assert((await p.innerText('#toast')).includes('Рабочий №'+id));
    }
    console.log('Both workers at one forest target selectable');
    assert.deepEqual(issues,[]);
  } finally { await p.close(); }
}
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {await run(b,false);await run(b,true);} finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
