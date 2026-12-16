'use strict'
const fs=require('node:fs')
const f=fs.promises
const path=require('node:path')
const os=require('node:os')
const {randomUUID}=require('node:crypto')
const D=require('./document')
const exists=async file=>{try{await f.lstat(file);return true}catch(e){if(e.code==='ENOENT')return false;throw e}}
async function list(dir){
  try{return await f.readdir(dir)}catch(e){if(e.code==='ENOENT')return [];throw e}
}
async function write(file,data){
  await f.writeFile(file,data,{flag:'wx',mode:0o600,flush:true})
}
async function staged(file,snapshot,commit){
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{
    await write(tmp,snapshot.text)
    if((await D.read(tmp)).stamp!==snapshot.stamp)throw Error('The staged project failed validation.')
    await commit(tmp)
  }finally{await f.rm(tmp,{force:true}).catch(()=>{})}
}
async function createNew(file,snapshot){
  await staged(file,snapshot,async tmp=>{
    try{await f.link(tmp,file)}
    catch(e){
      if(!['EPERM','EXDEV','ENOTSUP','ENOSYS','EINVAL'].includes(e.code))throw e
      await f.copyFile(tmp,file,fs.constants.COPYFILE_EXCL)
      if((await D.read(file)).stamp!==snapshot.stamp)throw Error('Copy verification failed.')
    }
  })
}
const lockPath=file=>file+'.lock'
function owns(lock){
  return fs.readFileSync(lockPath(lock.file),'utf8')===lock.token
}
function release(lock){
  if(lock)try{if(owns(lock))fs.unlinkSync(lockPath(lock.file))}catch{}
}
async function acquire(file,prompt){
  const target=lockPath(file)
  const token=JSON.stringify({pid:process.pid,host:os.hostname(),key:randomUUID()})
  try{await write(target,token)}
  catch(e){
    if(e.code!=='EEXIST')throw e
    const previous=await D.readText(target,4096)
    let owner
    try{owner=JSON.parse(previous)}catch{}
    let busy=false
    if(owner?.host===os.hostname()&&Number.isSafeInteger(owner.pid)&&owner.pid>0){
      try{process.kill(owner.pid,0);busy=true}catch(err){busy=err.code!=='ESRCH'}
    }
    if(busy||!prompt||!await prompt())throw Error('Project is locked. Close its other editor or open a copy.')
    if(previous!==await D.readText(target,4096))throw Error('The lock changed. Try again.')
    await f.unlink(target)
    await write(target,token)
  }
  return {file,token}
}
async function adjacent(file){
  file=D.local(file)
  if(path.extname(file).toLowerCase()!=='.nshot')return
  const dir=path.dirname(file),prefix=path.basename(file)+'.'
  const matches=(await list(dir)).filter(name=>name.startsWith(prefix)&&/^[0-9a-f-]{36}\.tmp$/.test(name.slice(prefix.length)))
  if(!matches.length)return
  const source=await D.read(file),info=await f.stat(file)
  let best
  for(const name of matches){
    try{
      const entry=path.join(dir,name),stat=await f.lstat(entry)
      if(!stat.isFile()||stat.mtimeMs<info.mtimeMs||stat.mtimeMs<=best?.time)continue
      const next=await D.read(entry)
      if(source.stamp===next.stamp||next.doc.format!==source.doc.format)continue
      if(source.doc.format===2&&(next.doc.id!==source.doc.id||next.doc.parent!==source.doc.revision))continue
      best={file:entry,time:stat.mtimeMs}
    }catch{}
  }
  return best
}
function fresh(){return {id:randomUUID(),session:randomUUID()}}
const recordPattern=/^(\d+)-([0-9a-f-]{36})-([0-9a-f-]{36})\.(saved|draft|pending)$/
class Projects{
  constructor(dir,{progress,prompt,quick=false}={}){
    this.quick=quick
    this.root=path.join(dir,'Projects')
    this.active=fresh()
    this.progress=progress
    this.prompt=prompt
    this.choices=new Map()
    this.tick=0
  }
  close(){release(this.active.lock);this.active=fresh()}
  async switch(next,discard=true){
    const old=this.active
    this.active=next
    if(old.lock!==next.lock)release(old.lock)
    if(discard)await this.clearDrafts(old).catch(()=>{})
  }
  async reset(){await this.switch(fresh())}
  async open(file,copy=false){
    file=D.local(file)
    const source=await D.read(file)
    const {doc}=source
    let next=fresh()
    const editable=!copy&&doc.format===2&&doc.kind==='project'&&path.extname(file).toLowerCase()==='.nshot'
    if(editable){
      if((await f.lstat(file)).isSymbolicLink())throw Error('Open the original project or choose Open copy.')
      const lock=this.active.lock?.file===file?this.active.lock:await acquire(file,this.prompt)
      next={...next,id:doc.id,file,lock,stamp:source.stamp}
    }
    try{
      if(editable&&(await D.read(file)).stamp!==source.stamp)throw Error('Project changed while opening. Try again.')
      const data=await D.hydrate(doc,file,this.progress,this.quick)
      next.base=doc
      await this.switch(next,!copy)
      return {...data,copy:!editable}
    }catch(e){if(next.lock!==this.active.lock)release(next.lock);throw e}
  }
  async snapshot(state,kind,encoded,target){
    const dir=path.join(this.root,state.id)
    await f.mkdir(dir,{recursive:true})
    this.tick=Math.max(this.tick+1,Date.now())
    const name=[this.tick,state.session,encoded.doc.revision].join('-')
    const file=path.join(dir,name+'.'+kind)
    if(target)await write(path.join(dir,name+'.target'),target)
    await staged(file,encoded,tmp=>f.rename(tmp,file))
    return file
  }
  async entries(id){
    const dir=path.join(this.root,id),rows=[]
    for(const name of await list(dir)){
      const match=name.replace(/\.[a-f0-9-]{36}\.tmp$/,'').match(recordPattern)
      if(!match)continue
      const [_,time,session,revision,kind]=match
      const staged=name.endsWith('.tmp')
      if(staged&&kind==='saved')continue
      rows.push({file:path.join(dir,name),time:Number(time),session,revision,kind,staged})
    }
    return rows.sort((a,b)=>b.time-a.time)
  }
  async clearDrafts(state){
    for(const r of await this.entries(state.id)){
      if(r.kind==='draft'&&r.session===state.session)await f.rm(r.file,{force:true})
    }
  }
  async prune(id,kind){
    const seen=new Set()
    let size=0
    const limit=kind==='draft'?4:20
    for(const r of await this.entries(id)){
      if(r.kind!==kind||r.staged)continue
      let data
      try{data=await D.read(r.file)}catch{continue}
      const bytes=Buffer.byteLength(data.text)
      if(seen.has(r.revision)||seen.size>=limit||size+bytes>128*1024*1024)await f.rm(r.file,{force:true})
      else{seen.add(r.revision);size+=bytes}
    }
  }
  async backup(project,assets){
    const state=this.active
    const encoded=D.encode(state,project,assets)
    await this.snapshot(state,'draft',encoded)
    await this.prune(state.id,'draft')
    return encoded.doc.savedAt
  }
  async finishPending(file){
    await f.rename(file,file.replace(/pending$/,'saved'))
    await f.rm(file.replace(/pending$/,'target'),{force:true})
  }
  async save(project,assets,destination){
    const old=this.active
    const file=D.local(destination||old.file)
    const creating=old.file!==file
    if(creating&&await exists(file))throw Error('Choose a new name. Existing files are protected.')
    const state=creating?{...fresh(),file,base:old.base}:old
    const encoded=D.encode(state,project,assets)
    const lock=creating?await acquire(file,this.prompt):old.lock
    try{
      const check=async()=>{
        if(!owns(lock))throw Error('Project lock lost. Save a copy.')
        if(!creating){
          const current=await D.read(file)
          if(current.stamp!==state.stamp)throw Error('Project changed outside Studio. Save a copy.')
          return current
        }
      }
      const previous=await check()
      if(previous){
        const saved=(await this.entries(state.id)).find(r=>r.kind==='saved'&&r.revision===previous.doc.revision)
        const backup=saved&&await D.read(saved.file).catch(()=>null)
        if(backup?.stamp!==previous.stamp)await this.snapshot(state,'saved',previous)
      }
      const pending=await this.snapshot(state,'pending',encoded,file)
      if(creating){await check();await createNew(file,encoded)}
      else await staged(file,encoded,async tmp=>{await check();await f.rename(tmp,file)})
      await this.switch({...state,lock,base:encoded.doc,stamp:encoded.stamp})
      await this.finishPending(pending).catch(()=>{})
      await this.prune(state.id,'saved').catch(()=>{})
      return encoded.doc.revision
    }catch(e){if(creating)release(lock);throw e}
  }
  async history(startup=false){
    const rows=[],seen=new Set()
    let damaged=0
    this.choices.clear()
    const add=async(r,id)=>{
      try{
        let {doc,stamp}=await D.read(r.file)
        if(id&&(doc.id!==id||doc.revision!==r.revision))throw Error('Wrong revision')
        if(r.kind==='pending'&&!r.staged){
          try{
            const target=D.local(await D.readText(r.file.replace(/pending$/,'target'),32768))
            if((await D.read(target)).stamp===stamp){
              await this.finishPending(r.file)
              r.file=r.file.replace(/pending$/,'saved')
              r.kind='saved'
            }
          }catch{}
        }
        if(startup&&r.kind==='saved'||seen.has(stamp))return
        seen.add(stamp)
        const key=randomUUID()
        this.choices.set(key,{...r,stamp})
        rows.push({key,name:doc.project.name||'Untitled project',kind:r.kind,time:r.time,
          current:id===this.active.id,revision:doc.revision?.slice(0,8),count:doc.media.length})
      }catch{damaged++}
    }
    for(const id of await list(this.root)){
      if(!D.uuid.test(id))continue
      for(const row of await this.entries(id)){
        if(startup&&(row.kind==='saved'||row.kind==='draft'&&row.session===this.active.session))continue
        await add(row,id)
      }
    }
    const parent=path.dirname(this.root)
    for(const name of await list(parent)){
      if(!/^autosave\.nshot(?:\.[a-f0-9-]{36}\.tmp)?$/.test(name))continue
      const file=path.join(parent,name)
      await add({file,kind:'legacy',time:(await f.stat(file)).mtimeMs})
    }
    return {rows:rows.sort((a,b)=>b.time-a.time),damaged}
  }
  async resolve(key,remove=false){
    const row=this.choices.get(key)
    if(!row||(await D.read(row.file)).stamp!==row.stamp)throw Error('Refresh project history.')
    if(!remove)return this.open(row.file,true)
    if(row.kind==='saved')throw Error('Named backups are protected.')
    if(row.kind==='legacy')await f.rename(row.file,row.file+'.archived-'+randomUUID())
    else{
      await f.rm(row.file)
      if(row.kind==='pending'&&!row.staged)await f.rm(row.file.replace(/pending$/,'target'),{force:true})
    }
    this.choices.delete(key)
  }
  async template(project,assets,file){
    const encoded=D.encode({...fresh(),base:this.active.base,kind:'template'},project,assets)
    await createNew(D.local(file),encoded)
  }
  async pack(project,assets,folder){
    const state={...fresh(),base:this.active.base,kind:'portable'}
    const root=D.local(folder)
    const name=project.name.replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,60)
    const dest=path.join(root,'Noway - '+name+' - '+state.id.slice(0,8))
    const temp=await f.mkdtemp(path.join(root,'.noway-'))
    try{
      await f.mkdir(path.join(temp,'Media'))
      const rows=[]
      for(const [i,a] of assets.entries()){
        this.progress?.((i+1)+' / '+assets.length+' · '+a.name)
        if(a.offline||!a.sha256)throw Error('Locate offline media before packing · '+a.name)
        const file='Media/'+D.digest(a.id)+'.'+D.extension(a.file)
        const target=path.join(temp,file)
        await f.copyFile(a.file,target,fs.constants.COPYFILE_EXCL)
        if((await D.fingerprint(target)).sha256!==a.sha256)throw Error('Source changed · '+a.name)
        rows.push({...a,file})
      }
      const encoded=D.encode(state,project,rows)
      await createNew(path.join(temp,'project.nshot'),encoded)
      if(await exists(dest))throw Error('Package already exists. Retry.')
      await f.rename(temp,dest)
      return dest
    }finally{await f.rm(temp,{recursive:true,force:true}).catch(()=>{})}
  }
}
module.exports={Projects,adjacent}
