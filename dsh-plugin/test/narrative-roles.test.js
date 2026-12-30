import test from 'node:test'
import assert from 'node:assert/strict'
import {proseActionErrors} from '../src/story-utterances.mjs'

function issues(source,body,names=[],events=[]){
 return proseActionErrors(source,{body,character_bios:names.map(name=>({name})),events}).join()
}
test('婚嫁当事人按排行分别核实，不以家长、幼女或配偶替代出嫁者',()=>{
 const s='甲大女适乙儿，次女适丙儿。'
 const body='甲的大女儿嫁给乙的儿子，次女嫁给丙的儿子。'
 const list=['甲','乙的儿子','甲的小女儿','甲的次女之子']
 assert.match(issues(s,body,list),/character_bios.*大女儿、次女/u)
 assert.doesNotMatch(issues(s,body,[...list,'甲的长女','甲的二女儿']),/婚嫁/u)
 assert.doesNotMatch(issues(s,'某人说：「'+body+'」',list),/婚嫁/u)
 assert.doesNotMatch(issues('甲大女欲适乙，次女未嫁。',body,list),/婚嫁/u)
 assert.match(issues(s,body,[...list,'甲的次女']),/大女儿未/u)
})
test('常例释义可留在正文，不独立派成无动作的现场',()=>{
 const s='新官初拜，例献食，名曰小宴。甲不献。'
 const a='新官上任，照例献食，称为小宴。',b='甲不献。'
 assert.match(issues(s,a+b,[],[a,b]),/events\[0\].*惯例/u)
 for(const line of ['甲这天照例献食，称为小宴。','甲端上食物。','甲说：「新官上任，照例献食，称为小宴。」'])
  assert.doesNotMatch(issues(s,line+b,[],[line,b]),/惯例/u)
 assert.doesNotMatch(issues(s,a+b,[],[b]),/惯例/u)
})
test('原作止于发言时识别第五段重复总结，保留新事实与其他发言',()=>{
 const quote='「城中粮食昂贵，百姓不足，所以不敢献食。」'
 const src='甲到任。乙问。甲答曰：'+quote
 const draft='甲到任。\n乙问。\n甲答道：\n'+quote+'\n'
 const tail='甲没有献食，他以粮价、百姓不足为由，说明自己不敢献食。'
 assert.match(issues(src,draft+tail),/第五段.*复述/u)
 assert.doesNotMatch(issues(src+tail,draft+tail),/第五段.*复述/u)
 assert.doesNotMatch(issues(src,draft+'乙说：「食物很贵。」'),/第五段.*复述/u)
 assert.doesNotMatch(issues(src,draft+'门关了。'),/第五段.*复述/u)
})
test('正文不写推算出的余量和去向批注，保留有据数字和引语',()=>{
 const s='付以三矢，一发而坠。'
 const a='尚余一矢，原文未述其去向。'
 assert.match(issues(s,a),/余量/u)
 for(const text of ['他说：「'+a+'」','尚余一矢。','原文未述其去向。'])
  assert.doesNotMatch(issues(s,text),/余量/u)
 assert.doesNotMatch(issues(s+a,a),/余量/u)
})

