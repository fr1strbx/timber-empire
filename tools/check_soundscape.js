// node tools/check_soundscape.js — deterministic scene, no DOM or real audio required.
'use strict';
const assert=require('node:assert/strict'), vm=require('node:vm');
const code=require('node:fs').readFileSync(require('node:path').join(__dirname,'../js/soundscape.js'),'utf8');
const events={}, hits=[], scenes=[], pending=[], reduced={matches:false};
let active=true, open=2, wall=0;
const TE={RIVER_HALF:1.9,OBJ:{TREE:1,RARE_TREE:2},TERRAIN:{WATER:4},audio:{
  updateSpatial(){}, active:()=>active,scene:l=>scenes.push(l),cue:(...a)=>{hits.push([wall,...a]);return true;}
}};
vm.runInNewContext(code,{window:{TE,matchMedia:()=>reduced},TE,document:{addEventListener:(key,fn)=>events[key]=fn},
  setTimeout:fn=>pending.push(fn),performance:{now:()=>wall}});
const w={x:22.5,y:22.5,state:'chop',id:0};
const r={cam:{zoom:1,x:0,y:1440},canvas:{width:1280,height:720},TW:128,TH:64,
  fog:{version:1,get:()=>open},river:Array.from({length:193},(_,i)=>({x:i/4,y:22.5})),map:{W:48,H:48,tiles:[{x:22,y:22,terrain:4},{x:21,y:22,obj:1}]},workers:[w],
  toScreen:(x,y)=>({x:(x-y)*64,y:(x+y)*32})};
let prior;
const tick=(sim,now=sim)=>{if(prior!==open)r.fog.version++;prior=open;wall=now;TE.soundscape.frame(r,sim,wall);};
const {reply}=TE.soundscape;
tick(0); tick(359);
assert.equal(hits.length,0);
assert(scenes[0].river>0 && scenes[0].forest>.21);
tick(360);
const [at,key,gain,pan,follow]=hits.pop();
assert(at===360 && key==='axe' && gain>.25 && gain<.52 && pan===0);
assert.equal(follow().level,gain); r.cam.x=900; assert.equal(follow(),null); r.cam.x=0;
tick(1120); tick(1880); tick(2640); // cooldown + discontinuities
assert.equal(hits.length,0);
for (const muted of ['inHut','insideUid','idle','hidden','hint','offscreen','background','reduce']) {
  const t=wall+3800;
  w.inHut=muted==='inHut';w.insideUid=muted==='insideUid'?1:null;
  w.state=muted==='idle'?'idle':'chop';
  open=muted==='hidden'?0:muted==='hint'?1:2;
  r.cam.x=muted==='offscreen'?2048:0;
  active=muted!=='background';reduced.matches=muted==='reduce';
  tick(350,t); tick(370,t+20);
  if(open<2 || r.cam.x) assert.equal(scenes.at(-1).river+scenes.at(-1).forest,0);
  assert.equal(hits.length,0,muted);
}
reduced.matches=false;
tick(380,wall+10);
assert.equal(hits.length,0);
r.map.tiles=Array.from({length:2304},(_,i)=>({x:i%48,y:Math.floor(i/48),terrain:i%5,obj:i%7}));
r.workers=Array.from({length:20},(_,id)=>({...w,id,x:22+id/20}));
const before=JSON.stringify(r);
const start=wall+3000, mark=performance.now();
for (let i=0;i<3600;i++)tick(i*1000/60,start+i*1000/60);
const elapsed=performance.now()-mark;
assert.equal(JSON.stringify(r),before);
assert(hits.length>15 && hits.length<=29);
for(let i=1;i<hits.length;i++)assert(hits[i][0]-hits[i-1][0]>=2100);
console.log('20 woodcutters / simulated 60s:',hits.length,'hits, CPU wall (ms/scene call)',(elapsed/3600).toFixed(4));
hits.length=0;
const click=()=>events.click({isTrusted:true,target:{closest:()=>({closest:()=>null})}});
reply('deny'); assert.equal(hits.length,0);
click();reply('build',r,{x:21,y:22,w:2,h:2});reply('quest');pending.shift()();
assert.deepEqual(hits.map(h=>h[1]),['build']);
wall+=500;click();pending.shift()();wall+=500;click();reply('deny');pending.shift()();
wall+=500;reply('quest');wall+=500;reply('reward',r,{x:22,y:22,w:1,h:1});
assert.deepEqual(hits.map(h=>h[1]),['build','click','deny','quest','reward']);
open=1;reply('upgrade',r,{x:21,y:22,w:2,h:2});
assert.equal(hits.length,5);
console.log('Scene timing, gating, distance, preference, priority and read-only state OK');

