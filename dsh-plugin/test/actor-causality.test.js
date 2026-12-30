import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors,sourceRoleGuide} from '../src/story-utterances.mjs'
const check=(source,events,names=['甲'],body=events.join(''))=>proseActionErrors(source,{body,events,character_bios:names.map(name=>({name}))}).join()
test('看到动物掘地与本人挖金分开核对，不能由得到推定如何取得',()=>{
 const raw='因见鼠掘地，得黄金数千两。'
 assert.match(sourceRoleGuide(raw),/动物/u)
 const bad=['他看见老鼠掘地，挖出数千两黄金。']
 assert.match(check(raw,bad),/动物.*鼠/u)
 assert.match(check(raw,bad,['老鼠']),/挖出/u)
 assert.doesNotMatch(check(raw,['他看见老鼠掘地，得到了黄金。'],['老鼠']),/动物|挖出/u)
 assert.doesNotMatch(check('见鼠掘地，遂掘之，得黄金。',bad,['鼠']),/挖出/u)
 assert.doesNotMatch(check('他说：「因见鼠掘地，得黄金数千两。」',bad),/动物|挖出/u)
})
test('入观衔人的黑虎登记一次，区分化身、引述及猎获的群虎',()=>{
 const raw='见一黑虎入观来。须臾，衔出一道士。'
 const events=['二人看见一只黑虎进了道观。','片刻间，黑虎衔出一名道士。']
 assert.match(check(raw,events),/动物.*黑虎/u)
 for(const name of ['黑虎','虎','老虎'])assert.doesNotMatch(check(raw,events,[name]),/动物/u)
 assert.doesNotMatch(check('其人化为黑虎，入观。',events),/动物/u)
 assert.doesNotMatch(check('二人说：「见一黑虎入观来。须臾，衔出一道士。」',events),/动物/u)
})
test('性情概述不成场，责数不擅加次数，明示多次仍照录',()=>{
 const seed='甲乙性麤彊。以事不相得，自往数某，肆言极骂。'
 const events=['甲乙性情粗犷强悍。','他亲自前去多次责骂某人。']
 assert.match(check(seed,events),/人物性情/u)
 assert.match(check(seed,events),/次数/u)
 assert.doesNotMatch(check(seed,['甲乙性情粗犷强悍。他动怒了。','他亲自前去责骂某人。']),/人物性情|次数/u)
 assert.doesNotMatch(check(seed.replace('自往','屡次自往'),events),/次数/u)
 assert.doesNotMatch(check(seed,['甲乙性情温和。','他离开了。']),/人物性情/u)
})
import {duplicateAnimalFields} from '../src/story-development.mjs'
import * as pipeline from '../src/production/story-first.mjs'
test('已列角色的老鼠不能在同一场重复登记为道具',()=>{
 const characters=[{character_id:'C2',name:'老鼠'}],props=[{prop_id:'P2',name:'老鼠'}]
 const events=[{required_characters:['C2'],required_props:['P2'],end_state:{P2:'掘地'}}]
 assert.deepEqual(duplicateAnimalFields(characters,props,events).map(e=>e.field),['world_and_assets.core_props','visual_events.0.required_props','visual_events.0.end_state'])
 assert.deepEqual(duplicateAnimalFields(characters,[{...props[0],name:'木鼠'}],events),[])
})
test('翌日具名申报与当次汇报不是同一动作',()=>{
 const source='至旦，则具姓名申报，以为常。'
 const a='到了次日清晨，观中便备好姓名申报，照例如此。',b='勇士把所见禀报县令。'
 assert.match(check(source,[b],['勇士'],a+b),/具名申报/u)
 assert.doesNotMatch(check(source,[a,b]),/具名申报/u)
 assert.doesNotMatch(check('他说：「至旦，则具姓名申报，以为常。」',[b],['勇士'],a+b),/具名申报/u)
})
test('剧本只对已审年龄与单句劝说给出提示，不捏造反应',()=>{
 const one={source_quote:'他当时七八岁，穿着青布绔。',speech:[]}
 const two={source_quote:'他劝道：「放了吧。」',speech:[{text:'放了吧。'}]}
 assert.match(pipeline.eventPerformanceGuide([one,two]),/年龄.*动作行.*位置/u)
 assert.equal(pipeline.eventPerformanceGuide([{source_quote:'他走开了。',speech:[]}]),'')
 assert.equal(pipeline.eventPerformanceGuide([{source_quote:'他问：「是不是七八岁？」',speech:[{text:'是不是七八岁？'}]}]),'')
})
