// node tools/check_audio.js   (set CHROMIUM_PATH for a system Chromium)
// No app login, hosted resources, media files or backend. The only waveform is
// a generated test impulse repeated in memory inside the intercepted blank page.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {chromium} = require('playwright');
const script = fs.readFileSync(path.resolve(__dirname, '../js/audio.js'), 'utf8');
const defaults = {master:45, music:35, sfx:55, ambience:50, muted:false};
const key = 'te_audio_v1';

function fixture({storage = null, blocked, noAudio, reject} = {}) {
  const listeners = {}, timers = new Set(), contexts = [], sources = [], gains = [];
  const emit = (name, event = {}) => listeners[name](event);
  const add = (name, fn) => { listeners[name] = fn; };
  const node = () => ({connect(to){this.to=to;}, disconnect(){this.to=null;}});
  const param = () => ({value:0, cancelAndHoldAtTime(){}, cancelScheduledValues(){},
    setValueAtTime(value,at){this.value=value; this.at=at;},
    setTargetAtTime(value,start,tau){this.value=value; this.start=start; this.tau=tau;},
    linearRampToValueAtTime(value,end){this.value=value; this.end=end;}});
  class AudioBuffer {
    constructor(duration = 1) { this.duration=duration; this.numberOfChannels=1; }
  }
  class AudioContext {
    constructor() {
      contexts.push(this);
      this.state = reject ? 'suspended' : 'running';
      this.destination = {};
      this.currentTime = 0;
    }
    async suspend() { this.state='suspended'; }
    async resume() {
      if (reject) { reject=false; throw Error('blocked until next gesture'); }
      this.state='running';
    }
    createDynamicsCompressor() {
      return {...node(), threshold:param(), knee:param(), ratio:param(), attack:param(), release:param()};
    }
    createGain() {
      const gain={...node(), gain:param()};
      gains.push(gain);
      return gain;
    }
    createStereoPanner() { return {...node(), pan:param()}; }
    createBufferSource() {
      return {...node(), playbackRate:param(), start(at=0){this.at=at;sources.push(this);}, stop(){this.stopped=true;}};
    }
  }
  const env = {
    crypto:require('node:crypto').webcrypto,
    document:{hidden:false, hasFocus:()=>true, addEventListener:add},
    AudioBuffer, AudioContext:noAudio ? undefined : AudioContext, addEventListener:add,
    dispatchEvent(event){ this.changes.push({...event.detail}); }, changes:[],
    CustomEvent:class { constructor(name, init){assert.equal(name,'te-audio-change'); this.detail=init.detail;} },
    setTimeout(fn){timers.add(fn);return fn;}, clearTimeout(fn){timers.delete(fn);},
    localStorage:{
      getItem(k){assert.equal(k,key); if (blocked) throw Error(); return storage;},
      setItem(k,v){assert.equal(k,key); if (blocked) throw Error(); storage=v;}
    },
    Math:Object.assign(Object.create(Math), {random(){throw Error('game RNG');}})
  };
  env.window=env;
  vm.runInNewContext(script,env);
  const a = new AudioBuffer(), b = new AudioBuffer();
  const bank = {forest:a,river:a,music:[b],click:a,build:b,axe:[a,b],upgrade:b,deny:a,reward:b,quest:a};
  return {api:env.TE.audio, env, contexts, gains, sources, emit, bank, AudioBuffer,
    gesture:()=>emit('pointerdown',{isTrusted:true}), flush(){for(const fn of timers) fn();timers.clear();}};
}

