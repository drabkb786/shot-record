'use strict'
const Studio = (() => {
  const fx=typeof module!=='undefined'?require('./fx'):Fx
  const grade=typeof module!=='undefined'?require('./grade'):Grade
  const motion=typeof module!=='undefined'?require('./motion'):Motion
  const clamp = (n,a,b) => Math.min(b,Math.max(a,n))
  const val = (n,def,a,b) => Number.isFinite(n) ? clamp(n,a,b) : def
  const pick = (n,set) => set.includes(n) ? n : set[0]
  const color = (n,def) => /^#[a-f0-9]{6}$/i.test(n) ? n : def
  const id = () => crypto.randomUUID()
  const maxMedia=10000
  const rates = [30,24,25,50,60]
  const sizes = [1080,720,1440,2160,480]
  const ratios = ['16:9','9:16','1:1','4:3','4:5','21:9']
  const speed = [1,0.25,0.5,0.75,1.25,1.5,2,3,4]
  const transitions=['Cut','Dissolve','Wipe left','Wipe right','Slide left','Circle',...fx.transitions.map(p=>p.name)]
  const audioFx=['Original','Reduce noise','Speech','Podcast']
  const filters = ['Original','Vivid','Cinema','Noir','Warm','Cool','Vintage']
  const looks = {
    Original:[1,1,1],Vivid:[1.03,1.12,1.38],Cinema:[0.95,1.22,.78],Noir:[1,1.18,0],
    Warm:[1.06,1.04,1.16],Cool:[1,1.07,.88],Vintage:[1.08,.92,.75]
  }
  const blank = () => ({version:1,name:'Untitled project',clips:[],layers:[],markers:[],ratio:'16:9',
    size:1080,fps:30,quality:'High',matte:'#101224',padding:0})
  const span = c => (c.out-c.in)/c.speed
  function overlap(p,c,i){
    if(i===0||!c.transition||c.transition==='Cut')return 0
    const seconds=Math.min(c.blend??.5,span(c)/2,span(p.clips[i-1])/2)
    return seconds>=.12?seconds:0
  }
  const duration = p => p.clips.reduce((s,c,i)=>s+span(c)-overlap(p,c,i),0)
  function sequence(p) {
    let t=0
    return p.clips.map((c,i)=>{
      const blend=overlap(p,c,i),start=t-blend
      t=start+span(c)
      return {c,start,end:t,blend,i}
    })
  }
  function at(p,t) {
    const list=sequence(p)
    return list.findLast(x=>x.start<=t+.000001) || list[0]
  }
  const dimensions = (p,height=p.size) => {
    const [x,y]=p.ratio.split(':').map(Number)
    return x>=y ? [Math.round(height*x/y/2)*2,height] : [height,Math.round(height*y/x/2)*2]
  }
  function clip(a,c={}) {
    if (!a || a.type==='audio') throw Error('A video or image is missing.')
    const held=Number.isFinite(c.freeze)&&a.type==='video'
    const max=held||a.type==='image'?3600:a.duration
    const begin=val(c.in,0,0,Math.max(0,max-.04))
    const spec=fx.byName.get(c.transition)
    const cutFx=spec?fx.clean({...c.cutFx,id:spec.id,seconds:c.blend??c.cutFx?.seconds},'transition'):null
    return {id:c.id||id(),...(cutFx?{cutFx}:{}),...(c.vfx?{vfx:fx.stack(c.vfx)}:{}),...(c.grade?{grade:grade.clean(c.grade)}:{}),...(c.motion?{motion:motion.clean(c.motion)}:{}),asset:a.id,in:begin,out:val(c.out,a.type==='image'?5:max,begin+.04,max),
      transition:pick(c.transition,transitions),blend:cutFx?.seconds??val(c.blend,.5,.15,3),audioFx:pick(c.audioFx,audioFx),
      ...(held?{freeze:clamp(c.freeze,0,Math.max(0,a.duration-.04))}:{}),
      ...(c.reverse&&!held&&a.type==='video'?{reverse:true}:{}),
      ...(c.stabilize&&!held&&a.type==='video'?{stabilize:true}:{}),
      speed:val(c.speed,1,.25,4),volume:val(c.volume,1,0,2),fade:val(c.fade,0,0,4),
      fit:pick(c.fit,['Fit','Fill']),look:pick(c.look,filters),flip:!!c.flip,rotate:pick(c.rotate,[0,90,180,270]),
      zoom:val(c.zoom,1,1,4),fx:val(c.fx,.5,0,1),fy:val(c.fy,.5,0,1),
      light:val(c.light,1,.25,2),contrast:val(c.contrast,1,.25,2),sat:val(c.sat,1,0,2)}
  }
  function layer(type,start,opts={}) {
    if (!['title','caption','music','pip','blur','cover','zoom','adjust'].includes(type)) throw Error('Unsupported layer')
    if(opts.vfx&&type!=='pip')throw Error('Effects require a video or picture.')
    if(opts.grade&&(!grade.supported({type})||type==='adjust'&&grade.spatial(opts.grade)))throw Error('Apply grain and vignette directly to a video or image.')
    if(opts.motion&&!motion.supported({type}))throw Error('Animation is unavailable on this layer.')
    return {id:opts.id||id(),...(opts.vfx?{vfx:fx.stack(opts.vfx)}:{}),...(opts.grade?{grade:grade.clean(opts.grade)}:{}),...(opts.motion?{motion:motion.clean(opts.motion)}:{}),type,start:val(start,0,0,86400),len:val(opts.len,3,.04,86400),
      ...(type==='adjust'?{light:val(opts.light,1,.25,2),contrast:val(opts.contrast,1,.25,2),sat:val(opts.sat,1,0,2)}:{}),
      ...(type==='pip'&&opts.off?{off:true}:{}),
      ...(typeof opts.track==='string'&&(type==='music'?/^A[1-9]$/.test(opts.track):type==='pip'&&/^V[2-9]$/.test(opts.track))?{track:opts.track}:{}),
      asset:['music','pip'].includes(type)?opts.asset:null,offset:val(opts.offset,0,0,86400),
      text:String(opts.text??'Your title').slice(0,640),color:color(opts.color,type==='cover'?'#161728':'#ffffff'),
      x:val(opts.x,type==='pip'?.84:.5,0,1),y:val(opts.y,type==='pip'||type==='caption'?.82:.5,0,1),
      w:val(opts.w,.26,.03,1),h:val(opts.h,.16,.03,1),size:val(opts.size,type==='caption'?5:8,1,24),
      audioFx:pick(opts.audioFx,audioFx),volume:val(opts.volume,type==='music'?.4:0,0,2),fade:val(opts.fade,type==='music'?.35:0,0,4),
      box:opts.box!==false,opacity:val(opts.opacity,1,.1,1),zoom:val(opts.zoom,1.8,1.05,4)}
  }
  function libraryData(raw,assets){
    const valid=new Set(assets.map(a=>a.id))
    const ids=list=>{
      if(!Array.isArray(list)||list.length>maxMedia)throw Error('Invalid library membership.')
      return [...new Set(list.filter(id=>valid.has(id)))]
    }
    const grouped=new Set()
    function groups(rows,single){
      if(!Array.isArray(rows)||rows.length>maxMedia)throw Error('Invalid library groups.')
      const names=new Set()
      return rows.map(g=>{
        if(typeof g?.name!=='string'||!g.name.trim()||g.name.length>1024||names.has(g.name))throw Error('Invalid or duplicate folder or collection.')
        names.add(g.name)
        const members=ids(g.ids)
        if(single)for(const id of members){
          if(grouped.has(id))throw Error('A file can have one project folder.')
          grouped.add(id)
        }
        return {name:g.name,ids:members}
      })
    }
    return {favorites:ids(raw.favorites),folders:groups(raw.folders,true),collections:groups(raw.collections,false)}
  }
  function libraryView(project,assets,view,query,sort){
    const lib=project.library||{favorites:[],folders:[],collections:[]}
    const hashes=new Map(),labels=new Map(),favorites=new Set(lib.favorites)
    for(const a of assets)if(a.sha256)hashes.set(a.sha256,(hashes.get(a.sha256)||0)+1)
    for(const g of [...lib.folders,...lib.collections])for(const id of g.ids){
      if(!labels.has(id))labels.set(id,[])
      labels.get(id).push(g.name)
    }
    const duplicate=a=>hashes.get(a.sha256)>1
    const filters=new Map([['favorites',a=>favorites.has(a.id)],['duplicates',duplicate],['offline',a=>a.offline],
      ['video',a=>a.type==='video'],['image',a=>a.type==='image'],['audio',a=>a.type==='audio'],['allAudio',a=>a.audio],['proxies',a=>a.proxy]])
    const [kind,index]=view.split('-')
    if(kind==='folders'||kind==='collections'){
      const ids=new Set(lib[kind][index]?.ids)
      filters.set(view,a=>ids.has(a.id))
    }
    const terms=query.toLowerCase().split(/\s+/).filter(Boolean)
    const entries=view==='recent'?assets.slice(-30).reverse():assets
    const match=filters.get(view)
    const rows=entries.filter(a=>{
      if(match&&!match(a))return false
      if(!terms.length)return true
      const search=[a.name,a.folder,a.codec,a.audioCodec,a.type,a.format,a.width+'x'+a.height,...(labels.get(a.id)||[])].join(' ').toLowerCase()
      return terms.every(q=>search.includes(q))
    })
    if(sort==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
    else if(sort==='size')rows.sort((a,b)=>(b.bytes||0)-(a.bytes||0))
    else if(sort==='duration')rows.sort((a,b)=>b.duration-a.duration)
    else if(view==='all')rows.sort((a,b)=>Number(!!b.offline)-Number(!!a.offline))
    return {rows,hashes,favorites,displays:assets.filter(duplicate).length}
  }
  function takeTracks(data,screen){
    const roles=new Set(),names=new Set()
    if(data.version!==1||!Array.isArray(data.tracks)||data.tracks.length>5||
      data.tracks[0]?.role!=='screen'||data.tracks[0]?.name!==screen)throw Error('Invalid recording manifest.')
    return data.tracks.map(({role,name,offsetMs})=>{
      if(!['screen','camera','second','pc','mic'].includes(role)||roles.has(role)||names.has(name)||
         typeof name!=='string'||/[\\/:<>"|?*\x00-\x1f]/.test(name)||!name.startsWith('Noway Shot ')||
         !(['mic','pc'].includes(role)?/\.wav$/i:/\.mp4$/i).test(name)||
         !Number.isSafeInteger(offsetMs)||Math.abs(offsetMs)>86400000)throw Error('Invalid recording track.')
      roles.add(role)
      names.add(name)
      return {role,name,offsetMs}
    })
  }
  function appendTake(project,items,tracks){
    const media=t=>items.find(a=>a.name===t.name)
    const screen=media(tracks[0])
    const source=clip(screen)
    if(!project.clips.length&&screen.height>screen.width)project.ratio='9:16'
    project.clips.push(source)
    const start=sequence(project).at(-1).start
    const audio=tracks.filter(t=>t.role==='mic'||t.role==='pc')
    const isolated=audio.length>0&&audio.every(t=>media(t)?.audio&&media(t).duration+Math.min(0,t.offsetMs/1000)>=.04)
    if(isolated)source.volume=0
    for(const t of tracks.slice(1)){
      const a=media(t),music=audio.includes(t)
      if(!a||music&&!isolated||!music&&a.type!=='video')continue
      const delay=Math.max(0,t.offsetMs/1000),offset=Math.max(0,-t.offsetMs/1000)
      const len=Math.min(a.duration-offset,screen.duration-delay)
      if(len<.04)continue
      const options={asset:a.id,len,offset,volume:music?1:0,fade:0}
      if(t.role==='second')Object.assign(options,{x:.22,y:.24,w:.38,h:.25})
      const l=layer(music?'music':'pip',start+delay,options)
      const track=timeline.free(project,l)
      if(track!==timeline.lane(l))l.track=track
      project.layers.push(l)
    }
    return {start,id:source.id}
  }
  function clean(raw,assets) {
    if(raw?.version!==1 || !Array.isArray(raw.clips)||!Array.isArray(raw.layers)||raw.clips.length>200||raw.layers.length>800)
      throw Error('Invalid Studio project or unsupported version.')
    const a=k=>assets.find(item=>item.id===k)
    const p={...blank(),name:String(raw.name||'Untitled project').slice(0,90),fps:pick(raw.fps,rates),
      size:pick(raw.size,sizes),ratio:pick(raw.ratio,ratios),quality:pick(raw.quality,['High','Compact','Master']),
      matte:color(raw.matte,'#101224'),padding:val(raw.padding,0,0,.2)}
    if(raw.library)p.library=libraryData(raw.library,assets)
    p.clips=raw.clips.map(c=>clip(a(c.asset),c))
    p.layers=raw.layers.map(l=>{
      const v=layer(l.type,l.start,l)
      if(v.type==='pip'||v.type==='music'){
        const media=a(l.asset)
        if(!media || (v.type==='music'?!media.audio:media.type==='audio'))throw Error('The layer source is unavailable.')
        if(media.type!=='image'){
          v.offset=clamp(v.offset,0,Math.max(0,media.duration-.04))
          v.len=Math.min(v.len,media.duration-v.offset)
        }
      }
      return v
    })
    if(raw.markers?.length>999)throw Error('A timeline supports up to 999 markers.')
    p.markers=(Array.isArray(raw.markers)?raw.markers:[]).filter(n=>Number.isFinite(n)&&n>=0&&n<=86400).slice(0,999)
    const ids=new Set()
    for(const row of [...p.clips,...p.layers]){
      if(typeof row.id!=='string'||!/^[a-z0-9-]{1,64}$/i.test(row.id)||ids.has(row.id))throw Error('Invalid timeline item')
      ids.add(row.id)
    }
    if(raw.edit||p.clips.some(c=>c.reverse||c.freeze!=null||c.stabilize||!speed.includes(c.speed))||
      p.layers.some(l=>l.track||l.off||l.type==='adjust'))p.edit=timeline.clean(raw.edit||{tracks:{},groups:[]},p)
    if([...p.clips,...p.layers].reduce((n,c)=>n+(c.motion?.keys.length||0),0)>12000)throw Error('Limit the project to 12,000 keyframes.')
    if([...p.clips,...p.layers].reduce((n,c)=>n+(c.grade?.lut?.data.length||0),0)>20*1024*1024)throw Error('Embedded LUTs exceed 20 MiB. Use an adjustment layer for a shared look.')
    if(duration(p)>86400)throw Error('A timeline can be up to 24 hours.')
    return p
  }
  function split(p,t) {
    const part=at(p,t)
    if(!part||t-part.start<.1||part.end-t<.1)throw Error('Move the playhead inside a clip to split it.')
    const c=part.c,pos=c.reverse?c.out-(t-part.start)*c.speed:c.in+(t-part.start)*c.speed
    if(Math.min(pos-c.in,c.out-pos)<.04-1e-7)throw Error('Leave at least 40 ms of source on both sides of the split.')
    const next=sequence(p)[part.i+1]
    if(t-part.start<2*part.blend||part.end-t<2*(next?.blend||0))throw Error('Split farther away from the transition or shorten it first.')
    const right={...c,id:id(),in:pos,transition:'Cut'}
    delete right.cutFx
    if(c.reverse){right.in=c.in;right.out=pos;c.in=pos}
    else c.out=pos
    motion.shift(right,t-part.start)
    timeline.inherit(p,c.id,right.id)
    p.clips.splice(p.clips.indexOf(c)+1,0,right)
    return right.id
  }
  const pad=(n,k=2)=>String(n).padStart(k,'0')
  function clock(t,mode='time') {
    const ms=Math.max(0,Math.round((t||0)*1000)),s=Math.floor(ms/1000)
    const hh=pad(Math.floor(s/3600)),mm=pad(Math.floor(s/60)%60),ss=pad(s%60)
    if(mode==='srt')return hh+':'+mm+':'+ss+','+pad(ms%1000,3)
    return (s>=3600?hh+':':'')+mm+':'+ss+(mode==='short'?'':'.'+pad(Math.floor(ms%1000/10)))
  }
  function parseSrt(text) {
    const time=(h,m,s,f)=>Number(h)*3600+Number(m)*60+Number(s)+Number(('0.'+f))
    const items=[]
    for(const block of text.replace(/\r/g,'').trim().split(/\n\s*\n/)){
      const m=block.match(/(\d+):(\d{2}):(\d{2})[,.](\d+)\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d+)[^\n]*\n([\s\S]+)/)
      if(!m)continue
      const start=time(...m.slice(1,5)),end=time(...m.slice(5,9))
      if(end>start)items.push(layer('caption',start,{text:m[9].trim(),len:end-start}))
    }
    if(!items.length)throw Error('No valid captions were found.')
    return items
  }
  function srt(p){
    return p.layers.filter(l=>l.type==='caption'||l.type==='title').filter(l=>l.start<duration(p)).sort((a,b)=>a.start-b.start)
      .map((l,i)=>`${i+1}\r\n${clock(l.start,'srt')} --> ${clock(Math.min(l.start+l.len,duration(p)),'srt')}\r\n${l.text}\r\n`).join('\r\n')
  }
  const timeline=(typeof module!=='undefined'?require('./timeline'):createTimeline)({motion,id,clamp,duration,at,sequence,layer,span,split})
  return {fx,grade,motion,timeline,takeTracks,appendTake,libraryData,libraryView,maxMedia,id,transitions,audioFx,blank,clip,layer,clean,at,sequence,span,duration,dimensions,split,clock,parseSrt,srt,clamp,rates,sizes,ratios,speed,filters,looks}
})()
if(typeof module!=='undefined')module.exports=Studio
