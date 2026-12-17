'use strict'
process.env.NODE_ENV='test'
const {spawnSync}=require('node:child_process')
const path=require('node:path'),os=require('node:os'),f=require('node:fs/promises')
const assert=require('node:assert/strict')
const S=require('../../studio/model'),M=S.motion,R=require('../../studio/render'),D=require('../../studio/document')
const {png}=require('../../studio/motion-worker')
const {Projects}=require('../../studio/projects')
const W=480,H=270
function ff(...args){
  const r=spawnSync('ffmpeg',['-nostdin','-loglevel','error','-xerror',...args],{maxBuffer:60000000})
  if(r.status!==0)throw Error(String(r.stderr))
  return r.stdout
}
function chart(frame){
  const out=new Uint8Array(W*H*4)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=(y*W+x)*4
    let rgb=[0,255,0]
    if(frame===-1){
      const s=(x/W+y/H)/2
      rgb=[24+s*40,32+s*36,78+s*95]
      if((x%36===0||y%36===0)&&y<214)rgb=[52,69,127]
      if((x-340)**2+(y-74)**2<36**2)rgb=[255,181,104]
      if(y>212+12*Math.sin(x/55))rgb=[29,45,83]
      if(y>235+8*Math.cos(x/49))rgb=[18,29,62]
    }else{
      const dx=x-144-4*frame,dy=y-128
      if(dx*dx/4600+(dy-110)**2/6800<1)rgb=[97,72,196]
      if(Math.abs(dx)<16&&dy>30&&dy<62)rgb=[193,98,74]
      if((dx/45)**2+((dy+12)/52)**2<1)rgb=[50,30,47]
      if(Math.abs(dx)<33&&dy< -50&&dy> -76+(dx%6)*2)rgb=[52,31,44]
      if((dx/41)**2+(dy/50)**2<1)rgb=[245,165,111]
      if(dy< -18-dx*.35&&((dx/44)**2+((dy+10)/55)**2<1))rgb=[54,32,55]
      if((Math.abs(dx)-16)**2+(dy+4)**2<23)rgb=[44,29,49]
      if(Math.abs(dx)<13&&Math.abs(dy-25+dx*dx/29)<2)rgb=[135,54,59]
      if(Math.abs(dx+48)<2&&dy< -23&&dy> -67)rgb=[235,144,91]
      if(Math.abs(dx-46)<3&&dy> -40&&dy<34)rgb=[93,199,70]
    }
    out[i]=rgb[0];out[i+1]=rgb[1];out[i+2]=rgb[2];out[i+3]=255
  }
  return out
}
function unit(){
  const m=M.create()
  m.keys[0].ease='Custom';m.keys[0].curve=[.15,.8,.25,1]
  M.set(m,1,{x:1,rotation:360,opacity:0})
  assert.ok(M.sample(m,.5).x>.8)
  m.keys[0].ease='Hold'
  assert.equal(M.sample(m,.75).x,0)
  m.keys[0].ease='Smooth'
  assert.ok(Math.abs(M.sample(m,.5).rotation-180)<.001)
  assert.throws(()=>M.clean({...m,keys:[m.keys[0],m.keys[0]]}),/same time/)
  assert.throws(()=>M.clean({...m,version:10}),/unsupported/)
  const clip={motion:m},v=M.sample(m,.7)
  M.shift(clip,.5)
  assert.deepEqual(M.sample(clip.motion,.2),v)
  for(const color of ['#00ff00','#0000ff','#f245dc','#202020']){
    const c={...m.chroma,color,on:true}
    const data=M.keyPixels([...M.rgb(color),255,240,110,40,255],2,1,c)
    assert.equal(data[3],0);assert.equal(data[7],255)
  }
  const pixels=[0,255,0,255,93,199,70,255,241,155,97,255]
  const spill=M.keyPixels(pixels,3,1,m.chroma)
  assert.ok(spill[5]<199&&spill[7]>0&&spill[7]<255)
  assert.ok(M.keyPixels(pixels,3,1,{...m.chroma,choke:1})[7]<spill[7])
  const fake={type:'cover',motion:M.create(),x:.5,y:.5,w:.5,h:.5,opacity:1}
  const alpha=()=>M.raster([255,0,0,255],1,1,fake,.5,64,64,30)
  fake.motion.mask='Ellipse'
  fake.motion.keys[0].v.feather=.5
  let frame=alpha()
  assert.equal(frame[4*(32*64+32)+3],255)
  assert.ok(frame[4*(32*64+42)+3]>0&&frame[4*(32*64+42)+3]<255)
  fake.motion.invert=true
  assert.equal(alpha()[4*(32*64+32)+3],0)
  fake.motion.mask='None'
  M.set(fake.motion,1,{x:.45,pitch:35,yaw:-40,depth:.2,tlx:.25})
  frame=alpha()
  fake.motion.shutter=1
  assert.notDeepEqual(alpha(),frame)
  console.log('PASS curves, hold, typed keys, green, blue, custom and neutral mattes, despill, edge choke, feather, inversion, perspective and shutter')
}
async function test(dir){
  unit()
  const file=n=>path.join(dir,n)
  const camera=file('Presenter.mp4'),scene=file('Backdrop.png')
  await f.writeFile(scene,png(chart(-1),W,H))
  for(let i=0;i<30;i++)await f.writeFile(file('frame'+i+'.png'),png(chart(i),W,H))
  ff('-framerate','30','-i',file('frame%d.png'),'-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-pix_fmt','yuv420p','-crf','14','-threads','2','-c:a','aac',camera)
  if(process.env.STUDIO_QA)for(const name of ['Backdrop.png','Presenter.mp4'])await f.copyFile(file(name),path.join(process.env.STUDIO_QA,name))
  const media=await Promise.all([scene,camera].map(v=>D.inspect(v)))
  const m=M.create()
  Object.assign(m.chroma,{on:true,soft:.18,smooth:.1})
  m.keys[0].ease='Smooth'
  M.set(m,.8,{x:.09,y:-.04,scale:.83,rotation:12,opacity:.86})
  const p={...S.blank(),size:480,clips:[S.clip(media[0],{out:1})],layers:[S.layer('pip',0,{asset:media[1].id,x:.5,y:.5,w:1,len:1,volume:1,motion:m})]}
  const l=p.layers[0]
  for(const kind of ['Face','Object']){
    const result=await R.trackMotion(p,media,l.id,{kind,start:0,seconds:1,x:.3,y:128/H,w:96/W,h:120/H})
    const error=Math.max(...result.points.map(q=>Math.abs(q.x*W-(144+120*q.t))))
    console.log('Tracking',kind,result.points.length,error)
    assert.ok(!result.lost&&result.points.length===15&&error<6)
  }
  const save=file('Motion.nshot'),api=new Projects(dir)
  await api.save(p,media,save);api.close()
  const other=new Projects(dir),restored=await other.open(save)
  other.close()
  assert.deepEqual(restored.project,p)
  assert.equal((await D.read(save)).doc.project.version,4)
  const copy=structuredClone(p)
  S.timeline.splitLayer(copy,copy.layers[0],.4)
  assert.deepEqual(M.sample(copy.layers[1].motion,.1),M.sample(l.motion,.5))
  S.timeline.join(copy,copy.layers[0])
  assert.deepEqual(copy,p)
  const render=(doc,name,mode='mp4',signal)=>R.render(doc,media,{},mode,file(name),signal,()=>{})
  const out=await render(restored.project,'Composite.mp4')
  assert.ok(out.audio&&out.frames===30)
  function getFrames(file){
    return ff('-i',file,'-an','-vf','scale=480:270','-pix_fmt','rgba','-threads','1','-f','rawvideo','-')
  }
  const original=getFrames(camera),encoded=getFrames(file('Composite.mp4')),bg=chart(-1)
  const area=W*H*4,measured=[]
  for(const i of [0,6,12,18,24]){
    const source=original.subarray(area*i,area*(i+1))
    const drawn=M.raster(source,W,H,l,i/30,W,H,30)
    let error=0
    for(let j=0;j<area;j+=4){
      const alpha=drawn[j+3]/255
      for(let k=0;k<3;k++)error+=Math.abs(drawn[j+k]*alpha+bg[j+k]*(1-alpha)-encoded[i*area+j+k])
    }
    measured.push(+(error/(W*H*3)).toFixed(3))
  }
  console.log('PASS motion frame comparison',JSON.stringify(measured))
  assert.ok(measured.every(x=>x<8))
  const pixel=(x,y)=>Array.from(encoded.subarray(4*(x+y*W),4*(x+y*W)+3))
  assert.ok(pixel(21,20)[2]>70&&pixel(144,133)[0]>185&&pixel(96,85)[0]>125)
  assert.ok(pixel(190,118)[1]<170)
  const proof=await render(p,'Proof.mp4','preview')
  assert.equal(proof.frames,24)
  const gif=await render(p,'Animated.gif','gif')
  assert.equal(gif.frames,15)
  const alt=structuredClone(p)
  alt.clips[0].motion=M.create()
  alt.layers[0].start=.2
  alt.layers[0].motion.blend='Screen'
  const layer=alt.layers[0].motion
  layer.mask='Ellipse'
  M.set(layer,.3,{tlx:.18,pitch:28,yaw:15,mx:.4,feather:.25})
  await render(alt,'Blend.mp4')
  assert.notDeepEqual(getFrames(file('Blend.mp4')),encoded)
  const token=new AbortController()
  await assert.rejects(R.render(p,media,{},'mp4',file('Aborted.mp4'),token.signal,n=>{if(n>1)token.abort()}),/ancel/)
  await assert.rejects(f.stat(file('Aborted.mp4')),/ENOENT/)
  console.log('PASS animated webcam, hair detail, project reopening, split, matte cleanup, audio, 24 fps proof, GIF, screen blend and cancellation')
}
;(async()=>{
  const dir=await f.mkdtemp(path.join(os.tmpdir(),'Noway motion-'))
  try{await test(dir)}finally{await f.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
