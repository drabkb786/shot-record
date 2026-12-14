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
const drafts=path.join(app.getPath('userData'),'autosave.nshot')
let win,projectPath,dirty=false,recording=false,task,exported,temp,previewId,cache=Promise.resolve()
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
function local(file){
  if(typeof file!=='string'||!path.isAbsolute(file)||/^[\\/]{2}/.test(file)||file.includes('\0')||
    (process.platform==='win32'&&!/^[A-Za-z]:[\\/][^:]*$/.test(file)))throw Error('Choose media from a local drive.')
  return path.normalize(file)
}
async function read(file,max=6000000){
  if((await f.stat(file)).size>max)throw Error('File too large.')
  return (await f.readFile(file,'utf8')).replace(/^\uFEFF/,'')
}
async function importOne(file){
  file=local(file)
  const previous=Array.from(files.values()).find(a=>a.file===file&&a.id!==previewId)
  if(previous)return previous
  const asset=await media.inspect(file)
  if(asset.type==='video'&&file.endsWith('.mp4')){
    try{
      const raw=JSON.parse(await read(file.slice(0,-4)+'.nowayshot',40000000))
      if(raw.video===asset.name&&Array.isArray(raw.effects?.Points)){
        asset.clicks=raw.effects.Points.filter(p=>p?.Click&&p.T>=0&&p.X>=0&&p.X<=10000&&p.Y>=0&&p.Y<=10000)
          .slice(0,3000).map(p=>({t:p.T/1000,x:p.X/10000,y:p.Y/10000}))
      }
    }catch{}
  }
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
async function writeAtomic(file,text){
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{
    await f.writeFile(tmp,text,{flag:'wx'})
    await f.rename(tmp,file)
  }finally{await f.rm(tmp,{force:true}).catch(()=>{})}
}
function serialize(p,ids){
  const assets=[...new Set(ids)].map(id=>files.get(id)).filter(Boolean)
  const project=S.clean(p,assets)
  return JSON.stringify({project,media:assets.map(({id,file})=>({id,file}))})
}
async function readProject(file){
  const saved=JSON.parse(await read(file))
  if(!Array.isArray(saved.media)||saved.media.length>500||saved.project?.version!==1)throw Error('Invalid Studio file.')
  const entries=[],mapping=new Map()
  for(const row of saved.media){
    let src=local(row.file)
    if(!fs.existsSync(src)){
      const selected=await dialog.showOpenDialog(win,{title:'Locate missing media · '+path.basename(src),properties:['openFile'],filters:[{name:'Local media',extensions:media.mediaTypes}]})
      if(selected.canceled)throw Error('Open cancelled. Your current project was kept.')
      src=selected.filePaths[0]
    }
    send('loading',path.basename(src))
    const item=await importOne(src)
    mapping.set(row.id,item.id)
    entries.push(item)
  }
  for(const row of [...saved.project.clips,...saved.project.layers])if(row.asset)row.asset=mapping.get(row.asset)
  const project=S.clean(saved.project,entries)
  projectPath=file===drafts?null:file
  return {project,items:entries.map(present)}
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
    if(url.host!=='media'||!a)return new Response(null,{status:404})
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
    if(!dirty)return
    const result=dialog.showMessageBoxSync(win,{type:'question',message:'Save your project before closing?',buttons:['Save project','Keep editing','Discard changes'],cancelId:1,defaultId:0})
    if(result!==2){e.preventDefault();if(result===0)send('saveClose')}
    else try{fs.rmSync(drafts,{force:true})}catch{}
  })
  ipcMain.on('studio:dirty',(event,value)=>{if(trusted(event.sender))dirty=!!value})
  handle('import',async()=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'Video, audio and images',extensions:media.mediaTypes}]})
    return result.canceled?null:loadMedia(result.filePaths)
  })
  handle('drop',loadMedia)
  handle('record',openRecorder)
  handle('classic',async()=>{const result=await shell.openPath(recorder);if(result)throw Error(result)})
  handle('open',async()=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Noway Studio project',extensions:['nshot']}]})
    if(!result.canceled)return readProject(result.filePaths[0])
  })
  handle('save',async(p,ids,as)=>{
    const file=(!as&&projectPath)||await choose(p.name,'nshot')
    if(!file)return false
    await writeAtomic(file,serialize(p,ids))
    projectPath=file
    dirty=false
    await cache
    await f.rm(drafts,{force:true})
    return true
  })
  handle('reset',async()=>{await cache;projectPath=null;dirty=false;files.clear();await f.rm(drafts,{force:true})})
  handle('backup',(p,ids)=>{
    const data=serialize(p,ids)
    cache=cache.catch(()=>{}).then(()=>writeAtomic(drafts,data))
    return cache
  })
  handle('restore',async()=>{
    if(!fs.existsSync(drafts))return null
    const answer=await dialog.showMessageBox(win,{message:'Restore your last unsaved edit?',buttons:['Restore','Start fresh'],cancelId:1})
    if(answer.response===0)return readProject(drafts)
    await f.rm(drafts,{force:true})
  })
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
app.on('will-quit',()=>{if(temp)try{fs.rmSync(temp,{force:true,recursive:true})}catch{}})
