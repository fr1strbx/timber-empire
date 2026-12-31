// Runs inside the isolated browser launched by check_environment.js.
// No account, cloud save or screenshot is an input to these fixtures.
module.exports = async function presentation(art) {
  const check=(ok, why)=>{ if (!ok) throw Error(why); };
  const {imgs}=TE.game.r;
  const canvas=(w,h)=>{
    const c=document.createElement('canvas'); c.width=w; c.height=h; return c;
  };
  const c=canvas(196,192), ctx=c.getContext('2d',{willReadFrequently:true});
  const map={buildings:[],bridge:{x:33,w:2,y0:19.1,y1:25.3},at:()=>null};
  const r=Object.assign(Object.create(TE.Renderer.prototype),{
    map,imgs,ctx,canvas:c,TW:128,TH:64,env:{},fog:{get:()=>2}
  });
  const stats={variants:0,front:0,rear:0,occluded:0,throughGap:0,frames:0,edges:[]};
  const walk=(x,y,row,logs)=>({x,y,state:'walk',role:'woodcutter',id:6,dirRow:row,carryAmount:+logs});
  const pose=(worker,z,draw)=>{
    const pos=r.toScreen(worker.x,worker.y);
    ctx.resetTransform(); ctx.clearRect(0,0,c.width,c.height);
    ctx.setTransform(z,0,0,z,98-pos.x*z,157-pos.y*z);
    r.workers=[{...worker}]; draw();
    return ctx.getImageData(0,0,c.width,c.height).data;
  };
  const amount=d=>{let a=0;for(let i=3;i<d.length;i+=4)a+=d[i];return a;};
  const raw=w=>pose(w,1.6,()=>r.drawWorkers(1200));
  const shown=w=>pose(w,1.6,()=>r.drawWorkersOccluded(1200));
  const test=(b,w,behind,z)=>{
    check(r.behindBuilding(w,b)===behind,'foot depth '+[b.type,w.x,w.y]);
    const a=pose(w,z,()=>r.drawWorkers(1200)), d=pose(w,z,()=>r.drawWorkersOccluded(1200));
    const whole=amount(a), part=amount(d);
    check(whole>0,'empty worker');
    if (!behind) {
      stats.front++;
      check(part===whole && d.every((v,i)=>v===a[i]),'front worker cut '+[b.type,w.x,w.y]);
      return;
    }
    stats.rear++;
    const rect=r.buildingSpriteRect(b);
    const wall=pose(w,z,()=>ctx.drawImage(rect.img,rect.x,rect.y,rect.w,rect.h));
    if(part<whole*.95)stats.occluded++;
    let removed=0, gaps=0, leak=0;
    for(let i=3;i<a.length;i+=4) {
      if(a[i]<245)continue;
      if(wall[i]>=253){removed++;if(d[i]>12)leak++;}
      if(!wall[i] && d[i]>244)gaps++;
    }
    // Separate raster targets may differ by one bilinear sample at an edge.
    check(leak<=Math.max(5,removed*.01),'rear occlusion '+[b.type,leak,removed]);
    if(removed>40 && gaps>40 && b.type==='storage')stats.throughGap++;
  };
  for (const [key,meta] of Object.entries(art)) {
    if(meta.aliasOf || meta.type==='forest')continue;
    const [w,h]=meta.logicalFootprint;
    const b={type:meta.type,x:12,y:8,w,h,def:TE.BUILDINGS[meta.type],level:meta.level,uid:10};
    const old=r.imgs;
    if(meta.status==='legacy flag') r.imgs={...imgs,[key]:imgs[key+'_old']};
    const rect=r.buildingSpriteRect(b);
    check(rect?.img.teKey===key,'wrong variant '+key);
    stats.variants++; map.buildings=[b];
    for(const z of [1,1.6])for(const f of [.17,.5,.83])for(const reverse of [false,true]){
      const dx=reverse?2:0, dy=reverse?3:1;
      for(const [x,y,row,rear] of [
        [w+.5,h*f,dy,false],[w*f,h+.5,dx,false],
        [-.5,h*f,dy,true],[w*f,-.5,dx,true],
        [w+.5,-.25,dy,false],[w+.25,-.5,dy,true],
        [-.25,h+.5,dx,false],[-.5,h+.25,dx,true]
      ])test(b,walk(b.x+x,b.y+y,row,reverse),rear,z);
    }
    r.imgs=old;
  }
  check(stats.occluded>100 && stats.throughGap>0,'unexercised building masks');
  const hut={type:'workers_hut',x:28,y:12,w:2,h:3,def:TE.BUILDINGS.workers_hut,uid:1};
  const shed={type:'storage',x:25,y:12,w:2,h:2,def:TE.BUILDINGS.storage,uid:2};
  map.buildings=[hut,shed];
  // A threshold is a ground decal. Roads, visibility and hit cells stay
  // authoritative. A missing link, rail or hint must never paint a trail.
  const approach=(cell,visibility)=>{
    const at=map.at, get=r.fog.get, draw=ctx.drawImage, keys=[];
    try {
      map.at=(x,y)=>x===30 && y===13 ? {x,y,obj:cell} : null;
      r.fog.get=()=>visibility;
      ctx.drawImage=image=>keys.push(image.teKey);
      r.drawLanding(hut);
    } finally {map.at=at; r.fog.get=get; ctx.drawImage=draw;}
    return keys.join();
  };
  check(approach(TE.OBJ.ROAD_STONE,2)==='road_stone_10','paved step');
  check(approach(TE.OBJ.ROAD_DIRT,2)==='road_dirt_10','dirt step');
  check(!approach(TE.OBJ.ROAD_DIRT,1) && !approach(TE.OBJ.ROAD_RAIL,2) &&
        !approach(TE.OBJ.ROAD_STONE,0) && !approach(TE.OBJ.TREE,2),'false approach');
  const near=walk(29.55,15.5,2,false);
  const face=r.buildingSpriteRect(hut);
  const alpha=pose(near,1.6,()=>ctx.drawImage(face.img,face.x,face.y,face.w,face.h));
  const direct=raw(near);
  check(direct.some((v,i)=>i%4===3 && v>245 && alpha[i]>245),'front-road fixture misses wall');
  check(amount(shown(near))===amount(direct),'missing foreground pose');
  for(const key of ['insideUid','inHut']){
    check(!amount(shown({...near,[key]:1})),key);
    check(amount(shown(near))===amount(direct),'exit pose');
  }
  // The second building is in front of the alley. A nearer one cannot
  // punch an extra hole in an already masked worker.
  const alley=walk(27.5,14.34,3,true), both=shown(alley);
  map.buildings=[hut];
  check(shown(alley).every((v,i)=>v===both[i]) && amount(both)<amount(raw(alley)),'alley order');
  map.buildings=[shed];
  for(let level=1;level<=4;level++){
    const b={...shed,level}, rect=r.buildingSpriteRect(b), v=rect.img;
    check(v.teKey==='storage_lvl'+level && r.buildingShadow(b)?.teKey===v.teKey+'_shadow','upgrade');
    const calls=[],draw=ctx.drawImage;
    ctx.drawImage=function(im,...coords){calls.push([im,...coords]);};
    try { r.drawGhostSilhouette(b,b.def);r.drawBuildingGround(b);r.drawBuilding(b); } finally {ctx.drawImage=draw;}
    const frame=[rect.x,rect.y,rect.w,rect.h], k=rect.w/488;
    // The open shed uses a separately registered contact shadow under its stone feet.
    const contact=level===1?[rect.x+14*k,rect.y+90*k,464*k,371*k]:frame;
    check(calls.length>=3 && calls[1][0]===r.buildingShadow(b) &&
      [frame,contact,frame].every((target,i)=>calls[i].slice(1).join()===target.join()),'ghost, shadow, art '+level);
    check(!r.spriteHit(rect,{x:rect.x+1,y:rect.y+1})&&
      r.spriteHit(rect,{x:rect.x+rect.w*.5,y:rect.y+rect.h*.4}),'pick '+level);
  }
  // Probe the actual open work bay, and all four logical approaches.
  const store=r.buildingSpriteRect(shed);
  for(const [u,v,solid] of [[.5,.72,true],[.232,.57,false],[.75,.56,false],[.502,.878,true]]){
    check(r.spriteHit(store,{x:store.x+u*store.w,y:store.y+v*store.h})===solid,'shed alpha '+[u,v]);
  }
  for(const [x,y] of [[27,13.45],[25.6,14],[24.97,13.4],[26,11.98]]){
    test(shed,walk(x,y,1,false),x<27 && y<14,1.6);
  }
  map.buildings=[];
  const oak={obj:TE.OBJ.RARE_TREE,x:11,y:12,ox:0,oy:0,variant:2};
  map.at=(x,y)=>x===11&&y===12?oak:null;
  const rearTree=walk(11.25,12.25,1,false),frontTree=walk(11.7,12.7,3,false);
  check(amount(shown(rearTree))<amount(raw(rearTree))&&amount(shown(frontTree))===amount(raw(frontTree)),'tree depth');
  map.at=()=>null;
  const bridge=TE.game.r;
  bridge.centerOn(34,22.5);bridge.cam.zoom=1;bridge.fog.owned.fill(1);bridge.fog.recompute();
  bridge.fogVer=-1;bridge.draw(5400);r.env.rail=bridge.env.rail;
  check(r.env.rail,'missing bridge rail');
  let rail=0;
  for(const x of [33.5,34.5])for(let y=19.5;y<=25.5;y+=.25)for(const row of [1,3]){
    const w=walk(x,y,row,row===3),fraction=amount(shown(w))/amount(raw(w));
    if(fraction<.998)rail++;
    check(fraction>.52 && fraction<=1.01,'rail clipped upper body');
  }
  check(rail,'rail untested'); stats.rail=rail;
  // Reproduce the enclosed five-cell notch left by a nursery's hint radius,
  // and the upstream frontier beside the rapids. A fully opaque but wrongly
  // coloured tile passes an alpha-only test. Compare the RGB plate as well.
  for (const seed of [1337,2371]) {
    const cfg={...TE.CONFIG,seed}, m=TE.generateMap(cfg), f=new TE.Fog(m,cfg);
    const surface=canvas(785,573), view=new TE.Renderer(surface,m,f,imgs,cfg);
    const g=view.ctx, env=view.env, W=surface.width,H=surface.height;
    const pixels=()=>g.getImageData(0,0,W,H).data;
    const plate=(time,colour,seal=true)=>{
      g.resetTransform();g.fillStyle=colour;g.fillRect(0,0,W,H);
      const {x,y,zoom:z}=view.cam;
      g.setTransform(z,0,0,z,W/2-z*x,H/2-z*y);
      if(seal){ env.seal(g,view.fogLayer);env.paintChannel(time,view.fogLayer); }
      else env.river(time);
      return pixels();
    };
    f.reveal([[6,3],[6,4],[6,5],[6,6],[5,4],[5,5],[5,7],[6,7],[4,5]]);
    TE.placeBuilding(m,'nursery',30,17);
    f.recompute();
    check(!f.get(28,22)&&!f.get(30,23)&&f.get(29,22)===1,'notch');
    const visits=[[29.17,22.92,1.6],[20.79,25.47,1.01],[26.3,23.9,.3]];
    for(const [a,b,z] of visits){
      view.centerOn(a,b);view.cam.zoom=z;view.draw(7800);
      const first=plate(7800,'#ff00ff'), other=plate(7800,'#00ff00'), ref=plate(7800,'#ff00ff',false);
      let n=0,total=0,worst=0,sealed=0;
      for(let j=0;j<H;j++)for(let i=0;i<W;i++){
        const x=(i+.5-W/2)/z,y=(j+.5-H/2)/z;
        const u=a+x/128+y/64,v=b+y/64-x/128;
        if(u<1||u>=47||v<1||v>=47)continue;
        const ix=Math.floor(u),iy=Math.floor(v),dx=u-ix,dy=v-iy;
        const d=Math.min(dx,dy,1-dx,1-dy)*57.243;
        if(d<1.1/z || f.get(ix,iy)!==0)continue;
        const p=(j*W+i)*4;
        for(let k=p;k<p+4;k++)if(first[k]!==other[k])throw Error('hidden RGB leak '+[u,v,z]);
        sealed++;
        if(Math.abs(TE.riverY(u)-v)>1.27)continue;
        const boundary=(dx<.12&&f.get(ix-1,iy))||(dx>.88&&f.get(ix+1,iy))||
          (dy<.12&&f.get(ix,iy-1))||(dy>.88&&f.get(ix,iy+1));
        if(!boundary)continue;
        for(let k=p;k<p+3;k++){
          const delta=Math.abs(first[k]-ref[k]);
          n++;total+=delta;worst=Math.max(worst,delta);
        }
      }
      check(n>200 && total/n<2 && worst<24,'misaligned water '+[seed,a,z,n,total/n,worst]);
      stats.edges.push({seed,z,sealed,n,mean:+(total/n).toFixed(3),worst});
    }
    view.centerOn(29.17,22.92);view.cam.zoom=1.6;
    const start=9000;
    check(f.reveal([[7,5]])===1,'opening');
    for(const dt of [0,250,500,750,1000,1500,2200,3000]){
      if(dt===250)for(let tries=0;!env.ready && tries<600;tries++)await new Promise(ok=>setTimeout(ok,10));
      view.draw(start+dt);
      const scene=pixels(), clean=plate(start+dt,'#ff00ff',false);
      let n=0,peak=0;
      for(let j=0;j<H;j++)for(let i=0;i<W;i++){
        const x=(i+.5-W/2)/1.6,y=(j+.5-H/2)/1.6;
        const u=29.17+x/128+y/64, v=22.92+y/64-x/128;
        if(u<28.05||u>30.1||v<22.04||v>23.96||Math.abs(TE.riverY(u)-v)>1.23)continue;
        const p=(j*W+i)*4;
        // Animated mist is pale. A shifted matte darkens the water or
        // carries the bank's greens into the middle of the channel.
        check(scene[p+1]-scene[p+2]<24,'grass transported into river');
        for(let k=p;k<p+3;k++){
          if(dt>=2200)peak=Math.max(peak,Math.abs(scene[k]-clean[k]));
          check(scene[k]>=clean[k]-6,'dark moving matte '+[dt,u,v,k%4,scene[k],clean[k]]);
        }
        n++;
      }
      check(n>3000 && peak<=1,'residue '+[seed,dt,n,peak]);
      stats.frames++;
    }
    check(!env.reveals.length && env.painter && !env.noWorker,'asynchronous finish');
    // Detect a pale, ruler-straight cut through the receding bank too.
    // Average along the projected x=24 edge so textured ripples cancel.
    if (seed===1337) {
      const z=1.01;
      view.centerOn(20.79,25.47);view.cam.zoom=z;
      f.reveal([[4,3],[4,4],[5,3]]);view.fogVer=-1;view.draw(12999);
      check(f.reveal([[5,6]])===1,'second bend');
      stats.bank=[];
      for(const dt of [0,250,500,750,1000,1500,2200,3000]){
        if(dt===250)for(let tries=0;!env.ready && tries<600;tries++)await new Promise(ok=>setTimeout(ok,10));
        view.draw(13000+dt);
        const scene=pixels();
        let jump=0;
        for(let offset=-34;offset<=4;offset++){
          let sum=0;
          for(let dx=93;dx<178;dx++){
            const x=Math.floor(W/2)+dx, y=Math.floor(H/2+64*z*(24-20.79)-dx/2+offset);
            const i=4*(y*W+x);
            sum+=scene[i]-scene[i+8*W];
          }
          jump=Math.max(jump,sum/85);
        }
        stats.bank.push([dt,+jump.toFixed(2)]);
        check(jump<14,'hard edge in retreat '+[dt,jump]);
      }
      check(!env.reveals.length && !view.fogLayer.draft && !view.fogLayer.verge,'stale reveal cache');
    }
    env.painter.terminate();
    view.groundLayer.width=0;
  }
  return stats;
};
