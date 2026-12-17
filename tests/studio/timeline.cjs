'use strict'
process.env.NODE_ENV='test'
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const f=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const S=require('../../studio/model'),T=S.timeline
const R=require('../../studio/render'),D=require('../../studio/document')
const {Projects}=require('../../studio/projects')
function ff(...args){
  const r=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-xerror',...args],{maxBuffer:8000000})
  if(r.status!==0)throw Error(String(r.stderr))
  return r.stdout
}
function frame(file,t){
  return [...ff('-ss',String(t),'-i',file,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-')]
}
function onset(file){
  const pcm=ff('-i',file,'-map','0:a:0','-ar','48000','-ac','1','-f','s16le','-')
  for(let i=0;i<pcm.length;i+=2)if(Math.abs(pcm.readInt16LE(i))>1500)return i/96000
  return Infinity
}
async function test(dir){
  const main=path.join(dir,'Wide.mp4'),second=path.join(dir,'Close.mp4'),sound=path.join(dir,'Boom.wav')
  const film=(src,dest)=>ff('-f','lavfi','-i',src,'-c:v','libx264','-threads','2','-pix_fmt','yuv420p',dest)
  film('color=blue:s=320x180:r=30:d=4',main)
  film("color=red:s=320x180:r=30:d=4,drawbox=c=lime:t=fill:enable='gte(t,2.5)'",second)
  ff('-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=1.5','-af','adelay=2500:all=1',sound)
  if(process.env.STUDIO_QA)for(const file of [main,second,sound])await f.copyFile(file,path.join(process.env.STUDIO_QA,path.basename(file)))
  const media=await Promise.all([main,second,sound].map(file=>D.inspect(file)))
  const [a,b,m]=media
  let p={...S.blank(),size:480,clips:[S.clip(a)],layers:[
    S.layer('pip',0,{asset:b.id,len:4,x:.5,y:.5,w:1,off:true}),
    S.layer('music',0,{asset:m.id,len:4,fade:0,volume:1})],markers:[.25,1.5,2.5]}
  const output=(doc,name,format='mp4')=>R.render(doc,media,{},format,path.join(dir,name),null,()=>{})
  T.align(p.layers[1],.35,.25,4)
  assert.ok(Math.abs(p.layers[1].offset-.1)<1e-6)
  T.align(p.layers[1],.35,.35,4)
  T.angle(p,p.layers[0],2.25)
  Object.assign(T.ensure(p),{ripple:true,from:1,to:2})
  const before=structuredClone(p)
  T.cutRange(p)
  const after=S.clean(p,media)
  assert.equal(S.duration(after),3)
  assert.deepEqual(after.markers,[.25,1.5])
  assert.deepEqual(after.layers.filter(l=>l.type==='music').map(l=>[l.start,l.offset,l.len]),[[0,0,1],[1,2,2]])
  assert.equal(T.snap(after,1.47,.05),1.5)
  assert.equal(T.snap(after,1.44,.05),1.44)
  const locked=structuredClone(before)
  locked.edit.tracks.A1={locked:true}
  assert.throws(()=>T.checkLocks(locked,after),/locked/)
  assert.equal(S.duration(before),4)
  p=structuredClone(before)
  T.cutRange(p)
  const content=doc=>T.items(doc).map(({id,...fields})=>fields)
  assert.deepEqual(content(S.clean(p,media)),content(after))
  Object.assign(p.edit,{from:.8,to:2.2})
  const file=path.join(dir,'Timeline.nshot'),writer=new Projects(dir)
  await writer.save(p,media,file)
  writer.close()
  const reader=new Projects(dir)
  const restored=await reader.open(file)
  reader.close()
  assert.deepEqual(restored.project,S.clean(p,media))
  assert.equal((await D.read(file)).doc.project.version,3)
  p=restored.project
  p.edit.only=true
  const result=await output(p,'Range.mp4'),dest=path.join(dir,'Range.mp4')
  assert.ok(Math.abs(result.duration-1.4)<.04,result.duration)
  const initial=frame(dest,.1),middle=frame(dest,.55),end=frame(dest,1)
  assert.ok(initial[2]>190&&middle[0]>190&&end[1]>190,JSON.stringify([initial,middle,end]))
  const pixels=ff('-i',dest,'-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-')
  const firstGreen=Math.floor(pixels.findIndex((v,i)=>i%3===1&&v>185)/3)/30
  const beep=onset(dest)
  assert.ok(Math.abs(firstGreen-.7)<.034&&Math.abs(beep-firstGreen)<.034,JSON.stringify({firstGreen,beep}))
  console.log('PASS timeline two cameras, separate audio, ripple, save, reopen, range',JSON.stringify({seconds:result.duration,firstGreen,beep,driftMs:Math.round(Math.abs(beep-firstGreen)*1000)}))
  p.edit.tracks={A1:{muted:true},V2:{hidden:true}}
  await output(p,'Muted.mp4')
  assert.equal(onset(path.join(dir,'Muted.mp4')),Infinity)
  assert.ok(frame(path.join(dir,'Muted.mp4'),1)[2]>190)
  p.edit.tracks={V1:{hidden:true}}
  p.layers.push(S.layer('adjust',1.3,{len:.8,sat:0}))
  await output(p,'Color.mp4')
  const dark=frame(path.join(dir,'Color.mp4'),.1),gray=frame(path.join(dir,'Color.mp4'),1)
  assert.ok(Math.max(...dark)<60&&Math.max(...gray)-Math.min(...gray)<5&&gray[0]>80)
  const gif=await output(p,'Range.gif','gif')
  assert.ok(Math.abs(gif.duration-1.4)<.1)
  console.log('PASS track visibility, lock, mute, adjustment, camera switches and GIF range')
  p={...S.blank(),size:480,clips:[S.clip(b,{reverse:true,stabilize:true})]}
  S.split(p,1)
  assert.deepEqual(p.clips.map(c=>[c.in,c.out]),[[3,4],[0,3]])
  T.join(p,p.clips[0])
  T.freeze(p,1,.5)
  await output(p,'Hold.mp4')
  assert.ok(frame(path.join(dir,'Hold.mp4'),1.2)[1]>180&&frame(path.join(dir,'Hold.mp4'),2.3)[0]>180)
  const normal={...S.blank(),size:480,clips:[S.clip(b)]}
  T.ramp(normal,normal.clips[0],.25,2,6)
  assert.equal(normal.clips.length,6)
  const ramp=await output(normal,'Ramp.mp4')
  assert.ok(Math.abs(ramp.duration-S.duration(normal))<.05)
  const edit=T.ensure(normal),ids=normal.clips.map(c=>c.id)
  edit.groups.push({kind:'sequence',id:S.id(),members:ids.slice(0,2)},{kind:'sequence',id:S.id(),members:ids})
  const copies=T.duplicate(normal,ids)
  assert.equal(S.clean(normal,media).edit.groups.length,4)
  T.remove(normal,copies)
  assert.equal(S.clean(normal,media).edit.groups.length,2)
  console.log('PASS reverse, join, stabilization, hold, variable rate, nested sequences, duplicate and remove')
  const av=path.join(dir,'Dialogue.mp4')
  ff('-i',second,'-i',sound,'-c:v','copy','-c:a','aac',av)
  const src=await D.inspect(av)
  media.push(src)
  const delayed=path.join(dir,'Delayed.wav')
  const claps=path.join(dir,'Claps.mp4')
  ff('-i',second,'-f','lavfi','-i','sine=frequency=950:duration=4','-af',"volume=0:enable='not(between(t,0.6,0.7)+between(t,1.2,1.6)+between(t,2.8,2.99))'",'-c:v','copy','-c:a','aac',claps)
  ff('-i',claps,'-vn','-af','adelay=370:all=1,volume=0.4',delayed)
  if(process.env.STUDIO_QA)for(const file of [claps,delayed])await f.copyFile(file,path.join(process.env.STUDIO_QA,path.basename(file)))
  const late=await D.inspect(delayed),reference=await D.inspect(claps)
  const match=await R.matchSound(reference,late)
  assert.ok(Math.abs(match.offset+.37)<=.01,match.offset)
  assert.ok(Math.abs((await R.matchSound(late,reference)).offset-.37)<=.01)
  const flat=path.join(dir,'Flat.wav')
  ff('-f','lavfi','-i','anullsrc=r=8000:cl=mono','-t','4',flat)
  await assert.rejects(R.matchSound(src,await D.inspect(flat)),/No clear audio match/)
  console.log('PASS automatic sound sync, both directions and silence refusal',JSON.stringify(match))
  p={...S.blank(),size:480,clips:[S.clip(src,{in:.5,out:3.5})]}
  T.detach(p,p.clips[0])
  assert.equal(p.clips[0].volume,0)
  T.trim(p,p.layers[0],'in',.25,src)
  T.trim(p,p.clips[0],'out',-.2,src)
  assert.deepEqual([p.layers[0].start,p.layers[0].offset,p.layers[0].len],[.25,.75,2.75])
  T.splitLayer(p,p.layers[0],1)
  T.join(p,p.layers[0])
  assert.equal(p.layers.length,1)
  p={...S.blank(),size:480,clips:[S.clip(src,{reverse:true})]}
  await output(p,'Reverse.mp4')
  assert.ok(onset(path.join(dir,'Reverse.mp4'))<.05)
  const base=D.encode({id:S.id()},p,media).doc
  delete p.clips[0].reverse
  const undo=D.encode({base,id:base.id},p,media).doc
  assert.equal(undo.project.version,2)
  assert.equal(undo.project.clips[0].reverse,undefined)
  console.log('PASS split audio handles for J/L cuts, rendered reverse audio, undo to legacy schema')
}
;(async()=>{
  const dir=await f.mkdtemp(path.join(os.tmpdir(),'Noway timeline-'))
  try{await test(dir)}finally{await f.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
