'use strict'
const {contextBridge,ipcRenderer,webUtils}=require('electron')
const request=(op,...args)=>ipcRenderer.invoke('studio:'+op,...args)
contextBridge.exposeInMainWorld('studioAPI',{
  importFiles:()=>request('import'),
  drop:files=>request('drop',Array.from(files,file=>webUtils.getPathForFile(file))),
  record:()=>request('record'),
  classic:()=>request('classic'),
  open:copy=>request('open',copy),
  template:(project,ids)=>request('template',project,ids),
  pack:(project,ids)=>request('pack',project,ids),
  locate:(id,project,ids)=>request('locate',id,project,ids),
  save:(project,ids,as)=>request('save',project,ids,as),
  reset:()=>request('reset'),
  finish:()=>request('finish'),
  backup:(project,ids)=>request('backup',project,ids),
  history:startup=>request('history',startup),
  restore:(key,remove)=>request('restore',key,remove),
  subtitle:(action,data)=>request('subtitle',action,data),
  export:(p,pictures,mode)=>request('export',p,pictures,mode),
  cancel:()=>request('cancel'),
  reveal:()=>request('reveal'),
  voice:data=>request('voice',data),
  dirty:state=>ipcRenderer.send('studio:dirty',state),
  listen:fn=>ipcRenderer.on('studio:event',(_,message)=>fn(message))
})
