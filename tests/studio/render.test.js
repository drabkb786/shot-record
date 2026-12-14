'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
process.env.NODE_ENV='test'
const S=require('../../studio/model')
const R=require('../../studio/render')
function ff(...args){
  const r=spawnSync('ffmpeg',['-loglevel','error','-xerror','-nostdin',...args],{maxBuffer:8000000})
  if(r.status!==0)throw Error(String(r.stderr))
  return r.stdout
}
async function test(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'Noway Studio ü-'))
  try{
    const src=path.join(dir,'First scene.mp4'),snd=path.join(dir,'Music.wav'),photo=path.join(dir,'cover.png')
    ff('-f','lavfi','-i','testsrc2=size=480x270:rate=30:d=4','-f','lavfi','-i','sine=frequency=440:duration=4','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',src)
    ff('-f','lavfi','-i','sine=frequency=750:duration=4',snd)
    ff('-f','lavfi','-i','color=red:size=360x360','-frames:v','1','-threads','1',photo)
    const assets=await Promise.all([src,snd,photo].map(R.inspect))
    const [v,a,i]=assets
    assert.ok(a.wave.length&&v.thumb&&i.thumb)
    const p=S.blank()
    p.clips.push(S.clip(v))
    S.split(p,2)
    p.clips[0].volume=0
    p.clips[1].speed=2
    p.clips[1].look='Warm'
    p.clips[1].fade=.2
    p.clips.push(S.clip(i,{out:1}))
    p.ratio='9:16'
    p.size=480
    assert.equal(S.duration(p),4)
    const layers=[S.layer('zoom',0,{len:.4}),S.layer('cover',1,{len:.5,color:'#00ff00',w:.5,h:.45}),S.layer('blur',2,{len:.4}),
      S.layer('pip',.3,{asset:v.id,len:1.5,w:.21,opacity:.77}),S.layer('music',0,{asset:a.id,len:3.6,volume:.7}),
      ...S.parseSrt('1\n00:00:02,600 --> 00:00:02,900\nHello\n')]
    p.layers=layers
    assert.equal(S.parseSrt(S.srt(p))[0].text,'Hello')
    const pics={[layers.at(-1).id]:(await fs.readFile(photo)).toString('base64')}
    const out=path.join(dir,'Studio.mp4')
    const check=await R.render(p,assets,pics,'mp4',out,null,()=>{})
    assert.deepEqual([check.width,check.height,check.audio],[480,854,true])
    assert.ok(Math.abs(check.duration-4)<.12)
    ff('-i',out,'-map','0:v:0','-map','0:a:0','-f','null','-')
    const pixel=time=>ff('-ss',String(time),'-i',out,'-frames:v','1','-vf','crop=4:4:238:424,scale=1:1','-pix_fmt','rgb24','-f','rawvideo','pipe:1')
    assert.ok(pixel(1.2)[1]>180)
    assert.ok(pixel(2.7)[0]>175)
    const pcm=ff('-i',out,'-t','0.8','-ac','1','-ar','8000','-f','s16le','pipe:1')
    assert.ok(new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2).some(x=>x>300))
    console.log('PASS 3-clip portrait MP4, H264/AAC, 4 seconds, 6 layers, music during mute, mask and title pixels, full decode')
    const guard=path.join(dir,'existing.mp4')
    await fs.writeFile(guard,'keep')
    const cut=S.blank()
    cut.clips.push(S.clip(v,{out:.7}))
    cut.ratio='1:1'
    await assert.rejects(R.render(cut,assets,{},'preview',guard,null,()=>{}))
    assert.equal(await fs.readFile(guard,'utf8'),'keep')
    const cancel=new AbortController()
    cancel.abort()
    const abortFile=path.join(dir,'cancel.mp4')
    await assert.rejects(R.render(p,assets,pics,'mp4',abortFile,cancel.signal,()=>{}))
    await assert.rejects(fs.stat(abortFile))
    console.log('PASS cancellation and file collision')
    const gif=await R.render(cut,assets,{},'gif',path.join(dir,'demo.gif'),null,()=>{})
    assert.equal(gif.codec,'gif')
    console.log('PASS GIF, square canvas')
    const mix=S.blank()
    mix.size=480
    mix.clips=[S.clip(v,{out:1.5,audioFx:'Speech'}),S.clip(i,{out:1,transition:'Dissolve'}),S.clip(v,{out:.7}),S.clip(i,{out:1,transition:'Wipe left',blend:.3})]
    mix.layers=[S.layer('music',0,{len:3.2,asset:a.id,audioFx:'Podcast'})]
    assert.ok(Math.abs(S.duration(mix)-3.4)<.00001)
    assert.equal(S.at(mix,1.2).i,1)
    const blendFile=path.join(dir,'Transition.mp4')
    const blend=await R.render(mix,assets,{},'mp4',blendFile,null,()=>{})
    assert.ok(Math.abs(blend.duration-3.4)<.12)
    ff('-i',blendFile,'-f','null','-')
    console.log('PASS dissolve, cut, wipe, speech and podcast filters, full decode')
    if(process.env.STUDIO_SAMPLE){
      await fs.mkdir(process.env.STUDIO_SAMPLE,{recursive:true})
      for(const file of [src,snd,photo])await fs.copyFile(file,path.join(process.env.STUDIO_SAMPLE,path.basename(file)))
    }
  }finally{await fs.rm(dir,{force:true,recursive:true})}
}
test().catch(e=>{console.error(e);process.exitCode=1})
