import {t} from './i18n';
import {AudioLines,Box,FileText,Play} from 'lucide-react';
import type {Task} from './types';
import {mediaCategory} from '../shared/file-types.mjs';
import {fileExtension} from '../shared/task-presentation.mjs';

export default function FileArtwork({task}:{task:Task}){
 const category=mediaCategory(task),extension=fileExtension(task);
 const label=extension&&extension.length<=4?extension:category==='video'?t("视频"):category==='audio'?t("音频"):t("文件");
 const Icon=category==='video'?Play:category==='audio'?AudioLines:['zip','rar','7z','exe','msi','apk'].includes(extension)?Box:FileText;
 return <span className={`file-art file-art-${category}`} aria-hidden="true" data-file-type={label}>
  <svg className="file-sheet" viewBox="0 0 40 44" fill="none"><path className="file-sheet-surface" d="M9 2.5h15l9.5 9.5v25.5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-31a4 4 0 0 1 4-4Z"/><path className="file-sheet-fold" d="M24 2.5V9a3 3 0 0 0 3 3h6.5"/></svg>
  <Icon className="file-sheet-symbol"/>
  <span className="file-sheet-type">{label.toUpperCase()}</span>
 </span>;
}
