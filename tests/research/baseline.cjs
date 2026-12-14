'use strict'
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {createRequire}=require('node:module')
const {spawnSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const os=require('node:os')
process.env.NODE_ENV='test'
const S=require('../../studio/model')
const R=require('../../studio/render')
const report={system:process.platform,node:process.version}
const digest=b=>createHash('sha256').update(b).digest('hex')
const ff=(...args)=>{
  const r=spawnSync('ffmpeg',['-nostdin','-v','error',...args],{timeout:90000,maxBuffer:12000000})
  if(r.status!==0)throw Error(String(r.error||r.stderr))
  return r.stdout
}
function harness(dir){
  const script=require.resolve('../../studio/main.js')
  const load=createRequire(script)
  const app={getPath:()=>dir,setAppUserModelId(){},requestSingleInstanceLock:()=>false,quit(){},on(){}}
  const electron={app,protocol:{registerSchemesAsPrivileged(){}}}
  const media={inspect:async file=>({file,id:S.id(),name:path.basename(file),type:'image',duration:5,width:32,height:32})}
  const source=fs.readFileSync(script,'utf8')
  const run=vm.compileFunction(source+'\nreturn {files,loadMedia,serialize,writeAtomic,readProject}', ['require'],{filename:script})
  return run(name=>name==='electron'?electron:name==='./render'?media:load(name))
}
async function projects(dir){
  const png=ff('-f','lavfi','-i','color=blue:s=32x32','-frames:v','1','-threads','1','-c:v','png','-f','image2pipe','pipe:1')
  const names=Array.from({length:501},(_,i)=>path.join(dir,'still-'+i+'.png'))
  for(const name of names)fs.writeFileSync(name,png)
  const api=harness(dir)
  const ids=[]
  for(const n of [200,200,100,1]){
    const found=await api.loadMedia(names.slice(ids.length,ids.length+n))
    assert.equal(found.warnings.length,0)
    ids.push(...found.items.map(a=>a.id))
    if(ids.length<500)continue
    const p=S.blank()
    p.clips.push(S.clip(api.files.get(ids[0])))
    const saved=path.join(dir,ids.length+'.nshot')
    await api.writeAtomic(saved,api.serialize(p,ids))
    assert.equal(JSON.parse(fs.readFileSync(saved,'utf8')).media.length,ids.length)
    let reopened
    try{reopened=(await harness(dir).readProject(saved)).items.length}
    catch(e){reopened=e.message}
    report['media'+ids.length]={saved:ids.length,reopened}
  }
  assert.equal(report.media500.reopened,500)
  const asset=api.files.get(ids[0])
  const p=S.blank()
  p.clips=[S.clip(asset)]
  p.layers=[S.layer('pip',1,{asset:asset.id,len:2}),S.layer('caption',2,{text:'آواز · Sound',len:1})]
  p.markers=[2]
  const out=path.join(dir,'linked.nshot')
  await api.writeAtomic(out,api.serialize(p,ids.slice(0,1)))
  const loaded=await harness(dir).readProject(out)
  assert.equal(loaded.project.clips[0].asset,loaded.items[0].id)
  assert.equal(loaded.project.layers[0].asset,loaded.items[0].id)
  assert.equal(S.parseSrt(S.srt(loaded.project))[0].text,p.layers[1].text)
  report.roundtrip={sharedReference:true,urduSrt:true,sourceUnchanged:digest(fs.readFileSync(names[0]))===digest(png)}
  const {clips,layers,markers}=loaded.project
  clips[0].in=4
  const cut=S.clean(loaded.project,loaded.items)
  report.trim={total:S.duration(cut),layerStarts:layers.map(l=>l.start),markers,remainingSrt:S.srt(cut).length}
  const clip=S.clip(asset,{in:1,out:4,speed:2})
  const model={...S.blank(),clips:[clip]}
  S.split(model,.6)
  assert.equal(model.clips[1].in,2.2)
  report.split={rate:2,timeline:.6,sourceCut:model.clips[1].in}
  report.pathLimits=[]
  for(const length of [48,120,220]){
    const a={...asset,file:'C:/'+('a'.repeat(length-7))+'.png'}
    const seq=S.blank()
    let reason='model cap'
    for(let count=1;count<=200;count++){
      seq.clips.push(S.clip(a))
      try{R.graph(seq,[a],{},'mp4')}
      catch(e){
        if(!e.message.includes('long file paths'))throw e
        reason='argument guard'
        seq.clips.pop()
        break
      }
    }
    report.pathLimits.push({chars:a.file.length,lastAccepted:seq.clips.length,reason})
  }
}
function features(){
  report.ffmpeg=String(ff('-version')).split(/\s+/)[2]
  for(const [key,list] of Object.entries({
    filters:'chromakey colorkey despill overlay xfade zoompan perspective lut3d eq curves histogram vectorscope waveform subtitles drawtext ass vidstabdetect minterpolate equalizer firequalizer loudnorm ebur128 afftdn sidechaincompress rubberband arnndn',
    encoders:'libx264 libx265 libsvtav1 libvpx-vp9 h264_qsv h264_nvenc h264_amf aac libmp3lame flac png gif',
    muxers:'mp4 matroska mov avi webm mp3 wav flac gif'})){
    const available=String(ff('-hide_banner','-'+key)).split(/\r?\n/).map(s=>s.trim().split(/\s+/)[1])
    report[key]=list.split(' ').filter(name=>available.includes(name))
  }
  const raw=ff('-f','lavfi','-i','color=c=0x00ff00:s=80x80:d=1,drawbox=x=20:y=20:w=40:h=40:color=red:t=fill','-vf','chromakey=0x00FF00:0.13:0.05,format=rgba','-frames:v','1','-threads','1','-f','rawvideo','pipe:1')
  const alpha=(x,y)=>raw[(y*80+x)*4+3]
  report.key={green:alpha(8,8),subject:alpha(40,40)}
  assert.ok(report.key.green<10&&report.key.subject>245)
  function rms(hz,on){
    const bytes=ff('-f','lavfi','-i','sine=sample_rate=48000:duration=1:frequency='+hz,'-af',typeof on==='string'?on:on?'equalizer=f=1000:t=q:w=2:g=6':'anull','-ac','1','-f','s16le','pipe:1')
    let sum=0
    for(let j=9600;j<bytes.length;j+=2)sum+=bytes.readInt16LE(j)**2
    return Math.sqrt(sum/((bytes.length-9600)/2))
  }
  report.equalizerDB=[100,1000,8000].map(hz=>({hz,gain:+(20*Math.log10(rms(hz,true)/rms(hz,false))).toFixed(3)}))
  const octaves=[31.5,63,125,250,500,1000,2000,4000,8000,16000]
  const thirds=[20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000]
  report.banks=[octaves,thirds].map(centers=>{
    const q=centers.length===10?1.4:4.32
    const filters=centers.map(f=>'equalizer=f='+f+':t=q:w='+q+':g='+(f===1000?6:0)).join(',')
    const response=[100,1000,8000].map(hz=>+(20*Math.log10(rms(hz,filters)/rms(hz,false))).toFixed(3))
    assert.ok(response[0]<.3&&response[2]<.3&&Math.abs(response[1]-6)<.2)
    return {bands:centers.length,q,response}
  })
  assert.ok(Math.abs(report.equalizerDB[1].gain-6)<.2)
  assert.ok(report.equalizerDB[0].gain<.3&&report.equalizerDB[2].gain<.3)
}
async function edit(dir){
  const src=path.join(dir,'Take.mp4')
  ff('-f','lavfi','-i','testsrc2=duration=2:size=640x360:rate=30','-f','lavfi','-i','sine=duration=2:sample_rate=48000','-c:v','libx264','-c:a','aac',src)
  const a=await R.inspect(src)
  report.renders=[]
  for(const [size,rate,n,span] of [[480,30,12,.215],[720,60,1,.5],[1080,30,1,.5],[2160,30,1,.5]]){
    const output=path.join(dir,size+'.mp4')
    const p={...S.blank(),size,fps:rate,clips:Array.from({length:n},()=>S.clip(a,{out:span}))}
    const meta=await R.render(p,[a],{},'mp4',output,null,()=>{})
    ff('-xerror','-i',output,'-map','0:v','-map','0:a','-f','null','-')
    const streams=JSON.parse(await R.run('ffprobe',['-v','error','-show_entries','stream=codec_type,duration,nb_frames','-of','json',output]))
    const pts=JSON.parse(await R.run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','frame=best_effort_timestamp_time','-of','json',output])).frames.map(f=>Number(f.best_effort_timestamp_time))
    const gaps=pts.slice(1).map((t,i)=>t-pts[i])
    const cadence={frames:pts.length,maxMs:+(Math.max(...gaps)*1000).toFixed(3),minMs:+(Math.min(...gaps)*1000).toFixed(3)}
    report.renders.push({cadence,size:[meta.width,meta.height],rate,clips:n,seconds:S.duration(p),streams:streams.streams,decoded:true})
  }
}
async function run(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'noway-lab-'))
  try{
    await projects(dir)
    features()
    await edit(dir)
    if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  }finally{
    fs.rmSync(dir,{recursive:true,force:true})
    console.log(JSON.stringify(report))
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