import {buildMaster} from '../src/production/planner.mjs'
import {writerIssues} from '../src/crew/writer-contract.mjs'
test('未载语气不可当作动作，保留对白、声源和有据语气，不改原始提示',()=>{
 for(const [direction,expected] of [['语气原文未载','甲'],['原文未载语气','甲'],['平静','甲平静'],['低声，具体语气原文未载','甲低声，具体语气原文未载']]){
  const source={dialogues:[{id:'D1',speaker:'甲',mode:'on_screen',text:'快来',direction}],events:[{id:'E1',direction,dialogueIds:['D1']}]}
  const result=buildMaster(source)
  assert.equal(result[0].action,expected)
  assert.deepEqual(result[0].dialogueIds,['D1'])
  assert.equal(source.events[0].direction,direction)
 }
})
test('编剧不将制作禁令或场面批注混入动作，保留原稿自带的文字',()=>{
 const content='众人入内；不补写未载的仪式细节。'
 const check=(text,action=content)=>writerIssues({writer_source:{events:[{id:'E1',text}]}},{scene_blocks:[{scene_block_id:'L1',scene_name:'厅堂',event_ids:['E1'],action_and_dialogue:[{type:'action',content:action}]}]}).join()
 assert.match(check('众人入内。'),/L1.*动作.*编校/u)
 assert.doesNotMatch(check(content),/编校/u)
 assert.doesNotMatch(check('众人入内。','她不补写旧信。'),/编校/u)
})
test('册文授受双方需有据，官衔授予、任命或已有身份不触发',()=>{
 const src='房赍册文至灵武授肃宗。'
 const body='房琯携册文自蜀赴灵武，授予肃宗。'
 assert.match(issues(src,body,['房琯'],[body]),/肃宗.*受领/u)
 for(const [s,b,list] of [[src,body,['唐肃宗','房琯']],['房授尚书。','房琯受授尚书。',['房琯']],[src,'房琯未将册文授予肃宗。',['房琯']]]){
  assert.doesNotMatch(issues(s,b,list,[b]),/受领/u)
 }
})
test('归降、婚配和夫妻关系不能合并成同场镜头，不虚构仪式',()=>{
 const src='甲降晋，帝厚存宠之，妻以姨妹，室家甚笃。'
 const event='甲归晋，帝厚待之，以姨妹妻之，夫妻情深。'
 assert.match(issues(src,event,[],[event]),/events\[0\].*婚配/u)
 assert.doesNotMatch(issues(src,event,[],['甲归晋','帝厚待之','以姨妹妻之']),/婚配/u)
})

import {destinationCast} from '../src/production/absent-cast.mjs'
test('已故受访者与亲属名称中的同名者只凭双重证据撤销推断，明确在场及锁定镜头不动',()=>{
 for(const child of [true,false]){
  const actors=['王平','李成','王平之子'].map((name,i)=>({id:'C'+i,name,kind:'character'}))
  const action=child?'李成署王平之子为牙将':'李成前去探访王平，得知王平已去世十日'
  const visible=child?actors.slice(1):actors.slice(1,2)
  const bound=[actors[0],...visible]
  const event={id:'E1',line:2,sceneLine:1,locationId:'L1',text:action+'。'}
  const clip={eventIds:['E1'],action,mode:'none',actionLine:2,sceneLine:1,bindings:bound,spatial:{sceneId:'L1',people:bound.map(x=>x.id)}}
  const block={scene_block_id:'B1',scene_id:'L1',event_ids:['E1'],characters:visible.map(x=>x.name),visible_ids:visible.map(x=>x.id),voice_only_ids:[],action_and_dialogue:[{type:'action',content:action}]}
  const handoff={links:[{event_id:'V1',source_ids:['E1'],from:2,to:2}],world:{characters:actors.map((x,i)=>({name:x.name,character_id:'A'+i}))},events:[{event_id:'V1',required_characters:visible.map(x=>'A'+x.id.slice(1)),required_actions:[action]}]}
  const args={actors,clip,event,events:[event],script:{scene_blocks:[block]},reading:{},handoff}
  assert.equal(destinationCast(args)?.id,'C0')
  for(const mutate of [a=>a.clip.refs=['C0'],a=>a.clip.spatial.lock={},a=>a.script.scene_blocks[0].visible_ids.push('C0'),a=>a.handoff.events[0].required_characters.push('A0'),a=>a.handoff.events[0].required_actions=[],a=>a.script.scene_blocks[0].action_and_dialogue[0].content+='。王平走来。']){
    const a=structuredClone(args);mutate(a);assert.equal(destinationCast(a),undefined)
  }
 }
})