// Pan across both edges of a continuous open river strip, with a narrowed
// visibility mask. No river tile object is required and no cell sources stack.
open=2;
hits.length=0;
r.workers.length=0;
function aim(x,y,z) {
  Object.assign(r.cam,r.toScreen(x,y),{zoom:z});
  tick(600,wall+350);
  return scenes.at(-1);
}
const near=aim(22.5,22.5,1.6).river;
assert.equal(near,.38);
assert.equal(aim(22.5,22.5,.3).river,0);
assert(aim(22.5,22.5,.6).river<.001);
assert(aim(22.5,22.5,1).river<.12);
for(const x of [5.1,19.994,34.7,47.5]) {
  assert.equal(aim(x,22.5,1.6).river,near);
  for(const sign of [-1,1]){
    const bank=22.5+sign*TE.RIVER_HALF;
    const values=[0,.02,.5,1,2,3,4,7,11].map(d=>aim(x,bank+sign*d,1.6).river);
    assert.equal(values[0],near);
    assert(values[0]-values[1]<.0001);
    assert(values.every((value,i)=>i===0||value<=values[i-1]));
    assert.equal(values.at(-1),0);
  }
}
open=0;assert.equal(aim(21,22,1.6).river,0);
open=1;assert.equal(aim(21,22,1.6).river,0);
open=2;
r.fog.get=(x,y)=>x===23 && y===20?2:0; r.fog.version++;
assert.equal(aim(23.8,20.8,1.6).river,.38);
assert.equal(aim(7.8,22,1.6).river,0);
r.fog.get=()=>2;r.fog.version++;
assert.equal(hits.length,0);
const site={x:21,y:21,w:3,h:3};
for (const key of ['build','upgrade','reward']) {
  const levels=[];
  for(const [x,z] of [[22.5,1.6],[22.5,1],[22.5,.3],[25,1.6],[42,1.6]]) {
    aim(x,22.5,z);reply(key,r,site);
    levels.push(hits.pop()?.[2]||0);
  }
  assert(levels[0]>levels[1] && levels[1]>levels[2] && levels[2]<.02);
  assert(levels[0]>levels[3] && levels[3]>levels[4] && levels[4]===0);
}
const axe=[];
for(const [x,z] of [[22.5,1.6],[22.5,1],[22.5,.3],[25,1.6],[42,1.6]]) {
  r.workers=[{...w,state:'chop'}];aim(x,22.5,z);
  tick(350,wall+4000);tick(360,wall+10);axe.push(hits.pop()?.[2]||0);
}
assert(axe[0]>axe[1] && axe[1]>axe[2] && axe[2]<.02 && axe[3]<axe[0] && axe[4]===0);
console.log('River continuous strip, sliver, both banks, visibility, pan without retrigger passed. Axe near/normal/overview/side/offscreen:',axe);

// A moving camera must update the existing water voice between forest scans.
// One second at 100 Hz stresses the upper bound without relying on wall timers.
r.workers.length=0;
aim(22.5,22.5,1.6);
const startCount=scenes.length, startHits=hits.length;
for (let i=1;i<=100;i++) {
  Object.assign(r.cam,r.toScreen(22.5,22.5+i*.065));
  tick(600+i*10,wall+10);
}
const changes=scenes.slice(startCount);
const moving=changes.filter((s,i)=>!i||s.river!==changes[i-1].river);
const trees=changes.filter(s=>s.forest!==undefined);
assert(trees.length===11 && moving.length>15 && moving.length<=30);
assert(changes.every((s,i)=>!i||s.river<=changes[i-1].river));
assert.equal(hits.length,startHits);
console.log('Pan / 1 sec: river level changes, forest scans', moving.length,trees.length);
