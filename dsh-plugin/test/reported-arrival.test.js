import assert from 'node:assert/strict'
import test from 'node:test'
import * as story from '../src/story-utterances.mjs'
const check=(source,body)=>story.proseActionErrors(source,{body,events:[body],character_bios:[{name:'甲'}]}).join()
test('反复听闻的来访允许不同动词，不能无据改成在场',()=>{
 const seed='每闻客来，猫辄遁匿其中。'
 for(const visit of ['每逢客来到','每当客到来','每次客来访','每逢客来时','每当客来了'])
  assert.match(check(seed,visit+'，猫便躲藏。'),/听闻/u,visit)
 for(const visit of ['每当听到客来','每逢客来访的消息传来','每逢客来了的消息传来','每逢客来时的脚步声传来','每当客来信','他否认每逢客来到','他说：「每逢客来到，猫便躲藏。」'])
  assert.doesNotMatch(check(seed,visit+'，猫便躲藏。'),/听闻/u)
})
test('咨母保留询问方向，照做不自动展开成另一段表演',()=>{
 const seed='儿以咨母。母曰：「又可少问朝事。」儿从之。会反以状对，卒免。'
 const body='儿子们把这件事告诉母亲。她说：「又可少问朝事。」儿子们照她的话做了。钟会来时，他们坦率地交谈，还稍稍询问朝廷之事。'
 const warning=check(seed,body)
 assert.match(warning,/咨母.*询问/u)
 assert.match(warning,/儿从之.*执行/u)
 assert.doesNotMatch(check(seed,'儿子们把这件事告诉母亲并向她请教。她说：「又可少问朝事。」儿子们照她的话做了。'),/咨母|儿从之/u)
 assert.doesNotMatch(check('儿以告母。',body),/咨母|儿从之/u)
})
test('既恨又憾的旧事不单列，保留真实动作与引语',()=>{
 const seed='甲既恨乙不与书，又憾丙昔遇之不以礼。'
 const line='甲既恨乙不给书，又憾丙昔日没有以礼相待。'
 assert.match(check(seed,line),/events\[0\].*旧怨/u)
 for(const x of ['甲说：「'+line+'」',line.slice(0,-1)+'，便拂袖而去。'])assert.doesNotMatch(check(seed,x),/旧怨/u)
})
test('死讯只退回误列人物的事件，不代改人物表或否决有据回忆',()=>{
 const source='甲在东闻乙公丧，便出都诣丙。'
 function check(quote,ids=['C1','C2']){
  const bible={world_and_assets:{characters:[{character_id:'C2',name:'乙公'}]},visual_events:[{source_quote:quote,required_characters:ids}]}
  const copy=structuredClone(bible)
  const result=story.reportedDeathErrors(source,bible)
  assert.deepEqual(bible,copy)
  return result.map(r=>r.field)
 }
 const line='甲在东边听闻乙公去世，便出都城去见丙。'
 assert.deepEqual(check(line),['visual_events[0].required_characters'])
 assert.deepEqual(check(line,['C1']),[])
 for(const v of ['他说：「听闻乙公去世。」','甲听闻乙公去世，又回忆乙公写字。','甲听闻乙公病重。','甲听闻乙公去世的谣言。','乙公曾向甲告别。'])assert.deepEqual(check(v),[])
})
test('先送后至的同场名单须分开核实，前一项若有此人行动不推断缺席',()=>{
 const test=(first,second='李宁随后到达。',raw='王先送市，亦不相知。李后至。')=>story.lateArrivalErrors(raw,{world_and_assets:{characters:[{name:'王平',character_id:'R1'},{name:'李宁',character_id:'R2'}]},visual_events:[
  {source_quote:first,required_characters:['R1','R2'],required_actions:['先将王平送往市上']},
  {source_quote:second,required_characters:['R1','R2'],required_actions:['李宁随后到达市上']}]}).map(e=>e.field)
 const first='王平先被送往市上，彼此还不知道对方的遭遇。'
 assert.deepEqual(test(first),['visual_events[0].required_characters'])
 assert.deepEqual(test(first+'李宁在路边看见他。'),[])
 assert.deepEqual(test(first,'李宁已经到达。'),[])
 assert.deepEqual(test(first,undefined,'二人同至。'),[])
})

test('原文简称仅限全称可查且名册中无同姓歧义',()=>{
 const check=(raw,others=[])=>story.reportedDeathErrors(raw,{world_and_assets:{characters:[{name:'谢公',character_id:'C4'},...others]},visual_events:[{source_quote:'王东亭在东边听闻谢公去世，便出都城去见子敬，说：「欲哭谢公。」',required_characters:['C1','C4']}]})
 const raw='王东亭与谢公交恶。王在东闻谢丧。'
 assert.equal(check(raw).length,1)
 assert.deepEqual(check(raw,[{name:'谢生',character_id:'C5'}]),[])
 assert.deepEqual(check('王在东闻谢丧。'),[])
})
