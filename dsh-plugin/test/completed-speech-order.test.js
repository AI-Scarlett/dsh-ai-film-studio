import assert from 'node:assert/strict'
import test from 'node:test'
import {stagePerformance} from '../src/storyboard/staging.mjs'
import {parseSource} from '../src/production/source.mjs'
import {buildMaster,planClips} from '../src/production/planner.mjs'

const run=(action,options={})=>stagePerformance({action,windowSec:8,speechSec:1.6,speaking:true,...options})
const mark=(kind,cue)=>({kind,cue})
test('完成手部动作、改变姿势及收回手后的发声从动作落点起算',()=>{
  for(const [action,kind,cue,end] of [
    ['阿南替朋友扣好了左袖口的扣子，轻声说','precision','扣好了左袖口的扣子',2.95],
    ['阿南把纸盒放在台面上，说',null,null,1.75],
    ['阿南把纸盒放在朋友脚边，说',null,null,1.75],
    ['阿南收回手，望着窗外的树林说；天色依旧','gesture','收回手',1.25],
    ['阿南朝窗户侧了侧身，轻声说','travel','侧了侧身',2.45],
    ['朋友低头闻香。阿南蹲下来笑着说','gesture','低头闻香',2.75]
  ]){
    const afterQuote=action.includes('；')?action.indexOf('；')+1:undefined
    const result=run(action,{afterQuote,evidence:cue?[mark(kind,cue)]:[],speaker:'阿南',cast:['阿南','朋友']})
    assert.equal(result.timeline.at(-1).endSec,end,action)
    assert.equal(result.speech.startSec,end,action)
    assert.equal(Math.round((result.speech.endSec-end)*1000),1600)
    assert.match(result.timingNote,/minimumSec.*整镜.*windowSec/)
    assert.ok(result.minimumSec>=result.speech.endSec+0.249)
  }
})

test('原句明确并行、进行体、非本人动作、画外音与普通连动保留原时间窗',()=>{
  for(const [action,opts] of [
    ['她一边放下花盆，一边轻声说'],
    ['她放下花盆，同时说'],
    ['她把花盆放在地上时，轻声说'],
    ['她正在放下花盆，轻声说'],
    ['她转身说话'],
    ['她摸着布料，轻声说',{evidence:[mark('precision','摸着布料')]}],
    ['叔叔拿起茶杯，轻声说',{speaker:'阿姨',cast:['叔叔','阿姨']}],
    ['她放下茶杯，轻声说',{speaking:false}]
  ]){
    const result=run(action,opts)
    assert.equal(result.speech.startSec,0.25,action)
    assert.equal(result.timingNote,undefined)
  }
  assert.equal(run('她放下茶杯，说',{voiceCue:true}).speech.startSec,0)
})

test('发声后动作仍在完整台词之后，短窗不能靠截词满足',()=>{
  const action='她放下杯子，低声说；他转身'
  const result=run(action,{afterQuote:action.indexOf('他'),windowSec:3})
  assert.deepEqual(result.speech,{startSec:1.75,endSec:3.35,limitSec:3.35})
  assert.equal(result.timeline[1].startSec,3.35)
  assert.ok(result.minimumSec>result.windowSec)
  assert.ok(result.settleSec>=0)
})

test('时码原句的口部停顿与画外音前后动作仍独立计时',()=>{
  const meal=run('她尝了一口汤，皱起眉说',{evidence:[mark('mouth','尝了一口汤')]})
  assert.equal(meal.speech.startSec,2.1)
  const action='她停下手。家人的画外音说；她抱住纸箱'
  const vo=run(action,{speaking:false,beforeQuote:action.indexOf('家人'),afterQuote:action.indexOf('她抱'),
    evidence:[mark('gesture','停下手'),mark('gesture','抱住纸箱')]})
  assert.equal(vo.timeline[0].endSec,vo.speech.startSec)
  assert.equal(vo.speech.endSec,vo.timeline[1].startSec)
})

test('自动预排沿用原句与原始时码，先放下道具，后说话，再进入下一镜',()=>{
  const text='16:9。小青与老林站在桌前。\n1 0-8 小青把茶杯放在桌上，轻声说“茶还热着。”\n2 8-16 老林看着她。'
  const opts={vendor:'veo31@gateway',modality:'multi_ref',mode:'faithful',targetSec:16}
  const source=parseSource(text,opts)
  const plan=planClips(source,buildMaster(source,opts),opts,true,5)
  const [first,second]=plan.clips
  assert.equal(first.dialogue,'茶还热着。')
  assert.equal(first.staging.speech.startSec,first.staging.timeline[0].endSec)
  assert.equal(first.staging.speech.startSec,1.75)
  assert.equal(second.startSec,8)
})
