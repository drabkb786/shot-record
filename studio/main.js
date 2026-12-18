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
const tools=require('./media-tools')
const {Background}=require('./background')
let background
const {Projects,adjacent}=require('./projects')
const projects=new Projects(app.getPath('userData'),{
  quick:true,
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
  background.reset()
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
  const {file,canonical,...publicData}=a
  return {...publicData,folder:path.basename(path.dirname(file)),formats:tools.formats(a),url:'noway://media/'+a.id}
}
const local=D.local
async function read(file,max=6000000){
  return (await D.readText(file,max)).replace(/^\uFEFF/,'')
}
function report(done,total,name){
  send('mediaProgress',{done,total,name})
}
async function mediaTask(fn){
  if(task)throw Error('Another media job is running.')
  task=new AbortController()
  try{return await fn(task.signal)}
  finally{task=null}
}
async function importOne(file){
  const a=await D.inspect(local(file),{},new Map(),{quick:true})
  files.set(a.id,a)
  return a
}
async function loadMedia(list,root){
  if(!root&&list.length>200)throw Error('Import up to 200 files at once, or use Import folder.')
  return mediaTask(async signal=>{
    const known=[...files.values()].filter(a=>a.id!==previewId)
    const result=await tools.importBatch(list,known,signal,report)
    if(known.length+result.items.filter(a=>!files.has(a.id)).length>S.maxMedia)throw Error('The bin would exceed 10,000 files.')
    const items=result.items.map(a=>{
      files.set(a.id,a)
      const item=present(a)
      if(root)item.binFolder=path.join(path.basename(root)||'Imported',path.relative(root,path.dirname(a.file))).replaceAll('\\','/')
      return item
    })
    return {items,warnings:result.warnings}
  })
}
async function folderDialog(title){
  const choose=await dialog.showOpenDialog(win,{title,properties:['openDirectory']})
  if(!choose.canceled)return D.local(choose.filePaths[0])
}
async function createSource(id,format,fps){
  if(files.size-(files.has(previewId)?1:0)>=S.maxMedia)throw Error('The bin is full.')
  let a,list
  if(id){
    a=entries([id])[0]
    if(a.offline||!tools.formats(a).includes(format))throw Error('Choose a compatible online source.')
  }else{
    const picker=await dialog.showOpenDialog(win,{title:'Select one numbered image series',properties:['openFile','multiSelections'],filters:[{name:'Numbered stills',extensions:media.imageTypes}]})
    if(picker.canceled)return
    list=tools.sequenceOrder(picker.filePaths)
    format='mp4'
  }
  const name=a?path.parse(a.name).name+' - converted':list[0].stem+' sequence'
  const dest=await choose(name,format)
  if(!dest)return
  const result=await mediaTask(signal=>a?tools.convert(a,dest,signal,report):tools.sequence(list.map(r=>r.file),fps,dest,signal,report))
  files.set(result.id,result)
  return {items:[present(result)],warnings:[]}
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
    let tracks=[{role:'screen',name:path.basename(screen),offsetMs:0}]
    if(webcam)tracks.push({role:'camera',name:path.basename(webcam),offsetMs:0})
    const manifest=screen.replace(/\.mp4$/i,'.take.json')
    if(fs.existsSync(manifest)){
      const metadata=JSON.parse(await read(manifest,32768))
      tracks=S.takeTracks(metadata,path.basename(screen))
    }
    const result=await loadMedia(tracks.map(t=>path.join(path.dirname(screen),t.name)))
    if(!result.items.some(a=>a.name===tracks[0].name))throw Error('Screen recording unavailable. Open the saved file from the recorder folder.')
    result.tracks=tracks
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
  background=new Background(app.getPath('userData'),event=>send('mediaJob',event))
  temp=await f.mkdtemp(path.join(os.tmpdir(),'Noway-preview-'))
  protocol.handle('noway',async req=>{
    const url=new URL(req.url),a=files.get(url.pathname.slice(1))
    if(!a||a.offline)return new Response(null,{status:404})
    const file=url.host==='media'?a.file:background.pathFor(a,url.host)
    if(!file)return new Response(null,{status:404})
    const range=req.headers.get('range')
    const response=await net.fetch(pathToFileURL(file).href,{headers:range?{Range:range}:{}})
    const headers=new Headers(response.headers)
    headers.set('Access-Control-Allow-Origin','*')
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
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
  handle('drop',list=>loadMedia(list))
  handle('folder',serial(async()=>{
    const folder=await folderDialog('Import this folder and its subfolders')
    if(!folder)return
    const {root,files:list,skipped}=await mediaTask(signal=>tools.scan(folder,signal))
    if(!list.length)throw Error('No supported media found.')
    const result=await loadMedia(list,root)
    if(skipped)result.warnings.push(skipped+' inaccessible folders skipped.')
    return result
  }))
  handle('relink',serial(async(project,ids)=>{
    const root=await folderDialog('Find original media inside this folder')
    if(!root)return
    const result=await mediaTask(signal=>tools.relink(root,project,entries(ids),signal,report))
    for(const a of result.items)files.set(a.id,a)
    return {...result,items:result.items.map(present)}
  }))
  handle('convert',serial(createSource))
  handle('prepare',(ids,auto)=>background.prepare(entries(ids),auto===true))
  handle('proxy',(ids,action)=>{
    for(const a of entries(ids)){
      if(action==='build')background.schedule(a,'proxy')
      if(action==='cancel')background.cancel(a.id,'proxy')
    }
  })
  handle('forgetMedia',id=>{
    if(id===previewId)return
    background.cancel(id)
    files.delete(id)
  })
  handle('mediaStats',()=>background.stats())
  handle('clearMedia',serial(()=>background.clear()))
  handle('revealSource',id=>{
    const [a]=entries([id])
    if(!a.offline)shell.showItemInFolder(a.file)
  })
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
    const next=await D.inspect(result.filePaths[0],old,new Map(),{quick:true})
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
  handle('reset',serial(async()=>{await projects.reset();background.reset();files.clear();previewId=null}))
  handle('backup',serial((p,ids)=>projects.backup(p,entries(ids))))
  handle('history',serial(startup=>projects.history(startup)))
  handle('restore',serial(async(key,remove)=>{
    const data=await projects.resolve(key,remove)
    if(data)return activate(data)
  }))
  let frameRead
  handle('stillFrame',async(id,pos)=>{
    frameRead?.abort()
    const controller=frameRead=new AbortController()
    try{return await media.stillFrame(files.get(id),pos,controller.signal)}
    finally{if(frameRead===controller)frameRead=null}
  })
  handle('fxPreset',async(action,doc)=>{
    if(action==='open'){
      const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Noway effect or transition',extensions:['nfx']}]})
      if(r.canceled)return
      const file=local(r.filePaths[0])
      if(path.extname(file).toLowerCase()!=='.nfx')throw Error('Choose an .nfx preset.')
      return S.fx.preset(JSON.parse(await read(file,32768)))
    }
    if(action!=='save')throw Error('Unknown preset operation.')
    const data=S.fx.preset(doc),file=await choose(data.kind==='effect'?'Effect stack':'Transition','nfx')
    if(!file)return
    await f.writeFile(file,JSON.stringify(data),{flag:'wx'})
    return true
  })
  handle('look',async(action,grade)=>{
    if(action==='open'){
      const r=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Noway looks and 3D LUTs',extensions:['nlook','cube']}]})
      if(r.canceled)return
      const file=local(r.filePaths[0]),ext=path.extname(file).toLowerCase()
      if(ext==='.cube')return {lut:S.grade.cube(await read(file,20*1024*1024),path.basename(file))}
      if(ext!=='.nlook')throw Error('Choose a .cube or .nlook file.')
      const doc=JSON.parse(await read(file,256*1024))
      if(doc?.format!=='NowayLook/1')throw Error('Unsupported look file.')
      return {grade:S.grade.clean(doc.grade)}
    }
    if(!['save','cube'].includes(action))throw Error('Unsupported look action.')
    const data=S.grade.clean(grade)
    const file=await choose('Studio look',action==='cube'?'cube':'nlook')
    if(!file)return
    const body=action==='cube'?S.grade.exportCube(data):JSON.stringify({format:'NowayLook/1',grade:data})
    await f.writeFile(file,body,{flag:'wx'})
    return true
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
  handle('trackMotion',(p,id,box)=>mediaTask(signal=>media.trackMotion(p,Array.from(files.values()),id,box,signal,
    n=>report(n,100,'Tracking · '+n+'%'))))
  handle('matchSound',(reference,other)=>mediaTask(async signal=>{
    const [a,b]=entries([reference,other])
    return media.matchSound(a,b,signal)
  }))
  handle('export',exportVideo)
  handle('cancel',()=>task?.abort())
  handle('reveal',()=>{if(exported)shell.showItemInFolder(exported)})
  handle('finish',()=>{if(!dirty)win.close()})
  await win.loadFile(path.join(__dirname,'index.html'))
  win.maximize()
  win.show()
}
app.on('window-all-closed',()=>app.quit())
app.on('will-quit',()=>{background?.reset();projects.close();if(temp)try{fs.rmSync(temp,{force:true,recursive:true})}catch{}})
