import test from 'node:test'
import assert from 'node:assert/strict'
import {productionSnapshot,snapshotChanges} from '../src/production/production-evidence.mjs'
import {checkResumeBudget} from '../src/production/automatic.mjs'
import {capabilityFor} from '../src/storyboard/vendor-capabilities.mjs'
import {contentHash} from '../src/production-spec.mjs'

const vendor='minimax-h3@api'
const original=capabilityFor(vendor)
const day=86400000
const base=Date.parse(original.verified_at+'T00:00:00Z')
const expiry=base+((original.evidence_max_age_days||180)+1)*day
function clock(t,ms){
 const Native=Date
 let now=ms
 globalThis.Date=class extends Native{
  constructor(...args){super(...(args.length?args:[now]))}
  static now(){return now}
 }
 t.after(()=>{globalThis.Date=Native})
 return n=>{now=n}
}
function fixture(legacy=false){
 const text='跨日验收',options={vendor,modality:'i2v',targetSec:4,mode:'faithful'},selection={model:'offline',provider:'fixture'}
 const snapshot=productionSnapshot(text,options,selection)
 if(legacy)snapshot.profile.hash=contentHash(capabilityFor(vendor))
 return {text,options,selection,snapshot,createdAt:new Date().toISOString(),usage:{requests:1}}
}
test('跨 UTC 零点只增加资料天数，续跑依据和新旧项目的原始记录不变',t=>{
 const advance=clock(t,base+14*day-1)
 const current=fixture(),legacy=fixture(true),before=structuredClone(legacy)
 const p=capabilityFor(vendor)
 advance(base+14*day)
 const after=capabilityFor(vendor)
 assert.equal(after.evidence.evidence_age_days,p.evidence.evidence_age_days+1)
 p.evidence.evidence_age_days++
 assert.deepEqual(p,after)
 assert.deepEqual(fixture().snapshot,current.snapshot)
 for(const s of [current,legacy]){
  assert.deepEqual(snapshotChanges(s),[])
  assert.equal(checkResumeBudget(s,{options:{maxRequests:5}}),5)
 }
 assert.deepEqual(legacy,before)
})
test('新旧任务跨越资料真实过期日仍阻止续跑',t=>{
 const advance=clock(t,expiry-1)
 const cases=[fixture(),fixture(true)]
 assert.equal(capabilityFor(vendor).evidence.evidence_stale,false)
 advance(expiry)
 assert.equal(capabilityFor(vendor).evidence.evidence_stale,true)
 for(const s of cases){
  assert.deepEqual(snapshotChanges(s),['profile'])
  assert.throws(()=>checkResumeBudget(s,{}),/续跑依据已变化/u)
 }
})
test('旧版跨日兼容不能忽略被改写的限制、哈希或未知历史日期',t=>{
 const advance=clock(t,base+day)
 const cases=[fixture(true),fixture(true),fixture(true),fixture(true)]
 cases[0].snapshot.profile.modes=[]
 cases[1].snapshot.profile.hash='wrong'
 cases[2].createdAt='invalid'
 cases[3].options.vendor='missing'
 advance(base+2*day)
 for(const s of cases)assert.ok(snapshotChanges(s).includes('profile'))
})
