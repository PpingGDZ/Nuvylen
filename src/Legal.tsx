import {t,message,useLanguage} from './i18n';
import LanguagePicker from './LanguagePicker';
import {useEffect,useRef,useState} from 'react';
import {Check,LoaderCircle,ShieldCheck} from 'lucide-react';
import {TERMS_VERSION,usageTerms} from '../shared/usage-terms.mjs';
import {call} from './api';
import {Button,ErrorMessage,bytes} from './ui';

export function LegalContent(){return <div className="legal-copy">{usageTerms.map((item,index)=><section key={index}><h3><span>{String(index+1).padStart(2,'0')}</span>{t(item.title)}</h3><p>{t(item.body)}</p></section>)}</div>;}
export function FirstUse({onAccepted}:{onAccepted:()=>Promise<void>}){
 const [read,setRead]=useState(false),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const language=useLanguage();
 const text=useRef<HTMLDivElement>(null);
 function checkEnd(){const node=text.current;if(node&&node.scrollTop+node.clientHeight>=node.scrollHeight-8)setRead(true);}
 useEffect(()=>{checkEnd();const observer=new ResizeObserver(checkEnd);if(text.current)observer.observe(text.current);return()=>observer.disconnect();},[]);
 useEffect(()=>{setRead(false);setChecked(false);if(text.current)text.current.scrollTop=0;requestAnimationFrame(checkEnd);},[language.resolved]);
 async function accept(){setBusy(true);setError('');try{await call('acceptTerms',{version:TERMS_VERSION,accepted:checked,readToEnd:read});await onAccepted();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <main className="first-use"><div className="welcome-card">
  <div className="welcome-language"><LanguagePicker compact/></div>
  <header className="welcome-header"><span className="welcome-symbol"><ShieldCheck size={25}/></span><div><span className="welcome-product">Nuvylen</span><h1>{t("开始之前，请阅读使用声明")}</h1><p>{t("确认内容权限，了解本地下载与网络设置。")}</p></div></header>
  <div className="terms-scroll" ref={text} onScroll={checkEnd} tabIndex={0} role="region" aria-label={t("使用声明全文")}><LegalContent/><p className="terms-end">{t('声明版本 {0} · 已到文末',[TERMS_VERSION])}</p></div>
  <footer className="welcome-footer"><label className={`terms-consent ${!read?'unread':''}`}><input type="checkbox" aria-label={t("我已阅读并同意使用声明")} checked={checked} disabled={!read||busy} onChange={e=>setChecked(e.target.checked)}/><span>{t("我已阅读并同意使用声明，并确认仅下载有权保存的内容。")}</span></label><div className="welcome-actions"><span className="read-status" role="status">{read?<><Check size={14}/>{t("已阅读至文末")}</>:t("请向下滚动阅读完整声明")}</span><Button disabled={busy} onClick={()=>void call('quitApp').catch(e=>setError(e.message))}>{t("不同意并退出")}</Button><Button kind="primary" disabled={!read||!checked||busy} onClick={()=>void accept()}>{busy&&<LoaderCircle size={15} className="spin"/>}{t("同意并开始使用")}</Button></div>{error&&<ErrorMessage value={error}/>}</footer>
 </div></main>;
}

export function ComponentSetup({onReady,downloadConfigured=false}:{onReady:()=>Promise<void>;downloadConfigured?:boolean}){
 const [progress,setProgress]=useState<{file:string;received:number;total:number;percent:number;complete?:boolean}>({file:'',received:0,total:0,percent:0});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const installing=useRef(false);
 useEffect(()=>{
  const unsubscribe=window.desktop?.onComponentProgress?.(setProgress);
  return()=>unsubscribe?.();
 },[]);
 async function install(local=false){
  if(installing.current)return;
  installing.current=true;
  setProgress({file:local?'正在验证本地组件':'正在连接下载服务',received:0,total:0,percent:0});
  setBusy(true);setError('');
  try{const status=await call<{complete:boolean}|null>(local?'importComponentPack':'repairProgram');if(!status)return;if(!status.complete)throw new Error('组件安装未完成，请重试。');await onReady();}
  catch(e){setError((e as Error).message);}
  finally{installing.current=false;setBusy(false);}
 }
 const percent=Math.max(0,Math.min(100,progress.percent||0));
 const received=bytes(progress.received);const total=progress.total?bytes(progress.total):'';
 return <main className="first-use"><section className="welcome-card component-setup" aria-labelledby="component-title" aria-busy={busy}>
  <div className="welcome-language"><LanguagePicker compact/></div>
  <header className="welcome-header"><span className="welcome-symbol"><ShieldCheck size={25}/></span><div><span className="welcome-product">Nuvylen</span><h1 id="component-title">{t("完成首次运行准备")}</h1><p>{t("使用声明已确认。还需要安装并验证运行组件，之后才能开始下载。")}</p></div></header>
  <div className="component-setup-body">
   <div className="component-setup-mark" aria-hidden="true"><LoaderCircle size={25} className={busy?'spin':''}/></div>
   <h2>{busy?t("正在下载并检查组件"):t("需要安装运行组件")}</h2>
   <p>{downloadConfigured?t("点击后下载运行组件，校验通过后自动进入软件。下载进度会保留，中断后可重试继续。"):t("这是尚未发布的本地测试版。请选择配套组件包解压后的文件夹，安装并校验后会自动进入软件。")}</p>
   {(busy||error)&&<div className="component-progress" role="status" aria-live="polite"><div className="component-progress-label"><span>{error?t("安装未完成，可重试或从本地安装"):message(progress.file)||t('正在连接下载服务…')}</span><span>{progress.total?`${percent}% · ${received} / ${total}`:busy?t("准备中"):''}</span></div><div className="component-progress-track" role="progressbar" aria-label={t("组件安装进度")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.total?percent:undefined}><span style={{width:`${percent}%`}}/></div></div>}
   {error&&<ErrorMessage value={error}/>}
  </div>
  <footer className="welcome-footer component-setup-footer"><span className="read-status" role="status">{busy?t("完成后自动进入；退出可安全停止安装。"):t("组件只需安装一次，后续启动会自动检查。")}</span><div className="welcome-actions"><Button onClick={()=>void call('quitApp').catch(e=>setError(e.message))}>{t("退出")}</Button>{downloadConfigured&&<Button disabled={busy} onClick={()=>void install(true)}>{t("从本地安装")}</Button>}<Button kind="primary" disabled={busy} onClick={()=>void install(!downloadConfigured)}>{busy&&<LoaderCircle size={15} className="spin"/>}{busy?t("正在安装"):downloadConfigured?t("下载并安装组件"):t("选择组件文件夹")}</Button></div></footer>
 </section></main>;
}
