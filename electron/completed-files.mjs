import {stat} from 'node:fs/promises';

// Metadata checks only: never read media contents or change download history.
export class CompletedFiles {
  constructor(inspect=stat){this.inspect=inspect;this.cache=new Map();this.pending=new Map();}
  state(task){const entry=this.cache.get(task.id);return task.status==='completed'&&entry?.path===task.outputPath?entry.state:undefined;}
  async check(tasks){
    const completed=tasks.filter(task=>task.status==='completed');
    let next=0;
    const results=new Array(completed.length);
    const worker=async()=>{
      while(next<completed.length){
        const index=next++,task=completed[index],outputPath=task.outputPath||'';
        let state='missing';
        if(outputPath){
          let pending=this.pending.get(outputPath);
          if(!pending){
            pending=this.inspect(outputPath).then(info=>info.isFile()?'available':'missing',error=>['ENOENT','ENOTDIR'].includes(error.code)?'missing':'unavailable');
            this.pending.set(outputPath,pending);
          }
          try{state=await pending;}finally{if(this.pending.get(outputPath)===pending)this.pending.delete(outputPath);}
        }
        this.cache.set(task.id,{path:outputPath,state});
        results[index]={id:task.id,outputPath,state};
      }
    };
    await Promise.all(Array.from({length:Math.min(4,completed.length)},worker));
    return results;
  }
}
