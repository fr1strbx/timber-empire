// Run after export, from the repository root. Tests both atlas packing and pose registration.
'use strict';
const fs = require('node:fs');
const sharp = require('sharp');
const assert = require('node:assert/strict');
const {keys, runtime, digest}=require('./export.cjs');
const m = require('./manifest.json');
const all=[...keys()];
const check=(condition,key)=>assert(condition,'Frame '+key);
const read=p=>fs.readFileSync(p);

async function main(){
  assert.deepEqual(Object.keys(m.frames),all);
  assert.deepEqual(m.runtime,[168,192]);
  assert.deepEqual(m.anchor,[84,166]);
  assert.equal(m.scale,.5);
  assert.equal(m.masters.length,5);
  let bytes=0, minMargin=Infinity, error=0;
  const hashes=new Set();
  for (const [page,item] of m.masters.entries()){
    const raw=read(item.path);
    assert.equal(item.sha256,digest(raw));
    const meta=await sharp(raw).metadata();
    assert.deepEqual([meta.width,meta.height,meta.hasAlpha],[2048,2048,true]);
    const pixels=await sharp(raw).raw().toBuffer();
    for (let j=0;j<16;j++){
      const key=all[page*16+j], row=m.frames[key];
      assert.equal(row.sheet,page+1);
      assert.deepEqual(row.cell,[j%4,Math.floor(j/4)]);
      const cell=Buffer.alloc(512*512*4);
      const offset=512*(row.cell[0]+2048*row.cell[1]);
      for (let y=0;y<512;y++){
        const p=4*(offset+y*2048);
        pixels.copy(cell,4*y*512,p,p+4*512);
      }
      const source=read(row.path);
      bytes+=source.length;
      check(digest(source)===row.sha256,key);
      check(!hashes.has(row.sha256),key);
      hashes.add(row.sha256);
      const {bounds,png}=await runtime(cell);
      assert.deepEqual(bounds,row.bounds,key);
      assert((await sharp(source).raw().toBuffer()).equals(await sharp(png).raw().toBuffer()),key);
      const [x,y,r,b]=bounds;
      minMargin=Math.min(minMargin,x,y,167-r,191-b);
      const [l,t,right,bottom]=row.extent;
      check(l>1 && t>1 && right<167 && bottom<191,key);
      check(Math.min(row.footL[2],row.footR[2])===0,key);
      if (key.includes('plant')) check(row.root && !row.edge && !row.load,key);
      else if (/carry|hold/.test(key)) check(row.load && !row.edge && !row.root,key);
      else check(row.edge && !row.load && !row.root,key);
    }
  }
  const ranges={walk:[0,0],carry:[0,0],plant:[0,0]};
  for(const kind of ['walk','carry','plant']) for(const view of ['sw','nw','front','back']){
    if(kind==='plant' && ['front','back'].includes(view)) continue;
    // A reversed frame would move the tool from one side of the head
    // to the other. Limit relative motion while allowing shoulder rotation.
    const rows = Array.from({length:6},(_,f)=>m.frames['worker2_'+kind+'_'+view+'_'+f]);
    const prop = {walk:'edge',carry:'load',plant:'root'}[kind];
    for (const i of [0,1]) {
      const p = rows.map(v=>v[prop][i]-v.crown[i]);
      const range = Math.max(...p)-Math.min(...p);
      ranges[kind][i]=Math.max(ranges[kind][i],Number(range.toFixed(3)));
      check(range<{walk:[6,3],carry:[3,2],plant:[4,2]}[kind][i],kind+'_'+view);
    }
    const cycle=kind==='carry'?1:1.1;
    const step=2*64*Math.SQRT2*cycle/6;
    for(const [name,phase] of [['footR',0],['footL',3]]){
      let pivot;
      for(let f=0;f<=2;f++){
        const key='worker2_'+kind+'_'+view+'_'+((f+phase)%6);
        const [x,y,z]=m.frames[key][name];
        check(z===0,key);
        const other=name==='footR'?'footL':'footR';
        check(m.frames[key][other][2]>0,key);
        if(f===0) pivot=y;
        error=Math.max(error,Math.abs(pivot-y-f*step));
        check(Math.abs(x)===10 && error<.002,key);
      }
    }
  }
  for(const view of ['front','back']){
    const ref=m.frames['worker2_chop_'+view+'_2'];
    for(let f=0;f<5;f++){
      const row=m.frames['worker2_chop_'+view+'_'+f];
      assert.deepEqual(row.footL,ref.footL);
      assert.deepEqual(row.footR,ref.footR);
    }
    assert.deepEqual(ref.edge.map(Math.round),[12,view==='front'?146:74]);
    const plant=[0,1,2].map(f=>m.frames['worker2_plant_'+view+'_'+f]);
    assert(plant[0].root[1]<plant[1].root[1] && plant[1].root[1]<plant[2].root[1]);
    for(const row of plant.slice(1)){
      assert.deepEqual(row.footL,plant[0].footL);
      assert.deepEqual(row.footR,plant[0].footR);
    }
  }
  console.log({frames:hashes.size,masters:m.masters.length,bytes,decoded:all.length*168*192*4,minMargin,stepErrorPx:error,relativePropRangesPx:ranges});
}
main().catch(e=>{console.error(e);process.exitCode=1;});
