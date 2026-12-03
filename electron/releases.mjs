const repositoryPattern=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export function updatePage(repository,version){
  if(!repositoryPattern.test(repository||''))return null;
  if(version!==undefined&&!stableVersion(version))return null;
  return `https://github.com/${repository}/releases/${version===undefined?'latest':`tag/${encodeURIComponent(version)}`}`;
}
function stableVersion(value){
  const match=/^v?(\d+)\.(\d+)\.(\d+)$/.exec(value||'');
  const parts=match?.slice(1).map(Number);
  return parts?.every(Number.isSafeInteger)?parts:null;
}
const compare=(a,b)=>{for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i]?1:-1;return 0;};
const plain=(value,limit)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,limit):'';
export async function checkUpdates(systemSession,repository,currentVersion,{signal:parentSignal}={}){
  const page=updatePage(repository);
  if(!page)return {state:'unconfigured',message:'当前为本地测试版。正式发布到 GitHub 后，此处可检查更新。'};
  const timeout=AbortSignal.timeout(20000);
  const signal=parentSignal?AbortSignal.any([parentSignal,timeout]):timeout;
  // Component packs share the repository. Select an app version explicitly,
  // rather than mistaking GitHub's latest component release for an app update.
  let release;
  for(let pageNumber=1;pageNumber<=3;pageNumber++){
  const response=await systemSession.fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${pageNumber}`,{
    headers:{Accept:'application/vnd.github+json','User-Agent':'Nuvylen'},credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal,
  });
  if(response.status===404)return {state:'unpublished',message:'暂未找到公开发布版本。'};
  if(!response.ok||!response.body)throw new Error(`检查更新失败（HTTP ${response.status}），请稍后重试。`);
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
    while(true){
      signal.throwIfAborted();
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>1024*1024)throw new Error('更新信息过大，已停止读取。');
      chunks.push(Buffer.from(value));
    }
  }finally{await reader.cancel().catch(()=>{});}
  const releases=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!Array.isArray(releases))throw new Error('发布版本信息不完整，请到 GitHub 发布页查看。');
  const candidates=releases.filter(item=>item&&typeof item==='object'&&!item.draft&&!item.prerelease&&stableVersion(item.tag_name));
  candidates.sort((a,b)=>compare(stableVersion(b.tag_name),stableVersion(a.tag_name)));
  if(candidates.length){release=candidates[0];break;}
  if(releases.length<100)break;
  }
  if(!release)return {state:'unpublished',message:'暂未找到公开发布版本。'};
  const next=stableVersion(release.tag_name),current=stableVersion(currentVersion);
  if(release.draft||release.prerelease||!next||!current)throw new Error('发布版本信息不完整，请到 GitHub 发布页查看。');
  const comparison=compare(next,current);
  return {state:comparison>0?'available':'current',version:release.tag_name,title:plain(release.name,200),summary:plain(release.body,8000),url:updatePage(repository,release.tag_name),message:comparison>0?`发现新版本 ${release.tag_name}，可到 GitHub 下载覆盖安装。`:'当前已是最新版本。'};
}

const DAY=24*60*60*1000,KEY='app-updates-v1';
export class UpdateService{
  constructor({store,session,repository,currentVersion,ready=()=>true,changed=()=>{},now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
    Object.assign(this,{store,session,repository,currentVersion,ready,changed,now,setTimer,clearTimer});
    const saved=store.getState(KEY)||{};
    const stamp=value=>Number.isFinite(value)&&value>0?Math.min(value,now()):0;
    this.data={repository,lastAttempt:stamp(saved.lastAttempt),lastChecked:stamp(saved.lastChecked),ignoredVersion:stableVersion(saved.ignoredVersion)?saved.ignoredVersion:'',snoozeVersion:stableVersion(saved.snoozeVersion)?saved.snoozeVersion:'',snoozeUntil:Number.isFinite(saved.snoozeUntil)?Math.min(saved.snoozeUntil,now()+DAY):0};
    const cached=saved.release;
    if(saved.repository===repository&&updatePage(repository)&&cached&&stableVersion(cached.version)&&compare(stableVersion(cached.version),stableVersion(currentVersion)||[0,0,0])>0){
      this.data.release={state:'available',version:cached.version,title:plain(cached.title,200),summary:plain(cached.summary,8000),url:updatePage(repository,cached.version),message:`发现新版本 ${cached.version}，可到 GitHub 下载覆盖安装。`};
    }
    this.result=this.data.release||null;
  }
  status(){
    const result=this.result||{state:'idle'};
    const ignored=result.version===this.data.ignoredVersion;
    const snoozed=result.version===this.data.snoozeVersion&&this.data.snoozeUntil>this.now();
    return {...result,checking:Boolean(this.pending),lastChecked:this.data.lastChecked,ignored,noticeVisible:result.state==='available'&&!ignored&&!snoozed};
  }
  save(){this.store.setState(KEY,this.data);}
  schedule(){
    this.clearTimer(this.timer);this.timer=undefined;
    if(this.closed||!this.ready()||!updatePage(this.repository))return;
    const now=this.now(),due=this.store.settings.autoCheckUpdates===false?Infinity:Math.max(now+10000,this.data.lastAttempt+DAY);
    const reminder=this.status().state==='available'&&this.data.snoozeUntil>now?this.data.snoozeUntil:Infinity;
    if(!Number.isFinite(Math.min(due,reminder)))return;
    this.timer=this.setTimer(()=>{
      this.changed();
      if(this.store.settings.autoCheckUpdates!==false&&this.now()>=this.data.lastAttempt+DAY)void this.check().catch(()=>{});
      else this.schedule();
    },Math.max(1000,Math.min(due,reminder)-now));
    this.timer?.unref?.();
  }
  check({manual=false}={}){
    if(this.closed||!this.ready())return Promise.reject(new Error('请先完成运行组件安装'));
    if(this.pending)return this.pending;
    if(!manual&&(this.store.settings.autoCheckUpdates===false||this.now()<this.data.lastAttempt+DAY))return Promise.resolve(this.status());
    this.data.lastAttempt=this.now();this.save();
    this.controller=new AbortController();
    this.pending=checkUpdates(this.session,this.repository,this.currentVersion,{signal:this.controller.signal}).then(result=>{
      if(this.closed)return this.status();
      this.result=result;this.data.lastChecked=this.now();
      this.data.release=result.state==='available'?result:null;this.save();
      return this.status();
    }).finally(()=>{
      this.pending=null;this.controller=null;
      if(!this.closed){this.schedule();this.changed();}
    });
    this.changed();
    return this.pending;
  }
  action({action,version}={}){
    if(!['later','ignore'].includes(action)||this.result?.state!=='available'||version!==this.result.version)throw new Error('更新操作无效，请重新检查更新。');
    if(action==='ignore')this.data.ignoredVersion=version;
    else {this.data.snoozeVersion=version;this.data.snoozeUntil=this.now()+DAY;}
    this.save();this.schedule();this.changed();return this.status();
  }
  page(version){
    if(version!==undefined&&(version!==this.result?.version||this.result.state!=='available'))throw new Error('更新操作无效，请重新检查更新。');
    const url=updatePage(this.repository,version);
    if(!url)throw new Error('尚未配置 GitHub 发布地址。');
    return url;
  }
  close(){this.closed=true;this.clearTimer(this.timer);this.controller?.abort();return this.pending?.catch(()=>{});}
}
