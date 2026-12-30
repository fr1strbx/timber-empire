// Offline atlas separation. All artwork comes from native, transparent PNGs.
// Group disconnected pieces by their individual centres before trimming.
const sharp = require('sharp'), fs = require('node:fs'), crypto = require('node:crypto');
const {floor,min,max} = Math;
const names = [
 'coins logs beams planks stone chips coal iron paper sleepers steam workers sapling wheel storage hammer',
 'book scales flag scroll axe saw shovel wagon road paving house spruce rapids gem market crown',
 'close check plus minus chevron_down chevron_up chevron_right skip warning info lock star arrow_up move bolt expand',
 'home door user shield login logout key trash cloud cloudOk cloudSync cloudOff refresh spin reset clock',
 'message chat send clip file box inbox chart mouse kbd target workerMarker crest medal ribbon compass'
];
const hash = buf => crypto.createHash('sha256').update(buf).digest('hex');
const root = 'art/guild/icons/';
async function page(index) {
  const source = root+'sheet-'+(index+1)+'.png', original = fs.readFileSync(source);
  const {data,info:{width:w,height:h}} = await sharp(original).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const marks = new Int32Array(w*h), queue = new Int32Array(w*h);
  const slots = Array.from({length:16},()=>[]);
  let id=0;
  for(let i=0;i<w*h;i++) {
    if(marks[i] || data[4*i+3]<18) continue;
    let n=0,r=1,x0=w,x1=0,y0=h,y1=0;
    queue[0]=i; marks[i]=++id;
    while(n<r) {
      const j=queue[n++], x=j%w, y=floor(j/w);
      x0=min(x0,x); x1=max(x1,x); y0=min(y0,y); y1=max(y1,y);
      for(const k of [j-1,j+1,j+w,j-w]) {
        if(k<0 || k>=w*h || marks[k] || data[4*k+3]<18 || Math.abs(k%w-x)>1) continue;
        marks[k]=id; queue[r++]=k;
      }
    }
    if(n>max(9,w*h*.000035)) slots[floor((y0+y1)*2/h)*4+floor((x0+x1)*2/w)].push({x0,x1,y0,y1,n,id});
  }
  const icons={};
  for(let j=0;j<16;j++) {
    const key=names[index].split(' ')[j], items=slots[j];
    if(['medal','ribbon','compass'].includes(key)) continue;
    if(!items.length) throw Error('Missing '+key);
    const X=min(...items.map(k=>k.x0)), Y=min(...items.map(k=>k.y0));
    const W=max(...items.map(k=>k.x1))-X+1, H=max(...items.map(k=>k.y1))-Y+1;
    if(W>w*.285 || H>h*.285 || X===0 || Y===0 || X+W>=w || Y+H>=h) console.warn('Check',key,[X,Y,W,H]);
    const rgba=Buffer.alloc(W*H*4), ids=new Set(items.map(k=>k.id));
    for(let y=0;y<H;y++) for(let x=0;x<W;x++) {
      const p=(y+Y)*w+x+X;
      if(ids.has(marks[p]) || !marks[p]) data.copy(rgba,4*(y*W+x),p*4,4+p*4);
    }
    const tile=sharp(rgba,{raw:{width:W,height:H,channels:4}});
    const size=key==='crest'?224:['road','paving','house','workers','lock','axe','spruce','market','crown'].includes(key)?96:72;
    const url='assets/ui/icons/'+key.replace(/[A-Z]/g,l=>'_'+l.toLowerCase())+'.png';
    const png=await tile.resize(size-4,size-4,{fit:'contain',background:'#00000000',kernel:'lanczos3'})
      .extend({top:2,bottom:2,left:2,right:2,background:'#00000000'}).png({palette:true,colours:256,dither:.32,effort:8}).toBuffer();
    fs.writeFileSync(url,png);
    icons[key]={crop:[X,Y,W,H],size,sha256:hash(png),url,bytes:png.length};
  }
  console.log(source,w,h,Object.keys(icons).length);
  return {source,size:[w,h],sha256:hash(original),icons};
}
(async()=>{
  const sheets=[];
  for(let i=0;i<5;i++) if(fs.existsSync(root+'sheet-'+(i+1)+'.png')) sheets.push(await page(i));
  if(sheets.length!==5) throw Error('Incomplete master set');
  const manifest={sheets,aliases:{warn:'warning'}};
  fs.writeFileSync(root+'manifest.json',JSON.stringify(manifest,null,2)+'\n');
  const urls={};
  for(const sheet of sheets) for(const [key,item] of Object.entries(sheet.icons)) urls[key]=item.url+'?v='+item.sha256.slice(0,12);
  urls.warn=urls.warning;
  const code=fs.readFileSync('js/icons_data.js','utf8');
  if(!code.includes('TE.ICON_PNG = ')) throw Error('Missing icon template');
  fs.writeFileSync('js/icons_data.js',code.replace(/TE\.ICON_PNG = \{[^;]*\};/,'TE.ICON_PNG = '+JSON.stringify(urls,null,2)+';'));
})().catch(e=>{ console.error(e); process.exitCode=1; });
