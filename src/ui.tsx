import {t,message,localizeError,formatNumber} from './i18n';
import {useEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import type {ButtonHTMLAttributes,ReactNode} from 'react';
import {X} from 'lucide-react';

export function Button({children,kind='',className='',...props}:ButtonHTMLAttributes<HTMLButtonElement>&{kind?:string}){
 return <button type="button" className={`button ${kind} ${className}`} {...props}>{children}</button>;
}

export function IconButton({label,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string}){
 return <button type="button" className="icon-button" aria-label={label} title={label} {...props}>{children}</button>;
}

export function Dialog({title,children,onClose,drawer=false,busy=false}:{title:string;children:ReactNode;onClose:()=>void;drawer?:boolean;busy?:boolean}){
 const ref=useRef<HTMLDivElement>(null);
 const close=useRef(onClose);close.current=onClose;
 const locked=useRef(busy);locked.current=busy;
 useEffect(()=>{
  const previous=document.activeElement as HTMLElement;
  const node=ref.current!;
  (node.querySelector<HTMLElement>('[data-autofocus],input,textarea,select')||node.querySelector<HTMLElement>('button'))?.focus();
  const listener=(event:KeyboardEvent)=>{
   if(event.key==='Escape'&&!locked.current)close.current();
   if(event.key!=='Tab')return;
   const items=[...node.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]')].filter(el=>el.getClientRects().length);
   const first=items[0],last=items.at(-1);
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  };
  document.addEventListener('keydown',listener);
  return()=>{document.removeEventListener('keydown',listener);previous?.focus();};
 },[]);
 return createPortal(<div className={`dialog-backdrop ${drawer?'drawer-backdrop':''}`} onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)onClose();}}>
  <div ref={ref} className={drawer?'drawer':'dialog'} role="dialog" aria-modal="true" aria-label={title}>
   <header className="dialog-header"><h2>{title}</h2><IconButton label={t("关闭")} disabled={busy} onClick={onClose}><X size={19}/></IconButton></header>
   {children}
  </div>
 </div>,document.body);
}

export function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}){
 return <div className="field"><div className="field-label">{label}</div>{children}{hint&&<p className="field-hint">{hint}</p>}</div>;
}
export function Toggle({label,value,onChange,disabled=false}:{label:string;value:boolean;onChange:(value:boolean)=>void;disabled?:boolean}){
 return <button className={`switch ${value?'on':''}`} type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={()=>onChange(!value)}><span/></button>;
}
export function ErrorMessage({value}:{value:string}){
 const summary=localizeError(value);
 return <div className="inline-error" role="alert"><span>{summary}</span>{summary!==value&&message(value)===value&&<details className="error-original"><summary>{t('原始错误')}</summary><pre>{value}</pre></details>}</div>;
}
export const bytes=(value:number)=>{
 if(!value||value<0)return '0 B';
 const unit=Math.min(3,Math.floor(Math.log(value)/Math.log(1024)));
 return `${formatNumber(value/1024**unit,{minimumFractionDigits:unit?1:0,maximumFractionDigits:unit?1:0})} ${['B','KiB','MiB','GiB'][unit]}`;
};
export const active=['queued','probing','downloading','merge-wait','merging','verifying','pausing'];
const statusKeys:Record<string,string>={queued:'等待中',probing:'解析中',downloading:'下载中','merge-wait':'等待处理',merging:'处理中',verifying:'校验中',pausing:'正在暂停',paused:'已暂停',failed:'失败',completed:'已完成'};
export const statusNames:Record<string,string>=new Proxy(statusKeys,{get:(target,key)=>typeof key==='string'?t(target[key]||key):undefined});
