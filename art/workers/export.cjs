// Authoring only. Assemble the native sheets and derive cropped RGBA frames.
// Usage from project root: node art/workers/export.cjs <render directory>
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const sharp = require('sharp');
const digest = b => crypto.createHash('sha256').update(b).digest('hex');
sharp.concurrency(1);
const frame = {width:512,height:512,channels:4};
const sprite = {width:168,height:192,channels:4};
const sheet = {width:2048,height:2048,channels:4};
const crop = {left:32,top:0,width:448,height:512};
const ink = [47,22,14];
const png = {compressionLevel:9,adaptiveFiltering:true};
const source = process.argv[2];
const root = 'art/workers';
const manifest = {base:'a73363e249ad7f9f54a506e680e2920a425dc078',
  sheet:[2048,2048],cell:[512,512],crop:[32,0,448,512],
  runtime:[168,192],scale:0.5,anchor:[84,166],masters:[],frames:{}};

function* keys() {
  for (const action of ['walk','carry','plant','chop','idle','hold']) {
    for (const view of ['sw','nw','front','back']) {
      const diag = view==='sw' || view==='nw';
      const count = {walk:6,carry:6,plant:diag?6:3,chop:diag?0:5,idle:diag?0:1,hold:diag?0:1}[action];
      for (let f=0; f<count; f++)
        yield 'worker2_'+action+'_'+view+(count>1?'_'+f:'');
    }
  }
}

// An umber keyline on the outside of the *whole* posed mesh. It only uses
// samples from this cell, without borrowing colour from a neighbouring one.
function keyline(src) {
  const data = Buffer.from(src);
  const offsets = [], weights = [];
  for (let y=-3; y<=3; y++) for (let x=-3; x<=3; x++) {
    const r = Math.hypot(x,y);
    if (r>0 && r<3.3) { offsets.push((y*512+x)*4); weights.push(.92*Math.min(1,3.3-r)); }
  }
  for (let y=3; y<509; y++) for (let x=32; x<480; x++) {
    const i = 4*(y*512+x);
    if (src[i+3]===255) continue;
    let a = 0;
    for (let j=0; j<offsets.length; j++) {
      const sample = src[i+offsets[j]+3]*weights[j];
      if (sample>a) a=sample;
    }
    const extra = a*(1-src[i+3]/255);
    if (extra<=0) continue;
    const alpha = src[i+3]+extra;
    for (let c=0; c<3; c++) data[i+c]=Math.round((src[i+c]*src[i+3]+ink[c]*extra)/alpha);
    data[i+3]=Math.round(alpha);
  }
  return data;
}

function bounds(buf) {
  let l=168,t=192,r=0,b=0,opaque=false;
  for (let y=0; y<192; y++) for (let x=0;x<168;x++) {
    const a=buf[(y*168+x)*4+3];
    if (!a) continue;
    l=Math.min(l,x); r=Math.max(r,x);
    t=Math.min(t,y); b=Math.max(b,y);
    opaque ||= a===255;
  }
  assert(opaque && l>0 && r<167 && t>0 && b<191, 'Unsafe frame '+[l,t,r,b]);
  return [l,t,r,b];
}
async function runtime(buf) {
  const pixels=await sharp(keyline(buf),{raw:frame})
    .extract(crop).resize(sprite.width,sprite.height,{kernel:'lanczos3'}).raw().toBuffer();
  // Suppress the very faint secondary lobes of Lanczos at the transparent margin.
  for (let i=3; i<pixels.length; i+=4) if (pixels[i]<5) pixels.fill(0,i-3,i+1);
  return {bounds:bounds(pixels),png:await sharp(pixels,{raw:sprite}).png(png).toBuffer()};
}

async function exportArt() {
  const all = [...keys()];
  assert.equal(all.length,80);
  const pending=[];
  const samples = process.argv.slice(3);
  const out = samples.length ? path.join(source,'proof') : 'assets/characters';
  for (const key of samples.length?samples:all) {
    assert(all.includes(key));
    const i=all.indexOf(key);
    const action=key.split('_')[1];
    const input=path.join(source,key);
    const marks=JSON.parse(fs.readFileSync(input+'.json','utf8'));
    const {data,info}=await sharp(input+'.png').ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for (const dim of Object.keys(frame)) assert.equal(info[dim],frame[dim]);
    const {bounds,png:bytes}=await runtime(data);
    const filename=path.join(out,action,key+'.png');
    pending.push([filename,bytes]);
    manifest.frames[key]={sheet:1+Math.floor(i/16),cell:[i%4,Math.floor((i%16)/4)],
      path:filename,sha256:digest(bytes),bounds,...marks};
  }
  for (const [name,bytes] of pending) {
    fs.mkdirSync(path.dirname(name),{recursive:true});
    fs.writeFileSync(name,bytes);
  }
  console.log('Exported',pending.length,'RGBA frames,',pending.reduce((n,[,b])=>n+b.length,0),'bytes');
  if (samples.length) return;
  const masterDir=root+'/masters';
  fs.mkdirSync(masterDir,{recursive:true});
  for (let page=0;page<all.length/16;page++) {
    const pixels=Buffer.alloc(2048*2048*4);
    const file=masterDir+'/poses-'+(page+1)+'.png';
    for (let j=0;j<16;j++) {
      const raw=await sharp(path.join(source,all[page*16+j]+'.png')).ensureAlpha().raw().toBuffer();
      const offset=512*((j%4)+2048*Math.floor(j/4));
      for (let y=0;y<512;y++) raw.copy(pixels,4*(offset+y*2048),4*y*512,4*(y+1)*512);
    }
    const contents=await sharp(pixels,{raw:sheet}).png(png).toBuffer();
    fs.writeFileSync(file,contents);
    manifest.masters.push({path:file,bytes:contents.length,sha256:digest(contents)});
  }
  fs.writeFileSync(root+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');
  console.log('Assembled',manifest.masters.length,'native master sheets');
}

if (require.main===module) exportArt().catch(err=>{ console.error(err);process.exitCode=1; });
module.exports={keys,runtime,digest};
