import test from 'node:test'
import assert from 'node:assert/strict'
import {sideText,spaceErrors,spatialBodyErrors,spatialSequence} from '../src/production/scene-space.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'

const badge={owner:'小吴',part:'手',side:'right',feature:'右手拿工作证',absent:'左手未持证'}
const pen={owner:'小吴',part:'手',side:'left',feature:'左手接住钢笔',absent:'钢笔'}
const shot=(shot_id,action,asymmetry)=>({shot_id,action,scene_id:'L1',
  audience_focus:'手中证件',info_change:'交代物件归属',edit_cue:'接稳后切',sound_design:'室内静默',
  spatial_lock:{asymmetry}})
const first=shot('A','小吴右手拿工作证',[badge])

test('空闲手接物不改变原物排除项，复核路径按草稿实际行号定位，修正后复验',async()=>{
  const next=shot('B','小吴左手接住钢笔，右手仍拿工作证',[{...badge,absent:'左手未拿证，左手接住钢笔'}])
  const insert=shot('X','墙上时钟走了一秒',[])
  insert.spatial_lock.cut_type='reframe'
  insert.spatial_lock.transition_reason='由人物手部切到墙上时钟'
  const calls=[]
  const bridge={stageReview:true,completeJson:async req=>{
    const payload=JSON.parse(req.prompt)
    calls.push(payload)
    if(!payload.errors.length)return {decision:'pass',issues:[],patches:[]}
    const [msg]=payload.errors
    assert.equal(payload.errors.length,1,payload.errors.join())
    assert.match(msg,/^B .*spatial_lock\.asymmetry\[0\]\.absent.*左手未持证/u)
    assert.doesNotMatch(msg,/change_evidence/u)
    const path=JSON.parse(msg.match(/补丁路径 (\[.*?\])。/u)[1])
    assert.deepEqual(path,['shots',1,'spatial_lock','asymmetry',0,'absent'])
    return {decision:'repair',issues:[msg],patches:[{path,basis:'source',value:badge.absent}]}
  }}
  const result=await reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),selection:{provider:'fixture',model:'offline'},
    bridge,autoDraft:true,vendor:'seedance25@vercel-gateway',checkShot:()=>[],
    batch:[next,insert],gripHistory:[first],draft:{shots:[insert,next]}})
  assert.equal(calls.length,2)
  assert.deepEqual(calls[1].errors,[])
  assert.equal(result.report.status,'passed')
  assert.deepEqual(result.draft.shots[1],shot('B',next.action,[badge]))
  assert.deepEqual(spatialSequence([first,shot('B',next.action,[badge,pen])]),[])
})

test('换手须在对应数组项逐字引用，错误层级、跨句、反向机位和否定句均无效',()=>{
  const changed={...badge,side:'left',feature:'左手拿工作证',absent:'右手未持证'}
  const other={...badge,owner:'同事'}
  const check=(action,cue,root)=>{
    const after=shot('B',action,[other,{...changed,change_evidence:cue}])
    after.spatial_lock.change_evidence=root
    return spatialSequence([first,after])
  }
  const move='小吴换手拿工作证'
  for(const errors of [check(move,undefined,move),check(move,'移到左手'),
    check(move+'，交给同事',move+'，交给同事'),check('小吴没有换手','换手'),check('摄影机换到左侧','换到左侧')]){
    assert.deepEqual(errors[0].path,['spatial_lock','asymmetry',1,'change_evidence'])
    assert.match(errors[0].message,/spatial_lock\.asymmetry\[1\]\.change_evidence.*单个分句/u)
  }
  assert.deepEqual(check(move,move),[])
})

const pass={decision:'pass',issues:[],patches:[]}
const review=(draft,inspect,other={})=>reviewCrewBatch({
  role:ROLES.find(r=>r.id==='04'),selection:{provider:'fixture',model:'offline'},autoDraft:true,
  vendor:'seedance25@vercel-gateway',draft,batch:draft.shots,checkShot:()=>[],
  bridge:{stageReview:true,completeJson:req=>inspect(JSON.parse(req.prompt))},...other})

test('分持两物时只解包单值，不自动对调排除项，复核须纠正两处且保留原始记录',async()=>{
  const earlier=shot('X','小吴取下工作证',[{...badge,feature:'右手取下并持有一张工作证',absent:['工作证']}])
  const later=shot('Y','小吴左手接住钢笔，右手仍拿工作证',[
    {...badge,feature:'右手持有一张工作证',absent:['钢笔']},{...pen,absent:['工作证']}
  ])
  later.spatial_lock.cut_type='reframe'
  later.spatial_lock.transition_reason='转向手部接触点'
  const initial={status:'REVIEW',shots:[earlier,later]}
  const original=structuredClone(initial)
  const {draft,report}=await review(initial,({draft,errors})=>{
    if(!errors.length)return pass
    assert.equal(errors.length,2,errors.join())
    assert.equal(draft.shots[0].spatial_lock.asymmetry[0].absent,'工作证')
    assert.deepEqual(draft.shots[1].spatial_lock.asymmetry.map(r=>r.absent),['钢笔','工作证'])
    return {decision:'repair',issues:errors,patches:errors.map((e,i)=>{
      assert.match(e,/持物冲突/u)
      const path=JSON.parse(e.match(/补丁路径 (\[.*?\])。/u)[1])
      assert.deepEqual(path,['shots',1,'spatial_lock','asymmetry',i,'absent'])
      return {path,basis:'source',value:i?'钢笔':'工作证'}
    })}
  })
  assert.deepEqual(initial,original)
  assert.equal(report.attempts,2)
  const lock=draft.shots[1].spatial_lock
  assert.equal(sideText(lock),'小吴自身仅右手持有一张工作证，左手无工作证；小吴自身仅左手接住钢笔，右手无钢笔')
  assert.deepEqual(spatialBodyErrors(sideText(lock),lock),[])
  const right=lock.asymmetry[0]
  const mismatch=patch=>spatialSequence([draft.shots[0],shot('Y','',[{...right,...patch}])])
  assert.ok(mismatch({feature:'右手持有两张工作证'}).length)
  assert.ok(mismatch({side:'left'}).length)
  assert.ok(mismatch({absent:'胸牌'}).length)
})

