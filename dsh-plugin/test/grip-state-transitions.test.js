import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gripConflicts} from '../src/crew/grip-continuity.mjs'

const cast=[{id:'A',name:'邻居大娘',aliases:['王姨']},{id:'B',name:'小陈'}]
function row(shot_id,prop_handoff='',action=''){
  return {shot_id,scene_id:'S',prop_handoff,action,spatial_lock:{positions:[
    {character_id:'A',screen_side:'left'},{character_id:'B',screen_side:'right'}
  ]}}
}
const a=row('A','菜篮仍由大娘右手拎在近景下缘之外，大娘左手拿着钢笔')
const b=row('B','大娘左手持续拎着菜篮')
const check=(transition,start=a,end=b)=>gripConflicts([start,transition,end],cast)

test('放下、换手只作用于对应的人和物，不能清空其他可见角色或同一人的另一件物品',()=>{
  for(const action of ['小陈放下钢笔','小陈把菜篮换到左手','大娘放下钢笔','大娘换手拿钢笔','大娘放下菜篮套','小陈松手']){
    const issues=check(row('X','',action))
    assert.deepEqual(issues.map(c=>c.previousId),['A'],action)
  }
  const issues=check(row('X','大娘放下钢笔'),a,row('C','大娘左手仍拎菜篮，大娘右手仍拿钢笔'))
  assert.equal(issues.length,1)
  assert.match(issues[0].message,/菜篮/u)
})
test('实名、别名、明确接力、单物换手与跨插镜的实际交接生效',()=>{
  for(const action of ['大娘把菜篮换到左手','王姨将菜篮递给小陈','小陈接过菜篮','邻居大娘放下了菜篮','王姨把菜篮交给小陈']){
    assert.deepEqual(check({...row('X','',action),scene_id:'insert'}),[],action)
  }
  assert.deepEqual(check(row('X','王姨换手'),row('A','大娘右手拎着菜篮')),[])
})
test('引文、否定、意图及镜头指令不能重置状态，真实跳时仍重置',()=>{
  for(const action of ['大娘说：“次日我会放下菜篮。”','〈大娘换手拎菜篮〉','大娘没有把菜篮交给小陈','大娘准备放下菜篮','机位移到左手','不发生交接','小陈问「大娘放下菜篮了吗？」']){
    assert.equal(check(row('X','',action)).length,1,action)
  }
  assert.deepEqual(check(row('X','','次日天亮')),[])
})
test('同一镜两侧都声称持续持有时只报告一次，不把争议记录传播到后镜或改写原稿',()=>{
  const claims=['大娘左手始终握着菜篮','王姨右手持续持有菜篮','大娘左手始终握着菜篮']
  for(const parts of [claims,[...claims].reverse(),[claims[1],claims[0]]]){
    const shots=[row('X',parts.join('， ')),b],saved=structuredClone(shots)
    const issues=gripConflicts(shots,cast)
    assert.deepEqual(issues.map(c=>[c.shotId,c.field]),[['X','prop_handoff']])
    assert.match(issues[0].message,/菜篮.*左手.*右手.*核对/u)
    assert.deepEqual(shots,saved)
  }
})
test('双手、两件同名物品、镜内交接、非持续描述与普通重复记录不报左右冲突',()=>{
  const claims='大娘左手始终拎菜篮，大娘右手仍拎菜篮'
  for(const action of ['大娘双手拎着菜篮','王姨拎着两个菜篮','大娘把菜篮换到右手','大娘用左右手共同提着菜篮']){
    assert.deepEqual(gripConflicts([row('X',claims,action),b],cast),[],action)
  }
  for(const state of ['大娘双手拎着菜篮','大娘右手拿着菜篮，大娘左手仍拎菜篮','大娘左手仍拎菜篮，大娘左手仍拎菜篮']){
    assert.deepEqual(gripConflicts([row('X',state),b],cast),[],state)
  }
  assert.deepEqual(check(row('X','大娘双手拎着菜篮')),[])
  assert.equal(gripConflicts([row('X',claims,'小陈双手提着钢笔')],cast).length,1)
})
test('离场需逐字对应本人的物理离场，离场镜不再播种该人持物，出画仍保留',()=>{
  function leave(action,cue,who=0){
    const transition=row('X','大娘右手拎菜篮',action)
    transition.spatial_lock.positions[who].exit_evidence=cue
    return transition
  }
  assert.deepEqual(check(leave('王姨走出院子。','走出院子')),[])
  for(const middle of [leave('王姨没有走出院子','走出院子'),leave('小陈走出院子','走出院子'),
    leave('小陈走出院子','走出院子',1),leave('大娘走出画面','走出画面'),leave('大娘看向门外','离场'),
    leave('小陈说“王姨走出院子”','走出院子')]){
    assert.equal(check(middle).length,1,middle.action)
  }
  const next=leave('王姨离场','离场')
  assert.equal(check(next,row('A','小陈左手持有钢笔'),row('B','小陈右手仍持钢笔')).length,1)
})
test('换手后的明确落点从新一镜继承，无关物件换手不清除原物',()=>{
  const one=row('A','大娘右手拎着菜篮')
  assert.equal(check(row('X','','大娘把雨伞换到左手'),one).length,1)
  const move=row('X','王姨左手提着菜篮','大娘把菜篮换到左手')
  assert.deepEqual(check(move,one),[])
  assert.deepEqual(check(move,one,row('Y','大娘右手仍拎着菜篮')).map(c=>c.previousId),['X'])
  const take=row('X','小陈左手拿着菜篮','小陈接过菜篮')
  assert.deepEqual(check(take,one),[])
  assert.deepEqual(check(take,one,row('Y','小陈右手仍拎着菜篮')).map(c=>c.previousId),['X'])
})

