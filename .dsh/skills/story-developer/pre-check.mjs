import {runPrecheck} from '../../../dsh-plugin/src/production/precheck-cli.mjs'
import {precheckStoryBible,findBible} from '../../../dsh-plugin/src/production/story-precheck.mjs'
export * from '../../../dsh-plugin/src/production/story-precheck.mjs'

runPrecheck(import.meta.url,raw=>{
  const bible=raw.trimStart().startsWith('{')?JSON.parse(raw):findBible(raw)
  if(!bible || typeof bible!=='object' || Array.isArray(bible))throw Error('需要故事圣经 JSON 对象')
  return precheckStoryBible(bible)
})
