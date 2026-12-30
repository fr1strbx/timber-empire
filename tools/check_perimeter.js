// Run with Node + Playwright. The login, saves and every asset request are local.
'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

async function perimeter(seed) {
  TE.game.stopLoop();
  const check=(ok,msg)=>{ if (!ok) throw Error(msg); };
  const cfg={...TE.CONFIG,seed}, map=TE.generateMap(cfg), fog=new TE.Fog(map,cfg);
  const c=document.createElement('canvas'), overlay=document.createElement('canvas');
  const g=overlay.getContext('2d',{willReadFrequently:true});
  const r=new TE.Renderer(c,map,fog,TE.game.r.imgs,cfg), env=r.env;
  const stats={seed,dpr:devicePixelRatio,frames:0,pixels:[0,0,0],clearRGB:0,bank:[],bay:[]};
  const {W,H}=map;
  const camera=(u,v,z,width,height)=>{
    c.width=overlay.width=width; c.height=overlay.height=height;
    r.centerOn(u,v); r.cam.zoom=z;
    g.setTransform(z,0,0,z,width/2-r.cam.x*z,height/2-r.cam.y*z);
  };
  const at=(a,x,y)=>a[y*W+x];
  const wait=async()=>{
    for(let i=0;i<700 && !env.ready;i++)await new Promise(done=>setTimeout(done,10));
    check(env.ready && !env.noWorker,'missing worker reply');
  };
  // Read the real render, then redraw at the same time with just the cloud
  // composite suppressed. The sealed backing, public water and all sprites
  // stay in BOTH frames. This comparison catches RGB as well as alpha.
  const sample=(now,rect,settled,compare=false)=>{
    r.draw(now);
    const {width:w,height:h}=c, z=r.cam.zoom, layer=r.fogLayer;
    const image=()=>r.ctx.getImageData(0,0,w,h).data;
    let scene,plain;
    if (compare) {
      scene=image();
      const draw=env.drawFog;
      try { env.drawFog=()=>{};r.draw(now);plain=image(); } finally { env.drawFog=draw; }
    }
    const fogPass=(only)=>{
      g.save();g.resetTransform();g.clearRect(0,0,w,h);g.restore();
      env.drawFog(g,now,layer,env.reveals,only);
      return g.getImageData(0,0,w,h).data;
    };
    const all=fogPass(false), clouds=fogPass(true);
    const eps=(.5/r.TW+.5/r.TH)/z+1e-6;
    let sum=0,count=0,peak=0;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
      const sx=((i+.5-w/2)/z+r.cam.x)/r.TW, sy=((j+.5-h/2)/z+r.cam.y)/r.TH;
      const u=sx+sy,v=sy-sx,x=Math.floor(u),y=Math.floor(v);
      if(x<0||x>=W||y<0||y>=H)continue;
      const k=y*W+x,p=(j*w+i)*4, s=layer.state[k];
      const isOld=s===2 && !env.reveals.some(e=>e.delta[k]);
      // Include internal boundaries between identically classified cells.
      const same=(a,b)=>{
        const l=Math.floor(a),t=Math.floor(b);
        if(l<0||l>=W||t<0||t>=H)return false;
        const n=t*W+l;
        return layer.state[n]===s && layer.mask[n]===layer.mask[k] &&
          (!isOld || !env.reveals.some(e=>e.delta[n]));
      };
      if(u-x<eps||v-y<eps||1+x-u<eps||1+y-v<eps) {
        if(!same(u-eps,v-eps)||!same(u+eps,v-eps)||!same(u-eps,v+eps)||!same(u+eps,v+eps))continue;
      }
      const a=all[p+3], d=clouds[p+3];
      if(s===0 && a!==255)throw Error('unsealed '+[x,y,now,a]);
      if(s===1 && (!a || a===255))throw Error('lost hint '+[x,y,now,a]);
      if(isOld && (a||d))throw Error('open alpha '+[x,y,now,a,d]);
      if(settled && layer.mask[k]===2 && (s===1 ? d!==10 : d!==0))
        throw Error('interior plume '+[x,y,s,d,now]);
      if(compare && (isOld || (settled && !s && layer.mask[k]===2))) {
        for(let q=p;q<p+3;q++)if(scene[q]!==plain[q])throw Error('scene mismatch '+[x,y,now,scene[q],plain[q]]);
        stats.clearRGB++;
      }
      stats.pixels[s]++;
      if(x>=rect[0] && x<rect[2] && y>=rect[1] && y<rect[3]){
        peak=Math.max(peak,d);sum+=d;count++;
      }
    }
    check(count>100,'missing target');
    stats.frames++;
    return [now,+(sum/count).toFixed(2),peak];
  };

  // The exit route reveals only the chunks traversed by the road. The
  // apparent plume is in a closed inlet between the road and river grants.
  for(const quest of TE.QUESTS)if(quest.reveal)fog.reveal(quest.reveal);
  const road=[];
  for(let x=35;x<=46;x++)road.push([x,11]);
  for(let y=1;y<11;y++)road.push([46,y]);
  fog.reveal(road.map(([x,y])=>fog.chunkOf(x,y)));
  for(const [x,y] of road)TE.placeBuilding(map,'stone_road',x,y);
  TE.placeBuilding(map,'stone_market',36,12);
  fog.recompute();
  const owner=[40,12,48,20], start=fog.state.slice(), owned=fog.owned.slice();
  const cells=stats.inlet=[0,0,0];
  for(let y=12;y<20;y++)for(let x=40;x<48;x++)cells[fog.get(x,y)]++;
  check(String(cells)==='45,19,0','incorrect state fixture '+cells);
  check(!TE.canPlaceBuilding(map,fog,'road',43,16).ok,'closed inlet became usable');
  for(const [a,b,z,w,h] of [[44.48,13.16,.5625,1050,804],[32,19,.3,1280,710],
    [42.4,18.9,1.6,843,533],[46.74,15.27,.85,613,437]]) {
    camera(a,b,z,w,h);
    const shot=sample(7000,owner,true,true);
    check(shot[2]<=10,'floating bank '+shot);
    stats.bank.push(shot);
  }
  const saved=r.fogLayer;
  fog.recompute();r.draw(7500);
  check(saved===r.fogLayer && start.every((v,i)=>v===fog.state[i]) &&
    owned.every((v,i)=>v===fog.owned[i]),'no-op changed world or caches');
  // A pending or replaced sky must not reintroduce clouds in a sheltered
  // pocket. Unlock the interior twice in quick succession, then reload.
  camera(43.9,16.02,.68,722,455);
  fog.reveal([[10,3],[10,4]]);
  sample(8000,owner,false);
  fog.reveal([[11,3],[11,4]]);
  sample(8150,owner,false);
  check(saved.sky.rim===r.fogLayer.sky.rim && saved.sky.front===r.fogLayer.sky.front &&
    r.fogLayer.sky.basis===r.fogLayer.state && env.reveals.every(e=>e.haze && !e.film),
    'unchanged optical boundary allocated a new cloud bank');
  for(const ms of [400,450,900,1350,1800,2200,2350]) {
    const s=sample(8000+ms,owner,ms>=2350);
    check(s[2]<24,'a sheltered opening spawned clouds '+s);
  }
  r.fogVer=-1;
  sample(11000,owner,true,true);
  // A disconnected neighbour is not a bay. Joining its far bank closes
  // a notch of still-hidden ground. Its opaque floor may never dissolve.
  map.buildings.length=0;
  for(const t of map.tiles) if(TE.isRoadObj(t.obj)||t.obj===TE.OBJ.BUILDING)t.obj=TE.OBJ.NONE;
  fog.owned.fill(0);fog.reveal([[3,3],[4,3],[5,3],[3,4],[9,4]]);
  camera(20,18,.68,760,470);r.fogVer=-1;r.draw(11700);
  check(!at(r.fogLayer.mask,24,16),'bridged disconnected islands');
  const bay=[16,16,24,20];
  stats.bay.push(sample(11999,bay,true));
  fog.reveal([[3,5],[4,5],[5,5]]);
  stats.bay.push(sample(12000,bay,false));
  check(at(r.fogLayer.mask,21,17)===2 && !fog.get(21,17),'missing sheltered bay');
  // At t=0 a rectangular film edge used to flash for one frame. The
  // padding should already be near transparent, even before the worker.
  const {c:film,g:filmCtx}=env.reveals[0].film;
  const border=filmCtx.getImageData(0,0,film.width,film.height).data;
  let rim=0;
  for(let y=0;y<film.height;y++) for(let x=0;x<film.width;x++) {
    if(!x || !y || x===film.width-1 || y===film.height-1)
      rim=Math.max(rim,border[4*(y*film.width+x)+3]);
  }
  check(rim<8,'visible film rectangle '+rim);
  // The edge of a cached water patch also spans dry land in this view.
  // It must restore the new grassy underpaint while the old sky is live.
  const visible=r.ctx;
  try {
    r.ctx=g;
    env.seal(g,r.fogLayer,true);
    env.paintChannel(12000,r.fogLayer);
  } finally {r.ctx=visible;}
  const plate=g.getImageData(0,0,c.width,c.height).data;
  let dry=0,samples=0;
  for(let y=17;y<19;y+=.03)for(let x=24.05;x<24.2;x+=.02){
    const p=r.toScreen(x,y);
    const i=Math.floor(c.width/2+(p.x-r.cam.x)*r.cam.zoom);
    const j=Math.floor(c.height/2+(p.y-r.cam.y)*r.cam.zoom);
    const k=4*(j*c.width+i);
    dry+=plate[k+1]-plate[k+2]; samples++;
  }
  stats.filmEdge=rim; stats.dryGreenMinusBlue=+(dry/samples).toFixed(2);
  check(dry/samples>45,'stale diagonal across dry land');
  await wait();
  for(let t=100;t<=2200;t+=100)stats.bay.push(sample(12000+t,bay,t===2200));
  check(stats.bay[0][1]>90 && stats.bay[1][1]>80 && stats.bay.at(-1)[2]===0,'lost retreat');
  check(stats.bay.slice(1).every((s,i)=>Math.abs(s[1]-stats.bay[i][1])<30),'abrupt retreat');
  // Force the fallback path, a closed hole, and the two opposite corners.
  env.painter?.terminate(); env.noWorker=true;
  fog.reveal([[5,4],[0,0],[11,11]]);
  camera(18,18,1,515,346);r.draw(15000);
  check(!fog.get(18,18) && at(r.fogLayer.mask,18,18)===2,'enclosed hole');
  for(const a of [1,47]) {
    camera(a,a,1.6,612,394);
    sample(18000,[a-1,a-1,a+1,a+1],true,true);
  }
  check(!env.reveals.length && stats.pixels.every(Boolean) && stats.clearRGB>100000,'incomplete coverage');
  return stats;
}

