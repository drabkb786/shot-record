'use strict'
const assert=require('node:assert/strict')
const S=require('../../studio/model')
const D=require('../../studio/document')
const {randomUUID}=require('node:crypto')
const path=require('node:path')
const tracks=['screen','mic','camera','pc','second'].map((role,i)=>({
  name:'Noway Shot '+role+(['mic','pc'].includes(role)?'.wav':'.mp4'),role,offsetMs:[0,-40,140,-40,220][i]
}))
const media=tracks.map(({name,role},i)=>({
  name,id:'sample'+i,file:path.resolve(name),duration:5,width:320,height:200,
  type:name.endsWith('wav')?'audio':'video',audio:role!=='camera'&&role!=='second'
}))
const validate=tracks=>S.takeTracks({version:1,tracks},media[0].name)
const p=S.blank()
p.clips.push(S.clip(media[0]))
const result=S.appendTake(p,media,validate(tracks))
assert.equal(result.start,5)
assert.equal(p.clips[1].volume,0)
assert.deepEqual(p.layers.map(l=>[l.type,l.start,l.offset,l.len,l.volume]),[
  ['music',5,.04,4.96,1],['pip',5.14,0,4.86,0],['music',5,.04,4.96,1],['pip',5.22,0,4.78,0]
])
const {doc}=D.encode({id:randomUUID()},p,media)
assert.deepEqual(D.clean(doc.project,media).layers,p.layers)
const fallback=S.blank()
S.appendTake(fallback,media.filter(a=>a.id!=='sample1'),tracks)
assert.equal(fallback.clips[0].volume,1)
assert.ok(fallback.layers.every(l=>l.type==='pip'))
for(const invalid of [{name:'Noway Shot ../other.wav'},{offsetMs:NaN},{role:'screen'},{name:'Noway Shot test.mp4'}])
  assert.throws(()=>validate([tracks[0],{...tracks[1],...invalid}]))
console.log('PASS five-source recording, measured offsets, no double mix, saved layers, missing track fallback and invalid manifest rejection')
