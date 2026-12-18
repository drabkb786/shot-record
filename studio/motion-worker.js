'use strict'
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {spawn}=require('node:child_process')
const f=require('node:fs/promises')
const {deflateSync,crc32}=require('node:zlib')
const M=require('./motion')
const G=require('./grade'),Fx=require('./fx')
const path=require('node:path')
function chunk(tag,data){
  const out=Buffer.allocUnsafe(data.length+12)
  out.writeUInt32BE(data.length)
  out.write(tag,4)
  data.copy(out,8)
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4)
  return out
}
function png(pixels,w,h){
  const header=Buffer.alloc(13),stride=w*4,raw=Buffer.allocUnsafe(h*(stride+1))
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=6
  for(let y=0;y<h;y++){
    raw[y*(stride+1)]=0
    raw.set(pixels.subarray(y*stride,(y+1)*stride),y*(stride+1)+1)
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw,{level:1})),chunk('IEND',Buffer.alloc(0))])
}
async function frames(exe,args,bytes,signal,consume){
  if(signal.aborted)throw Error('Cancelled')
  const child=spawn(exe,args,{windowsHide:true,stdio:['ignore','pipe','pipe']})
  const stop=()=>child.kill()
  let message='',error,used=0,index=0
  child.stderr.on('data',b=>message=(message+b).slice(-1400))
  const finished=new Promise(resolve=>{
    child.once('error',e=>error=e)
    child.once('close',resolve)
  })
  signal.addEventListener('abort',stop,{once:true})
  const frame=Buffer.allocUnsafe(bytes)
  try{
    for await(const chunk of child.stdout){
      let i=0
      while(i<chunk.length){
        if(signal.aborted)throw Error('Cancelled')
        const n=Math.min(bytes-used,chunk.length-i)
        chunk.copy(frame,used,i,i+n)
        i+=n;used+=n
        if(used===bytes){await consume(frame,index++);used=0}
      }
    }
    const code=await finished
    if(signal.aborted)throw Error('Cancelled')
    if(error)throw error
    if(code!==0||used||!index)throw Error(message||'Frame decoding failed.')
    return index
  }finally{
    signal.removeEventListener('abort',stop)
    if(child.exitCode===null)stop()
    await finished
  }
}
async function prepare({jobs,exe,w,h,fps,work,matte},signal){
  const total=jobs.reduce((n,j)=>n+j.count,0)
  let done=0,last=-1
  function composite(data,row,t,sw,sh){
    const image=row.motion?M.raster(data,sw,sh,row,t,w,h,fps):Fx.apply(G.apply(data,w,h,row.grade,t),w,h,row.vfx,t)
    if(!row.type)M.flatten(image,matte)
    return image
  }
  for(const {row,sw,sh,count,args,phase,sides,duration} of jobs){
    const save=async(data,i)=>{
      if(signal.aborted)throw Error('Cancelled')
      let image
      if(sides){
        const [a,b]=sides.map(({row,at,len},k)=>{
          const t=i/fps+at
          const out=composite(data.subarray(k*w*h*4,(k+1)*w*h*4),row,t,w,h)
          const ramp=Math.min(len/2,row.fade)
          if(ramp){
            const mix=Math.max(0,Math.min(1,t/ramp,(len-t)/ramp))
            for(let j=0;j<out.length;j+=4)for(let c=0;c<3;c++)out[j+c]*=mix
          }
          return out
        })
        image=Fx.cross(a,b,w,h,row.cutFx,(i/fps+phase)/duration)
      }else image=composite(data,row,i/fps+phase,sw,sh)
      const file=path.join(work,row.id+'-'+String(i).padStart(8,'0')+'.png')
      const bytes=png(image,w,h)
      if(i%30===0){
        const space=await f.statfs(work)
        if(space.bavail*space.bsize<bytes.length+64*1024*1024)throw Error('Low temporary disk space. Shorten the effect or lower the resolution.')
      }
      await f.writeFile(file,bytes,{flag:'wx'})
      const value=Math.floor(100*++done/total)
      if(value!==last){last=value;parentPort.postMessage({progress:value})}
    }
    if(row.type==='cover'){
      const color=Uint8Array.from([...M.rgb(row.color),255])
      for(let i=0;i<count;i++)await save(color,i)
    }else{
      const read=await frames(exe,args,sw*sh*4,signal,save)
      if(read!==count)throw Error('Animation decoded '+read+' of '+count+' expected frames on '+(row.type||'V1')+'.')
    }
  }
}
function task(data,signal,progress){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(Error('Cancelled'))
    const worker=new Worker(__filename,{workerData:data})
    const stop=()=>worker.postMessage('cancel')
    let error,result
    signal?.addEventListener('abort',stop,{once:true})
    worker.on('message',m=>{
      if(m.error)error=Error(m.error)
      else if(m.progress!=null)progress?.(m.progress)
      else result=m.result
    })
    worker.on('error',e=>error=e)
    worker.once('exit',code=>{
      signal?.removeEventListener('abort',stop)
      if(signal?.aborted)return reject(Error('Cancelled'))
      if(error||code!==0)return reject(error||Error('Animation worker stopped.'))
      resolve(result)
    })
  })
}
if(!isMainThread&&workerData?.motionJob){
  const abort=new AbortController()
  parentPort.on('message',()=>abort.abort())
  const job=workerData.motionJob==='track'?require('./tracking').track(workerData,abort.signal,frames):prepare(workerData,abort.signal)
  job.then(result=>parentPort.postMessage({result}),e=>parentPort.postMessage({error:e.message})).finally(()=>parentPort.close())
}
module.exports={task,png}
