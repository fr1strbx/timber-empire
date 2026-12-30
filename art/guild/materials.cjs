// Original tileable oak and laid paper. Source coordinates are full resolution.
// Run offline with Node + sharp. None of this work is done in the browser.
const sharp=require('sharp'), path=require('node:path'), fs=require('node:fs');
const root=process.env.TE_ART_OUT || path.join(__dirname,'../../assets/ui/guild');
fs.mkdirSync(root,{recursive:true});
const {sin,cos,exp,PI,abs,floor,min,max,round}=Math, TAU=PI*2;
let state=99790;
function rand(){state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;}
function field(cols,rows){
 const a=Float32Array.from({length:cols*rows},()=>rand()-.5);
 return (x,y)=>{
  x=(x-floor(x))*cols; y=(y-floor(y))*rows;
  const i=floor(x),j=floor(y),k=(i+1)%cols,top=j*cols,next=(j+1)%rows*cols;
  let u=x-i,v=y-j; u*=u*(3-2*u);v*=v*(3-2*v);
  return (1-v)*((1-u)*a[top+i]+u*a[top+k])+v*((1-u)*a[next+i]+u*a[next+k]);
 };
}
const warp=field(7,4),soft=field(4,5),pores=field(92,331),fibres=field(142,431),cloud=field(47,51),fine=field(460,501);
function plank(u,v){
 let y=v+warp(u,v)*.029+.002*sin(TAU*(17*u+v));
 const x=(u-.34)-round(u-.34),d=(y-.46)-round(y-.46);
 const island=exp(-130*x*x-64*d*d);
 y+=.065*island*sin(d*13);
 const ring=TAU*(20*y+warp(u,2*y)*.58+soft(u,v)*.76);
 const line=(.5+.5*cos(ring))**7;
 return 15*soft(u,y)+8*warp(u,y)+4*sin(ring)+2*sin(4*ring)-12*line-9*island+
   7*pores(u,y)+10*fibres(u,y)+14*(rand()-.5);
}
function sheet(u,v){
 const f=fine(u,v);
 return 8*soft(u,v)+5*cloud(u,v)+6*f+10*(rand()-.5)-max(0,f-.31)*55;
}
async function render(name,h,base,shade){
 const width=2048,pixels=Buffer.alloc(width*h*3),gains=[1,.78,.52];
 for(let j=0,p=0;j<h;j++)for(let i=0;i<width;i++){
  const v=shade(i/width,j/h);
  for(let k=0;k<3;k++)pixels[p++]=max(0,min(255,round(base[k]+gains[k]*v)));
 }
 const src=sharp(pixels,{raw:{width,height:h,channels:3}});
 await src.clone().resize(1024).webp({quality:92,effort:6}).toFile(path.join(root,name+'.webp'));
 if(process.env.TE_MASTERS)await src.png().toFile(path.join(process.env.TE_MASTERS,name+'.png'));
}
(async()=>{
 await render('oak',512,[88,49,29],plank);
 await render('paper',2048,[247,231,197],sheet);
})().catch(e=>{console.error(e);process.exitCode=1;});
