// Same painter and original sprite seeds as the synchronous first frame.
// Every request is a snapshot. Late replies cannot overwrite newer masks.
self.TE = {};
importScripts('rng.js?v=20261207-e2p2', 'environment.js?v=world-cohesion-v4');
// Pack large transparent caches in horizontal runs at their original scale.
// Only worker-generated pixels are scanned, once per rebuild. Two texels of
// overlap provide the neighbouring bilinear samples at a device-pixel seam.
function pack(c) {
  const {width:w,height:h}=c, flat=()=>({c:c.transferToImageBitmap()});
  if (w*h<1900000) return flat();
  const pixels=new Uint32Array(c.getContext('2d').getImageData(0,0,w,h).data.buffer);
  const runs=[], step=80, gutter=2;
  let u=0, v=0;
  for(let y=0; y<h; y+=step) {
    const height=Math.min(step,h-y);
    let first=-1;
    for(let x=0; x<w+step; x+=step) {
      let used=false;
      const end=Math.min(x+step,w);
      for(let j=y; !used && j<y+height; j++) {
        for(let i=x; i<end; i++) if(pixels[j*w+i]) { used=true; break; }
      }
      if(used && first<0) first=x;
      if(!used && first>=0) {
        const width=Math.min(w,x)-first;
        if(u && u+width+2*gutter>w+2*gutter) { u=0; v+=step+2*gutter; }
        runs.push({x:first,y,w:width,h:height,u:u+gutter,v:v+gutter});
        u+=width+2*gutter;
        first=-1;
      }
    }
  }
  if (v+step+2*gutter>h*.88) return flat();
  const atlas=new OffscreenCanvas(w+2*gutter,v+step+2*gutter), g=atlas.getContext('2d');
  for(const r of runs) g.drawImage(c,r.x-gutter,r.y-gutter,r.w+4,r.h+4,r.u-gutter,r.v-gutter,r.w+4,r.h+4);
  return {c:atlas.transferToImageBitmap(),runs};
}

let painter;
self.onmessage = ({data}) => {
  if (data.imgs) {
    const {W,H,TW,TH,DEPTH,imgs,river,half} = data;
    const tiles = Array.from({length:W*H},(_,i)=>({x:i%W, y:Math.floor(i/W)}));
    const map = {W,H,tiles,at:(x,y)=>x>=0 && y>=0 && x<W && y<H};
    TE.RIVER_HALF = half;
    TE.riverY = x=>river[Math.round((x+4)*TW)];
    painter = Object.create(TE.Environment.prototype);
    painter.surface = (w,h)=>new OffscreenCanvas(w,h);
    painter.r = {map,imgs,TW,TH,DEPTH,toScreen:(x,y)=>({x:(x-y)*TW/2,y:(x+y)*TH/2})};
    painter.clouds = Array.from({length:11},(_,i)=>painter.makePuff(i+1));
    painter.strips = new Map();
    painter.axis = data.axis;
    for (const x of data.warm) {
      const strip = painter.bed(x,Math.min(x+8,W));
      strip.c = strip.c.transferToImageBitmap();
      self.postMessage({x,strip}, [strip.c]);
      painter.strips.clear();
    }
    imgs.bank_light?.close(); imgs.bank_dark?.close();
    return;
  }
  const {id,state} = data, {map} = painter.r;
  painter.r.fog = {state,get:(x,y)=>state[y*map.W+x]};
  const sky = painter.paintFog(painter.outline(2),painter.outline(1));
  for (const layer of [sky.rim,sky.back,sky.front]) Object.assign(layer,pack(layer.c));
  self.postMessage({id,sky}, [sky.rim.c,sky.back.c,sky.front.c]);
};