async function deterministic() {
  const t=fixture({storage:'invalid'});
  const {api,bank,gesture,contexts,emit,gains,sources,env,flush}=t;
  assert.deepEqual({...api.values()},defaults);
  api.values().master=90;
  for (const k of ['__proto__','constructor','unknown']) api.set(k,5);
  api.set('master',NaN); api.set('muted','true'); api.set('sfx',Infinity);
  assert.equal(api.values().master,45);
  assert.equal(env.changes.length,0);
  api.set('sfx',123); api.set('music',-10); api.set('ambience',15.6);
  api.set('ambience',16); api.set('muted',true);
  assert.equal(env.changes.length,4);
  assert.deepEqual(JSON.parse(env.localStorage.getItem(key)),{...defaults,sfx:100,music:0,ambience:16,muted:true});
  api.reset(); assert.deepEqual(env.changes.at(-1),defaults);
  api.start(); api.install({click:'x',reward:new t.AudioBuffer(8)}); gesture();
  assert.equal(contexts.length,0);
  assert.equal(api.active(),false);
  api.install({music:bank.music}); api.start(); api.install(bank); api.install(bank); gesture();
  assert.equal(contexts.length,1);
  const ctx=contexts[0];
  assert.equal(api.active(),true);
  assert.equal(sources.length,3);
  assert.deepEqual(sources.map(s=>!!s.loop),[false,true,true]);
  assert.deepEqual(gains.slice(1,5).map(n=>n.gain.value),[.45,.35,.5,.55]);
  assert.equal(sources[0].at,3);
  assert.equal(gains[0].gain.at,3);
  assert.equal(gains[0].gain.end,4.2);
  assert.equal(sources[0].to.gain.value,.35);
  api.scene({river:2,forest:.23});
  assert.deepEqual(sources.map(s=>s.to.gain.value),[.35,.23,1]);
  assert.equal(sources[2].to.gain.tau,.1);
  assert.equal(sources[2].to.gain.end,undefined);
  assert.equal(sources[1].to.gain.end,.18);
  api.scene({river:-1,forest:NaN});
  assert.deepEqual(sources.map(s=>s.to.gain.value),[.35,.23,0]);
  for (const k of ['music','forest','__proto__','no']) assert.equal(api.cue(k),false);
  assert.equal(api.cue('axe',0),false);
  assert.equal(api.cue('axe',1,Infinity),false);
  assert.equal(api.cue('axe',2,-2),true);
  assert.equal(sources.at(-1).buffer,bank.axe[0]);
  assert.equal(sources.at(-1).to.pan.value,-1);
  assert.equal(sources.at(-1).to.to.gain.value,1);
  ctx.currentTime=.159; assert.equal(api.cue('axe'),false);
  ctx.currentTime=.17; assert.equal(api.cue('axe'),true);
  assert.equal(sources.at(-1).buffer,bank.axe[1]);
  ctx.currentTime=.35; assert.equal(api.cue('axe'),false);
  for (const k of ['click','build','reward','upgrade','quest','deny']) assert.equal(api.cue(k),true);
  ctx.currentTime=.8;
  for (let i=0;i<1000;i++) assert.equal(api.cue('click'),false);
  assert.equal(sources.length,11);
  sources[3].onended(); assert.equal(api.cue('click'),true);
  api.set('sfx',0); assert.equal(api.cue('build'),false);
  assert.ok(sources.slice(3).every(s=>!s.to));
  api.set('sfx',55);
  emit('blur'); assert.equal(api.active(),false);
  emit('focus'); flush(); assert.equal(ctx.state,'running');
  emit('blur'); flush(); assert.equal(ctx.state,'suspended');
  emit('focus'); await Promise.resolve();
  assert.equal(sources.length,12);
  env.document.hidden=true; emit('visibilitychange');
  for(let i=0;i<100;i++) assert.equal(api.cue('reward'),false);
  api.scene({river:.4}); emit('pagehide');
  env.document.hidden=false; emit('visibilitychange');
  assert.equal(api.active(),false);
  emit('pageshow'); await Promise.resolve();
  assert.equal(api.active(),true);
  assert.equal(sources[2].to.gain.value,.4);
  assert.equal(sources.length,12);
  api.set('muted',true); flush(); assert.equal(ctx.state,'suspended');
  emit('focus'); gesture(); assert.equal(api.active(),false);
  api.reset(); await Promise.resolve();
  assert.equal(api.active(),true);
  api.stop(); emit('pageshow'); gesture();
  assert.equal(api.active(),false);
  assert.ok(sources.slice(0,3).every(s=>s.stopped && !s.to));
  api.start(); await Promise.resolve();
  assert.equal(sources.length,15);
  api.install(null); assert.equal(api.active(),false);
  assert.ok(sources.slice(-3).every(s=>s.stopped && !s.to));
  const silent=fixture({blocked:true,noAudio:true});
  silent.api.set('master',42); silent.api.start(); silent.api.install(silent.bank); silent.gesture();
  assert.equal(silent.api.values().master,42);
  assert.equal(silent.api.active(),false);
  const muted=fixture();
  muted.api.set('music',0); muted.gesture(); muted.api.start();
  muted.api.install({music:muted.bank.music});
  assert.equal(muted.contexts.length,0);
  muted.api.set('music',23); assert.equal(muted.api.active(),true);
  muted.api.set('master',0); muted.flush(); assert.equal(muted.api.active(),false);
  const denied=fixture({reject:true});
  denied.gesture(); denied.api.install(denied.bank);
  assert.equal(denied.contexts.length,0);
  denied.api.start(); await Promise.resolve();
  assert.equal(denied.api.cue('quest'),false);
  denied.gesture(); await Promise.resolve();
  assert.equal(denied.sources.length,3);
  console.log('VM passed: preferences, autoplay denial, ramps, cooldowns, 8 voices, 2 per key, interruption, stop/restart.');
}

