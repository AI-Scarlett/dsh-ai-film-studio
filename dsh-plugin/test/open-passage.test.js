import test from 'node:test'
import assert from 'node:assert/strict'
import {layoutErrors,layoutText,countConflicts,spaceErrors} from '../src/production/scene-space.mjs'
import {doorEvidence} from '../src/crew/spatial.mjs'
const site=(extra={})=>({
  points:{中堂门洞:[1,1]},furniture:[],slots:[],landmarks:['中堂门洞'],
  openings:[{place:'中堂门洞',kind:'门洞',operation:'无门扇常开',passable:true,...extra}]
})
test('明确无扇常开通道可通行，门框固定不等于封闭，空镜回读不误报',()=>{
 for(const data of [{},{kind:'门',operation:'固定门框，无门扇，常开'},{operation:'始终敞开，无门扇'}]){
  const p=site(data)
  assert.deepEqual(layoutErrors(p),[])
  assert.deepEqual(countConflicts(layoutText(p)+'。穿过中堂门洞。',p),[])
  for(const verb of ['打开','合上','敲响','拉开'])assert.match(countConflicts(verb+'中堂门洞',p).join(),/开合方式与场景不符/u)
  assert.match(spaceErrors({scene_id:'S1',action:'通过中堂门洞',spatial_lock:{layout:p,door:{id:'中堂门洞',from:'open',to:'open'}}}).join(),/门扇交互/u)
 }
})
test('地标名不能证明开合方式，封闭、缺依据、窗洞和伪布尔值均拦截并指定返修字段',()=>{
 for(const [extra,reason] of [
  [{operation:'固定'},/operation/],[{operation:'无门扇常开，推开'},/operation/],
  [{kind:'固定隔断'},/passable/],[{kind:'门',operation:'不可开启'},/passable/],
  [{kind:'窗',operation:'固定'},/passable/],[{passable:'true'},/passable/],[{passable:false},/passable/],
  [{kind:'过道'},/kind/],[{place:'无坐标'},/place/],[{operation:'无门扇'},/operation/]
 ])assert.match(layoutErrors(site(extra)).join(),reason)
 assert.match(countConflicts('中堂门洞变成一扇门',site()).join(),/门窗性质/u)
})
test('无门扇描述不增派门扇，之后真实的敲门仍可见',()=>{
 assert.doesNotMatch(doorEvidence('无门扇的门洞，门框固定'),/门扇/u)
 assert.match(doorEvidence('穿过没有门扇的门洞，再敲门'),/敲门/u)
 assert.match(doorEvidence('门扇缓缓摆动'),/门扇/u)
})
