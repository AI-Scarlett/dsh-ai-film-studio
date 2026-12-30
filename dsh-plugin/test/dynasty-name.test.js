import test from 'node:test'
import assert from 'node:assert/strict'
import * as bios from '../src/story-biographies.mjs'
const check=(source,title,name)=>bios.dynastyNameIssues(source,title,[{name}])
test('篇名与纪传开头都指向同一人，朝代混进小传姓名时定位字段',()=>{
 for(const [source,title] of [
  ['唐成敬奇有俊才，诣阙。敬奇奉诏。','成敬奇'],
  ['唐宋令文者有神力。令文来。','宋令文'],
  ['唐辛郁，管城人也，旧名太公。','辛郁'],
  ['唐路励行初任大理丞。','路励行'],
  ['隋薛道衡为聘南使。','薛道衡']
 ]){
  const [issue]=check(source,title,source[0]+title)
  assert.match(issue,/^character_bios\[0\]\.name .*朝代/u)
  assert.ok(issue.includes(title))
  assert.deepEqual(check(source,title,title),[])
 }
})
test('真实姓唐、篇名不明、仅引语出现、无纪传依据及明确自称不提示',()=>{
 for(const [s,t,n] of [
  ['唐伯虎有俊才。','唐伯虎','唐伯虎'],['唐明有俊才。','明','唐明'],
  ['唐小山在门外。','小山','唐小山'],['唐小山有俊才，姓唐名小山。','小山','唐小山'],
  ['他说：「唐小山有俊才。」','小山','唐小山'],['唐小山有俊才。','小山传','唐小山'],
  ['唐小山有俊才。',undefined,'唐小山'],['唐小山有俊才。','小山。','唐小山'],
  ['唐小山有俊才。他道：「我叫唐小山。」','小山','唐小山']
 ])assert.deepEqual(check(s,t,n),[],s)
})
