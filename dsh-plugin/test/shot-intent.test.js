import test from 'node:test'
import assert from 'node:assert/strict'
import {shotIntentFacts,shotIntentBrief} from '../src/crew/shot-intent.mjs'

const shot=(id,action,other={})=>({shot_id:id,scene_id:'A',action,character_ids:['甲'],...other})
const plan=[shot('P9','扶住门'),shot('P1','抬头'),shot('P8','闻声回头，目光落在桌面，信封正面朝下。',{
  camera:'中景固定',source_shot_id:'原镜六',source_camera_note:{part:2,sequence:'末尾读出名字',next:'未来内容'},
  script_anchor:'读信后才知道幕后另有他人'
}),shot('P0','读出未来秘密。')]
const history=[shot('P1','旧动作',{shot_size_intent:'近景'}),shot('P9','旧结尾',{shot_size_intent:'全景'})]

test('按原镜顺序引用已交景别，原始证据可复核，不引入整段稿、邻片或旧版动作',()=>{
  const copy=structuredClone(plan)
  const batch=[{shot_id:'P8',action:'重写后动作'}]
  const facts=shotIntentFacts(batch,plan,[...history,plan[3]])
  assert.deepEqual(facts,[{shot:'P8',source:'原镜六',part:2,camera:'按本镜原文',
    cues:[['听觉、反应','闻声回头'],['视线','目光落在桌面'],['暂隐','信封正面朝下']],
    prev:'P1',rhythm:[['P9','全景'],['P1','近景']]}])
  for(const [,phrase] of facts[0].cues)assert.ok(plan[2].action.includes(phrase))
  const brief=shotIntentBrief(batch,plan,history)
  assert.ok(brief.includes(JSON.stringify(facts)))
  assert.doesNotMatch(brief,/未来|幕后|读出名字|重写后动作|旧动作|旧结尾|P0/u)
  assert.match(brief,/原稿.*优先.*换镜动机.*主观镜头.*反应镜.*延迟揭示.*景别.*不因未采纳建议退回/u)
  assert.deepEqual(plan,copy)
})
test('同批返修、缺口、重复旧稿、跨场和跳时均不沿用不可靠的既往景别',()=>{
  const run=(shots=plan,old=history,batch=[plan[2]])=>shotIntentFacts(batch,shots,old).find(f=>f.shot==='P8')
  for(const old of [[history[1]],[...history,history[0]],[{...history[0],scene_id:'B'}],[{...history[0],shot_size_intent:'近景后揭示秘密'}]])
    assert.equal(run(plan,old).rhythm,undefined)
  assert.equal(run(plan,history,[plan[2],plan[1]]).rhythm,undefined)
  for(const curr of [{...plan[2],scene_id:'B'},{...plan[2],scene_id:undefined},{...plan[2],action:'次日，他回头。'}]){
    const item=run([...plan.slice(0,2),curr])
    assert.equal(item.prev,undefined)
    assert.equal(item.rhythm,undefined)
  }
  assert.equal(run([...plan,plan[2]]),undefined)
})
test('对白、否定、空镜、假设与邻镜计划不虚构本镜表演，缺少依据保持静默',()=>{
  for(const item of [shot('A','他说“你看向门外”。'),shot('B','没回头，也没有望向窗外。'),
    shot('C','听见后抬眼。',{character_ids:[]}),shot('D','如果她看向窗外，便会愣住。'),
    shot('E','下镜他才看清全貌。'),shot('F','露出微笑。'),shot('G','看向门外。',{dialogue:'看向门外。'})]){
    assert.equal(shotIntentBrief([item]),'')
  }
  assert.equal(shotIntentBrief([]),'')
})
test('先揭示后反应不强制倒序，交接关注接触点，单一声响不擅补听者',()=>{
  const curr=shot('S','纸上字迹逐渐显现，她一怔，随后接过纸条。')
  assert.deepEqual(shotIntentFacts([curr])[0].cues.map(c=>c[0]),['显现','反应','交接'])
  assert.match(shotIntentBrief([curr]),/先展示则不倒置.*接触点/u)
  const sound=shotIntentBrief([shot('T','门外响起脚步声。',{character_ids:[]})])
  assert.match(sound,/仅听到声音不代表声源入画/u)
  assert.doesNotMatch(sound,/主观镜头|延迟揭示|接触点/u)
})
