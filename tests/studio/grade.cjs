'use strict'
process.env.NODE_ENV='test'
const assert=require('node:assert/strict')
const path=require('node:path'),os=require('node:os'),f=require('node:fs/promises')
const S=require('../../studio/model'),G=S.grade,R=require('../../studio/render'),D=require('../../studio/document')
const {Projects}=require('../../studio/projects')
const {png}=require('../../studio/motion-worker')
const w=854,h=480
const identity='LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n'
function chart(cast=false){
  const a=new Uint8ClampedArray(w*h*4)
  const bars=[[242,241,225],[220,193,58],[46,191,189],[67,160,87],[201,77,143],[212,71,54],[66,81,181],[37,38,40]]
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
    const u=x/w,v=y/h
    const wave=Math.sin(u*13+v*260)+Math.cos(x*.13+y*.6)
    const m=v>.63?1.26-v:v
    const sun=Math.hypot(u-.665,(m-.376)*.56)
    let p=[52+334*m,90+129*m,169-86*m]
    if(sun<.082)p=[255,239,174]
    if(m>.52-.12*Math.sin(u*6)-.045*Math.cos(u*22)-.014*Math.sin(u*53))p=[114,86,125]
    if(m>.565-.093*Math.cos(u*8)-.043*Math.sin(u*19)-.015*Math.cos(u*71))p=[49,71,100]
    if(v>.63)p=p.map((z,k)=>z*.79+wave*5+16*k)
    if(v>.6+.08*Math.sin(4*u)+u*.22&&u<.51||v>.97-.26*u&&u>.81)p=[20,44,60]
    if(v>.71&&v<.735&&Math.abs(u-.645)<(.735-v)*.96+.032)p=[41,37,54]
    if(v>.45&&v<.701&&u<.64&&u>.64-(v-.45)*.265)p=[251,207,124]
    if(v>.52&&v<.701&&u>.645&&u<.645+(v-.52)*.29)p=[200,60,42]
    if(v>.88&&v<.937&&u>.07&&u<.93)p=bars[Math.floor((u-.07)/.86*8)]
    if(v>=.937&&v<.97&&u>.07&&u<.93)p=Array(3).fill(Math.floor((u-.07)/.86*16)*17)
    if(cast)p=[p[0]*.69+8,p[1]*.81+6,p[2]*.92+21]
    a[i]=p[0];a[i+1]=p[1];a[i+2]=p[2];a[i+3]=255
  }
  return a
}
function verify(){
  const a=chart(),b=chart(true),read=p=>G.scopes(p,w,h)
  const on=(o,p=a)=>G.apply(p.slice(),w,h,G.create(o))
  const mae=(a,b)=>a.reduce((n,x,i)=>n+(i%4===3?0:Math.abs(x-b[i])),0)/(w*h*3)
  assert.ok(mae(a,on({}))<.5)
  assert.deepEqual(on({mix:0,exposure:3,grain:100}),a)
  const stats=read(a)
  for(const bins of [...stats.histogram,...stats.parade,stats.vectors])assert.equal(bins.reduce((n,x)=>n+x,0),w*h)
  const match=G.match(read(b),stats)
  const before=mae(b,a),after=mae(on({match},b),a)
  assert.ok(after<2&&before>12)
  console.log('Shot match RGB error',before.toFixed(3),after.toFixed(3))
  assert.ok(mae(on({match:G.auto(stats)}),a)>1)
  const wb=G.balance(96,112,160)
  const gray=G.apply(Uint8ClampedArray.from([96,112,160,171]),1,1,G.create({match:wb}))
  assert.ok(Math.max(...gray.slice(0,3))-Math.min(...gray.slice(0,3))<=2&&gray[3]===171)
  assert.throws(()=>G.auto(read(new Uint8Array(w*h*4))))
  assert.throws(()=>G.balance(255,0,0))
  const cube=G.cube(identity)
  assert.ok(mae(on({lut:cube}),a)<.5)
  const flip=G.cube(identity.replace('1 0 0','0 0 1'))
  assert.deepEqual([...G.apply(Uint8ClampedArray.from([255,0,0,64]),1,1,G.create({lut:flip}))],[0,0,255,64])
  for(const s of ['LUT_1D_SIZE 2',identity+'1 0 0\n',identity.slice(0,-6),identity.replace('2','66'),identity.replace('1 0 0','NaN 0 0'),'DOMAIN_MIN 1 1 1\n'+identity])assert.throws(()=>G.cube(s))
  for(const g of [{lut:{...cube,data:'='}},{exposure:Infinity},{match:{}},{curves:{Master:[[0,0],[.7,.8],[.4,.8],[1,1]]}}])assert.throws(()=>G.create(g))
  const curve=G.curve([[0,0],[.2,.4],[.7,.71],[1,1]])
  for(let i=0;i<100;i++)assert.ok(curve(i/100)<=curve((i+1)/100))
  for(const p of Object.values(G.presets))assert.ok(mae(on(p),a)>1)
  const orange=Uint8ClampedArray.from([175,112,65,255,30,135,195,255,101,101,101,255])
  const skin=G.apply(orange.slice(),3,1,G.create({hsl:{Skin:[3,12,32]}}))
  assert.ok(skin[0]>orange[0]+8&&Math.abs(skin[4]-orange[4])<=1&&Math.abs(skin[8]-orange[8])<=1)
  const grain=G.create({grain:100})
  assert.deepEqual(on(grain),on(grain))
  assert.ok(mae(on(grain),G.apply(a.slice(),w,h,grain,.3))>10)
  console.log('PASS color controls, scopes, white balance, selective skin, presets, LUT limits, curves, grain and opacity')
}
async function main(dir){
  verify()
  const file=name=>path.join(dir,name)
  const decode=async(name,t=0)=>R.run('ffmpeg',['-v','error','-ss',String(t),'-i',file(name),'-frames:v','1','-threads','1','-pix_fmt','rgba','-f','rawvideo','pipe:1'])
  const refs=['Harbor','Dusk']
  for(const name of refs){
    await f.writeFile(file(name+'.png'),png(chart(name==='Dusk'),w,h))
    await R.run('ffmpeg',['-v','error','-loop','1','-i',file(name+'.png'),'-f','lavfi','-i','sine=frequency=330:duration=1','-t','1','-r','30','-pix_fmt','yuv420p','-c:v','libx264','-threads','2','-crf','13','-c:a','aac',file(name+'.mp4')])
  }
  await f.writeFile(file('Identity.cube'),identity)
  if(process.env.STUDIO_QA)for(const name of ['Harbor.mp4','Dusk.mp4','Identity.cube'])await f.copyFile(file(name),path.join(process.env.STUDIO_QA,name))
  const media=await Promise.all(refs.map(n=>D.inspect(file(n+'.mp4'))))
  assert.ok((await R.stillFrame(media[0],.4)).startsWith('data:image/png;base64,iVBOR'))
  await assert.rejects(R.stillFrame(null,.5),/available/)
  const [a,b]=await Promise.all(refs.map(n=>decode(n+'.mp4')))
  const scope=p=>G.scopes(p,w,h)
  const grade=G.create({...G.presets['Teal & gold'],exposure:.12,temperature:6,curves:{Blue:[[0,.02],[.4,.445],[1,.96]]},lut:G.cube(identity),match:G.match(scope(b),scope(a))})
  const p={...S.blank(),name:'Harbor',size:480,quality:'Master',clips:[S.clip(media[0]),S.clip(media[1],{grade})]}
  const doc=new Projects(dir)
  await doc.save(p,media,file('Harbor.nshot'));doc.close()
  const api=new Projects(dir),reopened=await api.open(file('Harbor.nshot'));api.close()
  assert.deepEqual(reopened.project,p)
  assert.equal((await D.read(file('Harbor.nshot'))).doc.project.version,5)
  const render=(project,name,mode='mp4')=>R.render(project,media,{},mode,file(name),null,()=>{})
  const actual=await render(reopened.project,'Result.mp4')
  assert.ok(actual.audio&&actual.frames===60)
  const expected=G.apply(new Uint8ClampedArray(b),w,h,grade),output=await decode('Result.mp4',1.3)
  const errors=(src,dst)=>src.reduce((n,x,i)=>n+(i%4===3?0:Math.abs(x-dst[i])),0)/(w*h*3)
  const diff=errors(expected,output)
  const avg=s=>s.mean.map(x=>+(x*255).toFixed(2))
  console.log('Graded RGB error',diff.toFixed(3),'scope means',avg(scope(expected)),avg(scope(output)))
  assert.ok(diff<7&&errors(output,b)>8)
  assert.ok(avg(scope(expected)).every((v,i)=>Math.abs(v-avg(scope(output))[i])<6))
  const cube=G.cube(G.exportCube(grade))
  assert.ok(errors(expected,G.apply(new Uint8ClampedArray(b),w,h,G.create({lut:cube})))<.6)
  const adj={...p,clips:[S.clip(media[0])],layers:[S.layer('adjust',.3,{len:.4,grade:G.create({saturation:-100})})]}
  await render(adj,'Adjust.mp4')
  const chroma=p=>p.reduce((n,v,i)=>n+(i%4?0:Math.abs(v-p[i+2])),0)/(w*h)
  const values=await Promise.all([.1,.5,.9].map(async t=>chroma(await decode('Adjust.mp4',t))))
  assert.ok(values[0]>35&&values[1]<6&&values[2]>35,JSON.stringify(values))
  const mix={...p,clips:[S.clip(media[0],{out:.4,grade:G.create({grain:20,vignette:30})})],layers:[S.layer('pip',0,{asset:media[1].id,len:.4,w:.5,grade,motion:S.motion.create()})]}
  assert.equal((await render(mix,'Composite.mp4')).frames,12)
  assert.equal((await render(mix,'Composite.gif','gif')).frames,6)
  assert.throws(()=>S.layer('adjust',0,{grade:G.create({grain:10})}))
  console.log('PASS graded export, look reload, timed adjustment, PIP, motion, grain, vignette, GIF and audio')
}
;(async()=>{
  const dir=await f.mkdtemp(path.join(os.tmpdir(),'Noway grade-'))
  try{await main(dir)}finally{await f.rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