test('已有对侧否定不加第二个“无”，不省略原有数量和限定词',async()=>{
  const load={...pen,feature:'左手拎着1个旧提桶，桶盖紧闭',absent:['右手未持提桶']}
  const knock={...badge,feature:'右手握拳敲击铁门',absent:['左手未敲门']}
  const result=await review({shots:[shot('Z','小吴敲门',[load,knock])]},()=>pass)
  const lock=result.draft.shots[0].spatial_lock
  assert.equal(sideText(lock),'小吴自身仅左手拎着1个旧提桶，桶盖紧闭，右手未持提桶；小吴自身仅右手握拳敲击铁门，左手未敲门')
  assert.deepEqual(spatialBodyErrors(sideText(lock),lock),[])
  assert.ok(spatialBodyErrors(sideText(lock).replace('左手未敲门','左手敲门'),lock).length)
  assert.match(spaceErrors(shot('Z','',[{...badge,absent:'右手未持证'}])).join(),/不能否定本侧/u)
  assert.equal(sideText({asymmetry:[{...badge,absent:'无工作证'}]}),'小吴自身仅右手拿工作证，左手无工作证')
  assert.deepEqual(spaceErrors(shot('Z','',[{...badge,absent:'钢笔'},{...pen,owner:'另一个人'}])),[])
})

test('多值、歧义、错物、锁定或审批记录必须保留原数组并阻断自动放行',async()=>{
  const make=(absent=['工作证'])=>({status:'REVIEW',shots:[shot('A','小吴右手拿工作证',[{...badge,absent}])]})
  const examples=[[],['工作证','钢笔'],[['工作证']],[null],[''],['工作证或胸牌'],['钥匙']].map(make)
  for(const change of [
    d=>{d.approved=true},d=>{d.shots[0].locked=true},d=>{d.shots[0].spatial_lock.field_decisions={}},
    d=>{d.shots[0].spatial_lock.asymmetry[0].status='APPROVED'},
    d=>{d.shots[0].spatial_lock.asymmetry.push({...badge,absent:'证件'})}
  ]){
    const d=make()
    change(d)
    examples.push(d)
  }
  for(const d of examples){
    const original=structuredClone(d)
    await assert.rejects(review(d,({draft,errors})=>{
      assert.deepEqual(draft,original)
      assert.match(errors.join(),/absent 必须是单个非空字符串，不能用数组/u)
      return pass
    }),{code:'STAGE_REVIEW_BLOCKED'})
    assert.deepEqual(d,original)
  }
})

test('已标注耳侧和对侧完整否定句只表达一次，反向佩戴仍报错',async()=>{
  const {sideIssues}=await import('../src/production/scene-space.mjs')
  const item={owner:'父亲',part:'右耳',side:'right',feature:'佩戴一只新助听器',absent:'左耳没有助听器'}
  const lock={asymmetry:[item]}
  assert.equal(sideText(lock),'父亲自身仅右耳佩戴一只新助听器，左耳没有助听器')
  assert.deepEqual(spatialBodyErrors(sideText(lock),lock),[])
  for(const change of [{part:'左耳'},{absent:'右耳没有助听器'}])assert.ok(sideIssues({asymmetry:[{...item,...change}]}).length)
})

test('英译全镜单复数与限定排次一致，忽略对白、别排、否定与未限定范围',async()=>{
  const {rowCountErrors}=await import('../src/production/scene-space.mjs')
  const plan={furniture:[{name:'最后一排旧课桌',count:1}]}
  for(const bad of ['east of the last row of old desks', 'beside the old desks in the last row','back-row desks']){
    assert.equal(rowCountErrors(bad,plan).length,1)
    assert.equal(spatialBodyErrors('Only 1 desk in the last row. Tone & Style: '+bad+'.',{layout:plan},x=>x,'en').length,1)
  }
  for(const neutral of ['desks in the first row','the old desk in the last row','the other desks','"desks in the last row"','no extra desks in the last row','a row of desks'])assert.deepEqual(rowCountErrors(neutral,plan),[])
  assert.deepEqual(rowCountErrors('last row of desks',{furniture:[{name:'最后一排旧课桌',count:2}]}),[])
})
