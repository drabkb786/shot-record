'use strict'
const MotionPanel=(()=>{
  const M=Motion,clamp=S.clamp
  const tabs=['Transform','Key','Mask','Pins','Track']
  const pins=['tlx','tly','trx','try','brx','bry','blx','bly']
  const tools=(id,label,on=false)=>`<button data-action="${id}" class="chip ${on?'on':''}">${label}</button>`
  const options=(list,v)=>list.map(x=>`<option ${v===x?'selected':''}>${x}</option>`).join('')
  const choice=(id,label,list,value)=>`<label class="mSelect">${label}<select id="${id}">${options(list,value)}</select></label>`
  const pointer=(c,e)=>{
    const b=c.getBoundingClientRect()
    return [clamp((e.clientX-b.left)/b.width,0,1),clamp((e.clientY-b.top)/b.height,0,1)]
  }
  function open(){
    const row=current()
    if(!M.supported(row)||Cut.picks().length!==1)return notice('Select a video, image, title or cover first.')
    const lane=S.timeline.state(project,row)
    if(lane.locked||lane.hidden||row.off)return notice('Unlock and show this clip before opening Motion.')
    if(asset(row.asset)?.offline)return notice('Locate the source first.')
    const start=row.type?row.start:S.sequence(project).find(x=>x.c===row).start
    const len=Math.min(lengthOf()-start,row.type?row.len:S.span(row))
    if(len<=0)return notice('Move the layer within the program first.')
    pause()
    const originalTime=time
    const s=motionSession={id:row.id,draft:structuredClone(row.motion||M.create()),view:'Composite',tab:'Transform',source:null,
      refresh,box:{x:.5,y:.5,w:.22,h:.38},boundary:len,busy:false,kind:'Object',method:'Follow mask',seconds:Math.min(len,8),error:''}
    const max=Math.max(0,(Math.ceil(len*project.fps-.000001)-1)/project.fps)
    const local=()=>clamp(time-start,0,max)
    const value=()=>M.sample(s.draft,local())
    const exact=()=>s.draft.keys.find(k=>Math.abs(k.t-local())<.0001)
    const active=()=>s.draft.keys[M.index(s.draft,local())]
    const capture=()=>{
      if(s.draft.keys.length===2400&&!exact()){
        hint('This clip has 2,400 keys. Delete a key or split the clip before adding more.')
        return {v:value()}
      }
      return M.set(s.draft,local(),value(),.0001)
    }
    const video=asset(row.asset)?.type==='video'&&row.freeze==null&&!row.reverse&&!row.stabilize
    let prior=-1,invalid=false
    function close(save,remove=false){
      if(s.busy)return
      pause()
      if(save&&!remove){
        for(const k of s.draft.keys)if(!M.inverse(M.corners(k.v,[50,50,100,100],100,100)))return hint('Corner pins cross. Reset corners at this key.')
        if(s.error)return hint(s.error)
      }
      motionSession=null;dismiss()
      if(save)change(()=>{if(remove)delete row.motion;else row.motion=M.clean(s.draft)})
      else seek(originalTime)
      drawSoon()
    }
    function hint(message){$('#motionHint').textContent=message}
    s.cancel=()=>close(false)
    popup(`<section id="motionPanel">
      <div class="mHeading"><h2>Motion &amp; keying</h2><span>${escaped(asset(row.asset)?.name||label[row.type])}</span><div class="spacer"></div>
      ${row.motion?tools('remove','Remove motion'):''}${tools('cancel','Cancel')}<button class="primary" data-action="apply">Apply</button></div>
      <div class="mLayout"><div class="mLeft">
        <div id="mViews">${['Composite','Source','Matte'].map(n=>tools(n,n)).join('')}<div class="spacer"></div><time id="mClock"></time></div>
        <div id="mStage"><canvas id="mImage"></canvas></div>
        <div id="mRuler"><input id="mSeek" type="range" min="0" max="${max}" step="any" aria-label="Clip time"><div id="mKeys"></div></div>
        <div class="mActions">${tools('previous','‹ Key')+tools('stepBack','−1f')+tools('play','Play')+tools('step','+1f')+tools('next','Key ›')}<div class="spacer"></div>${tools('add','◆ Add key')+tools('delete','Delete key')}</div>
        <div id="mCurve"><div><h3>Interpolation</h3><select id="mEase" aria-label="Outgoing curve">${options(Object.keys(M.curves),'Linear')}</select><small id="mInterval"></small></div>
          <canvas id="curveEditor" width="540" height="156" aria-label="Drag the two handles to shape easing"></canvas></div>
        <p id="motionHint" role="status"></p>
      </div>
      <div class="mRight"><div class="mTabs">${tabs.map(n=>tools(n,n)).join('')}</div><div class="scroll" id="motionSettings"></div></div></div>
      </section>`)
    const panel=$('#motionPanel'),stage=$('#mImage'),graph=$('#curveEditor'),settings=$('#motionSettings')
    function field(k,name,min,max,step=.01,factor=100,unit='%'){
      return `<label class="mField"><span>${name}</span><input data-param="${k}" type="range" aria-label="${name}" min="${min}" max="${max}" step="${step}"><input type="number" data-param="${k}" aria-label="${name} value" min="${min*factor}" max="${max*factor}" step="${step*factor}" data-factor="${factor}"><small>${unit}</small></label>`
    }
    const angle=(k,name,limit)=>field(k,name,-limit,limit,1,1,'°')
    const grid=html=>'<div class="cutGrid">'+html+'</div>'
    function build(){
      const m=s.draft
      panel.querySelectorAll('.mTabs button').forEach(b=>b.classList.toggle('on',b.dataset.action===s.tab))
      if(s.tab==='Transform'){
        settings.innerHTML=group('Transform',field('x','Pan X',-3,3)+field('y','Pan Y',-3,3)+field('scale','Scale',.01,12)+angle('rotation','Rotation',3600)+field('opacity','Opacity',0,1))+
          group('Perspective',angle('pitch','Tilt X',80)+angle('yaw','Tilt Y',80)+field('depth','Depth',-2,.8))+
          group('Composite',(row.type?choice('mBlend','Blend mode',M.modes,m.blend):'')+field('shutter','Motion blur',0,1)+
            grid(tools('resetPose','Reset pose')+tools('push','Slow push in')))
        hint('Drag the picture to move it. Changing a transform creates a key at the playhead.')
      }else if(s.tab==='Key'){
        settings.innerHTML=group('Chroma key',grid(tools('green','Green screen')+tools('blue','Blue screen'))+
          `<label class="mSelect">Key color<input id="keyColor" type="color" value="${m.chroma.color}"></label>`+
          grid(tools('pick','Pick from source',s.pick)+tools('keyOn',m.chroma.on?'Key enabled':'Key disabled',m.chroma.on))+
          field('tolerance','Tolerance',.001,1,.001)+field('soft','Softness',.001,1,.001))+
          group('Edge refinement',field('spill','Spill removal',0,1)+field('choke','Choke',-1,1)+field('smooth','Smooth',0,1)+tools('resetKey','Reset key'))
        hint('Use Matte to inspect the cutout. White stays visible. Positive choke shrinks the edge.')
      }else if(s.tab==='Mask'){
        settings.innerHTML=group('Animated mask',choice('mShape','Shape',M.shapes,m.mask)+tools('invert',m.invert?'Inverted':'Invert mask',m.invert)+
          field('mx','Center X',-1,2)+field('my','Center Y',-1,2)+field('mw','Width',.005,4,.005)+field('mh','Height',.005,4,.005)+
          angle('angle','Angle',3600)+field('feather','Feather',0,1,.005)+tools('drawMask','Draw on source'))
        hint('Choose a shape and draw its bounds on the source. Size, position, angle and feather animate together.')
      }else if(s.tab==='Pins'){
        settings.innerHTML=group('Screen replacement',pins.map((k,i)=>field(k,['Upper left X','Upper left Y','Upper right X','Upper right Y','Lower right X','Lower right Y','Lower left X','Lower left Y'][i],-2,3,.001)).join('')+
          tools('unpin','Reset corners'))
        hint('Drag the four mint handles over the target screen. Adjust them again on later frames.')
      }else{
        settings.innerHTML=group('Track a subject',choice('mKind','Target',['Object','Face'],s.kind)+
          choice('mMethod','Result',['Follow mask','Keep centered'],s.method)+
          `<label class="mSelect">Seconds<input id="mLength" type="number" value="${+s.seconds.toFixed(2)}" min=".15" max="30" step=".1"></label>`+
          '<p>Draw a box around a textured object or a face. Include the outline. Tracking starts here and runs forward for up to 30 seconds.</p>'+
          (video?'<button class="primary" data-action="track">Track forward</button>':'<p>Choose a forward video without stabilization to enable tracking.</p>')+
          '<progress id="mProgress" max="100" hidden></progress><button hidden data-action="stopTrack" class="secondary">Cancel tracking</button>')+
          group('Review','<p>Face tracking uses your selection as an oval template. Check the resulting keys and correct any drift. Tracking stops when the match becomes weak.</p>')
        hint('Drag over the source to select the subject. Choose Follow mask for a cutout or Keep centered for a moving crop.')
      }
      settings.scrollTop=0
      sync()
    }
    function curve(){
      const k=active(),next=s.draft.keys[s.draft.keys.indexOf(k)+1]
      const g=graph.getContext('2d'),pts=k.ease==='Custom'?k.curve:M.curves[k.ease]
      const X=x=>20+500*x,Y=y=>127-98*y
      g.clearRect(0,0,540,156)
      g.strokeStyle='#343849';g.lineWidth=1
      for(let i=0;i<=4;i++){
        g.beginPath();g.moveTo(X(i/4),Y(0));g.lineTo(X(i/4),Y(1));g.moveTo(X(0),Y(i/4));g.lineTo(X(1),Y(i/4));g.stroke()
      }
      g.strokeStyle='#af9dff';g.lineWidth=4;g.beginPath()
      for(let i=0;i<=160;i++)g.lineTo(X(i/160),Y(M.ease(k,i/160)))
      g.stroke()
      for(const i of [0,2]){
        const x=X(pts[i]),y=Y(pts[i+1])
        g.lineWidth=2;g.strokeStyle='#6faeaa';g.beginPath();g.moveTo(X(i/2),Y(i/2));g.lineTo(x,y);g.stroke()
        g.fillStyle='#71dfc7';g.beginPath();g.arc(x,y,8,0,Math.PI*2);g.fill()
      }
      if(next){
        const u=clamp((local()-k.t)/(next.t-k.t),0,1)
        g.fillStyle='#fff';g.beginPath();g.arc(X(u),Y(M.ease(k,u)),5,0,Math.PI*2);g.fill()
      }
      $('#mInterval').textContent=next?S.clock(k.t)+' → '+S.clock(next.t):'Add a later key'
      $('#mEase').value=k.ease
    }
    function dots(){
      $('#mKeys').innerHTML=s.draft.keys.filter(k=>k.t>=0&&k.t<=max+.0001).map(k=>`<button data-t="${k.t}" title="${S.clock(k.t)}" style="left:${100*k.t/Math.max(max,.001)}%"></button>`).join('')
    }
    function sync(){
      const v=value()
      prior=local()
      for(const input of settings.querySelectorAll('[data-param]')){
        const k=input.dataset.param
        const n=k==='shutter'?s.draft.shutter:Object.hasOwn(v,k)?v[k]:s.draft.chroma[k]
        if(input!==document.activeElement||input.type==='range')input.value=+(n*Number(input.dataset.factor||1)).toFixed(4)
      }
      panel.querySelectorAll('#mViews button').forEach(b=>b.classList.toggle('on',b.dataset.action===s.view))
      $('#mSeek').value=local()
      $('#mClock').textContent=S.clock(local())+' / '+S.clock(len)
      panel.querySelector('[data-action=play]').textContent=playing?'Pause':'Play'
      panel.querySelector('[data-action=add]').disabled=!!exact()
      panel.querySelector('[data-action=delete]').disabled=!exact()||s.draft.keys.length<2
      curve()
    }
    function update(){
      dots();sync();drawSoon()
    }
    function go(t,frame=true){
      pause()
      seek(start+clamp(frame?Math.round(t*project.fps)/project.fps:t,0,max))
      sync()
    }
    function refresh(){
      if(motionSession!==s)return
      if(playing&&time>=start+max){pause();seek(start+max)}
      if(prior!==local())sync()
      const raw=s.view==='Source'&&s.source,matte=s.view==='Matte'&&s.matte
      const image=raw||matte||canvas
      const w=image.width,h=image.height
      if(stage.width!==w||stage.height!==h){stage.width=w;stage.height=h}
      const g=stage.getContext('2d')
      if(image===canvas)g.drawImage(canvas,0,0)
      else g.putImageData(image,0,0)
      if(s.error){invalid=true;hint(s.error)}
      else if(invalid){invalid=false;hint('Ready')}
      if(raw&&(s.tab==='Track'||s.tab==='Mask')){
        const v=value(),b=s.tab==='Track'?s.box:{x:v.mx,y:v.my,w:v.mw,h:v.mh}
        g.lineWidth=Math.max(1.5,w/420);g.strokeStyle='#71dfc7';g.fillStyle='#71dfc71c'
        g.beginPath()
        if(s.tab==='Track'?s.kind==='Face':s.draft.mask==='Ellipse')g.ellipse(b.x*w,b.y*h,b.w*w/2,b.h*h/2,s.tab==='Mask'?v.angle*Math.PI/180:0,0,Math.PI*2)
        else g.rect((b.x-b.w/2)*w,(b.y-b.h/2)*h,b.w*w,b.h*h)
        g.fill();g.stroke()
      }
      if(s.tab==='Pins'&&s.view==='Composite'&&s.source){
        const pts=M.corners(value(),M.layout(row,w,h,s.source.width,s.source.height),w,h)
        g.beginPath();for(const pt of pts)g.lineTo(...pt)
        g.closePath();g.lineWidth=2;g.strokeStyle='#71dfc7';g.stroke()
        for(const [x,y] of pts){g.fillStyle='#71dfc7';g.beginPath();g.arc(x,y,w/85,0,Math.PI*2);g.fill()}
      }
    }
    async function track(){
      pause()
      const from=local(),id=s.id
      const source={...s.box,seconds:clamp(s.seconds,.15,30),start:from,kind:s.kind}
      const progress=$('#mProgress'),cancel=settings.querySelector('[data-action=stopTrack]')
      s.busy=true
      progress.hidden=cancel.hidden=false
      progress.value=0
      for(const button of panel.querySelectorAll('button,input,select'))if(button!==cancel)button.disabled=true
      hint('Matching your selection…')
      try{
        const {points,lost}=await bridge.trackMotion(project,id,source)
        const draft=structuredClone(s.draft),first=points[0],last=points.at(-1)
        const [,,bw,bh]=M.layout(row,canvas.width,canvas.height,s.source.width,s.source.height)
        draft.keys=draft.keys.filter(k=>k.t<first.t-.0001||k.t>last.t+.0001)
        for(const point of points){
          const v=M.sample(s.draft,point.t)
          if(s.method==='Follow mask'){
            draft.mask=s.kind==='Face'?'Ellipse':'Rectangle'
            Object.assign(v,{mx:point.x,my:point.y,mw:point.w,mh:point.h})
          }else{
            v.x=(.5-point.x)*bw*v.scale/canvas.width
            v.y=(.5-point.y)*bh*v.scale/canvas.height
          }
          M.set(draft,point.t,v)
        }
        s.draft=M.clean(draft);s.view='Composite';s.tab=s.method==='Follow mask'?'Mask':'Transform'
        go(last.t,false)
        s.result=points.length+' tracking keys · '+(lost?'Match lost at '+S.clock(last.t)+'. Correct the box and continue.':'Scrub to review before applying.')
      }catch(e){s.result=e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/,'')}
      finally{
        s.busy=false
        for(const button of panel.querySelectorAll('button,input,select'))button.disabled=false
        build();update();hint(s.result)
      }
    }
    function applyParam(el){
      if(el.value===''||!Number.isFinite(Number(el.value)))return
      pause()
      const k=el.dataset.param,n=clamp(Number(el.value),Number(el.min),Number(el.max))/Number(el.dataset.factor||1)
      if(k==='shutter')s.draft.shutter=n
      else if(Object.hasOwn(M.limits,k))capture().v[k]=n
      else s.draft.chroma[k]=n
      update()
    }
    panel.oninput=e=>{
      const el=e.target
      if(el.id==='mSeek')go(Number(el.value))
      if(el.dataset.param&&el.type==='range')applyParam(el)
      if(el.id==='keyColor'){
        s.draft.chroma.on=true;s.draft.chroma.color=el.value
        drawSoon()
      }
    }
    panel.onchange=e=>{
      const el=e.target,v=el.value
      if(el.dataset.param&&el.type==='number')applyParam(el)
      if(el.id==='mEase'){
        active().ease=v
        if(v!=='Custom')active().curve=[...M.curves[v]]
      }
      if(el.id==='mShape')s.draft.mask=v
      if(el.id==='mBlend')s.draft.blend=v
      if(el.id==='mKind')s.kind=v
      if(el.id==='mMethod')s.method=v
      if(el.id==='mLength')s.seconds=clamp(Number(v)||1,.15,30)
      if(el.id==='keyColor')build()
      sync();drawSoon()
    }
    panel.onclick=e=>{
      const b=e.target.closest('button')
      if(!b||b.disabled)return
      if(b.dataset.t!=null)return go(Number(b.dataset.t),false)
      const a=b.dataset.action
      if(a==='stopTrack')return bridge.cancel()
      if(s.busy)return
      if(a==='apply'||a==='cancel'||a==='remove')return close(a!=='cancel',a==='remove')
      if(a==='play'){
        if(!playing&&local()>=max-.0001)go(0)
        play();sync();return
      }
      pause()
      if(tabs.includes(a)){
        s.pick=false;s.tab=a;s.view=a==='Track'?'Source':'Composite'
        build();drawSoon();return
      }
      if(['Source','Matte','Composite'].includes(a)){
        s.view=a;sync();drawSoon();return
      }
      const m=s.draft,keys=m.keys
      try{
        switch(a){
          case 'stepBack':case 'step':return go(local()+(a==='step'?1:-1)/project.fps)
          case 'previous':return go(keys.findLast(k=>k.t<local()-.0001)?.t??0,false)
          case 'next':return go(keys.find(k=>k.t>local()+.0001)?.t??max,false)
          case 'add':capture();break
          case 'delete':if(exact()&&keys.length>1)keys.splice(keys.indexOf(exact()),1);break
          case 'green':case 'blue':
            m.chroma.color=a==='green'?'#00ff00':'#0000ff';m.chroma.on=true;s.pick=false;build();break
          case 'keyOn':m.chroma.on=!m.chroma.on;build();break
          case 'resetKey':m.chroma=M.create().chroma;build();break
          case 'pick':s.pick=!s.pick;s.view=s.pick?'Source':'Composite';build();hint('Click the background color in Source.');break
          case 'invert':m.invert=!m.invert;build();break
          case 'drawMask':s.view='Source';break
          case 'track':return track()
          case 'unpin':{
            const v=capture().v
            for(const k of pins)v[k]=M.limits[k][0]
            break
          }
          case 'resetPose':capture().v=M.pose();break
          case 'push':
            M.set(m,0,{...M.sample(m,0),scale:1}).ease='Smooth'
            M.set(m,max,{...M.sample(m,max),scale:1.25})
            go(0);break
        }
        update()
      }catch(error){hint(error.message)}
    }
    graph.onpointerdown=e=>{
      if(s.busy)return
      e.preventDefault();pause()
      const k=active(),[x,y]=pointer(graph,e)
      const v=k.ease==='Custom'?k.curve:[...M.curves[k.ease]]
      const distance=i=>Math.hypot(x*540-20-500*v[i],y*156-127+98*v[i+1])
      const i=distance(0)<=distance(2)?0:2
      k.ease='Custom';k.curve=v
      const move=ev=>{
        const [a,b]=pointer(graph,ev)
        k.curve[i]=clamp((a*540-20)/500,0,1)
        k.curve[i+1]=(127-b*156)/98
        sync();drawSoon()
      }
      move(e);dragging(move)
    }
    stage.onpointerdown=e=>{
      if(s.busy||!s.source)return
      pause();e.preventDefault()
      const [x,y]=pointer(stage,e),original=value(),w=stage.width,h=stage.height
      if(s.view==='Source'&&s.pick){
        const i=4*(Math.min(h-1,Math.floor(y*h))*w+Math.min(w-1,Math.floor(x*w)))
        s.draft.chroma.color='#'+[...s.source.data.slice(i,i+3)].map(n=>n.toString(16).padStart(2,'0')).join('')
        s.draft.chroma.on=true;s.pick=false;s.view='Composite';build();drawSoon();return
      }
      if(s.view==='Source'&&['Track','Mask'].includes(s.tab)){
        dragging(ev=>{
          const [u,v]=pointer(stage,ev)
          const box={x:(u+x)/2,y:(v+y)/2,w:Math.max(.005,Math.abs(x-u)),h:Math.max(.005,Math.abs(y-v))}
          if(s.tab==='Track')s.box=box
          else{
            if(s.draft.mask==='None'){$('#mShape').value=s.draft.mask='Ellipse'}
            Object.assign(capture().v,{mx:box.x,my:box.y,mw:box.w,mh:box.h})
          }
          update()
        });return
      }
      if(s.view!=='Composite')return
      const box=M.layout(row,w,h,s.source.width,s.source.height)
      if(s.tab==='Pins'){
        const pts=M.corners(original,box,w,h)
        const d=pts.map(p=>Math.hypot(p[0]-x*w,p[1]-y*h))
        const i=d.indexOf(Math.min(...d))
        if(d[i]>w/15)return
        const base={...original}
        for(const k of pins)base[k]=M.limits[k][0]
        const inv=M.inverse(M.corners(base,box,w,h))
        if(!inv)return
        const [a,b,c,d0,f,g,h0,j,k]=inv
        dragging(ev=>{
          const [u,v]=pointer(stage,ev),X=u*w,Y=v*h,D=h0*X+j*Y+k
          if(Math.abs(D)<.00001)return
          const pose=capture().v
          pose[pins[2*i]]=clamp((a*X+b*Y+c)/D,-2,3)
          pose[pins[2*i+1]]=clamp((d0*X+f*Y+g)/D,-2,3)
          update()
        });return
      }
      if(s.tab==='Transform')dragging(ev=>{
        const [u,v]=pointer(stage,ev)
        Object.assign(capture().v,{x:clamp(original.x+u-x,-3,3),y:clamp(original.y+v-y,-3,3)})
        update()
      })
    }
    go(time>=start&&time<start+len?time-start:0)
    build();update()
  }
  return {open}
})()
