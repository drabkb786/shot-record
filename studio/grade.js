'use strict'
const Grade=(()=>{
  const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
  const smooth=x=>(x=clamp(x),x*x*(3-2*x))
  const rgb=(r,g,b)=>.2126*r+.7152*g+.0722*b
  const bands=['Red','Orange','Yellow','Green','Cyan','Blue','Purple','Pink','Skin']
  const centers=[0,30,60,120,180,235,275,325,26]
  const widths=[37,32,45,68,63,55,52,43,27]
  const wheels=['Lift','Gamma','Gain','Offset']
  const channels=['Master','Red','Green','Blue']
  const ranges={exposure:3,temperature:100,tint:100,contrast:100,shadows:100,highlights:100,whites:100,blacks:100,saturation:100,vibrance:100,vignette:100,grain:100,mix:100,lutMix:100}
  const presets={
    'Clean daylight':{temperature:-6,vibrance:17,contrast:9,shadows:12},
    'Amber hour':{temperature:24,tint:5,contrast:10,highlights:-16,wheels:{Gain:[.26,.13,0]}},
    'Teal & gold':{contrast:22,vibrance:16,wheels:{Lift:[-.33,-.14,0],Gain:[.32,.17,0]},hsl:{Skin:[-3,6,5]}},
    'Faded print':{contrast:-9,blacks:24,whites:-15,saturation:-16,temperature:8},
    'Silver':{saturation:-100,contrast:20,shadows:8,highlights:-16},
    'Nightfall':{exposure:-.53,temperature:-24,contrast:13,shadows:4,wheels:{Gamma:[-.2,-.32,0]}},
    'Soft portrait':{shadows:18,contrast:-6,highlights:-16,temperature:5,hsl:{Skin:[0,-9,13]}},
    'Emerald':{contrast:15,vibrance:19,hsl:{Green:[17,14,-12],Cyan:[-13,5,0]},tint:-5},
    'Rose dusk':{tint:21,temperature:9,shadows:14,wheels:{Gain:[.28,-.16,0]}},
    'Punch':{contrast:18,blacks:-10,highlights:-10,vibrance:29}
  }
  const identity=()=>[[0,0],[1,1]]
  function value(x,d,min,max){
    if(x===undefined)return d
    if(!Number.isFinite(x)||x<min||x>max)throw Error('A color value is outside the supported range.')
    return x
  }
  const vector=(v,min,max)=>{
    if(v===undefined)return [0,0,0]
    if(!Array.isArray(v)||v.length!==3)throw Error('Invalid color vector.')
    return v.map(x=>value(x,0,min,max))
  }
  function clean(s){
    if(s?.version!==1)throw Error('Unsupported color settings.')
    const o={version:1}
    for(const [k,m] of Object.entries(ranges)){
      const mix=k==='mix'||k==='lutMix'
      o[k]=value(s[k],mix?100:0,mix||k==='grain'?0:-m,m)
    }
    o.wheels={};o.curves={};o.hsl={}
    for(const k of wheels)o.wheels[k]=vector(s.wheels?.[k],-1,1)
    for(const k of bands)o.hsl[k]=vector(s.hsl?.[k],-100,100)
    for(const k of channels){
      const pts=s.curves?.[k]??identity()
      if(!Array.isArray(pts)||pts.length<2||pts.length>18||pts[0]?.[0]!==0||pts.at(-1)?.[0]!==1)throw Error('Invalid curve endpoints.')
      o.curves[k]=pts.map((p,i)=>{
        if(!Array.isArray(p)||p.length!==2||!p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)||i&&p[0]-pts[i-1][0]<.001)throw Error('Curve points must run from left to right.')
        return [...p]
      })
    }
    if(s.match&&(!s.match.gain||!s.match.bias))throw Error('Invalid shot match.')
    if(s.match)o.match={gain:vector(s.match.gain,.25,4),bias:vector(s.match.bias,-4,4)}
    if(s.lut){
      const {name,size,data}=s.lut
      if(!Number.isInteger(size)||size<2||size>33||typeof name!=='string'||name.length>120||typeof data!=='string'||data.length!==size**3*4||!/^[A-Za-z0-9+/]+$/.test(data))throw Error('Invalid embedded LUT.')
      o.lut={name,size,data}
    }
    return o
  }
  const create=(v={})=>clean({...v,version:1})
  const supported=row=>row&&(!row.type||['adjust','pip'].includes(row.type))
  const spatial=o=>!!(o?.grain||o?.vignette)
  function curve(pts){
    const d=pts.slice(1).map(([x,y],i)=>(y-pts[i][1])/(x-pts[i][0]))
    const m=pts.map((_,i)=>!i?d[0]:i===d.length?d.at(-1):d[i-1]*d[i]<=0?0:2*d[i-1]*d[i]/(d[i-1]+d[i]))
    return x=>{
      x=clamp(x)
      let i=0
      while(i<pts.length-2&&x>pts[i+1][0])i++
      const [a,b]=pts[i],[c,e]=pts[i+1],t=(x-a)/(c-a),s=1-t
      return clamp(b*s*s*(1+2*t)+e*t*t*(1+2*s)+(c-a)*s*t*(s*m[i]-t*m[i+1]))
    }
  }
  function sample(data,n,r,g,b,out){
    const m=n-1,x=clamp(r)*m,y=clamp(g)*m,z=clamp(b)*m
    const i=Math.min(m-1,x|0),j=Math.min(m-1,y|0),k=Math.min(m-1,z|0)
    const u=x-i,v=y-j,w=z-k,dy=3*n,dz=dy*n,a=3*i+j*dy+k*dz
    for(let c=0;c<3;c++){
      let q=a+c
      const lo=((1-u)*data[q]+u*data[q+3])*(1-v)+((1-u)*data[q+dy]+u*data[q+dy+3])*v
      q+=dz
      const hi=((1-u)*data[q]+u*data[q+3])*(1-v)+((1-u)*data[q+dy]+u*data[q+dy+3])*v
      out[c]=(lo*(1-w)+hi*w)/255
    }
    return out
  }
  function cube(text,name='Imported LUT'){
    if(typeof text!=='string'||text.length>20*1024*1024)throw Error('Choose a .cube file up to 20 MiB.')
    let n=0,data,at=0
    const min=[0,0,0],max=[1,1,1],seen=new Set()
    for(const raw of text.split(/\r?\n/)){
      const line=raw.split('#',1)[0].trim()
      if(!line)continue
      const row=line.split(/\s+/),key=row[0]
      if(key==='TITLE')continue
      if(key==='LUT_3D_SIZE'){
        if(n||row.length!==2||!Number.isInteger(+row[1])||+row[1]<2||+row[1]>65)throw Error('Use a 3D LUT with 2 to 65 points per axis.')
        n=+row[1];data=new Float32Array(3*n**3);continue
      }
      if(key==='DOMAIN_MIN'||key==='DOMAIN_MAX'){
        if(at||seen.has(key)||row.length!==4||!row.slice(1).every(x=>Number.isFinite(+x)))throw Error('Invalid LUT domain.')
        seen.add(key)
        const dest=key==='DOMAIN_MIN'?min:max
        for(let c=0;c<3;c++)dest[c]=+row[c+1]
        continue
      }
      if(!n||row.length!==3||at>=data.length||row.some(v=>!Number.isFinite(+v)||Math.abs(+v)>1000))throw Error('Expected a single 3D .cube table with RGB rows.')
      for(const v of row)data[at++]=255*Number(v)
    }
    if(!n||at!==data.length||max.some((x,i)=>x-min[i]<1e-8||!Number.isFinite(x-min[i])))throw Error('Incomplete LUT or invalid domain.')
    const size=seen.size?33:Math.min(33,n),t=[0,0,0]
    const pos=(i,c)=>(i/(size-1)-min[c])/(max[c]-min[c])
    let bytes=''
    for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
      sample(data,n,pos(r,0),pos(g,1),pos(b,2),t)
      bytes+=String.fromCharCode(...t.map(x=>Math.round(clamp(x)*255)))
    }
    return {name:name.slice(0,120),size,data:btoa(bytes)}
  }
  function wheel([x,y,l]){
    const tint=[x,-.5*x+.8660254*y,-.5*x-.8660254*y],mean=rgb(...tint)
    return tint.map(a=>(a-mean)*.31+l*.46)
  }
  function selective(v,active){
    const [r,g,b]=v,high=Math.max(...v),low=Math.min(...v),d=high-low
    if(d<1e-6)return
    const h=((high===r?(g-b)/d:high===g?2+(b-r)/d:4+(r-g)/d)*60+360)%360
    const l=(high+low)/2,s=d/(1-Math.abs(2*l-1))
    let dh=0,ds=0,dl=0
    for(const {index:i,amount:[a,b,c]} of active){
      const gap=Math.abs(h-centers[i])
      let weight=smooth(1-Math.min(gap,360-gap)/widths[i])*smooth(d/.09)
      if(i===8)weight*=smooth(l/.19)*smooth((1-l)/.16)*smooth((1.1-s)/.28)
      dh+=weight*a*.6;ds+=weight*b/100;dl+=weight*c*.0035
    }
    const Y=clamp(l+dl),A=clamp(s*(1+ds))*Math.min(Y,1-Y)
    for(let i=0;i<3;i++){
      const k=((h+dh+720)/30+12-i*4)%12
      v[i]=Y-A*Math.max(-1,Math.min(k-3,9-k,1))
    }
  }
  function build(o,n=33){
    const {exposure,temperature,tint,contrast,vibrance,saturation}=o
    const gains=[temperature*.0025+tint*.0013,-tint*.0017,-temperature*.0025+tint*.0013].map(k=>(1+k)*2**(exposure/2.2))
    const [lift,gamma,gain,offset]=wheels.map(k=>wheel(o.wheels[k]))
    const [master,...curves]=channels.map(k=>curve(o.curves[k]))
    const active=bands.map((k,index)=>({index,amount:o.hsl[k]})).filter(v=>v.amount.some(Boolean))
    const lut=o.lut&&Uint8Array.from(atob(o.lut.data),x=>x.charCodeAt(0))
    const lm=o.lutMix/100,mix=o.mix/100
    const data=new Uint8ClampedArray(n**3*3),v=[0,0,0],z=[0,0,0],raw=[0,0,0]
    let p=0
    for(let b=0;b<n;b++)for(let g=0;g<n;g++)for(let r=0;r<n;r++){
      raw[0]=r/(n-1);raw[1]=g/(n-1);raw[2]=b/(n-1)
      for(let c=0;c<3;c++){
        const x=o.match?raw[c]*o.match.gain[c]+o.match.bias[c]:raw[c]
        v[c]=(.5+(x*gains[c]-.5)*2**(contrast/100))
      }
      const y=clamp(rgb(v[0],v[1],v[2])),lo=(1-y)**2,hi=y*y,mid=4*y*(1-y)
      const light=.003*(o.shadows*lo*(1-(1-y)**8)+o.highlights*hi*(1-y**8)+o.blacks*lo**2+o.whites*hi**2)
      for(let c=0;c<3;c++)v[c]=curves[c](master(v[c]+light+lift[c]*lo+gamma[c]*mid+gain[c]*hi+offset[c]))
      if(active.length)selective(v,active)
      const neutral=rgb(v[0],v[1],v[2]),sat=(1+saturation/100)*(1+vibrance*.01*(1-Math.max(...v)+Math.min(...v)))
      for(let c=0;c<3;c++)v[c]=clamp(neutral+(v[c]-neutral)*sat)
      if(lut)sample(lut,o.lut.size,v[0],v[1],v[2],z)
      for(let c=0;c<3;c++)data[p++]=255*(raw[c]+mix*(v[c]-raw[c]+(lut?lm*(z[c]-v[c]):0)))
    }
    return {data,n}
  }
  const cache=new WeakMap()
  const compiled=o=>{
    if(!cache.has(o))cache.set(o,build(o))
    return cache.get(o)
  }
  function exportCube(o){
    const {data,n}=compiled(o),rows=['TITLE "Noway Shot SDR"','LUT_3D_SIZE '+n]
    const values=Array.from({length:256},(_,i)=>(i/255).toFixed(7))
    for(let j=0;j<data.length;j+=3)rows.push(values[data[j]]+' '+values[data[j+1]]+' '+values[data[j+2]])
    return rows.join('\n')+'\n'
  }
  function apply(data,w,h,o,t=0){
    if(!o||!o.mix)return data
    const lut=compiled(o),out=[0,0,0],grain=o.grain*.32*o.mix/100,falloff=o.vignette*.009*o.mix/100
    let seed=1234567^Math.imul(Math.round(t*1000),0x45d9f3b)
    for(let y=0,j=0;y<h;y++){
      const dy=((y+.5)*2/h-1)**2
      for(let x=0;x<w;x++,j+=4){
        if(!data[j+3])continue
        sample(lut.data,lut.n,data[j]/255,data[j+1]/255,data[j+2]/255,out)
        const edge=falloff?falloff*smooth((((x+.5)*2/w-1)**2+dy-.19)/1.81):0
        let noise=0
        if(grain){
          seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
          noise=grain*(seed/2147483648)
        }
        for(let c=0;c<3;c++)data[j+c]=clamp(Math.round(255*(out[c]*(1-Math.abs(edge))+Math.max(0,-edge))+noise),0,255)
      }
    }
    return data
  }
  function scopes(data,w,h){
    const bins=(n,len)=>Array.from({length:n},()=>new Uint32Array(len))
    const histogram=bins(4,256),parade=bins(3,128*128),vectors=new Uint32Array(160*160)
    const sum=[0,0,0],squares=[0,0,0]
    let count=0,dark=0,bright=0
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      if(data[i+3]<128)continue
      const r=data[i],g=data[i+1],b=data[i+2],Y=rgb(r,g,b)
      count++
      histogram[3][Math.round(Y)]++
      if(Math.min(r,g,b)===0)dark++
      if(Math.max(r,g,b)===255)bright++
      const u=Math.round(79.5+(b-Y)*.334),v=Math.round(79.5-(r-Y)*.394)
      vectors[v*160+u]++
      for(let c=0;c<3;c++){
        const a=data[i+c]
        histogram[c][a]++
        parade[c][(127-(a>>1))*128+Math.floor(128*x/w)]++
        sum[c]+=a;squares[c]+=a*a
      }
    }
    const mean=sum.map(x=>x/Math.max(1,count)/255)
    const sd=squares.map((x,c)=>Math.sqrt(Math.max(0,x/Math.max(1,count)/65025-mean[c]**2)))
    const percent=q=>{
      let n=0
      for(let i=0;i<256;i++)if((n+=histogram[3][i])>=count*q)return i
      return 255
    }
    return {count,mean,sd,low:percent(.01),high:percent(.99),median:percent(.5),dark,bright,histogram,parade,vectors}
  }
  function match(a,b){
    if(!a?.count||!b?.count)throw Error('Choose two frames with visible pixels.')
    const gain=a.sd.map((d,i)=>d<.012||b.sd[i]<.012?1:clamp(b.sd[i]/d,.4,2.5))
    return {gain,bias:a.mean.map((x,i)=>b.mean[i]-x*gain[i])}
  }
  function auto(a){
    if(!a?.count||a.high-a.low<10)throw Error('Choose a frame with more tonal range.')
    const span=clamp(225/(a.high-a.low),.78,1.65),mean=rgb(...a.mean)
    const gain=a.mean.map(x=>span*clamp((mean+.02)/(x+.02),.84,1.18))
    return {gain,bias:gain.map(()=>.05-a.low/255*span)}
  }
  function balance(r,g,b){
    if(Math.min(r,g,b)<12||Math.max(r,g,b)>=251)throw Error('Sample a midtone gray area away from clipped pixels.')
    const mean=rgb(r,g,b)
    return {gain:[r,g,b].map(v=>clamp(mean/v,.4,2.5)),bias:[0,0,0]}
  }
  return {bands,wheels,channels,ranges,presets,clean,create,supported,spatial,curve,cube,exportCube,apply,scopes,match,auto,balance,invalidate:o=>cache.delete(o)}
})()
if(typeof module!=='undefined')module.exports=Grade
