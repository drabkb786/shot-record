'use strict'
const preference=(key,allowed,fallback)=>{
  const value=Number(localStorage.getItem(key))
  return allowed.includes(value)?value:fallback
}
const undoLevels=[20,60,120,250,500],intervals=[1,5,15,30,60]
let undoLimit=preference('undo',undoLevels,60),interval=preference('interval',intervals,1)
let editNumber=0,firstEdit=0,lastDraft,drafted=-1
function armDraft(){
  clearTimeout(backupTimer)
  if(!dirty||working||drafted===editNumber)return
  firstEdit||=Date.now()
  const delay=Math.min(interval*1000,Math.max(0,firstEdit+Math.max(5000,interval*1000)-Date.now()))
  backupTimer=setTimeout(async()=>{
    const revision=editNumber
    firstEdit=0
    try{
      const date=await bridge.backup(project,IDs())
      if(revision===editNumber&&dirty){
        drafted=revision
        lastDraft=new Date(date).toLocaleTimeString()
        $('#saveState').title='Recovery copy saved at '+lastDraft+' · Ctrl+S to save this project'
      }
    }catch(e){
      if(revision!==editNumber)return
      $('#saveState').title='Autosave failed'
      notice('Autosave failed. Save a project copy. '+e.message,true)
      backupTimer=setTimeout(armDraft,10000)
    }
  },delay)
}
function markDirty(flag){
  dirty=flag;editNumber++;bridge.dirty(flag)
  $('#saveState').className=flag?'edited':'saved'
  $('#saveState').title=flag?'Unsaved changes':'Saved'
  if(!flag){firstEdit=0;lastDraft=null}
  armDraft()
}
async function save(as=false){
  if(saving)return
  saving=true
  const currentEdit=editNumber
  try{
    if(await bridge.save(project,IDs(),as)){
      if(currentEdit!==editNumber){notice('Earlier revision saved. Save again to include recent changes.');return false}
      markDirty(false);notice(as?'Editing the new copy.':'Project and backup saved. Keep your original media.');return true
    }
  }finally{saving=false}
}
function loadProject(data){
  if(!data)return
  GradePanel.clear()
  beforeName=null;beforeInput=null
  resetPlayers(true);failed.clear();assets=data.items;project=data.project;undos=[];redos=[]
  resetCatalog();prepareMedia(assets)
  Cut.reset();selected='';time=0;tab='Media';autoFit=true;firstEdit=0;lastDraft=null;markDirty(!!data.copy);paint()
  $('#message').hidden=true
  const offline=assets.filter(a=>a.offline).length
  const hidden=project.layers.filter(l=>l.start>=lengthOf()).length+project.markers.filter(t=>t>lengthOf()).length
  const warnings=[]
  if(data.copy)warnings.push('Editing a copy. Save to a new file.')
  if(offline)warnings.push(offline+' offline. Locate originals in Media.')
  if(hidden)warnings.push(hidden+' items outside the timeline. Extend the video to reveal them.')
  if(warnings.length)notice(warnings.join(' '),true)
}
function historyView({rows,damaged},startup=false){
  if(startup&&!rows.length&&!damaged)return
  const options=(items,n,suffix)=>items.map(v=>'<option value="'+v+'" '+(v===n?'selected':'')+'>'+v+suffix+'</option>').join('')
  const tags={pending:'Interrupted save',saved:'Backup',draft:'Autosave',legacy:'Beta draft'}
  const list=rows.map(r=>'<div class="version" data-key="'+r.key+'" data-current="'+r.current+'" data-kind="'+r.kind+'">'+
    '<div><strong>'+escaped(r.name)+'</strong><small>'+tags[r.kind]+' · '+new Date(r.time).toLocaleString()+' · '+r.count+' files'+
    (r.revision?' · '+r.revision:'')+'</small></div>'+btn('rollback','Open copy')+(r.kind==='saved'?'':btn('forget','×','','','Dismiss recovery copy'))+'</div>').join('')
  const tools='<div class="copies">'+btn('saveas','Duplicate','copy')+btn('template','Save template','save')+
    btn('pack','Pack project','folder')+btn('openCopy','Open copy','folder')+'</div>'+
    '<p>Templates link to originals. Pack project copies all media to a new folder for another PC. Open projects and templates with Ctrl+O.</p>'+
    '<div class="preferences"><label>Undo steps <select id="undoLimit">'+options(undoLevels,undoLimit,'')+'</select></label>'+
    '<label>Autosave <select id="interval">'+options(intervals,interval,' s')+'</select></label></div>'
  popup('<section id="history"><h2>'+(startup?'Recover your work':'Projects')+'</h2>'+
    (startup?'<p>Open a recovery copy or keep it for later in Projects.</p>':tools)+
    '<div class="subhead">Versions & recovery'+(startup?'':'<select id="scope"><option value="all">All projects</option><option value="current">This project</option><option value="drafts">Recovery only</option></select>')+'</div>'+
    (damaged?'<p class="missing">'+damaged+' unreadable copies skipped. Original files were kept.</p>':'')+
    '<div id="versions">'+list+'</div><div class="row"><small>'+(lastDraft?'Recovery copy at '+lastDraft:'Restoring creates a new project.')+'</small><div class="spacer"></div>'+
    btn('dismiss',startup?'Later':'Done','','primary')+'</div></section>')
  if(!startup){
    $('#undoLimit').onchange=e=>{
      undoLimit=Number(e.target.value);localStorage.setItem('undo',undoLimit)
      undos=undos.slice(-undoLimit);redos=redos.slice(-undoLimit)
    }
    $('#interval').onchange=e=>{interval=Number(e.target.value);localStorage.setItem('interval',interval);armDraft()}
    $('#scope').onchange=e=>{
      for(const row of document.querySelectorAll('.version')){
        row.hidden=e.target.value==='current'?row.dataset.current!=='true':e.target.value==='drafts'&&row.dataset.kind==='saved'
      }
    }
  }
}
async function projectAction(key,b,a){
  switch(key){
    case 'projects':return historyView(await bridge.history(false))
    case 'pack':case 'template':
      dismiss()
      if(key==='pack'){
        notice('Checking media and creating a portable folder…',true)
        const folder=await bridge.pack(project,IDs())
        if(folder)notice('Portable folder verified · '+folder,true)
        else $('#message').hidden=true
      }else if(await bridge.template(project,IDs()))notice('Template saved. Open it to start a new copy.')
      return
    case 'rollback':case 'forget':{
      const id=b.closest('[data-key]').dataset.key
      if(key==='forget'){
        if(!confirm('Dismiss this recovery copy?'))return
        await bridge.restore(id,true);b.closest('[data-key]').remove()
      }else{
        if(dirty&&!confirm('Leave this project and open the selected version as a separate copy?'))return
        dismiss();loadProject(await bridge.restore(id,false))
      }
      return
    }
    case 'locate':{
      if(modal.open)dismiss()
      const next=await bridge.locate(a.id,project,IDs())
      if(!next)return
      assets[assets.indexOf(a)]=next;prepareMedia([next]);resetPlayers(true);failed.delete(a.id);markDirty(true);paint()
      notice('Reconnected '+next.name+'. Save to remember this location.')
      return
    }
    case 'new':case 'open':case 'openCopy':
      if(modal.open)dismiss()
      if(dirty&&!confirm('Discard unsaved changes to this project?'))return
      if(key==='new'){await bridge.reset();loadProject({items:[],project:S.blank()})}
      else loadProject(await bridge.open(key==='openCopy'))
      return
    case 'save':case 'saveas':
      if(modal.open)dismiss()
      return save(key==='saveas')
  }
}
