// Real-time Chromium test from login through a complete bag and one boundary.
// Only local files and synthetic auth. Optional AUDIO_CAPTURE=/outside/repo/demo.webm
'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), site='http://127.0.0.1/timber-empire/';
const file=process.env.AUDIO_CAPTURE;
async function run(b) {
  const p=await b.newPage({viewport:{width:1024,height:700},serviceWorkers:'block'});
  const errors=[], requests=[];
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',r=>{if(!r.ok())errors.push(r.status());});
  await p.route('**/*',route=>{
    const url=route.request().url(), f=path.resolve(root,new URL(url).pathname.slice('/timber-empire/'.length)||'index.html');
    if(url.startsWith(site)&&f.startsWith(root+path.sep)&&fs.existsSync(f)){
      if(url.includes('/assets/audio/')) requests.push(url);
      return route.fulfill({path:f});
    }
    errors.push('External request or missing file'); return route.abort();
  });
  if(file) {
    if(path.resolve(file).startsWith(root+path.sep))throw Error('Keep recordings outside the checkout');
    fs.writeFileSync(file,'',{flag:'wx'});
    await p.exposeFunction('chunk',s=>fs.appendFileSync(file,Buffer.from(s,'base64')));
  }
  await p.addInitScript(capture=>{
    const local=fetch.bind(window);
    window.fetch=async(resource,options)=>{
      const u=new URL(resource.url||resource,location.href);
      if(u.origin===location.origin) return local(resource,options);
      if(u.pathname==='/auth/v1/token')return Response.json({access_token:'mock',refresh_token:'mock',
        user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}});
      if(/^\/rest\/v1\/(game_saves|feedback_messages|feedback_reports)$/.test(u.pathname))return Response.json([]);
      console.error('Unexpected endpoint');return Response.json({}, {status:403});
    };
    const native=AudioContext;
    window.logAudio={contexts:0,music:[],loops:[],fx:[],decoded:[],checks:[]};
    window.AudioContext=class extends native {
      constructor(...args) {
        super(...args); logAudio.contexts++;
        window.ac=this;
        window.output=this.createAnalyser();
        output.connect(this.destination);
        if(capture) {
          const dest=this.createMediaStreamDestination();output.connect(dest);
          const stream=document.getElementById('c').captureStream(12);
          stream.addTrack(dest.stream.getAudioTracks()[0]);
          const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus',videoBitsPerSecond:1300000,audioBitsPerSecond:160000});
          let pending=Promise.resolve();
          recorder.ondataavailable=e=>{
            pending=pending.then(async()=>{
              const a=new Uint8Array(await e.data.arrayBuffer());let s='';
              for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));
              await window.chunk(btoa(s));
            });
          };
          window.finishRecording=()=>new Promise(resolve=>{recorder.onstop=()=>resolve(pending);recorder.stop();});
          recorder.start(1000);
        }
      }
      async decodeAudioData(...args){
        const x=await super.decodeAudioData(...args);
        logAudio.decoded.push([x.duration,x.numberOfChannels,x.length*4*x.numberOfChannels]);
        return x;
      }
      createDynamicsCompressor(){
        const limiter=super.createDynamicsCompressor();
        limiter.connect=()=>AudioNode.prototype.connect.call(limiter,output);
        return limiter;
      }
      createBufferSource(){
        const node=super.createBufferSource(), start=node.start.bind(node);
        node.start=(when=0,...rest)=>{
          const time=Math.max(when,this.currentTime), duration=node.buffer.duration;
          const e={time,duration,scheduledAt:this.currentTime};
          if(node.loop) logAudio.loops.push(e);
          else if(duration>20){
            e.name=({36:'M1',31:'M2',34:'M3'})[Math.round(duration)];
            node.addEventListener('ended',()=>{e.ended=this.currentTime});
            logAudio.music.push(e);
          } else logAudio.fx.push(e);
          return start(when,...rest);
        };
        return node;
      }
    };
  },Boolean(file));
  await p.goto(site);
  assert.equal(requests.length,0);
  await p.fill('#authLogin','Fixture');await p.fill('#authPass','dummy');await p.click('#authSubmit');
  await p.waitForFunction(()=>window.TE?.game?.sel && logAudio.music.length && logAudio.loops.length===2,null,{timeout:35000});
  await p.evaluate(()=>{
    const g=TE.game,r=g.r;
    while(g.dialogState.open)g.advanceTorvaldDialog();
    g.setPanelCollapsed(true);
    const scene=TE.audio.scene;
    TE.audio.scene=x=>{window.levels=x;scene(x)};
    const data=new Float32Array(output.fftSize);
    window.probe=setInterval(()=>{
      output.getFloatTimeDomainData(data);
      const rms=Math.sqrt(data.reduce((s,n)=>s+n*n,0)/data.length);
      logAudio.checks.push({t:ac.currentTime,rms,...window.levels});
    },125);
    // Ease between the same camera positions throughout the three songs.
    const stops=[[0,32,18,.6],[4,32,18,.6],[10,32,TE.riverY(32),1.6],[18,32,TE.riverY(32),1.6],
      [23,31,15,1.6],[28,31,15,1.6],[32,33,27,1.35],[42,33,27,1.35],
      [48,32,TE.riverY(32),.3],[53,32,TE.riverY(32),.3],[60,32,TE.riverY(32),1.6],
      [82,32,TE.riverY(32),1.6],[90,32,15,1.12],[96,32,15,1.12],[101,33,24,1.45],[135,33,24,1.45]];
    function pan(){
      const t=ac.currentTime-logAudio.music[0].time,i=stops.findIndex(a=>a[0]>t);
      if(i===0)return requestAnimationFrame(pan);
      if(i<0)return;
      const a=stops[i-1],b=stops[i],q=.5-.5*Math.cos(Math.PI*(t-a[0])/(b[0]-a[0]));
      const mix=j=>a[j]+q*(b[j]-a[j]);
      r.centerOn(mix(1),mix(2));r.cam.zoom=g.zoom.target=mix(3);
      requestAnimationFrame(pan);
    }
    pan();
  });
  for(let n=1;n<=4;n++){
    await p.waitForFunction(n=>logAudio.music.length>=n&&ac.currentTime>=logAudio.music[n-1].time+.2,n,{timeout:52000});
    console.log('Started',await p.evaluate(n=>logAudio.music[n-1],n));
  }
  await p.waitForTimeout(4500);
  const log=await p.evaluate(async()=>{
    clearInterval(probe);
    if(window.finishRecording)await finishRecording();
    return logAudio;
  });
  if(file)fs.writeFileSync(file+'.json',JSON.stringify(log));
  const {music,checks,loops}=log;
  assert.equal(log.contexts,1);
  assert.equal(loops.length,2);
  assert.equal(music.length,4);
  assert.deepEqual(music.slice(0,3).map(e=>e.name).sort(),['M1','M2','M3']);
  const gaps=[];
  for(let i=1;i<music.length;i++){
    const a=music[i-1],z=music[i],end=a.time+a.duration, gap=z.time-end;
    assert(a.ended && a.ended<=z.time && a.name!==z.name);
    assert(gap>=3 && gap<=6);
    const bed=checks.filter(c=>c.t>end+.4&&c.t<z.time-.35);
    assert(bed.length>=5 && bed.every(c=>c.rms>0 && c.rms<.03));
    gaps.push({seconds:+gap.toFixed(4),ambientRmsDb:+(20*Math.log10(Math.max(...bed.map(c=>c.rms)))).toFixed(1)});
  }
  const level=(a,z)=>checks.filter(c=>c.t-music[0].time>a&&c.t-music[0].time<z).map(c=>c.river);
  const near=Math.min(...level(11,17)),far=Math.max(...level(24,27)),overview=Math.max(...level(49,52));
  console.log('Gaps and peak ambient RMS',gaps,'river near/far/overview',near,far,overview);
  assert(near>.36 && near<=.38 && far<.01 && overview<.005);
  assert.equal(requests.length,12);assert.equal(new Set(requests).size,12);
  assert.deepEqual(errors,[]);
  console.log(b.version(),'passed at real speed, normal production volume. HTTP and JS errors',errors);
}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu','--autoplay-policy=user-gesture-required']});try{await run(b)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
