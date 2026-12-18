'use strict'
const bin=$('#bin'),props=$('#properties'),plot=$('#plot'),tracks=$('#tracks'),modal=$('#modal'),dialogBody=$('#dialogBody')
let tab='Media',undos=[],redos=[],dirty=false,scale=65,autoFit=true,toastTimer,backupTimer,saving=false,working=false,voice,dragKey
const escaped=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const IDs=()=>assets.map(a=>a.id)
const label={adjust:'Adjustment',music:'Audio',title:'Title',caption:'Subtitle',pip:'Overlay',cover:'Cover',blur:'Blur',zoom:'Zoom'}
const group=(title,inside)=>`<div class="group"><h3>${title}</h3>${inside}</div>`
function btn(key,name,symbol='',style='secondary',hint=''){
  return `<button class="${style}" data-do="${key}" title="${escaped(hint||name)}">${symbol?icon(symbol):''}${name}</button>`
}
function option(key,name,sub,symbol){
  return `<button data-do="${key}" class="option">${icon(symbol)}<span>${name}<small>${sub}</small></span></button>`
}
function notice(msg,long=false){
  const toast=$('#message')
  clearTimeout(toastTimer)
  toast.textContent=String(msg).replace(/^Error invoking remote method '[^']+': (Error: )?/,'')
  toast.hidden=false
  toastTimer=setTimeout(()=>toast.hidden=true,long?8500:3800)
}
function popup(content){
  dialogBody.innerHTML=content
  if(!modal.open)modal.showModal()
}
function dismiss(){modal.close();dialogBody.innerHTML=''}
function remember(old){
  undos.push(old);if(undos.length>undoLimit)undos.shift()
  redos=[];markDirty(true)
}
function change(fn){
  pause()
  const old=structuredClone(project),oldTime=time,oldSelection=selected
  try{
    fn()
    project=S.clean(project,assets)
    S.timeline.checkLocks(old,project)
    remember(old);paint()
  }catch(e){project=old;time=oldTime;selected=oldSelection;paint();notice(e.message)}
}
function historyStep(back){
  const from=back?undos:redos,to=back?redos:undos
  if(!from.length)return
  pause();to.push(project);project=from.pop()
  if(!current())selected=''
  markDirty(true);paint()
}
function paint(){
  $('#name').value=project.name
  $('#welcome').hidden=!!project.clips.length
  $('#aspect').innerHTML=icon('frame')+project.ratio
  $('#total').textContent=S.clock(lengthOf())
  $('[data-do=undo]').disabled=!undos.length
  $('[data-do=redo]').disabled=!redos.length
  $('#play').disabled=!project.clips.length
  for(const key of ['delete','duplicate'])$('[data-do='+key+']').disabled=!current()
  time=S.clamp(time,0,lengthOf())
  renderBin();inspector();timeline();drawSoon()
}
function select(item,jump=false,extend=false){
  Cut.choose(item,extend)
  if(jump&&item){
    const t=item.type?item.start:S.sequence(project).find(x=>x.c===item)?.start||0
    seek(t+.01)
  }
  inspector();timeline()
  for(const key of ['delete','duplicate'])$('[data-do='+key+']').disabled=!current()
}
function renderBin(){
  const top=bin.scrollTop
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab))
  if(tab==='Media'){
    bin.innerHTML=libraryPane()
    bindLibrary()
  }else if(tab==='Text'){
    bin.innerHTML=option('title','Add title','A movable text layer','text')+option('caption','Add subtitle','Caption at the playhead','text')+
      option('openSrt','Import subtitles','Create timed captions from SRT','folder')+option('saveSrt','Save SRT','Export titles and subtitles','save')+
      '<p>Drag selected text in the viewer. Trim either edge on the timeline.</p>'
  }else if(tab==='Audio'){
    const view=catalogView()
    bin.innerHTML=option('import','Import audio','Music, narration or video with audio','plus')+option('voice','Voiceover','Record from the playhead and stop to add a track','mic')+
      (assets.filter(a=>a.audio).length>60?btn('allAudio','Browse all sources with sound','','secondary wide'):'')+
      '<div class="binItems">'+assets.filter(a=>a.audio).slice(0,60).map(a=>libraryCard(a,view)).join('')+'</div><p>Use Audio on a video to add its sound as a separate track. Mute the original clip to avoid echo.</p>'
  }else{
    bin.innerHTML=option('fxStudio','Effects & transitions','Browse presets, blend shots and build a stack.','fx')+option('grade','Color grading','Match shots, shape curves and inspect scopes.','sliders')+option('motion','Motion & keying','Keyframes, masks, tracking and green screen.','fx')+option('adjust','Adjustment layer','Time color changes across multiple clips.','sliders')+option('zoomFx','Focus zoom','Magnify a selected part of the picture.','zoom')+
      option('autoZoom','Zoom on clicks','Use click positions from a tracked take.','fx')+
      option('blur','Blur area','Soften a rectangular area.','frame')+
      option('cover','Solid cover','Hide an area under a color block.','pip')+
      option('canvas','Frame & background','Change aspect ratio, margins and color.','sliders')+
      '<p>Use Overlay in Media to add a second video or a watermark. Select a video for color, speed and fades.</p>'
  }
  bin.scrollTop=top
}
function control(key,name,html){return `<label class="prop"><span>${name}</span>${html.replace('FIELD',`data-field="${key}" aria-label="${name}"`)}</label>`}
function inspector(){
  const row=current(),item=row||project,src=asset(item.asset)
  const num=(key,name,min,max,step=.01)=>control(key,name,`<input FIELD type="number" min="${min}" max="${max}" step="${step}" value="${+item[key].toFixed(3)}">`)
  const range=(key,name,min,max,step=.01)=>control(key,name,`<div><input FIELD type="range" min="${min}" max="${max}" step="${step}" value="${item[key]}"><output>${Math.round(item[key]*100)}%</output></div>`)
  const choice=(key,name,options,suffix='')=>control(key,name,`<select FIELD>${options.map(n=>`<option ${n===item[key]?'selected':''} value="${n}">${n}${suffix}</option>`).join('')}</select>`)
  const color=(key,name)=>control(key,name,`<input FIELD type="color" value="${item[key]}">`)
  const sound=()=>range('volume','Volume',0,2)+choice('audioFx','Cleanup',S.audioFx)+(item.audioFx==='Original'?'':'<p>Use Render preview to hear the processed audio.</p>')+btn('toggleSound',item.volume?'Mute':'Restore sound',item.volume?'volume':'silent','secondary tight')
  const position=()=>range('x','Position X',0,1)+range('y','Position Y',0,1)
  const bottom=()=>`<div class="row">${btn('duplicate','Copy','copy','secondary tight')+btn('delete','Remove','delete','bad tight')}</div>`
  const prior=props.dataset.item===selected?props.scrollTop:0
  props.dataset.item=selected
  $('#ih').textContent=row?(label[row.type]||'Clip settings'):'Project'
  if(!row){
    props.innerHTML=group('Canvas',`<div class="chips">${S.ratios.map(r=>btn('ratio',r,'','chip '+(project.ratio===r?'on':''))).join('')}</div>`+
      range('padding','Padding',0,.2)+color('matte','Background'))+
      group('Output',choice('size','Resolution',S.sizes,'p')+choice('fps','Frame rate',S.rates,' fps')+choice('quality','Quality',['High','Master','Compact'])+
      `<p>${S.dimensions(project).join(' × ')} px · MP4 · H.264 + AAC</p>`)+
      group('Project details',`<p>${project.clips.length} clips · ${project.layers.length} layers · ${S.clock(lengthOf())}</p>`+btn('saveas','Save a copy','copy','secondary tight'))
  }else if(!item.type){
    props.innerHTML=group(escaped(src.name),num('in','Start (s)',0,item.out-.04)+num('out','End (s)',item.in+.04,item.freeze!=null||src.type==='image'?3600:src.duration)+
      choice('speed','Speed',[...new Set([...S.speed,item.speed])],'×')+num('fade','Fade (s)',0,4,.1)+
      `<div class="row">${btn('left','Earlier','back','secondary tight')+btn('right','Later','next','secondary tight')}</div>`)+
      (project.clips.indexOf(item)>0?group('Transition in',choice('transition','Style',item.cutFx?[...S.transitions.slice(0,6),item.transition]:S.transitions.slice(0,6))+btn('fxCut','Browse transitions','fx','secondary tight')+(item.transition==='Cut'?'':num('blend','Length (s)',.15,3,.05)+'<p>Overlaps up to half of each clip. Clips shorter than 0.24 s use a cut.</p>')):'')+
      (src.audio?group('Audio',sound()):'')+
      group('Transform',choice('fit','Size',['Fit','Fill'])+choice('rotate','Rotation',[0,90,180,270],'°')+range('zoom','Zoom',1,4)+
        range('fx','Focus X',0,1)+range('fy','Focus Y',0,1)+btn('flip',item.flip?'Undo mirror':'Mirror horizontally','frame','secondary tight'))+
      group('Color',choice('look','Filter',S.filters)+range('light','Light',.25,2)+range('contrast','Contrast',.25,2)+range('sat','Saturation',0,2)+
        btn('resetClip','Reset clip settings','undo','secondary tight'))+bottom()
  }else{
    let fields=num('start','Start (s)',0,86400)+num('len','Length (s)',.04,86400)
    if(src)fields+=num('offset','Source (s)',0,src.duration)
    if(['title','caption'].includes(item.type))fields+=`<textarea maxlength="640" data-field="text" aria-label="Text">${escaped(item.text)}</textarea>`+
      range('size','Text size',1,24,.5).replace(Math.round(item.size*100)+'%',item.size+'%')+color('color','Color')+btn('box',item.box?'Remove box':'Add box','','secondary tight')
    if(item.type==='adjust')fields+=range('light','Light',.25,2)+range('contrast','Contrast',.25,2)+range('sat','Saturation',0,2)
    if(item.type==='cover')fields+=color('color','Color')
    if(['cover','blur','pip'].includes(item.type))fields+=range('w','Width',.03,1)
    if(['cover','blur'].includes(item.type))fields+=range('h','Height',.03,1)
    if(item.type==='zoom')fields+=range('zoom','Zoom',1.05,4)
    if(!['music','zoom','blur','adjust'].includes(item.type))fields+=range('opacity','Opacity',.1,1)
    if(!['music','adjust'].includes(item.type))fields+=position()
    if(src?.audio)fields+=sound()+num('fade','Fade (s)',0,4)
    props.innerHTML=group(src?escaped(src.name):'Timing & style',fields)+bottom()+'<p style="margin-top:10px">Drag the layer on the timeline to move it. Visual layers can also move in the preview.</p>'
  }
  Cut.inspector(row)
  if(Motion.supported(row)&&Cut.picks().length===1)props.insertAdjacentHTML('afterbegin',
    btn('motion','Motion & keying'+(row.motion?' · '+row.motion.keys.length+' ◆':''),'fx','motionBtn'))
  if(Grade.supported(row)&&Cut.picks().length===1)props.insertAdjacentHTML('afterbegin',
    btn('grade','Color grading'+(row.grade?' · Applied':''),'sliders','motionBtn gradeBtn'))
  if(Fx.supported(row)&&Cut.picks().length===1)props.insertAdjacentHTML('afterbegin',
    btn('fxStudio','Effects & transitions'+(row.vfx?.length?' · '+row.vfx.length:''),'fx','motionBtn fxBtn'))
  props.scrollTop=prior
}
let beforeInput
props.addEventListener('input',e=>{
  const el=e.target,k=el.dataset.field
  if(!k||el.type==='number'||el.tagName==='SELECT')return
  if(!beforeInput)beforeInput=structuredClone(project)
  const item=current()||project
  markDirty(true)
  item[k]=el.type==='range'?Number(el.value):el.value
  if(el.type==='range')el.nextElementSibling.textContent=(k==='size'?item[k]:Math.round(item[k]*100))+'%'
  drawSoon()
})
props.addEventListener('change',e=>{
  const el=e.target,k=el.dataset.field
  if(!k)return
  if(beforeInput){remember(beforeInput);beforeInput=null;timeline();drawSoon();$('[data-do=undo]').disabled=false;return}
  change(()=>{
    const item=current()||project
    const v=typeof item[k]==='number'?Number(el.value):el.value
    if(!item.type&&['in','out'].includes(k)){
      const sign=item.reverse?-1:1
      S.timeline.trim(project,item,item.reverse?(k==='in'?'out':'in'):k,(v-item[k])*sign/item.speed,asset(item.asset))
    }else if(k==='transition'){delete item.cutFx;item.transition=v}
    else if(k==='blend'){item.blend=S.clamp(v,.15,3);if(item.cutFx)item.cutFx.seconds=item.blend}
    else if(k==='speed')S.timeline.retime(project,item,()=>{S.motion.shift(item,0,item.speed/v);item[k]=v})
    else item[k]=v
  })
})
let beforeName
$('#name').oninput=e=>{
  beforeName??=structuredClone(project)
  project.name=e.target.value.trim()||'Untitled project'
  markDirty(true)
}
$('#name').onblur=()=>{
  if(!beforeName)return
  if(beforeName.name!==project.name)remember(beforeName)
  beforeName=null
  $('#name').value=project.name
  $('[data-do=undo]').disabled=!undos.length
}
function addAsset(a,mode='clip',atTime=time,track){
  if(!a)return
  if(a.type==='audio')mode='music'
  if(mode!=='clip'&&!lengthOf())throw Error('Start with a video or image, then add this layer.')
  if(mode==='clip'){
    const item=S.clip(a)
    if(!project.clips.length&&a.height>a.width)project.ratio='9:16'
    project.clips.push(item)
    time=S.sequence(project).at(-1).start
    selected=item.id
  }else{
    const start=atTime>=lengthOf()-.02?0:atTime
    const layer=S.layer(mode,start,{asset:a.id,len:Math.min(a.duration,lengthOf()-start)})
    const target=track||S.timeline.free(project,layer)
    if(target!==S.timeline.lane(layer))layer.track=target
    project.layers.push(layer);selected=layer.id
  }
}
function addLayer(kind){
  if(!lengthOf())return notice('Add a video or image first.')
  change(()=>{
    if(time>=lengthOf()-.04)time=0
    const layer=S.layer(kind,time,{len:Math.min(3,lengthOf()-time)})
    project.layers.push(layer);selected=layer.id
  })
}
function appendAssets(result,fromRecorder=false,binOnly=false){
  if(!result)return
  const count=new Set([...IDs(),...result.items.map(a=>a.id)]).size
  if(count>S.maxMedia)throw Error('Import fewer files or remove unused media. The project limit is 10,000 files.')
  if(!result.items.length){if(result.warnings.length)notice(result.warnings.slice(0,3).join('\n'),true);return}
  const existing=new Set(IDs())
  const added=result.items.filter(a=>!existing.has(a.id))
  const hashes=new Set(assets.map(a=>a.sha256).filter(Boolean))
  let copies=0
  for(const a of added){
    if(hashes.has(a.sha256))copies++
    hashes.add(a.sha256)
    assets.push(a)
  }
  resetCatalog();prepareMedia(added)
  const first=!project.clips.length
  $('#message').hidden=true
  tab='Media'
  if(binOnly){
    const groups=new Map()
    for(const a of result.items)if(a.binFolder){
      if(!groups.has(a.binFolder))groups.set(a.binFolder,[])
      groups.get(a.binFolder).push(a.id)
    }
    if(groups.size)change(()=>{
      const lib=project.library??=emptyGroups()
      const moving=new Set(result.items.map(a=>a.id))
      const index=new Map(lib.folders.map(g=>[g.name,g]))
      for(const g of lib.folders)g.ids=g.ids.filter(id=>!moving.has(id))
      for(const [name,ids] of groups){
        if(index.has(name))index.get(name).ids.push(...ids)
        else lib.folders.push({name,ids})
      }
    })
    else{markDirty(true);paint()}
    notice('Imported '+added.length+' files · '+groups.size+' project folders')
  }else if(fromRecorder&&result.items[0]){
    change(()=>{
      const take=S.appendTake(project,result.items,result.tracks)
      time=take.start
      selected=take.id
    })
  }else if(first&&result.items.some(a=>a.type!=='audio')){
    change(()=>{
      for(const a of result.items.filter(a=>a.type!=='audio'))addAsset(a)
      time=0;selected=project.clips[0].id
    })
  }else{markDirty(true);paint()}
  if(result.warnings.length)notice(result.warnings.length+' skipped · '+result.warnings.slice(0,3).join('\n'),true)
  else if(copies)notice((copies===1?'One extra copy found.':copies+' extra copies found.')+' Review duplicate files in the media library.',true)
  else if(!binOnly&&!first&&!fromRecorder)notice('Imported. Click + to append, or drag media onto a track.')
}

