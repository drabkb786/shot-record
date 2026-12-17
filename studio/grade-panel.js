'use strict'
const GradePanel=(()=>{
  const G=Grade,clamp=S.clamp
  const colors=['#ff6d82','#65e3ac','#6d9eff','#e1e5f3']
  let reference=null
  const button=(key,text,on=false)=>`<button class="chip ${on?'on':''}" data-grade="${key}">${text}</button>`
  const section=(name,body)=>`<div class="gSection"><h3>${name}</h3>${body}</div>`
  const point=(el,e)=>{
    const b=el.getBoundingClientRect()
    return [clamp((e.clientX-b.left)/b.width,0,1),clamp((e.clientY-b.top)/b.height,0,1)]
  }
  function paintScope(el,stats,kind){
    const g=el.getContext('2d'),w=el.width,h=el.height
    g.clearRect(0,0,w,h)
    g.lineWidth=1
    const line=(x,y,u,v,c='#333847')=>{
      g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.strokeStyle=c;g.stroke()
    }
    if(kind==='Vector'){
      const r=Math.min(h,w)/2-6
      g.translate(w/2,h/2)
      for(const j of [1,.75,.5,.25]){g.beginPath();g.arc(0,0,r*j,0,Math.PI*2);g.strokeStyle='#3a4150';g.stroke()}
      line(-r,0,r,0);line(0,-r,0,r);line(0,0,-.5*r,-.866*r,'#8b675b')
      const targets=[['R',-.114,-.5,'#f66'],['Y',-.5,-.046,'#fc7'],['G',-.385,.454,'#7e8'],['C',.114,.5,'#7de'],['B',.5,.046,'#79f'],['M',.385,-.454,'#f7e']]
      g.font='bold 15px Segoe UI'
      for(const [name,x,y,col] of targets){
        g.fillStyle=col;g.fillText(name,x*r*1.65-5,y*r*1.65+5)
      }
      for(let i=0;i<stats.vectors.length;i++)if(stats.vectors[i]){
        g.fillStyle='rgba(170,255,222,'+Math.min(1,.37+.12*Math.log(stats.vectors[i]))+')'
        g.fillRect((i%160-80)*r/80,((i/160|0)-80)*r/80,2.2,2.2)
      }
      g.resetTransform()
      return
    }
    for(let i=0;i<=4;i++)line(0,1+i*(h-2)/4,w,1+i*(h-2)/4)
    g.globalCompositeOperation='lighter'
    if(kind==='Histogram'){
      const max=Math.max(...stats.histogram[3],...stats.histogram[0],...stats.histogram[1],...stats.histogram[2])
      for(let c=0;c<4;c++){
        g.beginPath();g.moveTo(0,h)
        for(let i=0;i<256;i++)g.lineTo(i*w/255,h-(h-3)*Math.log1p(stats.histogram[c][i])/Math.log1p(max||1))
        g.lineTo(w,h);g.lineWidth=1.6;g.strokeStyle=colors[c]+'bb';g.stroke()
        g.fillStyle=colors[c]+(c===3?'10':'43');g.fill()
      }
    }else{
      for(let c=0;c<3;c++){
        if(c)line(w*c/3,0,w*c/3,h)
        g.fillStyle=colors[c]
        for(let i=0;i<128*128;i++)if(stats.parade[c][i]){
          g.globalAlpha=Math.min(1,.22+.115*Math.log1p(stats.parade[c][i]))
          g.fillRect((c+(i%128)/128)*w/3,(i>>7)*h/128,w/384+1,h/128+1)
        }
        g.globalAlpha=1
      }
    }
    g.globalCompositeOperation='source-over'
  }
  function paintWheel(canvas,v){
    const g=canvas.getContext('2d'),r=canvas.width/2
    g.clearRect(0,0,2*r,2*r)
    const grad=g.createConicGradient(0,r,r)
    for(let i=0;i<=12;i++)grad.addColorStop(i/12,'hsl('+((360-30*i)%360)+' 76% 54%)')
    g.fillStyle=grad;g.beginPath();g.arc(r,r,r-7,0,Math.PI*2);g.fill()
    const shade=g.createRadialGradient(r,r,0,r,r,r-7)
    shade.addColorStop(0,'#242731');shade.addColorStop(.83,'#15182375');shade.addColorStop(1,'#20222a08')
    g.fillStyle=shade;g.fill()
    g.strokeStyle='#eeeeff50';g.lineWidth=1.3;g.beginPath()
    g.moveTo(7,r);g.lineTo(2*r-7,r);g.moveTo(r,7);g.lineTo(r,2*r-7);g.stroke()
    g.beginPath();g.arc(r+v[0]*(r-7),r-v[1]*(r-7),9,0,2*Math.PI)
    g.fillStyle='#12131b';g.fill();g.lineWidth=4;g.strokeStyle='white';g.stroke()
  }
  function open(){
    const row=current()
    if(!G.supported(row)||Cut.picks().length!==1)return notice('Select one video, image or adjustment layer.')
    const lane=S.timeline.state(project,row)
    if(lane.locked||lane.hidden||row.off)return notice('Unlock and show the selected item first.')
    if(asset(row.asset)?.offline)return notice('Locate the missing file first.')
    const start=row.type?row.start:S.sequence(project).find(x=>x.c===row).start
    const len=Math.min(row.type?row.len:S.span(row),lengthOf()-start)
    if(len<=0)return notice('Move the layer within the program.')
    const end=Math.max(0,len-1/project.fps),originalTime=time,adjust=row.type==='adjust'
    pause()
    let view='After',tab='Light',band='Skin',channel='Master',split=.5,gray=false,busy=false,paintId=0
    let fallback,ticket=0
    let before,after,rawStats,stats,clock=0,look='',picked=-1
    let draft=G.clean(row.grade||G.create())
    const tabs=['Light','Wheels','Curves','HSL','Looks']
    gradeSession={id:row.id,receive,cancel:()=>close(false),get stats(){return stats},get draft(){return draft},get raw(){return rawStats}}
    const s=gradeSession
    popup(`<section id="gradePanel">
      <div class="mHeading"><h2>Color grading</h2><span>${escaped(asset(row.asset)?.name||'Adjustment layer')}</span>
      <div class="spacer"></div>${row.grade?button('remove','Remove grade'):''}${button('reset','Reset')}${button('cancel','Cancel')}<button class="primary" data-grade="apply">Apply</button></div>
      <div class="gBody">
      <div class="gMonitor">
        <div class="gLine" id="gViews">${['Before','Split','After','Reference'].map(k=>button(k,k,k===view)).join('')}<div class="spacer"></div>${button('pin','Pin frame')}${button('match','Match shot')}</div>
        <div id="gStage"><canvas id="gFrame"></canvas><div id="gReadout">Reading frame…</div></div>
        <div class="gLine gTransport">${button('prev','−1f')}<input type="range" aria-label="Frame position" min="0" max="${end}" step="any" id="gSeek">${button('next','+1f')}<time id="gClock"></time></div>
        <div id="gScopes">${['Histogram','Parade','Vector'].map((k,i)=>`<div><strong>${['Histogram','RGB parade','Vectorscope'][i]}</strong><canvas id="g${k}" width="${i===2?256:380}" height="210"></canvas></div>`).join('')}</div>
        <div class="gLine" id="gStats"></div>
      </div>
      <div class="gTools">
        <div class="gLine" id="gTabs">${tabs.map(k=>button(k,k,k===tab)).join('')}</div>
        <div class="scroll" id="gControls"></div>
        <div id="gFooter"></div>
      </div></div>
      <div id="gHint" role="status"></div>
    </section>`)
    const panel=$('#gradePanel'),stage=$('#gFrame'),controls=$('#gControls')
    const hint=t=>$('#gHint').textContent=t
    const get=k=>k.split('.').reduce((a,j)=>a[j],draft)
    function field(key,name,min,max,step=1){
      const val=get(key)
      max??=G.ranges[key]
      min??=-max
      const props=`min="${min}" max="${max}" step="${step}" data-color="${key}" value="${val}" aria-label="${name}"`
      return `<label class="gField"><span>${name}</span><input type="range" ${props}><input type="number" ${props}></label>`
    }
    $('#gFooter').innerHTML=field('mix','Look mix',0,100)
    function close(save,remove=false){
      if(busy)return
      if(save&&!remove&&adjust&&G.spatial(draft))return hint('Apply spatial effects directly to a clip.')
      const next=save&&!remove?G.clean(draft):null
      cancelAnimationFrame(paintId)
      clearTimeout(fallback);ticket++
      gradeSession=null;dismiss()
      if(save)change(()=>{if(remove)delete row.grade;else row.grade=next})
      else seek(originalTime)
      drawSoon()
    }
    function receive(frame,t){
      clearTimeout(fallback)
      before=frame;clock=t;rawStats=G.scopes(frame.data,frame.width,frame.height)
      $('#gSeek').value=t;$('#gClock').textContent=S.clock(t)
      schedule()
    }
    function schedule(){
      if(!before||paintId||gradeSession!==s)return
      paintId=requestAnimationFrame(()=>{
        paintId=0
        const {width:w,height:h}=before
        after=new ImageData(before.data.slice(),w,h)
        G.apply(after.data,w,h,draft,clock)
        stats=G.scopes(after.data,w,h)
        display()
      })
    }
    function display(){
      if(!after)return
      const ref=view==='Reference'&&reference
      const frame=ref?reference.frame:view==='Before'?before:after
      const info=ref?reference.stats:view==='Before'?rawStats:stats
      const {width:w,height:h}=frame
      if(stage.width!==w||stage.height!==h){stage.width=w;stage.height=h}
      const g=stage.getContext('2d')
      g.putImageData(frame,0,0)
      if(view==='Split'){
        const mid=Math.round(w*split)
        g.putImageData(before,0,0,0,0,mid,h)
        g.fillStyle='#fff';g.fillRect(mid-1,0,2,h)
        g.beginPath();g.arc(mid,h/2,9,0,2*Math.PI);g.fill()
      }
      $('#gReadout').textContent=ref?'Pinned reference':view==='Split'?'Before   /   After':view
      for(const k of ['Histogram','Parade','Vector'])paintScope($('#g'+k),info,k)
      const pct=n=>(n*100/Math.max(info.count,1)).toFixed(1)+'%'
      $('#gStats').innerHTML=`<b>${ref?'Reference':view==='Before'?'Before':'After'}</b>${info.mean.map((v,i)=>`<span style="color:${colors[i]}">${'RGB'[i]} ${(v*255).toFixed(1)}</span>`).join('')}<div class="spacer"></div>Black ${pct(info.dark)} · White ${pct(info.bright)}`
    }
    function show(k){
      view=k
      for(const el of panel.querySelectorAll('#gViews button'))el.classList.toggle('on',el.dataset.grade===view)
      display()
    }
    function chart(){
      const c=$('#gCurve')
      if(!c)return
      const g=c.getContext('2d'),w=c.width,h=c.height,pts=draft.curves[channel],f=G.curve(pts)
      const color=colors[(G.channels.indexOf(channel)+3)%4]
      g.clearRect(0,0,w,h)
      g.lineWidth=1.6;g.strokeStyle='#323647'
      g.beginPath()
      for(let i=0;i<=8;i++){g.moveTo(w*i/8,0);g.lineTo(w*i/8,h);g.moveTo(0,h*i/8);g.lineTo(w,h*i/8)}
      g.stroke();g.strokeStyle='#666982';g.beginPath();g.moveTo(0,h);g.lineTo(w,0);g.stroke()
      g.beginPath()
      for(let x=0;x<=w;x++)g.lineTo(x,h*(1-f(x/w)))
      g.strokeStyle=color;g.lineWidth=4;g.stroke()
      pts.forEach(([x,y],i)=>{
        g.beginPath();g.arc(x*w,(1-y)*h,i===picked?12:9,0,Math.PI*2)
        g.fillStyle=i===picked?'white':color;g.fill();g.lineWidth=3;g.strokeStyle='#171820';g.stroke()
      })
    }
    function build(){
      const list=(...keys)=>keys.map(k=>field(k,k[0].toUpperCase()+k.slice(1),k==='grain'?0:undefined,undefined,k==='exposure'?.01:1)).join('')
      const line=body=>'<div class="gLine gFill">'+body+'</div>'
      const buttons=(items,key,active)=>line(items.map(x=>button(key+x,x,x===active)).join(''))
      const tone=button('auto','Auto correct')+button('gray','Pick gray',gray)+(draft.match?button('clearMatch','Clear balance'):'')
      if(tab==='Light'){
        controls.innerHTML=section('White balance',line(tone)+list('temperature','tint'))+
          section('Tone',field('exposure','Exposure · EV',-3,3,.01)+list('contrast','highlights','shadows','whites','blacks'))+
          section('Color',list('saturation','vibrance'))+
          (adjust?'':section('Finish',list('vignette','grain')))
        hint('Pin a graded frame, open a second shot and choose Match shot. Split compares the input on the left with the grade on the right.')
      }
      if(tab==='Wheels'){
        controls.innerHTML='<div class="gWheelGrid">'+G.wheels.map(k=>`<div class="gWheel"><div class="gLine"><b>${k}</b><div class="spacer"></div>${button('zero'+k,'Reset')}</div><canvas width="248" height="248" data-wheel="${k}" aria-label="${k} color"></canvas>${field('wheels.'+k+'.2','Y',-1,1,.01)}</div>`).join('')+'</div>'
        for(const c of controls.querySelectorAll('canvas'))paintWheel(c,draft.wheels[c.dataset.wheel])
        hint('Drag each wheel toward a color. Y changes brightness. Lift affects shadows, Gamma affects midtones, Gain affects highlights and Offset affects the entire image.')
      }
      if(tab==='Curves'){
        controls.innerHTML=section('RGB curves',buttons(G.channels,'curve',channel)+
          '<canvas id="gCurve" width="700" height="534" aria-label="Tone curve"></canvas>'+
          line(button('deletePoint','Delete point')+button('linear','Reset channel')))
        chart()
        hint('Click the graph to add a control point. Drag to adjust the curve. Use Delete point to remove a selected interior point.')
      }
      if(tab==='HSL'){
        controls.innerHTML=section('Color ranges','<div class="gBands">'+G.bands.map((k,i)=>`<button class="chip ${band===k?'on':''}" data-grade="band${k}"><i style="background:hsl(${[0,30,60,120,180,235,275,325,26][i]} 76% ${i===8?72:58}%)"></i>${k}</button>`).join('')+'</div>')+
          section(band==='Skin'?'Skin tones':band,['Hue','Saturation','Lightness'].map((name,i)=>field('hsl.'+band+'.'+i,name,-100,100)).join('')+line(button('zeroBand','Reset range')))
        hint('Skin selects a warm range by hue, saturation and lightness. It can also change wood, sand and other similar colors.')
      }
      if(tab==='Looks'){
        controls.innerHTML=section('Studio presets','<div class="gPresets">'+Object.keys(G.presets).map((name,i)=>button('preset'+i,name,look===name)).join('')+'</div>')+
          section('3D LUT',line(button('open','Import LUT or look')+button('cube','Export .cube'))+
          (draft.lut?`<div class="gLine"><span id="gLut">${escaped(draft.lut.name)}</span><div class="spacer"></div>${button('clearLut','Remove LUT')}</div>`+field('lutMix','LUT mix',0,100):''))+
          section('Reusable look',line(button('save','Save .nlook')+button('open','Load look')))
        hint('Presets replace the draft. A .nlook saves all settings. A .cube carries color changes only. Choose a new filename when saving.')
      }
      for(const el of panel.querySelectorAll('[data-color="mix"]'))el.value=draft.mix
      for(const el of panel.querySelectorAll('[data-grade="Reference"],[data-grade="match"]'))el.disabled=!reference
      for(const el of panel.querySelectorAll('#gTabs button'))el.classList.toggle('on',el.dataset.grade===tab)
    }
    function refresh(){
      G.invalidate(draft)
      if(view==='Reference'||view==='Before')show('After')
      schedule()
    }
    function move(t){
      before=null;after=null;stats=null;rawStats=null
      cancelAnimationFrame(paintId);paintId=0
      clock=clamp(t,0,end)
      s.still=null
      const request=++ticket
      clearTimeout(fallback)
      $('#gClock').textContent=S.clock(clock)
      $('#gSeek').value=clock
      seek(start+clock)
      fallback=setTimeout(async()=>{
        if(gradeSession!==s||request!==ticket||before)return
        try{
          draw()
          if(before)return
          if(adjust)throw Error('Choose a time inside a visible section of the timeline.')
          const pos=row.type?row.offset+clock:row.freeze??(row.reverse?row.out-clock*row.speed-1/project.fps:row.in+clock*row.speed)
          const img=new Image()
          img.src=await bridge.stillFrame(row.asset,pos)
          await img.decode()
          if(gradeSession!==s||request!==ticket||before)return
          s.still=img
          draw()
          if(!before)throw Error('The selected shot is not visible here. Move the playhead inside the shot.')
        }catch(err){
          if(gradeSession===s&&request===ticket&&!before)hint(err.message)
        }
      },450)
    }
    panel.oninput=panel.onchange=e=>{
      const el=e.target,k=el.dataset.color
      if(el.id==='gSeek'){move(+el.value);return}
      if(!k||el.type==='number'&&e.type==='input')return
      const path=k.split('.'),last=path.pop(),dest=path.reduce((a,j)=>a[j],draft)
      if(el.value==='')el.value=dest[last]
      const v=clamp(+el.value,+el.min,+el.max)
      if(!Number.isFinite(v))return
      dest[last]=v
      for(const field of panel.querySelectorAll('[data-color="'+k+'"]'))field.value=v
      refresh()
    }
    panel.onclick=async e=>{
      const key=e.target.closest('[data-grade]')?.dataset.grade
      if(!key||busy)return
      try{
        if(key==='cancel')return close(false)
        if(key==='remove'||key==='apply')return close(true,key==='remove')
        if(key==='prev'||key==='next')return move(clock+(key==='prev'?-1:1)/project.fps)
        gray=false
        if(tabs.includes(key)){tab=key;controls.scrollTop=0;build();return}
        if(['Before','Split','After','Reference'].includes(key)){show(key);return}
        if(key==='pin'){
          if(!after||!stats?.count)return hint('Wait for a visible frame to pin.')
          reference={frame:after,stats}
          build();hint('Frame pinned for this session. Open another shot and choose Match shot.');return
        }
        if(key==='gray'){gray=true;build();show('Before');return hint('Click a neutral gray patch in the ungraded frame.')}
        if(key==='reset'){draft=G.create();look='';picked=-1}
        if(key==='auto')draft.match=G.auto(rawStats)
        if(key==='match')draft.match=G.match(rawStats,reference.stats)
        if(key==='clearMatch')delete draft.match
        if(key==='clearLut')delete draft.lut
        if(key.startsWith('preset')){
          look=Object.keys(G.presets)[+key.slice(6)]
          draft=G.create(G.presets[look])
        }
        if(key.startsWith('band'))band=key.slice(4)
        if(key==='zeroBand')draft.hsl[band]=[0,0,0]
        else if(key.startsWith('zero'))draft.wheels[key.slice(4)]=[0,0,0]
        if(key.startsWith('curve')){channel=key.slice(5);picked=-1}
        if(key==='linear'){draft.curves[channel]=[[0,0],[1,1]];picked=-1}
        if(key==='deletePoint'&&picked>0&&picked<draft.curves[channel].length-1){draft.curves[channel].splice(picked,1);picked=-1}
        if(['save','open','cube'].includes(key)){
          busy=true
          const result=await bridge.look(key,draft)
          if(!result||gradeSession!==s)return
          if(key!=='open')return hint(key==='cube'?'Saved color transform as a 33-point 3D LUT.':'Saved the complete look.')
          if(result.grade){
            if(adjust&&G.spatial(result.grade))return hint('This look uses grain or vignette. Load it on a video or image.')
            draft=G.clean(result.grade);look=''
          }else{draft.lut=result.lut;draft.lutMix=100}
          build();refresh();return hint(result.grade?'Look loaded.':'LUT embedded in the draft.')
        }
        build();refresh()
      }catch(err){hint(err.message)}finally{busy=false}
    }
    panel.onpointerdown=e=>{
      const el=e.target
      if(el.tagName!=='CANVAS'||busy||e.button!==0)return
      let [x,y]=point(el,e),drag
      if(el===stage&&gray&&before){
        try{
          const i=(Math.min(before.height-1,Math.floor(y*before.height))*before.width+Math.min(before.width-1,Math.floor(x*before.width)))*4
          draft.match=G.balance(...before.data.slice(i,i+3))
          gray=false;build();refresh()
        }catch(err){hint(err.message)}
        return
      }
      if(el===stage&&view==='Split')drag=x=>{split=x;display()}
      if(el.dataset.wheel){
        const v=draft.wheels[el.dataset.wheel]
        drag=(x,y)=>{
          const a=(2*x-1)*124/117,b=(1-2*y)*124/117,d=Math.max(1,Math.hypot(a,b))
          v[0]=a/d;v[1]=b/d
          paintWheel(el,v);refresh()
        }
      }
      if(el.id==='gCurve'){
        const pts=draft.curves[channel]
        picked=pts.findIndex(([a,b])=>Math.hypot(a-x,b-1+y)<.044)
        if(picked<0){
          if(pts.length>=18)return hint('Remove a point before adding another.')
          picked=pts.findIndex(([a])=>a>x)
          if(picked<=0||pts[picked][0]-pts[picked-1][0]<.012)return
          pts.splice(picked,0,[x,1-y])
        }
        drag=(x,y)=>{
          if(picked>0&&picked<pts.length-1)pts[picked][0]=clamp(x,pts[picked-1][0]+.005,pts[picked+1][0]-.005)
          pts[picked][1]=1-y
          chart();refresh()
        }
      }
      if(!drag)return
      e.preventDefault()
      if(e.isTrusted)el.setPointerCapture(e.pointerId)
      drag(x,y)
      el.onpointermove=event=>drag(...point(el,event))
      el.onpointerup=el.onpointercancel=el.onlostpointercapture=()=>{el.onpointermove=null}
    }
    build()
    move(time>=start&&time<start+len?time-start:0)
  }
  return {open,clear:()=>{reference=null}}
})()
