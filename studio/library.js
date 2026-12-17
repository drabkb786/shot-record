'use strict'
const catalog={view:'all',sort:'added',query:'',page:0}
let useProxies=localStorage.getItem('proxyPlayback')!=='off'
let autoProxies=localStorage.getItem('autoProxies')!=='off'
let refreshTimer,mediaBusy=false
const pending=s=>s==='queued'||s==='running'
const emptyGroups=()=>({favorites:[],folders:[],collections:[]})
const bytes=n=>!Number.isFinite(n)?'Unknown':n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
const catalogView=()=>S.libraryView(project,assets,catalog.view,catalog.query,catalog.sort)
function proxyLabel(){
  const ready=assets.filter(a=>a.proxy).length
  const b=$('#proxyMode')
  b.textContent=useProxies?'Proxy · '+ready:'Original'
  b.classList.toggle('enabled',useProxies&&ready>0)
  b.title=useProxies?'Use available proxies in live preview. Click for originals.':'Use proxies when available'
}
function resetCatalog(){
  Object.assign(catalog,{view:'all',query:'',page:0})
  proxyLabel()
}
function prepareMedia(items){
  const ids=items.filter(a=>!a.offline).map(a=>a.id)
  if(ids.length)bridge.prepare(ids,autoProxies).catch(e=>notice(e.message,true))
}
function refreshLibrary(){
  if(refreshTimer)return
  refreshTimer=setTimeout(()=>{
    refreshTimer=0
    proxyLabel()
    if(tab==='Media')refreshResults()
    else if(tab==='Audio')renderBin()
    if($('#jobList'))$('#jobList').innerHTML=jobList()
    const detail=$('#sourceState')
    if(detail&&asset(detail.dataset.id))detail.innerHTML=sourceState(asset(detail.dataset.id))
    if(!playing&&!dragKey)timeline()
    drawSoon()
  },170)
}
function updateMedia({ids,kind,status,hash,...detail}){
  for(const id of ids){
    const a=asset(id)
    if(!a||a.sha256!==hash||a.offline)continue
    const jobs=a.jobs??={}
    jobs[kind]={status,progress:detail.progress,error:detail.error,cached:detail.cached}
    if(status!=='ready')continue
    if(kind==='thumb')a.thumb='noway://thumb/'+id+'?v='+hash
    if(kind==='wave')a.wave=detail.wave
    if(kind==='proxy'){
      a.proxy='noway://proxy/'+id+'?v='+hash
      a.proxySize=detail.width+' × '+detail.height
    }
  }
  refreshLibrary()
}
function libraryStatus(){
  let busy=0,failedCount=0
  for(const a of assets)for(const j of Object.values(a.jobs||{})){
    if(pending(j.status))busy++
    if(j.status==='failed')failedCount++
  }
  return [busy?busy+' jobs':'',failedCount?failedCount+' failed':''].filter(Boolean).join(' · ')
}
function libraryCard(a,view){
  const name=escaped(a.name),favorite=view.favorites.has(a.id)
  const star=btn('favorite',favorite?'★':'☆','',favorite?'star picked':'star',favorite?'Remove from favorites':'Add to favorites')
  const badge=a.proxy?'Proxy':pending(a.jobs?.proxy?.status)?(a.jobs.proxy.progress||0)+'%':view.hashes.get(a.sha256)>1?'Duplicate':''
  const art=a.offline?'Offline':a.thumb?`<img src="${a.thumb}" draggable="false" loading="lazy" alt="">`:icon(a.type==='audio'?'music':a.type==='image'?'media':'movie')
  const actions=a.offline?btn('locate','Locate','','add'):a.type==='audio'?btn('addMusic','Add audio','','add'):btn('addPip','Overlay','','add')+(a.audio?btn('addMusic','Audio','','add'):'')
  return `<div class="asset ${a.offline?'missing':''}" data-asset="${a.id}" draggable="${!a.offline}" title="${name}">
    <div class="pic">${art}${a.offline?'':btn('addMedia','','plus','','Add to timeline')}${star}
    ${badge?'<b>'+badge+'</b>':''}<small>${a.type==='image'?'Image':S.clock(a.duration,'short')}</small></div>
    <button class="file" data-do="source" title="Details and organization · ${name}">${name}</button>
    <div class="row">${actions}<div class="spacer"></div>${btn('source','•••','','add','Details, collections and conversion')}</div></div>`
}
function selectList(id,values,value,label){
  return `<select id="${id}" aria-label="${label}">${values.map(([k,v])=>`<option value="${escaped(k)}" ${String(k)===String(value)?'selected':''}>${escaped(v)}</option>`).join('')}</select>`
}
function results(view){
  const {rows}=view
  const pages=Math.max(1,Math.ceil(rows.length/60))
  catalog.page=Math.min(catalog.page,pages-1)
  const cards=rows.slice(catalog.page*60,catalog.page*60+60).map(a=>libraryCard(a,view)).join('')
  const progress=libraryStatus()
  const count=rows.length===assets.length?rows.length:rows.length+' / '+assets.length
  const pager=pages>1?`<div class="pageBar">${btn('prevPage','','back','','Previous page')}${catalog.page+1} / ${pages}${btn('nextPage','','next','','Next page')}</div>`:''
  return `<div class="subhead"><small>${count} ${assets.length===1?'file':'files'}</small>${progress?btn('library',progress,'','jobCount'):view.displays?btn('duplicates',view.displays+' in duplicates','','jobCount'):''}</div>
    ${cards?'<div class="binItems">'+cards+'</div>':assets.length?'<div class="empty">No matching media<br>'+btn('resetFilter','Clear filters')+'</div>':'<div class="empty">'+icon('media')+'<br>Drop video, images or audio<br>or import a folder.</div>'}${pager}`
}
function refreshResults(){
  if($('#results'))$('#results').innerHTML=results(catalogView())
}
function libraryPane(){
  const lib=project.library||emptyGroups()
  const views=[['all','All media'],['favorites','Favorites'],['recent','Recent imports'],['duplicates','Duplicates'],['offline','Offline'],['proxies','Proxy ready'],['video','Video'],['image','Images'],['audio','Audio'],['allAudio','All with sound']]
  for(const k of ['folders','collections'])lib[k].forEach((g,i)=>views.push([k+'-'+i,(k==='folders'?'Folder · ':'Collection · ')+g.name]))
  if(!views.some(([v])=>v===catalog.view))catalog.view='all'
  const sorts=[['added','Added'],['name','Name'],['size','Size'],['duration','Length']]
  const offline=assets.filter(a=>a.offline).length
  return `<div class="catalogTools">${btn('import','Import','plus','secondary','Import media')+btn('folder','','folder','secondary','Import folder and subfolders')+btn('library','Library','sliders','secondary','Library tools and background jobs')}</div>
    ${offline?btn('relink','Relink '+offline+' offline','','secondary wide missing'):''}
    <input id="mediaQuery" type="search" placeholder="Search media, codec, folder…" aria-label="Search project media" value="${escaped(catalog.query)}">
    <div class="catalogSort">${selectList('mediaView',views,catalog.view,'Show media')+selectList('mediaSort',sorts,catalog.sort,'Sort media')}</div>
    <div id="results">${results(catalogView())}</div>
    <div style="margin-top:15px">${option('classic','Recorder & classic editor','Open a .nowayshot project, recover a take or run batch exports.','movie')}</div>`
}
function bindLibrary(){
  $('#mediaQuery').oninput=e=>{catalog.query=e.target.value;catalog.page=0;refreshResults()}
  $('#mediaView').onchange=e=>{catalog.view=e.target.value;catalog.page=0;refreshResults()}
  $('#mediaSort').onchange=e=>{catalog.sort=e.target.value;catalog.page=0;refreshResults()}
}
function jobList(){
  const list=[]
  let count=0
  for(const a of assets){
    for(const [kind,j] of Object.entries(a.jobs||{})){
      if(!pending(j.status)&&j.status!=='failed')continue
      count++
      if(list.length>=12)continue
      const more=j.error?escaped(j.error):j.progress?j.progress+'%':j.status
      list.push(`<div class="mediaJob" data-asset="${a.id}"><span>${escaped(a.name)}<small>${kind==='wave'?'Waveform':kind==='thumb'?'Thumbnail':'Proxy'} · ${more}</small></span>${j.status==='failed'?btn('retryJob','Retry'):kind==='proxy'?btn('stopProxy','Cancel'):''}</div>`)
    }
  }
  return count?list.join('')+(count>12?'<small>+'+(count-12)+' more</small>':''):'<small>All background jobs finished.</small>'
}
function sourceState(a){
  if(a.offline)return '<p class="missing">Offline · '+escaped(a.reason)+'</p>'+btn('locate','Locate original')
  if(a.type!=='video')return ''
  const state=a.jobs?.proxy
  if(a.proxy)return '<p class="proxyReady">Proxy ready · '+escaped(a.proxySize)+(state?.cached?' · cached':'')+'</p>'
  if(pending(state?.status))return btn('stopProxy','Cancel proxy · '+(state.progress||0)+'%')
  return btn('makeProxy','Build proxy')+(state?.error?'<p>'+escaped(state.error)+'</p>':'')
}
function groupPicker(key,names,selected){
  return selectList(key,names.map((v,i)=>[i,v]),selected,key)
}
function sourceDialog(a){
  pause()
  const lib=project.library||emptyGroups()
  const folders=['Unfiled',...lib.folders.map(g=>g.name)]
  const folder=lib.folders.findIndex(g=>g.ids.includes(a.id))+1
  const collections=lib.collections.map((g,i)=>`<label><input type="checkbox" value="${i}" ${g.ids.includes(a.id)?'checked':''}>${escaped(g.name)}</label>`).join('')
  const facts=[['Source folder',a.folder],['File size',bytes(a.bytes)],['Type',a.type],['Duration',a.type!=='image'&&S.clock(a.duration)],
    ['Picture',a.width&&a.width+' × '+a.height],['Rotation',a.rotation&&a.rotation+'°'],['Codec',a.codec],['Frame rate',a.type==='video'&&a.rate],
    ['Time base',a.timeBase],['Pixel format',a.pixelFormat],['Sound',a.audio&&[a.audioCodec,a.sampleRate&&a.sampleRate+' Hz',a.channels&&a.channels+' ch'].filter(Boolean).join(' · ')],
    ['Bitrate',a.bitrate&&Math.round(a.bitrate/1000)+' kb/s'],['Audio time base',a.audioBase]]
  const controls=a.offline?'':selectList('format',a.formats.map(v=>[v,v==='jpg'||v==='png'?v.toUpperCase()+(a.type==='video'?' · first frame':''):v.toUpperCase()]),a.formats[0],'Convert to')+btn('convert','Convert copy')+btn('showSource','Show file','folder')
  const same=assets.filter(other=>other.id!==a.id&&a.sha256&&other.sha256===a.sha256)
  popup(`<section id="mediaDetail" data-asset="${a.id}">
    <h2>${escaped(a.name)}</h2>
    ${same.length?'<p class="missing">Identical content · '+same.slice(0,4).map(v=>escaped(v.name)).join(', ')+'</p>':''}
    <div class="facts">${facts.filter(([,v])=>v).map(([k,v])=>'<span>'+k+'</span><strong>'+escaped(v)+'</strong>').join('')}</div>
    ${a.sha256?'<small class="fingerprint">SHA-256 · '+escaped(a.sha256)+'</small>':''}
    <div id="sourceState" data-id="${a.id}">${sourceState(a)}</div>
    <div class="catalogTools">${controls}</div>
    ${group('Project folder',groupPicker('sourceFolder',folders,folder)+'<input id="newFolder" maxlength="80" placeholder="Or create a folder">')}
    ${group('Collections','<div id="memberships">'+collections+'</div><input id="newCollection" maxlength="80" placeholder="New collection">')}
    <div class="row">${btn('removeAsset','Remove from bin','','bad')}<div class="spacer"></div>${btn('dismiss','Close')+btn('fileAsset','Apply','','primary')}</div>
  </section>`)
}
function assignGroup(lib,kind,name,ids){
  if(kind==='folders'){
    const moving=new Set(ids)
    for(const g of lib.folders)g.ids=g.ids.filter(id=>!moving.has(id))
  }
  if(!name)return
  let group=lib[kind].find(g=>g.name===name)
  if(!group){group={name,ids:[]};lib[kind].push(group)}
  group.ids=[...new Set([...group.ids,...ids])]
}
function fileAsset(a){
  const index=Number($('#sourceFolder').value)-1
  const name=$('#newFolder').value.trim()||project.library?.folders[index]?.name
  const collection=$('#newCollection').value.trim()
  const checks=[...$('#memberships').querySelectorAll('input')].map(el=>el.checked)
  dismiss()
  change(()=>{
    const lib=project.library??=emptyGroups()
    assignGroup(lib,'folders',name,[a.id])
    lib.collections.forEach((g,i)=>{
      g.ids=g.ids.filter(id=>id!==a.id)
      if(checks[i])g.ids.push(a.id)
    })
    if(collection)assignGroup(lib,'collections',collection,[a.id])
  })
}
async function toolsDialog(){
  pause()
  const stats=await bridge.mediaStats()
  const view=catalogView()
  const videos=view.rows.filter(a=>!a.offline&&a.type==='video')
  const [key,index]=catalog.view.split('-')
  const currentGroup=project.library?.[key]?.[index]
  popup(`<section id="mediaTools"><h2>Media library</h2>
    <div class="catalogTools">${btn('folder','Import folder','folder')+btn('relink','Relink folder')+btn('sequences','Image sequence')}</div>
    ${group('Organize '+view.rows.length+' matching '+(view.rows.length===1?'file':'files'),
      '<div class="catalogTools">'+selectList('groupKind',[['collections','Collection'],['folders','Folder']],'collections','Group type')+
      '<input id="groupName" placeholder="New or existing name" maxlength="80">'+btn('fileAll','Add files')+'</div>'+
      (currentGroup?'<div class="catalogTools"><input id="renameTo" value="'+escaped(currentGroup.name)+'" maxlength="1024">'+btn('renameGroup','Rename')+btn('deleteGroup','Delete group')+'</div>':''))}
    ${group('Proxy editing',
      '<label><input type="checkbox" id="autoProxy" '+(autoProxies?'checked':'')+'> Auto-build for large or less compatible video on import and open</label>'+
      '<p>Live playback uses small H.264 copies when available. Export always checks the originals.</p>'+
      '<div class="catalogTools">'+btn('batchProxy','Build for '+videos.length+(videos.length===1?' video':' videos'))+btn('cancelProxies','Cancel proxies')+btn('clearCache','Clear cache · '+bytes(stats.bytes))+'</div>')}
    <h3>Background jobs</h3><div id="jobList">${jobList()}</div>
    <div class="row">${btn('dismiss','Done','','primary')}</div></section>`)
  $('#autoProxy').onchange=e=>{
    autoProxies=e.target.checked
    localStorage.setItem('autoProxies',autoProxies?'on':'off')
    if(autoProxies)prepareMedia(assets)
  }
}
function organize(key){
  const [kind,index]=catalog.view.split('-')
  const name=(key==='fileAll'?$('#groupName'):$('#renameTo')).value.trim()
  const type=$('#groupKind').value,ids=catalogView().rows.map(a=>a.id)
  if(!name&&key!=='deleteGroup'){(key==='fileAll'?$('#groupName'):$('#renameTo')).focus();return}
  if(key==='deleteGroup'&&!confirm('Remove this group? All media stays in the project.'))return
  dismiss()
  change(()=>{
    const lib=project.library??=emptyGroups()
    if(key==='fileAll')assignGroup(lib,type,name,ids)
    else if(key==='deleteGroup'){lib[kind].splice(+index,1);catalog.view='all'}
    else lib[kind][index].name=name
  })
}
async function runMedia(message,fn){
  mediaBusy=true
  popup(`<h2>${message}</h2><p id="mediaStatus">Preparing…</p><progress max="100" value="0"></progress><div class="row">${btn('cancel','Cancel')}</div>`)
  try{return await fn()}
  finally{mediaBusy=false;dismiss()}
}
async function libraryAction(key,a){
  switch(key){
    case 'allAudio':
      resetCatalog();catalog.view='allAudio';tab='Media';renderBin();bin.scrollTop=0;return
    case 'source':return sourceDialog(a)
    case 'library':return toolsDialog()
    case 'favorite':return change(()=>{
      const lib=project.library??=emptyGroups()
      if(lib.favorites.includes(a.id))lib.favorites=lib.favorites.filter(id=>id!==a.id)
      else lib.favorites.push(a.id)
    })
    case 'fileAsset':return fileAsset(a)
    case 'fileAll':case 'renameGroup':case 'deleteGroup':return organize(key)
    case 'resetFilter':case 'duplicates':resetCatalog();if(key==='duplicates')catalog.view='duplicates';return renderBin()
    case 'prevPage':case 'nextPage':
      catalog.page=Math.max(0,catalog.page+(key==='nextPage'?1:-1));refreshResults();bin.scrollTop=0;return
    case 'toggleProxy':
      useProxies=!useProxies
      localStorage.setItem('proxyPlayback',useProxies?'on':'off')
      resetPlayers(true);proxyLabel();drawSoon();return
    case 'showSource':return bridge.revealSource(a.id)
    case 'makeProxy':case 'stopProxy':return bridge.proxy([a.id],key==='makeProxy'?'build':'cancel')
    case 'retryJob':
      prepareMedia([a])
      if(a.jobs?.proxy?.status==='failed')await bridge.proxy([a.id],'build')
      return
    case 'batchProxy':return bridge.proxy(catalogView().rows.filter(a=>!a.offline&&a.type==='video').map(a=>a.id),'build')
    case 'cancelProxies':return bridge.proxy(assets.filter(a=>pending(a.jobs?.proxy?.status)).map(a=>a.id),'cancel')
    case 'clearCache':
      if(!confirm('Delete cached proxies, thumbnails and waveforms? Original media will stay intact.'))return
      dismiss();resetPlayers(true)
      await bridge.clearMedia()
      for(const item of assets){delete item.jobs;delete item.proxy;delete item.thumb;delete item.wave}
      await bridge.prepare(IDs(),false);proxyLabel();paint();return
    case 'folder':{
      const result=await runMedia('Import folder',()=>bridge.folder())
      if(result)appendAssets(result,false,true)
      return
    }
    case 'relink':{
      const result=await runMedia('Find original files',()=>bridge.relink(project,IDs()))
      if(!result)return
      if(result.items.length){
        const changes=new Map(result.items.map(v=>[v.id,v]))
        assets=assets.map(a=>changes.get(a.id)||a)
        resetPlayers(true);failed.clear();prepareMedia(result.items);markDirty(true);paint()
      }
      notice('Reconnected '+result.items.length+' · '+result.missing+' offline · '+result.failed+' unreadable. Save to keep changes.',true)
      return
    }
    case 'sequences':
      return popup('<h2>Image sequence</h2><p>Select one numbered series without gaps, such as frame001.png to frame120.png. Save a new H.264 MP4 and add it to Media.</p><label>Frames per second<input id="sequenceFps" type="number" min="1" max="60" value="'+project.fps+'"></label><div class="row">'+btn('dismiss','Cancel')+btn('sequence','Choose images','','primary')+'</div>')
    case 'sequence':case 'convert':{
      const fps=Number($('#sequenceFps')?.value),format=$('#format')?.value
      const data=await runMedia('Create media',()=>bridge.convert(a?.id,format,fps))
      if(data){appendAssets(data,false,true);notice('Added '+data.items[0].name+' to Media.')}
      return
    }
  }
}
