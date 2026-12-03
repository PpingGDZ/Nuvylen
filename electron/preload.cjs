const { contextBridge, ipcRenderer } = require('electron');
const channels=['snapshot','taskDetails','checkTaskFiles','taskMenu','replaceTaskLink','updateTaskHeaders','renameTask','addTasks','taskAction','saveSettings','chooseDirectory','inspect','forgetSourcePage','saveSourceRule','deleteSourceRules','clearSourceRules','programStatus','repairProgram','importComponentPack','saveFeedback','openFeedbackFolder','acceptTerms','quitApp','openNotices','openFolder','importText','windowAction'];
const api={};for(const name of channels)api[name]=(...args)=>ipcRenderer.invoke(`app:${name}`,...args);
api.saveLanguage=value=>ipcRenderer.invoke('app:saveLanguage',value);
for(const name of ['checkUpdates','openUpdatePage','updateAction'])api[name]=(...args)=>ipcRenderer.invoke(`app:${name}`,...args);
api.onChange=callback=>{const listener=()=>callback();ipcRenderer.on('app:changed',listener);return()=>ipcRenderer.removeListener('app:changed',listener);};
api.onComponentProgress=callback=>{const listener=(_event,progress)=>callback(progress);ipcRenderer.on('app:component-progress',listener);return()=>ipcRenderer.removeListener('app:component-progress',listener);};
contextBridge.exposeInMainWorld('desktop',api);
