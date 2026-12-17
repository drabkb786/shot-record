'use strict'
const {parentPort}=require('node:worker_threads')
const S=require('./model')
const even=x=>Math.max(2,Math.round(x/2)*2)
function request(exe,asset,p,id,source){
  const row=S.timeline.items(p).find(c=>c.id===id)
  if(!row||row.asset!==asset.id||asset.offline||asset.type!=='video'||row.type&&row.type!=='pip'||row.reverse||row.freeze!=null||row.stabilize)
    throw Error('Select a forward video without stabilization to track a subject.')
  const {x,y,w,h,start,seconds,kind}=source
  if(![x,y,w,h,start,seconds].every(Number.isFinite)||w<.025||h<.025||w>1||h>1||x-w/2<-.0001||x+w/2>1.0001||
    y-h/2<-.0001||y+h/2>1.0001||start<0||seconds<=0||!['Face','Object'].includes(kind))throw Error('Draw a box around the subject inside the source.')
  const rate=row.speed||1,offset=(row.type?row.offset:row.in)+start*rate
  const len=Math.min(30,seconds,(row.type?row.len:S.span(row))-start,(asset.duration-offset)/rate)
  if(len<.14)throw Error('Move the playhead earlier to track more frames.')
  const turned=asset.rotation%180!==0
  const ratio=row.type?(turned?asset.height/asset.width:asset.width/asset.height):p.ratio.split(':').map(Number).reduce((a,b)=>a/b)
  const width=even(Math.min(480,480*ratio)),height=even(width/ratio)
  if(Math.min(w*width,h*height)<8)throw Error('Select a larger target with clear edges.')
  const fps=Math.min(15,p.fps/2),count=Math.max(2,Math.ceil(len*fps-.00001))
  let vf=`setpts=(PTS-STARTPTS)/${rate},fps=${fps}`
  if(row.type)vf+=`,scale=${width}:${height}`
  else{
    if(row.rotate)vf+=({90:',transpose=clock',180:',hflip,vflip',270:',transpose=cclock'})[row.rotate]
    if(row.flip)vf+=',hflip'
    if(row.zoom>1)vf+=`,crop=w='trunc(iw/${row.zoom}/2)*2':h='trunc(ih/${row.zoom}/2)*2':x='(iw-ow)*${row.fx}':y='(ih-oh)*${row.fy}'`
    const bw=even(width*(1-2*p.padding)),bh=even(height*(1-2*p.padding))
    vf+=`,scale=${bw}:${bh}:force_original_aspect_ratio=${row.fit==='Fill'?'increase':'decrease'}:force_divisible_by=2`
    if(row.fit==='Fill')vf+=`,crop=${bw}:${bh}`
    vf+=`,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0x${p.matte.slice(1)}`
  }
  const args=['-nostdin','-loglevel','error','-protocol_whitelist','file','-ss',String(+offset.toFixed(6)),'-t',String(+(len*rate+.1).toFixed(6)),
    '-threads','2','-i',asset.file,'-an','-vf',vf+',format=rgb24','-fps_mode','passthrough','-frames:v',String(count),'-threads','2','-f','rawvideo','pipe:1']
  return {motionJob:'track',exe,args,fps,width,height,start,count,box:{x,y,w,h},face:kind==='Face'}
}
function tracker(data,W,H,box,face){
  const samples=[]
  let x=box.x*W,y=box.y*H,scale=1,vx=0,vy=0
  const w=box.w*W,h=box.h*H
  function at(x,y){return 3*(S.clamp(Math.floor(x),0,W-1)+S.clamp(Math.floor(y),0,H-1)*W)}
  for(let i=-6;i<=6;i++)for(let j=-6;j<=6;j++){
    if(face&&i*i+j*j>40)continue
    const dx=i*w/12,dy=j*h/12,p=at(x+dx,y+dy)
    samples.push({dx,dy,r:data[p],g:data[p+1],b:data[p+2]})
  }
  const mean=k=>samples.reduce((a,p)=>a+p[k],0)/samples.length
  const r=mean('r'),g=mean('g'),b=mean('b')
  const energy=samples.reduce((a,p)=>a+(p.r-r)**2+(p.g-g)**2+(p.b-b)**2,0)
  if(energy/samples.length<110)throw Error('Include more texture or the outline of the subject.')
  return frame=>{
    let best=-Infinity,bx=x,by=y,bs=scale
    const cx=x+vx,cy=y+vy
    const score=(u,v,s)=>{
      if(u<0||v<0||u>=W||v>=H)return
      let dot=0,r2=0,g2=0,b2=0,mag=0
      for(const q of samples){
        const i=at(u+q.dx*s,v+q.dy*s),R=frame[i],G=frame[i+1],B=frame[i+2]
        dot+=(q.r-r)*R+(q.g-g)*G+(q.b-b)*B
        mag+=R*R+G*G+B*B;r2+=R;g2+=G;b2+=B
      }
      const variance=mag-(r2*r2+g2*g2+b2*b2)/samples.length
      const match=dot/Math.sqrt(energy*Math.max(variance,1))-.0015*Math.hypot(cx-u,cy-v)-.15*Math.abs(s-scale)
      if(match>best){best=match;bx=u;by=v;bs=s}
    }
    const radius=S.clamp(Math.ceil(Math.max(w,h)*scale*.4),14,40)
    score(cx,cy,scale)
    for(let i=-radius;i<=radius;i+=3)for(let j=-radius;j<=radius;j+=3)score(cx+i,cy+j,scale)
    const U=bx,V=by
    for(const factor of [1,.94,1.06])for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)score(U+i,V+j,S.clamp(scale*factor,.5,2))
    if(best<.52)return null
    vx=.25*vx+.75*(bx-x);vy=.25*vy+.75*(by-y)
    x=bx;y=by;scale=bs
    return {x:x/W,y:y/H,w:box.w*scale,h:box.h*scale,score:best}
  }
}
async function track({exe,args,width,height,box,face,start,count,fps},signal,frames){
  const points=[]
  let follow,lost=false
  await frames(exe,args,width*height*3,signal,(frame,i)=>{
    if(lost)return
    if(!i)follow=tracker(frame,width,height,box,face)
    const pos=i?follow(frame):{...box,score:1}
    if(!pos){lost=true;return}
    points.push({...pos,t:start+i/fps})
    parentPort.postMessage({progress:Math.round((i+1)*100/count)})
  })
  if(points.length<2)throw Error('Tracking lost the subject. Draw a tighter box around a visible feature.')
  return {points,lost}
}
module.exports={request,tracker,track}
