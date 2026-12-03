import {ArrowUpRight,RefreshCw,X} from 'lucide-react';
import type {UpdateStatus} from './types';
import {Button,Dialog,IconButton} from './ui';
import {t} from './i18n';

export function UpdateNotice({update,onDetails,onLater}:{update:UpdateStatus;onDetails:()=>void;onLater:()=>void}){
 return <div className="update-notice" role="status">
  <span className="update-symbol" aria-hidden="true"><RefreshCw size={16}/></span>
  <div><strong>{t('Nuvylen {0} 已发布',[update.version])}</strong><span>{t('查看更新内容，自行选择是否升级。')}</span></div>
  <Button onClick={onDetails}>{t('查看更新')}<ArrowUpRight size={14}/></Button>
  <IconButton label={t('稍后提醒')} onClick={onLater}><X size={16}/></IconButton>
 </div>;
}

export function UpdateDetails({update,currentVersion,busy,onClose,onOpen,onAction}:{update:UpdateStatus;currentVersion:string;busy:boolean;onClose:()=>void;onOpen:()=>void;onAction:(action:'later'|'ignore')=>void}){
 return <Dialog title={t('软件更新')} onClose={onClose} busy={busy}>
  <div className="dialog-body update-details">
   <h3>{t('Nuvylen {0} 已发布',[update.version])}</h3>
   <p className="update-installed">{t('当前版本 {0}',[currentVersion])}</p>
   <div className="release-notes" tabIndex={0} role="region" aria-label={t('更新内容')}>{update.summary||t('此版本未提供更新说明，请到发布页查看。')}</div>
   <p className="field-hint">{t('安装版请退出软件后覆盖安装；免安装版请退出后替换程序文件。设置和下载记录会保留。')}</p>
  </div>
  <footer className="dialog-footer update-footer">
   <Button disabled={busy} onClick={()=>onAction('ignore')}>{t('忽略此版本')}</Button>
   <Button disabled={busy} onClick={()=>onAction('later')}>{t('稍后提醒')}</Button>
   <Button kind="primary" disabled={busy} onClick={onOpen}>{t('前往下载')}<ArrowUpRight size={14}/></Button>
  </footer>
 </Dialog>;
}
