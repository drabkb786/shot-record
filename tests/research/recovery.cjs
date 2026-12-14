'use strict'
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {createRequire}=require('node:module')
const S=require('../../studio/model')
const named=revision=>({...S.blank(),name:revision})
const output='lesson.nshot'
function runtime(dir,mode){
  const script=require.resolve('../../studio/main.js')
  const loader=createRequire(script)
  const f=fs.promises
  const api=Object.create(f)
  api.writeFile=async(file,data,options)=>{
    if(mode==='disk-full'||mode==='during-write'){
      await f.writeFile(file,data.slice(0,20),options)
      if(mode==='during-write')process.exit(71)
      throw Object.assign(new Error('simulated disk full'),{code:'ENOSPC'})
    }
    return f.writeFile(file,data,options)
  }
  api.rename=async(from,to)=>{
    if(mode==='before-rename')process.exit(71)
    if(mode==='rename-denied')throw Object.assign(new Error('simulated rename denied'),{code:'EACCES'})
    await f.rename(from,to)
    if(mode==='after-rename')process.exit(71)
  }
  const app={getPath:()=>dir,setAppUserModelId(){},requestSingleInstanceLock:()=>false,quit(){},on(){}}
  const electron={app,protocol:{registerSchemesAsPrivileged(){}}}
  const run=vm.compileFunction(fs.readFileSync(script,'utf8')+'\nreturn {serialize,readProject,writeAtomic}', ['require'],{filename:script})
  return run(key=>key==='electron'?electron:key==='node:fs'?{...fs,promises:api}:key==='./render'?{}:loader(key))
}
async function simulate(dir,mode){
  assert.equal(path.dirname(path.dirname(dir)),path.resolve(os.tmpdir()))
  assert.match(path.basename(path.dirname(dir)),/^noway-save-test-[A-Za-z0-9]{6}$/)
  assert.equal(path.basename(dir),mode)
  const api=runtime(dir,mode)
  assert.equal(fs.readFileSync(path.join(dir,output),'utf8'),api.serialize(named('old'),[]))
  try{
    await api.writeAtomic(path.join(dir,output),api.serialize(named('new'),[]))
  }catch(e){
    if(mode==='disk-full'&&e.code==='ENOSPC'||mode==='rename-denied'&&e.code==='EACCES')return
    throw e
  }
}
async function experiment(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'noway-save-test-'))
  const results=[]
  try{
    for(const mode of ['normal','disk-full','rename-denied','during-write','before-rename','after-rename']){
      const folder=path.join(dir,mode)
      fs.mkdirSync(folder)
      const api=runtime(folder)
      const file=path.join(folder,output)
      await api.writeAtomic(file,api.serialize(named('old'),[]))
      const child=spawnSync(process.execPath,[__filename,'--simulate',folder,mode],{timeout:15000})
      const crash=['during-write','before-rename','after-rename'].includes(mode)
      assert.equal(child.status,crash?71:0,String(child.stderr))
      const project=(await api.readProject(file)).project.name
      assert.equal(project,['after-rename','normal'].includes(mode)?'new':'old')
      const temporary=[]
      for(const name of fs.readdirSync(folder).filter(n=>n.endsWith('.tmp'))){
        try{temporary.push((await api.readProject(path.join(folder,name))).project.name)}
        catch{temporary.push('unreadable')}
      }
      results.push({mode,project,temporary})
    }
    const api=runtime(dir)
    const file=path.join(dir,'older.nshot')
    const copy=named('import')
    copy.futureSetting={sample:1}
    await api.writeAtomic(file,JSON.stringify({project:copy,media:[]}))
    const opened=await api.readProject(file)
    results.push({unknownFieldPreserved:'futureSetting' in opened.project})
    await api.writeAtomic(file,JSON.stringify({project:{...copy,version:2},media:[]}))
    await assert.rejects(api.readProject(file),/Invalid Studio file/)
    results.push({unknownVersionRejected:true})
    if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(results,null,2)+'\n',{flag:'wx'})
    console.log('RECOVERY '+JSON.stringify(results))
  }finally{fs.rmSync(dir,{force:true,recursive:true})}
}
const task=process.argv[2]==='--simulate'?simulate(process.argv[3],process.argv[4]):experiment()
task.catch(e=>{console.error(e);process.exitCode=1})
