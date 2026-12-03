// Keep native lifecycle behavior independently testable; no renderer-only exit flags.
export function installTray({app,window,Tray,Menu,icon,getCloseBehavior,hasConsent,isQuitting,translate=value=>value}){
  let tray;
  const show=()=>{if(window.isDestroyed())return;if(window.isMinimized())window.restore();window.show();window.focus();};
  const refresh=()=>{if(tray&&!tray.isDestroyed())tray.setContextMenu(Menu.buildFromTemplate([{label:translate('打开 Nuvylen'),click:show},{type:'separator'},{label:translate('退出 Nuvylen'),click:()=>app.quit()}]));};
  try{
    tray=new Tray(icon);tray.setToolTip('Nuvylen');
    refresh();
    tray.on('click',show);tray.on('double-click',show);
  }catch{tray?.destroy();tray=null;}
  window.on('close',event=>{
    if(isQuitting())return;
    if(tray&&!tray.isDestroyed()&&hasConsent()&&getCloseBehavior()==='tray'){event.preventDefault();window.hide();}
    else{event.preventDefault();app.quit();}
  });
  app.on('activate',show);
  return {show,refresh,available:()=>Boolean(tray&&!tray.isDestroyed()),destroy:()=>tray?.destroy()};
}
