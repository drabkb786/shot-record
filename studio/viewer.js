'use strict'
const $=s=>document.querySelector(s),S=Studio
const bridge=window.studioAPI
let project=S.blank(),assets=[],selected='',time=0,playing=false,muted=false
const canvas=$('#screen'),ctx=canvas.getContext('2d',{alpha:false})
const asset=id=>assets.find(a=>a.id===id)
const players=new Map(),failed=new Set()
let baseTime=0,baseReal=0,paintJob=0,frameJob=0
const current=()=>[...project.clips,...project.layers].find(c=>c.id===selected)
const lengthOf=()=>S.duration(project)
function caption(g,l,w,h){
  const size=Math.round(Math.min(w,h)*l.size*.01)
  g.save()
  g.font=`700 ${size}px "Segoe UI","Arial",sans-serif`
  g.textBaseline='middle'
  g.textAlign='center'
  const x=w*l.x,lines=[]
  for(const para of l.text.split('\n')){
    let line=''
    for(const word of para.split(' ')){
      const next=(line?line+' ':'')+word
      if(line&&g.measureText(next).width>w*.87){lines.push(line);line=word}
      else line=next
    }
    lines.push(line)
  }
  g.globalAlpha=l.opacity
  lines.forEach((line,i)=>{
    const y=h*l.y+(i-(lines.length-1)/2)*size*1.32
    const width=Math.min(g.measureText(line).width,w*.9)
    if(l.box){
      g.fillStyle='rgba(9,10,17,.84)'
      g.beginPath()
      g.roundRect(x-width/2-size*.38,y-size*.64,width+size*.76,size*1.3,size*.17)
      g.fill()
    }else{g.shadowColor='rgba(0,0,0,.8)';g.shadowBlur=size*.12;g.shadowOffsetY=size*.055}
    g.fillStyle=l.color
    g.fillText(line,x,y,w*.9)
  })
  g.restore()
}
function titles(mode){
  const c=document.createElement('canvas')
  const [w,h]=S.dimensions(project,mode==='gif'?480:mode==='preview'?360:project.size)
  c.width=w;c.height=h
  const g=c.getContext('2d'),out={}
  for(const l of project.layers){
    if(!['caption','title'].includes(l.type))continue
    g.clearRect(0,0,w,h)
    caption(g,l,w,h)
    out[l.id]=c.toDataURL('image/png').split(',')[1]
  }
  return out
}
function drawSoon(){cancelAnimationFrame(paintJob);paintJob=requestAnimationFrame(draw)}
function mediaAt(item,a,pos,rate,volume,inUse){
  if(gradeSession?.id===item.id&&gradeSession.still)return gradeSession.still
  if(a.offline)return null
  const proxy=useProxies&&a.proxy
  const key=item.id+'/'+a.id+(proxy?'/proxy':'')
  let el=players.get(key)
  if(!el){
    el=document.createElement(a.type==='image'?'img':a.type)
    if(a.type!=='image'){
      el.preload='auto';el.playsInline=true
      el.onloadedmetadata=el.onloadeddata=el.onseeked=el.oncanplay=drawSoon
    }else el.onload=drawSoon
    el.onerror=()=>{
      if(proxy&&a.proxy===proxy){
        a.proxy=null;a.jobs.proxy={status:'failed',error:'Proxy playback failed. Rebuild the proxy.'}
        players.delete(key);el.pause?.();drawSoon();refreshLibrary()
        notice('Using the original. Proxy playback failed for '+a.name)
        return
      }
      if(!failed.has(a.id)){failed.add(a.id);notice('Live preview unavailable for '+a.name+'. Use Render preview to check the output.')}
    }
    el.crossOrigin='anonymous'
    el.src=proxy||a.url
    players.set(key,el)
  }
  inUse.add(key)
  if(a.type==='image'){
    if(el.complete&&el.naturalWidth)return el
    return fxSession?.missing(item.id,a.id,0)||null
  }
  const run=(playing||fxSession?.running)&&!item.reverse&&item.freeze==null
  el.muted=muted||!volume||!run
  el.volume=Math.min(1,volume)
  el.playbackRate=rate
  if(el.readyState>=1&&Math.abs(el.currentTime-pos)>(run?.19:.012)){
    try{el.currentTime=Math.min(Math.max(pos,0),Math.max(.001,a.duration-.01))}catch{}
  }
  if(run&&el.paused&&!el.ended)el.play().catch(()=>{})
  if(!run&&!el.paused)el.pause()
  if(fxSession&&a.type==='video'&&(el.readyState<2||!run&&el.seeking||el.error))return fxSession.missing(item.id,a.id,pos)
  return el.readyState>=2&&!(gradeSession?.id===item.id&&el.seeking)?el:null
}
function fadeLevel(t,len,amount){
  const ramp=Math.min(len/2,amount)
  return ramp?S.clamp(Math.min(t,len-t)/ramp,0,1):1
}
function resetPlayers(all=false){
  for(const [key,el] of players){
    el.pause?.()
    if(all){el.removeAttribute('src');el.load?.();players.delete(key)}
  }
}
function fitScreen(){
  const w=$('#stage').clientWidth-24,h=$('#stage').clientHeight-20
  const k=Math.min(w/canvas.width,h/canvas.height)
  canvas.style.width=canvas.width*k+'px'
  canvas.style.height=canvas.height*k+'px'
}
let motionSession=null,gradeSession=null,fxSession=null
function gradeFrame(c,g,w,h,t){
  const frame=g.getImageData(0,0,w,h)
  if(gradeSession?.id===c.id)gradeSession.receive(c.grade?new ImageData(frame.data.slice(),w,h):frame,t)
  if(!c.grade&&!Fx.active(c))return
  Grade.apply(frame.data,w,h,c.grade,t)
  if(c.vfx)frame.data.set(Fx.apply(frame.data,w,h,c.vfx,t))
  g.putImageData(frame,0,0)
}
const canvasBuffer=(w,h)=>{
  const el=document.createElement('canvas')
  el.width=w;el.height=h
  return el
}
const motionRow=c=>motionSession?.id===c.id?{...c,motion:motionSession.draft}:c
const motionSource=canvasBuffer(1,1),motionLayer=canvasBuffer(1,1)
function sourceContext(w,h){
  if(motionSource.width!==w||motionSource.height!==h){motionSource.width=w;motionSource.height=h}
  const g=motionSource.getContext('2d',{willReadFrequently:true})
  g.clearRect(0,0,w,h)
  return g
}
function drawMotion(c,t,w,h){
  const src=motionSource,sw=src.width,sh=src.height
  const editing=motionSession?.id===c.id
  try{
    if(motionLayer.width!==w||motionLayer.height!==h){motionLayer.width=w;motionLayer.height=h}
    const pixels=src.getContext('2d').getImageData(0,0,sw,sh).data
    if(gradeSession?.id===c.id){
      const raw=src.getContext('2d').getImageData(0,0,sw,sh)
      if(c.motion.chroma.on)raw.data.set(Motion.keyPixels(raw.data,sw,sh,c.motion.chroma))
      gradeSession.receive(raw,t)
    }
    const out=Motion.raster(pixels,sw,sh,c,t,w,h,project.fps,editing&&motionSession.view==='Matte')
    if(!c.type)Motion.flatten(out,project.matte)
    motionLayer.getContext('2d').putImageData(new ImageData(out,w,h),0,0)
    ctx.save()
    if(c.type&&c.motion.blend!=='Normal')ctx.globalCompositeOperation=c.motion.blend.toLowerCase()
    ctx.drawImage(motionLayer,0,0)
    ctx.restore()
    if(editing){
      motionSession.source=src.getContext('2d').getImageData(0,0,sw,sh)
      motionSession.matte=motionSession.view==='Matte'?new ImageData(out,w,h):null
      motionSession.error=''
    }
  }catch(e){
    if(editing)motionSession.error=e.message
    else if(!failed.has(c.id)){failed.add(c.id);notice('Animation preview · '+e.message,true)}
  }
}
function animateLayer(l,offset,w,h,inUse){
  if(l.type==='pip'){
    const source=asset(l.asset)
    const elem=mediaAt(l,source,l.offset+offset,1,l.volume*fadeLevel(offset,l.len,l.fade),inUse)
    if(!elem||!l.opacity)return
    const rw=elem.videoWidth||elem.naturalWidth,rh=elem.videoHeight||elem.naturalHeight
    const scale=Math.min(1,Math.max(w,h)*1.5/Math.max(rw,rh))
    const sw=Math.max(2,Math.round(rw*scale/2)*2),sh=Math.max(2,Math.round(rh*scale/2)*2)
    sourceContext(sw,sh).drawImage(elem,0,0,sw,sh)
  }else if(l.type==='cover'){
    const g=sourceContext(1,1)
    g.fillStyle=l.color;g.fillRect(0,0,1,1)
  }else caption(sourceContext(w,h),l,w,h)
  drawMotion(l,offset,w,h)
}
function drawClip(part,w,h,inUse,mix){
    const c=motionRow(part.c),a=asset(c.asset),t=(fxSession?.at??time)-part.start
    const opacity=fadeLevel(t,S.span(c),c.fade)
    const track=S.timeline.state(project,'V1')
    const pos=c.freeze??(c.reverse?c.out-t*c.speed-1/project.fps:c.in+t*c.speed)
    const el=mediaAt(c,a,pos,c.speed,track.muted?0:c.volume*opacity*mix,inUse)
    if(track.hidden)return
    if(a.offline){
      ctx.save()
      ctx.fillStyle='#292734';ctx.fillRect(0,0,w,h)
      ctx.fillStyle='#ffc68e';ctx.textAlign='center';ctx.font='26px Segoe UI'
      ctx.fillText('Offline · '+a.name,w/2,h/2,w*.85)
      ctx.restore()
    }
    if(el){
      const buffered=c.motion||c.grade||Fx.active(c)||gradeSession?.id===c.id
      const target=buffered?sourceContext(w,h):ctx
      if(buffered){target.fillStyle=project.matte;target.fillRect(0,0,w,h)}
      const sw=el.videoWidth||el.naturalWidth,sh=el.videoHeight||el.naturalHeight
      const rotated=c.rotate%180!==0
      const W=rotated?sh:sw,H=rotated?sw:sh
      const bw=w*(1-2*project.padding),bh=h*(1-2*project.padding)
      const k=(c.fit==='Fill'?Math.max:Math.min)(bw/W,bh/H)
      const cw=Math.min(bw,W*k),ch=Math.min(bh,H*k)
      target.save()
      target.beginPath();target.rect((w-cw)/2,(h-ch)/2,cw,ch);target.clip()
      target.translate(w/2+(W*k*(c.zoom-1))*(.5-c.fx),h/2+(H*k*(c.zoom-1))*(.5-c.fy))
      target.scale(c.flip?-1:1,1);target.rotate(c.rotate*Math.PI/180)
      const [light,contrast,sat]=S.looks[c.look]
      target.filter=`brightness(${c.light*light}) contrast(${c.contrast*contrast}) saturate(${c.sat*sat})`+(c.look==='Warm'||c.look==='Vintage'?' sepia(.24)':c.look==='Cool'?' hue-rotate(12deg)':'')
      target.drawImage(el,-sw*k*c.zoom/2,-sh*k*c.zoom/2,sw*k*c.zoom,sh*k*c.zoom)
      target.restore()
      if(c.motion)drawMotion(c,t,w,h)
      else if(buffered){
        gradeFrame(c,target,w,h,t)
        ctx.drawImage(motionSource,0,0)
      }
      if(opacity<1){ctx.fillStyle='rgba(0,0,0,'+(1-opacity)+')';ctx.fillRect(0,0,w,h)}
    }

}
function drawScene(part,w,h,inUse){
  const t=(fxSession?.at??time)-part.start
  if(!part.blend||t>=part.blend)return drawClip(part,w,h,inUse,1)
  const k=S.clamp(t/part.blend,0,1)
  drawClip(S.sequence(fxSession?.project||project)[part.i-1],w,h,inUse,1-k)
  if(part.c.cutFx&&!S.timeline.state(project,'V1').hidden){
    const left=ctx.getImageData(0,0,w,h)
    ctx.fillStyle=project.matte;ctx.fillRect(0,0,w,h)
    drawClip(part,w,h,inUse,k)
    const right=ctx.getImageData(0,0,w,h)
    left.data.set(Fx.cross(left.data,right.data,w,h,part.c.cutFx,k))
    ctx.putImageData(left,0,0)
    return
  }
  ctx.save()
  ctx.beginPath()
  switch(part.c.transition){
    case 'Circle':ctx.arc(w/2,h/2,k*Math.hypot(w,h)/2,0,Math.PI*2);ctx.clip();break
    case 'Slide left':ctx.translate(w*(1-k),0);break
    case 'Wipe left':ctx.rect(w*(1-k),0,w*k,h);ctx.clip();break
    case 'Wipe right':ctx.rect(0,0,w*k,h);ctx.clip();break
    default:ctx.globalAlpha=k
  }
  if(part.c.transition!=='Dissolve'){ctx.fillStyle=project.matte;ctx.fillRect(0,0,w,h)}
  drawClip(part,w,h,inUse,k)
  ctx.restore()
}
function draw(){
  const [w,h]=S.dimensions(project,Math.min(project.size,540))
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;fitScreen()}
  if(fxSession)fxSession.pending=false
  const activeProject=fxSession?.project||project,at=fxSession?.at??time
  const part=S.at(activeProject,at),inUse=new Set()
  ctx.fillStyle=project.matte;ctx.fillRect(0,0,w,h)
  if(part){
    drawScene(part,w,h,inUse)
    for(const original of S.timeline.program(activeProject)){
      const l=motionRow(original)
      const offset=at-l.start
      if(offset<0||offset>=l.len)continue
      if(l.type==='pip'&&!l.motion&&(l.grade||Fx.active(l)||gradeSession?.id===l.id)){
        animateLayer({...l,motion:Motion.create()},offset,w,h,inUse)
        continue
      }
      if(l.motion){animateLayer(l,offset,w,h,inUse);continue}
      const bw=w*l.w,bh=h*l.h,x=S.clamp(w*l.x-bw/2,0,w-bw),y=S.clamp(h*l.y-bh/2,0,h-bh)
      ctx.save()
      if(l.type==='title'||l.type==='caption')caption(ctx,l,w,h)
      if(l.type==='cover'){ctx.globalAlpha=l.opacity;ctx.fillStyle=l.color;ctx.fillRect(x,y,bw,bh)}
      if(l.type==='adjust'){
        ctx.filter=`brightness(${l.light}) contrast(${l.contrast}) saturate(${l.sat})`
        ctx.drawImage(canvas,0,0)
        if(l.grade||gradeSession?.id===l.id)gradeFrame(l,ctx,w,h,offset)
      }
      if(l.type==='blur'){
        ctx.beginPath();ctx.rect(x,y,bw,bh);ctx.clip();ctx.filter='blur(9px)';ctx.drawImage(canvas,0,0)
      }
      if(l.type==='zoom'){
        const zw=w/l.zoom,zh=h/l.zoom
        ctx.drawImage(canvas,S.clamp(w*l.x-zw/2,0,w-zw),S.clamp(h*l.y-zh/2,0,h-zh),zw,zh,0,0,w,h)
      }
      if(l.type==='pip'||l.type==='music'){
        const source=asset(l.asset)
        const elem=mediaAt(l,source,l.offset+offset,1,l.volume*fadeLevel(offset,l.len,l.fade),inUse)
        if(elem&&l.type==='pip'){
          const ph=bw*(elem.videoHeight||elem.naturalHeight)/(elem.videoWidth||elem.naturalWidth)
          ctx.globalAlpha=l.opacity
          ctx.drawImage(elem,x,S.clamp(h*l.y-ph/2,0,Math.max(0,h-ph)),bw,ph)
        }
      }
      ctx.restore()
    }
  }
  motionSession?.refresh()
  fxSession?.refresh()
  for(const [id,el] of players)if(!inUse.has(id)){
    el.pause?.()
    if(players.size>14){el.removeAttribute('src');el.load?.();players.delete(id)}
  }
}
function pause(){
  playing=false
  cancelAnimationFrame(frameJob)
  resetPlayers()
  $('#play').innerHTML=icon('play')
}
function seek(t){
  time=S.clamp(t,0,lengthOf())
  baseReal=performance.now()
  baseTime=time
  updateHead()
  drawSoon()
}
function play(){
  if(playing)return pause()
  if(!lengthOf())return notice('Add a clip first.')
  if(time>=lengthOf()-.02)seek(0)
  playing=true;baseTime=time;baseReal=performance.now()
  $('#play').innerHTML=icon('pause')
  function step(){
    if(!playing)return
    time=Math.min(lengthOf(),baseTime+(performance.now()-baseReal)/1000)
    updateHead(true);draw()
    if(time>=lengthOf())pause()
    else frameJob=requestAnimationFrame(step)
  }
  step()
}
new ResizeObserver(fitScreen).observe($('#stage'))
