'use strict'
const f=require('node:fs/promises')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const D=require('./document')
const R=require('./render')
const T=require('./media-tools')
const suffix={thumb:'.png',wave:'.peaks',proxy:'.mp4'}
const owned=/^[0-9a-f]{64}(?:\.[a-f0-9-]{36})?\.(?:png|peaks|mp4|json)$/
function identity(a,kind){
  return D.digest(JSON.stringify([1,kind,a.sha256,a.type,D.extension(a.file),a.videoIndex,a.audioIndex,
    a.rotation,a.width,a.height,a.duration,a.rate,a.timeBase,a.audioBase]))
}
async function build(a,kind,file,signal,progress){
  if(kind==='proxy')return T.proxy(a,file,signal,progress)
  if(kind==='thumb')await f.writeFile(file,await R.thumbnail(a.file,a,signal),{flag:'wx'})
  if(kind==='wave')await f.writeFile(file,JSON.stringify(await R.waveform(a.file,a,signal)),{flag:'wx'})
  return {}
}
async function readPeaks(file){
  const peaks=JSON.parse(await D.readText(file,8192))
  if(!Array.isArray(peaks)||peaks.length!==1024||!peaks.every(v=>Number.isInteger(v)&&v>=0&&v<=100))throw Error('Invalid waveform.')
  return peaks
}
class Background{
  constructor(root,notify,limit=2*1024**3){
    this.dir=path.join(D.local(root),'MediaCache-v1')
    this.notify=notify
    this.limit=limit
    this.jobs=new Map()
    this.running=new Set()
    this.waiting=[]
    this.epoch=0
    this.ready=this.init()
    this.ready.catch(()=>{})
  }
  async init(){
    await f.mkdir(this.dir,{recursive:true})
    for(const name of await f.readdir(this.dir)){
      if(owned.test(name)&&name.split('.').length===3)await f.rm(path.join(this.dir,name),{force:true}).catch(()=>{})
    }
    await this.prune()
  }
  async inventory(){
    const rows=[]
    for(const name of await f.readdir(this.dir)){
      if(!owned.test(name)||name.split('.').length!==2)continue
      const file=path.join(this.dir,name)
      const stat=await f.lstat(file).catch(()=>null)
      if(stat?.isFile())rows.push({key:name.split('.')[0],file,bytes:stat.size,time:stat.mtimeMs})
    }
    return rows
  }
  async prune(){
    const rows=await this.inventory()
    let used=rows.reduce((n,row)=>n+row.bytes,0)
    for(const row of rows.sort((a,b)=>a.time-b.time)){
      if(used<=this.limit)break
      if(this.jobs.has(row.key))continue
      await f.rm(row.file,{force:true})
      used-=row.bytes
    }
    return used
  }
  async stats(){
    await this.ready
    const rows=await this.inventory()
    return {bytes:rows.reduce((n,r)=>n+r.bytes,0),active:this.running.size,waiting:this.waiting.length}
  }
  signal(job,status,detail={},ids=job.ids){
    job.status=status
    job.detail=detail
    if(this.jobs.get(job.key)!==job||!job.ids.size)return
    this.notify({kind:job.kind,status,ids:[...ids],hash:job.asset.sha256,...detail})
  }
  schedule(a,kind){
    if(a.offline||!a.sha256||!Object.hasOwn(suffix,kind))return
    if(kind==='proxy'&&a.type!=='video'||kind==='thumb'&&a.type==='audio'||kind==='wave'&&!a.audio)return
    const key=identity(a,kind)
    const old=this.jobs.get(key)
    if(old&&!['failed','cancelled'].includes(old.status)){
      old.ids.add(a.id)
      this.signal(old,old.status,old.detail,[a.id])
      return
    }
    const job={key,asset:a,kind,ids:new Set([a.id]),controller:new AbortController(),epoch:this.epoch}
    this.jobs.set(key,job)
    this.waiting.push(job)
    this.signal(job,'queued')
    this.pump()
  }
  prepare(assets,auto){
    for(const a of assets){
      this.schedule(a,'thumb')
      this.schedule(a,'wave')
      if(auto&&a.type==='video'&&(Math.max(a.width,a.height)>1280||!['h264','vp8','vp9','av1'].includes(a.codec)))this.schedule(a,'proxy')
    }
  }
  cancel(id,kind){
    for(const job of this.jobs.values()){
      if(!job.ids.has(id)||kind&&job.kind!==kind)continue
      if(job.status!=='ready')this.notify({ids:[id],kind:job.kind,hash:job.asset.sha256,status:'cancelled'})
      job.ids.delete(id)
      if(!job.ids.size){
        this.jobs.delete(job.key)
        job.controller.abort()
      }
    }
    this.waiting=this.waiting.filter(j=>j.ids.size)
  }
  reset(){
    this.epoch++
    for(const job of this.jobs.values())job.controller.abort()
    this.jobs.clear()
    this.waiting=[]
  }
  async clear(){
    this.reset()
    await this.ready
    await Promise.allSettled([...this.running].map(j=>j.promise))
    for(const r of await this.inventory())await f.rm(r.file,{force:true})
  }
  pathFor(asset,kind){
    if(!asset.sha256||!['proxy','thumb'].includes(kind))return
    const job=this.jobs.get(identity(asset,kind))
    if(job?.status==='ready'&&job.ids.has(asset.id))return job.file
  }
  pump(){
    while(this.waiting.length&&this.running.size<2){
      const proxyBusy=[...this.running].some(j=>j.kind==='proxy')
      const at=this.waiting.findIndex(j=>j.kind!=='proxy'||!proxyBusy)
      if(at<0)return
      const job=this.waiting.splice(at,1)[0]
      this.running.add(job)
      this.signal(job,'running',{progress:0})
      job.promise=this.process(job).then(result=>this.signal(job,'ready',result)).catch(err=>{
        this.signal(job,job.controller.signal.aborted?'cancelled':'failed',{error:err.message.slice(-200)})
      }).finally(()=>{
        this.running.delete(job)
        this.pump()
      })
    }
  }
  async process(job){
    await this.ready
    const {asset:a,key,kind}=job,signal=job.controller.signal
    signal.throwIfAborted()
    const file=path.join(this.dir,key+suffix[kind]),manifest=path.join(this.dir,key+'.json')
    job.file=file
    const id=key+'.'+randomUUID()
    const tmp=path.join(this.dir,id+suffix[kind]),note=path.join(this.dir,id+'.json')
    const current=async()=>{
      signal.throwIfAborted()
      const stat=await f.stat(a.file)
      if(stat.size!==a.bytes||stat.mtimeMs!==a.mtime)await D.verify([a],signal)
    }
    await current()
    try{
      const meta=JSON.parse(await D.readText(manifest,4096))
      if(meta.key===key&&(await f.lstat(file)).isFile()&&(await D.fingerprint(file,signal)).sha256===meta.digest){
        const wave=kind==='wave'?await readPeaks(file):undefined
        signal.throwIfAborted()
        await f.utimes(file,new Date(),new Date()).catch(()=>{})
        return {cached:true,wave,width:meta.width,height:meta.height}
      }
    }catch{signal.throwIfAborted()}
    try{
      const result=await build(a,kind,tmp,signal,n=>{
        if(n!==job.detail?.progress)this.signal(job,'running',{progress:n})
      })
      await current()
      const stamp=await D.fingerprint(tmp,signal)
      if(!stamp.bytes)throw Error('Empty cache file.')
      const wave=kind==='wave'?await readPeaks(tmp):undefined
      await f.writeFile(note,JSON.stringify({key,...result,digest:stamp.sha256}),{flag:'wx'})
      signal.throwIfAborted()
      await f.rename(tmp,file)
      await f.rename(note,manifest)
      if(kind==='proxy')await this.prune().catch(()=>{})
      return {cached:false,wave,...result}
    }finally{
      await Promise.all([tmp,note].map(p=>f.rm(p,{force:true}).catch(()=>{})))
    }
  }
}
module.exports={Background,identity}
