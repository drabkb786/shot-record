'use strict'
process.env.NODE_ENV='test'
const S=require('../../studio/model'),F=S.fx,R=require('../../studio/render'),D=require('../../studio/document')
const {Projects}=require('../../studio/projects')
const f=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const {png}=require('../../studio/motion-worker')
const {createHash}=require('node:crypto')
const hash=list=>list.reduce((h,data)=>h.update(data),createHash('sha256')).digest('hex')
const ff=(...args)=>R.run('ffmpeg',['-v','error','-nostdin','-xerror',...args],{limit:64000000})
function scene(w,h,night){
  const pixels=new Uint8ClampedArray(w*h*4)
  for(let i=0,y=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
    const u=x/w,v=y/h,rx=night?.7:.29
    let p=night?[18+75*v,18+45*v,61+105*v]:[233+35*v,90+135*v,95+23*v]
    if(night&&((x*397+y*17+x*y)%391===0))p=[196,204,255]
    if(Math.hypot((u-rx)*w/h,v-.359)<.187)p=night?[126,239,247]:[255,239,153]
    const valley=.498+.098*Math.sin(u*11+.5)+.032*Math.sin(u*29)+.03*Math.cos(u*17)
    if(v>valley)p=night?[61,57,123]:[177,70,100]
    if(v>.641-.14*Math.abs(Math.sin(u*8))+.031*Math.cos(u*12))p=night?[33,37,83]:[94,49,95]
    const col=Math.floor(u*32),height=Math.abs(Math.sin((col+1)*(night?7.1:4.6)))*.187
    if(v>.71-height&&u*32-col<.82){
      p=night?[22,22,69]:[51,35,73]
      if(x%9<3&&y%10<4&&(col+y)%7>2)p=night?[130,155,223]:[255,153,98]
    }
    if(v>.696){
      const shine=Math.max(0,1-Math.abs(u-rx)*6)*(.5+.5*Math.sin(438*v+Math.sin(x*.23)))
      const r=14*Math.cos(u*34+v*260)+9*Math.cos(u*57-v*289)
      p=night?[22+r+42*shine,44+r+129*shine,93+r+105*shine]:[142+r+96*shine,59+r+99*shine,89+r+42*shine]
    }
    if(v>.878+.021*Math.sin(u*9)+.025*Math.sin(u*41)||(u<.05||u>.93)&&v>.64)p=[19,18,47]
    if(v>.925&&v<.93&&u>.05&&u<.95)p=night?[104,228,250]:[255,169,78]
    pixels.set([...p,255],i)
  }
  return pixels
}
function mae(a,b){
  assert.equal(a.length,b.length)
  let sum=0
  for(let i=0;i<a.length;i++)if(i%4!==3)sum+=Math.abs(a[i]-b[i])
  return +(sum/(a.length*.75)).toFixed(3)
}
function verifyControls(){
  const w=172,h=96,a=scene(w,h,false),b=scene(w,h,true)
  let count=0
  for(const p of [...F.effects,...F.transitions]){
    const cut=p.kind==='transition',options=F.controls(p)
    const o={...F.make(p),direction:'Right'}
    const frame=v=>cut?F.cross(a,b,w,h,v,.357):F.apply(a,w,h,[v],p.group==='Music'?.063:.357)
    const test=(key,value,other=o[key])=>{
      assert.ok(!Buffer.from(frame({...o,[key]:value})).equals(Buffer.from(frame({...o,[key]:other}))),p.name+' '+key+' '+value+' has no effect')
      count++
    }
    if(options.tint)test('color','#000000','#ffffff')
    if(options.scale)test('scale',.5,4)
    if(options.timed)test('speed',.46,2.7)
    if(p.group==='Music')test('bpm',60,160)
    if(['sign','all'].includes(options.direction))test('direction','Left')
    if(['axis','all'].includes(options.direction))test('direction','Down')
  }
  console.log('FX adjustable settings tested',count)
}
async function catalog(dir){
  verifyControls()
  const w=160,h=90,a=scene(w,h,false),b=scene(w,h,true)
  const originals=[],ids=new Set(),names=new Set(),hashes=new Set()
  const specs=[...F.effects,...F.transitions]
  for(const [i,p] of specs.entries()){
    const o=F.make(p),cut=p.kind==='transition'
    const doc=cut?{cut:o}:{fx:[o]}
    const bundle={format:'NowayFX/1',kind:p.kind,...doc}
    assert.deepEqual(F.preset(JSON.parse(JSON.stringify(bundle))),bundle)
    const frame=t=>cut?F.cross(a,b,w,h,o,t):F.apply(a,w,h,[o],t)
    if(cut){assert.deepEqual(frame(0),a);assert.deepEqual(frame(1),b)}
    else{
      assert.deepEqual(F.apply(a,w,h,[{...o,amount:0}],.5),a)
      assert.deepEqual(F.apply(a,w,h,[{...o,off:true}],.5),a)
    }
    const sample=frame(.41)
    assert.equal(sample.length,a.length)
    assert.ok(sample.every((x,j)=>j%4!==3||x===255))
    const key=hash([sample,frame(.24),frame(.73)])
    assert.ok(!hashes.has(key),'Duplicate preset output '+p.name)
    assert.ok(cut||key!==hash([a,a,a]),'Inactive preset '+p.name)
    hashes.add(key);ids.add(p.id);names.add(p.name)
    originals.push(sample)
    await f.writeFile(path.join(dir,'card'+i+'.png'),png(sample,w,h))
  }
  assert.ok(F.effects.length>=230&&F.transitions.length>=100&&ids.size===specs.length&&names.size===ids.size)
  const movie=path.join(dir,'Catalog.mp4')
  await ff('-framerate','12','-i',path.join(dir,'card%d.png'),'-c:v','libx264','-crf','12','-threads','2','-pix_fmt','yuv420p',movie)
  const raw=await ff('-i',movie,'-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1')
  assert.equal(raw.length,originals.length*a.length)
  const errors=originals.map((v,i)=>mae(v,raw.subarray(i*a.length,(i+1)*a.length)))
  console.log('Catalog',JSON.stringify({effects:F.effects.length,transitions:F.transitions.length,unique:hashes.size,mean:+(errors.reduce((a,b)=>a+b)/errors.length).toFixed(3),max:Math.max(...errors)}))
  assert.ok(Math.max(...errors)<19)
  assert.throws(()=>F.preset({format:'NowayFX/1',kind:'effect',fx:[{id:'invalid'}]}))
  assert.throws(()=>F.stack(Array(7).fill(F.effects[0])))
  assert.throws(()=>F.stack([{id:'e1-0',speed:NaN}]))
  assert.throws(()=>F.stack([{id:'e1-0',color:'invalid'}]))
  assert.equal(F.strength({...F.make(F.effects[1]),amount:1,start:1,fade:.5,duration:2},1.25),.5)
  assert.equal(F.strength({...F.make(F.effects[0]),duration:2},2),0)
}
async function setup(dir){
  const items=[]
  for(const [night,name,tone] of [[false,'Skyline',440],[true,'Moonrise',880]]){
    const still=path.join(dir,name+'.png'),file=path.join(dir,name+'.mp4')
    await f.writeFile(still,png(scene(854,480,night),854,480))
    await ff('-loop','1','-framerate','30','-i',still,'-f','lavfi','-i','sine=frequency='+tone+':duration=1.2','-t','1.2','-c:v','libx264','-threads','2','-pix_fmt','yuv420p','-crf','13','-c:a','aac','-movflags','+faststart',file)
    if(process.env.STUDIO_QA)await f.copyFile(file,path.join(process.env.STUDIO_QA,name+'.mp4'))
    items.push(await D.inspect(file))
  }
  return items
}
async function test(dir){
  await catalog(dir)
  const file=n=>path.join(dir,n)
  const assets=await setup(dir),[a,b]=assets
  const cut=F.make(F.byId.get('t3-0'))
  cut.seconds=.6
  const e=F.make(F.byId.get('e20-0'))
  const p={...S.blank(),size:480,quality:'Master',clips:[S.clip(a,{vfx:[e]}),S.clip(b,{transition:F.byId.get(cut.id).name,cutFx:cut})]}
  assert.ok(Math.abs(S.duration(p)-1.8)<1e-6)
  const q=structuredClone(p)
  q.clips[1].blend=q.clips[1].cutFx.seconds=.3
  const unsplit=structuredClone(q)
  S.split(q,.35)
  assert.ok(Math.abs(q.clips[1].vfx[0].start+.35)<.00001)
  S.timeline.join(q,q.clips[0])
  assert.deepEqual(q,unsplit)
  const doc=new Projects(dir)
  await doc.save(p,assets,file('Show.nshot'));doc.close()
  const api=new Projects(dir),restored=await api.open(file('Show.nshot'));api.close()
  assert.deepEqual(restored.project,p)
  assert.equal((await D.read(file('Show.nshot'))).doc.project.version,6)
  const render=(project,name,mode='mp4')=>R.render(project,assets,{},mode,file(name),null,()=>{})
  const out=await render(restored.project,'Show.mp4')
  assert.ok(out.audio&&out.frames===54)
  const frame=(src,t)=>ff('-ss',String(t),'-i',src,'-frames:v','1','-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1')
  const results=[]
  for(const n of [6,18,21,24,27,30,33,36,45]){
    const t=n/30
    const right=await frame(b.file,Math.max(0,t-.6))
    const left=F.apply(await frame(a.file,Math.min(1.1,t)),854,480,[e],t)
    const expected=t<.6?left:t>=1.2?right:F.cross(left,right,854,480,cut,(t-.6)/.6)
    results.push(mae(expected,await frame(file('Show.mp4'),t)))
  }
  console.log('FX frame errors',JSON.stringify(results))
  assert.ok(results.every(x=>x<7))
  const pcm=await ff('-i',file('Show.mp4'),'-vn','-ar','48000','-ac','1','-f','s16le','pipe:1')
  const tone=(t,hz)=>{
    let x=0,y=0
    for(let i=-2400;i<2400;i++){
      const amp=pcm.readInt16LE((Math.round(t*48000)+i)*2),angle=2*Math.PI*hz*i/48000
      x+=amp*Math.cos(angle);y+=amp*Math.sin(angle)
    }
    return Math.round(Math.hypot(x,y)/2400)
  }
  const levels=[.3,.75,.9,1.05,1.5].map(t=>[tone(t,440),tone(t,880)])
  console.log('FX audio levels',JSON.stringify(levels))
  const [start,incoming,mid,outgoing,end]=levels
  assert.ok(start[0]>1000&&start[1]<80&&end[1]>1000&&end[0]<80)
  assert.ok(incoming[0]>incoming[1]*2&&outgoing[1]>outgoing[0]*2)
  assert.ok(mid.every(x=>x>650)&&Math.abs(mid[0]-mid[1])<180)
  const marked=structuredClone(p)
  marked.fps=25
  marked.clips[0].out=.56
  marked.clips[1].out=.48
  marked.clips[1].blend=marked.clips[1].cutFx.seconds=.2
  const decode=async(name,frames)=>{
    const result=await render(marked,name)
    assert.equal(result.frames,frames)
    const pixels=await ff('-i',file(name),'-an','-vf','scale=192:108','-pix_fmt','rgba','-fps_mode','passthrough','-threads','1','-f','rawvideo','pipe:1')
    assert.equal(pixels.length,frames*192*108*4)
    return pixels
  }
  const full=await decode('Full.mp4',21)
  marked.edit={tracks:{},groups:[],from:.28,to:.64,only:true}
  const range=await decode('Range.mp4',9)
  const slice=(raw,n)=>raw.subarray(n*192*108*4,(n+1)*192*108*4)
  const diffs=Array.from({length:9},(_,n)=>mae(slice(full,n+7),slice(range,n)))
  console.log('FX marked range, 9 decoded frame errors',JSON.stringify(diffs))
  assert.ok(diffs.every(n=>n<5))
  const short=structuredClone(p)
  short.clips[0].out=.19;short.clips[1].out=.34
  assert.equal(S.sequence(short)[1].blend,0)
  assert.ok(Math.abs((await render(short,'Short.mp4')).duration-.53)<.06)
  short.clips[0].out=.32
  assert.equal(S.sequence(short)[1].blend,.16)
  await render(short,'Short.gif','gif')
  const combo=structuredClone(p)
  combo.clips[0].motion=S.motion.create()
  combo.clips[1].grade=S.grade.create({temperature:8})
  combo.layers=[S.layer('pip',0,{len:.4,asset:b.id,vfx:[F.make(F.effects[43])]})]
  await render(combo,'Proof.mp4','preview')
  console.log('PASS FX six-slot validation, preset persistence, version 6, split and join, real overlap, short clips, GIF, motion, grade and PIP')
}
;(async()=>{
  const dir=await f.mkdtemp(path.join(os.tmpdir(),'Noway FX-'))
  try{await test(dir)}finally{await f.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
