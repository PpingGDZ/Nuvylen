const pausable=new Set(['queued','probing','downloading','merge-wait','merging','verifying']);
const resumable=new Set(['paused','failed']);

export function taskMenuEntries(tasks,fileExists,translate=(key,args=[])=>key.replace(/\{(\d+)\}/g,(_,index)=>String(args[index]))){
 const all=[...new Map(tasks.map(task=>[task.id,task])).values()];
 if(!all.length)throw new Error('任务不存在');
 const batch=all.length>1,entries=[];
 const add=(label,action,items)=>{if(items.length)entries.push({label,action,ids:items.map(task=>task.id)});};
 const pause=all.filter(task=>pausable.has(task.status)),resume=all.filter(task=>resumable.has(task.status));
 add(batch?translate('暂停 {0} 项',[pause.length]):translate('暂停'),'pause',pause);
 add(batch?translate('开始 {0} 项',[resume.length]):translate('开始'),'resume',resume);
 const files=all.filter(task=>task.status==='completed'&&task.outputPath&&fileExists(task.outputPath));
 if(!batch&&files.length)add(translate('打开'),'open',files);
 add(batch?translate('复制 {0} 个链接',[all.length]):translate('复制下载链接'),batch?'copyLinks':'copyLink',all);
 if(!batch)add(translate('打开所在文件夹'),'reveal',all);
 entries.push({type:'separator'});
 add(batch?translate('移除 {0} 项',[all.length]):translate('移除任务'),'remove',all);
 add(batch?translate('彻底删除 {0} 个文件…',[files.length]):translate('彻底删除文件…'),'delete',files);
 return entries;
}

export function popupTaskMenu(Menu,window,entries){
 return new Promise(resolve=>{
  const template=entries.map(entry=>entry.type==='separator'?entry:{label:entry.label,click:()=>resolve({action:entry.action,ids:entry.ids})});
  // A native close notification can precede its item click. Resolve the choice
  // in the click handler and defer cancellation until that dispatch completes.
  Menu.buildFromTemplate(template).popup({window,callback:()=>setImmediate(()=>resolve(null))});
 });
}
