'use strict'
const Fx=(()=>{
  const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n))
  const mix=(a,b,t)=>a+(b-a)*t
  const smooth=x=>(x=clamp(x),x*x*(3-2*x))
  const fract=x=>x-Math.floor(x)
  const rnd=(a,b=0)=>{
    let n=Math.imul(a,374761393)+Math.imul(b,668265263)
    n=Math.imul(n^(n>>>13),1274126177)
    return ((n^(n>>>16))>>>0)/4294967296
  }
  const dirs=['Right','Left','Down','Up']
  const groups=[
    ['Cinematic','Split tone','Anamorphic','Film gate','Silver bleach'],
    ['Glitch','Data blocks','Channel slip','Line tear','Bit crush'],
    ['Distortion','Heat mirage','Fisheye','Twirl','Water rings'],
    ['Camera','Handheld','Dolly pulse','Roll drift','Snap pan'],
    ['Neon','Edge light','Halation','Laser grid','Electric trace'],
    ['Light','Sun leak','Prism flare','Window beam','Bloom'],
    ['Retro','Instant print','Halftone','Dust reel','Two ink'],
    ['VHS','Tracking','Tape bleed','Scan lines','Tube TV'],
    ['Weather','Rain','Snow','Fog','Embers'],
    ['Music','Beat zoom','Beat halo','Rhythm bars','Bass wave'],
    ['Blur','Soft focus','Speed streak','Radial rush','Tilt focus'],
    ['Artistic','Pencil','Poster paint','Canvas weave','Oil tile'],
    ['Social','Mirror pair','Photo wall','Cutout pop','Mosaic']
  ]
  const palettes=[
    ['Twilight','Copper','Nordic','Sunset','Mono'],
    ['Signal','Uplink','Voltage','Datamosh','Codec'],
    ['Glass','Bend','Flux','Vortex','Echo'],
    ['Glide','Chase','Orbit','Impact','Float'],
    ['Aqua','Orchid','Cherry','Lime','Ultrablue'],
    ['Honey','Lilac','Coral','Ice','Dawn'],
    ['Parchment','Sepia','Newsprint','Plum','Marine'],
    ['Home tape','Arcade','Rental','Late night','Camcorder'],
    ['Breeze','Storm','Drift','Twilight','Squall'],
    ['Lounge','Pop','Disco','House','Rush'],
    ['Feather','Racing','Dream','Trail','Mist'],
    ['Stone','Berry','Ochre','Teal','Indigo'],
    ['Candy','Metro','Mint','Peach','Iris']
  ]
  const colors=[
    '77c7f5 ffaf65 8de1d9 ff836e d9dfed','00e5cf f978cb 88b9ff fe704e caeb62',
    '8de8ff ff9e8a c692fa 84efd1 ffe095','a7b8ff ffac79 80defe ff737e 81ffd5',
    '24fcff d879ff ff387d a7fc47 468aff','ffc859 e599ff ff7159 8aeaff ffd9be',
    'ffe3ab df985d d5dddf bf79ad 54bfd2','f5eac2 71eaea ffbf8a f080b9 8ba9e9',
    'dbefff b8ccf8 fff3d2 eab9ff bffefa','ffb069 ff6091 6ff9dc 9780ff f5ed50',
    'dbf0f7 86aaff ffa1dd 87e7de efd8ba','e7e2d4 e388a6 f5bc58 5dd2c9 9983ea',
    'ff82c0 96afff 6bf5db ffb974 ca98ff'
  ]
  const effects=[],transitions=[],byId=new Map(),byName=new Map()
  const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
  groups.forEach(([group,...names],g)=>names.forEach((name,k)=>{
    const mode=g*4+k
    palettes[g].forEach((variant,i)=>{
      const preset={id:'e'+mode+'-'+i,mode,group,name:name+' · '+variant,kind:'effect',
        amount:[.5,.78,.64,.91,.73][i],speed:[.64,1.24,.92,1.63,.43][i],scale:[.73,1.2,.46,1.65,2.25][i],
        direction:dirs[(i+k)%4],color:'#'+colors[g].split(' ')[i],bpm:[80,102,118,130,154][i]}
      effects.push(preset);byId.set(preset.id,preset)
    })
  }))
  const families=[
    ['Zoom','Push','Pull','Dive','Crash','Parallax','Rush'],
    ['Spin','Orbit','Rewind','Twister','Pinwheel','Glide','Barrel'],
    ['Shake','Rattle','Recoil','Bounce','Drop','Flick','Quake'],
    ['Cube','East','West','Floor','Ceiling','Hard edge','Soft edge'],
    ['Page turn','Folio','Back page','Calendar','Lift','Paper','Chrome'],
    ['Film burn','Amber','Emulsion','White heat','Glow','Copper','Blaze'],
    ['Flash','Pearl','Torch','Gold','Ice','Rose','Indigo'],
    ['Light leak','Daybreak','Copper','Sunset','Violet','Flare','Aqua'],
    ['Liquid','Pour','Flow','Flood','Rise','Current','Ink'],
    ['Ripple','Pool','Shock','Drip','Echo','Wave','Wake'],
    ['Whip pan','Dash','Return','Dive','Climb','Rush','Snap'],
    ['Lens','Glass','Telephoto','Iris','Prism','Bloom','Through'],
    ['Shutter','Slats','Blinds','Fins','Panels','Curtain','Stripes'],
    ['Slide','Push','Return','Drop','Lift','Soft push','Sweep'],
    ['Dissolve','Cross','Velvet','Luma','Shadow','Dapple','Bright'],
    ['Reveal','Wipe','Reverse','Drop','Rise','Feather','Silk'],
    ['Pixel','Blocks','Retro','Cascade','Drift','Grid','Shatter'],
    ['Aperture','Circle','Diamond','Box','Star','Hexagon','Petal']
  ]
  families.forEach(([group,...names],mode)=>names.forEach((name,i)=>{
    const tint=mode===5?'ffc544 ff772e fff2cd ff9961 ffb799 ffee63':mode===6?'ffffff ffe5b9 ffd790 aedfff ff94bc b6a3ff':'ffe6af ffa666 ff7555 d5a0ff ffd9a3 85e7ff'
    const preset={id:'t'+mode+'-'+i,kind:'transition',group,mode,name:group+' · '+name,
      amount:[1,.95,.91,1,.79,.89][i],speed:[1,.87,1.25,1.55,.68,1.92][i],scale:[1,.82,1.3,.6,1.8,2.3][i],
      direction:dirs[i%4],color:'#'+tint.split(' ')[i],seconds:[.55,.7,.48,.35,.95,.42][i],variant:i}
    transitions.push(preset);byId.set(preset.id,preset);byName.set(preset.name,preset)
  }))
  function controls(p){
    const m=p.mode,cut=p.kind==='transition'
    const binary=cut?[0,1,2,9,11,17]:[2,6,8,9,10,11,12,14,28,29,30,31,32,33,35]
    const axes=cut?[6]:[41,43]
    const fixed=cut?m===16||m===14&&p.variant!==5:[0,3,7,16,17,23,24,25,26,27,37,40,42,44,45,46,47,50,51].includes(m)
    return {
      tint:cut?[2,4,5,6,7,11].includes(m)||m===14&&p.variant===5:![8,9,10,12,13,14,15,28,40,41,42,43,47,48,51].includes(m),
      timed:cut||![0,16,17,23,24,25,27,40,41,42,43,44,45,46,47,48,50,51].includes(m),
      scale:!cut||m!==14,
      direction:fixed?'':binary.includes(m)?'sign':axes.includes(m)?'axis':'all'
    }
  }
  function number(v,d,lo,hi){
    if(v===undefined)return d
    if(!Number.isFinite(v)||v<lo||v>hi)throw Error('Preset setting is outside its supported range.')
    return v
  }
  function clean(raw,kind){
    const p=byId.get(raw?.id)
    if(!p||p.kind!==kind)throw Error('Unknown '+kind+' preset.')
    const direction=raw.direction??p.direction,color=raw.color??p.color
    if(!dirs.includes(direction)||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw Error('Invalid preset direction or color.')
    const o={id:p.id,amount:number(raw.amount,p.amount,0,1),speed:number(raw.speed,p.speed,.1,4),
      scale:number(raw.scale,p.scale,.2,4),direction,color}
    if(kind==='transition')return {...o,seconds:number(raw.seconds,p.seconds,.15,3)}
    return {...o,start:number(raw.start,0,-172800,172800),duration:number(raw.duration,0,0,172800),
      fade:number(raw.fade,0,0,3600),bpm:number(raw.bpm,p.bpm,40,240),off:!!raw.off}
  }
  const make=p=>clean({id:p.id},p.kind)
  function stack(rows){
    if(!Array.isArray(rows)||rows.length>6)throw Error('Use at most six effects on one clip.')
    return rows.map(r=>clean(r,'effect'))
  }
  function preset(doc){
    if(doc?.format!=='NowayFX/1'||!['effect','transition'].includes(doc.kind))throw Error('Choose a Noway Shot preset.')
    const {format,kind}=doc
    if(kind==='transition')return {format,kind,cut:clean(doc.cut,kind)}
    if(!doc.fx?.length)throw Error('Choose an effect before saving.')
    return {format,kind,fx:stack(doc.fx)}
  }
  const active=row=>!!row.vfx?.some(o=>!o.off&&o.amount>0)
  const supported=row=>!!row&&(!row.type||row.type==='pip')
  function shift(c,d,k=1){
    if(c.vfx)c.vfx=c.vfx.map(o=>({...o,start:+((o.start-d)*k).toFixed(6),duration:+(o.duration*k).toFixed(6),fade:+(o.fade*k).toFixed(6)}))
  }
  function strength(o,t){
    const a=t-o.start
    if(o.off||a<0||o.duration&&a>=o.duration)return 0
    const ramp=o.duration?Math.min(o.fade,o.duration/2):o.fade
    return o.amount*(ramp?clamp(Math.min(a,o.duration?o.duration-a:Infinity)/ramp):1)
  }
  function apply(data,w,h,list,t){
    let result=data
    for(const o of list||[]){
      const amount=strength(o,t)
      if(amount>0)result=render(result,w,h,o,(t-o.start)*o.speed,amount)
    }
    return result
  }
  const reflect=(x,n)=>{x=Math.abs(Math.round(x))%(2*n);return x<n?x:2*n-1-x}
  const offset=(x,y,w,h)=>4*(reflect(y,h)*w+reflect(x,w))
  const lum=(a,i)=>(a[i]*.26+a[i+1]*.63+a[i+2]*.11)
  function render(a,w,h,o,t,amount){
    const m=byId.get(o.id).mode,dir=dirs.indexOf(o.direction),sign=dir%2?-1:1
    const vertical=dir>1,dx=vertical?0:sign,dy=vertical?sign:0,s=o.scale,unit=Math.min(w,h)
    const c=rgb(o.color),dest=new Uint8ClampedArray(a.length)
    const tau=Math.PI*2,v=t*sign,phase=v*tau,frame=Math.floor(t*24),beat=fract(t*o.bpm/60),kick=(1-beat)**5
    const px=Math.max(1,unit*.004*s),jitter=unit*.043*s,clock=phase*.43
    const shakeX=(Math.sin(v*22)+Math.sin(v*13.4)*.55)*jitter*.37,shakeY=Math.cos(v*19.4)*jitter*.32
    const twirl=m===14?.15*s*Math.sin(clock):0
    const cos=Math.cos(twirl),sin=Math.sin(twirl),bins=Math.max(2,Math.round(8/s))
    const edgeMode=m===16||m===19||m===44||m===50
    for(let y=0,i=0;y<h;y++){
      const ny=(y+.5)/h,Y=ny-.5
      const band=Math.floor(y/Math.max(1,px*6)),tear=rnd(band,frame>>1),row=rnd(y,frame)
      const bend=Math.sin(ny*22/s+phase*1.4)*.025*s
      const line=Math.sin(y*Math.PI/Math.max(1.02,px*.86)+phase)
      for(let x=0;x<w;x++,i+=4){
        const nx=(x+.5)/w,X=nx-.5,u=vertical?ny:nx,q=vertical?nx:ny
        const r=a[i],g=a[i+1],b=a[i+2],l=lum(a,i)
        let R=r,G=g,B=b,weight=amount,shade=0,glow=0,sat=1,alpha=a[i+3]
        let j=-1,d,z,k,f,angle,edge=0
        if(edgeMode){
          const H=lum(a,offset(x+px,y,w,h))-lum(a,offset(x-px,y,w,h))
          const V=lum(a,offset(x,y+px,w,h))-lum(a,offset(x,y-px,w,h))
          edge=clamp((Math.abs(H)+Math.abs(V))/110)
        }
        switch(m){
          case 0:
            z=(l-128)/128*s
            R+=z*(c[0]-118)*.68;G+=z*(c[1]-132)*.5;B+=z*(c[2]-140)*.8;break
          case 1:
            if(Math.abs(q-.5)>.5-.087*s){R=G=B=0}
            else glow=.33*Math.exp(-Math.abs(q-.46-.08*Math.sin(clock))*70/s)*(.85+.15*Math.sin(phase+u*5))
            break
          case 2:
            z=.035*s
            if(nx<z||nx>1-z||ny<z*1.4||ny>1-z*1.4){R=G=B=8
              if(Math.min(nx,1-nx)<z&&fract(ny*12+v*2)>.45&&Math.min(nx,1-nx)>.009*s&&Math.min(nx,1-nx)<.026*s)glow=.72
            }else{shade=16*(rnd(x+y*w,frame)-.5);sat=.67}
            break
          case 3:
            R=G=B=128+(l-128)*(1+s*.45)
            glow=.19*l/255;shade=(rnd(i,frame)-.5)*18;break
          case 4:
            z=rnd(Math.floor(x/(px*21)),band+33*(frame>>1))
            if(z>.61){j=offset(x+dx*(z-.75)*jitter*12,y+dy*(z-.75)*jitter*12,w,h);glow=(z-.6)*.65}
            break
          case 5:
            d=px*(4+3*Math.sin(clock+q*5))
            R=a[offset(x+dx*d,y+dy*d,w,h)];B=a[offset(x-dx*d,y-dy*d,w,h)+2];glow=.06;break
          case 6:
            if(tear>.77||fract(ny+v*.55)<.08){j=offset(x+sign*(tear-.47)*jitter*9,y,w,h);shade=65*(row-.5);glow=.12}
            break
          case 7:
            k=255/Math.max(2,Math.round(5/s))
            d=(rnd(Math.floor(x/px),Math.floor(y/px)+frame)-.5)*k*.38
            R=Math.round((r+d)/k)*k;G=Math.round((g+d)/k)*k;B=Math.round((b+d)/k)*k;glow=.08;break
          case 8:
            j=offset(x+w*bend,y+h*.02*s*Math.sin(18*nx/s+phase),w,h);break
          case 9:
            z=1+(X*X+Y*Y-.12)*s*sign*(1+.18*Math.sin(clock))
            j=offset(x+X*w*(z-1),y+Y*h*(z-1),w,h);break
          case 10:
            angle=sign*s*3*(1-smooth(Math.sqrt(X*X+Y*Y)*1.8))*(.87+.34*Math.sin(clock))
            d=Math.sin(angle);z=Math.cos(angle)
            j=offset(x+w*(X*(z-1)-Y*d),y+h*(X*d+Y*(z-1)),w,h);break
          case 11:
            d=Math.sqrt(X*X+Y*Y);z=Math.sin(d*50/s-phase)*s*.05/(d+.16)
            j=offset(x+X*w*z,y+Y*h*z,w,h);glow=.08*Math.max(0,z*3);break
          case 12:j=offset(x+shakeX-X*jitter,y+shakeY-Y*jitter,w,h);break
          case 13:case 36:
            z=m===13?1+.25*s*(.65+.35*Math.cos(clock)):1+s*.3*kick
            j=offset(x-(X-dx*.12)*w*(1-1/z),y-(Y-dy*.12)*h*(1-1/z),w,h)
            if(m===36)glow=kick*.29
            break
          case 14:j=offset(x+w*(X*(cos-1)-Y*sin),y+h*(X*sin+Y*(cos-1)),w,h);break
          case 15:
            d=Math.tanh(5*Math.sin(clock*sign))*jitter*2
            j=offset(x+dx*d-X*jitter*4,y+dy*d-Y*jitter*4,w,h);break
          case 16:R=r*.27;G=g*.27;B=b*.27;glow=edge*1.35;break
          case 17:
            d=0
            for(k=0;k<8;k++)d+=Math.max(0,lum(a,offset(x+px*5*Math.sin(k*.7854),y+px*5*Math.cos(k*.7854),w,h))-112)
            glow=d/870;sat=1.24;break
          case 18:
            z=fract((q-.5)*12/s+v*.74);d=fract((u-.5)*(5+q*14)/s)
            glow=.87*Math.exp(-32*Math.min(z,1-z,d,1-d));shade=-l*.4;break
          case 19:glow=edge*(.55+.8*Math.sin(phase+u*19/s)**2);shade=-l*.61+22*line;break
          case 20:
            d=(u-.5-.43*Math.sin(clock))**2+(q-.15-.22*Math.cos(clock*.8))**2
            glow=.94*Math.exp(-d*6/s);break
          case 21:
            d=u-.5-.43*Math.sin(clock)
            glow=Math.exp(-Math.abs(q-.43)*100/s)*.64+.7*Math.exp(-d*d*60/s-(q-.43)**2*100/s)
            glow+=.42*Math.exp(-Math.abs(Math.hypot(d+.22,q-.56)-.076*s)*140);break
          case 22:
            z=fract((u+.41*q)*4/s-v*.24)
            glow=.44*smooth(z*11)*smooth((.65-z)*10)*(1-q*.57);shade=-22;break
          case 23:
            d=0
            for(k=-2;k<=2;k++)d+=lum(a,offset(x+px*k*5,y+px*k*2,w,h))+lum(a,offset(x-px*k*3,y+px*k*5,w,h))
            glow=clamp((d/10-62)/190)*.66;shade=10;break
          case 24:
            sat=.57;shade=27-.13*l+13*(rnd(i,43)-.5);glow=.15*(1-l/255)
            if(Math.min(nx,1-nx,ny,(1-ny)/2)<.025*s)R=G=B=231
            break
          case 25:
            z=fract(x/(4*px))-.5;d=fract(y/(4*px))-.5
            R=G=B=(z*z+d*d)<(255-l)*.00152?18:14;glow=R===18?0:1;break
          case 26:
            shade=46*(rnd(i,frame)-.5)+18*(row-.5)
            if(rnd(Math.floor(x/px),Math.floor(y/px)+frame)>.993||rnd(x,frame>>2)>.997)glow=.9
            sat=.5;break
          case 27:R=G=B=13+15*l/255;glow=smooth((l-31)/(210/s));break
          case 28:
            d=(fract(ny-v*.34)<.11?row*6-3:.2*(tear-.5))*px*8
            j=offset(x+d,y,w,h);shade=18*line+(row-.5)*28;break
          case 29:
            d=px*(5+Math.sin(phase)*2)
            R=(r+a[offset(x-sign*d,y,w,h)])*.5;B=a[offset(x+sign*d,y,w,h)+2];shade=12*line;glow=.05;break
          case 30:shade=-l*(.21+.2*line)+18*(row-.5);glow=.08;break
          case 31:
            d=(X*X+Y*Y)*s*.6
            if(Math.abs(X)*(1+d)>.5||Math.abs(Y)*(1+d)>.5){R=G=B=8}
            else{j=offset(x+X*w*d,y+Y*h*d,w,h);shade=16*line-38*d;glow=.07}
            break
          case 32:case 33:case 35:{
            const rain=m===32,fire=m===35
            const py=ny*(rain?6:12)/s+(fire?1:-1)*t*(rain?12:2.4),px1=(nx-.2*ny*sign)*(rain?56:24)/s+.5*Math.sin(v*3+py*.5)
            const cellX=Math.floor(px1),cellY=Math.floor(py)
            const xx=fract(px1)-.18-.64*rnd(cellX,cellY),yy=fract(py)-.17-.66*rnd(cellY,cellX+12)
            d=xx*xx+(rain?.06:3)*yy*yy
            glow=clamp(1-d*(rain?120:46))*(.49+.52*rnd(cellX+cellY*93))
            if(fire){glow+=Math.max(0,ny-.69)*.39;shade=-l*.13}
            else{shade=-l*.1;glow+=.06}
            break
          }
          case 34:
            z=.43+.21*Math.sin(phase*.36+u*6/s+Math.sin(q*12))+.16*Math.cos(q*7/s-phase*.2)
            R=mix(r,c[0],z);G=mix(g,c[1],z);B=mix(b,c[2],z);break
          case 37:
            d=Math.hypot(X,Y)-beat*.75
            glow=Math.exp(-Math.abs(d)*48/s)*.89+.33*kick;shade=-l*.12;break
          case 38:
            z=Math.floor((sign>0?u:1-u)*42/s);d=.07+.2*rnd(z,Math.floor(t*o.bpm/60))*(.4+kick*2)+.03*Math.sin(v+z)
            if(q>1-d&&fract((sign>0?u:1-u)*42/s)<.72){glow=.9;shade=-l*.52}else glow=.06*kick
            break
          case 39:
            d=Math.sin(phase+u*24/s)*px*10*(.17+kick)
            j=offset(x+dy*d,y+dx*d,w,h);glow=.15*kick;break
          case 40:case 41:case 42:case 43:{
            const rad=px*(m===41?2.1:1.5),fuzz=m===43?smooth((Math.abs(q-.5)-.06)*3.6):1
            let sr=0,sg=0,sb=0
            for(k=-6;k<=6;k++){
              const xx=m===41?k*dx:m===42?X*k*3:Math.sin(k*2.4)*Math.sqrt(Math.abs(k))*1.4
              const yy=m===41?k*dy:m===42?Y*k*3:Math.cos(k*2.4)*Math.sqrt(Math.abs(k))*1.4
              const loc=offset(x+xx*rad,y+yy*rad,w,h)
              sr+=a[loc];sg+=a[loc+1];sb+=a[loc+2]
            }
            R=sr/13;G=sg/13;B=sb/13;weight*=fuzz;break
          }
          case 44:
            R=G=B=22;glow=(.72+.28*l/255)*(1-edge*.93);break
          case 45:
            k=255/bins
            R=Math.round(r/k)*k;G=Math.round(g/k)*k;B=Math.round(b/k)*k;glow=.075;break
          case 46:
            shade=18*Math.cos((x+y)*2/px)+15*Math.sin((x-y)/px);sat=.74;glow=.13;break
          case 47:
            k=Math.max(2,Math.round(px*3))
            j=offset((Math.floor(x/k)+.5)*k,(Math.floor(y/k)+.5)*k,w,h)
            shade=20*(fract(x/k)-fract(y/k));sat=1.42;break
          case 48:
            d=.5+Math.abs(u-.5)*sign;z=(d-u)*s
            j=offset(x+Math.abs(dx)*z*w,y+Math.abs(dy)*z*h,w,h);break
          case 49:
            k=clamp(Math.round(2+s),2,6)
            z=fract(nx*k+dx*t*.26);d=fract(ny*k+dy*t*.26)
            if(Math.min(z,d,1-z,1-d)<.018){R=G=B=12;glow=.64}
            else j=offset(z*w,d*h,w,h)
            break
          case 50:
            if(l<92){R=c[0]*.59;G=c[1]*.59;B=c[2]*.59}
            else sat=1.65
            shade=edge*148;break
          case 51:
            k=Math.max(3,Math.round(px*7))
            j=offset(Math.floor(x/k)*k+k/2,Math.floor(y/k)*k+k/2,w,h);break
        }
        if(j>=0){R=a[j];G=a[j+1];B=a[j+2];alpha=a[j+3]}
        if(sat!==1){R=l+(R-l)*sat;G=l+(G-l)*sat;B=l+(B-l)*sat}
        dest[i]=mix(r,R+shade+c[0]*glow,weight)
        dest[i+1]=mix(g,G+shade+c[1]*glow,weight)
        dest[i+2]=mix(b,B+shade+c[2]*glow,weight)
        dest[i+3]=mix(a[i+3],alpha,weight)
      }
    }
    return dest
  }
  function cross(a,b,w,h,o,time){
    if(time<=0)return a
    if(time>=1)return b
    const spec=byId.get(o.id),m=spec.mode,s=o.scale,c=rgb(o.color),amount=o.amount,dir=dirs.indexOf(o.direction)
    const vertical=dir>1,sign=dir%2?-1:1,n=spec.variant,tau=Math.PI*2
    const p=time**o.speed/(time**o.speed+(1-time)**o.speed),env=4*p*(1-p),rad=.5*Math.hypot(w,h)
    const result=new Uint8ClampedArray(a.length),dim=Math.min(w,h)
    const axis=(u,v)=>offset(((vertical?v:sign>0?u:1-u)*w)-.5,((vertical?sign>0?u:1-u:v)*h)-.5,w,h)
    const angle=sign*Math.PI*s*(p-(p>.5?1:0)),cs=Math.cos(angle),sn=Math.sin(angle)
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const X=(x+.5)/w,Y=(y+.5)/h,u=sign>0?(vertical?Y:X):1-(vertical?Y:X),v=vertical?X:Y
      const dx=x+.5-w*.5,dy=y+.5-h*.5
      let ia=i,ib=i,k=p,shade=1,add=0,d,z,q,r,blur=0
      switch(m){
        case 0:
          d=1+sign*.74*s*p;z=1-sign*.63*s*(1-p)
          ia=offset(dx/clamp(d,.16,5)+w*.5-.5,dy/clamp(d,.16,5)+h*.5-.5,w,h)
          ib=offset(dx/clamp(z,.16,5)+w*.5-.5,dy/clamp(z,.16,5)+h*.5-.5,w,h)
          k=smooth((p-.22)/.56);break
        case 1:
          d=1+env*.48
          ia=ib=offset((dx*cs-dy*sn)/d+w*.5-.5,(dx*sn+dy*cs)/d+h*.5-.5,w,h)
          k=smooth((p-.32)/.36);break
        case 2:
          d=env*.082*s*Math.sin(time*38)*sign*dim;z=env*.054*s*Math.sin(time*53)*dim
          ia=offset(x+d,y+z,w,h);ib=offset(x-d,y-z,w,h);add=.19*env;break
        case 3:{
          const left=u<p,t=left?u/p:(u-p)/(1-p)
          const depth=(left?1-t:t)*env*.2*clamp(s,.2,2)
          const V=(v-.5)/(1-depth)+.5
          ia=ib=axis(t,V);k=left?1:0
          shade=V<0||V>1?.06:1-depth*1.6-.1*env
          break
        }
        case 4:
          d=u-p+(v-.5)*.24*env
          z=.09*s*env
          if(d<=0){k=1;shade=1-.39*Math.exp(d*25)}
          else if(d<z){k=0;ia=axis(p-d,v);add=.44*(1-d/z);shade=.54+.35*Math.sin(d/z*Math.PI)}
          else k=0
          break
        case 5:
          d=u-p+env*(.057*Math.sin(v*27*s)+.027*Math.cos(v*67+u*17)+.09*(lum(a,i)/255-.5))
          k=smooth(.5-d*13);add=env*(.95*Math.exp(-Math.abs(d)*10/s)+.22);break
        case 6:
          add=env**(1+2/s)*(.84+.18*Math.cos((u-.5)*3));k=smooth((p-.27)/.46);break
        case 7:
          d=u-p*1.6+.3+.16*(v-.5)
          add=env*(.68*Math.exp(-Math.abs(d)*7/s)+.32*Math.exp(-Math.abs(d-.19)*16/s))
          k=smooth(p);break
        case 8:
          z=(Math.sin(v*15/s+time*6)+.53*Math.sin(v*39/s-time*7))*.11*env
          k=smooth(.5+(p+z-u)*54)
          ia=axis(u-z,v);ib=axis(u+z*.5,v);break
        case 9:
          r=Math.hypot(dx,dy)/rad
          z=env*.09*s*Math.sin((r*31-p*19)*sign)
          ia=ib=offset(x+dx*z,y+dy*z,w,h)
          k=smooth(.5+(p-(sign>0?r:1-r)+z)*5);break
        case 10:
          ia=ib=axis(fract(u-p),v);k=u<p?1:0;blur=env*.074*s;break
        case 11:
          r=Math.hypot(dx,dy)/rad
          d=sign*env*(1-r)*.65*s
          ia=offset(x+dx*d,y+dy*d,w,h);ib=offset(x-dx*d,y-dy*d,w,h)
          k=smooth((p-.33)/.34);add=env*.22*Math.exp(-Math.abs(r-env*.55)*13);break
        case 12:
          d=fract(u*Math.round(7*s+1))
          k=smooth(.5+(p-d)*90);shade=1-.22*env*(1-d);break
        case 13:
          ia=ib=axis(fract(u-p),v)
          k=u<p?1:0;shade=1-.22*env*Math.exp(-Math.abs(u-p)*45/s);break
        case 14:
          z=n===2?lum(a,i)/255:n===3?1-lum(a,i)/255:n===4?rnd(x,y):u
          k=n===0?p:n===1?smooth(p):smooth(.5+(p-z)*3.6)
          if(n===5)add=env*.24
          break
        case 15:
          k=smooth(.5+(p-u)*26/s);break
        case 16:
          z=Math.max(1,Math.round(dim*.103*s*env));q=Math.floor(x/z);d=Math.floor(y/z)
          ia=ib=offset((q+.5)*z,(d+.5)*z,w,h)
          k=smooth(.5+(p-rnd(q,d))*4);break
        case 17:
          d=Math.abs(X-.5)*2;z=Math.abs(Y-.5)*2
          r=n===1?(d+z)/2:n===2?Math.max(d,z):n===4?Math.max(.87*d+.5*z,z)/1.37:Math.hypot(d,z)/1.414
          if(n===3||n===5)r+=env*.12*Math.cos(Math.atan2(dy,dx)*(n===3?5:8)+time*4)
          k=smooth(.5+(p-(sign>0?r:1-r))*32/s);break
      }
      const impact=amount*Math.min(1,env*5)
      for(let channel=0;channel<3;channel++){
        let value=mix(a[ia+channel],b[ib+channel],k)
        if(blur){
          for(let l=-3;l<=3;l++)if(l){
            const at=u+l*blur/3
            value+=(at<p?b:a)[axis(fract(at-p),v)+channel]
          }
          value/=7
        }
        result[i+channel]=mix(mix(a[i+channel],b[i+channel],time),value*shade+c[channel]*add,impact)
      }
      result[i+3]=255
    }
    return result
  }
  return {groups,families,dirs,controls,effects,transitions,byId,byName,active,supported,clean,make,stack,preset,shift,strength,apply,cross}
})()
if(typeof module!=='undefined')module.exports=Fx
