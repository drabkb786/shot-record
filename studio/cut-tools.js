'use strict'
const Cut=(()=>{
  const T=S.timeline
  let selection=[],opened=[],clipboard
  function reset(){selection=[];opened=[];clipboard=null}
  const groups=()=>project.edit?.groups||[]
  const containing=id=>groups().filter(g=>g.members.includes(id)).sort((a,b)=>b.members.length-a.members.length)
  const closed=id=>containing(id).find(g=>!opened.includes(g.id))
  function picks(){
    const ids=new Set(T.items(project).map(x=>x.id))
    if(!ids.has(selected))return []
    const subset=selection.includes(selected)?selection.filter(x=>ids.has(x)):[selected]
    return [...new Set(subset.flatMap(x=>closed(x)?.members||[x]))]
  }
  function choose(item,extend){
    const set=new Set(extend?picks():[])
    const ids=item?closed(item.id)?.members||[item.id]:[]
    const remove=ids.every(id=>set.has(id))
    for(const id of ids)if(remove)set.delete(id);else set.add(id)
    selection=[...set]
    selected=remove?selection.at(-1)||'':item.id
  }
  function blocks(parts){
    const list=[]
    for(const x of parts){
      const g=containing(x.c.id).find(g=>g.kind==='sequence'&&!opened.includes(g.id))
      if(!g)list.push(x)
      else if(x.c.id===g.members[0])list.push({...x,end:parts[x.i+g.members.length-1].end,compound:g.members.length})
    }
    return list
  }
  function controls(k){
    const t=T.state(project,k)
    const button=(name,title,iconName)=>`<button data-do="track" data-track="${k}" data-state="${name}" aria-pressed="${!!t[name]}" title="${title} ${k}">${icon(iconName)}</button>`
    return `<strong>${k}</strong>`+button('locked',t.locked?'Unlock':'Lock',t.locked?'lock':'unlock')+
      (k.startsWith('A')?'':button('hidden',t.hidden?'Show':'Hide',t.hidden?'eyeOff':'eye'))+
      (/^[AV]/.test(k)?button('muted',t.muted?'Unmute':'Mute',t.muted?'silent':'volume'):'')
  }
  function bar(){
    const e=project.edit
    opened=opened.filter(id=>groups().some(g=>g.id===id))
    $('[data-do=leave]').hidden=!opened.length
    $('[data-do=snap]').setAttribute('aria-pressed',String(e?.snap!==false))
    $('[data-do=ripple]').setAttribute('aria-pressed',String(!!e?.ripple))
    const a=e?.from,b=e?.to
    const flag=(t,name)=>t==null?'':`<i class="bound" style="left:${leftEdge+t*scale}px">${name}</i>`
    return (a<b?`<i class="rangeBand" style="left:${leftEdge+a*scale}px;width:${(b-a)*scale}px"></i>`:'')+flag(a,'I')+flag(b,'O')
  }
  function inspector(row){
    if(!row)return
    const ids=picks(),g=closed(row.id),locked=T.state(project,row).locked
    const action=(k,n)=>btn(k,n,'','secondary tight')
    if(ids.length>1){
      props.innerHTML=group(g?.kind==='sequence'?'Compound clip':'Selection',`<p>${ids.length} items · Shift-click to change the selection</p><div class="cutGrid">`+
        (g?action('enter','Open')+action('ungroup','Dissolve'):action('group','Group')+action('compound','Compound'))+
        action('duplicate','Duplicate')+action('delete','Remove')+action('editTools','More tools')+'</div>')
    }else if(['music','pip'].includes(row.type)){
      const options=T.lanes(project).filter(k=>k.startsWith(row.type==='music'?'A':'V')&&k!=='V1')
      props.insertAdjacentHTML('afterbegin',group('Track',`<label class="prop"><span>Move to</span><select data-field="track">${options.map(k=>`<option ${k===T.lane(row)?'selected':''}>${k}</option>`).join('')}</select></label>`+
        '<div class="cutGrid">'+action('editTools','Sync point')+(row.type==='pip'?action('angle',row.off?'Show angle':'Cut away')+
          action('fullAngle','Full frame')+action('inset','Inset'):action('join','Join'))+'</div>'))
    }else if(!row.type){
      const active=[row.reverse?'Reverse':'',row.stabilize?'Stabilize':'',row.freeze!=null?'Hold':''].filter(Boolean)
      props.insertAdjacentHTML('afterbegin','<div class="cutGrid quick">'+action('editTools','Edit tools')+action('join','Join next')+'</div>'+
        (active.length?`<p>${active.join(' · ')} · Use Render preview for full playback.</p>`:''))
    }
    if(locked){
      for(const e of props.querySelectorAll('input,select,button,textarea'))e.disabled=true
      props.insertAdjacentHTML('afterbegin',`<p>${T.lane(row)} is locked. Use the padlock on the track to unlock.</p>`)
    }
  }
  const marked=()=>T.range(project.edit)
  function rangeLabel(){
    const r=marked()
    const fmt=n=>n==null?'—':S.clock(n)
    return fmt(project.edit?.from)+' → '+fmt(project.edit?.to)+(r?'  ·  '+S.clock(r.len):'')
  }
  function tools(){
    const row=current(),src=asset(row?.asset),video=picks().length===1&&src?.type==='video'&&!row.type&&row.freeze==null
    const ids=picks(),g=closed(selected)
    const button=(key,name,ok,on=false)=>`<button data-do="${key}" class="chip ${on?'on':''}" ${ok?'':'disabled'}>${name}</button>`
    const field=(key,name,value,min,max,step=.01)=>`<label>${name}<input type="number" id="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
    const grid=s=>'<div class="cutGrid">'+s+'</div>'
    const audio=row?.type==='music',camera=row?.type==='pip',canSync=ids.length===1&&(audio||camera)
    const ref=S.at(project,time)?.c
    const matching=ids.length===1&&canSync&&src.audio&&asset(ref?.asset)?.audio&&ref.speed===1&&!ref.reverse&&ref.freeze==null
    const sync=canSync?S.clamp(time-row.start+row.offset,0,src.duration):0
    popup(`<div id="cutTools"><div class="row"><h2>Edit tools</h2><div class="spacer"></div><time>${S.clock(time)} · ${ids.length} selected</time>${btn('dismiss','Done','','primary')}</div><div class="toolColumns"><section>`+
      group('Marked range',`<p class="rangeText">${rangeLabel()}</p>`+grid(button('markIn','Set in  [',true)+button('markOut','Set out  ]',true)+
        button('clearRange','Clear',true)+button('extract','Ripple delete',marked()))+'<p>Mark both ends to export a section or remove it across tracks.</p>')+
      group('Selection',grid(button('group','Group',ids.length>1)+button('compound','Compound',ids.length>1)+
        button('enter','Open sequence',g)+button('ungroup','Dissolve',g||opened.length)+button('copyStyle','Copy attributes',row)+
        button('pasteStyle','Paste attributes',clipboard&&row&&clipboard.type===row.type)+button('join','Join next',ids.length===1)+button('duplicate','Duplicate',ids.length))+
        '<p>Shift-click to add clips. Compound joins adjacent V1 clips in an editable sequence.</p>')+
      group('Add a track',grid(button('addVideo','+ Video',true)+button('addAudio','+ Audio',true)+button('adjust','Adjustment',true)+button('leave','Exit sequence',opened.length)))+
      '</section><section>'+
      group('Picture & sound',grid(button('reverse','Reverse',video,!!row?.reverse)+button('stabilize','Stabilize',video,!!row?.stabilize)+
        button('detach','Detach audio',video&&src.audio)+button('angle',row?.off?'Show angle':'Cut away',camera))+
        '<p>Use Render preview for stabilization and reversed sound. Trim detached sound independently for J/L cuts.</p>')+
      group('Freeze frame',grid(field('hold','Hold (s)',2,.1,60,.1)+button('freeze','Insert hold',video)))+
      group('Speed ramp',`<div class="cutGrid three">${field('rateA','From ×',1,.25,4,.05)+field('rateB','To ×',.5,.25,4,.05)+field('steps','Steps',6,2,24,1)}</div>`+
        button('ramp','Create editable steps',video)+'<p>Applies to the whole V1 clip and resets its fades.</p>')+
      group('Sync to playhead',grid(field('syncAt','Source (s)',+sync.toFixed(3),0,src?.duration||0,.001)+button('syncPoint','Align source',canSync))+
        button('matchSound','Auto-sync to V1 audio',matching)+
        '<p>Use a source cue or match sound with V1. Alignment resets the selected layer to its available media.</p>')+
      '</section></div></div>')
  }
  async function matchSound(){
    const x=S.at(project,time),l=current(),source=asset(l?.asset)
    if(picks().length!==1||!x||!source||!['music','pip'].includes(l.type)||x.c.speed!==1||x.c.reverse||x.c.freeze!=null)throw Error('Select an audio or camera layer over a 1× video.')
    if(T.state(project,l).locked)throw Error('Unlock the selected track to sync it.')
    const match=await runMedia('Matching audio to V1',()=>bridge.matchSound(x.c.asset,l.asset))
    const delta=x.start-x.c.in+match.offset
    if(delta>=x.end||delta+source.duration<=x.start)throw Error('The matching sound lies outside this cut.')
    change(()=>{
      T.align(l,Math.max(0,-delta),Math.max(0,delta),source.duration)
      notice('Aligned to V1 · '+Math.round(match.offset*1000)+' ms source difference')
    })
  }
  function action(key,b){
    const row=current(),src=asset(row?.asset),ids=picks(),g=closed(selected)
    if(key==='editTools'){pause();tools();return}
    const num=k=>Number($('#'+k)?.value)
    const hold=num('hold'),from=num('rateA'),to=num('rateB'),steps=num('steps'),sync=num('syncAt')
    if(modal.open)dismiss()
    if(key==='enter'||key==='leave'){
      if(key==='enter'&&g){opened.push(g.id);selected=g.members[0]}
      if(key==='leave')opened.pop()
      selection=[];paint();return
    }
    if(['delete','duplicate','copyStyle'].includes(key)&&!row)return
    if(key==='copyStyle'){
      if(row)clipboard={type:row.type,values:T.attributes(row)}
      return notice('Appearance and sound copied.')
    }
    change(()=>{
      if(!lengthOf()&&!['snap','ripple','track','addVideo','addAudio'].includes(key))throw Error('Add a clip first.')
      const e=()=>T.ensure(project)
      if(key==='track'){
        const {track,state}=b.dataset
        const t=e().tracks[track]??={}
        t[state]=!t[state];return
      }
      if(key==='addVideo'||key==='addAudio'){
        const k=key==='addVideo'?'V':'A'
        const slot=Array.from({length:9},(_,i)=>k+(i+1)).find(k=>!T.lanes(project).includes(k))
        if(!slot)throw Error('All available tracks are in use.')
        e().tracks[slot]={}
        requestAnimationFrame(()=>$('[data-track="'+slot+'"]')?.scrollIntoView({block:'nearest'}))
        return
      }
      if(key==='ripple'||key==='snap'){e()[key]=!e()[key];return}
      if(key==='markIn'||key==='markOut'){
        const pos=S.clamp(Math.round(time*project.fps)/project.fps,0,lengthOf())
        if(key==='markIn'){e().from=pos;if(pos>=e().to)delete e().to}
        else{e().to=pos;if(pos<=e().from)delete e().from}
        return
      }
      if(key==='clearRange'){delete e().from;delete e().to;return}
      if(key==='extract'){time=T.cutRange(project);selected='';selection=[];return}
      if(key==='group'||key==='compound'){
        if(ids.length<2||groups().some(x=>x.members.length===ids.length&&x.members.every(id=>ids.includes(id))))throw Error('Select two or more separate items.')
        e().groups.push({id:S.id(),kind:key==='group'?'group':'sequence',members:ids})
        selection=[];return
      }
      if(key==='ungroup'){
        const id=g?.id||opened.at(-1)
        e().groups=e().groups.filter(x=>x.id!==id)
        selection=[];return
      }
      if(key==='delete'){T.remove(project,ids);selected='';selection=[];return}
      if(key==='duplicate'){selection=T.duplicate(project,ids);selected=selection[0];return}
      if(key==='pasteStyle'){
        if(!clipboard)throw Error('Copy attributes first.')
        for(const c of T.items(project).filter(x=>ids.includes(x.id))){
          if(c.type!==clipboard.type)throw Error('Select items of the same type.')
          if(!c.type)delete c.stabilize
          delete c.motion
          delete c.grade
          delete c.vfx
          Object.assign(c,clipboard.values)
        }
        return
      }
      if(ids.length>1)throw Error('Open the group or select one item before editing.')
      if(key==='cut'||key==='trimIn'||key==='trimOut'){
        const x=S.at(project,time)
        const layer=row?.type&&time>=row.start&&time<row.start+row.len?row:null
        if(key==='cut'){selected=layer?T.splitLayer(project,layer,time).id:S.split(project,time);return}
        const c=layer||x.c,start=layer?layer.start:x.start,end=layer?layer.start+layer.len:x.end
        if(time-start<.04||end-time<.04)throw Error('Place the playhead inside the clip.')
        T.trim(project,c,key==='trimIn'?'in':'out',time-(key==='trimIn'?start:end),asset(c.asset))
        if(key==='trimIn'&&!layer)time=start
        selected=c.id;return
      }
      if(!row)throw Error('Select a clip first.')
      if(key==='join')return T.join(project,row)
      if(key==='detach'){selected=T.detach(project,row);return}
      if(key==='syncPoint')return T.align(row,sync,time,src.duration)
      if(key==='angle'){selected=T.angle(project,row,time);return}
      if(key==='reverse'||key==='stabilize'){
        row[key]=!row[key]
        if(key==='reverse'&&row.reverse){
          const cost=project.clips.reduce((sum,c)=>sum+(c.reverse?T.reverseBytes(c,asset(c.asset)):0),0)
          if(cost>T.reverseBudget)
            throw Error('Reverse needs a shorter source. Split the clip first.')
        }
        return
      }
      if(key==='ramp')return T.ramp(project,row,from,to,steps)
      if(key==='freeze'){
        if(S.at(project,time)?.c!==row)throw Error('Move the playhead into the selected clip.')
        selected=T.freeze(project,time,hold)
      }
    })
  }
  return {reset,choose,picks,closed,blocks,controls,bar,inspector,marked,rangeLabel,matchSound,action}
})()