function rotation() {
  const t=fixture(), {api,env,bank,AudioBuffer,sources,contexts}=t;
  let seed=0x2a3d181f, calls=0;
  env.crypto={getRandomValues(a){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    a[0]=seed;calls++;return a;
  }};
  const tracks=[36,31,34].map(d=>new AudioBuffer(d));
  api.install({...bank, music:tracks});api.start();t.gesture();
  const orders=new Set(), gaps=new Set(), bins=[0,0,0,0,0,0];
  let prev=-1, ids='', start=sources[0].at;
  assert.equal(start,3);
  for (let n=0;n<3000;n++) {
    const source=n===0?sources[0]:sources.at(-1);
    const id=tracks.indexOf(source.buffer);
    assert(id>=0 && id!==prev && !source.loop);
    const times=calls;
    ids+=id;prev=id;
    if(ids.length===3) {
      assert.equal(new Set(ids).size,3);
      orders.add(ids);ids='';
    }
    const end=start+source.buffer.duration;
    contexts[0].currentTime=end+.08; // delayed main-thread delivery
    source.onended();
    assert(calls>times,'Fresh random gap required');
    const gap=sources.at(-1).at-end;
    assert(gap>=3 && gap<=6);
    gaps.add(gap);
    bins[Math.min(5,Math.floor((gap-3)*2))]++;
    start=sources.at(-1).at;
    if(n===3){
      const next=sources.at(-1);
      t.emit('blur'); t.flush(); t.emit('focus'); api.start();
      api.install({...bank, music:tracks});
      assert.equal(sources.at(-1),next,'resume in gap scheduled a duplicate');
    }
  }
  assert.equal(orders.size,6);
  assert.equal(gaps.size,3000);
  assert(bins.every(n=>n>380 && n<620));
  assert.equal(sources.filter(s=>s.loop).length,2);
  const stale=sources.at(-1).onended;
  api.stop();const count=sources.length;stale();assert.equal(sources.length,count);
  const x=fixture();x.api.install({music:new x.AudioBuffer(36)});x.gesture();x.api.start();x.sources[0].onended();
  x.api.set('music',60);assert.equal(x.sources.length,1,'no repeat if only one playable');
  console.log('Music / seeded 1000 bags, 6 orders, no adjacent repeats. Gap min/max, half-second bins:',
    Math.min(...gaps), Math.max(...gaps), bins);
}
rotation();

