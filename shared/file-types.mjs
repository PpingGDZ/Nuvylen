const videoExtensions=new Set(['mp4','m4v','mov','mkv','webm','avi','mpg','mpeg','wmv','flv','ts','m2ts','mts','3gp','ogv']);
const audioExtensions=new Set(['mp3','m4a','m4b','aac','ogg','oga','wav','flac','wma','opus','aiff','ape']);
const genericExtensions=new Set(['bin','dat','download','tmp']);

function extensionOf(value){
  const name=String(value||'').split(/[?#]/,1)[0].replace(/\\/g,'/').split('/').at(-1)||'';
  const dot=name.lastIndexOf('.');
  return dot>0?name.slice(dot+1).toLowerCase():'';
}

export function mediaCategory(task={}){
  const type=String(task.contentType||'').split(';',1)[0].trim().toLowerCase();
  const pathExtension=extensionOf(task.outputPath);
  if(pathExtension){if(videoExtensions.has(pathExtension))return 'video';if(audioExtensions.has(pathExtension))return 'audio';return 'file';}
  const nameExtension=extensionOf(task.fileName);
  if(nameExtension){if(videoExtensions.has(nameExtension))return 'video';if(audioExtensions.has(nameExtension))return 'audio';if(!genericExtensions.has(nameExtension))return 'file';}
  const titleExtension=extensionOf(task.title);
  if(titleExtension&&!['m3u8','mpd','ism','isml','ismc'].includes(titleExtension)){
    if(videoExtensions.has(titleExtension))return 'video';
    if(audioExtensions.has(titleExtension))return 'audio';
    if(!genericExtensions.has(titleExtension))return 'file';
  }
  if(type.startsWith('video/'))return 'video';
  if(type.startsWith('audio/'))return 'audio';
  const output=String(task.output||'').replace(/^\./,'').toLowerCase();
  if(videoExtensions.has(output))return 'video';
  if(audioExtensions.has(output))return 'audio';
  return 'file';
}

export function isPlayableMedia(task){return mediaCategory(task)!=='file';}
