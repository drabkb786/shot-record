'use strict'
function createTimeline(S){
  const reverseBytes=(c,a)=>{
    const [n,d]=String(a.rate).split('/').map(Number)
    return a.width*a.height*2*Math.ceil((c.out-c.in)*(n/d||60))
  }
  const reverseBudget=768*1024*1024
  const items=p=>[...p.clips,...p.layers]
  const lane=c=>c.track||(!c.type?'V1':c.type==='music'?'A1':c.type==='pip'?'V2':['caption','title'].includes(c.type)?'T':'FX')
  const valid=k=>/^(?:V[1-9]|A[1-9]|FX|T)$/.test(k)
  const state=(p,k)=>p.edit?.tracks[typeof k==='string'?k:lane(k)]||{}
  const ensure=p=>p.edit??={tracks:{},groups:[],snap:true,ripple:false}
  function clean(raw,p){
    const tracks={},groups=[],total=S.duration(p)
    if(!raw.tracks||!Array.isArray(raw.groups)||raw.groups.length>1000)throw Error('Invalid timeline settings.')
    for(const [key,t] of Object.entries(raw.tracks)){
      if(!valid(key))throw Error('Unknown track.')
      tracks[key]={locked:!!t.locked,muted:!!t.muted,hidden:!!t.hidden}
    }
    const ids=new Set(items(p).map(c=>c.id)),order=p.clips.map(c=>c.id)
    for(const g of raw.groups){
      if(!Array.isArray(g.members)||g.members.length>1000||!['group','sequence'].includes(g.kind))throw Error('Invalid group.')
      const members=[...new Set(g.members.filter(x=>ids.has(x)))]
      if(members.length<2)continue
      if(g.kind==='sequence'){
        const indices=members.map(id=>order.indexOf(id))
        if(indices.includes(-1)||Math.max(...indices)-Math.min(...indices)+1!==members.length)
          throw Error('Keep compound clips together. Open or dissolve the sequence to edit its contents.')
        members.sort((a,b)=>order.indexOf(a)-order.indexOf(b))
      }
      const set=new Set(members)
      let same=false
      for(const other of groups){
        const n=other.members.filter(x=>set.has(x)).length
        if(!n)continue
        if(n===members.length&&n===other.members.length)same=true
        else if(n!==Math.min(members.length,other.members.length))throw Error('Select complete groups before nesting.')
      }
      if(same)continue
      if(typeof g.id!=='string'||!/^[a-z0-9-]{1,64}$/i.test(g.id)||ids.has(g.id))throw Error('Invalid group ID.')
      groups.push({id:g.id,kind:g.kind,members})
      ids.add(g.id)
    }
    const edit={tracks,groups,snap:raw.snap!==false,ripple:!!raw.ripple}
    if(Number.isFinite(raw.from)&&total)edit.from=S.clamp(raw.from,0,total)
    if(Number.isFinite(raw.to)&&total)edit.to=S.clamp(raw.to,0,total)
    if(raw.only){
      if(!range(edit))throw Error('Mark a valid export range first.')
      edit.only=true
    }
    return edit
  }
  function range(e){
    return e&&e.to-e.from>=.04?{start:e.from,end:e.to,len:e.to-e.from}:null
  }
  function checkLocks(old,p){
    for(const [key,t] of Object.entries(old.edit?.tracks||{})){
      if(!t.locked)continue
      const snapshot=doc=>JSON.stringify(items(doc).filter(c=>lane(c)===key))
      if(snapshot(old)!==snapshot(p))throw Error(key+' is locked. Unlock it before editing.')
    }
  }
  function free(p,c){
    const video=c.type==='pip'
    for(let i=video?2:1;i<=9;i++){
      const k=(video?'V':'A')+i
      if(!state(p,k).locked&&!p.layers.some(l=>l!==c&&lane(l)===k&&l.start<c.start+c.len&&l.start+l.len>c.start))return k
    }
    return lane(c)
  }
  function lanes(p){
    const all=new Set(['T','V2','V1','A1','FX',...Object.keys(p.edit?.tracks||{}),...p.layers.map(lane)])
    return ['T',...[...all].filter(k=>k[0]==='V').sort().reverse(),...[...all].filter(k=>k[0]==='A').sort(),'FX']
  }
  function program(p){
    const rank=l=>l.type==='adjust'?30:lane(l)==='T'?20:lane(l)==='FX'?10:Number(lane(l)[1])
    const rows=p.edit?p.layers.slice().sort((a,b)=>rank(a)-rank(b)):p.layers
    return rows.flatMap(l=>{
      const t=state(p,l)
      if(t.hidden&&l.type!=='pip'&&l.type!=='music')return []
      return t.muted||t.hidden||l.off?[{...l,volume:t.muted?0:l.volume,opacity:t.hidden||l.off?0:l.opacity}]:[l]
    })
  }
  function snap(p,pos,threshold,omit=[],playhead){
    if(p.edit?.snap===false)return pos
    const points=[0,playhead,p.edit?.from,p.edit?.to,...p.markers]
    for(const x of S.sequence(p))if(!omit.includes(x.c.id))points.push(x.start,x.end)
    for(const l of p.layers)if(!omit.includes(l.id))points.push(l.start,l.start+l.len)
    let best=pos
    for(const x of points)if(Math.abs(x-pos)<=threshold){best=x;threshold=Math.abs(x-pos)}
    return best
  }
  function inherit(p,original,newId){
    for(const g of p.edit?.groups||[])if(g.members.includes(original))g.members.push(newId)
  }
  function splitLayer(p,l,t){
    const d=t-l.start
    if(d<.04||l.len-d<.04)throw Error('Place the playhead inside the layer.')
    const next={...l,id:S.id(),start:t,len:l.len-d,offset:l.offset+(l.asset?d:0)}
    S.motion.shift(next,d)
    l.len=d
    p.layers.splice(p.layers.indexOf(l)+1,0,next)
    inherit(p,l.id,next.id)
    return next
  }
  function ripple(p,start,end,insert=0){
    const delta=start-end+insert
    if(Math.abs(delta)<1e-7)return
    const shift=x=>x<=start?x:x>=end?x+delta:start
    p.layers=p.layers.flatMap(l=>{
      const last=l.start+l.len
      if(last<=start+1e-7)return [l]
      if(l.start>=end-1e-7){l.start+=delta;return [l]}
      const left=start-l.start,right=last-end
      const out=[]
      if(right>=.04-1e-7){
        const next={...l,start:start+insert,len:right,offset:l.offset+(l.asset?end-l.start:0)}
        S.motion.shift(next,end-l.start)
        if(left>=.04-1e-7){next.id=S.id();inherit(p,l.id,next.id)}
        out.push(next)
      }
      if(left>=.04-1e-7){l.len=left;out.unshift(l)}
      return out
    })
    p.markers=p.markers.filter(t=>t<start||t>=end).map(t=>t>=end?t+delta:t)
    if(p.edit)for(const key of ['from','to'])if(Number.isFinite(p.edit[key]))p.edit[key]=shift(p.edit[key])
  }
  function cutRange(p){
    const r=range(p.edit)
    if(!r)throw Error('Mark the start and end first.')
    const {start,end,len}=r,old=S.duration(p)
    const trim=t=>{
      const x=S.at(p,t)
      if(!x||Math.abs(x.start-t)<1e-6||Math.abs(x.end-t)<1e-6)return
      S.split(p,t)
    }
    trim(end);trim(start)
    p.clips=S.sequence(p).filter(x=>x.end<=start+1e-6||x.start>=end-1e-6).map(x=>x.c)
    if(Math.abs(old-S.duration(p)-len)>.00001)throw Error('Remove transitions at the edit points first.')
    ripple(p,start,end)
    delete p.edit.from;delete p.edit.to
    return start
  }
  function remove(p,ids){
    p.layers=p.layers.filter(l=>!ids.includes(l.id))
    for(const x of S.sequence(p).reverse()){
      if(!ids.includes(x.c.id))continue
      const old=S.duration(p)
      p.clips.splice(x.i,1)
      if(p.edit?.ripple)ripple(p,x.start,x.start+old-S.duration(p))
    }
  }
  function duplicate(p,ids){
    const selected=items(p).filter(c=>ids.includes(c.id))
    if(!selected.length)throw Error('Select a clip or layer.')
    const map=new Map(selected.map(c=>[c.id,S.id()]))
    const parts=S.sequence(p).filter(x=>map.has(x.c.id))
    const spans=parts.concat(selected.filter(c=>c.type).map(c=>({start:c.start,end:c.start+c.len})))
    const start=Math.min(...spans.map(x=>x.start)),end=Math.max(...spans.map(x=>x.end))
    const old=S.duration(p)
    if(parts.length){
      const dest=parts.at(-1)
      p.clips.splice(dest.i+1,0,...parts.map(({c})=>({...c,id:map.get(c.id)})))
      if(p.edit?.ripple)ripple(p,dest.end,dest.end,S.duration(p)-old)
    }
    for(const l of selected.filter(c=>c.type)){
      const copy={...l,id:map.get(l.id),start:l.start+Math.min(end-start,Math.max(0,S.duration(p)-end))}
      if(copy.start===l.start&&['music','pip'].includes(l.type))copy.track=free(p,copy)
      p.layers.push(copy)
    }
    for(const g of [...p.edit?.groups||[]]){
      if(g.members.every(x=>map.has(x)))p.edit.groups.push({...g,id:S.id(),members:g.members.map(x=>map.get(x))})
      else for(const x of [...g.members])if(map.has(x))g.members.push(map.get(x))
    }
    return [...map.values()]
  }
  function attributes(c){
    const skip=['id','in','out','start','len','offset','asset','text','track','type','transition','blend','cutFx','speed','reverse','freeze','off']
    return Object.fromEntries(Object.entries(c).filter(([k])=>!skip.includes(k)))
  }
  function join(p,c){
    const next=c.type?p.layers.find(l=>l!==c&&lane(l)===lane(c)&&Math.abs(l.start-c.start-c.len)<1e-6):p.clips[p.clips.indexOf(c)+1]
    let right=next
    if(c.motion&&next?.motion||c.vfx&&next?.vfx){
      right=S.motion.shift({...next},-(c.type?c.len:S.span(c)))
      if(right.motion)right.motion=S.motion.clean(right.motion)
    }
    const matches=next&&next.type===c.type&&next.asset===c.asset&&next.text===c.text&&next.speed===c.speed&&next.off===c.off&&
      next.reverse===c.reverse&&next.freeze===c.freeze&&JSON.stringify(attributes(c))===JSON.stringify(attributes(right))
    if(!matches||(c.type?c.asset&&Math.abs(next.offset-c.offset-c.len)>1e-6:
      next.transition!=='Cut'||Math.abs(c.reverse?c.in-next.out:next.in-c.out)>1e-6))
      throw Error('Join needs matching adjacent pieces of one source. Use Compound for different clips.')
    if(c.type){c.len+=next.len;p.layers.splice(p.layers.indexOf(next),1)}
    else{
      if(c.reverse)c.in=next.in
      else c.out=next.out
      p.clips.splice(p.clips.indexOf(next),1)
    }
  }
  function trim(p,c,edge,delta,a){
    if(c.type){
      if(edge==='in'){
        const d=S.clamp(delta,Math.max(-c.start,c.asset?-c.offset:-c.start),c.len-.04)
        S.motion.shift(c,d)
        c.start+=d;c.len-=d
        if(c.asset)c.offset+=d
      }else c.len=S.clamp(c.len+delta,.04,a&&a.type!=='image'?a.duration-c.offset:86400)
      return
    }
    const x=S.sequence(p).find(x=>x.c===c),before=S.duration(p)
    const max=c.freeze!=null||a.type==='image'?3600:a.duration
    if((edge==='in')!==!!c.reverse)c.in=S.clamp(c.in+delta*c.speed*(c.reverse?-1:1),0,c.out-.04)
    else c.out=S.clamp(c.out+delta*c.speed*(c.reverse?-1:1),c.in+.04,max)
    if(edge==='in')S.motion.shift(c,x.end-x.start-S.span(c))
    if(p.edit?.ripple){
      const diff=S.duration(p)-before
      const start=edge==='in'?x.start:x.end+Math.min(0,diff)
      ripple(p,start,start-Math.min(0,diff),Math.max(0,diff))
    }
  }
  function retime(p,c,fn){
    const before=S.duration(p),x=S.sequence(p).find(x=>x.c===c)
    fn()
    if(p.edit?.ripple&&x){
      const d=S.duration(p)-before
      ripple(p,x.end+Math.min(0,d),x.end,Math.max(0,d))
    }
  }
  function freeze(p,t,len){
    const x=S.at(p,t),c=x?.c
    if(!c||c.freeze!=null||!Number.isFinite(len)||len<.1||len>60)throw Error('Choose a frame and a hold of 0.1 to 60 seconds.')
    const pos=c.reverse?c.out-(t-x.start)*c.speed:c.in+(t-x.start)*c.speed
    S.split(p,t)
    const still={...c,id:S.id(),in:0,out:len,freeze:pos,volume:0,fade:0,speed:1,transition:'Cut'}
    delete still.cutFx
    if(still.vfx)S.motion.shift(still,t-x.start)
    if(still.motion)still.motion={...still.motion,keys:[S.motion.key(0,S.motion.sample(c.motion,t-x.start))]}
    delete still.reverse;delete still.stabilize
    p.clips.splice(x.i+1,0,still)
    inherit(p,c.id,still.id)
    if(p.edit?.ripple)ripple(p,t,t,len)
    return still.id
  }
  function ramp(p,c,from,to,count){
    if(c.type||c.freeze!=null||!Number.isInteger(count)||count<2||count>24||![from,to].every(v=>Number.isFinite(v)&&v>=.25&&v<=4))
      throw Error('Choose 2–24 steps between 0.25× and 4× on a video.')
    const d=(c.out-c.in)/count
    if(d<.1*Math.max(1,from,to))throw Error('Use fewer steps or a longer source.')
    retime(p,c,()=>{
      const rows=Array.from({length:count},(_,i)=>{
        const j=c.reverse?count-1-i:i
        const x={...c,in:c.in+j*d,out:c.in+(j+1)*d,speed:+(from+(to-from)*i/(count-1)).toFixed(4),fade:0}
        S.motion.shift(x,i*d/c.speed,c.speed/x.speed)
        if(i){x.id=S.id();x.transition='Cut';delete x.cutFx;inherit(p,c.id,x.id)}
        return x
      })
      p.clips.splice(p.clips.indexOf(c),1,...rows)
    })
  }
  function detach(p,c){
    if(c.type||c.speed!==1||c.reverse||c.freeze!=null)throw Error('Detach from a forward 1× clip before retiming.')
    const x=S.sequence(p).find(x=>x.c===c)
    const audio=S.layer('music',x.start,{asset:c.asset,volume:c.volume||1,offset:c.in,len:S.span(c),fade:c.fade,audioFx:c.audioFx})
    audio.track=free(p,audio)
    c.volume=0;p.layers.push(audio)
    return audio.id
  }
  function align(l,source,target,duration){
    if(!['music','pip'].includes(l.type)||!Number.isFinite(source)||source<0||source>=duration||!Number.isFinite(target)||target<0)
      throw Error('Enter the sync point in source seconds.')
    const delta=target-source
    l.start=Math.max(0,delta);l.offset=Math.max(0,-delta)
    l.len=duration-l.offset
    if(l.len<.04)throw Error('No source left after alignment.')
  }
  function angle(p,c,t){
    if(c.type!=='pip'||t<c.start||t>=c.start+c.len)throw Error('Select the camera at the playhead.')
    const next=t-c.start<1e-6?c:splitLayer(p,c,t)
    Object.assign(next,{w:1,x:.5,y:.5,opacity:1,off:!c.off,volume:0})
    return next.id
  }
  return {reverseBudget,reverseBytes,items,lane,lanes,state,ensure,clean,range,checkLocks,free,program,snap,inherit,splitLayer,ripple,cutRange,
    remove,duplicate,attributes,join,trim,retime,freeze,ramp,detach,align,angle}
}
if(typeof module!=='undefined')module.exports=createTimeline
