'use strict'
const S=require('./model')
const motionWorker=require('./motion-worker')
const {spawn}=require('node:child_process')
const fs=require('node:fs')
const f=fs.promises
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const dec=n=>String(+n.toFixed(6))
const even=n=>Math.max(2,2*Math.round(n/2))
const mediaTypes=['mp4','mov','m4v','mkv','webm','avi','mp3','wav','aac','m4a','flac','ogg','opus','png','jpg','jpeg','webp','gif','bmp']
const imageTypes=['png','jpg','jpeg','webp','bmp']
const base=process.env.NODE_ENV==='test'&&!process.versions.electron?'':path.join(process.resourcesPath||__dirname,'media')
function exe(name){return base?path.join(base,name+'.exe'):name}
function run(tool,args,{signal,limit=8000000,onProgress,onChunk,timeout=0,cwd}={}){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(Error('Cancelled'))
    const proc=spawn(exe(tool),args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']})
    const stop=()=>proc.kill()
    signal?.addEventListener('abort',stop,{once:true})
    let stderr='',size=0,stdout=[],timer,issue
    const fail=text=>{issue=text;stop()}
    if(timeout)timer=setTimeout(()=>fail('Media read timed out.'),timeout)
    proc.on('error',err=>{issue=err.message})
    proc.stderr.on('data',b=>{stderr=(stderr+b).slice(-1800)})
    proc.stdout.on('data',b=>{
      if(onChunk){onChunk(b);return}
      if(onProgress){
        for(const m of String(b).matchAll(/out_time_us=(\d+)/g))onProgress(Number(m[1])/1e6)
      } else {
        size+=b.length
        if(size>limit)fail('Media metadata is too large.')
        else stdout.push(b)
      }
    })
    proc.on('close',code=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',stop)
      if(signal?.aborted)return reject(Error('Export cancelled.'))
      if(issue||code!==0)return reject(Error(issue||stderr.trim()||'Media operation failed.'))
      resolve(Buffer.concat(stdout))
    })
  })
}
const common=['-hide_banner','-loglevel','error','-nostdin','-n']
const input=['-protocol_whitelist','file','-threads','2']
async function probe(file,signal){
  const data=JSON.parse(await run('ffprobe',['-v','error','-protocol_whitelist','file','-show_entries','stream=index,codec_name,codec_type,width,height,duration,time_base,start_time,avg_frame_rate,nb_frames,sample_rate,channels,pix_fmt:stream_disposition=attached_pic:stream_side_data=rotation:format=duration,bit_rate,format_name','-of','json',file],{timeout:45000,signal}))
  const video=data.streams?.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic)
  const audio=data.streams?.find(s=>s.codec_type==='audio')
  const still=imageTypes.includes(path.extname(file).slice(1).toLowerCase())
  const duration=still?5:Number(data.format?.duration||video?.duration||audio?.duration)
  if((!video&&!audio)||!Number.isFinite(duration)||duration<.04||duration>86400)throw Error('Cannot read this file or its duration.')
  return {name:path.basename(file),type:video?(still?'image':'video'):'audio',duration,audio:!!audio,width:video?.width||0,
    format:data.format?.format_name?.split(',')[0]||'',bitrate:Number(data.format?.bit_rate)||0,
    videoIndex:video?.index,audioIndex:audio?.index,videoStart:Number(video?.start_time)||0,audioStart:Number(audio?.start_time)||0,
    rate:video?.avg_frame_rate||'',timeBase:video?.time_base||'',audioBase:audio?.time_base||'',
    frames:Number(video?.nb_frames)||0,pixelFormat:video?.pix_fmt||'',sampleRate:Number(audio?.sample_rate)||0,channels:audio?.channels||0,
    height:video?.height||0,rotation:video?.side_data_list?.find(d=>Number.isFinite(d.rotation))?.rotation||0,codec:video?.codec_name||audio?.codec_name,audioCodec:audio?.codec_name||''}
}
async function stillFrame(a,pos,signal){
  if(!a||a.offline||!['image','video'].includes(a.type)||!Number.isFinite(pos))throw Error('Choose an available picture or video.')
  const at=a.type==='image'?[]:['-ss',dec(S.clamp(pos,0,Math.max(0,a.duration-.04)))]
  const png=await run('ffmpeg',[...common,...input,...at,'-i',a.file,'-map','0:'+a.videoIndex,'-frames:v','1','-an',
    '-vf','scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2','-threads','1','-c:v','png','-f','image2pipe','pipe:1'],{signal,timeout:12000})
  if(!png.length)throw Error('This frame could not be decoded. Move one frame earlier.')
  return 'data:image/png;base64,'+png.toString('base64')
}
async function thumbnail(file,info,signal){
  const png=await run('ffmpeg',[...common,...input,'-i',file,'-map','0:'+info.videoIndex,'-frames:v','1','-vf',
    'scale=248:142:force_original_aspect_ratio=decrease','-threads','1','-c:v','png','-f','image2pipe','pipe:1'],{timeout:40000,signal})
  if(!png.length)throw Error('No readable image in '+info.name)
  return png
}
async function waveform(file,info,signal){
  const bins=1024,peaks=new Uint16Array(bins)
  const samples=Math.max(1,Math.round(info.duration*8000))
  let index=0,tail=-1
  const update=sample=>{
    const bin=Math.min(bins-1,Math.floor((index++/samples)*bins))
    peaks[bin]=Math.max(peaks[bin],Math.abs(sample))
  }
  const onChunk=b=>{
    let pos=0
    if(tail!==-1&&b.length){update((tail|b[0]<<8)<<16>>16);tail=-1;pos++}
    for(;pos+1<b.length;pos+=2)update(b.readInt16LE(pos))
    if(pos<b.length)tail=b[pos]
  }
  await run('ffmpeg',[...common,...input,'-i',file,'-map','0:'+info.audioIndex,'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],{signal,onChunk})
  if(!index)throw Error('No readable audio samples.')
  return Array.from(peaks,n=>Math.round(Math.sqrt(n/32768)*100))
}
async function inspect(file,{quick=false,signal}={}){
  if(!mediaTypes.includes(path.extname(file).slice(1).toLowerCase())||file.toLowerCase().endsWith('.partial.mp4'))throw Error('Choose a finished media file.')
  const info=await probe(file,signal)
  const asset={...info,id:randomUUID(),file}
  if(!quick){
    if(info.type!=='audio')asset.thumb='data:image/png;base64,'+(await thumbnail(file,info,signal)).toString('base64')
    if(info.audio)asset.wave=await waveform(file,info,signal)
  }
  return asset
}
async function matchSound(reference,other,signal){
  async function envelope(a){
    if(!a.audio||a.offline)throw Error('Both sources need online audio for sound matching.')
    const pcm=await run('ffmpeg',[...common,...input,'-i',a.file,'-map','0:a:0','-vn','-t','60','-ac','1','-ar','8000','-f','s16le','pipe:1'],{signal,limit:1100000,timeout:45000})
    const values=new Float64Array(Math.floor(pcm.length/160))
    for(let i=0;i<values.length;i++){
      let energy=0
      for(let j=0;j<160;j+=2)energy+=pcm.readInt16LE(i*160+j)**2
      values[i]=Math.log1p(energy/80000)
    }
    return values
  }
  const a=await envelope(reference),b=await envelope(other)
  const required=Math.max(100,Math.ceil(Math.min(a.length,b.length)*.55))
  const scores=[]
  for(let lag=Math.max(-2000,required-b.length);lag<=Math.min(2000,a.length-required);lag++){
    const low=Math.max(0,lag),high=Math.min(a.length,b.length+lag),n=high-low
    let xy=0,xx=0,yy=0,x=0,y=0
    for(let i=low;i<high;i++){
      const u=a[i],v=b[i-lag]
      x+=u;y+=v;xy+=u*v;xx+=u*u;yy+=v*v
    }
    const vx=xx-x*x/n,vy=yy-y*y/n
    if(vx<n*.02||vy<n*.02)continue
    const score=(xy-x*y/n)/Math.sqrt(vx*vy)
    scores.push({lag,score})
  }
  scores.sort((a,b)=>b.score-a.score)
  const best=scores[0],alternate=scores.find(x=>Math.abs(x.lag-best.lag)>10)
  if(!best||best.score<.65||alternate&&best.score-alternate.score<.06)
    throw Error('No clear audio match. Use a shared clap or another cue and Align source.')
  return {offset:best.lag/100,score:best.score}
}
function graph(project,assets,pictures,mode,work='.'){
  const p=S.clean(project,assets),total=S.duration(p),gif=mode==='gif',proxy=mode==='preview'
  const window=p.edit?.only?S.timeline.range(p.edit):null
  const primary=S.timeline.state(p,'V1')
  if(!total)throw Error('Add at least one video or image to the timeline.')
  const [w,h]=S.dimensions(p,proxy?360:gif?Math.min(480,p.size):p.size)
  const fps=proxy?24:gif?15:p.fps
  const args=[...common,'-filter_complex_threads','3']
  const nodes=[],jobs=[],grades=[]
  function lut(grade,enable=''){
    const file='color-'+grades.length+'.cube'
    grades.push({file,grade})
    return ',format=gbrp,lut3d=file='+file+':interp=trilinear'+enable+',format=yuv420p'
  }
  let count=0,inputNo=0
  const add=(filter)=>{const label='n'+(++count);nodes.push(filter+'['+label+']');return '['+label+']'}
  const source=(file,still,from,len)=>{
    args.push(...input)
    if(still)args.push('-loop','1','-framerate',String(fps))
    else if(from>0)args.push('-ss',dec(from))
    args.push('-t',dec(len+.1),'-i',file)
    return inputNo++
  }
  const fade=(kind,len,duration,amount)=>{
    const sec=Math.min(amount,len/2,duration/2)
    return sec>0?`,${kind}fade=t=in:st=0:d=${dec(sec)},${kind}fade=t=out:st=${dec(len-sec)}:d=${dec(sec)}`:''
  }
  const audio=(idx,len,vol,rate,ramp,effect,reverse=false)=>{
    const fx=idx===null||!effect||effect==='Original'?'':effect==='Reduce noise'?',afftdn=nr=14:tn=1':
      ',highpass=f=85,afftdn=nr=10:tn=1,acompressor=threshold=0.125:ratio=3:attack=8:release=180:makeup=1.6'+(effect==='Podcast'?',dynaudnorm=f=150:g=9:p=0.92:m=5':'')
    const tempo=rate<.5?',atempo=0.5,atempo='+dec(rate*2):rate>2?',atempo=2,atempo='+dec(rate/2):rate===1?'':',atempo='+rate
    const pace=idx===null?'':(reverse?`,atrim=duration=${dec(len*rate)},areverse,asetpts=PTS-STARTPTS`:'')+tempo
    const src=idx===null?'anullsrc=r=48000:cl=stereo,':`[${idx}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,`
    return add(src+`asetpts=PTS-STARTPTS${pace}${fx},volume=${vol},apad,atrim=duration=${dec(len)}${fade('a',len,len,ramp)},asetpts=PTS-STARTPTS`)
  }
  const asset=id=>assets.find(a=>a.id===id)
  function animated(row,len,settings,sw,sh,filter,phase=0){
    const count=Math.max(1,Math.ceil((len-phase)*fps-.000001))
    const decode=[...common,...settings,'-an','-vf',filter+',format=rgba','-fps_mode','passthrough','-frames:v',String(count),'-threads','2','-f','rawvideo','pipe:1']
    jobs.push({row,sw,sh,count,args:decode,phase})
    const idx=inputNo++
    const pattern=path.join(work,row.id+'-%08d.png')
    const still=row.type==='cover'||['title','caption'].includes(row.type)||row.type==='pip'&&asset(row.asset).type==='image'
    const single=!S.fx.active(row)&&(still||!row.type&&(asset(row.asset).type==='image'||row.freeze!=null))&&(!row.motion||row.motion.keys.length===1)&&!row.grade?.grain
    if(single){jobs.at(-1).count=1;decode[decode.indexOf('-frames:v')+1]='1'}
    if(single)args.push(...input,'-loop','1','-framerate',String(fps),'-t',dec(len+.1),'-i',pattern.replace('%08d','00000000'))
    else args.push(...input,'-framerate',String(fps),'-f','image2','-start_number','0','-i',pattern)
    return `[${idx}:v:0]`
  }
  const pairs=[],shots=[]
  let elapsed=0,frames=0,reverseBytes=0
  const parts=S.sequence(p)
  const straight=!parts.some(x=>x.blend)
  for(const c of p.clips){
    const a=asset(c.asset),held=c.freeze!=null
    elapsed+=S.span(c)
    const next=Math.max(frames+1,Math.round(elapsed*fps))
    const len=straight?(next-frames)/fps:S.span(c)
    frames=next
    if(c.reverse){
      reverseBytes+=S.timeline.reverseBytes(c,a)
      if(reverseBytes>S.timeline.reverseBudget)throw Error('Reverse would buffer too many frames. Shorten the reversed clips or use a smaller source.')
    }
    const startArgs=args.length
    const idx=source(a.file,a.type==='image',held?c.freeze:c.in,held?.25:c.out-c.in)
    const bw=even(w*(1-2*p.padding)),bh=even(h*(1-2*p.padding))
    const [light,contrast,sat]=S.looks[c.look]
    let vf=`[${idx}:v:0]setpts=PTS-STARTPTS`
    if(held)vf+=',trim=end_frame=1,tpad=stop_mode=clone:stop_duration=1'
    if(c.reverse)vf+=`,trim=duration=${dec(c.out-c.in)},reverse`
    vf+=`,setpts=(PTS-STARTPTS)/${c.speed},fps=${fps}`
    if(c.rotate)vf+=({90:',transpose=clock',180:',hflip,vflip',270:',transpose=cclock'})[c.rotate]
    if(c.flip)vf+=',hflip'
    if(c.zoom>1)vf+=`,crop=w='trunc(iw/${c.zoom}/2)*2':h='trunc(ih/${c.zoom}/2)*2':x='(iw-ow)*${c.fx}':y='(ih-oh)*${c.fy}'`
    vf+=`,scale=${bw}:${bh}:force_original_aspect_ratio=${c.fit==='Fill'?'increase':'decrease'}:force_divisible_by=2,setsar=1`
    if(c.fit==='Fill')vf+=`,crop=${bw}:${bh}`
    vf+=',format=yuv420p'
    if(c.stabilize)vf+=',deshake=rx=16:ry=16:edge=mirror'
    if(c.look!=='Original'||c.light!==1||c.contrast!==1||c.sat!==1)vf+=`,eq=brightness=${dec(S.clamp(c.light*light-1,-1,1))}:contrast=${dec(c.contrast*contrast)}:saturation=${dec(S.clamp(c.sat*sat,0,3))}`
    if(c.look==='Warm'||c.look==='Cool'||c.look==='Vintage'){
      const r=c.look==='Cool'?-.1:.1
      vf+=`,colorbalance=rm=${r}:bm=${-r},format=yuv420p`
    }
    vf+=`,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x${p.matte.slice(1)},tpad=stop_mode=clone:stop_duration=${dec(len)},trim=duration=${dec(len)},setpts=PTS-STARTPTS`
    shots.push({row:c,settings:args.slice(startArgs),filter:vf.slice(vf.indexOf(']')+1),len})
    const processed=c.motion||S.grade.spatial(c.grade)||S.fx.active(c)
    if(processed&&!primary.hidden){
      const filter=vf.slice(vf.indexOf(']')+1)
      const stream=animated(c,len,args.slice(startArgs),w,h,filter)
      vf=stream+`format=yuv420p,setsar=1,fps=${fps},trim=duration=${dec(len)},setpts=PTS-STARTPTS`
    }
    if(c.grade&&!processed&&!primary.hidden)vf+=lut(c.grade)
    if(primary.hidden)vf+=`,drawbox=color=0x${p.matte.slice(1)}:t=fill`
    pairs.push(add(vf+fade('',len,len,c.fade)))
    if(!gif)pairs.push(audio(a.audio&&!held&&!primary.muted&&c.volume?idx:null,len,c.volume,c.speed,c.fade,c.audioFx,c.reverse))
  }
  let video,tracks=[]
  if(!parts.some(part=>part.blend)){
    nodes.push(pairs.join('')+`concat=n=${p.clips.length}:v=1:a=${gif?0:1}[main]`+(gif?'':'[sound]'))
    video='[main]'
    if(!gif)tracks.push('[sound]')
  }else{
    const kinds={Dissolve:'fade','Wipe left':'wipeleft','Wipe right':'wiperight','Slide left':'slideleft',Circle:'circleopen'}
    const stride=gif?1:2
    const prep=src=>add(src+`format=yuv444p,setpts=PTS-STARTPTS,fps=${fps},settb=AVTB`)
    video=prep(pairs[0])
    let sound=pairs[1]
    for(const part of parts.slice(1)){
      const index=part.i*stride
      const next=prep(pairs[index])
      const d=dec(part.blend)
      video=add(video+next+(part.blend?`xfade=transition=${kinds[part.c.transition]||'fade'}:duration=${d}:offset=${dec(part.start)}`:'concat=n=2:v=1:a=0'))
      if(!gif)sound=add(sound+pairs[index+1]+(part.blend?`acrossfade=d=${d}`:'concat=n=2:v=0:a=1'))
      if(part.i<parts.length-1)video=prep(video)
    }
    video=add(video+'format=yuv420p')
    if(!primary.hidden)for(const part of parts){
      if(!part.blend||!part.c.cutFx)continue
      const first=Math.ceil(part.start*fps-.000001),end=Math.ceil((part.start+part.blend)*fps-.000001)
      const count=end-first,phase=first/fps-part.start
      if(count<=0)continue
      const row={id:'overlap_'+part.i,type:'overlap',cutFx:part.c.cutFx}
      const settings=[...common,'-filter_complex_threads','2']
      const sides=[],chains=[]
      for(const [side,shot] of [shots[part.i-1],shots[part.i]].entries()){
        const source=asset(shot.row.asset)
        const at=phase+(side?0:shot.len-part.blend)
        const seekable=source.type==='video'&&!shot.row.reverse&&shot.row.freeze==null&&!shot.row.stabilize
        let skip=Math.max(0,Math.round(at*fps))
        if(seekable){
          const jump=Math.max(0,skip-fps)
          settings.push(...input,'-ss',dec(shot.row.in+jump*shot.row.speed/fps),'-t',dec((part.blend+1.2)*shot.row.speed+.1),'-i',source.file)
          skip-=jump
        }else{
          settings.push(...shot.settings)
          if(source.type==='image'||shot.row.freeze!=null)skip=0
        }
        sides.push({row:shot.row,at,len:shot.len})
        chains.push(`[${side}:v:0]${shot.filter},trim=start_frame=${skip},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${dec(part.blend+.2)},format=rgba[v${side}]`)
      }
      const decode=[...settings,'-filter_complex',chains.join(';')+';[v0][v1]vstack=inputs=2:shortest=1,format=rgba[v]','-map','[v]','-an','-fps_mode','passthrough','-frames:v',String(count),'-threads','1','-f','rawvideo','pipe:1']
      jobs.push({row,sw:w,sh:2*h,count,args:decode,phase,sides,duration:part.blend})
      const idx=inputNo++
      args.push(...input,'-framerate',String(fps),'-f','image2','-start_number','0','-i',path.join(work,row.id+'-%08d.png'))
      const insert=add(`[${idx}:v:0]format=yuv420p,setsar=1,settb=AVTB,setpts=PTS-STARTPTS+${first}/${fps}/TB`)
      video=add(video+insert+`overlay=0:0:repeatlast=1:eof_action=repeat:enable='gte(n,${first})*lt(n,${end})',format=yuv420p`)
    }
    if(!gif)tracks.push(sound)
  }
  for(const l of S.timeline.program(p)){
    if(l.start>=total)continue
    const len=Math.min(l.len,total-l.start),at=dec(l.start),until=dec(l.start+len)
    const on=`enable='gte(t,${at})*lt(t,${until})'`
    const width=even(w*l.w),height=even(h*l.h)
    const x=Math.round(S.clamp(w*l.x-width/2,0,w-width)),y=Math.round(S.clamp(h*l.y-height/2,0,h-height))
    if(l.type==='pip'&&(l.grade||S.fx.active(l))&&!l.motion)l.motion=S.motion.create()
    if(l.motion&&l.opacity){
      const first=Math.ceil(l.start*fps-.000001),phase=first/fps-l.start
      let settings=[],sw=1,sh=1
      if(l.type==='pip'){
        const a=asset(l.asset),turned=a.rotation%180!==0
        const rw=turned?a.height:a.width,rh=turned?a.width:a.height
        const scale=Math.min(1,Math.max(w,h)*1.5/Math.max(rw,rh))
        sw=even(rw*scale);sh=even(rh*scale)
        settings=[...input]
        if(a.type==='image')settings.push('-loop','1','-framerate',String(fps))
        else if(l.offset+phase>0)settings.push('-ss',dec(l.offset+phase))
        settings.push('-t',dec(len+.1),'-i',a.file)
      }else if(l.type!=='cover'){
        sw=w;sh=h
        if(!pictures[l.id])throw Error('Title could not be rendered.')
        settings=[...input,'-loop','1','-framerate',String(fps),'-i',pictures[l.id]]
      }
      const stream=animated(l,len,settings,sw,sh,`setpts=PTS-STARTPTS,fps=${fps},scale=${sw}:${sh},tpad=stop_mode=clone:stop_duration=${dec(len)}`,phase)
      if(l.motion.blend==='Normal'){
        const lay=add(stream+`format=rgba,setsar=1,setpts=PTS-STARTPTS+${first}/${fps}/TB`)
        video=add(video+lay+`overlay=0:0:format=rgb:repeatlast=0:eof_action=pass:${on},format=yuv420p`)
      }else{
        const id='mix'+count
        nodes.push(video+`fps=${fps},format=gbrp,split[${id}b][${id}c]`)
        nodes.push(stream+`format=rgba,tpad=start_mode=clone:start=${first},split[${id}v][${id}a]`)
        const color=add(`[${id}v]format=gbrp`),mask=add(`[${id}a]alphaextract,format=gray`)
        const mixed=add(`[${id}b]${color}blend=all_mode=${l.motion.blend.toLowerCase()}`)
        const over=add(mixed+mask+'alphamerge')
        video=add(`[${id}c]${over}overlay=0:0:format=rgb:${on},format=yuv420p`)
      }
      const a=asset(l.asset)
      if(!gif&&a?.audio&&l.volume){
        const idx=source(a.file,false,l.offset,len)
        const sound=audio(idx,len,l.volume,1,l.fade,l.audioFx)
        tracks.push(add(`${sound}adelay=${Math.round(l.start*1000)}:all=1`))
      }
    }else if(l.type==='adjust'){
      video=add(`${video}eq=brightness=${dec(l.light-1)}:contrast=${l.contrast}:saturation=${l.sat}:${on}`+(l.grade?lut(l.grade,':'+on):''))
    }else if(l.type==='cover'){
      video=add(`${video}drawbox=x=${x}:y=${y}:w=${width}:h=${height}:color=0x${l.color.slice(1)}@${l.opacity}:t=fill:${on}`)
    } else if(l.type==='blur'||l.type==='zoom'){
      const z=l.type==='zoom',b='b'+count,c='c'+count
      const cw=z?even(w/l.zoom):width,ch=z?even(h/l.zoom):height
      const left=z?Math.round(S.clamp(w*l.x-cw/2,0,w-cw)):x,top=z?Math.round(S.clamp(h*l.y-ch/2,0,h-ch)):y
      nodes.push(`${video}split[${b}][${c}]`)
      const patch=add(`[${c}]crop=${cw}:${ch}:${left}:${top},`+(z?`scale=${w}:${h}`:`boxblur=${Math.max(1,Math.min(18,Math.floor(Math.min(cw,ch)/4)))}:3`))
      video=add(`[${b}]${patch}overlay=${z?0:left}:${z?0:top}:${on}`)
    } else if(l.type==='pip'||l.type==='music'){
      const a=asset(l.asset)
      if((l.type==='music'||!l.opacity)&&(gif||!a.audio||!l.volume))continue
      const idx=source(a.file,a.type==='image',l.offset,len)
      if(l.type==='pip'&&l.opacity){
        const overlay=add(`[${idx}:v:0]scale=${width}:-2,setsar=1,format=yuva420p,colorchannelmixer=aa=${l.opacity},setpts=PTS-STARTPTS+${at}/TB`)
        video=add(`${video}${overlay}overlay=x='max(0,min(W-w,W*${l.x}-w/2))':y='max(0,min(H-h,H*${l.y}-h/2))':eof_action=pass:repeatlast=0:${on}`)
      }
      if(!gif&&a.audio&&l.volume>0){
        const stream=audio(idx,len,l.volume,1,l.fade,l.audioFx)
        tracks.push(add(`${stream}adelay=${Math.round(l.start*1000)}:all=1`))
      }
    } else {
      const file=pictures[l.id]
      if(!file)throw Error('Title could not be rendered.')
      const idx=inputNo++
      args.push(...input,'-i',file)
      const title=add(`[${idx}:v:0]scale=${w}:${h},format=rgba`)
      video=add(`${video}${title}overlay=0:0:${on}`)
    }
  }
  const interval=window?`start=${dec(window.start)}:end=${dec(window.end)}`:''
  if(window)video=add(video+`trim=${interval},setpts=PTS-STARTPTS`)
  if(gif){
    nodes.push(video+'split[ga][gb]')
    nodes.push('[ga]palettegen=stats_mode=diff[pal]')
    nodes.push('[gb][pal]paletteuse=dither=bayer[final]')
  }else{
    nodes.push(video+'format=yuv420p[final]')
    nodes.push(tracks.join('')+(tracks.length>1?`amix=inputs=${tracks.length}:duration=first:normalize=0,`:'')+`alimiter=limit=0.96:level=0:latency=1,atrim=${interval||'duration='+dec(total)},asetpts=PTS-STARTPTS[mix]`)
  }
  if(args.join(' ').length>28000)throw Error('Too many long file paths for a Windows command. Export a shorter sequence first.')
  const encoding=gif?['-loop','0']:['-map','[mix]',...(window?['-r',String(fps),'-fps_mode','cfr']:[]),'-c:v','libx264','-preset',proxy?'ultrafast':'veryfast','-threads','4','-crf',proxy?'25':({Master:'16',High:'20',Compact:'25'})[p.quality],'-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart']
  return {args,jobs,grades,filters:nodes.join(';\n'),encoding,w,h,fps,total:window?.len??total}
}
async function render(p,assets,pictures,mode,dest,signal,progress){
  const work=await f.mkdtemp(path.join(require('node:os').tmpdir(),'noway-edit-'))
  const tmp=path.join(path.dirname(dest),'.'+randomUUID()+path.extname(dest))
  try{
    const files={}
    for(const l of p.layers){
      if(!['caption','title'].includes(l.type))continue
      if(!/^[a-z0-9-]{1,64}$/i.test(l.id))throw Error('Invalid title')
      const png=Buffer.from(pictures[l.id]||'','base64')
      if(png.length>16000000||png.readUInt32BE(0)!==0x89504e47)throw Error('Invalid title image')
      files[l.id]=path.join(work,l.id+'.png')
      await f.writeFile(files[l.id],png)
    }
    const spec=graph(p,assets,files,mode,work)
    for(const {file,grade} of spec.grades){
      if(signal?.aborted)throw Error('Export cancelled.')
      await f.writeFile(path.join(work,file),S.grade.exportCube(grade),{flag:'wx'})
    }
    const pre=spec.jobs.length?55:0
    if(pre){
      const {jobs,w,h,fps}=spec
      await motionWorker.task({motionJob:'prepare',jobs,w,h,fps,work,matte:p.matte,exe:exe('ffmpeg')},signal,n=>progress(Math.round(n*pre/100)))
    }
    const script=path.join(work,'render.txt')
    await f.writeFile(script,spec.filters)
    await run('ffmpeg',[...spec.args,'-/filter_complex',script,'-map','[final]',...spec.encoding,'-t',dec(spec.total),'-progress','pipe:1',tmp],
      {signal,cwd:work,onProgress:seconds=>progress(Math.min(98,pre+Math.round((98-pre)*seconds/spec.total)))})
    const check=await probe(tmp,signal)
    if(check.width!==spec.w||check.height!==spec.h||Math.abs(check.duration-spec.total)>.25+Math.min(1,p.clips.length/spec.fps)||
       (mode!=='gif'&&(!check.audio||check.codec!=='h264'||check.audioCodec!=='aac')))throw Error('The rendered streams did not match the requested output.')
    await run('ffmpeg',[...common,'-xerror',...input,'-i',tmp,'-frames:v','1','-f','null','-'],{signal,timeout:45000})
    if(signal?.aborted)throw Error('Export cancelled.')
    try{ await f.link(tmp,dest) }catch(e){
      if(e.code==='EEXIST')throw Error('That file already exists. Use a new name.')
      await f.copyFile(tmp,dest,fs.constants.COPYFILE_EXCL)
    }
    progress(100)
    return check
  }finally{
    await f.rm(tmp,{force:true}).catch(()=>{})
    await f.rm(work,{recursive:true,force:true}).catch(()=>{})
  }
}
async function trackMotion(p,assets,id,source,signal,progress){
  const project=S.clean(p,assets)
  const row=S.timeline.items(project).find(c=>c.id===id)
  const a=assets.find(a=>a.id===row?.asset)
  if(!a)throw Error('Tracking needs a video source.')
  const request=require('./tracking').request(exe('ffmpeg'),a,project,id,source)
  return motionWorker.task(request,signal,progress)
}
module.exports={stillFrame,trackMotion,matchSound,mediaTypes,imageTypes,probe,inspect,thumbnail,waveform,graph,render,run}
