import assert from 'node:assert/strict'
import test from 'node:test'
import {storyRoute,prepareStory} from '../src/production/story-first.mjs'
import {parseSource} from '../src/production/source.mjs'
import {resolveProductionOptions} from '../src/production/defaults.mjs'
import {contentHash} from '../src/production-spec.mjs'

const options=resolveProductionOptions({options:{storyMode:'faithful',inputKind:'prose',targetSec:32}})
const prose=text=>storyRoute({text},options)
const error={code:'PRODUCTION_INPUT'}
const seed='客曰：「舟何往？」翁指西山，遂解缆。'

test('独立原文进入忠实故事，保留原文摘要与时长，不把古文引语提示和后续动作锁成对白',()=>{
  assert.equal(parseSource(seed).type,'screenplay')
  for (const text of [seed,'曰：「归。」其子乃去。','童子曰：“雪止矣。”老妪叹曰：“未也。”',
    '门上书：「请止步。」客乃退。','或云：「其人好学。」','：三更矣。','城外雨急，舟人系缆。',
    '客曰：「舟何往？」翁答：「西山。」','有僧告之云：「归。」',
    '客至，烹茶。\r\n翁笑曰：「客引『归去』之诗，何也？」\r\n客乃笑而不答。']){
    const f=prose(text)
    assert.equal(f.mode,'faithful')
    assert.equal(f.sourceType,'story')
    assert.equal(f.inputKind,'prose')
    assert.equal(f.targetSec,32)
    assert.equal(f.analysis,false)
    assert.equal(f.approved,false)
    assert.deepEqual(f.locked,[])
    assert.equal(f.sourceHash,contentHash(text))
    assert.equal(f.stage,'intake')
  }
})

test('原文分流要求独立忠实入口，不能覆盖编辑、限定改编、项目或预算',()=>{
  for (const storyMode of ['auto','original','direct',undefined])
    assert.throws(()=>storyRoute({text:seed},{...options,storyMode}),error)
  for (const extra of [{edits:{C1:{}}},{projectId:'saved'},{sourceRunId:'old'}])
    assert.throws(()=>storyRoute({text:seed,...extra},options,{project_id:'saved',brief:seed}),error)
  for (const extra of [{adaptationBrief:'改换地点'},{dialogueChanges:{D1:'去。'}},{locks:{camera:true}},
    {locks:{shotCount:true}},{locks:{shotDuration:true}},{targetSec:0},{custom_budget_override:{max_core_props:0}}])
    assert.throws(()=>storyRoute({text:seed},{...options,...extra}),error)
})

test('古文段中换人转述或动作引出下一句，不会单凭冒号改判为角色名',()=>{
  for(const beginning of ['渔舟泊岸。童子上前，问道','童子曰']){
    for(const continuation of ['僧云：「舟已去。」','乃更将出帘下看：「必有错。」']){
      const text=beginning+'：「舟何在？」'+continuation+'行者乃还。'
      const flow=prose(text)
      assert.equal(flow.sourceHash,contentHash(text))
      assert.equal(flow.sourceType,'story')
      assert.deepEqual(flow.locked,[])
    }
  }
  assert.throws(()=>prose('客曰：「止。」阿林（焦急）：「不。」'),error)
})

test('原文模式拒绝已有剧本、明确说话人、显式锁词、分镜、时间轴和拉片证据',()=>{
  for (const text of ['','第一场\n'+seed,'剧本正文\n'+seed,'第一幕\n他出门。','### 场景一\n'+seed,'【人物】客、舟子\n'+seed,
    '客：「去矣。」','阿云：我在。','阿林说：“等等。”','老翁（叹）：「迟了。」','旁白：'+seed,
    '童子曰：「迟矣。」 LOCKED','[对白]老翁：迟矣。','镜头 1\n'+seed,'S01 客至。',
    '1 0-8 客至。','1 0秒–8秒 客至。','00:00.0–00:08.0 客至。','[0s-8s] 客至。','[00:00 - 00:08] 客至。',
    '模块一：视频故事类型反推\n'+seed,seed+'\n客：且住。','分镜脚本\n'+seed,'客曰：「止。」阿林：不。',
    '时间：00:00-00:10\n'+seed,'00:01 客曰：「归。」','S03|0–3s|客至','第 1 场\n'+seed,
    '场次剧本\n'+seed,'【场次】城外','王曰：「止。」\n[画面]小王转头。'])
    assert.throws(()=>prose(text),error,text)
})

