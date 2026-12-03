import {t,message,dateTime} from './i18n';
import LanguagePicker from './LanguagePicker';
import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {ArrowDownToLine,Check,ChevronDown,Folder,Globe,Info,LoaderCircle,Settings2,ShieldCheck,MessageSquare,Scale,RefreshCw} from 'lucide-react';
import type {Settings,Snapshot,UpdateStatus} from './types';
import {call} from './api';
import {Button,Dialog,Field,Toggle,ErrorMessage} from './ui';
import SourceManager from './SourceManager';
import Feedback from './Feedback';
import {LegalContent} from './Legal';
import {TERMS_VERSION} from '../shared/usage-terms.mjs';

const groups=[['general','常规',Settings2],['download','下载',ArrowDownToLine],['storage','保存与清理',Folder],['network','网络',Globe],['sources','来源页',ShieldCheck],['feedback','问题反馈',MessageSquare],['legal','使用声明',Scale],['advanced','关于',Info]] as const;
export default function SettingsPanel({settings,rules,version,onSaved,onRulesChanged,initial='general',consent,trayAvailable=true,updates,onUpdateDetails}:{settings:Settings;rules:Snapshot['sourcePages'];version:string;onSaved:(value:Settings)=>void;onRulesChanged:()=>void;initial?:string;consent?:Snapshot['consent'];trayAvailable?:boolean;updates?:UpdateStatus;onUpdateDetails:()=>void}){
 const [group,setGroup]=useState(initial),[draft,setDraft]=useState(settings),[state,setState]=useState(''),[error,setError]=useState(''),[program,setProgram]=useState<{complete:boolean;missing:number;total:number}|null>(null),[checking,setChecking]=useState(false),[repairing,setRepairing]=useState(false);
 const saved=useRef(settings),current=useRef(settings),chain=useRef(Promise.resolve()),saveSequence=useRef(0);
 const [update,setUpdate]=useState<UpdateStatus|null>(null),[updating,setUpdating]=useState(false);
 const currentUpdate=updates||update;
 const [pendingNetwork,setPendingNetwork]=useState<Settings['networkMode']|null>(null);
 async function checkVersion(){setUpdating(true);setError('');try{setUpdate(await call('checkUpdates'));}catch(e){setError((e as Error).message);}finally{setUpdating(false);}}
 async function checkProgram(){setChecking(true);setError('');try{setProgram(await call('programStatus'));}catch(e){setError((e as Error).message);}finally{setChecking(false);}}
 useEffect(()=>{if(group==='advanced')void checkProgram();},[group]);
 function persist(next:Settings){
  const sequence=++saveSequence.current;
  setState('保存中');setError('');
  chain.current=chain.current.then(async()=>{
   try{
    const result=await call<Settings>('saveSettings',next);
    saved.current=result;onSaved(result);
    if(sequence===saveSequence.current)setState('已保存');
   }catch(e){if(sequence===saveSequence.current){setState('保存失败');setError((e as Error).message);}}
  });
 }
 function change<K extends keyof Settings>(key:K,value:Settings[K],immediate=true,confirmed=false){
  if(key==='networkMode'&&value!=='direct'&&value!==current.current.networkMode&&!confirmed){setPendingNetwork(value as Settings['networkMode']);return;}
  const next={...current.current,[key]:value};
  current.current=next;setDraft(next);
  if(immediate)persist(next);
 }
 function saveText(){if(JSON.stringify(current.current)!==JSON.stringify(saved.current))persist(current.current);}
 const text=(key:'saveDir'|'cacheDir'|'proxy'|'userAgent',label:string)=> <input aria-label={label} value={draft[key]} onChange={e=>change(key,e.target.value,false)} onBlur={saveText}/>;
 const number=(key:'concurrentTasks'|'threads'|'globalConnections'|'retries'|'timeout'|'speedLimit',label:string,min:number,max:number)=><input className="number-input" type="number" aria-label={label} value={draft[key]} min={min} max={max} onChange={e=>change(key,Number(e.target.value),false)} onBlur={saveText}/>;
 const toggle=(key:'autoStart'|'autoResume'|'notifications'|'cleanup'|'transcode'|'allowLocalNetwork'|'autoCheckUpdates',label:string)=><Toggle label={label} value={draft[key]} onChange={value=>change(key,value)}/>;
 const select=(key:'theme'|'quality'|'output'|'networkMode'|'collision'|'pageSize'|'closeBehavior',label:string,options:[string,string][])=> <select aria-label={label} value={draft[key]} onChange={e=>change(key,(key==='pageSize'?Number(e.target.value):e.target.value) as Settings[typeof key])}>{options.map(([value,name])=><option key={value} value={value}>{name}</option>)}</select>;
 const pathControl=(key:'saveDir'|'cacheDir',label:string)=><div className="path-input">{text(key,label)}<Button aria-label={t("选择 {0}",[label])} onClick={async()=>{try{const path=await call<string|null>('chooseDirectory',draft[key]);if(path)change(key,path);}catch(e){setError((e as Error).message);}}}><Folder size={16}/></Button></div>;
 return <><div className="settings-layout">
  <nav aria-label={t("设置分组")} className="settings-nav">{groups.map(([id,label,Icon])=><button key={id} className={group===id?'selected':''} aria-current={group===id?'page':undefined} onClick={()=>setGroup(id)}><Icon size={17}/>{t(label)}</button>)}</nav>
  <div className="settings-content" key={group}>
   <header className="settings-heading"><h2>{t(groups.find(item=>item[0]===group)?.[1]||'')}</h2><span role="status" className={`save-state ${state==='保存失败'?'danger-text':''}`}>{state==='保存中'?<LoaderCircle size={13} className="spin"/>:state==='已保存'?<Check size={13}/>:null}{message(state)}</span></header>
   {error&&<ErrorMessage value={error}/>}
   {group==='general'&&<>
    <Section><div className="setting-language"><LanguagePicker/></div></Section>
    <Section><Row title={t("主题")}>{select('theme',t("界面主题"),[['light',t("浅色")],['dark',t("深色")],['system',t("跟随系统")]])}</Row><Row title={t("每页任务")}>{select('pageSize',t("每页任务数量"),[['10',t("10 项")],['25',t("25 项")],['50',t("50 项")],['100',t("100 项")]])}</Row></Section>
    <Section><Row title={t("添加后立即下载")}>{toggle('autoStart',t("添加后立即下载"))}</Row><Row title={t("启动时恢复任务")}>{toggle('autoResume',t("启动时恢复未完成任务"))}</Row><Row title={t("下载完成通知")}>{toggle('notifications',t("下载完成通知"))}</Row></Section>
    <Section><Row title={t("点击关闭按钮时")} hint={t("可在任务栏右侧的托盘图标中选择退出")}>{select('closeBehavior',t("关闭窗口行为"),[['tray',t("缩小到系统托盘")],['exit',t("退出软件")]])}</Row>{!trayAvailable&&<p className="setting-notice">{t("系统托盘当前不可用，关闭窗口将安全退出。")}</p>}</Section>
   </>}
   {group==='download'&&<>
    <Section><Row title={t("默认画质")}>{select('quality',t("默认画质"),[['best',t("最高可用")],['1080','1080p'],['720','720p'],['480','480p']])}</Row><Row title={t("输出格式")}>{select('output',t("成品格式"),[['mp4','MP4'],['mkv','MKV']])}</Row></Section>
    <Section><Row title={t("同时下载任务")}>{number('concurrentTasks',t("同时下载任务数"),1,10)}</Row><Row title={t("单任务限速")} hint={t("MiB/s，0 为不限")}>{number('speedLimit',t("速度上限"),0,1024)}</Row></Section>
   </>}
   {group==='storage'&&<>
    <Section><div className="setting-field"><Field label={t("默认保存文件夹")}>{pathControl('saveDir',t("默认保存文件夹"))}</Field><Field label={t("临时文件夹")}>{pathControl('cacheDir',t("临时分片文件夹"))}</Field></div></Section>
    <Section><Row title={t("同名文件处理")}>{select('collision',t("同名文件处理"),[['rename',t("自动改名")],['error',t("提示重名")]])}</Row><Row title={t("成功后清理临时分片")}>{toggle('cleanup',t("成功后删除临时分片"))}</Row></Section>
   </>}
   {group==='network'&&<>
    <Section><Row title={t("连接方式")}>{select('networkMode',t("连接方式"),[['direct',t("强制直连")],['system',t("跟随系统代理")],['custom',t("指定代理")]])}</Row>
     {draft.networkMode==='custom'&&<div className="setting-field"><Field label={t("代理地址")}>{text('proxy',t("HTTP 代理"))}</Field></div>}
     {draft.networkMode!=='direct'&&<p className="setting-notice">{t("经代理节点传输的视频可能计入订阅额度。")}</p>}
    </Section>
    <Section><details className="advanced-settings"><summary>{t("连接与兼容")}<ChevronDown size={15}/></summary><Row title={t("每任务连接数")} hint={t("0 为自动")}>{number('threads',t("分片并发"),0,32)}</Row><Row title={t("全局连接上限")} hint={t("0 为不限")}>{number('globalConnections',t("全局连接上限"),0,32)}</Row><Row title={t("失败重试次数")}>{number('retries',t("重试次数"),0,20)}</Row><Row title={t("无数据超时")} hint={t("连续无数据的秒数")}>{number('timeout',t("无数据超时"),5,300)}</Row><div className="setting-field"><Field label="User-Agent">{text('userAgent','User-Agent')}</Field></div><Row title={t("允许局域网资源")}>{toggle('allowLocalNetwork',t("允许本机与局域网资源"))}</Row></details></Section>
   </>}
   {group==='sources'&&<SourceManager rules={rules} onChanged={onRulesChanged}/>}
   {group==='feedback'&&<Feedback/>}
   {group==='legal'&&<><div className="legal-receipt"><ShieldCheck size={18}/><div><strong>{t("使用声明与责任提示")}</strong><p>{t('版本 {0}',[TERMS_VERSION])}{consent?.acceptedAt?' · '+t('已于 {0} 确认',[dateTime(consent.acceptedAt)]):''}</p></div></div><Section><LegalContent/></Section><Button onClick={()=>void call('openNotices').catch(e=>setError(e.message))}>{t("第三方版权与许可")}</Button></>}
   {group==='advanced'&&<>
    <div className="product-about"><span className="about-monogram">N</span><div><h3>Nuvylen</h3><p>{t('版本 {0} · 本地下载与文件管理',[version])}</p></div></div>
    <Section>
     <Row title={t("自动检查更新")} hint={t("每天最多检查一次，可随时关闭。")}>{toggle('autoCheckUpdates',t("自动检查更新"))}</Row>
     <Row title={t("软件更新")} hint={t("覆盖安装会保留设置和下载记录")}><Button disabled={updating||currentUpdate?.checking} onClick={()=>void checkVersion()}>{updating||currentUpdate?.checking?<LoaderCircle size={14} className="spin"/>:<RefreshCw size={14}/>}{t("检查更新")}</Button></Row>
     {currentUpdate?.message&&<p className="setting-notice" role="status">{message(currentUpdate.message)}{currentUpdate.ignored&&<span> {t('已忽略此版本，仍可手动下载。')}</span>}</p>}
     <div className="update-setting-actions">{currentUpdate?.state==='available'?<Button onClick={onUpdateDetails}>{t("查看更新")}</Button>:<Button onClick={()=>void call('openUpdatePage').catch(e=>setError(e.message))}>{t("前往 GitHub 发布页")}</Button>}{Boolean(currentUpdate?.lastChecked)&&<span>{t('上次检查：{0}',[dateTime(currentUpdate!.lastChecked!)])}</span>}</div>
    </Section>
    <Section><div className="integrity-summary"><span className={'integrity-symbol '+(program?.complete?'ready':'')} aria-hidden="true">{checking||repairing?<LoaderCircle size={21} className="spin"/>:<ShieldCheck size={21}/>}</span><div><h3>{repairing?t("正在修复程序"):checking?t("正在检查程序"):program?.complete?t("程序完整"):program?t("程序不完整"):t("尚未完成检查")}</h3><p>{repairing?t("正在恢复并校验所需组件，请稍候。"):program?.complete?t("运行所需组件已通过完整性校验。"):program?t("有 {0} 项组件缺失或损坏，可自动修复。", [program.missing]):t("检查运行所需的本地组件。")}</p></div></div><div className="integrity-actions"><Button disabled={checking||repairing} onClick={()=>void checkProgram()}><RefreshCw size={14}/>{t("重新检查")}</Button>{program&&!program.complete&&<Button kind="primary" disabled={checking||repairing} onClick={async()=>{setRepairing(true);setError('');try{setProgram(await call('repairProgram'));}catch(e){setError((e as Error).message);}finally{setRepairing(false);}}}>{t("修复程序")}</Button>}</div></Section>
    <Section><Row title={t("转换为 H.264 / AAC")} hint={t("耗时更长，可能损失画质")}>{toggle('transcode',t("转换为兼容编码"))}</Row></Section>
    <div className="about-links"><Button onClick={()=>setGroup('feedback')}>{t("问题反馈")}</Button><Button onClick={()=>setGroup('legal')}>{t("使用声明")}</Button><Button onClick={()=>void call('openNotices').catch(e=>setError(e.message))}>{t("第三方版权与许可")}</Button></div>
   </>}
  </div>
 </div>
  {pendingNetwork&&<Dialog title={t('启用代理？')} onClose={()=>setPendingNetwork(null)}>
   <div className="dialog-body"><p className="confirm-copy">{t('视频流量可能计入代理订阅额度。是否启用？')}</p></div>
   <footer className="dialog-footer"><Button onClick={()=>setPendingNetwork(null)}>{t('取消')}</Button><Button kind="primary" onClick={()=>{change('networkMode',pendingNetwork,true,true);setPendingNetwork(null);}}>{t('启用')}</Button></footer>
  </Dialog>}
 </>;
}
function Section({children}:{children:ReactNode}){return <section className="settings-section">{children}</section>;}
function Row({title,hint,children}:{title:string;hint?:string;children:ReactNode}){return <div className="setting-row"><div><span>{title}</span>{hint&&<p>{hint}</p>}</div><div>{children}</div></div>;}
