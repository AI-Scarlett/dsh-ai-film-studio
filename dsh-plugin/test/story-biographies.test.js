import test from 'node:test'
import assert from 'node:assert/strict'
import {bioVersion,bioErrors,checkedBios} from '../src/story-biographies.mjs'
import {writeScreenplay} from '../src/ai.mjs'

const body='桥边修车的老罗把伞往女孩那边挪了挪。她收起钞票，翻过伞柄，发现刻着家里的门牌号码。广播员在喊她的名字。'
const cast=[{name:'老罗',tier:'A',portrait:'左手沾着机油',background:'修车铺',inner:'怕被认出却想相认',choice:'让出伞',relationships:'隐瞒身份',behavior:'推伞时藏起左手',evidence:'把伞往女孩那边挪了挪'},
  {name:'女孩',tier:'B',inner:'留心身世线索',behavior:'翻看伞柄',evidence:'翻过伞柄'},
  {name:'广播员',tier:'C',behavior:'扩音器呼名',evidence:'广播员在喊她的名字'}]
const story={body,character_bios:cast,bio_version:bioVersion(body,cast)}
const model={provider:'local',model:'test'}
test('main, supporting and voice roles have distinct obligations, no invented childhood required',()=>{
  assert.deepEqual(bioErrors(cast,body,cast),[])
  assert.deepEqual(bioErrors([{...cast[0],background:''}],body),[])
  for(const key of ['name','portrait','choice','behavior','relationships','inner','evidence'])
    assert.ok(bioErrors([{...cast[0],[key]:''}],body).length,key)
  assert.ok(bioErrors(cast.slice(1),body,cast).length)
  assert.ok(bioErrors(cast,body,[{...cast[0],tier:'B'},...cast.slice(1)]).length)
  assert.ok(bioErrors(cast.map(c=>({...c,tier:'C'})),body).length)
  assert.ok(bioErrors([...cast,cast[1]],body).length)
  assert.ok(bioErrors([{...cast[0],evidence:'从未写过'}],body).length)
  assert.throws(()=>checkedBios(story,body+'。'),{code:'STALE_STORY'})
  assert.throws(()=>checkedBios({...story,character_bios:[{...cast[0],inner:'改变了'}]},body),{code:'STALE_STORY'})
})
test('saved preview drives creation and revision and rejects same-text stale biographies before sending',async()=>{
  const saved={brief:body,story_development:{status:'STORY_DRAFT',bible:story}}
  const base={model,project_id:'p',readProject:async()=>saved}
  const calls=[]
  const bridge={async complete(r){calls.push(r);throw Error('end of capture')}}
  for(const mode of ['create','revise']){
    await assert.rejects(writeScreenplay(bridge,{...base,mode,body:'已生成剧本'}),/end of capture/)
    assert.ok(calls.at(-1).prompt.includes(body))
    assert.match(calls.at(-1).prompt,/推伞时藏起左手/)
  }
  const other=[{...cast[0],inner:'相反'}]
  for(const patch of [{synopsis:'不同正文'},{story:{body,character_bios:other,bio_version:bioVersion(body,other)}}])
    await assert.rejects(writeScreenplay(bridge,{...base,...patch}),{code:'STALE_STORY'})
  assert.equal(calls.length,2)
})

test('local project preserves the quick writer source and cast, and invalidates the pair on new input',async t=>{
  const {createLocalBackend}=await import('../src/local-backend.mjs')
  const {mkdtemp}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {removeTempDir}=await import('./helpers/temp-cleanup.mjs')
  const dir=await mkdtemp(join(tmpdir(),'film-bios-'))
  t.after(()=>removeTempDir(dir,{recursive:true,force:true}))
  const backend=createLocalBackend({localDataDir:dir})
  await backend.open()
  const brief='修车匠在桥边认出女儿。'
  const project=await backend.callGateway({method:'POST',path:'/api/projects',body:{name:'旧伞',brief}})
  const call=(method,body)=>backend.callGateway({method,body,path:'/api/projects/{project_id}',args:{project_id:project.project_id}})
  const record={status:'STORY_DRAFT',input:{logline_idea:brief},bible:story}
  await call('PUT',{story_development:record})
  const stored=await call('GET')
  assert.equal(stored.brief,brief)
  assert.equal(stored.story_development.bible.bio_version,story.bio_version)
  const bridge={async complete(req){
    assert.ok(req.prompt.includes(body) && req.prompt.includes(cast[0].inner))
    throw Error('captured')
  }}
  await assert.rejects(writeScreenplay(bridge,{model,project_id:project.project_id,readProject:async()=>stored,mode:'revise',body:'原剧本'}),/captured/)
  await call('PUT',{brief:'另一个故事'})
  assert.equal((await call('GET')).story_development,null)
  await assert.rejects(call('PUT',{story_development:record}),/不匹配/)
})
