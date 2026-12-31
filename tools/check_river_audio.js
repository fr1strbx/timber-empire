// Real-time /timber-empire/ entry, synthetic login and a sample-clock probe.
// CHROMIUM_PATH=/usr/bin/chromium node tools/check_river_audio.js [checkout]
// Optional RIVER_TRACE=/tmp/run.json stores levels only, never audio or saves.
'use strict';
const {chromium} = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const site = 'http://127.0.0.1/timber-empire/';

// Tapping before and after the real GainNode detects within-block drops that
// polling AudioParam.value on the main thread misses. The graph is unmodified.
const monitor = `
class RiverMeter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.blocks = [];
  }
  process([dry, wet]) {
    const x = dry[0], y = wet[0];
    if (!x?.length || !y?.length) return true;
    let energy = 0, mixed = 0, jump = 0;
    for (let i = 0; i < x.length; i++) {
      energy += x[i]*x[i];
      mixed += y[i]*y[i];
      if (Math.abs(x[i]) < 1e-5) continue;
      const level = y[i]/x[i];
      if (this.last != null) jump = Math.max(jump, Math.abs(level-this.last));
      this.last = level;
    }
    this.blocks.push([currentTime, energy, mixed, this.last, jump]);
    if (this.blocks.length === 40) {
      this.port.postMessage(this.blocks);
      this.blocks = [];
    }
    return true;
  }
}
registerProcessor('river-meter', RiverMeter);`;

