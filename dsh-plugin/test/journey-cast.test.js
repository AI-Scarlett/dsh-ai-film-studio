import test from 'node:test'
import assert from 'node:assert/strict'
import {checkExtraction} from '../src/story-evidence.mjs'
import {prose,plan} from './fixtures/gate-evidence.mjs'

const quote='小秋住在东阳；周伯当时在南州，小秋便前去投奔。'
function check({line=quote,place='东阳至南州途中（具体路线未载）',cast=['C1','C2'],speech=[]}={}){
 const b=plan(),s={...prose,events:[line,...prose.events.slice(1)]}
 b.world_and_assets.core_scenes[0].name=place
 b.world_and_assets.characters.push({character_id:'C2',name:'周伯',motivation:'等候',voice_profile:'无声'})
 Object.assign(b.visual_events[0],{description:line,required_characters:cast,speech,required_actions:['小秋前去投奔周伯']})
 return checkExtraction(b,s).filter(e=>e.message.includes('途中在场'))
}
test('途中场景不能把仅在目的地的受访者当作同路人',()=>{
 for(const line of [quote,'小秋居东阳，周伯在南州，故往投之。','周伯住在南州，小秋动身前往南州拜访。']){
  const [e]=check({line})
  assert.equal(e?.field,'visual_events.0.required_characters',line)
  assert.match(e.message,/周伯/u)
 }
})
test('地名不同、已经会合、发言、同行、双地叙事或无异地出场均不自动判错',()=>{
 for(const opt of [{place:'东阳至西州途中'},{place:'南州庭院'},{cast:['C1']},{line:quote+'周伯出城相迎。'},{line:quote+'途中两人相遇。'},{line:'周伯在南州，小秋便前去投奔，与周伯同行。'},{line:'周伯在路上，小秋前去探望。'},{speech:[{speaker:'周伯',text:'到了。'}]},{line:'小秋说：「周伯在南州，我要去投奔他。」'},{place:'东阳至南州途中及南州庭院'},{line:'周伯在南州看见小秋前来投奔。'}])
  assert.deepEqual(check(opt),[],JSON.stringify(opt))
})
test('目的地人物已从名单撤下时仍检查异地原句是否冒充途中可见证据',()=>{
 const b=plan()
 b.world_and_assets.characters.push({character_id:'C2',name:'周伯',motivation:'等候',voice_profile:'无声'})
 b.world_and_assets.core_scenes[0].name='东阳至南州途中'
 const s={...prose,events:[quote,...prose.events.slice(1)]}
 const v=b.visual_events[0]
 const fields=()=>checkExtraction(b,s).filter(e=>e.message.includes('途中在场')).map(e=>e.field)
 v.required_visual_evidence=['小秋前去投奔周伯','周伯当时在南州']
 assert.deepEqual(fields(),['visual_events.0.required_visual_evidence'])
 v.required_characters.push('C2')
 assert.deepEqual(fields(),['visual_events.0.required_characters','visual_events.0.required_visual_evidence'])
 v.required_visual_evidence=['小秋前去投奔在南州的周伯']
 assert.deepEqual(fields(),['visual_events.0.required_characters'])
 v.required_actions=['周伯出城相迎']
 assert.deepEqual(fields(),[])
})