(async()=>{
  const root=path.resolve(__dirname,'..'), url='http://127.0.0.1/timber-empire/';
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--disable-gpu']});
  try {
    for(const [seed,deviceScaleFactor] of [[1337,1],[2371,2]]) {
      const page=await browser.newPage({deviceScaleFactor,serviceWorkers:'block'}), errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('response',res=>{if(!res.ok())errors.push(res.url());});
      page.on('requestfailed',req=>errors.push(req.url()));
      page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
      await page.route('**/*',route=>{
        const target=route.request().url();
        if(!target.startsWith(url))return route.abort();
        const file=path.resolve(root,new URL(target).pathname.slice('/timber-empire/'.length)||'index.html');
        return file.startsWith(root+path.sep) ? route.fulfill({path:file}) : route.abort();
      });
      await page.addInitScript(()=>{
        const frame=window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame=fn=>fn.name==='loop'?0:frame(fn);
        window.fetch=async target=>Response.json(target.includes('/auth/')
          ?{access_token:'mock',refresh_token:'mock',user:{id:'fixture',email:'fixture@example.invalid',app_metadata:{username:'Fixture'}}}
          :[]);
      });
      await page.goto(url);
      await page.fill('#authLogin','Fixture');await page.fill('#authPass','fake');
      await page.click('#authSubmit');await page.waitForFunction(()=>window.TE?.game?.sel);
      console.log(JSON.stringify(await page.evaluate(perimeter,seed)));
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
