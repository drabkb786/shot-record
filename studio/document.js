'use strict'
const fs=require('node:fs')
const f=fs.promises
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const S=require('./model')
const media=require('./render')
const maxBytes=32*1024*1024,maxItems=S.maxMedia
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const hash=/^[0-9a-f]{64}$/
function local(file){
  if(typeof file!=='string'||!path.isAbsolute(file)||/^[\\/]{2}/.test(file)||file.includes('\0')||
    (process.platform==='win32'&&!/^[A-Za-z]:[\\/][^:]*$/.test(file)))throw Error('Choose a file from a local drive.')
  return path.normalize(file)
}
function extension(file){
  const ext=path.extname(file).slice(1).toLowerCase()
  if(!media.mediaTypes.includes(ext)||file.toLowerCase().endsWith('.partial.mp4'))throw Error('Unsupported media path.')
  return ext
}
function digest(data){return createHash('sha256').update(data).digest('hex')}
async function fingerprint(file,signal){
  signal?.throwIfAborted()
  const before=await f.stat(file)
  if(!before.isFile())throw Error('Expected a media file.')
  const h=createHash('sha256')
  for await(const chunk of fs.createReadStream(file,{highWaterMark:Math.max(4096,Math.min(before.size,1024*1024)),signal}))h.update(chunk)
  const after=await f.stat(file)
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ino!==after.ino)throw Error('Source changed while reading.')
  return {bytes:before.size,mtime:before.mtimeMs,sha256:h.digest('hex')}
}
async function readText(file,max=maxBytes){
  const fd=await f.open(file,'r')
  try{
    const info=await fd.stat()
    if(!info.isFile()||info.size>max)throw Error('Project exceeds the file size limit.')
    const buf=Buffer.alloc(info.size+1)
    let count=0
    while(count<buf.length){
      const {bytesRead}=await fd.read(buf,count,buf.length-count,count)
      if(!bytesRead)break
      count+=bytesRead
    }
    if(count!==info.size)throw Error('File changed while opening. Retry.')
    return buf.toString('utf8',0,count)
  }finally{await fd.close()}
}
function streamInfo(a){
  const keys=['format','bitrate','videoIndex','audioIndex','videoStart','audioStart','rate','timeBase','audioBase','frames','pixelFormat','sampleRate','channels']
  return Object.fromEntries(keys.filter(k=>Number.isFinite(a[k])||typeof a[k]==='string'&&a[k].length<100).map(k=>[k,a[k]]))
}
function placeholder(row,p){
  const ext=extension(row.file)
  const type=row.type||(['png','jpg','jpeg','webp','bmp'].includes(ext)?'image':
    ['mp3','wav','aac','m4a','flac','ogg','opus'].includes(ext)?'audio':'video')
  const used=row.duration?[]:[...p.clips,...p.layers].filter(c=>c.asset===row.id)
  const duration=row.duration??Math.max(5,...used.map(c=>c.out??((c.offset||0)+c.len)))
  return {...streamInfo(row),id:row.id,name:row.name||path.basename(row.file),type,duration,audio:row.audio??type!=='image',
    width:row.width||0,height:row.height||0,codec:row.codec||'',audioCodec:row.audioCodec||'',rotation:row.rotation||0,
    bytes:row.bytes,mtime:row.mtime,sha256:row.sha256,clicks:row.clicks,offline:true}
}
function clean(p,items){
  if(p.markers!==undefined&&(!Array.isArray(p.markers)||p.markers.length>999||
    p.markers.some(n=>!Number.isFinite(n)||n<0||n>86400)))throw Error('Invalid markers or more than 999 markers.')
  for(const c of p.clips){
    if(c.look!=null&&!S.filters.includes(c.look)||c.transition!=null&&!S.transitions.includes(c.transition))
      throw Error('This project uses a newer effect. Open it with a compatible Studio version.')
  }
  for(const c of [...p.clips,...p.layers]){
    if(c.cutFx&&S.fx.byName.get(c.transition)?.id!==c.cutFx.id)throw Error('The transition and its controls do not match.')
    if(c.audioFx!=null&&!S.audioFx.includes(c.audioFx))throw Error('Unsupported audio effect. Update Studio to open this project.')
  }
  return S.clean({...p,version:1},items)
}
function decode(text){
  if(Buffer.byteLength(text)>maxBytes)throw Error('The project exceeds 32 MiB. Keep the last save and reduce its size.')
  const doc=JSON.parse(text.replace(/^\uFEFF/,''))
  const p=doc?.project
  const legacy=doc?.format===undefined&&p?.version===1
  if(!legacy){
    if(doc?.format!==2||!(p?.version===2||p?.version===3&&p.edit||p?.version===6&&[...p.clips||[],...p.layers||[]].some(c=>c.vfx||c.cutFx)||p?.version===5&&[...p.clips||[],...p.layers||[]].some(c=>c.grade)||p?.version===4&&[...p.clips||[],...p.layers||[]].some(c=>c.motion)))throw Error('Unsupported Studio version. Open in a compatible version. The file was left unchanged.')
    const {checksum,...body}=doc
    if(digest(JSON.stringify(body))!==checksum)throw Error('Project checksum failed. Open a verified copy from Projects.')
    if(!uuid.test(doc.id)||!uuid.test(doc.revision)||!(doc.parent===null||uuid.test(doc.parent))||
      !['project','template','portable'].includes(doc.kind)||!Number.isSafeInteger(doc.savedAt))throw Error('Invalid project identity.')
  }
  if(!Array.isArray(doc.media)||doc.media.length>maxItems)throw Error('A project supports up to 10,000 media items.')
  if(!Array.isArray(p.clips)||!Array.isArray(p.layers)||p.clips.length>200||p.layers.length>800)throw Error('Invalid timeline.')
  const ids=new Set()
  const items=doc.media.map(row=>{
    if(typeof row?.id!=='string'||!/^[a-z0-9-]{1,64}$/i.test(row.id)||ids.has(row.id))throw Error('Invalid or duplicate media ID.')
    ids.add(row.id)
    if(!legacy&&doc.kind==='portable'){
      if(!/^Media\/[a-f0-9]{64}\.[a-z0-9]+$/.test(row.file)||!row.sha256)throw Error('Invalid portable media path.')
    }else local(row.file)
    if(row.sha256!==undefined&&!hash.test(row.sha256))throw Error('Invalid media fingerprint.')
    if(!legacy&&(!['audio','video','image'].includes(row.type)||typeof row.name!=='string'||typeof row.audio!=='boolean'||
      !Number.isFinite(row.duration)||row.duration<.04||row.duration>86400))throw Error('Invalid media metadata.')
    if(row.clicks!==undefined&&(!Array.isArray(row.clicks)||row.clicks.length>3000||
      row.clicks.some(c=>![c?.t,c?.x,c?.y].every(Number.isFinite))))throw Error('Invalid click data.')
    return placeholder(row,p)
  })
  clean(p,items)
  return doc
}
async function read(file){
  const text=await readText(file)
  return {text,doc:decode(text),stamp:digest(text)}
}
function mergeRows(before,after){
  const byId=new Map((before||[]).map(row=>[row.id,row]))
  return after.map(row=>{
    const merged={...byId.get(row.id),...row}
    if(row.asset!==undefined)for(const k of ['reverse','stabilize','freeze','track','off','motion','grade','vfx','cutFx'])if(!(k in row))delete merged[k]
    return merged
  })
}
function encode({base,id,kind='project'},project,assets){
  if(project.version!==1)throw Error('Unsupported editor version.')
  const p=clean(project,assets)
  const previous=base?.project
  const rows=assets.map(a=>{
    const {id,name,file,sha256,mtime,bytes,type,duration,audio,width,height,codec,audioCodec,rotation,clicks}=a
    return {id,name,file,sha256,mtime,bytes,type,duration,audio,width,height,codec,audioCodec,rotation,clicks,...streamInfo(a)}
  })
  const {checksum,...other}=base||{}
  const body={...other,format:2,id,kind,revision:randomUUID(),parent:base?.format===2&&base.id===id?base.revision:null,
    savedAt:Date.now(),project:{...previous,...p,library:p.library,edit:p.edit,version:[...p.clips,...p.layers].some(c=>c.vfx||c.cutFx)?6:[...p.clips,...p.layers].some(c=>c.grade)?5:[...p.clips,...p.layers].some(c=>c.motion)?4:p.edit?3:2,clips:mergeRows(previous?.clips,p.clips),layers:mergeRows(previous?.layers,p.layers)},
    media:mergeRows(base?.media,rows)}
  const text=JSON.stringify({...body,checksum:digest(JSON.stringify(body))})
  return {text,doc:decode(text),stamp:digest(text)}
}
async function inspect(file,row={},cache=new Map(),options={}){
  file=local(file)
  const ext=extension(file)
  const identity=await fingerprint(file,options.signal)
  if(row.sha256&&identity.sha256!==row.sha256)throw Error('Different file contents. Locate the original media.')
  const key=identity.sha256+'.'+ext
  if(!cache.has(key))cache.set(key,media.inspect(file,options))
  const info=await cache.get(key)
  const asset={...info,...identity,canonical:local(await f.realpath(file)),id:row.id||randomUUID(),file,name:row.name||path.basename(file)}
  if(row.clicks)asset.clicks=row.clicks
  else if(asset.type==='video'&&ext==='mp4'){
    try{
      const raw=JSON.parse((await readText(file.slice(0,-4)+'.nowayshot',40000000)).replace(/^\uFEFF/,''))
      if(raw.video===asset.name&&Array.isArray(raw.effects?.Points)){
        asset.clicks=raw.effects.Points.filter(p=>p?.Click&&p.T>=0&&p.X>=0&&p.X<=10000&&p.Y>=0&&p.Y<=10000)
          .slice(0,3000).map(p=>({t:p.T/1000,x:p.X/10000,y:p.Y/10000}))
      }
    }catch{}
  }
  return asset
}
async function hydrate(doc,file,progress=()=>{},quick=false){
  const portable=doc.format===2&&doc.kind==='portable'
  const root=portable?await f.realpath(path.dirname(file)):null
  const assets=[],cache=new Map()
  let index=0
  async function worker(){
    while(index<doc.media.length){
      const i=index++,row=doc.media[i]
      const src=portable?path.join(root,row.file):local(row.file)
      if(i%10===0)progress((i+1)+' / '+doc.media.length+' · '+path.basename(src))
      try{
        if(portable){
          for(const entry of [path.join(root,'Media'),src]){
            if((await f.lstat(entry)).isSymbolicLink()||path.relative(entry,await f.realpath(entry)))throw Error('Media outside the package.')
          }
        }
        const a=await inspect(src,row,cache,{quick})
        if(a.type!=='image'&&(doc.project.clips.some(c=>c.asset===a.id&&c.out>a.duration+.001)||
          doc.project.layers.some(l=>l.asset===a.id&&(l.offset||0)+l.len>a.duration+.001))){
          throw Error('The file is shorter than the saved edit.')
        }
        assets[i]=a
      }catch(e){
        assets[i]={...placeholder(row,doc.project),file:src,reason:e.message.slice(0,160)}
      }
    }
  }
  await Promise.all([worker(),worker(),worker()])
  const project=clean(doc.project,assets)
  return {assets,project}
}
async function verify(assets,signal){
  for(const a of assets){
    if(a.offline||!a.sha256)throw Error('Locate offline media before continuing · '+a.name)
    if((await fingerprint(a.file,signal)).sha256!==a.sha256)throw Error('The source changed. Restore the original · '+a.name)
  }
}
module.exports={maxBytes,maxItems,uuid,local,extension,readText,digest,fingerprint,decode,read,encode,inspect,hydrate,verify,clean}