async function browserTest() {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--disable-background-networking','--autoplay-policy=user-gesture-required','--mute-audio']});
  try {
    const origin='http://127.0.0.1/timber-empire/';
    const errors=[];
    const context=await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*',route=>{
      if (route.request().url()===origin) return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Test</title>'});
      errors.push('Unexpected request'); return route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin);
    await page.evaluate(()=>{
      // Use the native browser graph. Observe nodes, starts and final PCM only.
      const Native=AudioContext;
      window.contexts=[];
      window.sources=[];
      window.AudioContext=class extends Native {
        constructor(){
          super();
          contexts.push(this);
          window.meter=this.createAnalyser();
          meter.connect(this.destination);
        }
        createDynamicsCompressor(){
          const node=super.createDynamicsCompressor();
          node.connect=()=>AudioNode.prototype.connect.call(node,meter);
          return node;
        }
        createBufferSource(){
          const node=super.createBufferSource();
          const start=node.start.bind(node);
          node.start=(...args)=>{sources.push(node); return start(...args);};
          return node;
        }
      };
      const pulse=new AudioBuffer({length:4800,sampleRate:48000,numberOfChannels:1});
      for (let n=100;n<4800;n+=200) pulse.getChannelData(0)[n]=.2;
      window.bank={music:pulse,river:pulse,forest:pulse,click:[pulse]};
      window.state=target=>new Promise((resolve,reject)=>{
        const ac=contexts[0];
        if(!ac) return reject(Error('No context'));
        const timer=setTimeout(()=>reject(Error('AudioContext failed to reach '+target)),3500);
        const check=()=>{
          if(ac.state!==target) return;
          ac.removeEventListener('statechange',check);
          clearTimeout(timer);
          resolve();
        };
        ac.addEventListener('statechange',check);
        check();
      });
    });
    await page.addScriptTag({content:script});
    assert.equal(await page.evaluate(()=>{
      TE.audio.install(bank); TE.audio.start();
      document.body.click();
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'A'}));
      return contexts.length;
    }),0);
    await page.mouse.click(10,10);
    const result=await page.evaluate(async()=>{
      await state('running');
      TE.audio.start(); TE.audio.install(bank);
      TE.audio.scene({river:.5,forest:.5});
      if (!TE.audio.cue('click')) throw Error('Missing real cue');
      const once=sources.at(-1);
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('One-shot did not end')),3000);
        once.addEventListener('ended',()=>{clearTimeout(timeout);resolve();},{once:true});
      });
      await new Promise(resolve=>setTimeout(resolve,4200));
      const pcm=new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(pcm);
      const peak=Math.max(...pcm.map(Math.abs));
      if(!TE.audio.cue('click')) throw Error('One-shot retained after cooldown');
      TE.audio.set('muted',true); await state('suspended');
      TE.audio.set('muted',false); await state('running');
      dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})); await state('suspended');
      if(TE.audio.cue('click')) throw Error('Frozen page played a cue');
      dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); await state('running');
      for(let i=0;i<10;i++) {
        dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
        dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      }
      await new Promise(resolve=>setTimeout(resolve,160));
      if(!TE.audio.active()) throw Error('Rapid transition lost focus');
      TE.audio.stop(); await state('suspended');
      TE.audio.set('music',27);
      return {peak,contexts:contexts.length,loops:sources.filter(s=>s.loop).length,shots:sources.filter(s=>!s.loop).length};
    });
    assert.ok(result.peak>0 && result.peak<1);
    assert.equal(result.contexts,1); assert.equal(result.loops,2); assert.equal(result.shots,3);
    const other=await context.newPage();
    other.on('pageerror',e=>errors.push(e.message));
    await other.goto(origin);
    await other.addScriptTag({content:script});
    assert.equal(await other.evaluate(()=>TE.audio.values().music),27);
    await page.evaluate(()=>{
      window.changed=new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('No settings sync')),3000);
        addEventListener('te-audio-change',e=>{clearTimeout(timeout);resolve(e.detail);},{once:true});
      });
    });
    await other.evaluate(()=>TE.audio.reset());
    assert.deepEqual(await page.evaluate(()=>changed),defaults);
    assert.deepEqual(errors,[]);
    console.log(browser.version(),'Web Audio passed',result,'settings synchronized across pages.');
  } finally {await browser.close();}
}
deterministic().then(browserTest).catch(e=>{console.error(e);process.exitCode=1;});
