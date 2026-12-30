import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatchRejoin} from '../src/story-utterances.mjs'
const head='他令书童往驿站，',tail='告知掌柜。',old='长者派书童往驿站，告知掌柜。'
const body='过了一日。'+head+tail+'掌柜点头。'
const initial={body:old,events:[old]}
const current={body,events:['过了一日。',head,tail,'掌柜点头。']}
const next={body,events:['过了一日。',head+tail,'掌柜点头。']}
test('本轮新拆开的差遣两句仅原样合回时要求复核，新增开场不改变定位',()=>{
 assert.equal(dispatchRejoin(old,initial,current,next),true)
})
test('原稿已有拆分、另改正文、其他事件、重复原句、旁人行动、引语均不拦截',()=>{
 assert.equal(dispatchRejoin(old,current,current,next),false)
 for(const changed of [{...next,body:old},{...next,events:[head+tail,'掌柜点头。']},{...next,events:['过了一日。',head+tail,'另有变化。']}])
   assert.equal(dispatchRejoin(old,initial,current,changed),false)
 for(const text of [body+head+tail,'他说：「'+body+'」',body.replace(tail,'旁人'+tail)])
   assert.equal(dispatchRejoin(old,initial,{...current,body:text},{...next,body:text}),false)
 assert.equal(dispatchRejoin('长者说：「'+old+'」',initial,current,next),false)
})
