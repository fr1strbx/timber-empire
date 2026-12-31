// From the repository root after exporting the workers and mill. Requires sharp.
const fs = require('node:fs');
const sharp = require('sharp');
const {createHash} = require('node:crypto');
const inventory = 'assets/inventory.tsv';
const registry = 'assets_data.js';
const rows = fs.readFileSync(inventory,'utf8').trimEnd().split('\n').map(r=>r.split('\t'));
const byKey = new Map(rows.map(r=>[r[0],r]));
const js = fs.readFileSync(registry,'utf8');
const [assignment] = js.match(/window\.ASSET_DATA = [^;]+/);
const urls = JSON.parse(assignment.split(' = ')[1]);
const items = {};

async function register(key,path) {
  const file = fs.readFileSync(path);
  const sha256 = createHash('sha256').update(file).digest('hex');
  const {data,info:{width,height}} = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let min=255, max=0;
  for (let i=3;i<data.length;i+=4) { min=Math.min(min,data[i]); max=Math.max(max,data[i]); }
  if (min!==0 || max!==255) throw Error(key);
  const row = [key,1,path,file.length,sha256,width,height,file[25]===3?'P':'RGBA',min,max,'render'];
  const prev = byKey.get(key);
  if (prev) {
    if (prev[2]!==path || prev[10]!=='render') throw Error(key);
    prev.splice(0,prev.length,...row);
  } else rows.push(row);
  items[key]={path,bytes:file.length,sha256,size:[width,height],alpha:[min,max]};
  urls[key]=path+'?v='+sha256.slice(0,12);
}
(async()=>{
  await register('mill_pitch','assets/effects/mill_pitch.png');
  for (const [action,frames] of Object.entries({carry:6,chop:5,hold:1,idle:1,walk:6,plant:3})) {
    const dirs = ['carry','walk','plant'].includes(action)?['front','back','nw','sw']:['front','back'];
    for (const dir of dirs) {
      const count = ['nw','sw'].includes(dir)?6:frames;
      for (let i=0;i<count;i++) {
        const key='worker2_'+action+'_'+dir+(count===1?'':'_'+i);
        await register(key,'assets/characters/'+action+'/'+key+'.png');
      }
    }
  }
  fs.writeFileSync(inventory,rows.map(row=>row.join('\t')).join('\n')+'\n');
  fs.writeFileSync(registry,js.replace(assignment,'window.ASSET_DATA = '+JSON.stringify(urls,null,2)));
  fs.writeFileSync('art/motion-runtime.json',JSON.stringify(items,null,2)+'\n');
})();
