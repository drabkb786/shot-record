'use strict'
const FxPanel=(()=>{
  const F=Fx,clamp=S.clamp
  const b=(id,text,off=false)=>`<button class="chip" data-fx="${id}" ${off?'disabled':''}>${text}</button>`
  const name=id=>F.byId.get(id).name
  const W=144,H=81
  function demo(second){
    const data=new Uint8ClampedArray(W*H*4)
    for(let y=0,i=0;y<H;y++)for(let x=0;x<W;x++,i+=4){
      const u=x/W,v=y/H
      let c=second?[18+70*v,45+130*v,103+75*v]:[133+185*v,53+169*v,146+15*v]
      if((x-(second?45:98))**2+(y-31)**2<245)c=second?[158,245,239]:[255,229,151]
      if(v>.46+.1*Math.cos(7*u)+.04*Math.sin(u*24))c=second?[50,77,145]:[164,72,116]
      if(v>.58+.1*Math.sin(u*13))c=[40,37,85]
      if(v>.73)c=[64+116*v+25*Math.sin(x*.52+y*3),second?159:79,second?209:148]
      if(u<.09||u>.86||v>.89-.13*Math.sin(u*7))c=[21,21,53]
      if(v>.47&&v<.73&&Math.abs(u-.48)<(v-.47)*.31)c=second?[249,124,101]:[255,222,161]
      data.set([...c,255],i)
    }
    return data
  }
  const a=demo(false),z=demo(true)
  function card(el,t){
    const p=F.byId.get(el.dataset.id),o=F.make(p)
    const frame=p.kind==='transition'?F.cross(a,z,W,H,o,t):F.apply(a,W,H,[o],t)
    el.getContext('2d').putImageData(new ImageData(frame,W,H),0,0)
  }
  function open(cuts){
    const row=current()
    if(!F.supported(row)||Cut.picks().length!==1)return notice('Choose one video or picture on the timeline.')
    const state=S.timeline.state(project,row)
    if(state.locked||state.hidden||row.off)return notice('Unlock and show this clip before editing.')
    if(asset(row.asset)?.offline)return notice('Locate the selected media first.')
    const index=project.clips.indexOf(row),canCut=index>0
    if(cuts&&!canCut)return notice('Choose the second or a later clip on V1.')
    if(row.type&&row.start>=lengthOf())return notice('Move the picture inside the program.')
    pause()
    const draft=structuredClone(row)
    let mode=cuts?'transition':'effect',group='',page=0,slot=0,favorite=false,compare=false,busy=false
    let start=0,span=0,part,job=0,loopStart=0,hover=0
    let likes=new Set()
    try{likes=new Set(JSON.parse(localStorage.getItem('studioFxLikes')||'[]').filter(id=>F.byId.has(id)))}catch{}
    const stills=new Map()
    let fallback=0,fetching=false
    const s=fxSession={id:row.id,project,at:time,running:false,refresh,missing,cancel:()=>close(false),draft}
    function missing(id,source,at){
      const frame=stills.get(id)
      if(frame?.at===at)return frame.image
      s.pending=true
      if(!s.running&&!fallback&&!fetching){
        const clock=s.at
        fallback=setTimeout(async()=>{
          fallback=0
          if(fxSession!==s||s.running||!s.pending)return
          if(s.at!==clock)return drawSoon()
          fetching=true
          try{
            const image=new Image()
            image.src=await bridge.stillFrame(source,at)
            await image.decode()
            if(fxSession===s&&s.at===clock&&!s.running){
              if(stills.size>=12)stills.delete(stills.keys().next().value)
              stills.set(id,{at,image})
            }
          }catch(e){
            if(fxSession===s&&s.at===clock&&!s.running){
              stills.set(id,{at,image:null})
              status(e.message)
            }
          }finally{
            fetching=false
            if(fxSession===s)drawSoon()
          }
        },320)
      }
      return null
    }
    const cut=()=>mode==='transition'
    const stack=()=>draft.vfx||[]
    const focus=()=>cut()?draft.cutFx:stack()[slot]
    const pos=()=>clamp(s.at-start,0,span)
    const draftProject={...project,clips:project.clips.map(c=>c===row?draft:c),layers:project.layers.map(c=>c===row?draft:c)}
    popup(`<section id="fxPanel">
    <div class="mHeading"><h2>Effects &amp; transitions</h2><span>${escaped(asset(row.asset).name)}</span><div class="spacer"></div>
    ${b('open','Load preset')+b('save','Save preset')+b('cancel','Cancel')}<button data-fx="apply" class="primary">Apply</button></div>
    <div id="fxBody">
      <div id="fxLibrary">
        <div class="fxRow fxTabs">${b('effect','Effects · '+F.effects.length)+b('transition','Transitions · '+F.transitions.length,!canCut)}</div>
        <div class="fxRow"><input id="fxSearch" placeholder="Search presets" aria-label="Search presets">${b('liked','★')}</div>
        <select id="fxGroup" aria-label="Preset category"></select>
        <div id="fxCards" class="scroll"></div>
        <div class="fxRow fxPages">${b('prev','‹ Back')}<span id="fxCount"></span>${b('next','Next ›')}</div>
      </div>
      <div id="fxCenter">
        <div class="fxRow"><strong id="fxName"></strong><div class="spacer"></div>${b('bypass','Original')}</div>
        <div id="fxStage"><canvas id="fxImage"></canvas></div>
        <div class="fxRow" id="fxTime">${b('play','Play loop')}<input type="range" min="0" step="any" aria-label="Preview time" id="fxSeek"><time id="fxClock"></time></div>
        <div id="fxStrip" class="scroll"></div>
      </div>
      <div id="fxSettings" class="scroll"></div>
    </div>
    <div id="fxStatus" role="status"></div>
    </section>`)
    const panel=$('#fxPanel'),cards=$('#fxCards'),settings=$('#fxSettings'),strip=$('#fxStrip')
    const el=key=>panel.querySelector('[data-fx="'+key+'"]')
    const status=message=>$('#fxStatus').textContent=message
    const search=$('#fxSearch'),picker=$('#fxGroup'),slider=$('#fxSeek'),screen=$('#fxImage')
    el('liked').title='Show favorites'
    el('transition').title=canCut?'Browse transitions':'Choose the second or a later V1 clip to overlap two shots.'
    function stop(){
      clearTimeout(fallback);fallback=0
      cancelAnimationFrame(job);s.running=false;resetPlayers();el('play').textContent='Play loop'
      drawSoon()
    }
    function close(save){
      if(busy)return
      stop();clearInterval(hover)
      if(save&&draft.cutFx&&!S.sequence(draftProject)[index]?.blend&&canCut&&row.cutFx?.id!==draft.cutFx.id)return status('A transition needs two clips of at least 0.24 seconds each. Choose Cut or lengthen the clips.')
      fxSession=null;dismiss()
      if(save)change(()=>{
        if(stack().length)row.vfx=F.stack(stack())
        else delete row.vfx
        if(canCut){
          row.transition=draft.transition;row.blend=draft.blend
          if(draft.cutFx)row.cutFx=F.clean(draft.cutFx,'transition')
          else delete row.cutFx
        }
      })
      drawSoon()
    }
    function refresh(){
      screen.parentElement.setAttribute('aria-busy',String(s.pending))
      if(s.pending)return
      s.shownAt=s.at
      clearTimeout(fallback);fallback=0
      if(screen.width!==canvas.width||screen.height!==canvas.height){screen.width=canvas.width;screen.height=canvas.height}
      screen.getContext('2d').drawImage(canvas,0,0)
      slider.value=pos()
      $('#fxClock').textContent=S.clock(pos())+' / '+S.clock(span)
    }
    function preview(center=false){
      s.pending=true
      s.project=compare?project:draftProject
      part=!row.type&&S.sequence(s.project)[index]
      const base=part?part.start:row.start
      const len=Math.min(part?S.span(row):row.len,S.duration(s.project)-base)
      const pad=cut()?Math.min(.42,base):0
      start=base-pad
      span=cut()?pad+Math.min(len,(part.blend||0)+.42):len
      slider.max=Math.max(0,span-1/project.fps)
      const where=cut()?base+(part.blend||0)*.5:base+Math.min(len*.5,Math.max(.25,(focus()?.start||0)+.35))
      s.at=clamp(center?where:s.at,start,start+Number(slider.max))
      loopStart=performance.now()-pos()*1000
      drawSoon()
    }
    function tick(){
      if(!s.running||fxSession!==s)return
      s.at=start+((performance.now()-loopStart)/1000)%span
      draw()
      job=requestAnimationFrame(tick)
    }
    function audition(){
      stop()
      s.running=true;el('play').textContent='Pause'
      loopStart=performance.now()-pos()*1000
      tick()
    }
    function category(){
      const list=cut()?F.families:F.groups
      picker.innerHTML='<option value="">All categories</option>'+list.map(g=>`<option>${g[0]}</option>`).join('')
      picker.value=group
      el('transition').classList.toggle('on',cut())
      el('effect').classList.toggle('on',!cut())
    }
    function library(){
      clearInterval(hover)
      const query=search.value.trim().toLowerCase()
      const all=(cut()?F.transitions:F.effects).filter(p=>(!favorite||likes.has(p.id))&&(!group||group===p.group)&&(p.name+' '+p.group).toLowerCase().includes(query))
      const count=Math.max(1,Math.ceil(all.length/10))
      page=clamp(page,0,count-1)
      const part=all.slice(page*10,page*10+10)
      cards.innerHTML=part.map(p=>`<div class="fxTile ${focus()?.id===p.id?'selected':''}">
        <button class="fxPick" data-preset="${p.id}" title="${p.name}"><canvas width="${W}" height="${H}" data-id="${p.id}"></canvas><span>${p.name.split(' · ')[0]}</span><small>${p.name.split(' · ')[1]}</small></button>
        <button class="fxStar ${likes.has(p.id)?'saved':''}" aria-label="Favorite ${p.name}" data-star="${p.id}">${likes.has(p.id)?'★':'☆'}</button>
        </div>`).join('')||'<p>No matching presets.</p>'
      cards.scrollTop=0
      for(const c of cards.querySelectorAll('canvas')){
        card(c,.41)
        c.parentElement.onpointerenter=()=>{
          clearInterval(hover)
          const begin=performance.now()
          hover=setInterval(()=>card(c,((performance.now()-begin)/1200)%1),90)
        }
        c.parentElement.onpointerleave=()=>{clearInterval(hover);card(c,.41)}
      }
      el('liked').classList.toggle('on',favorite)
      el('prev').disabled=!page;el('next').disabled=page+1>=count
      $('#fxCount').textContent=(page+1)+' / '+count
    }
    function list(){
      const o=focus()
      $('#fxName').textContent=o?name(o.id):cut()?draft.transition:'Choose an effect'
      el('save').disabled=cut()?!draft.cutFx:!stack().length
      strip.innerHTML=cut()?`<div class="fxRow"><b>Transition in</b><div class="spacer"></div>${b('clearCut','Use cut')}</div>
        <div class="fxJoin"><span>${escaped(asset(project.clips[index-1].asset).name)}</span><b id="fxActual"></b><span>${escaped(asset(row.asset).name)}</span></div>
        <p id="fxAudio"></p>`:`<div class="fxRow"><b>Effect stack · ${stack().length} / 6</b><div class="spacer"></div>${b('add','＋ Add effect',stack().length===6)}</div>
        <div class="fxSlots">${stack().map((v,i)=>`<button data-slot="${i}" class="chip ${slot===i?'on':''}">${i+1}. ${v.off?'Off · ':''}${name(v.id)}</button>`).join('')}${slot===stack().length?'<span>Choose a preset to add</span>':''}</div>`
      actual()
    }
    function actual(){
      if(!cut())return
      const d=S.sequence(draftProject)[index].blend
      $('#fxActual').textContent=d?+d.toFixed(3)+' s':'Cut'
      $('#fxAudio').textContent=d?'Audio crossfade · '+Math.round(d*1000)+' ms. Each shot contributes at most half its length.':S.span(row)<.24||S.span(project.clips[index-1])<.24?'Clips shorter than 0.24 s use a cut.':'Choose a transition to overlap the two clips.'
    }
    function controls(){
      const o=focus()
      if(!o){
        settings.innerHTML='<h3>'+(cut()?'Transition controls':'Effect controls')+'</h3><p>Pick a preset in the library to adjust it here.</p>'
        return
      }
      const p=F.byId.get(o.id)
      const field=(key,title,low,high,step=.01,factor=1)=>{
        const attrs=`min="${low}" max="${high}" value="${+(o[key]*factor).toFixed(4)}" step="${step}" data-knob="${key}" data-factor="${factor}" aria-label="${title}"`
        return `<label class="fxField"><span>${title}</span><input type="number" ${attrs}><input type="range" ${attrs}></label>`
      }
      const {tint,direction,timed,scale}=F.controls(p)
      const index=F.dirs.indexOf(o.direction)
      const choices=direction==='sign'?[[index&2,'Forward'],[(index&2)+1,'Reverse']]:
        direction==='axis'?[[index%2,'Horizontal'],[index%2+2,'Vertical']]:F.dirs.map((name,i)=>[i,name])
      settings.innerHTML=`<div class="fxRow"><h3>${p.group}</h3><div class="spacer"></div>${b('reset','Reset')}</div>`+
        (cut()?'':`<div class="fxRow fxEdit">${b('off',o.off?'Enable':'Disable')+b('up','↑',slot===0)+b('down','↓',slot===stack().length-1)+b('remove','Remove')}</div>`)+
        field('amount','Intensity %',0,100,1,100)+(cut()?field('seconds','Length · s',.15,3,.01):'')+
        (timed?field('speed',cut()?'Timing curve':'Speed ×',.1,4):'')+(scale?field('scale','Scale ×',.2,4):'')+
        (direction?`<label class="fxPickValue">Direction<select data-knob="direction">${choices.map(([i,label])=>`<option value="${F.dirs[i]}" ${index===i?'selected':''}>${label}</option>`).join('')}</select></label>`:'')+
        (tint?`<label class="fxPickValue">Tint<input type="color" data-knob="color" value="${o.color}"></label>`:'')+
        (cut()?'<p>Intensity blends the selected transition with a dissolve. Higher timing values concentrate movement near the middle.</p>':
          (p.group==='Music'?field('bpm','Tempo · BPM',40,240,1)+'<p>Speed multiplies the selected tempo.</p>':'')+
          '<h3>Timing</h3>'+field('start','Start · s',Math.min(0,o.start),Math.max(o.start,span,.04))+field('duration','Duration · s',0,Math.max(o.duration,span,.04))+
          field('fade','Fade · s',0,Math.max(o.fade,Math.min(4,span)))+'<p>Zero duration keeps the effect on until the end. Set a duration to fade both edges.</p>')
    }
    function update(center=false,reload=true){
      compare=false;el('bypass').classList.remove('on')
      preview(center);list();controls()
      if(reload)library()
      status(cut()?'Select the incoming shot on V1. Play loop to check both sides of the edit.':slot<stack().length?'Choose a preset to replace the selected effect. Add effect creates another step.':'Pick a preset to add it. Effects run from left to right.')
    }
    function switchMode(kind){
      mode=kind;group='';page=0;search.value='';favorite=false
      category();update(true)
    }
    picker.onchange=()=>{page=0;group=picker.value;library()}
    search.oninput=()=>{page=0;library()}
    slider.oninput=()=>{stop();s.at=start+Number(slider.value);drawSoon()}
    settings.oninput=settings.onchange=e=>{
      const field=e.target,k=field.dataset.knob,o=focus()
      if(!o||!k||field.type==='number'&&e.type==='input')return
      if(k==='direction'||k==='color')o[k]=field.value
      else{
        const factor=+field.dataset.factor
        const n=field.value===''?o[k]*factor:clamp(+field.value,+field.min,+field.max)
        o[k]=n/factor
        for(const el of settings.querySelectorAll('[data-knob="'+k+'"]'))el.value=n
      }
      if(k==='seconds'){draft.blend=o.seconds;actual()}
      compare=false;el('bypass').classList.remove('on')
      preview(k==='seconds')
    }
    panel.onclick=async e=>{
      const target=e.target.closest('button')
      if(!target||busy)return
      const {fx:key,preset,star,slot:chosen}=target.dataset
      try{
        if(star){
          if(likes.has(star))likes.delete(star);else likes.add(star)
          localStorage.setItem('studioFxLikes',JSON.stringify([...likes]))
          library();return
        }
        if(preset){
          const spec=F.byId.get(preset),o=F.make(spec)
          if(cut()){draft.transition=spec.name;draft.cutFx=o;draft.blend=o.seconds}
          else{
            if(slot>=6)throw Error('Choose one of the six effects to replace.')
            if(!draft.vfx)draft.vfx=[]
            draft.vfx[slot]=o
          }
          update(true,false);settings.scrollTop=0
          for(const tile of cards.querySelectorAll('.fxTile'))tile.classList.toggle('selected',tile.querySelector('button').dataset.preset===preset)
          return
        }
        if(chosen!==undefined){slot=+chosen;update();return}
        if(key==='apply'||key==='cancel')return close(key==='apply')
        if(key==='play')return s.running?stop():audition()
        if(key==='effect'||key==='transition')return switchMode(key)
        if(key==='bypass'){
          compare=!compare;el('bypass').classList.toggle('on',compare)
          preview(cut());return
        }
        if(key==='prev'||key==='next'){page+=key==='prev'?-1:1;library();return}
        if(key==='liked'){favorite=!favorite;page=0;library();return}
        if(key==='open'||key==='save'){
          stop()
          const doc={format:'NowayFX/1',kind:mode,...(cut()?{cut:draft.cutFx}:{fx:stack()})}
          busy=true
          const result=await bridge.fxPreset(key,key==='save'?doc:null)
          if(!result||fxSession!==s)return
          if(key==='save')return status('Saved preset. Load it on another clip or project.')
          if(result.kind==='transition'){
            if(!canCut)throw Error('Load this transition on the second or a later V1 clip.')
            draft.cutFx=result.cut;draft.transition=name(result.cut.id);draft.blend=result.cut.seconds
          }else{draft.vfx=result.fx;slot=0}
          switchMode(result.kind);status('Preset loaded. Choose Apply to keep the changes.');return
        }
        if(key==='clearCut'){draft.transition='Cut';delete draft.cutFx}
        if(key==='add')slot=stack().length
        if(key==='reset'){
          const o=F.make(F.byId.get(focus().id))
          if(cut()){draft.cutFx=o;draft.blend=o.seconds}
          else draft.vfx[slot]=o
        }
        if(key==='up'||key==='down'){
          const other=slot+(key==='up'?-1:1)
          const [placed]=draft.vfx.splice(slot,1)
          draft.vfx.splice(other,0,placed);slot=other
        }
        if(key==='remove'){draft.vfx.splice(slot,1);slot=Math.max(0,Math.min(slot,stack().length-1))}
        if(key==='off')focus().off=!focus().off
        update(key==='reset'||key==='clearCut')
      }catch(e){status(e.message)}finally{busy=false}
    }
    category();update(true)
  }
  return {open}
})()
