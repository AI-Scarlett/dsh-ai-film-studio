import test from 'node:test'
import assert from 'node:assert/strict'
import {storyFocus,storyEchoes} from '../src/story-focus.mjs'
import {reviewStage} from '../src/stage-review.mjs'
import {castTargets} from '../src/literary-review.mjs'
import {completeStoryPrompt} from '../src/story-development.mjs'

const body='阿禾把旧饭盒推回去。末班车关门了。阿禾又折回去。弟弟接过旧饭盒。'
const bio={name:'阿禾',tier:'A',choice:'错过末班车也要回去',behavior:'折回去',evidence:'阿禾又折回去'}
const draft={body,character_bios:[bio]}

test('人物取舍核实相邻动作，标注字面重复，不将相邻当因果或替代原有证据',()=>{
  const original=structuredClone(draft)
  const focus=storyFocus(draft)
  assert.equal(focus.choices.length,1)
  assert.equal(focus.choices[0].id,'C1')
  assert.match(focus.choices[0].before,/末班车关门了。$/u)
  assert.match(focus.choices[0].after,/弟弟接过/u)
  assert.deepEqual(focus.echoes,[{key:'旧饭盒',earlier:'阿禾把旧饭盒推回去。',later:'弟弟接过旧饭盒。'}])
  assert.equal(focus.coda,undefined)
  assert.deepEqual(draft,original)
  const {prompt}=completeStoryPrompt({},body)
  assert.ok(prompt.includes(JSON.stringify(focus.echoes)))
  assert.ok(prompt.endsWith(body))
})

test('同文、身份推论和煽情收尾只作回查线索。多处引文不自动认领或指定某次反应',()=>{
  const a={...bio,choice:'仍旧等待',behavior:'仍旧等待',inner:'出身贫寒，注定忍让',evidence:'仍旧等待'}
  const b={...a,name:'阿弟',tier:'B'}
  const focus=storyFocus({body:'阿禾仍旧等待。弟弟也仍旧等待。这就是亲情。',character_bios:[a,b,{...a,tier:'C'}]})
  assert.equal(focus.choices.length,2)
  assert.match(focus.choices[0].flags.join(),/行为或心理同文.*C2.*身份.*多处出现/u)
  assert.ok(!('after' in focus.choices[0]))
  assert.match(focus.coda,/这就是亲情/u)
  assert.equal(storyFocus({...draft,body:'只剩车灯闪了两下。',ending:body}),undefined)
})

test('不把人名或相邻复述当回响，短道具有登记才纳入，成对短引必须原文连续',()=>{
  assert.deepEqual(storyEchoes('阿巧姐走了。雨停了。阿巧姐到了。',[{name:'阿巧姐'}]),[])
  assert.deepEqual(storyEchoes('天黑了。旧饭盒落地。旧饭盒裂了。'),[])
  const s='他指了指雨伞。\n她没动。\n他收起雨伞。'
  assert.deepEqual(storyEchoes(s),[])
  const [row]=storyEchoes(s,[],[{name:'雨伞'}])
  assert.equal(row.key,'雨伞')
  assert.ok(s.includes(row.earlier)&&s.includes(row.later))
})

test('锁定剧本取本轮展开文字，缺失或错序时不用占位符、旧稿或结尾凑证据',()=>{
  const locked={events:['1|【D1】','2|【D2】'],character_bios:[bio],ending:body}
  const rows=[[0,1,'末班车关门了。'],[1,2,'阿禾又折回去。']]
  assert.equal(storyFocus(locked,rows).choices[0].before,'末班车关门了。')
  assert.equal(storyFocus(locked,[...rows].reverse()),undefined)
  assert.equal(storyFocus(locked),undefined)
  assert.equal(storyFocus({...locked,body:''},rows),undefined)
})

test('正式故事与预览只在复审输入携带线索，原稿补丁后重新定位，不扩展签收或引文范围',async()=>{
  for(const stage of ['story','story_preview']){
    let n=0
    const bridge={stageReview:true,completeJson:({prompt,system})=>{
      const input=JSON.parse(prompt)
      n++
      assert.match(system,/相邻不等于因果/u)
      assert.deepEqual(input.review_targets,[['C1','A 阿禾',bio.evidence]])
      assert.ok(!('story_focus' in input.draft))
      if(n===1){
        assert.equal(input.story_focus.echoes[0].key,'旧饭盒')
        return {decision:'repair',issues:['核对物件'],patches:[{path:['body'],value:body.replaceAll('旧饭盒','蓝手套'),basis:'source'}]}
      }
      assert.equal(input.story_focus.echoes[0].key,'蓝手套')
      assert.ok(!JSON.stringify(input.story_focus).includes('旧饭盒'))
      return {decision:'pass',issues:[],patches:[],checks:[['C1',bio.evidence,'只有刚走开的姐姐需要折返','为照顾弟弟折回去，赶不上末班车']]}
    }}
    const result=await reviewStage({bridge,stage,selection:{provider:'test',model:'fixture'},draft,
      reviewTargets:v=>castTargets(v.character_bios),verifyLastRepair:true,allowPatch:([k])=>k==='body'})
    assert.equal(n,2)
    assert.ok(!JSON.stringify(result).includes('story_focus'))
    assert.equal(result.report.checks[0].quote,bio.evidence)
  }
})

test('自动首稿与手动故事共享前后回响，建议只读且不写入受限摘录',async()=>{
  const {writeReadableStory}=await import('../src/ai.mjs')
  const capture=async(options={})=>{
    let request
    const bridge={async completeJson(input){request=input;throw new Error('fixture captured')}}
    await assert.rejects(writeReadableStory(bridge,{mode:'use',seed:body,...options},{provider:'offline',model:'test'},{production:true}),/fixture captured/)
    return request
  }
  const normal=await capture()
  assert.deepEqual(JSON.parse(normal.prompt).constraints.echoes,storyEchoes(body))
  assert.match(normal.system,/constraints.echoes/)
  assert.equal(JSON.parse((await capture({exactTurns:true})).prompt).constraints.echoes,undefined)
})
