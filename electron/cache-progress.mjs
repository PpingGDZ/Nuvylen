import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const media=/\.(?:ts|m4s|mp4|m4a|aac|m4v|ac3|eac3|vtt|srt|tmp)$/i;
// Inspect file metadata only: never read or hash video payload to measure progress.
export class CacheProgress {
  constructor(root,onUpdate,{interval=1000,watch=true,now=()=>performance.now()}={}){this.root=root;this.onUpdate=onUpdate;this.interval=interval;this.watch=watch;this.now=now;this.files=new Map();this.pending=new Set();this.inFlight=new Set();this.totalSegments=0;this.speedSamples=[];this.lastGrowth=null;this.closed=false;this.watcher=null;this.busy=null;this.maxSaved=0;}
  async start(){
    await fsp.mkdir(this.root,{recursive:true});
    if(this.watch)this.watcher=fs.watch(this.root,{recursive:true},(_event,name)=>{if(name)this.pending.add(path.join(this.root,String(name)));});
    const collect=async dir=>{for(const entry of await fsp.readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isSymbolicLink())continue;if(entry.isDirectory())await collect(file);else await this.inspect(file);}};
    await collect(this.root);this.sample(true);
    if(!this.watch)return this;
    this.timer=setInterval(()=>{if(!this.busy)this.busy=this.flush().catch(()=>{}).finally(()=>{this.busy=null;});},this.interval);
    this.timer.unref?.();return this;
  }
  async inspect(file){
    if(!file.startsWith(this.root+path.sep))return;
    if(path.basename(file)==='meta_selected.json'){
      try{const st=await fsp.stat(file);if(st.size>8*1024*1024)return;const tracks=JSON.parse((await fsp.readFile(file,'utf8')).replace(/^\uFEFF/,''));this.totalSegments=tracks.reduce((sum,t)=>sum+(t.Playlist?.MediaParts||[]).reduce((n,p)=>n+(p.MediaSegments?.length||0),0),0);}catch{}return;
    }
    if(!media.test(file))return;
    const temporary=file.endsWith('.tmp');
    try{
      const stat=await fsp.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())return;
      if(temporary)this.inFlight.add(file);
      this.files.set(file,{bytes:stat.size,complete:!temporary&&!/init/i.test(path.basename(file))});
    }catch(error){
      if(error.code==='ENOENT'){
        this.files.delete(file);this.inFlight.delete(file);
        if(temporary)await this.inspect(file.slice(0,-4));
      }
    }
  }
  sample(baseline=false){
    let bytes=0,segments=0;for(const value of this.files.values()){bytes+=value.bytes;if(value.complete)segments++;}
    const at=this.now();
    const previous=this.speedSamples.at(-1);
    if(baseline||!previous||bytes<previous.bytes){
      this.speedSamples=[];
      this.lastGrowth=null;
    }else if(bytes>previous.bytes){
      if(this.lastGrowth===null||at-this.lastGrowth>=3000)this.speedSamples=[previous];
      this.lastGrowth=at;
    }
    this.speedSamples.push({at,bytes});
    while(this.speedSamples.length>1&&this.speedSamples[1].at<=at-4000)this.speedSamples.shift();
    const first=this.speedSamples[0];
    const speed=this.lastGrowth!==null&&at-this.lastGrowth<3000&&at>first.at
      ?(bytes-first.bytes)*1000/(at-first.at):0;
    this.maxSaved=Math.max(this.maxSaved,bytes);
    const patch={downloaded:bytes,speed,completedSegments:Math.min(segments,this.totalSegments||segments),totalSegments:this.totalSegments};
    if(this.totalSegments)patch.progress=Math.min(94,segments/this.totalSegments*94);
    this.snapshot=patch;
    this.onUpdate(patch);
  }
  async flush(){
    // Windows can defer modification events while the engine keeps a temp file open.
    const paths=[...new Set([...this.pending,...this.inFlight])];this.pending.clear();
    for(let i=0;i<paths.length;i+=24)await Promise.all(paths.slice(i,i+24).map(p=>this.inspect(p)));
    if(!this.closed)this.sample();
  }
  async close(){if(this.closed)return;clearInterval(this.timer);this.watcher?.close();await this.busy;await this.flush();this.closed=true;}
}