const leftEdge=116
const laneKind=k=>k==='V1'?'video':k==='T'?'titles':k==='FX'?'effects':k[0]==='A'?'audio':'overlay'
const locate=event=>S.clamp((event.clientX-tracks.getBoundingClientRect().left+tracks.scrollLeft-leftEdge)/scale,0,lengthOf())
function updateHead(follow=false){
  $('#position').textContent=S.clock(time)
  const head=$('#head')
  if(head)head.style.left=(leftEdge+time*scale)+'px'
  if(follow){
    const x=leftEdge+time*scale-tracks.scrollLeft
    if(x>tracks.clientWidth-20||x<leftEdge)tracks.scrollLeft=Math.max(0,time*scale-30)
  }
}
function timeline(){
  const total=lengthOf()
  const usable=Math.max(100,tracks.clientWidth-leftEdge-38)
  if(autoFit){
    scale=S.clamp(usable/Math.max(total,4),.002,300)
    $('#zoom').value=Math.round(100*Math.sqrt(scale/300))
  }
  const seconds=Math.max(usable/scale,total)
  plot.style.width=(leftEdge+seconds*scale+24)+'px'
  const intervals=[.1,.25,.5,1,2,5,10,20,30,60,120,300,600,1200,3600,7200,14400,43200]
  const step=intervals.find(n=>n*scale>=66)||86400
  let html='<div class="ruler"><label>TRACKS</label>'
  for(let n=0;n<=Math.min(2500,seconds/step);n++){
    const t=n*step
    html+=`<span style="left:${leftEdge+t*scale}px">${S.clock(t,step<1?'time':'short')}</span>`
  }
  for(const t of project.markers)if(t<=total)html+=`<i class="mark" data-mark="${t}" style="left:${leftEdge+t*scale-4}px" title="${S.clock(t)}"></i>`
  html+=Cut.bar()+'</div>'
  const seq=Cut.blocks(S.sequence(project)),picks=new Set(Cut.picks())
  const drawing=[]
  for(const track of S.timeline.lanes(project)){
    const key=laneKind(track),state=S.timeline.state(project,track)
    const entries=key==='video'?seq:project.layers.filter(l=>S.timeline.lane(l)===track).map(c=>({start:c.start,end:c.start+c.len,c})).sort((a,b)=>a.start-b.start)
    let blocks=''
    const ends=[],height=key==='video'?51:key==='audio'?37:31
    for(const {start,end,c,blend,compound} of entries){
      const a=asset(c.asset),width=(end-start)*scale
      let row=ends.findIndex(stop=>start>=stop-.002)
      if(row<0)row=ends.length
      ends[row]=end
      let body=''
      if(a?.thumb&&key!=='audio'){
        body=`<img draggable="false" src="${a.thumb}" alt="">`.repeat(Math.max(1,Math.ceil(Math.min(1800,width)/72)))
      }
      if(a?.wave&&c.volume>0&&!compound&&!state.muted&&c.freeze==null){
        body+=`<canvas id="w${c.id}" width="${Math.max(1,Math.min(1600,Math.ceil(width)))}" height="32" style="position:absolute;bottom:0;height:${key==='audio'?95:39}%"></canvas>`
        drawing.push({a,c})
      }
      if(c.motion&&!compound)body+=c.motion.keys.filter(k=>k.t>=0&&k.t<end-start).map(k=>
        `<i class="motionDot" style="left:${k.t*scale}px"></i>`).join('')
      const name=compound?'◇  Sequence · '+compound+' clips':(c.off?'Off · ':c.reverse?'Reverse · ':c.freeze!=null?'Hold · ':c.stabilize?'Stabilized · ':'')+(blend?c.transition+' · ':'')+(Fx.active(c)?'FX · ':'')+(a?.name||(['title','caption'].includes(c.type)?c.text:label[c.type]))
      blocks+=`<div data-item="${c.id}" class="block ${key} ${compound?'compound':''} ${c.off?'off':''} ${picks.has(c.id)?'selected':''}" title="${escaped(name)} · ${S.clock(end-start)}" style="left:${leftEdge+start*scale}px;width:${Math.max(4,width)}px;height:${height-4}px;top:${row*height+3}px"><em data-edge="in"></em>${body}<span class="clipName">${escaped(name)}${c.speed&&c.speed!==1?' · '+c.speed+'×':''}</span><em data-edge="out"></em></div>`
    }
    html+=`<div class="lane ${key} ${state.locked?'locked':''} ${state.hidden?'dim':''}" data-lane="${track}" style="height:${Math.max(1,ends.length)*height+3}px"><label>${Cut.controls(track)}</label>${blocks||(!total&&key==='video'?'<div class="ghost">Drop a video or image here</div>':'')}</div>`
  }
  plot.innerHTML=html+'<div id="head"></div>'
  for(const {a,c} of drawing){
    const el=document.getElementById('w'+c.id)
    const g=el.getContext('2d')
    g.fillStyle=c.type?'#71dfc7':'#c3b8ff'
    const from=c.type?c.offset:c.in,len=c.type?c.len:c.out-c.in
    for(let x=0;x<el.width;x+=3){
      const k=Math.floor((from+(c.reverse?el.width-x:x)/Math.max(1,el.width)*len)/a.duration*a.wave.length)
      const h=Math.max(1,Math.min(16,(a.wave[k]||0)*.2*c.volume))
      g.fillRect(x,16-h,2,h*2)
    }
  }
  updateHead()
}
function zoomTimeline(v){
  if(v==null)autoFit=true
  else{
    autoFit=false;$('#zoom').value=S.clamp(Number(v),0,100)
    scale=Math.max(.08,Math.pow(Number($('#zoom').value)/100,2)*300)
    if(lengthOf()*scale>8000000)scale=8000000/lengthOf()
  }
  timeline()
  tracks.scrollLeft=Math.max(0,time*scale-tracks.clientWidth/2)
}
$('#zoom').oninput=e=>zoomTimeline(e.target.value)
new ResizeObserver(()=>timeline()).observe(tracks)
function dragging(move,end){
  function finish(e){window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);end?.(e)}
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish)
}
plot.addEventListener('pointerdown',e=>{
  if(e.button!==0||e.target.closest('label'))return
  e.preventDefault();pause()
  const mark=e.target.closest('.mark')
  if(mark){seek(Number(mark.dataset.mark));return}
  const block=e.target.closest('.block')
  const pos=locate(e)
  if(!block){
    if(!e.target.closest('.ruler'))select()
    const jump=ev=>seek(ev.altKey?locate(ev):S.timeline.snap(project,locate(ev),6/scale))
    jump(e);dragging(jump);return
  }
  const row=[...project.clips,...project.layers].find(c=>c.id===block.dataset.item)
  const edge=e.target.dataset.edge
  const startX=e.clientX,oldScale=scale,playhead=time,T=S.timeline
  const extend=e.shiftKey||e.ctrlKey||e.metaKey
  if(extend||!Cut.picks().includes(row.id)||Cut.picks().length===1)select(row,false,extend)
  seek(pos)
  if(extend)return
  const ids=Cut.picks()
  if(T.items(project).some(c=>ids.includes(c.id)&&T.state(project,c).locked))return
  if(edge&&ids.length>1)return notice('Open the sequence or select a single clip to trim.')
  const old=structuredClone(project),a=asset(row.asset)
  const part=row.type?{start:row.start,end:row.start+row.len}:S.sequence(project).find(x=>x.c===row)
  const pos0=edge==='out'?part.end:part.start
  let changed=false
  dragging(ev=>{
    if(Math.abs(ev.clientX-startX)<4&&!changed)return
    changed=true
    const raw=pos0+(ev.clientX-startX)/oldScale
    const delta=(ev.altKey?raw:T.snap(old,raw,7/oldScale,ids,playhead))-pos0
    project=structuredClone(old)
    const item=T.items(project).find(c=>c.id===row.id)
    if(edge)T.trim(project,item,edge,delta,a)
    else{
      const main=project.clips.filter(c=>ids.includes(c.id)),layers=project.layers.filter(c=>ids.includes(c.id))
      let shift=delta
      if(main.length){
        const over=S.at(old,S.clamp(pos+delta,0,S.duration(old)))
        const first=S.sequence(project).find(x=>x.c===main[0])
        if(!ids.includes(over.c.id)){
          const rest=project.clips.filter(c=>!ids.includes(c.id))
          rest.splice(rest.findIndex(c=>c.id===over.c.id)+(delta>0?1:0),0,...main)
          project.clips=rest
        }
        shift=S.sequence(project).find(x=>x.c===main[0]).start-first.start
      }
      if(layers.length){
        shift=S.clamp(shift,-Math.min(...layers.map(c=>c.start)),Math.max(0,lengthOf()-.04-Math.max(...layers.map(c=>c.start))))
        for(const c of layers)c.start+=shift
        const target=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('.lane')?.dataset.lane
        if(ids.length===1&&target&&laneKind(target)===laneKind(T.lane(item))&&['music','pip'].includes(item.type))item.track=target
      }
    }
    timeline();drawSoon()
  },ev=>{
    if(changed){
      try{
        if(ev.type==='pointercancel')project=old
        else{project=S.clean(project,assets);T.checkLocks(old,project);remember(old)}
      }catch(e){project=old;notice(e.message)}
      paint()
    }
  })
})
canvas.addEventListener('pointerdown',e=>{
  const row=current()
  if(!row?.type||['music','adjust'].includes(row.type)||S.timeline.state(project,row).locked||Cut.picks().length>1)return
  pause()
  const old=structuredClone(project)
  const rect=canvas.getBoundingClientRect()
  function update(ev){
    row.x=S.clamp((ev.clientX-rect.left)/rect.width,0,1)
    row.y=S.clamp((ev.clientY-rect.top)/rect.height,0,1)
    drawSoon()
  }
  update(e);dragging(update,()=>{remember(old);paint()})
})
bin.ondragstart=e=>{
  const card=e.target.closest('[data-asset]')
  if(card){dragKey=card.dataset.asset;e.dataTransfer.setData('text/plain',dragKey)}
}
bin.ondragend=()=>{dragKey=null}
bin.ondblclick=e=>{
  const card=e.target.closest('[data-asset]')
  if(card&&!card.classList.contains("missing")&&!e.target.closest('button'))change(()=>addAsset(asset(card.dataset.asset)))
}
document.ondragover=e=>{
  e.preventDefault()
  if(e.dataTransfer.types.includes('Files')&&!working)$('#drop').hidden=false
}
document.ondragleave=e=>{if(!e.relatedTarget)$('#drop').hidden=true}
document.ondrop=e=>{
  e.preventDefault();$('#drop').hidden=true
  if(working||modal.open)return
  if(e.dataTransfer.files.length)job(async()=>appendAssets(await bridge.drop(e.dataTransfer.files)))
  else if(dragKey){
    const lane=e.target.closest('.lane')?.dataset.lane
    const kind=lane?laneKind(lane):''
    change(()=>addAsset(asset(dragKey),kind==='overlay'?'pip':kind==='audio'?'music':'clip',locate(e),lane))
    dragKey=null
  }
}
function autoZoom(){
  const c=current()
  if(!c||c.type||c.freeze!=null)return notice('Select a screen recording on the video track first.')
  const clicks=asset(c.asset).clicks?.filter(q=>q.t>=c.in&&q.t<c.out-.2)
  if(!clicks?.length)return notice('No clicks in this clip. Enable Track cursor before recording.',true)
  const part=S.sequence(project).find(x=>x.c===c)
  change(()=>{
    let prev=-2,n=0
    for(const q of clicks){
      const t=(c.reverse?c.out-q.t:q.t-c.in)/c.speed
      if(t<prev+1.6||n>=24)continue
      project.layers.push(S.layer('zoom',part.start+t,{x:q.x,y:q.y,len:Math.min(1.45,part.end-part.start-t)}))
      prev=t;n++
    }
    notice('Added '+n+' zooms. Select a zoom to adjust its timing.')
  })
}

