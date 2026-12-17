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
  if(a.offline)return null
  const proxy=useProxies&&a.proxy
  const key=item.id+'/'+a.id+(proxy?'/proxy':'')
  let el=players.get(key)
  if(!el){
    el=document.createElement(a.type==='image'?'img':a.type)
    if(a.type!=='image'){
      el.preload='auto';el.playsInline=true
      el.onloadedmetadata=el.onloadeddata=el.onseeked=drawSoon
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
    el.src=proxy||a.url
    players.set(key,el)
  }
  inUse.add(key)
  if(a.type==='image')return el.complete&&el.naturalWidth?el:null
  const run=playing&&!item.reverse&&item.freeze==null
  el.muted=muted||!volume||!run
  el.volume=Math.min(1,volume)
  el.playbackRate=rate
  if(el.readyState>=1&&Math.abs(el.currentTime-pos)>(run?.19:.012)){
    try{el.currentTime=Math.min(Math.max(pos,0),Math.max(.001,a.duration-.01))}catch{}
  }
  if(run&&el.paused&&!el.ended)el.play().catch(()=>{})
  if(!run&&!el.paused)el.pause()
  return el.readyState>=2?el:null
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
function drawClip(part,w,h,inUse,mix){
    const c=part.c,a=asset(c.asset),t=time-part.start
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
      const sw=el.videoWidth||el.naturalWidth,sh=el.videoHeight||el.naturalHeight
      const rotated=c.rotate%180!==0
      const W=rotated?sh:sw,H=rotated?sw:sh
      const bw=w*(1-2*project.padding),bh=h*(1-2*project.padding)
      const k=(c.fit==='Fill'?Math.max:Math.min)(bw/W,bh/H)
      const cw=Math.min(bw,W*k),ch=Math.min(bh,H*k)
      ctx.save()
      ctx.beginPath();ctx.rect((w-cw)/2,(h-ch)/2,cw,ch);ctx.clip()
      ctx.translate(w/2+(W*k*(c.zoom-1))*(.5-c.fx),h/2+(H*k*(c.zoom-1))*(.5-c.fy))
      ctx.scale(c.flip?-1:1,1);ctx.rotate(c.rotate*Math.PI/180)
      const [light,contrast,sat]=S.looks[c.look]
      ctx.filter=`brightness(${c.light*light}) contrast(${c.contrast*contrast}) saturate(${c.sat*sat})`+(c.look==='Warm'||c.look==='Vintage'?' sepia(.24)':c.look==='Cool'?' hue-rotate(12deg)':'')
      ctx.drawImage(el,-sw*k*c.zoom/2,-sh*k*c.zoom/2,sw*k*c.zoom,sh*k*c.zoom)
      ctx.restore()
      if(opacity<1){ctx.fillStyle='rgba(0,0,0,'+(1-opacity)+')';ctx.fillRect(0,0,w,h)}
    }

}
function drawScene(part,w,h,inUse){
  const t=time-part.start
  if(!part.blend||t>=part.blend)return drawClip(part,w,h,inUse,1)
  const k=S.clamp(t/part.blend,0,1)
  drawClip(S.sequence(project)[part.i-1],w,h,inUse,1-k)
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
  const part=S.at(project,time),inUse=new Set()
  ctx.fillStyle=project.matte;ctx.fillRect(0,0,w,h)
  if(part){
    drawScene(part,w,h,inUse)
    for(const l of S.timeline.program(project)){
      const offset=time-l.start
      if(offset<0||offset>=l.len)continue
      const bw=w*l.w,bh=h*l.h,x=S.clamp(w*l.x-bw/2,0,w-bw),y=S.clamp(h*l.y-bh/2,0,h-bh)
      ctx.save()
      if(l.type==='title'||l.type==='caption')caption(ctx,l,w,h)
      if(l.type==='cover'){ctx.globalAlpha=l.opacity;ctx.fillStyle=l.color;ctx.fillRect(x,y,bw,bh)}
      if(l.type==='adjust'){
        ctx.filter=`brightness(${l.light}) contrast(${l.contrast}) saturate(${l.sat})`
        ctx.drawImage(canvas,0,0)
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
