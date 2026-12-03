// Code-native N mark, shared with the inline UI logo. No bitmap dependencies.
import fs from 'node:fs';
import path from 'node:path';
import {deflateSync} from 'node:zlib';
const root=path.resolve(import.meta.dirname,'..');
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const t=Buffer.from(type),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);t.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc32(Buffer.concat([t,data])),data.length+8);return out;}
function distance(x,y,ax,ay,bx,by){const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));return Math.hypot(x-ax-t*dx,y-ay-t*dy);}
function png(size){
 const scan=Buffer.alloc((size*4+1)*size),samples=4;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let r=0,g=0,b=0,a=0;
  for(let sy=0;sy<samples;sy++)for(let sx=0;sx<samples;sx++){
   const u=(x+(sx+.5)/samples)*256/size,v=(y+(sy+.5)/samples)*256/size;
   const qx=Math.abs(u-128)-74,qy=Math.abs(v-128)-74;
   if(Math.hypot(Math.max(qx,0),Math.max(qy,0))+Math.min(Math.max(qx,qy),0)>48)continue;
   const mark=Math.min(distance(u,v,76,180,76,76),distance(u,v,76,76,180,180),distance(u,v,180,180,180,76))<11;
   const t=(u+v)/512;
   r+=mark?255:38-14*t;g+=mark?255:52-17*t;b+=mark?255:71-21*t;a++;
  }
  const i=y*(size*4+1)+1+x*4;
  if(a){scan[i]=Math.round(r/a);scan[i+1]=Math.round(g/a);scan[i+2]=Math.round(b/a);scan[i+3]=Math.round(255*a/(samples*samples));}
 }
 const h=Buffer.alloc(13);h.writeUInt32BE(size);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const sizes=[16,24,32,48,64,128,256],images=sizes.map(png),header=Buffer.alloc(6+16*sizes.length);
header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
sizes.forEach((size,i)=>{const p=6+i*16;header[p]=size===256?0:size;header[p+1]=header[p];header.writeUInt16LE(1,p+4);header.writeUInt16LE(32,p+6);header.writeUInt32LE(images[i].length,p+8);header.writeUInt32LE(offset,p+12);offset+=images[i].length;});
fs.writeFileSync(path.join(root,'electron/app-icon.png'),images.at(-1));
fs.writeFileSync(path.join(root,'electron/app-icon.ico'),Buffer.concat([header,...images]));
console.log('Generated Nuvylen PNG and seven-size ICO.');
