'use strict'
const {app,BrowserWindow,dialog,ipcMain,protocol,net,shell,session}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const f=fs.promises
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const {randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process')
const media=require('./render')
const S=require('./model')
const home=path.dirname(process.execPath)
const recorder=path.join(home,'NowayShot.exe')
const files=new Map()
const D=require('./document')
const {Projects,adjacent}=require('./projects')
const projects=new Projects(app.getPath('userData'),{
  progress:value=>send('loading',value),
  prompt:async()=>0===(await dialog.showMessageBox(win,{type:'warning',message:'A previous editor left a lock on this project.',
    detail:'Only recover the lock if no other computer or Studio window is writing to this project.',
    buttons:['Recover lock','Cancel'],defaultId:1,cancelId:1})).response
})
let queue=Promise.resolve(),busy=0
function serial(fn){
  return (...args)=>{
    busy++
    const pending=queue.then(()=>fn(...args)).finally(()=>busy--)
    queue=pending.catch(()=>{})
    return pending
  }
}
function entries(ids){
  return ids.map(id=>{
    const a=files.get(id)
    if(!a||id===previewId)throw Error('Unknown project media.')
    return a
  })
}
function activate({project,assets,copy}){
  files.clear()
  previewId=null
  for(const a of assets)files.set(a.id,a)
  return {project,items:assets.map(present),copy}
}
let win,dirty=false,recording=false,task,exported,temp,previewId
protocol.registerSchemesAsPrivileged([{scheme:'noway',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true,corsEnabled:true}}])
app.setAppUserModelId('Noway.Shot.Studio')
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',()=>{if(win){win.show();win.restore();win.focus()}})
  app.whenReady().then(create).catch(err=>{dialog.showErrorBox('Studio failed to start',err.message);app.quit()})
}
function send(type,value){if(win&&!win.isDestroyed())win.webContents.send('studio:event',{type,value})}
function handle(name,fn){
  ipcMain.handle('studio:'+name,async(e,...args)=>{
    if(e.senderFrame!==win.webContents.mainFrame)throw Error('Invalid window')
    return fn(...args)
  })
}
function present(a){
  const {file,...publicData}=a
  return {...publicData,url:'noway://media/'+a.id}
}
const local=D.local
async function read(file,max=6000000){
  return (await D.readText(file,max)).replace(/^\uFEFF/,'')
}
async function importOne(file){
  file=local(file)
  const previous=Array.from(files.values()).find(a=>a.file===file&&a.id!==previewId&&!a.offline)
  if(previous)return previous
  const asset=await D.inspect(file)
  files.set(asset.id,asset)
  return asset
}
async function loadMedia(list){
  const items=[],warnings=[]
  if(list.length>200)throw Error('Import up to 200 files at once.')
  for(const file of list){
    send('loading',path.basename(file))
    try{items.push(present(await importOne(file)))}
    catch(e){warnings.push(path.basename(file)+' · '+e.message.slice(-160))}
  }
  return {items,warnings}
}
async function openRecorder(){
  if(recording||task)throw Error('Finish the active task first.')
  recording=true
  const token=randomUUID().replaceAll('-',''),dir=path.join(os.tmpdir(),'NowayStudio-'+token)
  try{
    await f.mkdir(dir)
    win.hide()
    await new Promise((resolve,reject)=>{
      const child=spawn(recorder,[],{cwd:path.dirname(recorder),stdio:'ignore',env:{...process.env,NOWAY_STUDIO_SESSION:token}})
      child.once('error',reject)
      child.once('exit',code=>code===0?resolve():reject(Error('Recorder closed unexpectedly. Check Recovery in the recorder.')))
    })
    win.show()
    const note=path.join(dir,'take.txt')
    if(!fs.existsSync(note))return null
    const [screen,webcam,warning]=(await read(note)).split(/\r?\n/)
    const result=await loadMedia([screen,...webcam?[webcam]:[]])
    if(warning)result.warnings.push(warning)
    return result
  }finally{
    recording=false
    if(!win.isDestroyed()){win.show();win.focus()}
    await f.rm(dir,{force:true,recursive:true}).catch(()=>{})
  }
}
function fileName(name){return String(name).replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,90)||'My video'}
async function choose(name,ext){
  const save=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('videos'),fileName(name)+'.'+ext),filters:[{name:'Noway Shot '+ext.toUpperCase(),extensions:[ext]}]})
  if(save.canceled)return
  const target=local(save.filePath)
  return target.toLowerCase().endsWith('.'+ext)?target:target+'.'+ext
}
async function exportVideo(raw,pictures,mode){
  if(task||recording)throw Error('Another job is running.')
  if(!['mp4','gif','preview'].includes(mode))throw Error('Unsupported format')
  const p=S.clean(raw,Array.from(files.values()))
  task=new AbortController()
  try{
    const dest=mode==='preview'?path.join(temp,randomUUID()+'.mp4'):await choose(p.name,mode)
    if(!dest)return null
    if(fs.existsSync(dest))throw Error('Choose a new file name. Existing files are protected.')
    const used=new Set([...p.clips,...p.layers].map(row=>row.asset).filter(Boolean))
    await D.verify(entries([...used]),task.signal)
    const stats=await media.render(p,Array.from(files.values()),pictures,mode,dest,task.signal,n=>send('progress',n))
    if(mode==='preview'){
      const old=files.get(previewId)
      if(old){files.delete(previewId);await f.rm(old.file,{force:true}).catch(()=>{})}
      previewId=randomUUID()
      files.set(previewId,{...stats,id:previewId,file:dest})
      return {url:'noway://media/'+previewId}
    }
    exported=dest
    return {name:path.basename(dest),width:stats.width,height:stats.height,duration:stats.duration}
  }finally{task=null}
}
function trusted(contents){return win&&contents===win.webContents}
async function create(){
  temp=await f.mkdtemp(path.join(os.tmpdir(),'Noway-preview-'))
  protocol.handle('noway',req=>{
    const url=new URL(req.url),a=files.get(url.pathname.slice(1))
    if(url.host!=='media'||!a||a.offline)return new Response(null,{status:404})
    const range=req.headers.get('range')
    return net.fetch(pathToFileURL(a.file).href,{headers:range?{Range:range}:{}})
  })
  session.defaultSession.setPermissionCheckHandler((wc,permission,origin,d)=>trusted(wc)&&permission==='media'&&d.mediaType==='audio')
  session.defaultSession.setPermissionRequestHandler((wc,permission,cb,d)=>cb(!!(trusted(wc)&&permission==='media'&&d.mediaTypes?.length===1&&d.mediaTypes[0]==='audio')))
  win=new BrowserWindow({width:1520,height:960,minWidth:960,minHeight:620,backgroundColor:'#111216',show:false,autoHideMenuBar:true,
    title:'Noway Shot Studio',icon:path.join(process.resourcesPath,'NowayShot.ico'),webPreferences:{preload:path.join(__dirname,'preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}})
  win.removeMenu()
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  win.webContents.on('will-attach-webview',e=>e.preventDefault())
  win.on('close',e=>{
    if(task||recording){e.preventDefault();send('error','Finish the recording or cancel your export first.');return}
    if(busy){e.preventDefault();send('error','Wait for the project operation to finish.');return}
    if(!dirty)return
    const result=dialog.showMessageBoxSync(win,{type:'question',message:'Save your project before closing?',buttons:['Save project','Keep editing','Discard changes'],cancelId:1,defaultId:0})
    if(result!==2){e.preventDefault();if(result===0)send('saveClose')}
    else{e.preventDefault();serial(async()=>{await projects.clearDrafts(projects.active);dirty=false})().then(()=>win.close(),err=>send('error',err.message))}
  })
  ipcMain.on('studio:dirty',(event,value)=>{if(trusted(event.sender))dirty=!!value})
  handle('import',async()=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'Video, audio and images',extensions:media.mediaTypes}]})
    return result.canceled?null:loadMedia(result.filePaths)
  })
  handle('drop',loadMedia)
  handle('record',openRecorder)
  handle('classic',async()=>{const result=await shell.openPath(recorder);if(result)throw Error(result)})
  handle('open',serial(async copy=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Studio projects and templates',extensions:['nshot','nstemplate']},{name:'Interrupted project saves',extensions:['tmp']}]})
    if(result.canceled)return
    const file=result.filePaths[0]
    const newer=await adjacent(file).catch(()=>null)
    if(newer){
      const answer=await dialog.showMessageBox(win,{message:'A complete temporary save was found.',
        detail:'Saved '+new Date(newer.time).toLocaleString()+'. Open a recovery copy to inspect it without changing the named project.',
        buttons:['Recover copy','Open named project','Cancel'],cancelId:2})
      if(answer.response===2)return
      if(answer.response===0)return activate(await projects.open(newer.file,true))
    }
    return activate(await projects.open(file,copy))
  }))
  handle('save',serial(async(p,ids,as)=>{
    const file=(!as&&projects.active.file)||await choose(p.name+(as?' - copy':''),'nshot')
    if(!file)return false
    if(as&&file===projects.active.file)throw Error('Choose a new name for the copy.')
    return projects.save(p,entries(ids),file)
  }))
  handle('template',serial(async(p,ids)=>{
    const file=await choose(p.name,'nstemplate')
    if(!file)return false
    await projects.template(p,entries(ids),file)
    return true
  }))
  handle('pack',serial(async(p,ids)=>{
    const result=await dialog.showOpenDialog(win,{title:'Choose a location for a new portable folder',properties:['openDirectory','createDirectory']})
    if(result.canceled)return
    const dir=await projects.pack(p,entries(ids),result.filePaths[0])
    shell.showItemInFolder(path.join(dir,'project.nshot'))
    return path.basename(dir)
  }))
  handle('locate',serial(async(id,project,ids)=>{
    const [old]=entries([id])
    if(!old.offline)throw Error('Only offline media can be reconnected.')
    const result=await dialog.showOpenDialog(win,{title:'Locate '+old.name,properties:['openFile'],filters:[{name:'Original media',extensions:media.mediaTypes}]})
    if(result.canceled)return
    const next=await D.inspect(result.filePaths[0],old)
    if(!old.sha256){
      const answer=await dialog.showMessageBox(win,{type:'warning',message:'This older project has no file fingerprint.',
        detail:'Check that '+path.basename(next.file)+' is the original for '+old.name+'.',buttons:['Use file','Cancel'],cancelId:1,defaultId:1})
      if(answer.response)return
    }
    const checked=D.clean(project,entries(ids).map(a=>a.id===id?next:a))
    if(!require('node:util').isDeepStrictEqual(checked,project))throw Error('This media would change your edits. Locate the original.')
    files.set(id,next)
    return present(next)
  }))
  handle('reset',serial(async()=>{await projects.reset();files.clear();previewId=null}))
  handle('backup',serial((p,ids)=>projects.backup(p,entries(ids))))
  handle('history',serial(startup=>projects.history(startup)))
  handle('restore',serial(async(key,remove)=>{
    const data=await projects.resolve(key,remove)
    if(data)return activate(data)
  }))
  handle('subtitle',async(action,body)=>{
    if(action==='open'){
      const r=await dialog.showOpenDialog(win,{filters:[{name:'Subtitles',extensions:['srt']}]})
      if(!r.canceled)return read(r.filePaths[0],1500000)
    }else{
      const file=await choose('Captions','srt')
      if(file){await f.writeFile(file,body,{flag:'wx'});return true}
    }
  })
  handle('voice',async data=>{
    if(!(data instanceof Uint8Array)||!data.length||data.length>250000000)throw Error('No usable microphone data.')
    const dir=path.join(app.getPath('videos'),'Noway Shot','Narration')
    await f.mkdir(dir,{recursive:true})
    const file=path.join(dir,'Narration '+Date.now()+'.m4a')
    const raw=path.join(temp,randomUUID()+'.webm')
    try{
      await f.writeFile(raw,data,{flag:'wx'})
      await media.run('ffmpeg',['-nostdin','-v','error','-n','-protocol_whitelist','file','-f','matroska','-i',raw,'-vn','-c:a','aac','-b:a','160k',file])
      return present(await importOne(file))
    }finally{await f.rm(raw,{force:true})}
  })
  handle('export',exportVideo)
  handle('cancel',()=>task?.abort())
  handle('reveal',()=>{if(exported)shell.showItemInFolder(exported)})
  handle('finish',()=>{if(!dirty)win.close()})
  await win.loadFile(path.join(__dirname,'index.html'))
  win.maximize()
  win.show()
}
app.on('window-all-closed',()=>app.quit())
app.on('will-quit',()=>{projects.close();if(temp)try{fs.rmSync(temp,{force:true,recursive:true})}catch{}})
