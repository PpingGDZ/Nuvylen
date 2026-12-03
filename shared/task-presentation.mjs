// The reserved/published output path is authoritative, including collision suffixes.
// Keep the engine's original title unchanged: it is also used when resuming a task.
export function taskFileName(task={}){
  const name=String(task.outputPath||'').replace(/\\/g,'/').split('/').at(-1);
  return name||String(task.title||task.fileName||'下载文件');
}

export function fileExtension(task={}){
  const name=taskFileName(task);
  return name.match(/^.+\.([a-z0-9]{1,12})$/i)?.[1]?.toLowerCase()||'';
}

export function compactFileName(name,limit=10){
  const value=String(name),dot=value.lastIndexOf('.');
  const stem=dot>0&&/^[a-z0-9]{1,12}$/i.test(value.slice(dot+1))?value.slice(0,dot):value;
  const suffix=stem.match(/ \(\d+\)$/)?.[0]||'';
  const base=suffix?stem.slice(0,-suffix.length):stem;
  const width=value=>Array.from(value).reduce((sum,char)=>sum+(/[^\x00-\xff]/.test(char)?2:1),0);
  if(width(stem)<=limit)return stem;
  let result='',used=0;
  for(const char of Array.from(base)){
    const size=/[^\x00-\xff]/.test(char)?2:1;
    if(used+size>Math.max(1,limit-width(suffix)-1))break;
    result+=char;used+=size;
  }
  return result+'…'+suffix;
}
