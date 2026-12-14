'use strict'
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const os=require('node:os')
process.env.NODE_ENV='test'
const S=require('../../studio/model')
const R=require('../../studio/render')
const ff=(...args)=>R.run('ffmpeg',['-v','error','-nostdin','-n',...args],{timeout:120000})
const results=[]
function experimental(filters,bounds){
  let i=0
  const adjusted=filters.replace(/,trim=duration=0\.215,setpts=PTS-STARTPTS/g,()=>{
    const frames=bounds[i+1]-bounds[i]
    i++
    return ',trim=end_frame='+frames+',setpts=PTS-STARTPTS'
  })
  assert.equal(i,12)
  const rows=adjusted.split(';\n')
  const join=rows.findIndex(row=>row.includes('concat=n=12:v=1:a=1[main][sound]'))
  assert.ok(join>=0)
  const ids=rows[join].match(/\[n\d+\]/g)
  assert.equal(ids.length,24)
  const video=ids.filter((_,j)=>j%2===0).join('')
  const audio=ids.filter((_,j)=>j%2===1).join('')
  rows.splice(join,1,video+'concat=n=12:v=1:a=0[main]',audio+'concat=n=12:v=0:a=1[sound]')
  return rows.join(';\n')
}
async function measure(dir,assets,rate){
  const bounds=Array.from({length:13},(_,i)=>Math.round(i*215*rate/1000))
  const p={...S.blank(),size:480,fps:rate,clips:Array.from({length:12},(_,i)=>S.clip(assets[i%2],{out:.215}))}
  const graph=R.graph(p,assets,{},'mp4')
  for(const variant of ['shipped','cumulative']){
    const prefix=path.join(dir,variant+rate)
    const out=prefix+'.mp4'
    fs.writeFileSync(prefix+'.txt',variant==='shipped'?graph.filters:experimental(graph.filters,bounds))
    await ff(...graph.args,'-/filter_complex',prefix+'.txt','-map','[final]',...graph.encoding,'-t','2.58',out)
    const get=async(...args)=>JSON.parse(await R.run('ffprobe',['-v','error',...args,'-of','json',out]))
    const {frames}=await get('-select_streams','v:0','-show_entries','frame=best_effort_timestamp_time')
    const pts=frames.map(f=>Number(f.best_effort_timestamp_time))
    const pixels=await ff('-xerror','-i',out,'-vf','scale=1:1','-fps_mode','passthrough','-pix_fmt','gray','-threads','1','-f','rawvideo','pipe:1')
    assert.equal(pixels.length,pts.length)
    const cuts=pts.map((_,i)=>i).filter(i=>i>0&&(pixels[i]>127)!==(pixels[i-1]>127))
    const {streams}=await get('-select_streams','a:0','-show_entries','stream=duration')
    await ff('-xerror','-i',out,'-map','0:a:0','-f','null','-')
    const audio=Number(streams[0].duration)
    const maxGapFrames=Math.max(...pts.slice(1).map((t,i)=>(t-pts[i])*rate))
    const result={rate,variant,expected:bounds.at(-1),actual:pts.length,maxGapFrames:+maxGapFrames.toFixed(3),audio,cuts}
    results.push(result)
    if(variant==='cumulative'){
      assert.deepEqual(cuts,bounds.slice(1,-1))
      assert.equal(pts.length,bounds.at(-1))
      assert.ok(maxGapFrames<1.002&&Math.abs(audio-2.58)<.002)
    }
  }
}
async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'noway-cadence-'))
  try{
    const assets=[]
    for(const color of ['black','white']){
      const file=path.join(dir,color+'.mp4')
      await ff('-f','lavfi','-i','color=c='+color+':s=96x64:d=1:r=60','-f','lavfi','-i','sine=duration=1:sample_rate=48000','-c:v','libx264','-c:a','aac',file)
      assets.push(await R.inspect(file))
    }
    for(const rate of [24,30,60])await measure(dir,assets,rate)
    if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(results,null,2)+'\n',{flag:'wx'})
  }finally{
    fs.rmSync(dir,{force:true,recursive:true})
    console.log('CADENCE '+JSON.stringify(results))
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
