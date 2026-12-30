import assert from 'node:assert/strict'
import test from 'node:test'
import {actionDemand,physicalBeats,stagingDefects} from '../src/storyboard/staging.mjs'

const staging={windowSec:8,limit:2,timeline:[
  {kind:'gesture',cue:'低头闻花',startSec:0.25,endSec:1.25},
  {kind:'posture',cue:'蹲下',startSec:1.25,endSec:2.75}
]}
const verbs=(text,cues=[])=>physicalBeats(text,'',cues).map(b=>b.verb)

test('同一角色观察对方动作，禁止先动和禁止并列动作都不算一次落点',()=>{
  for(const cue of ['继续观察','保持站姿观察，不抢先转开视线或蹲下']){
    const microTimeline=[
      {time:'0.00至0.25秒',action:'看着对方，保持站姿，不先蹲下。'},
      {time:'0.25至1.25秒',action:'对方低头闻花时，'+cue+'。'},
      {time:'1.25至2.75秒',action:'随后在原站位缓慢蹲下。'},
      {time:'2.75至8秒',action:'保持蹲姿，不再改变姿势或重复蹲下。'}
    ]
    const action=microTimeline.map(r=>r.action).join('，')
    assert.deepEqual(actionDemand(staging,action).beats.map(b=>b.verb),['低头闻花','蹲下'])
    assert.deepEqual(stagingDefects(staging,{action,microTimeline}),[])
  }
})

test('否定只作用于当前限制，转折、明确起动和真实重复继续计入',()=>{
  assert.deepEqual(verbs('不要提前站起或蹲下，稍后站起。'),['站起'])
  assert.deepEqual(verbs('不再改变姿势或重复蹲下；稍后再次蹲下。'),['蹲下'])
  assert.deepEqual(verbs('不先转身但随后蹲下，站起再蹲下。'),['蹲下','站起','蹲下'])
  assert.deepEqual(verbs('不先转开视线却选择站起或蹲下。'),['站起','蹲下'])
  assert.deepEqual(verbs('先蹲下，再站起，随后再次蹲下。'),['蹲下','站起','蹲下'])
  assert.match(stagingDefects(staging,{action:'蹲下，站起，再蹲下。'})[0],/超出 2 个落点/u)
})

test('自定义动作证据也受同一句否定约束，保留唯一实际动作',()=>{
  const cues=staging.timeline.slice(0,1)
  assert.deepEqual(verbs('不提前低头闻花。',cues),[])
  assert.deepEqual(verbs('不抢先俯身或低头闻花。',cues),[])
  assert.deepEqual(verbs('不先低头闻花，稍后低头闻花。',cues),['低头闻花'])
  assert.deepEqual(verbs('低头闻花。随后低头闻花。',cues),[])
})

test('姿态落点和已完成的状态不增加一拍，保留另一个人的动作和第二次动作',()=>{
  assert.deepEqual(verbs('上身向女儿鞠躬，从鞠躬落点直起身。起身已完成并站稳。'),['鞠躬','起身'])
  assert.deepEqual(verbs('向观众鞠躬，从鞠躬的落点起身，起身已经完成。随后又鞠躬。'),['鞠躬','起身','鞠躬'])
  assert.deepEqual(verbs('甲起身。乙起身已完成并站稳。'),['起身','起身'])
  assert.deepEqual(verbs('起身，再起身，第二次起身已完成。'),['起身','起身','起身'])
})

test('承接、动作进行中及时间复述沿用既有姿态，区分下一次动作',()=>{
  assert.deepEqual(verbs('鞠躬，直起身，目光落向女儿；起身后保持站立。'),['鞠躬','起身'])
  assert.deepEqual(verbs('鞠躬，从鞠躬中直起身。'),['鞠躬','起身'])
  assert.deepEqual(verbs('开始蹲下，蹲下过程中整理衣服，与蹲下动作并行开口。'),['蹲下'])
  assert.deepEqual(verbs('他蹲下、笑着说话。按预排先完成闻花，再完成蹲下，蹲稳后开口。'),['蹲下'])
  assert.deepEqual(verbs('他蹲下。再完成蹲下，随后又蹲下。'),['蹲下','蹲下','蹲下'])
})
