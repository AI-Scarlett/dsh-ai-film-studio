import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSource} from '../src/production/source.mjs'
import {timedEvidence} from '../src/production/ledger-evidence.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {draftProject} from '../src/production/automatic.mjs'
import {directorPositionError,spatialFindings,spatialContract} from '../src/crew/spatial.mjs'
import {mappedLock} from '../src/production/scene-space.mjs'

async function project(lines,reads,modality='t2v'){
  const text=lines.join('\n')
  const options={mode:'faithful',modality,vendor:'seedance25@vercel-gateway',audioMode:'native_sync',targetSec:16}
  const rows=reads.map((r,i)=>({line:i+2,scene:'湖边栈桥',...r}))
  const plan=await planProduction({text,options},{adaptive:true,intakeCorrections:timedEvidence(parseSource(text),rows)})
  return draftProject(plan,{text,options,runId:'offline',cutVersion:5,reading:{result:{shots:rows}}})
}

test('时码稿拆出的静音镜保留实际演员，文生视频不为此增加参考图或其他拍的人物',async()=>{
  const script=['16:9。午后的湖边栈桥，小陆穿白衣，阿桃穿蓝衣。',
    '1 0-6 小陆拿起帽子。小陆说“等一下。”',
    '2 6-16 阿桃起身，掏出门卡，转身朝大门走。阿桃说“我去开门。”']
  for(const mode of ['t2v','ref_video']){
    const p=await project(script,[{visible:['小陆']},{visible:['阿桃']}],mode)
    assert.deepEqual(p.locations.map(l=>l.name),['湖边栈桥'])
    assert.deepEqual(p.shots.map(s=>s.character_ids),[['C001'],['C002'],['C002']])
    assert.deepEqual(p.shots.map(s=>s.dialogue),['等一下。','','我去开门。'])
    if(mode==='t2v')assert.ok(p.shots.every(s=>s.refs.length===0))
    else assert.ok(p.shots.every(s=>s.refs.includes(s.character_ids[0])))
  }
})

test('同拍双人动作保留听者，后拍不为录音或画中人分配现场站位',async()=>{
  const script=['16:9。午后的湖边栈桥，小陆与阿桃并排站立。',
    '1 0-8 小陆握住阿桃的手。小陆说“找到了。”',
    '2 8-16 阿桃看向照片里的小陆。女儿的画外音说“等我。”']
  const reads=[{visible:['小陆','阿桃']},{visible:['阿桃','小陆','女儿'],voiceOnly:['女儿'],depicted:['小陆']}]
  const p=await project(script,reads)
  const names=p.shots.map(s=>s.character_ids.map(id=>p.characters.find(c=>c.id===id).name))
  assert.deepEqual(names,[['小陆','阿桃'],['阿桃']])
  assert.ok(p.shots.every(s=>s.refs.length===0))
  const conflict=await project(script,[reads[0],{...reads[1],scene:'另一处码头'}])
  assert.deepEqual(conflict.locations,[])
})

const view={eye:[0,-2],target:[0,0],hfov:45}
const side={eye:[2,-2],target:[2,0],hfov:45,at:2,anchor:'东侧',facing:'正北'}
const actor=(character_id,world_mark)=>({character_id,world_mark,screen_side:'auto',facing:'柜台',gaze_target:'柜台'})
const lock={axis_id:'柜台',camera_side:'A',camera_anchor:'柜台南侧',camera_facing:'正北',cut_type:'match',
  match_in:'柜台上有茶杯',match_out:'柜台上有茶杯',view,
  layout:{points:{西点:[0,0],东点:[2,0],柜台:[1,1]},landmarks:['柜台'],slots:[],furniture:[]},
  positions:[actor('C1','西点'),actor('C2','东点')],reference_ids:['C1']}

test('另镜角色留在画外须已登记、未挂图，且不能从内切机位重入画面',()=>{
  const check=(patch={},ids=['C1'])=>directorPositionError(mappedLock({...lock,...patch}),ids,new Set(['C1','C2']))
  assert.equal(check(),undefined)
  assert.equal(check({cuts:[{...side,eye:[0,-1],target:[0,0]}]}),undefined)
  assert.match(check({cuts:[side]}),/C2.*cuts\[0\]/)
  assert.equal(check({cuts:[side]},['C1','C2']),undefined)
  assert.match(check({reference_ids:['C1','C2']}),/C2/)
  assert.match(check({positions:[actor('C3','东点')]}),/登记/)
  assert.match(check({view:side}),/C2/)
  assert.match(check({view:side,positions:[{...actor('C2','东点'),screen_side:'offscreen'}]}),/C2/)
})

test('同场 match 按前镜末视角比对，改变视角需说明切入，合法重构图可通过',()=>{
  const shot={shot_id:'A',scene_id:'L1',character_ids:['C1','C2'],duration_sec:4,action_phases:[{t:'0-2s'},{t:'2-4s'}],
    spatial_lock:{...lock,cuts:[side]}}
  const check=patch=>{
    const next={...shot,shot_id:'B',spatial_lock:{...lock,view:side,...patch}}
    return spatialFindings('04',{shots:[shot,next]},[shot,next]).map(f=>f.message)
  }
  assert.deepEqual(check({}),[])
  for(const patch of [{eye:[2,-3]},{target:[1,0]},{hfov:55}]){
    assert.match(check({view:{...side,...patch}}).join(),/观察点改变.*transition_reason/)
  }
  assert.match(check({view,cut_type:'reframe'}).join(),/须说明过渡/)
  assert.deepEqual(check({view,cut_type:'reframe',transition_reason:'沿柜台从东侧杯子切回西侧'}),[])
  assert.match(spatialContract('04').cut,/末项.*eye、target、hfov.*character_ids/)
})

test('平开门几何由04提出，08复核，不允许向尚未工作的下游派单',()=>{
  const rules=spatialContract('04').cut
  assert.match(rules,/导演拟定、待核/)
  assert.match(rules,/不得向下游 08 派单/)
  assert.match(rules,/与已锁条件矛盾或无法实现仍须退回/)
  assert.match(spatialContract('08').assignment,/逐门扇继承04/)
})