test('原文标记不污染同一任务下游剧本解析，标准剧本仍锁定真实角色和台词',()=>{
  const text='第一场\n翁拊舟。\n客（问）：「舟何往？」'
  assert.equal(storyRoute({text},{}),undefined)
  const standard=storyRoute({text},{storyMode:'faithful'})
  assert.deepEqual(standard.locked.map(d=>[d.speaker,d.text]),[['客','舟何往？']])
  const parsed=parseSource(text,options)
  assert.equal(parsed.type,'screenplay')
  assert.equal(parsed.events.length,2)
  assert.deepEqual(parsed.dialogues.map(d=>[d.speaker,d.text]),[['客','舟何往？']])
})

test('复跑原文变化，仍在故事开发之前拦截',async()=>{
  await assert.rejects(prepareStory({storyFlow:prose(seed),options,text:seed+' '},null),/原稿已变化/)
})

test('单段古文的匿名追述与书信称呼不把整段锁成台词，明确发言仍受保护',()=>{
  for(const text of ['李某云：昔年曾过此桥，见二客冒雨。明日客去，遗伞于道。','敬白诸父老等：切闻乡里新建义仓，余愿捐米。谨此再拜。']){
    const p=prose(text)
    assert.equal(p.sourceType,'story')
    assert.equal(p.sourceHash,contentHash(text))
    assert.deepEqual(p.locked,[])
    assert.equal(storyRoute({text},{storyMode:'faithful'}).locked.length,1)
  }
  for(const text of ['阿云：昔年曾过此桥，见二客冒雨。明日客去。','王某云：我这就来。','王某云：「往岁游京，遇雨。」他笑道。',
    '王某云：往岁游京，客来。阿林：且住。','王某云：往岁游京，客来。\n阿林：且住。','王某云（低声）：往岁游京，客来。明日客去。',
    '敬白：切闻此事，客来。谨此再拜。','敬白诸父老等：我这就来。','敬白诸父老等：切闻此事，客来。阿林：且住。'])
    assert.throws(()=>prose(text),error,text)
})

test('单段古文叙事中的问答、署名转述和自述按原稿核实，保留后文和引语',()=>{
 for(const text of [
  '郡守问司马：「可以行乎？」司马因拱手而言曰：「可也。」郡守乃去。',
  '唐王明云：「桥败，行人不得渡。明年，桥成。」县志亦载其事，乡人至今称之。',
  '周子言：见二客行至林中，其一失履。天色已晚，二人乃相扶而归。次日过桥，得履于溪边。',
  '王郎中常说：顷居城西，有一古寺。每逢月夜，钟声即起。翌日询之，乃知其故。',
  '孙文自言：少时游京西，暮止店中。店主谓曰：「客勿夜行。」翌日遂归。'
 ]){
  const f=prose(text)
  assert.equal(f.sourceHash,contentHash(text))
  assert.equal(f.sourceType,'story')
  assert.deepEqual(f.locked,[])
  assert.ok(storyRoute({text},{storyMode:'faithful'}).locked.length)
 }
})
test('人名中含云、问、言不能解除单行台词、舞台提示或第二个说话人的保护',()=>{
 for(const text of [
  '张晓云：「天冷，先走吧。明天再来。」','陆问天：「好。」小周：「回见。」',
  '张晓云：我知道了，马上过来。今天天冷，我们一起回家。你先在这里等我，我很快就到。',
  '王某云：「往岁游京，遇雨。」他笑道。','老师问学生（低声）：「好吗？」学生答曰：「好。」老师微笑。',
  '郡守问司马：「可以行乎？」司马曰：「可也。」郡守乃去。小明：「好。」',
  '孙文自言：少时游京西，暮止店中。店主：「客勿夜行。」翌日遂归。',
  '孙文自言：少时游京西，暮止店中。店主谓曰：「客勿夜行。」翌日遂归。\n阿云：我走了。'
 ])assert.throws(()=>prose(text),error,text)
})
