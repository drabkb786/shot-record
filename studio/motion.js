'use strict'
const Motion=(()=>{
  const effects=typeof module!=='undefined'?require('./fx'):Fx
  const colorEngine=typeof module!=='undefined'?require('./grade'):Grade
  const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x))
  const limits={
    x:[0,-3,3],y:[0,-3,3],scale:[1,.01,12],rotation:[0,-3600,3600],opacity:[1,0,1],
    pitch:[0,-80,80],yaw:[0,-80,80],depth:[0,-2,.8],
    mx:[.5,-1,2],my:[.5,-1,2],mw:[.7,.005,4],mh:[.7,.005,4],angle:[0,-3600,3600],feather:[.04,0,1],
    tlx:[0,-2,3],tly:[0,-2,3],trx:[1,-2,3],try:[0,-2,3],
    brx:[1,-2,3],bry:[1,-2,3],blx:[0,-2,3],bly:[1,-2,3]
  }
  const modes=['Normal','Multiply','Screen','Overlay','Difference','Darken','Lighten']
  const shapes=['None','Ellipse','Rectangle','Diamond','Linear']
  const curves={Linear:[0,0,1,1],Smooth:[.42,0,.58,1],Accelerate:[.42,0,1,1],Decelerate:[0,0,.58,1],Hold:[0,0,1,1],Custom:[.3,0,.7,1]}
  const properties=Object.keys(limits)
  const supported=c=>c&&(!c.type||['pip','title','caption','cover'].includes(c.type))
  const val=(n,d,a,b)=>Number.isFinite(n)?clamp(n,a,b):d
  function pose(raw={}){
    const p={}
    for(const k of properties)p[k]=val(raw[k],...limits[k])
    return p
  }
  function key(t,v,ease='Linear',curve){
    if(!Object.hasOwn(curves,ease))throw Error('Unknown animation curve.')
    const handles=curves[ease].map((d,i)=>i%2?val(curve?.[i],d,-2,3):val(curve?.[i],d,0,1))
    return {t:+t.toFixed(6),v:pose(v),ease,curve:handles}
  }
  function clean(raw){
    if(raw?.version!==1||!Array.isArray(raw.keys)||!raw.keys.length||raw.keys.length>2400||!modes.includes(raw.blend)||!shapes.includes(raw.mask))
      throw Error('Invalid motion settings or unsupported animation version.')
    const keys=raw.keys.map(k=>{
      if(!Number.isFinite(k.t)||k.t< -86400||k.t>172800||!k.v)throw Error('Invalid keyframe.')
      return key(k.t,k.v,k.ease,k.curve)
    }).sort((a,b)=>a.t-b.t)
    if(keys.some((k,i)=>i&&k.t===keys[i-1].t))throw Error('Two keyframes have the same time.')
    const c=raw.chroma||{}
    return {version:1,keys,mask:raw.mask,invert:!!raw.invert,blend:raw.blend,shutter:val(raw.shutter,0,0,1),
      chroma:{on:!!c.on,color:typeof c.color==='string'&&/^#[0-9a-f]{6}$/i.test(c.color)?c.color:'#00ff00',
        tolerance:val(c.tolerance,.22,.001,1),soft:val(c.soft,.15,.001,1),spill:val(c.spill,.8,0,1),
        choke:val(c.choke,0,-1,1),smooth:val(c.smooth,0,0,1)}}
  }
  const create=()=>clean({version:1,keys:[key(0,{})],mask:'None',blend:'Normal'})
  function ease(k,t){
    if(k.ease==='Hold')return t<1?0:1
    if(k.ease==='Linear')return t
    const [a,b,c,d]=k.ease==='Custom'?k.curve:curves[k.ease]
    const bez=(s,p,q)=>3*(1-s)*s*((1-s)*p+s*q)+s*s*s
    let lo=0,hi=1
    for(let i=0;i<20;i++){
      const u=(lo+hi)/2
      if(bez(u,a,c)<t)lo=u
      else hi=u
    }
    return bez((lo+hi)/2,b,d)
  }
  function index(m,t){
    let l=0,r=m.keys.length
    while(l<r){const i=(l+r)>>1;if(m.keys[i].t<=t+1e-7)l=i+1;else r=i}
    return Math.max(0,l-1)
  }
  function sample(m,t){
    const i=index(m,t),a=m.keys[i],b=m.keys[i+1]
    if(!b||t<=a.t)return {...a.v}
    const d=ease(a,(t-a.t)/(b.t-a.t)),out={}
    for(const k of properties)out[k]=clamp(a.v[k]+d*(b.v[k]-a.v[k]),limits[k][1],limits[k][2])
    return out
  }
  function set(m,t,v,snap=.00001){
    const found=m.keys.find(k=>Math.abs(k.t-t)<snap)
    if(found){found.v=pose(v);return found}
    if(m.keys.length>=2400)throw Error('Split this clip before adding more than 2,400 keyframes.')
    const k=key(t,v)
    m.keys.push(k);m.keys.sort((a,b)=>a.t-b.t)
    return k
  }
  function shift(c,seconds,factor=1){
    effects.shift(c,seconds,factor)
    if(c.motion)c.motion={...c.motion,keys:c.motion.keys.map(k=>({...k,t:(k.t-seconds)*factor}))}
    return c
  }
  function layout(c,w,h,sw,sh){
    if(c.type==='pip'){
      const width=w*c.w,height=width*sh/sw
      return [clamp(c.x*w-width/2,0,Math.max(0,w-width))+width/2,clamp(c.y*h-height/2,0,Math.max(0,h-height))+height/2,width,height]
    }
    if(c.type==='cover')return [clamp(c.x,c.w/2,1-c.w/2)*w,clamp(c.y,c.h/2,1-c.h/2)*h,w*c.w,h*c.h]
    return [w/2,h/2,w,h]
  }
  function corners(v,box,w,h){
    const [cx,cy,bw,bh]=box,r=Math.PI/180
    const a=v.rotation*r,p=v.pitch*r,b=v.yaw*r
    const dist=Math.max(w,h)*1.6
    return ['tl','tr','br','bl'].map(k=>{
      const x=(v[k+'x']-.5)*bw*v.scale,y=(v[k+'y']-.5)*bh*v.scale
      const u=x*Math.cos(b)+y*Math.sin(p)*Math.sin(b),z=-x*Math.sin(b)+y*Math.sin(p)*Math.cos(b)
      const q=y*Math.cos(p),s=1/Math.max(.08,1-v.depth-z/dist)
      return [cx+w*v.x+s*(u*Math.cos(a)-q*Math.sin(a)),cy+h*v.y+s*(u*Math.sin(a)+q*Math.cos(a))]
    })
  }
  function inverse(points){
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=points
    let sign=0
    for(let i=0;i<4;i++){
      const [u,v]=points[i],[s,t]=points[(i+1)%4],[x,y]=points[(i+2)%4]
      const cross=(s-u)*(y-t)-(t-v)*(x-s)
      if(Math.abs(cross)<1e-8||sign*cross<0)return null
      sign=cross
    }
    const dx=x0-x1+x2-x3,dy=y0-y1+y2-y3
    const det=(x1-x2)*(y3-y2)-(x3-x2)*(y1-y2)
    const g=(dx*(y3-y2)-dy*(x3-x2))/det,k=((x1-x2)*dy-(y1-y2)*dx)/det
    const a=x1*(1+g)-x0,b=x3*(1+k)-x0,d=y1*(1+g)-y0,e=y3*(1+k)-y0
    return [e-y0*k,x0*k-b,b*y0-e*x0,y0*g-d,a-x0*g,x0*d-a*y0,d*k-e*g,b*g-a*k,a*e-b*d]
  }
  function rgb(color){return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16))}
  const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
  function keyPixels(src,w,h,c){
    const [kr,kg,kb]=rgb(c.color),mean=(kr+kg+kb)/3
    const r=kr-mean,g=kg-mean,b=kb-mean
    const norm=Math.sqrt(r*r+g*g+b*b),neutral=norm<15
    const out=new Uint8ClampedArray(src.length)
    for(let i=0;i<src.length;i+=4){
      let R=src[i],G=src[i+1],B=src[i+2]
      const m=(R+G+B)/3
      const dr=R-r-m,dg=G-g-m,db=B-b-m
      const dist=neutral?Math.sqrt((R-kr)**2+(G-kg)**2+(B-kb)**2)/442:Math.sqrt(dr*dr+dg*dg+db*db)/312
      const alpha=smooth((dist-c.tolerance)/c.soft)
      if(!neutral&&c.spill){
        const amount=c.spill*Math.max(0,((R-m)*r+(G-m)*g+(B-m)*b)/(norm*norm))*(1-smooth((dist-c.tolerance-c.soft)/.32))
        R-=r*amount;G-=g*amount;B-=b*amount
      }
      out[i]=R;out[i+1]=G;out[i+2]=B;out[i+3]=src[i+3]*alpha
    }
    if(c.smooth||c.choke){
      const mask=new Uint8Array(w*h)
      for(let i=0;i<mask.length;i++)mask[i]=out[i*4+3]
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=y*w+x,u=mask[i],a=mask[x?i-1:i],b=mask[x<w-1?i+1:i],d=mask[y?i-w:i],e=mask[y<h-1?i+w:i]
        const edge=c.choke>0?Math.min(u,a,b,d,e):Math.max(u,a,b,d,e)
        const n=u+(edge-u)*Math.abs(c.choke)
        out[i*4+3]=Math.min(src[i*4+3],n+(a+b+d+e-4*n)*c.smooth/6)
      }
    }
    return out
  }
  function masking(m,v,ratio){
    if(m.mask==='None')return null
    const angle=v.angle*Math.PI/180,cs=Math.cos(angle),sn=Math.sin(angle)
    return (u,q)=>{
      const x=(u-v.mx)*ratio,y=q-v.my
      const a=(x*cs+y*sn)*2/(v.mw*ratio),b=(-x*sn+y*cs)*2/v.mh
      const dist=m.mask==='Ellipse'?Math.sqrt(a*a+b*b):m.mask==='Rectangle'?Math.max(Math.abs(a),Math.abs(b)):
        m.mask==='Diamond'?Math.abs(a)+Math.abs(b):1+a
      const alpha=v.feather?smooth(.5+(1-dist)/v.feather):+(dist<=1)
      return m.invert?1-alpha:alpha
    }
  }
  function raster(src,sw,sh,c,t,w,h,fps,matte=false){
    const m=c.motion,box=layout(c,w,h,sw,sh)
    let data=m.chroma.on?keyPixels(src,sw,sh,m.chroma):src
    if(c.grade&&!matte)colorEngine.apply(data,sw,sh,c.grade,t)
    if(!matte&&c.vfx)data=effects.apply(data,sw,sh,c.vfx,t)
    const count=m.shutter&&m.keys.length>1?5:1
    const out=new Uint8ClampedArray(w*h*4)
    const accum=count>1?new Float32Array(out.length):null
    for(let s=0;s<count;s++){
      const v=sample(m,t-(count>1?s*m.shutter/(count-1)/fps:0))
      if(!v.opacity)continue
      const corners2d=corners(v,box,w,h),inv=inverse(corners2d)
      if(!inv)throw Error('Corner pins must form a convex four-sided shape. Check the keys near '+t.toFixed(2)+' s.')
      const xs=corners2d.map(p=>p[0]),ys=corners2d.map(p=>p[1])
      const left=Math.max(0,Math.floor(Math.min(...xs))),right=Math.min(w,Math.ceil(Math.max(...xs)))
      const top=Math.max(0,Math.floor(Math.min(...ys))),bottom=Math.min(h,Math.ceil(Math.max(...ys)))
      const mask=masking(m,v,box[2]/box[3])
      const opacity=v.opacity*(c.type==='pip'||c.type==='cover'?c.opacity:1)
      const [a,b,d,e,f,g,k,l,n]=inv
      for(let y=top;y<bottom;y++){
        let U=a*(left+.5)+b*(y+.5)+d,V=e*(left+.5)+f*(y+.5)+g,W=k*(left+.5)+l*(y+.5)+n
        for(let x=left;x<right;x++,U+=a,V+=e,W+=k){
          const u=U/W,q=V/W
          if(!(u>=0&&q>=0&&u<1&&q<1))continue
          const alpha=opacity*(mask?mask(u,q):1)
          if(alpha<=0)continue
          const fx=clamp(u*sw-.5,0,sw-1),fy=clamp(q*sh-.5,0,sh-1)
          const x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0
          const i=(x0+y0*sw)*4,j=i+(x0+1<sw?4:0),p=i+(y0+1<sh?sw*4:0),r=p+j-i
          const ai=(1-dx)*(1-dy)*data[i+3],aj=dx*(1-dy)*data[j+3],ap=(1-dx)*dy*data[p+3],ar=dx*dy*data[r+3]
          const sum=ai+aj+ap+ar
          if(sum<.001)continue
          const o=(x+y*w)*4
          if(accum){
            for(let ch=0;ch<3;ch++)accum[o+ch]+=(ai*data[i+ch]+aj*data[j+ch]+ap*data[p+ch]+ar*data[r+ch])*alpha
            accum[o+3]+=sum*alpha
          }else{
            for(let ch=0;ch<3;ch++)out[o+ch]=(ai*data[i+ch]+aj*data[j+ch]+ap*data[p+ch]+ar*data[r+ch])/sum
            out[o+3]=sum*alpha
          }
        }
      }
    }
    if(accum)for(let i=0;i<out.length;i+=4){
      const weight=accum[i+3]
      if(!weight)continue
      for(let j=0;j<3;j++)out[i+j]=accum[i+j]/weight
      out[i+3]=weight/count
    }
    if(matte)for(let i=0;i<out.length;i+=4){
      out[i]=out[i+1]=out[i+2]=out[i+3];out[i+3]=255
    }
    return out
  }
  function flatten(pixels,color){
    const bg=rgb(color)
    for(let i=0;i<pixels.length;i+=4){
      const a=pixels[i+3]/255
      if(a===1)continue
      for(let k=0;k<3;k++)pixels[i+k]=a*pixels[i+k]+(1-a)*bg[k]
      pixels[i+3]=255
    }
    return pixels
  }
  return {limits,properties,modes,shapes,curves,supported,pose,key,clean,create,sample,set,shift,ease,index,corners,inverse,layout,rgb,raster,flatten,keyPixels}
})()
if(typeof module!=='undefined')module.exports=Motion
