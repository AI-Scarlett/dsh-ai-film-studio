import test from 'node:test'
import assert from 'node:assert/strict'
import {returnedLinkGuide} from '../src/production/story-returns.mjs'

const story={body:'他留下旧伞。雨停了。店里又见旧伞。',events:['他留下旧伞。','雨停了。','店里又见旧伞。'],character_bios:[{name:'小罗',tier:'A'}]}
const issue={code:'STORY_LINK',transition:{key:'P1',from:0,to:2},evidence:{key:'P1',asset:'旧伞',previous:{index:0},current:{index:2},quote:'留下旧伞',reason:'无依据的转移'}}
const revision={story,reason:'STORY_REVISION',issues:[issue]}
test('同稿物件争议回到提取岗时只派原事件编号，无权附带旧结论或改稿',()=>{
 const before=structuredClone(revision)
 const note=returnedLinkGuide(revision,{...story,title:'雨后'})
 assert.match(note,/第1条与第3条.*动作前/u)
 assert.doesNotMatch(note,/P1|旧伞|无依据的转移/u)
 assert.deepEqual(revision,before)
})
test('正文、人物、事件、证据任一失配均不带回旧下标',()=>{
 for(const patch of [{body:story.body+' '},{character_bios:[]},{events:story.events.slice(1)}])
   assert.equal(returnedLinkGuide(revision,{...story,...patch}),'')
 for(const extra of [{code:'OTHER'},{evidence:null},{transition:{key:'P2',from:0,to:2}},{evidence:{...issue.evidence,quote:'外文'}},{transition:{key:'P1',from:0,to:3}}]){
   assert.equal(returnedLinkGuide({...revision,issues:[issue,{...issue,...extra}]},story),'')
 }
 assert.equal(returnedLinkGuide(null,story),'')
})
