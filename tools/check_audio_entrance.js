// Sample the actual master, entrance and compressor without replacing the destination.
// CHROMIUM_PATH=/usr/bin/chromium node tools/check_audio_entrance.js
'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),site='http://127.0.0.1/timber-empire/';
const meter=`
class Meter extends AudioWorkletProcessor {
  process([input,fade,out]) {
    if(currentTime>=7)return false;
    const channel=out[0]||new Float32Array(128);
    let level=null, maxDiff=0;
    if(input[0]&&fade[0])for(let i=0;i<input[0].length;i++) {
      if(Math.abs(input[0][i])<.00001)continue;
      level=fade[0][i]/input[0][i];
      if(this.prev!==undefined)maxDiff=Math.max(maxDiff,Math.abs(this.prev-level));
      this.prev=level;
    }
    this.port.postMessage([currentFrame,channel,level,maxDiff]);
    return true;
  }
}
registerProcessor('entrance-meter',Meter);`;
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:false,args:['--ozone-platform=headless','--disable-gpu','--autoplay-policy=user-gesture-required']});
  try {
    const ctx=await browser.newContext({viewport:{width:1024,height:700},serviceWorkers:'block'});
    const p=await ctx.newPage(),errors=[];
    // Let Chromium apply real tab focus rather than Playwright's permanent focus.
    const cdp=await p.context().newCDPSession(p);
    await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await p.route('**/*',r=>{
      const url=r.request().url(),file=path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
      if(url.startsWith(site)&&file.startsWith(root+path.sep))return r.fulfill({path:file});
      errors.push('unexpected request');return r.abort();
    });
    await p.addInitScript(require('./fixture_cloud'));
    await p.addInitScript(code=>{
      window.trace={contexts:0,tracks:[],loops:0,curve:[],maxDiff:0};
      window.AudioContext=class extends AudioContext {
        constructor(){
          super();window.ac=this;trace.contexts++;this.gains=[];
          const u=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
          this.audioWorklet.addModule(u).then(()=>{
            URL.revokeObjectURL(u);
            const node=new AudioWorkletNode(this,'entrance-meter',{numberOfInputs:3,numberOfOutputs:0});
            window.pcm=new Float32Array(this.sampleRate*8);
            node.port.onmessage=({data:[frame,x,gain,diff]})=>{
              trace.firstBlock??=frame/this.sampleRate;
              pcm.set(x,frame);
              if(gain!==null)trace.curve.push([frame/this.sampleRate,gain]);
              trace.maxDiff=Math.max(trace.maxDiff,diff);
              trace.end=frame/this.sampleRate;
            };
            this.gains[1].connect(node,0,0);this.gains[0].connect(node,0,1);this.output.connect(node,0,2);
          });
        }
        createDynamicsCompressor(){return this.output=super.createDynamicsCompressor();}
        createGain(){const gain=super.createGain();this.gains.push(gain);return gain;}
        createBufferSource(){
          const src=super.createBufferSource(),start=src.start.bind(src);
          src.start=(time=0,...args)=>{
            if(src.loop)trace.loops++;
            else if(src.buffer.duration>20)trace.tracks.push(time);
            return start(time,...args);
          };
          return src;
        }
      };
    },meter);
    await p.goto(site);
    await p.fill('#authLogin','Fixture');await p.fill('#authPass','dummy');await p.click('#authSubmit');
    for(const reload of [false,true]){
      if(reload)await p.reload();
      await p.waitForFunction(()=>window.TE?.game?.sel&&!document.querySelector('#authOverlay'),null,{timeout:45000});
      if(reload){
        await p.waitForTimeout(3250);
        assert.equal(await p.evaluate(()=>trace.contexts),0,'audio before gesture');
        await p.keyboard.press('Shift');
      }
      await p.waitForFunction(()=>window.ac?.state==='running'&&trace.tracks.length);
      await p.evaluate(()=>{TE.audio.start();TE.audio.start();});
      if(reload){
        await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:false});
        await p.evaluate(()=>{window.focusEvents=[];for(const e of ["blur","focus","visibilitychange"])window.addEventListener(e,()=>focusEvents.push([e,document.hidden,document.hasFocus()]));});
        const tab=await p.context().newPage();
        await tab.bringToFront();
        await tab.waitForTimeout(400);console.log("background",await p.evaluate(()=>[document.hidden,document.hasFocus(),ac.state,focusEvents]));
        await p.waitForFunction(()=>!document.hasFocus()&&ac.state==='suspended',null,{polling:50,timeout:4000});
        await p.waitForTimeout(350);
        await p.bringToFront();
        await p.waitForFunction(()=>document.hasFocus()&&ac.state==='running');
        await tab.close();
        await p.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
        await p.waitForFunction(()=>ac.state==='suspended');
        const at=await p.evaluate(()=>ac.currentTime);
        await p.waitForTimeout(650);
        assert.equal(await p.evaluate(()=>ac.currentTime),at);
        await p.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
      }
      await p.waitForFunction(()=>trace.end>=6.5);
      const data=await p.evaluate(()=>{
        const {curve,...result}=trace, rate=ac.sampleRate;
        result.rate=rate;
        result.first=pcm.findIndex(x=>Math.abs(x)>1/32768)/rate;
        result.peak=pcm.reduce((a,b)=>Math.max(a,Math.abs(b)),0);
        result.gains=[-.1,.3,.6,.9,1.2].map(t=>curve.find(([sec])=>sec>=t+trace.tracks[0])?.[1]);
        return result;
      });
      console.log({reload,...data});
      assert(data.firstBlock<2.9 && data.first>=3 && data.first<3.35);
      assert.equal(data.contexts,1);assert.equal(data.loops,2);
      assert.equal(data.tracks.length,1);assert(Math.abs(data.tracks[0]-3)<.1);
      assert(data.maxDiff<.002 && data.peak>0 && data.peak<1);
      for(const [i,v] of [0,.15625,.5,.84375,1].entries())assert(Math.abs(data.gains[i]-v)<.05,'gain '+i);
      if(!reload && process.env.TE_MIX_PCM){
        const bytes=await p.evaluate(()=>{
          const a=new Uint8Array(pcm.buffer);let s='';
          for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));
          return btoa(s);
        });
        fs.writeFileSync(process.env.TE_MIX_PCM,Buffer.from(bytes,'base64'));
      }
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
