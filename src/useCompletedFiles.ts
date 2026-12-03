import {useEffect} from 'react';
import type {Dispatch,SetStateAction} from 'react';
import {call} from './api';
import type {Snapshot,Task} from './types';

export default function useCompletedFiles(tasks:Task[],setData:Dispatch<SetStateAction<Snapshot|null>>){
 const key=JSON.stringify(tasks.map(task=>[task.id,task.outputPath]));
 useEffect(()=>{
  if(!window.desktop?.checkTaskFiles)return;
  const entries=JSON.parse(key) as [string,string][];
  if(!entries.length)return;
  let stopped=false,running=false;
  async function check(){
   if(stopped||running||document.hidden)return;
   running=true;
   try{
    const states=await call<{id:string;outputPath:string;state:Task['fileState']}[]>('checkTaskFiles',entries.map(([id])=>id));
    if(stopped)return;
    const checked=new Map(states.map(item=>[item.id,item]));
    setData(current=>{
     if(!current)return current;
     let changed=false;
     const next=current.tasks.map(task=>{
      const item=checked.get(task.id);
      if(task.status!=='completed'||!item||item.outputPath!==task.outputPath||item.state===task.fileState)return task;
      changed=true;return {...task,fileState:item.state};
     });
     return changed?{...current,tasks:next}:current;
    });
   }catch{/* A failed IPC request is not evidence that a local file was deleted. */}
   finally{running=false;}
  }
  void check();
  const timer=setInterval(()=>void check(),15000);
  const refresh=()=>void check();
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  return()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
 },[key,setData]);
}
