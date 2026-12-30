import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionReview as review} from '../src/story-utterances.mjs'
const source='公闻之，乃令宾佐至邮舍，具白于客，选以为婿。后迎内子。'
const event='他令宾佐前往邮舍，把此事详告客人。'
const draft={body:event+'他选客人为婿。后来客人迎接内子。',events:[event],character_bios:[]}
test('有职称的受遣人和异地办理在同一摘录，先核对小传与两处现场',()=>{
 const guide=review(source,draft)
 assert.match(guide,/events\[0\].*受遣者.*小传.*差遣者.*异地/u)
 assert.match(guide,/婚后称谓.*别名/u)
 assert.ok(!guide.includes(event) && !guide.includes('邮舍'))
 const agent='他派书童去驿站，告知掌柜此事。'
 assert.match(review('主人遣书童往驿站，告知掌柜。',{body:agent,events:[agent]}),/受遣者/u)
})
test('未执行的命令、引语、跨条摘录和不相干角色不提示合并现场',()=>{
 for(const body of ['他未令宾佐前往邮舍，把此事详告客人。','他打算令宾佐前往邮舍，把此事详告客人。','他说：「'+event+'」','他命随从前往邮舍，把此事详告客人。','他令宾佐前往邮舍。']){
  assert.doesNotMatch(review(source,{body,events:[body]}),/受遣者/u)
 }
 assert.doesNotMatch(review(source,{...draft,events:event.split('，')}),/受遣者/u)
 assert.doesNotMatch(review('若令宾佐至邮舍，具白于客。',draft),/受遣者/u)
 assert.doesNotMatch(review('客曰：「令宾佐至邮舍，具白于客。」',draft),/受遣者/u)
})
