import {t,dateTime} from './i18n';
import {useState} from 'react';
import {Copy,ExternalLink,FolderOpen,LoaderCircle,Play,RefreshCw} from 'lucide-react';
import type {Task} from './types';
import {call} from './api';
import {Button,Dialog,Field,ErrorMessage,bytes,statusNames} from './ui';
import {isPlayableMedia} from '../shared/file-types.mjs';
import {taskFileName} from '../shared/task-presentation.mjs';
import {normalizeSourceUrl} from '../electron/source-pages.mjs';

export type DetailTask=Task&{referer?:string;fileAvailable?:boolean;completedAt?:number};
export function errorAdvice(message:string,kind?:string){
 if(/视频中转地址/.test(message))return {title:t("原始视频地址暂时不可用"),hint:t("中转接口和其中提供的原始媒体地址均无法使用，请从播放页重新获取资源链接，再选择替换链接。"),action:'replace'};
 if(/网页或错误信息|不是有效播放清单|返回空内容/.test(message))return {title:t("服务器未返回所需文件"),hint:t("检查来源页和网页登录状态，再重新获取资源链接。错误页面不会被保存成已完成文件。"),action:'replace'};
 if(/429|服务器要求稍后重试/.test(message))return {title:t("服务器暂时限制请求"),hint:t("按原始错误中提示的时间稍后重试，避免连续重试触发更多限制。"),action:'retry'};
 if(/404|410|循环重定向|重定向缺少目标/.test(message))return {title:t("下载地址暂时不可用"),hint:t("从原网站重新获取有效链接，再选择替换链接。"),action:'replace'};
 if(/临时授权已过期/.test(message))return {title:t("下载链接已过期"),hint:t("已下载内容已保留。从原下载网页重新获取链接，在当前任务中替换；确认仍是同一文件后继续下载。"),action:'replace'};
 if(kind==='file'&&/403|拒绝访问/.test(message))return {title:t("下载授权不可用"),hint:t("从原下载网页重新获取地址，在当前任务中替换链接后重试。"),action:'replace'};
 if(/403|拒绝访问/.test(message))return {title:t("服务器拒绝访问"),hint:t("补充视频来源页后重试。如果仍被拒绝，请从播放页重新获取链接。"),action:'referer'};
 if(/401|登录|授权/.test(message))return {title:t("需要有效授权"),hint:t("从已获授权的播放页重新获取链接，需要时在新建下载的高级选项中填写请求信息。"),action:'replace'};
 if(/代理/.test(message))return {title:t("代理不可用"),hint:t("检查代理软件是否运行，或为这次任务选择直连重试。"),action:'network'};
 if(/同一文件/.test(message))return {title:t("无法确认是同一文件"),hint:t("原缓存仍保留。请核对新链接；文件身份无法确认时，需要新建任务。"),action:'replace'};
 if(/清单.*变化|清单.*改变|同一份/.test(message))return {title:t("清单已变化"),hint:t("可以重新获取链接并验证。无法确认分片身份时，需要新建任务。"),action:'replace'};
 if(/同名|重名/.test(message))return {title:t("保存位置有同名文件"),hint:t("修改文件名，或在保存设置中选择自动改名后重试。"),action:'rename'};
 if(/timeout|timed out|超时|无数据|fetch failed|ECONN|ERR_/.test(message))return {title:t("网络连接失败"),hint:t("检查网络和代理设置后重试。若错误说明连续无数据超时，代表该时长内连接没有收到新数据。"),action:'network'};
 if(/DRM|加密|保护/.test(message))return {title:t("资源暂不支持"),hint:t("查看下方原始错误，确认资源格式及加密方式。"),action:'none'};
 if(/ENOSPC|空间/.test(message))return {title:t("磁盘空间不足"),hint:t("释放保存位置和临时文件夹所在磁盘的空间，再重试。"),action:'retry'};
 if(/组件|ENOENT/.test(message))return {title:t("程序不完整"),hint:t("在设置的关于页面检查程序完整性，并选择修复程序。"),action:'advanced'};
 return {title:t("下载未完成"),hint:t("重试任务，或查看原始错误后调整对应设置。"),action:'retry'};
}
export default function TaskDetails({task,errorOnly,onClose,onChanged,onSettings,onAction,onRemove,inline=false}:{task:DetailTask;errorOnly:boolean;onClose:()=>void;onChanged:()=>void;onSettings:(group:string)=>void;onAction:(action:string)=>Promise<void>;onRemove:(action:'remove'|'delete')=>void;inline?:boolean}){
 const advice=errorAdvice(task.error,task.kind);
 const playable=isPlayableMedia(task);
 const fileAvailable=task.fileState?task.fileState==='available':task.fileAvailable;
 const [operation,setOperation]=useState(''),[value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [rememberWebsite,setRememberWebsite]=useState(true);
 const stopped=['failed','paused'].includes(task.status);
 async function perform(action:string,close=false){
  setBusy(true);setError('');
  try{await onAction(action);if(close)onClose();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function apply(){
  setBusy(true);setError('');
  try{
   if(operation==='referer')await call('updateTaskHeaders',{id:task.id,referer:normalizeSourceUrl(value),rememberSourcePage:rememberWebsite});
   else if(operation==='replace')await call('replaceTaskLink',{id:task.id,url:value});
   else if(operation==='rename'){await call('renameTask',{id:task.id,title:value});await onAction('resume');}
   onChanged();onClose();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 function edit(kind:string){setOperation(kind);setError('');setValue(kind==='referer'?task.referer||'':kind==='rename'?task.title:'');}
 const content=<>
  <div className="dialog-body">
   <h3 className="full-filename">{taskFileName(task)}</h3>
   {!errorOnly&&<><span className={`status ${task.status}`}>{statusNames[task.status]}</span><dl className="detail-list">
    <dt>{t("已下载")}</dt><dd>{bytes(task.downloaded)}{task.totalSegments?t(" · {0}/{1} 片", [task.completedSegments||0,task.totalSegments]):''}</dd>
    {task.fileState==='missing'&&<><dt>{t("本地文件")}</dt><dd className="file-missing">{t("文件已删除或找不到，历史记录仍保留。")}</dd></>}{task.fileState==='unavailable'&&<><dt>{t("本地文件")}</dt><dd className="file-missing">{t("文件暂时无法访问，请检查磁盘连接或访问权限。")}</dd></>}<dt>{t("保存位置")}</dt><dd>{task.outputPath||task.saveDir}</dd><dt>{t("来源")}</dt><dd>{task.sourceHost}</dd>
    <dt>{t("连接方式")}</dt><dd>{task.networkMode==='system'?t("跟随系统代理"):task.networkMode==='custom'?t("指定代理"):t("直连")}</dd>
    <dt>{t("添加时间")}</dt><dd>{dateTime(task.createdAt)}</dd>
   </dl><div className="detail-shortcuts"><Button disabled={busy} onClick={()=>void perform('copyLink')}><Copy size={15}/>{t("复制链接")}</Button><Button disabled={busy} onClick={()=>void perform('reveal')}><FolderOpen size={15}/>{t("文件夹")}</Button>{fileAvailable&&<Button disabled={busy} onClick={()=>void perform('open')}>{playable?<Play size={15}/>:<ExternalLink size={15} />}{playable?t("播放"):t("打开")}</Button>}</div></>}
   {task.error&&<section className="error-summary"><h3>{advice.title}</h3><p>{advice.hint}</p>
    <div className="repair-actions">
     {stopped&&advice.action==='referer'&&<Button kind="primary" onClick={()=>edit('referer')}>{t("补充来源页")}</Button>}
     {stopped&&['replace','referer'].includes(advice.action)&&<Button onClick={()=>edit('replace')}>{t("替换链接")}</Button>}
     {stopped&&advice.action==='rename'&&<Button kind="primary" onClick={()=>edit('rename')}>{t("修改文件名")}</Button>}
     {advice.action==='network'&&<><Button onClick={()=>onSettings('network')}>{t("网络设置")}</Button>{stopped&&<Button disabled={busy} onClick={()=>void perform('resumeDirect',true)}>{t("本次直连重试")}</Button>}</>}
     {advice.action==='advanced'&&<Button onClick={()=>onSettings('advanced')}>{t("检查组件")}</Button>}
     {advice.action==='rename'&&<Button onClick={()=>onSettings('storage')}>{t("保存设置")}</Button>}
     {stopped&&<Button disabled={busy} onClick={()=>void perform('resume',true)}><RefreshCw size={14}/>{t("重试")}</Button>}
    </div>
    <details className="technical"><summary>{t("原始错误")}</summary><pre>{task.error}</pre></details>
   </section>}
   {!errorOnly&&stopped&&!task.error&&!operation&&<div className="repair-actions"><Button onClick={()=>edit('referer')}>{t("修改来源页")}</Button><Button onClick={()=>edit('replace')}>{t("替换链接")}</Button><Button onClick={()=>edit('rename')}>{t("修改文件名")}</Button></div>}
   {operation&&<form className="repair-form" onSubmit={e=>{e.preventDefault();void apply();}}>
    <Field label={{referer:t("视频所在网站"),replace:t("新的资源链接"),rename:t("文件名")}[operation]||''} hint={operation==='referer'?t("可填网站首页，无需输入 https://；仍无法下载时改填播放页。"):undefined}><input aria-label={{referer:t("视频所在网站"),replace:t("新的资源链接"),rename:t("文件名")}[operation]} value={value} onChange={e=>setValue(e.target.value)} disabled={busy}/></Field>
    {operation==='referer'&&<label className="check-label"><input type="checkbox" aria-label={t("下载成功后记住此网站")} checked={rememberWebsite} disabled={busy} onChange={e=>setRememberWebsite(e.target.checked)}/>{t("下载成功后记住此网站")}</label>}
    <div className="repair-actions"><Button kind="primary" type="submit" disabled={busy||!value.trim()}>{busy&&<LoaderCircle size={15} className="spin"/>}{t("保存并重试")}</Button><Button disabled={busy} onClick={()=>setOperation('')}>{t("取消")}</Button></div>
   </form>}
   {error&&<ErrorMessage value={error}/>}
  </div>
  {!errorOnly&&<footer className="drawer-footer"><Button disabled={busy} onClick={()=>onRemove('remove')}>{t("移除任务")}</Button>{fileAvailable&&<Button disabled={busy} kind="danger" onClick={()=>onRemove('delete')}>{t("彻底删除文件")}</Button>}</footer>}
 </>;
 return inline?<section className="inline-task-details" aria-label={t('查看 {0} 详情',[taskFileName(task)])}>{content}</section>:<Dialog title={errorOnly?t("下载失败"):t("任务详情")} onClose={onClose} drawer={!errorOnly} busy={busy}>{content}</Dialog>;
}
