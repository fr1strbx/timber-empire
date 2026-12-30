// node tools/check_soundscape.js — deterministic scene, no DOM or real audio required.
'use strict';
const assert=require('node:assert/strict'), vm=require('node:vm');
const code=require('node:fs').readFileSync(require('node:path').join(__dirname,'../js/soundscape.js'),'utf8');
const events={}, hits=[], scenes=[], pending=[], reduced={matches:false};
let active=true, open=2, wall=0;
const TE={OBJ:{TREE:1,RARE_TREE:2},TERRAIN:{WATER:4},audio:{
  active:()=>active,scene:l=>scenes.push(l),cue:(...a)=>{hits.push([wall,...a]);return true;}
}};
vm.runInNewContext(code,{window:{TE,matchMedia:()=>reduced},TE,document:{addEventListener:(key,fn)=>events[key]=fn},
  setTimeout:fn=>pending.push(fn),performance:{now:()=>wall}});
const w={x:22.5,y:22.5,state:'chop',id:0};
const r={cam:{zoom:1,x:0,y:1440},canvas:{width:1280,height:720},TW:128,TH:64,
  fog:{get:()=>open},map:{tiles:[{x:22,y:22,terrain:4},{x:21,y:22,obj:1}]},workers:[w],
  toScreen:(x,y)=>({x:(x-y)*64,y:(x+y)*32})};
const tick=(sim,now=sim)=>{wall=now;TE.soundscape.frame(r,sim,wall);};
const {reply}=TE.soundscape;
tick(0); tick(359);
assert.equal(hits.length,0);
assert(scenes[0].river>0 && scenes[0].forest>.21);
tick(360);
assert.deepEqual(hits.pop(),[360,'axe',.52,0]);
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
wall+=500;reply('quest');wall+=500;reply('reward');
assert.deepEqual(hits.map(h=>h[1]),['build','click','deny','quest','reward']);
open=1;reply('upgrade',r,{x:21,y:22,w:2,h:2});
assert.equal(hits.length,5);
console.log('Scene timing, gating, distance, preference, priority and read-only state OK');
