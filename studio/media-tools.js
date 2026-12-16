'use strict'
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs')
const f=fs.promises
const {randomUUID}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const D=require('./document')
const R=require('./render')
const S=require('./model')
const ff=['-hide_banner','-nostdin','-loglevel','error','-xerror','-n','-protocol_whitelist','file','-threads','2']
const h264=['-c:v','libx264','-threads','2','-preset','veryfast','-pix_fmt','yuv420p']
const aac=['-c:a','aac','-b:a','192k']
const fast=['-movflags','+faststart','-f','mp4']
async function scan(folder,signal,limit=S.maxMedia){
  const root=await f.realpath(D.local(folder))
  const dirs=[root],files=[]
  let skipped=0
  for(let index=0;index<dirs.length;index++){
    signal?.throwIfAborted()
    let list
    try{list=await f.readdir(dirs[index],{withFileTypes:true})}
    catch(e){if(!index)throw e;skipped++;continue}
    for(const entry of list){
      if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue
      const file=path.join(dirs[index],entry.name)
      if(entry.isDirectory()){
        if(dirs.length>=10000)throw Error('Choose a smaller folder to scan.')
        dirs.push(file)
      }else if(entry.isFile()){
        try{D.extension(file)}catch{continue}
        if(files.length>=limit)throw Error('Too many media files. Choose a smaller folder.')
        files.push(file)
      }
    }
  }
  files.sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
  return {files,root,skipped}
}
async function importBatch(paths,known,signal,report=()=>{}){
  const items=[],warnings=[],cache=new Map()
  const input=[...new Set(paths.map(D.local))]
  const canonical=[]
  let cursor=0
  async function resolvePaths(){
    while(cursor<input.length){
      signal?.throwIfAborted()
      const i=cursor++,file=input[i]
      try{
        D.extension(file)
        canonical[i]=D.local(await f.realpath(file))
      }catch(e){warnings.push(path.basename(file)+' · '+e.message.slice(-160))}
    }
  }
  await Promise.all([resolvePaths(),resolvePaths(),resolvePaths()])
  const key=file=>process.platform==='win32'?file.toLowerCase():file
  const seen=new Set()
  const unique=canonical.filter(file=>{
    if(!file||seen.has(key(file)))return false
    seen.add(key(file))
    return true
  })
  const byPath=new Map(known.filter(a=>!a.offline).map(a=>[key(a.canonical||a.file),a]))
  let i=0,done=0
  async function worker(){
    while(i<unique.length){
      signal?.throwIfAborted()
      const pos=i++,file=unique[pos]
      try{
        const existing=byPath.get(key(file))
        if(existing){
          await D.verify([existing],signal)
          items[pos]=existing
        }else items[pos]=await D.inspect(file,{},cache,{quick:true,signal})
      }catch(e){
        signal?.throwIfAborted()
        warnings.push(path.basename(file)+' · '+e.message.slice(-160))
      }
      report(++done,unique.length,path.basename(file))
    }
  }
  await Promise.all([worker(),worker(),worker()])
  return {items:items.filter(Boolean),warnings}
}
async function relink(folder,project,items,signal,report=()=>{}){
  const need=new Map(),sizes=new Set()
  const missing=items.filter(a=>a.offline)
  for(const a of missing){
    if(!a.sha256)continue
    if(!need.has(a.sha256))need.set(a.sha256,[])
    need.get(a.sha256).push(a)
    sizes.add(a.bytes)
  }
  if(!need.size)throw Error('No offline items with fingerprints. Use Locate for older projects.')
  const {files,skipped}=await scan(folder,signal,50000)
  const changes=new Map(),cache=new Map()
  let failed=skipped,hashed=0
  for(const [i,file] of files.entries()){
    if(!need.size)break
    signal?.throwIfAborted()
    report(i+1,files.length,path.basename(file))
    try{
      const info=await f.stat(file)
      if(!sizes.has(info.size)&&!sizes.has(undefined))continue
      hashed++
      const key=(await D.fingerprint(file,signal)).sha256
      const rows=need.get(key)
      if(!rows)continue
      const next=await D.inspect(file,rows[0],cache,{quick:true,signal})
      if(rows.some(a=>next.type!==a.type||a.audio&&!next.audio))continue
      for(const row of rows)changes.set(row.id,{...next,id:row.id,name:row.name,clicks:row.clicks??next.clicks})
      need.delete(key)
    }catch(e){signal?.throwIfAborted();failed++}
  }
  signal?.throwIfAborted()
  const checked=D.clean(project,items.map(a=>changes.get(a.id)||a))
  if(!isDeepStrictEqual(checked,project))throw Error('Reconnecting these files would change the edit. No changes applied.')
  return {items:[...changes.values()],missing:missing.length-changes.size,hashed,failed}
}
async function output(dest,signal,build){
  dest=D.local(dest)
  if(fs.existsSync(dest))throw Error('Choose a new file. Existing files are protected.')
  const tmp=path.join(path.dirname(dest),'.noway-'+randomUUID()+path.extname(dest))
  try{
    signal?.throwIfAborted()
    await build(tmp)
    const checked=await D.inspect(tmp,{},new Map(),{quick:true,signal})
    signal?.throwIfAborted()
    try{await f.link(tmp,dest)}
    catch(e){
      if(e.code==='EEXIST')throw Error('Choose a new file. Existing files are protected.')
      await f.copyFile(tmp,dest,fs.constants.COPYFILE_EXCL)
    }
    return {...checked,file:dest,name:path.basename(dest)}
  }finally{await f.rm(tmp,{force:true}).catch(()=>{})}
}
function formats(a){
  const options=[]
  if(a.type==='video')options.push('mp4')
  if(a.audio)options.push('wav','m4a')
  if(a.type!=='audio')options.push('png','jpg')
  return options
}
async function convert(a,dest,signal,report=()=>{}){
  const ext=D.extension(dest)
  if(!formats(a).includes(ext))throw Error('This format is unavailable for this source.')
  await D.verify([a],signal)
  const recipe={
    mp4:['-map','0:'+a.videoIndex,...(a.audio?['-map','0:'+a.audioIndex,...aac]:[]),'-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2',...h264,'-crf','17','-fps_mode','passthrough',...fast],
    wav:['-map','0:'+a.audioIndex,'-c:a','pcm_s16le','-ar','48000'],
    m4a:['-map','0:'+a.audioIndex,...aac,...fast],
    png:['-map','0:'+a.videoIndex,'-frames:v','1','-c:v','png','-threads','1','-update','1'],
    jpg:['-map','0:'+a.videoIndex,'-frames:v','1','-c:v','mjpeg','-threads','1','-q:v','2','-update','1']
  }[ext]
  return output(dest,signal,async tmp=>{
    await R.run('ffmpeg',[...ff,'-i',a.file,...recipe,'-progress','pipe:1',tmp],{signal,onProgress:t=>report(t,a.duration,a.name)})
    const result=await R.probe(tmp,signal)
    if(ext==='mp4'&&(result.codec!=='h264'||a.audio&&!result.audio))throw Error('Invalid converted video.')
    if(['wav','m4a'].includes(ext)&&!result.audio)throw Error('Invalid converted audio.')
    if(result.type!=='image'&&Math.abs(result.duration-a.duration)>.25)throw Error('Unexpected converted duration.')
    await D.verify([a],signal)
  })
}
function sequenceOrder(list){
  if(list.length<2||list.length>10000)throw Error('Select 2 to 10,000 numbered images.')
  const rows=list.map(file=>{
    file=D.local(file)
    const ext=D.extension(file)
    const m=path.parse(file).name.match(/^(.*?)(\d+)$/)
    if(!m||!R.imageTypes.includes(ext)||!Number.isSafeInteger(+m[2]))throw Error('Use numbered images such as frame001.png.')
    return {file,ext,dir:path.dirname(file),stem:m[1],n:+m[2]}
  }).sort((a,b)=>a.n-b.n)
  const first=rows[0]
  if(rows.some((r,i)=>r.dir!==first.dir||r.stem!==first.stem||r.ext!==first.ext||r.n!==first.n+i))
    throw Error('Choose one image series with the same extension and no gaps or duplicate numbers.')
  return rows
}
async function sequence(files,fps,dest,signal,report=()=>{}){
  const rows=sequenceOrder(files)
  if(!Number.isInteger(fps)||fps<1||fps>60||rows.length/fps<.04)throw Error('Select 1–60 fps with at least 40 ms of images.')
  if(D.extension(dest)!=='mp4')throw Error('Choose a new MP4 file.')
  return output(dest,signal,async tmp=>{
    const work=await f.mkdtemp(path.join(os.tmpdir(),'noway-frames-'))
    try{
      const ext=rows[0].ext
      for(const [i,r] of rows.entries()){
        signal?.throwIfAborted()
        const to=path.join(work,String(i).padStart(6,'0')+'.'+ext)
        try{await f.link(r.file,to)}catch{await f.copyFile(r.file,to,fs.constants.COPYFILE_EXCL)}
        if(i%25===0)report(i,2*rows.length,'Preparing images')
      }
      await R.run('ffmpeg',[...ff,'-framerate',String(fps),'-start_number','0','-i',path.join(work,'%06d.'+ext),
        '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2',...h264,'-crf','14',...fast,'-progress','pipe:1',tmp],
        {signal,onProgress:t=>report(rows.length+t*fps,2*rows.length,'Encoding frames')})
      const info=await R.probe(tmp,signal)
      if(info.frames!==rows.length||Math.abs(info.duration-rows.length/fps)>.01)throw Error('Frame count or timing changed. Check the image series.')
    }finally{await f.rm(work,{force:true,recursive:true})}
  })
}
async function proxy(a,dest,signal,progress){
  const angle=Math.abs(a.rotation)%180
  const w=angle===90?a.height:a.width,h=angle===90?a.width:a.height
  const factor=Math.min(1,640/Math.max(w,h),360/Math.min(w,h))
  const even=n=>Math.max(2,2*Math.round(n*factor/2))
  const width=even(w),height=even(h)
  await R.run('ffmpeg',[...ff,'-i',a.file,'-map','0:'+a.videoIndex,...(a.audio?['-map','0:'+a.audioIndex,'-c:a','aac','-b:a','128k']:[]),
    '-vf','scale='+width+':'+height+':flags=fast_bilinear',...h264,'-crf','25','-g','15','-bf','0','-fps_mode','passthrough',
    ...fast,'-progress','pipe:1',dest],{signal,onProgress:t=>progress(Math.min(99,Math.floor(t/a.duration*100)))})
  const p=await R.probe(dest,signal)
  if(p.width!==width||p.height!==height||p.audio!==a.audio||p.codec!=='h264'||Math.abs(p.duration-a.duration)>.12||
    a.frames&&p.frames&&p.frames!==a.frames)throw Error('Proxy timing or stream verification failed.')
  await R.run('ffmpeg',[...ff,'-i',dest,'-frames:v','1','-f','null','-'],{signal})
  return {width,height,duration:p.duration,frames:p.frames}
}
module.exports={scan,importBatch,relink,formats,convert,sequenceOrder,sequence,proxy}
