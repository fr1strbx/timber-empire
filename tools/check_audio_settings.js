// CHROMIUM_PATH=/usr/bin/chromium node tools/check_audio_settings.js
// Optional AUDIO_SETTINGS_SHOTS directory outside the checkout. No live HTTP.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const site = 'http://127.0.0.1/timber-empire/';
const shots = process.env.AUDIO_SETTINGS_SHOTS;
const defaults = {master:45, music:35, sfx:55, ambience:50, muted:false};

async function check(browser) {
  const page = await browser.newPage({hasTouch:true, serviceWorkers:'block'});
  const errors = [], audioFiles=[];
  page.on('request',r=>{if(r.url().includes('/assets/audio/'))audioFiles.push(r.url());});
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (!r.ok()) errors.push(r.status()); });
  await page.route('**/*', route => {
    const url = route.request().url();
    const file = path.resolve(root, new URL(url).pathname.slice('/timber-empire/'.length) || 'index.html');
    if (url.startsWith(site) && file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file});
    errors.push('Blocked or missing: '+new URL(url).pathname);
    return route.abort();
  });
  await page.addInitScript(() => {
    // Observe the native graph without replacing the mixer or the actual MP3s.
    window.audioTest={contexts:[],loops:[],shots:[]};
    const Native=AudioContext;
    window.AudioContext=class extends Native {
      constructor(...args) { super(...args);audioTest.contexts.push(this); }
      createStereoPanner(){
        const panner=super.createStereoPanner(), connect=panner.connect.bind(panner);
        panner.connect=(to,...args)=>{panner.downstream=to;return connect(to,...args);};
        return panner;
      }
      createBufferSource(){
        const node=super.createBufferSource(), start=node.start.bind(node), connect=node.connect.bind(node);
        let volume;
        node.connect=(to,...args)=>{volume=to;return connect(to,...args)};
        node.start=(...args)=>{
          const duration=node.buffer.duration;
          if(node.loop){
            const meter=this.createAnalyser();volume.connect(meter);
            audioTest.loops.push({duration,volume,meter});
          } else if(duration<2)audioTest.shots.push({duration,volume:volume.downstream||volume});
          return start(...args);
        };
        return node;
      }
    };
    const local = window.fetch.bind(window);
    window.fetch = async (resource, options) => {
      const url = new URL(resource.url || resource, location.href);
      if (url.origin === location.origin) return local(resource, options);
      if (url.pathname === '/auth/v1/token') return Response.json({access_token:'mock',refresh_token:'mock',
        user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}});
      if (/^\/rest\/v1\/(game_saves|feedback_messages|feedback_reports)$/.test(url.pathname)) return Response.json([]);
      console.error('Unexpected request: '+url.pathname);
      return Response.json({}, {status:403});
    };
  });
  const trigger = page.locator('#audioSettingsButton');
  const dialog = page.getByRole('dialog', {name:'Настройки звука'});
  const key = k => page.keyboard.press(k);
  const focus = () => page.evaluate(() => document.activeElement.id);
  const values = () => page.evaluate(() => TE.audio.values());
  const snapshot = async name => {
    if (shots) await page.screenshot({path:path.join(shots, 'audio-'+name+'.png')});
  };
  await page.goto(site);
  await page.fill('#authLogin', 'Fixture');
  await page.fill('#authPass', 'dummy');
  assert.equal(await trigger.count(), 0);
  assert.equal(audioFiles.length,0);
  await page.click('#authSubmit');
  await page.waitForFunction(() => window.TE?.game?.sel && !document.querySelector('#authOverlay'), null,{timeout:45000});
  await page.evaluate(() => TE.audio.mountSettings());
  assert.equal(await trigger.count(), 1);
  assert.deepEqual(await values(), defaults);

  // Retain the same tutorial line even when using Enter, Space and Escape.
  const line = () => page.evaluate(() => [TE.game.dialogState.open, TE.game.dialogState.lineIdx]);
  const guide = await line();
  assert(guide[0]);
  await trigger.focus();
  await key('Enter');
  await dialog.waitFor();
  assert.equal(await focus(), 'audio-master');
  await key('Shift+Tab');
  assert.equal(await focus(), 'audio-done');
  await key('Tab');
  assert.equal(await focus(), 'audio-master');
  for (const [i, label] of ['Общая громкость','Музыка','Звуки (SFX)','Окружение'].entries()) {
    const channel = Object.keys(defaults)[i];
    const slider = dialog.getByRole('slider', {name:label,exact:true});
    assert.equal(await focus(), 'audio-'+channel);
    for (const [button, expected] of [['ArrowRight', defaults[channel]+1], ['Home', 0], ['End', 100]]) {
      await key(button);
      assert.equal((await values())[channel], expected);
      assert.equal(await slider.getAttribute('aria-valuetext'), expected+'%');
    }
    await key('Tab');
  }
  assert.equal(await focus(), 'audio-muted');
  await key('Space');
  assert((await values()).muted);
  await key('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await focus(), 'audioSettingsButton');
  assert.deepEqual(await line(), guide);
  assert(await trigger.locator('small').isVisible());
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('te_audio_v1'))), await values());
  await trigger.click();
  await page.click('#audio-reset');
  assert.deepEqual(await values(), defaults);
  await page.evaluate(() => TE.audio.set('ambience', 31));
  assert.equal(await page.inputValue('#audio-ambience'), '31');
  await page.click('#audio-reset');
  await page.click('#audio-done');
  await page.click('#tvSkip');
  await page.click('button[data-id=workers_hut]');
  const state = () => page.evaluate(() => {
    const {state,zoom} = TE.game;
    return [state.buildMode, state.coins, state.logs, zoom.target];
  });
  const before = await state();
  assert.equal(before[0], 'workers_hut');
  await trigger.click();
  await page.focus('#audio-done');
  await key('-');
  await key('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await state(), before);
  await key('Escape');
  assert.equal((await state())[0], null);
  await page.evaluate(() => TE.game.setPanelCollapsed(true));

  for (const [width,height] of [[1280,720],[1024,700],[2560,1440],[390,844],[320,680],[720,350]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    const fit = await page.evaluate(() => {
      const bar = document.getElementById('resbar');
      const b = document.getElementById('audioSettingsButton').getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      const cards = [...bar.querySelectorAll('.res')].map(el => el.getBoundingClientRect());
      return cards.length === 7 && box.right <= b.left && b.right <= innerWidth &&
        cards.every(r => r.right <= box.right && r.left >= box.left) && bar.scrollWidth <= bar.clientWidth+1;
    });
    assert(fit, width+'px resource strip');
    if ([1280,390].includes(width)) await snapshot('entry-'+width);
    await trigger.tap();
    await dialog.waitFor();
    assert(await dialog.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        el.scrollWidth <= el.clientWidth+1 && el.scrollHeight <= el.clientHeight+1 &&
        [...el.querySelectorAll('button,input')].every(node => {
          const b = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
        });
    }), width+'px dialog bounds or hit targets');
    await snapshot(width);
    await page.locator('#audio-sfx').tap({position:{x:3,y:14}});
    assert.equal((await values()).sfx, 0);
    await page.locator('.audio-mute').tap();
    assert((await values()).muted);
    await page.locator('#audio-reset').tap();
    assert.deepEqual(await values(), defaults);
    await page.locator('#audio-done').tap();
    assert(!await dialog.isVisible());
    console.log(width+'x'+height+' HUD, touch and settings passed');
  }
  // Run the actual versioned bank on a disposable map.
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(() => {
    const g=TE.game, r=g.r;
    if (!TE.audio.active()) throw Error('Real audio graph did not start');
    const cue=TE.audio.cue, scene=TE.audio.scene;
    window.heard=[]; window.layers=[];
    TE.audio.cue=(...args)=>{const ok=cue(...args);if(ok)heard.push(args[0]);return ok;};
    TE.audio.scene=env=>{layers.push(env);scene(env);};
    g.quests.i=TE.QUESTS.length-1;
    Object.assign(g.state,{planks:20,beams:20,logs:20,coins:100});
    for(let x=29;x<=33;x++) TE.placeBuilding(g.map,'road',x,17);
    TE.placeBuilding(g.map,'road',33,18);g.state.dirtRoadCount=6;g.fog.recompute();
    r.centerOn(30,16);r.cam.zoom=g.zoom.target=1.6;g.setBuildMode('storage');
  });
  await trigger.click();
  await page.click('#audio-done');
  await page.waitForFunction(()=>TE.audio.active() && layers.some(e=>e.forest>0));
  await page.mouse.move(640,400);
  await page.waitForTimeout(350);
  await page.mouse.click(640,400);
  await page.waitForFunction(()=>heard.includes('build'));
  await page.waitForTimeout(500);
  await page.evaluate(()=>TE.game.actions.upgradeStorage());
  await page.waitForFunction(()=>heard.includes('upgrade'));
  const info=await page.evaluate(()=>{
    const g=TE.game, snap=JSON.stringify(g.snapshot());
    const water=g.map.tiles.find(t=>t.terrain===TE.TERRAIN.WATER && g.fog.get(t.x,t.y)===2);
    if(water) g.r.centerOn(water.x+.5,water.y+.5);
    return {calls:heard.slice(),level:g.state.storageLevel,inSave:/te_audio_v1|soundscape|audioSettings/.test(snap),water:!!water};
  });
  assert.equal(info.level,2);
  assert.equal(info.inSave,false);
  assert.deepEqual(info.calls,['build','upgrade']);
  assert(info.water);
  await page.waitForFunction(()=>layers.at(-1)?.river>.32);
  // Look at the decoded water signal *after* distance gain. The river
  // runs continuously as we move, including when its gain reaches zero.
  const look=async (x,y,z)=>{
    await page.evaluate(([x,y,z])=>{
      const g=TE.game;
      g.r.centerOn(x,y??TE.riverY(x));g.zoom.target=g.r.cam.zoom=z;
    },[x,y,z]);
    // River gain now follows the target exponentially (100 ms time constant).
    // Wait through the quiet tail and the analyser window before checking zero.
    await page.waitForTimeout(1400);
    return page.evaluate(()=>{
      const water=audioTest.loops.find(v=>Math.round(v.duration)===24);
      const pcm=new Float32Array(water.meter.fftSize);
      water.meter.getFloatTimeDomainData(pcm);
      return {gain:+water.volume.gain.value.toFixed(5),rms:+Math.sqrt(pcm.reduce((s,n)=>s+n*n,0)/pcm.length).toFixed(7)};
    });
  };
  const edge=await page.evaluate(()=>TE.riverY(33.5)+TE.RIVER_HALF);
  const at=await look(33.5,null,1.6), bank=await look(33.5,edge,1.6);
  const away=await look(30,13,1.6), low=await look(34,null,.3), normal=await look(34,null,1);
  const close=await look(34,null,1.6);
  console.log('River bus at channel, edge, distant, overview, 1x, close',at,bank,away,low,normal,close);
  for (const a of [at,bank,close]) assert(a.gain>=.37 && a.rms>.001);
  for (const a of [away,low]) assert(a.gain===0 && a.rms===0);
  assert(normal.gain<.11 && normal.gain>.01 && normal.rms<close.rms);
  assert.deepEqual(await page.evaluate(()=>heard.slice()),['build','upgrade']);
  assert.deepEqual(await page.evaluate(()=>[audioTest.contexts.length,audioTest.loops.length]),[1,2]);
  const sale=await page.evaluate(()=>{
    const g=TE.game, m=g.map;
    g.quests.i=TE.QUESTS.length;
    const loading=TE.placeBuilding(m,'loading',27,15);
    g.r.centerOn(28,16);
    for(let x=27;x<=28;x++) TE.placeBuilding(m,'road',x,17);
    g.fog.recompute();
    loading.problemCode=TE.Logistics.problemOf(m,g.state,loading,0).code;
    g.state.logs=30;
    const before=g.state.coins;
    g.actions.sellOrder('logs',10,15);
    const earned=g.state.coins-before;
    g.actions.sellOrder('logs',100,150);
    return {left:g.state.logs, earned, events:heard.slice()};
  });
  assert.equal(sale.left,20);
  assert(sale.earned>0);
  assert.deepEqual(sale.events,['build','upgrade','reward']);
  await page.waitForTimeout(400);
  assert(await page.evaluate(()=>{
    const g=TE.game;
    // A regular player cannot skip a quest. Complete the actual research
    // action instead, with the sale proceeds and fixture inventory.
    g.quests.i=TE.QUESTS.findIndex(q=>q.goal.type==='tech' && q.goal.id==='carpentry');
    const q=TE.QUESTS[g.quests.i];
    g.completeQuest();
    if (g.quests.done.includes(q.id) || heard.at(-1)==='quest') return false;
    g.actions.buyTech('carpentry');
    return heard.at(-1)==='quest' && g.state.techs.carpentry && g.quests.done.includes(q.id);
  }));
  console.log('Trade accounting, unsuccessful sale, quest feedback passed',sale);
  // Simulate contact frames with the live mixer and real map, without
  // handing synthetic workers to the actual economy, drawing or save code.
  const wood=await page.evaluate(async()=>{
    const g=TE.game,r=Object.create(g.r), scene=TE.soundscape;
    const a=audioTest.shots.length;
    const sample=async (n,x,z)=>{
      r.cam={zoom:z};r.centerOn(x,26.5);
      r.workers=Array.from({length:n},(_,id)=>({state:'chop',id,x:33.5,y:26.5}));
      const t=performance.now();
      scene.frame(r,350,t);scene.frame(r,365,t+15);
      await new Promise(resolve=>setTimeout(resolve,220));
    };
    await sample(1,33.5,1.6);
    const strike=audioTest.shots.at(-1);
    const near=strike.volume.gain.value;
    r.centerOn(13,26.5);TE.audio.updateSpatial();
    await new Promise(resolve=>setTimeout(resolve,120));
    const far=strike.volume.gain.value;
    await sample(20,13,1.6);
    await new Promise(resolve=>setTimeout(resolve,3600));
    await sample(20,33.5,1.6);
    return {near,far,total:audioTest.shots.length-a,workers:g.r.workers.length};
  });
  assert(wood.near>.5 && wood.far<.001 && wood.total===2);
  console.log('Live single and 20-worker probes, impact bus after camera pan',wood);
  await page.locator('#audioSettingsButton').click();
  await page.click('#audio-muted');
  await page.waitForFunction(()=>audioTest.contexts[0].state==='suspended');
  await page.click('#audio-muted');
  await page.waitForFunction(()=>audioTest.contexts[0].state==='running');
  await page.click('#audio-done');
  assert.deepEqual(await page.evaluate(()=>[audioTest.contexts.length,audioTest.loops.length]),[1,2]);
  await page.evaluate(()=>{TE.audio.set('music',12); TE.audio.set('muted',true);});
  await page.reload();
  await page.waitForFunction(()=>window.TE?.audio);
  assert.deepEqual(await values(),{...defaults,music:12,muted:true});
  assert.equal(await page.evaluate(()=>TE.audio.active()),false);
  console.log('Approved bank in actual map: build, storage upgrade, water and forest, separate preferences after reload', info);
  assert.equal(new Set(audioFiles).size,12);
  assert.equal(audioFiles.length,12);
  assert(audioFiles.every(url=>url.startsWith(site+'assets/audio/') && url.includes('.mp3?v=')));
  assert.deepEqual(errors, []);
  console.log('Login, keyboard, focus, tutorial, placement, preference updates and local paths passed');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.CHROMIUM,args:['--disable-gpu']});
  try { await check(browser); } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode=1;});
