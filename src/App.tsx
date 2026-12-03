import {t,applyLanguage,useLanguage,formatNumber} from './i18n';
import {useCallback,useEffect,useState} from 'react';
import {ArrowDownToLine,Check,CheckCheck,ChevronDown,ChevronLeft,ChevronRight,Download,ExternalLink,FolderOpen,LoaderCircle,MoreHorizontal,Pause,Play,Plus,Search,Settings,Trash2,X,FileWarning} from 'lucide-react';
import {call,subscribe} from './api';
import type {Settings as AppSettings,Snapshot,Task} from './types';
import {Button,Dialog,IconButton,ErrorMessage,active,bytes,statusNames} from './ui';
import {isPlayableMedia} from '../shared/file-types.mjs';
import {compactFileName,taskFileName} from '../shared/task-presentation.mjs';
import FileArtwork from './FileArtwork';
import NewDownload from './NewDownload';
import SettingsPanel from './SettingsPanel';
import TaskDetails from './TaskDetails';
import type {DetailTask} from './TaskDetails';
import useCompletedFiles from './useCompletedFiles';
import {ComponentSetup,FirstUse} from './Legal';
import {UpdateNotice,UpdateDetails} from './SoftwareUpdate';

export default function App(){
 useLanguage();
 const [data,setData]=useState<Snapshot|null>(null),[page,setPage]=useState('downloads'),[tab,setTab]=useState('all'),[search,setSearch]=useState(''),[pageNumber,setPageNumber]=useState(1);
 const [selected,setSelected]=useState<Set<string>>(new Set()),[newTask,setNewTask]=useState(false),[errorTask,setErrorTask]=useState<DetailTask|null>(null);
 const [expanded,setExpanded]=useState<string|null>(null),[expandedDetail,setExpandedDetail]=useState<DetailTask|null>(null),[detailError,setDetailError]=useState('');
 const [confirm,setConfirm]=useState<{ids:string[];action:'remove'|'delete'}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[toast,setToast]=useState(''),[settingsGroup,setSettingsGroup]=useState('general');
 const [updateDetails,setUpdateDetails]=useState(false),[updateBusy,setUpdateBusy]=useState(false);
 const refresh=useCallback(async()=>{try{const next=await call<Snapshot>('snapshot');if(next.language)applyLanguage(next.language);setData(next);}catch(e){setError((e as Error).message);}},[]);
 useEffect(()=>{void refresh();return subscribe(()=>void refresh());},[refresh]);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='n'){e.preventDefault();if(data&&!data.consent?.required&&(!data.desktop||data.components?.complete))setNewTask(true);}};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[Boolean(data),data?.consent?.required,data?.components?.complete]);
 useEffect(()=>{setPageNumber(1);setExpanded(null);},[tab,search,page]);
 useEffect(()=>{setExpanded(null);},[pageNumber]);
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),3000);return()=>clearTimeout(timer);},[toast]);
 useEffect(()=>{
  const query=matchMedia('(prefers-color-scheme: dark)');
  const update=()=>{const mode=data?.settings.theme||'system';document.documentElement.dataset.theme=mode==='system'?(query.matches?'dark':'light'):mode;};
  update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update);
 },[data?.settings.theme]);
 useEffect(()=>{
  let live=true;setExpandedDetail(null);setDetailError('');
  if(expanded)void call<DetailTask>('taskDetails',expanded).then(value=>{if(live)setExpandedDetail(value);}).catch(e=>{if(live)setDetailError(e.message);});
  return()=>{live=false;};
 },[expanded]);
 useEffect(()=>{
  if(!data)return;
  const ids=new Set(data.tasks.map(task=>task.id));
  setSelected(current=>[...current].every(id=>ids.has(id))?current:new Set([...current].filter(id=>ids.has(id))));
 },[data?.tasks]);
 async function perform(ids:string[],action:string){setError('');await call('taskAction',{ids,action});await refresh();if(action.startsWith('copy'))setToast('链接已复制');}
 async function action(ids:string[],value:string){try{await perform(ids,value);}catch(e){setError((e as Error).message);}}
 async function showError(task:Task){try{setErrorTask(await call<DetailTask>('taskDetails',task.id));}catch(e){setError((e as Error).message);}}
 async function updateAction(action:'later'|'ignore'){
  setUpdateBusy(true);
  try{await call('updateAction',{action,version:data?.updates?.version});setUpdateDetails(false);await refresh();}
  catch(e){setError((e as Error).message);}finally{setUpdateBusy(false);}
 }
 async function openUpdate(){
  setUpdateBusy(true);
  try{await call('openUpdatePage',data?.updates?.version);setUpdateDetails(false);}
  catch(e){setError((e as Error).message);}finally{setUpdateBusy(false);}
 }
 async function menu(task:Task){
  const ids=selected.has(task.id)?[...selected]:[task.id];
  if(selected.size&&!selected.has(task.id))setSelected(new Set(ids));
  try{
   const choice=await call<{action:string;ids:string[]}|null>('taskMenu',{ids});
   if(!choice)return;
   if(choice.action==='remove'||choice.action==='delete'){setConfirm({ids:choice.ids,action:choice.action});return;}
   await perform(choice.ids,choice.action);
  }catch(e){setError((e as Error).message);}
 }
 function navigate(next:string){setPage(next);setSearch('');setSelected(new Set());setExpanded(null);}
 function toggle(id:string){setSelected(current=>{const next=new Set(current);next.has(id)?next.delete(id):next.add(id);return next;});}
 const openSettings=(group:string)=>{setErrorTask(null);setExpanded(null);setSettingsGroup(group);navigate('settings');};
 const completedHistory=page==='completed'?(data?.tasks||[]).filter(task=>task.status==='completed'&&`${taskFileName(task)} ${task.title} ${task.sourceHost}`.toLowerCase().includes(search.toLowerCase())):[];
 const historyPageSize=data?.settings.pageSize||25,historyPage=Math.min(pageNumber,Math.max(1,Math.ceil(completedHistory.length/historyPageSize)));
 useCompletedFiles(completedHistory.slice((historyPage-1)*historyPageSize,historyPage*historyPageSize),setData);
 if(!data)return <div className="boot"><LoaderCircle size={20} className="spin"/>{error?<ErrorMessage value={error}/>:t("正在打开…")}</div>;
 if(data.consent?.required)return <FirstUse onAccepted={refresh}/>;
 if(data.desktop&&!data.components?.complete)return <ComponentSetup onReady={refresh} downloadConfigured={data.components?.downloadConfigured}/>;
 const tasks=data.tasks,done=page==='completed';
 const base=tasks.filter(task=>done?task.status==='completed':task.status!=='completed');
 const counts={all:base.length,active:base.filter(task=>active.includes(task.status)).length,paused:base.filter(task=>task.status==='paused').length,failed:base.filter(task=>task.status==='failed').length};
 const filtered=base.filter(task=>(done||tab==='all'||(tab==='active'?active.includes(task.status):task.status===tab))&&`${taskFileName(task)} ${task.title} ${task.sourceHost}`.toLowerCase().includes(search.toLowerCase()));
 const maxPage=Math.max(1,Math.ceil(filtered.length/data.settings.pageSize)),currentPage=Math.min(pageNumber,maxPage);
 const visible=filtered.slice((currentPage-1)*data.settings.pageSize,currentPage*data.settings.pageSize);
 const allVisible=visible.length>0&&visible.every(task=>selected.has(task.id)),partlyVisible=!allVisible&&visible.some(task=>selected.has(task.id));
 const selectedTasks=tasks.filter(task=>selected.has(task.id)),running=tasks.filter(task=>active.includes(task.status));
 const isCacheRate=(task:Task)=>task.speedSource==='cache'||['hls','dash','mss'].includes(task.kind);
 const cacheTasks=running.filter(isCacheRate),networkTasks=running.filter(task=>!isCacheRate(task));
 const cacheSpeed=cacheTasks.reduce((sum,task)=>sum+task.speed,0),networkSpeed=networkTasks.reduce((sum,task)=>sum+task.speed,0);
 function selectPage(){setSelected(current=>{const next=new Set(current);visible.forEach(task=>allVisible?next.delete(task.id):next.add(task.id));return next;});}
 function invertPage(){setSelected(current=>{const next=new Set(current);visible.forEach(task=>next.has(task.id)?next.delete(task.id):next.add(task.id));return next;});}
 const openFolder=()=>void call('openFolder').catch(e=>setError(e.message));
 return <div className="app-shell workspace-shell">
  <aside className="app-sidebar" aria-label={t("应用侧栏")}>
   <div className="brand"><div className="brand-mark"><svg width="24" height="24" viewBox="0 0 256 256" fill="none" aria-hidden="true"><path d="M76 180V76L180 180V76" stroke="currentColor" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round"/></svg></div><strong>Nuvylen</strong></div>
   <div className="sidebar-rail">
    <nav aria-label={t("主导航")}><button title={t("下载任务")} className={page==='downloads'?'selected':''} aria-current={page==='downloads'?'page':undefined} onClick={()=>navigate('downloads')}><Download size={19}/><span>{t("下载任务")}</span></button><button title={t("已完成")} className={done?'selected':''} aria-current={done?'page':undefined} onClick={()=>navigate('completed')}><CheckCheck size={19}/><span>{t("已完成")}</span></button></nav>
    <button title={t("设置")} className={`side-settings ${page==='settings'?'selected':''}`} aria-current={page==='settings'?'page':undefined} onClick={()=>navigate('settings')}><Settings size={19}/><span>{t("设置")}</span>{data.updates?.noticeVisible&&<span className="update-dot" role="img" aria-label={t('有可用更新')}/>}</button>
   </div>
  </aside>
  <main className={`workspace ${page==='settings'?'settings-page':'list-page'}`}>
   <header className="page-header"><div className="page-title"><h1>{page==='settings'?t("设置"):done?t("已完成"):t("下载")}</h1>{page!=='settings'&&<span className="page-total">{t("{0} 项",[base.length])}</span>}</div>{page!=='settings'&&<Button kind="primary" onClick={()=>setNewTask(true)}><span className="button-symbol"><Plus size={17}/></span>{t("新建下载")}</Button>}</header>
   {error&&<div className="global-error" role="alert"><ErrorMessage value={error}/><IconButton label={t("关闭错误提示")} onClick={()=>setError('')}><X size={16}/></IconButton></div>}
   {data.updates?.noticeVisible&&<UpdateNotice update={data.updates} onDetails={()=>setUpdateDetails(true)} onLater={()=>void updateAction('later')}/>}
   {page==='settings'?<SettingsPanel key={settingsGroup} initial={settingsGroup} settings={data.settings} rules={data.sourcePages} version={data.version} consent={data.consent} trayAvailable={data.trayAvailable} updates={data.updates} onUpdateDetails={()=>setUpdateDetails(true)} onRulesChanged={()=>void refresh()} onSaved={(settings:AppSettings)=>setData(current=>current?{...current,settings}:current)}/>:
   <section key={page} className="task-panel" aria-label={t("任务列表")}>
    <div className="list-toolbar">
     {done?<span className="list-count">{t("已下载文件")}</span>:<div className="tabs" role="group" aria-label={t("任务状态筛选")}>{[['all',t("全部"),counts.all],['active',t("进行中"),counts.active],['paused',t("已暂停"),counts.paused],['failed',t("失败"),counts.failed]].map(([id,label,count])=><button key={id} className={tab===id?'selected':''} aria-pressed={tab===id} onClick={()=>{setTab(String(id));setSelected(new Set());}}>{label}{Number(count)>0&&<span>{count}</span>}</button>)}</div>}
     <div className="search"><Search size={16}/><input aria-label={t("搜索文件")} placeholder={t("搜索任务")} value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<IconButton label={t("清除搜索")} onClick={()=>setSearch('')}><X size={14}/></IconButton>}</div>
    </div>
    {(filtered.length>0||selected.size>0)&&<div className={`selection-bar ${selected.size?'has-selection':''}`}>
     <label className="check-label"><input type="checkbox" aria-label={t("全选本页")} checked={allVisible} disabled={!visible.length} ref={node=>{if(node)node.indeterminate=partlyVisible;}} onChange={selectPage}/>{t("全选本页")}</label>
     <button className="text-button" disabled={!visible.length} onClick={invertPage}>{t("反选本页")}</button>
     {selected.size>0&&selected.size<filtered.length&&<button className="text-button" onClick={()=>setSelected(new Set(filtered.map(task=>task.id)))}>{t("选择全部 {0} 项",[formatNumber(filtered.length)])}</button>}
    </div>}
    {visible.length>0?<div className="task-list">{visible.map(task=>{const name=taskFileName(task),playable=isPlayableMedia(task),cacheRate=isCacheRate(task);return <article className={`task-item ${selected.has(task.id)?'is-selected':''} ${expanded===task.id?'is-expanded':''}`} key={task.id}>
     <div data-status={task.status} className="task-row" onContextMenu={e=>{e.preventDefault();void menu(task);}} tabIndex={0} onKeyDown={e=>{if(e.shiftKey&&e.key==='F10'){e.preventDefault();void menu(task);}}}>
      <input type="checkbox" aria-label={t("选择 {0}",[name])} checked={selected.has(task.id)} onChange={()=>toggle(task.id)}/>
      <FileArtwork task={task}/>
      <div className="task-content">
       <div className="task-heading"><button className="filename" title={name} aria-label={t("查看 {0} 详情",[name])} aria-expanded={expanded===task.id} aria-controls={'task-detail-'+task.id} onClick={()=>setExpanded(current=>current===task.id?null:task.id)}>{compactFileName(name)}<ChevronDown size={13}/></button>
       </div>
       {task.status==='downloading'||task.status==='paused'?<div className="task-transfer"><div className={`progress-track ${task.status==='paused'?'paused':''}`} role="progressbar" aria-label={t('{0} 下载进度',[name])} aria-valuenow={Math.round(task.progress)} aria-valuemin={0} aria-valuemax={100}><span style={{transform:`scaleX(${Math.min(100,Math.max(0,task.progress))/100})`}}/></div><div className="progress-numbers"><span>{bytes(task.downloaded)}{task.total?' / '+bytes(task.total):''}</span><div><span>{Math.round(task.progress)}%</span>{task.status==='downloading'&&<strong title={cacheRate?t("M3U8 等分片任务：缓存目录字节增长估算，不代表 CDN 实时网络带宽"):t("普通文件：网络接收速率")}>{bytes(task.speed)}/s<small className="speed-kind">{cacheRate?t("缓存"):t("网络")}</small></strong>}</div></div></div>:done?task.fileState==='missing'||task.fileState==='unavailable'?<span className="file-size file-missing" title={task.outputPath}><FileWarning size={13} aria-hidden="true"/>{task.fileState==='missing'?t("文件已删除或找不到"):t("文件暂时无法访问")}</span>:<span className="file-size">{bytes(task.downloaded)}</span>:null}
      </div>
      <div className="row-actions">
       <div className="task-state">{task.status==='failed'?<button className="failure-link" onClick={()=>void showError(task)}>{t("查看原因")}</button>:<span className={`state-tag ${task.status}`}>{task.status==='completed'&&<Check className="completion-mark" size={14} aria-hidden="true"/>}{statusNames[task.status]}</span>}</div>
       {done?<Button className="row-control" aria-label={`${playable?t("播放"):t("打开")} ${name}`} disabled={task.fileState==='missing'||task.fileState==='unavailable'} title={task.fileState==='missing'?t("文件已删除或找不到"):task.fileState==='unavailable'?t("文件暂时无法访问"):undefined} onClick={()=>void action([task.id],'open')}><span className="row-action-symbol" aria-hidden="true">{playable?<Play size={14}/>:<ExternalLink size={14}/>}</span><span className="row-action-label">{playable?t("播放"):t("打开")}</span></Button>:active.includes(task.status)?<Button className="row-control" aria-label={t('暂停 {0}',[name])} disabled={task.status==='pausing'} onClick={()=>void action([task.id],'pause')}><span className="row-action-symbol" aria-hidden="true"><Pause size={14}/></span><span className="row-action-label">{t("暂停")}</span></Button>:<Button className="row-control" aria-label={t('开始 {0}',[name])} onClick={()=>void action([task.id],'resume')}><span className="row-action-symbol" aria-hidden="true"><Play size={14}/></span><span className="row-action-label">{task.status==='failed'?t("重试"):t("开始")}</span></Button>}
       <IconButton label={t('更多操作 {0}',[name])} onClick={()=>void menu(task)}><MoreHorizontal size={18}/></IconButton>
      </div>
     </div>
     {expanded===task.id&&<div id={'task-detail-'+task.id} className="task-expansion">{detailError?<div className="inline-error" role="alert"><ErrorMessage value={detailError}/></div>:expandedDetail?.id===task.id?<TaskDetails inline task={{...expandedDetail,...task,logs:expandedDetail.logs}} errorOnly={false} onClose={()=>setExpanded(null)} onSettings={openSettings} onChanged={()=>void refresh()} onAction={value=>perform([task.id],value)} onRemove={value=>{setConfirm({ids:[task.id],action:value});}}/>:<div className="detail-loading" role="status"><LoaderCircle size={16} className="spin"/>{t("读取任务详情…")}</div>}</div>}
    </article>;})}</div>:<div className="empty-state"><div className="empty-content"><span className="empty-icon">{search?<Search size={28}/>:done?<CheckCheck size={28}/>:<ArrowDownToLine size={28}/>}</span><h3>{search?t("没有匹配的文件"):done?t("暂无已完成的文件"):tab==='all'?t("从一个下载链接开始"):t("暂无此类任务")}</h3>{!search&&!done&&tab==='all'&&<Button onClick={()=>setNewTask(true)}><Plus size={16}/>{t("添加链接")}</Button>}</div></div>}
   </section>}
  {page!=='settings'&&<footer className={`command-dock ${selected.size?'has-selection':''}`} aria-label={t("任务操作栏")}>
   {selected.size>0?<><span className="selected-count" aria-label={t("已选 {0} 项", [selected.size])}><span className="selection-count-mark">{formatNumber(selected.size)}</span>{t("项已选")}</span><div className="batch-actions" role="group" aria-label={t("批量操作")}>
    {selectedTasks.some(task=>['paused','failed'].includes(task.status))&&<Button aria-label={t("开始所选任务")} onClick={()=>void action(selectedTasks.filter(task=>['paused','failed'].includes(task.status)).map(task=>task.id),'resume')}><Play size={14}/>{t("开始")}</Button>}
    {selectedTasks.some(task=>active.includes(task.status))&&<Button aria-label={t("暂停所选任务")} onClick={()=>void action(selectedTasks.filter(task=>active.includes(task.status)).map(task=>task.id),'pause')}><Pause size={14}/>{t("暂停")}</Button>}
    <Button kind="danger" aria-label={t("移除所选任务")} onClick={()=>setConfirm({ids:[...selected],action:'remove'})}><Trash2 size={14}/>{t("移除记录")}</Button><button className="text-button clear-selection" onClick={()=>setSelected(new Set())}><X size={14}/>{t("取消选择")}</button>
   </div></>:<><div className="live-transfer"><ArrowDownToLine size={16}/><div className="transfer-rates" aria-label={t("当前传输速度")}>{networkTasks.length>0&&<span className="transfer-rate" title={t("普通文件的网络接收速率")}><strong>{bytes(networkSpeed)}/s</strong><small>{t("接收")}</small></span>}{cacheTasks.length>0&&<span className="transfer-rate" title={t("M3U8 等分片任务的缓存目录增长估算")}><strong>{bytes(cacheSpeed)}/s</strong><small>{t("缓存")}</small></span>}{running.length===0&&<strong>0 B/s</strong>}</div><span className="transfer-count">{t("{0} 项进行中",[formatNumber(running.length)])}</span></div><Button className="folder-shortcut" aria-label={t("打开下载文件夹")} onClick={openFolder}><FolderOpen size={16}/><span>{t("下载文件夹")}</span></Button></>}
   <div className="pagination"><span>{currentPage} / {maxPage}</span><IconButton label={t("上一页")} disabled={currentPage<=1} onClick={()=>setPageNumber(currentPage-1)}><ChevronLeft size={17}/></IconButton><IconButton label={t("下一页")} disabled={currentPage>=maxPage} onClick={()=>setPageNumber(currentPage+1)}><ChevronRight size={17}/></IconButton></div>
  </footer>}
  </main>
  {updateDetails&&data.updates?.state==='available'&&<UpdateDetails update={data.updates} currentVersion={data.version} busy={updateBusy} onClose={()=>setUpdateDetails(false)} onOpen={()=>void openUpdate()} onAction={action=>void updateAction(action)}/>}
  {newTask&&<NewDownload settings={data.settings} rules={data.sourcePages} onClose={()=>setNewTask(false)} onAdded={()=>{setNewTask(false);navigate('downloads');void refresh();}}/>}
  {errorTask&&<TaskDetails key={errorTask.id} task={errorTask} errorOnly onClose={()=>setErrorTask(null)} onSettings={openSettings} onChanged={()=>void refresh()} onAction={value=>perform([errorTask.id],value)} onRemove={value=>{setConfirm({ids:[errorTask.id],action:value});setErrorTask(null);}}/>}
  {confirm&&<Dialog title={confirm.action==='delete'?t("彻底删除文件？"):t("移除任务？")} onClose={()=>{if(!busy)setConfirm(null);}} busy={busy}>
   <div className="dialog-body"><p className="confirm-copy">{confirm.action==='delete'?t("文件将被永久删除，无法从回收站恢复。"):t("移除任务记录和临时分片，保留已下载的成品文件。")}</p>{confirm.ids.length>1&&<p className="field-hint">{t("{0} 个任务",[formatNumber(confirm.ids.length)])}</p>}</div>
   <footer className="dialog-footer"><Button disabled={busy} onClick={()=>setConfirm(null)}>{t("取消")}</Button><Button kind="danger-solid" disabled={busy} onClick={async()=>{setBusy(true);try{await perform(confirm.ids,confirm.action);setConfirm(null);setSelected(new Set());setExpanded(null);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}>{busy&&<LoaderCircle size={16} className="spin"/>}{confirm.action==='delete'?t("彻底删除"):t("移除任务")}</Button></footer>
  </Dialog>}
  {toast&&<div className="toast" role="status"><Check size={16}/>{t(toast)}</div>}
 </div>;
}
