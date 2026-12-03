import {t} from '../shared/i18n.mjs';
export function editMenuEntries(){
 return [
  {role:'undo',label:t('撤销')},{role:'redo',label:t('重做')},{type:'separator'},
  {role:'cut',label:t('剪切')},{role:'copy',label:t('复制')},{role:'paste',label:t('粘贴')},
  {type:'separator'},{role:'selectAll',label:t('全选')},
 ];
}