async function job(fn){
  if(working)return
  working=true;pause();clearTimeout(backupTimer)
  const regions=document.querySelectorAll('body>header,body>main,body>section')
  for(const region of regions)region.inert=true
  document.body.setAttribute('aria-busy','true')
  try{await fn()}
  catch(e){if(modal.open)dismiss();notice(e.message,true)}
  finally{
    for(const region of regions)region.inert=false
    working=false;document.body.removeAttribute('aria-busy');armDraft()
  }
}
function exportDialog(){
  if(!lengthOf())return notice('Add a clip before exporting.')
  pause()
  const [w,h]=S.dimensions(project)
  popup(`<h2>Export video</h2><p>${escaped(project.name)} · ${S.clock(lengthOf())}</p>
      ${Cut.marked()?`<label class="prop">Export<select id="exportRange"><option value="range">Marked · ${Cut.rangeLabel()}</option><option value="all">Full timeline</option></select></label>`:''}
      ${group('Output settings',`<label class="prop">Resolution<select id="exportSize">${S.sizes.map(n=>`<option value="${n}" ${n===project.size?'selected':''}>${n}p</option>`).join('')}</select></label>
      <label class="prop">Frame rate<select id="exportFps">${S.rates.map(n=>`<option value="${n}" ${n===project.fps?'selected':''}>${n} fps</option>`).join('')}</select></label>
      <label class="prop">Quality<select id="exportQuality">${['High','Compact','Master'].map(n=>`<option ${n===project.quality?'selected':''}>${n}</option>`).join('')}</select></label>`)}
      <p id="res">${w} × ${h} · H.264 video + AAC sound</p>
      <p>GIF uses 15 fps, up to 480p, without sound. Choose a new file name to keep earlier exports.</p>
      <div class="row">${btn('dismiss','Cancel','','')+btn('gif','Save GIF')+btn('mp4','Export MP4','export','primary')}</div>`)
  $('#exportSize').onchange=e=>$('#res').textContent=S.dimensions(project,Number(e.target.value)).join(' × ')+' · H.264 video + AAC sound'
}
let rendering=false
async function render(mode){
  if(!lengthOf())return notice('Add a video or image first.')
  if(mode!=='preview'){
    const old=structuredClone(project)
    project.size=Number($('#exportSize').value)
    project.fps=Number($('#exportFps').value)
    project.quality=$('#exportQuality').value
    if(old.size!==project.size||old.fps!==project.fps||old.quality!==project.quality){
      remember(old);paint()
    }
  }
  const preview=mode==='preview'
  const request=structuredClone(project)
  if(!preview&&$('#exportRange')?.value==='range')request.edit.only=true
  rendering=true
  popup(`<h2>${preview?'Rendering preview':'Exporting '+mode.toUpperCase()}</h2><p id="pct">Preparing the timeline…</p>
     <progress max="100" value="0"></progress><div class="row">${btn('cancel','Cancel export')}</div>`)
  try{
    const r=await bridge.export(request,titles(mode),mode)
    if(!r)return dismiss()
    if(preview){
      popup(`<video controls autoplay src="${r.url}"></video><div class="row">${btn('dismiss','Back to editor','','primary')}</div>`)
    }else popup(`<h2>Export complete</h2><p>${escaped(r.name)}<br>${r.width} × ${r.height} · ${S.clock(r.duration)}</p><div class="row">${btn('reveal','Show in folder','folder')+btn('dismiss','Done','','primary')}</div>`)
  }catch(e){dismiss();throw e}
  finally{rendering=false}
}
async function recordVoice(){
  if(voice){voice.stop();return}
  if(assets.length>=S.maxMedia)return notice('Remove an unused media file before recording narration.')
  if(!lengthOf())return notice('Add a video before recording narration.')
  if(time>=lengthOf()-.04)seek(0)
  const start=time,data=[]
  if(!confirm('Record microphone narration from the playhead? Use headphones. The audio will be saved in Videos / Noway Shot / Narration.'))return
  const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
  const release=()=>stream.getTracks().forEach(t=>t.stop())
  try{
    voice=new MediaRecorder(stream,{mimeType:'audio/webm;codecs=opus'})
    voice.ondataavailable=e=>{if(e.data.size)data.push(e.data)}
    const timer=setTimeout(()=>{if(voice?.state==='recording')voice.stop()},Math.min(1800000,(lengthOf()-start)*1000+150))
    voice.onstop=async()=>{
      clearTimeout(timer)
      pause();release();voice=null;$('#voice').classList.remove('live');$('#voice').innerHTML=icon('mic')+'Voiceover'
      try{
        const a=await bridge.voice(new Uint8Array(await new Blob(data).arrayBuffer()))
        assets.push(a);prepareMedia([a])
        change(()=>{addAsset(a,'music',start);current().volume=1;current().fade=0;time=start})
        notice('Narration added to the audio track.')
      }catch(e){notice(e.message,true)}
    }
    voice.start();$('#voice').classList.add('live');$('#voice').textContent='■ Stop voiceover';play()
  }catch(e){release();voice=null;throw e}
}
async function action(key,b){
  const row=current()
  const a=asset(b?.closest('[data-asset]')?.dataset.asset)
  if(key==='cancel')return bridge.cancel()
  if(key==='dismiss')return dismiss()
  if(key==='reveal')return bridge.reveal()
  if(working)return
  if(voice&&key!=='voice')return notice('Stop voiceover first.')
  switch(key){
    case 'record':return job(async()=>appendAssets(await bridge.record(),true))
    case 'classic':return job(()=>bridge.classic())
    case 'import':return job(async()=>appendAssets(await runMedia('Import media',()=>bridge.importFiles())))
    case 'allAudio':case 'source':case 'library':case 'favorite':case 'fileAsset':case 'fileAll':case 'renameGroup':case 'deleteGroup':
    case 'resetFilter':case 'duplicates':case 'prevPage':case 'nextPage':case 'toggleProxy':case 'showSource':
    case 'makeProxy':case 'stopProxy':case 'retryJob':case 'batchProxy':case 'cancelProxies':case 'clearCache':
    case 'folder':case 'relink':case 'sequences':case 'sequence':case 'convert':return job(()=>libraryAction(key,a))
    case 'projects':case 'pack':case 'template':case 'rollback':case 'forget':case 'locate':
    case 'new':case 'open':case 'openCopy':case 'save':case 'saveas':return job(()=>projectAction(key,b,a))
    case 'canvas':return select()
    case 'ratio':return change(()=>project.ratio=b.textContent)
    case 'addMedia':case 'addPip':case 'addMusic':return change(()=>addAsset(a,key==='addPip'?'pip':key==='addMusic'?'music':'clip'))
    case 'removeAsset':
      if(modal.open)dismiss()
      if([...project.clips,...project.layers].some(x=>x.asset===a.id))return notice('Remove the timeline items using this file first.')
      await bridge.forgetMedia(a.id)
      assets=assets.filter(x=>x!==a);project=S.clean(project,assets);undos=[];redos=[];markDirty(true);proxyLabel();return paint()
    case 'title':case 'caption':case 'cover':case 'blur':case 'zoomFx':
      addLayer(key==='zoomFx'?'zoom':key);props.querySelector('textarea')?.select();return
    case 'autoZoom':return autoZoom()
    case 'voice':if(voice){voice.stop();return}return job(recordVoice)
    case 'openSrt':return job(async()=>{
      const text=await bridge.subtitle('open')
      if(text)change(()=>{const lines=S.parseSrt(text);project.layers.push(...lines);selected=lines[0].id;time=lines[0].start})
    })
    case 'saveSrt':return job(async()=>{
      const text=S.srt(project)
      if(!text)return notice('No captions in the video range.')
      if(await bridge.subtitle('save',text))notice('Subtitles saved.')
    })
    case 'undo':return historyStep(true)
    case 'redo':return historyStep(false)
    case 'fxStudio':case 'fxCut':return FxPanel.open(key==='fxCut')
    case 'grade':return GradePanel.open()
    case 'motion':return MotionPanel.open()
    case 'editTools':case 'track':case 'addVideo':case 'addAudio':case 'snap':case 'ripple':case 'markIn':case 'markOut':
    case 'clearRange':case 'extract':case 'group':case 'compound':case 'ungroup':case 'enter':case 'leave':
    case 'delete':case 'duplicate':case 'copyStyle':case 'pasteStyle':case 'join':case 'reverse':case 'stabilize':
    case 'detach':case 'syncPoint':case 'angle':case 'ramp':case 'freeze':case 'cut':case 'trimIn':case 'trimOut':
      return Cut.action(key,b)
    case 'matchSound':return job(Cut.matchSound)
    case 'fullAngle':case 'inset':if(row?.type==='pip')change(()=>Object.assign(row,key==='fullAngle'?
      {w:1,x:.5,y:.5,opacity:1,off:false}:{w:.26,x:.84,y:.82,opacity:1,off:false}));return
    case 'adjust':if(modal.open)dismiss();return addLayer('adjust')
    case 'left':case 'right':if(row&&!row.type)change(()=>{
      const list=project.clips,index=list.indexOf(row)
      list.splice(index,1);list.splice(Math.max(0,index+(key==='left'?-1:1)),0,row)
      time=S.sequence(project).find(x=>x.c===row).start
    });return
    case 'resetClip':return change(()=>S.timeline.retime(project,row,()=>{
      project.clips[project.clips.indexOf(row)]=S.clip(asset(row.asset),{id:row.id})
    }))
    case 'flip':case 'box':return change(()=>row[key]=!row[key])
    case 'toggleSound':return change(()=>row.volume=row.volume?0:1)
    case 'marker':return change(()=>{
      const i=project.markers.findIndex(n=>Math.abs(n-time)<.12)
      if(i>=0)project.markers.splice(i,1);else project.markers.push(time)
    })
    case 'play':return play()
    case 'mute':muted=!muted;$('#mute').innerHTML=icon(muted?'silent':'volume');drawSoon();return
    case 'start':case 'end':case 'next':case 'back':
      pause();seek(key==='start'?0:key==='end'?lengthOf():time+(key==='next'?1:-1)/project.fps);updateHead(true);return
    case 'full':document.body.classList.toggle('focus');return
    case 'more':case 'less':return zoomTimeline(Number($('#zoom').value)+(key==='more'?7:-7))
    case 'fit':return zoomTimeline(null)
    case 'export':return exportDialog()
    case 'proof':return job(()=>render('preview'))
    case 'gif':case 'mp4':return job(()=>render(key))
    case 'keys':return popup(`<h2>Studio shortcuts</h2><p>Space · Play or pause<br>← / → · Move one frame<br>S · Split at playhead<br>I / O · Trim start / end<br>M · Toggle marker<br>Ctrl+D · Duplicate<br>Delete · Remove selected item<br>Ctrl+Z / Ctrl+Y · Undo / Redo<br>Ctrl+O / Ctrl+S · Open / Save</p><p>Drag clip edges to trim, move layers along their tracks or drag a selected visual layer on the canvas. Shift-click for multiple items. Ctrl+G groups them. Use [ and ] to mark an export. Ripple shifts other tracks with V1 edits. Render preview to check the mix and effects.</p><p>Record with Ctrl+Shift+F9 and pause with Ctrl+Shift+F10 while the recorder is open.</p><div class="row">${btn('dismiss','Done','','primary')}</div>`)
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.tab){tab=b.dataset.tab;renderBin();bin.scrollTop=0;return}
  if(b.dataset.do)action(b.dataset.do,b).catch(e=>notice(e.message,true))
})
document.addEventListener('keydown',e=>{
  if(modal.open||e.target.matches('input,textarea,select,[contenteditable]'))return
  const cmd=e.ctrlKey||e.metaKey
  const key=cmd?({z:e.shiftKey?'redo':'undo',y:'redo',s:e.shiftKey?'saveas':'save',o:'open',d:'duplicate',g:e.shiftKey?'ungroup':'group'})[e.key.toLowerCase()]:
    ({'[':'markIn',']':'markOut',' ':'play',s:'cut',i:'trimIn',o:'trimOut',m:'marker',Delete:'delete',ArrowLeft:'back',ArrowRight:'next',Home:'start',End:'end'})[e.key]
  if(key){e.preventDefault();action(key).catch(e=>notice(e.message))}
})
modal.oncancel=e=>{
  if(fxSession){e.preventDefault();fxSession.cancel()}
  else if(gradeSession){e.preventDefault();gradeSession.cancel()}
  else if(motionSession){e.preventDefault();motionSession.cancel()}
  else if(rendering||mediaBusy)e.preventDefault()
  else dismiss()
}
bridge.listen(({type,value})=>{
  if(type==='mediaJob')return updateMedia(value)
  if(type==='mediaProgress'&&motionSession?.busy&&$('#mProgress'))$('#mProgress').value=value.done
  if(type==='mediaProgress'&&$('#mediaStatus')){
    $('#mediaStatus').textContent=value.name
    $('progress').value=Math.min(100,value.done/value.total*100)
  }
  if(type==='loading')notice('Loading '+value)
  if(type==='error')notice(value,true)
  if(type==='saveClose')job(async()=>{if(await save())await bridge.finish()})
  if(type==='progress'&&$('progress')){$('progress').value=value;$('#pct').textContent=value+'% complete'}
})
proxyLabel();paint()
job(async()=>{historyView(await bridge.history(true),true)})
