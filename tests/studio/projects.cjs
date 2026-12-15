'use strict'
process.env.NODE_ENV='test'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const f=fs.promises
const path=require('node:path')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
const D=require('../../studio/document')
const S=require('../../studio/model')
const {Projects,adjacent}=require('../../studio/projects')
const {randomUUID}=require('node:crypto')
const sample=process.env.STUDIO_SAMPLE
const sum=async file=>(await D.fingerprint(file)).sha256
const fail=(msg,code)=>Object.assign(Error(msg),{code})
async function interrupt(root,stage){
  const target=path.join(root,'crash.nshot')
  const api=new Projects(root)
  const {project}=await api.open(target)
  project.name=stage
  const rename=f.rename,write=f.writeFile
  f.writeFile=async(file,data,opts)=>{
    if(stage==='partial'&&file.startsWith(target+'.')&&file.endsWith('.tmp')){
      await write(file,data.slice(0,100),opts)
      process.exit(77)
    }
    return write(file,data,opts)
  }
  f.rename=async(from,to)=>{
    if(to===target){
      if(stage==='after')await rename(from,to)
      process.exit(77)
    }
    return rename(from,to)
  }
  await api.save(project,[])
}
async function crashes(root){
  for(const stage of ['partial','before','after']){
    const dir=path.join(root,stage),file=path.join(dir,'crash.nshot')
    await f.mkdir(dir)
    const api=new Projects(dir)
    await api.save(S.blank(),[],file)
    api.close()
    const child=spawnSync(process.execPath,[__filename,'interrupt',dir,stage],{timeout:30000})
    assert.equal(child.status,77,String(child.stderr))
    const fresh=new Projects(dir,{prompt:async()=>true})
    const result=await fresh.history(true)
    const committed=stage==='after'
    assert.equal(result.rows.length,committed?0:1)
    if(!committed)assert.equal((await fresh.resolve(result.rows[0].key)).project.name,stage)
    assert.equal((await fresh.open(file)).project.name,committed?stage:S.blank().name)
    fresh.close()
  }
  console.log('PASS terminated writers during temporary write, before replace and after replace. Stale lock consent and recovery deduplication')
}
async function faultTests(root){
  const api=new Projects(root)
  const p=S.blank(),file=path.join(root,'faults.nshot')
  await api.save(p,[],file)
  const before=await sum(file)
  const other=new Projects(path.join(root,'other'),{prompt:async()=>true})
  await assert.rejects(other.open(file),/locked/)
  assert.ok((await other.open(file,true)).copy)
  await assert.rejects(other.save(p,[],file),/protected/)
  const write=f.writeFile,rename=f.rename
  for(const code of ['ENOSPC','EACCES','corrupt']){
    p.name=code
    f.writeFile=async(name,data,options)=>{
      if(name.startsWith(file+'.')&&name.endsWith('.tmp')){
        if(code==='ENOSPC')throw fail('disk full',code)
        if(code==='corrupt')return write(name,data.slice(0,32),options)
      }
      return write(name,data,options)
    }
    f.rename=async(from,to)=>{
      if(to===file&&code==='EACCES')throw fail('denied',code)
      return rename(from,to)
    }
    try{await assert.rejects(api.save(p,[]))}
    finally{f.writeFile=write;f.rename=rename}
    assert.equal(await sum(file),before)
  }
  assert.equal((await api.history(true)).rows.length,3)
  const original=await f.readFile(file,'utf8')
  await f.writeFile(file,original+' ')
  await assert.rejects(api.save(p,[]),/outside/)
  assert.equal(await f.readFile(file,'utf8'),original+' ')
  await f.writeFile(file,original)
  await f.writeFile(file+'.lock','{}')
  await assert.rejects(api.save(p,[]),/lock lost/)
  api.close()
  assert.equal(await f.readFile(file+'.lock','utf8'),'{}')
  await assert.rejects(api.open(file),/locked/)
  await api.save(p,[],path.join(root,'retry.nshot'))
  api.close()
  console.log('PASS competing writers, read-only copy, disk full, denied rename, damaged stage, external edit, replaced lock, safe retry')
}
async function revisions(root){
  const profile=path.join(root,'profile')
  const a=new Projects(profile),b=new Projects(profile)
  const p=S.blank(),file=path.join(root,'versions.nshot')
  for(let n=0;n<6;n++)await a.backup({...p,name:'draft '+n},[])
  await b.backup({...p,name:'second writer'},[])
  const fresh=new Projects(profile)
  assert.equal((await fresh.history(true)).rows.length,5)
  const last=(await a.entries(a.active.id))[0]
  await f.writeFile(last.file,'{')
  const recovery=await fresh.history(true)
  assert.equal(recovery.damaged,1)
  assert.ok(recovery.rows.some(r=>r.name==='draft 4'))
  await a.save(p,[],file)
  const originalId=a.active.id
  let prior=a.active.base.revision
  for(let i=1;i<=22;i++){
    p.name='Take '+i
    const revision=await a.save(p,[])
    assert.equal(a.active.base.parent,prior)
    prior=revision
  }
  const history=await a.history()
  assert.equal(history.rows.filter(r=>r.current).length,20)
  const previous=history.rows.find(r=>r.name==='Take 3')
  const restored=await a.resolve(previous.key)
  assert.equal(restored.project.name,'Take 3')
  assert.ok(restored.copy)
  await a.save(restored.project,[],path.join(root,'duplicate.nshot'))
  assert.notEqual(originalId,a.active.id)
  assert.equal(a.active.base.parent,null)
  assert.equal((await D.read(file)).doc.project.name,'Take 22')
  const template=path.join(root,'draft.nstemplate')
  await a.template(restored.project,[],template)
  assert.ok((await a.open(template)).copy)
  const legacy=path.join(profile,'autosave.nshot')
  await f.writeFile(legacy,JSON.stringify({project:p,media:[]}))
  const newer=legacy+'.'+randomUUID()+'.tmp'
  await f.writeFile(newer,JSON.stringify({project:{...p,name:'Recovered'},media:[]}))
  await f.writeFile(legacy+'.'+randomUUID()+'.tmp','{')
  assert.equal((await adjacent(legacy)).file,newer)
  assert.equal((await a.open(newer,true)).project.name,'Recovered')
  const old=(await a.history(true)).rows.find(r=>r.kind==='legacy'&&r.name===p.name)
  assert.equal((await a.resolve(old.key)).project.name,p.name)
  await a.resolve(old.key,true)
  assert.ok((await a.history(true)).rows.some(r=>r.name==='second writer'))
  console.log('PASS independent drafts, damaged generation fallback, 4 draft and 20 save retention, restore, lineage, duplicate, template, beta autosave')
}
async function migrate(root){
  const dir=path.join(root,'media')
  await f.mkdir(dir)
  const media=[]
  const source=path.join(sample,'cover.png'),sourceHash=await sum(source)
  for(let i=0;i<501;i++){
    const file=path.join(dir,'img-'+i+'.png')
    await f.copyFile(source,file)
    media.push({id:randomUUID(),file,tag:'preserved'})
  }
  for(const count of [1,500,501]){
    const before=performance.now(),profile=path.join(root,'user-'+count)
    const file=path.join(root,count+'.nshot'),dest=path.join(root,'copy-'+count+'.nshot')
    const api=new Projects(profile)
    const p=S.blank()
    p.clips=[{...S.clip({...media[count-1],type:'image'}),extra:{enabled:false}}]
    p.layers=[{...S.layer('pip',0,{asset:media[0].id}),anchor:'timeline'},S.layer('title',1,{text:'آواز'})]
    p.markers=[2];p.additional='keep me'
    const legacy=JSON.stringify({project:p,media:media.slice(0,count),custom:'unknown'})
    await f.writeFile(file,legacy)
    const data=await api.open(file)
    assert.ok(data.copy)
    assert.equal(data.assets.length,count)
    assert.ok(data.assets.every(a=>a.sha256===sourceHash&&a.thumb&&a.type==='image'))
    const start=performance.now()
    await api.save(data.project,data.assets,dest)
    const saved=performance.now()
    const {doc}=await D.read(dest)
    assert.equal(doc.custom,'unknown')
    assert.equal(doc.project.additional,p.additional)
    assert.deepEqual(doc.project.clips[0].extra,p.clips[0].extra)
    assert.equal(doc.project.layers[0].anchor,'timeline')
    assert.equal(doc.media[0].tag,'preserved')
    await api.reset()
    const reopened=await api.open(dest)
    const done=performance.now()
    assert.deepEqual(reopened.project,data.project)
    assert.deepEqual(reopened.assets.map(a=>a.id),data.assets.map(a=>a.id))
    assert.equal(await f.readFile(file,'utf8'),legacy)
    assert.equal(await sum(source),sourceHash)
    api.close()
    console.log('PASS manifest '+JSON.stringify({count,migrateMs:Math.round(start-before),saveMs:Math.round(saved-start),
      reopenMs:Math.round(done-saved),rssMiB:Math.round(process.memoryUsage().rss/1048576),peakKiB:process.resourceUsage().maxRSS}))
  }
  const p=S.blank()
  for(const bytes of [5999999,6000000,6000001,D.maxBytes]){
    const text=JSON.stringify({project:p,media:[]}).padEnd(bytes)
    assert.equal(D.decode(text).project.name,p.name)
  }
  assert.throws(()=>D.decode(' '.repeat(D.maxBytes+1)),/32 MiB/)
  assert.throws(()=>D.encode({id:randomUUID(),base:{extra:'ü'.repeat(D.maxBytes/2)}},p,[]),/32 MiB/)
  const rows=Array.from({length:D.maxItems},(_,i)=>({...media[0],id:String(i)}))
  const maxDoc=JSON.stringify({project:p,media:rows})
  assert.equal(D.decode(maxDoc).media.length,D.maxItems)
  assert.throws(()=>D.decode(JSON.stringify({project:p,media:[...rows,rows[0]]})),/10,000/)
  assert.throws(()=>D.decode(JSON.stringify({project:p,media:[rows[0],rows[0]]})),/duplicate/)
  assert.throws(()=>D.decode(JSON.stringify({project:{version:3}})),/Unsupported/)
  const {text}=D.encode({id:randomUUID()},p,[])
  assert.throws(()=>D.decode(text.replace(p.name,'corrupt')),/checksum/)
  console.log('PASS beta 6,000,000-byte boundary, 32 MiB, 10,000-item boundary, extension retention, duplicate IDs, future schema and checksum')
}
async function portable(root){
  const a=new Projects(path.join(root,'sender'))
  const b=new Projects(path.join(root,'receiver'))
  const one=path.join(root,'one'),two=path.join(root,'two')
  await f.mkdir(one);await f.mkdir(two)
  const photo=path.join(sample,'cover.png')
  const files=[path.join(one,'cover.png'),path.join(two,'cover.png'),path.join(sample,'Music.wav'),path.join(sample,'First scene.mp4')]
  await f.copyFile(photo,files[0]);await f.copyFile(photo,files[1]);await f.appendFile(files[1],'distinct')
  const hashes=await Promise.all(files.map(sum))
  const assets=await Promise.all(files.map(file=>D.inspect(file)))
  const p=S.blank()
  p.name='تجربہ'
  p.clips=[S.clip(assets[3]),S.clip(assets[0])]
  p.layers=[S.layer('music',0,{asset:assets[2].id}),S.layer('pip',1,{asset:assets[1].id})]
  p.markers=[.25,2]
  const pack=await a.pack(p,assets,root)
  const moved=path.join(root,'Moved Folder')
  await f.rename(pack,moved)
  const file=path.join(moved,'project.nshot')
  const {doc,text}=await D.read(file)
  for(const source of files)assert.ok(!text.includes(JSON.stringify(source)))
  assert.equal(new Set(doc.media.map(r=>r.file)).size,4)
  assert.ok(doc.media.every(row=>row.file.startsWith('Media/')&&!path.isAbsolute(row.file)))
  const restored=await b.open(file)
  assert.deepEqual(restored.project,p)
  assert.ok(restored.copy)
  assert.deepEqual(restored.assets.map(a=>a.sha256),hashes)
  const expectedRoot=await f.realpath(moved)
  for(const a of restored.assets){
    assert.ok(!a.offline,a.name+' was offline · '+a.reason)
    assert.equal(path.relative(expectedRoot,path.dirname(a.file)),'Media')
    assert.equal(await sum(a.file),a.sha256)
  }
  if(process.env.PORTABLE_OUT)await f.cp(moved,process.env.PORTABLE_OUT,{recursive:true})
  const first=restored.assets[0]
  await f.rm(first.file)
  await f.copyFile(files[0],restored.assets[1].file)
  const offline=await b.open(file)
  assert.deepEqual(offline.project,p)
  assert.equal(offline.assets.filter(a=>a.offline).length,2)
  await assert.rejects(D.verify(offline.assets),/offline/)
  await assert.rejects(D.verify(assets,AbortSignal.abort()),/abort/i)
  await assert.rejects(b.pack(p,offline.assets,root),/offline/)
  await assert.rejects(D.inspect(files[1],first),/Different/)
  assert.equal((await D.inspect(files[0],first)).id,first.id)
  assert.deepEqual(await Promise.all(files.map(sum)),hashes)
  const {checksum,...body}=doc
  body.media[0].file='../unsafe.png'
  assert.throws(()=>D.decode(JSON.stringify({...body,checksum:D.digest(JSON.stringify(body))})),/portable/)
  if(process.platform!=='win32'){
    await f.symlink(files[0],first.file)
    assert.ok((await b.open(file)).assets[0].offline)
  }
  console.log('PASS portable project in clean profile, same names, video, narration track, missing and swapped contents, verified relink, unsafe paths, unchanged originals')
}
async function receive(file){
  const root=await f.mkdtemp(path.join(os.tmpdir(),'Noway new profile-'))
  try{
    const api=new Projects(root)
    const data=await api.open(path.resolve(file))
    assert.equal(data.assets.length,4)
    assert.equal(data.project.clips.length,2)
    assert.equal(data.project.layers.length,2)
    assert.deepEqual(data.project.markers,[.25,2])
    await D.verify(data.assets)
    const dest=path.join(root,'Local.nshot')
    await api.save(data.project,data.assets,dest)
    await api.reset()
    assert.deepEqual((await api.open(dest)).project,data.project)
    api.close()
    console.log('PASS transferred portable project on a fresh Windows runner. All four source hashes, edits and local resave verified')
  }finally{await f.rm(root,{recursive:true,force:true})}
}
async function main(){
  if(process.argv[2]==='interrupt')return interrupt(process.argv[3],process.argv[4])
  if(process.argv[2]==='receive')return receive(process.argv[3])
  const root=await f.mkdtemp(path.join(os.tmpdir(),'Studio 02 ü-'))
  try{
    await crashes(root)
    await faultTests(root)
    await revisions(root)
    await migrate(root)
    await portable(root)
  }finally{await f.rm(root,{force:true,recursive:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