test('挂放后跨反应镜延续，禁止重复松手，重取、换物、跳时与否定句例外',async()=>{
  const {releaseConflicts}=await import('../src/crew/grip-continuity.mjs')
  const first=row('S8','挂稳后松手','许晴轻轻把笑脸挂件挂在空花桶边沿')
  const last=row('S10','许晴确认挂稳后松手','许晴把笑脸挂件留在空花桶边沿')
  const check=(insert='',end=last)=>releaseConflicts([first,row('S9','',insert),end],new Map([['S8',first],['S10',end]]))
  assert.match(check('林秋看着许晴的手')[0],/S10 S8.*笑脸挂件/u)
  assert.equal(check('',{...last,prop_handoff:'许晴再次松手'})[0].includes('S10'),true)
  for(const s of ['许晴重新拿起笑脸挂件','次日'])assert.deepEqual(check(s),[])
  for(const s of ['不再松手','林秋松手','早已松手','她问“松手了吗”','挂件晃停'])assert.deepEqual(check('',{...last,prop_handoff:s}),[])
  assert.deepEqual(check('',{...last,action:'许晴把钥匙留在空花桶边沿'}),[])
})

test('接触点按登记图投影，隐藏、画外、多个视角、同名和单纯看向分开判断',async()=>{
  const {contactErrors}=await import('../src/crew/semantic-review.mjs')
  const view={eye:[1,-3],target:[1,0],hfov:24},wide={...view,hfov:70}
  const layout={points:{空花桶位:[-1,1],备用位:[2,0]},slots:[{place:'空花桶位',item:'花桶'}]}
  const check=(extra={},action='许晴轻轻把笑脸挂件挂在空花桶边沿')=>
    contactErrors({shot_id:'S8',spatial_lock:{layout,view,...extra}},{action})
  assert.match(check()[0],/空花桶位.*取景外/u)
  assert.deepEqual(check({view:wide}),[])
  assert.deepEqual(check({cuts:[{...wide,at:2}]}),[])
  assert.equal(check({view:{...wide,hidden:{空花桶位:'有人挡住'}}}).length,1)
  for(const s of ['她看向空花桶','没把挂件挂在空花桶边','她说“挂在空花桶边”','画外把挂件挂在空花桶边'])assert.deepEqual(check({},s),[])
  const lock={layout,view,positions:[{character_id:'A',world_mark:'演员位'}]}
  layout.points.演员位=[1,0]
  const [issue]=contactErrors({shot_id:'S8',spatial_lock:lock},{character_ids:['A'],action:'把笑脸挂在空花桶上'})
  assert.match(issue,/试算候选 target=.*hfov=/u)
  assert.equal(lock.view.hfov,24)
  assert.deepEqual(lock.view.target,[1,0])
  layout.slots.push({place:'备用位',item:'花桶'})
  assert.deepEqual(check(),[])
})
