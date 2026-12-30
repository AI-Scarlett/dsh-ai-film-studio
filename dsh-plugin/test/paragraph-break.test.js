import test from 'node:test'
import assert from 'node:assert/strict'
import {withEventBreak} from '../src/paragraph-break.mjs'
const events=['正午起风。','信使路过。','来人不许。','孩子说：「请您进来。」','老人只好照办。','雨停了。']
const body=events[0]+'\n'+events.slice(1,4).join('')+'\n'+events[4]+'\n'+events[5]
const draft={body,events,character_bios:[{evidence:events[2]+events[3]}],ending:events[5]}
test('四段稿只在相邻事件边界增加一个换行，保留小传连续引文',()=>{
 const next=withEventBreak(draft)
 assert.equal(next,body.replace('路过。','路过。\n'))
 assert.equal(next.replaceAll('\n',''),body.replaceAll('\n',''))
 assert.ok(draft.events.every(v=>next.includes(v))&&next.includes(draft.character_bios[0].evidence))
 assert.equal(withEventBreak({...draft,body:next}),next)
})
test('引文跨越所有边界、重复片段、非连续事件或缺失事件均保留原稿',()=>{
 const unchanged=data=>assert.equal(withEventBreak({...draft,...data}),data.body??body)
 unchanged({character_bios:[{evidence:events.slice(1,4).join('')}]})
 unchanged({events:[events[1],events[3]]})
 unchanged({events:[]})
 unchanged({body:body.replace('正午起风。','信使路过。')})
 unchanged({body:body.replace('起风。','起风。\n')})
 unchanged({events:['',...events]})
})
test('禁止在直接引语和题字内部加换行',()=>{
 for(const [a,b] of ['「」','『』','“”','〈〉','《》','""']){
  const text='开场。\n'+a+'向东。再向西。'+b+'\n归家。\n入睡。'
  assert.equal(withEventBreak({body:text,events:['向东。','再向西。'],character_bios:[],ending:'入睡。'}),text)
 }
})
