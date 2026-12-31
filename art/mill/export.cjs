// Authored at 3:1 vs the maximum on-screen zoom. Use the same Lanczos filter as v4.
const sharp = require('sharp');
const path = require('node:path');
(async () => {
  const x = 16, y = 212, w = 200, h = 216;
  const layers = [];
  const base = await sharp('assets/buildings/water_mill.png').extract({left:x,top:y,width:w,height:h}).raw().toBuffer();
  for (let i=0;i<32;i++) {
    const file = path.join(process.env.TE_ART_OUT, 'pitch-'+String(i).padStart(2,'0')+'.png');
    const image = sharp(file);
    const info = await image.metadata();
    if (info.width !== w*3 || info.height !== h*3) throw Error('Unexpected crop dimensions');
    const pix = await image.resize(w,h,{kernel:'lanczos3'}).raw().toBuffer();
    // Keep identical static pixels at the seam. These margins never touch a paddle.
    for (let py=0;py<h;py++) for (let px=0;px<w;px++) {
      const a = Math.min(px,py,w-1-px,h-1-py,4)/4;
      if (a === 1) continue;
      for (let k=(py*w+px)*4,j=k;j<k+4;j++) pix[j]=Math.round(a*pix[j]+(1-a)*base[j]);
    }
    layers.push({input:pix,raw:{width:w,height:h,channels:4},top:Math.floor(i/8)*h,left:i%8*w});
  }
  await sharp({create:{width:w*8,height:h*4,channels:4,background:'#0000'}}).composite(layers)
    .png({palette:true,colours:256,dither:0,effort:7,compressionLevel:9}).toFile('assets/effects/mill_pitch.png');
})();