async function run(browser) {
  const page = await browser.newPage({viewport:{width:1120,height:720},serviceWorkers:'block'});
  const errors = [];
  let downloads = 0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
  page.on('response',r=>{ if (!r.ok()) errors.push(r.status()); });
  await page.route('**/*',route=>{
    const req=route.request(), url=new URL(req.url());
    const file=path.resolve(root,url.pathname.slice('/timber-empire/'.length)||'index.html');
    if (req.url().startsWith(site) && file.startsWith(root+path.sep) && fs.existsSync(file)) {
      if (url.pathname.endsWith('/W1.mp3')) downloads++;
      return route.fulfill({path:file});
    }
    const mock=json=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
    if (url.pathname==='/auth/v1/token') return mock({access_token:'mock',refresh_token:'mock',
      user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}});
    if (/^\/rest\/v1\/(game_saves|feedback_reports|feedback_messages)$/.test(url.pathname)) return mock([]);
    errors.push('Unexpected request'); return route.abort();
  });
  await page.addInitScript(()=>{
    window.trace={contexts:0,loops:[],stops:0,ends:0,blocks:[],frames:[],targets:[]};
    window.AudioContext=class extends AudioContext {
      constructor() { super(); trace.contexts++; window.ac=this; trace.rate=this.sampleRate; }
      createBufferSource() {
        const s=super.createBufferSource();
        const start=s.start.bind(s), stop=s.stop.bind(s), connect=s.connect.bind(s);
        s.connect=(node,...args)=>{
          if (s.loop && Math.round(s.buffer.duration)===24) window.riverVolume ??= node;
          return connect(node,...args);
        };
        s.start=(...args)=>{
          if (s.loop) {
            trace.loops.push(s.buffer.duration);
            s.addEventListener('ended',()=>trace.ends++);
            if (Math.round(s.buffer.duration)===24) {
              window.riverSource=s; trace.seam=this.currentTime+s.buffer.duration;
            }
          }
          return start(...args);
        };
        s.stop=(...args)=>{ if (s.loop) trace.stops++; return stop(...args); };
        return s;
      }
    };
  });
  await page.goto(site);
  await page.fill('#authLogin','Fixture'); await page.fill('#authPass','dummy'); await page.click('#authSubmit');
  await page.waitForFunction(()=>window.TE?.game?.sel && window.riverSource && TE.audio.active(),null,{timeout:45000});
  await page.evaluate(async monitor=>{
    const g=TE.game, r=g.r;
    while (g.dialogState.open) g.advanceTorvaldDialog();
    g.setPanelCollapsed(true);
    const url=URL.createObjectURL(new Blob([monitor],{type:'text/javascript'}));
    await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    const meter=new AudioWorkletNode(ac,'river-meter',{numberOfInputs:2,numberOfOutputs:0});
    meter.port.onmessage=e=>trace.blocks.push(...e.data);
    riverSource.connect(meter,0,0); riverVolume.connect(meter,0,1);
    const scene=TE.audio.scene;
    TE.audio.scene=env=>{trace.targets.push([ac.currentTime,env.river]); scene(env);};
    const x=33,y=TE.riverY(x), edge=47.8;
    const stops=[
      [0,x,y,1.6],[1,x,y,1.6],[3,x,17,1.6],[3.8,x,17,1.6],[5.8,x,y,1.6],
      [6.5,x,y,1.6],[7,x,16,1.6],[7.32,x,y,1.6],[7.68,x,16,1.6],[8.16,x,y,1.6],
      [9,x,y,1.6],[10,x,y,.3],[11,x,y,.3],[12,x,y,1.6],[13,x,y,1.6],
      [14,x,11,1.6],[15,x,11,1.6],[16,x,y,1.6],[17,x,y,1.6],
      [19,edge,TE.riverY(edge),1.6],[20,edge,TE.riverY(edge),1.6],[21,x,y,1.6],[26,x,y,1.6]
    ];
    trace.start=ac.currentTime;
    function pan() {
      const t=ac.currentTime-trace.start, i=stops.findIndex(a=>a[0]>t);
      if (i<1) { trace.done=true; return; }
      const a=stops[i-1], b=stops[i], q=.5-.5*Math.cos(Math.PI*(t-a[0])/(b[0]-a[0]));
      const mix=j=>a[j]+q*(b[j]-a[j]);
      r.centerOn(mix(1),mix(2)); r.cam.zoom=g.zoom.target=mix(3);
      trace.frames.push([ac.currentTime,performance.now(),r.cam.x,r.cam.y,r.cam.zoom]);
      if (t>4.35 && !trace.hitch) {
        trace.hitch=t;
        const end=performance.now()+260;
        while (performance.now()<end) {} // intentional main-thread stall
      }
      if (t>17.25 && !trace.revealed) trace.revealed=g.fog.reveal([[9,5],[10,5],[11,5],[11,4]]);
      requestAnimationFrame(pan);
    }
    pan();
  },monitor);
  await page.waitForFunction(()=>trace.done,null,{timeout:55000});
  const result=await page.evaluate(()=>trace);
  if (process.env.RIVER_TRACE) {
    const file=path.resolve(process.env.RIVER_TRACE);
    assert(!file.startsWith(root+path.sep),'Keep traces outside the checkout');
    fs.writeFileSync(file,JSON.stringify(result),{flag:'wx'});
  }
  const {blocks,targets,start,seam,rate}=result;
  const during=(from,to)=>blocks.filter(b=>b[0]-start>=from && b[0]-start<to);
  const all=during(.6,25.6), jumps=all.filter(b=>b[4]>.001);
  const peak=Math.max(...all.map(b=>b[4]));
  const near=during(1,6), low=during(10.8,11), far=during(14.8,15);
  const wrap=during(seam-start-.08,seam-start+.08);
  console.log(browser.version(),{rate,downloads,loops:result.loops,stops:result.stops,
    quanta:all.length,targets:targets.length,peak,jumps:jumps.length,
    nearMinimum:Math.min(...near.map(b=>b[3])),wrapQuanta:wrap.length,reveals:result.revealed,errors});
  assert.deepEqual(errors,[]);
  assert.equal(downloads,1); assert.equal(result.contexts,1);
  assert.deepEqual(result.loops.map(Math.round).sort(),[24,28]);
  assert.equal(result.ends+result.stops,0);
  assert(result.revealed && result.hitch);
  assert(all.length>=Math.floor(rate*25/128)-1 && all.every(b=>b[1]>0),'Missing source audio');
  assert(wrap.length>30 && wrap.every(b=>b[2]>0 && b[3]>.37),'Silent loop seam');
  assert.equal(jumps.length,0,'Within-sample gain discontinuity');
  assert(near.length && near.every(b=>b[3]>.12 && b[3]<.381),'Audible bank lost or stacked');
  for (const bed of [far,low]) assert(bed.length && bed.every(b=>b[3]<.001),'Distant water');
  assert(during(19.5,20).some(b=>b[3]>.37),'Revealed river edge');
}

(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--disable-gpu','--disable-background-networking','--autoplay-policy=user-gesture-required']});
  try { await run(b); } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
