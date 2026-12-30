import test from 'node:test'
import assert from 'node:assert/strict'
import {storyRoute,prepareStory} from '../src/production/story-first.mjs'

// Synthetic intake only. Stop at the first literary review before a verdict.
const prose={storyMode:'faithful',inputKind:'prose',targetSec:32}
const seed='冬日，院门上书：「请留步。」客止，闻有人曰：「慢些。」未见其人，客仍候门外。'
const draft={
  title:'门外',body:'冬日的院门上有一行字〈请留步。〉。\n客人在门外停了下来。\n有人说「慢些。」\n客人没有看见说话的人。\n客人仍等在院门外。',
  ending:'客人仍等在院门外。',events:['院门上有一行字','客人在门外停了下来','客人仍等在院门外'],
  character_bios:[
    {name:'客人',tier:'A',portrait:'院门外的来客',inner:'仍在等待',relationships:'未见说话的人',choice:'留在门外',behavior:'停步',evidence:'客人在门外停了下来'},
    {name:'有人',tier:'C',behavior:'只闻其声',evidence:'有人说「慢些。」'}
  ]
}
async function collect(text,options,sample){
  const storyFlow=storyRoute({text},options)
  const calls=[]
  const done=new Error('synthetic capture complete')
  const bridge={completeJson:async({label,system,prompt})=>{
    calls.push({label,system,input:JSON.parse(prompt)})
    if(calls.length===1 && sample)return structuredClone(sample)
    throw done
  }}
  const state={text,options,storyFlow,selection:{provider:'test',model:'fixture'}}
  await assert.rejects(prepareStory(state,bridge,new AbortController().signal,()=>{},()=>{}),e=>e===done)
  assert.equal(storyFlow.story,undefined)
  return calls
}

test('原文模式首稿与复核同口径，保留明示原话、题字和歧义，允许等义转写与按实分段',async()=>{
  const [writer,review]=await collect(seed,prose,draft)
  assert.match(writer.label,/故事首稿/u)
  assert.equal(review.input.stage,'story_preview')
  assert.equal(writer.input.seed,seed)
  assert.equal(review.input.source.original,seed)
  assert.deepEqual(review.input.source.constraints,writer.input.constraints)
  assert.equal(writer.input.constraints.locked,undefined)
  assert.doesNotMatch(writer.input.constraints.requirement,/对白精炼/u)
  assert.match(writer.input.constraints.requirement,/不预填发言表.*明示发言的原词、归属、声源与顺序/u)
  for(const {system} of [writer,review]){
    assert.match(system,/叙述可等义转写.*明示发言逐句保留原词/u)
    assert.match(system,/题字.*有歧义时保留歧义/u)
    assert.match(system,/五个非空自然段.*五段不要求五个独立事件.*不为分段.*虚构行为/u)
    assert.match(system,/ending 逐字复制本版 body.*events 按序逐字摘录本版 body.*evidence 也逐字引自本版 body/u)
    assert.doesNotMatch(system,/都要落到可见动作|对白可改写/u)
  }
  assert.match(review.system,/退回.*指明原文依据.*不强求复现叙述字面/u)
  assert.deepEqual(review.input.errors,[])
  assert.deepEqual(review.input.draft,draft)
  assert.deepEqual(review.input.check_columns,{C1:4,C2:3})
})

test('原稿里的字句不能冒充本版正文的事件、小传引文或结尾',async()=>{
  const stale=structuredClone(draft)
  stale.events[0]='院门上书'
  stale.character_bios[0].evidence='未见其人'
  stale.ending='客仍候门外。'
  const [,review]=await collect(seed,prose,stale)
  const errors=review.input.errors.join()
  assert.match(errors,/正文或结尾/u)
  assert.match(errors,/events\[0\].*逐字/u)
  assert.match(errors,/character_bios\[0\].*evidence/u)
  assert.equal(review.input.check_columns,undefined)
})

test('普通忠实剧本仍传递已锁定的实名发言，保持原始写作提示',async()=>{
  const [writer]=await collect('第一场\n客：“慢些。”',{storyMode:'faithful',targetSec:32})
  assert.equal(writer.input.constraints.locked[0].text,'慢些。')
  assert.match(writer.input.constraints.requirement,/已给发言必须原序原词/u)
  assert.match(writer.system,/都要落到可见动作/u)
  assert.doesNotMatch(writer.system,/独立原文忠实转写/u)
})

import {storyUtterances,proseLabelCues} from '../src/story-utterances.mjs'
import {speechEstimate,speechFloor} from '../src/story-adaptation.mjs'
import {oiiSpeechSeconds} from '../src/production/speech-clock.mjs'

test('忠实原文审校的发声下限只计实际发言，不将动作、题字和叙述当成旁白',async()=>{
  const [,review]=await collect(seed,prose,draft)
  assert.deepEqual(review.input.source.timing,{targetSec:32,turns:1,speechFloorSec:oiiSpeechSeconds({text:'慢些。'})})
  assert.match(review.system,/不能将全文字数除以语速判超时/u)
  assert.doesNotMatch(review.system,/超出预算须压缩/u)
  assert.deepEqual(speechEstimate('动作'.repeat(300)+'〈「题字」〉'),{turns:0,speechFloorSec:0})
})
test('内引号不截断外句，连续两句独立计时，偏移与事件定位一致',()=>{
  const a='甲『乙』丙',b='丁',body='𠮷〈“题字”〉「'+a+'」『'+b+'』'
  const {turns,errors}=storyUtterances(body)
  assert.deepEqual(errors,[])
  assert.deepEqual(turns.map(t=>t.text),[a,b])
  assert.deepEqual(turns.map(t=>t.index),[body.indexOf('「'),body.lastIndexOf('『')])
  assert.equal(speechFloor(body),Number((oiiSpeechSeconds({text:a})+oiiSpeechSeconds({text:b})).toFixed(3)))
  assert.equal(speechEstimate(body).speechFloorSec,speechFloor(body))
})
test('错配、跨段及空引号无可信估时，不能按零发声通过',async()=>{
  for(const body of ['「甲』','「甲\n乙」','甲」','「  」','「甲『乙」','〈题字']){
    assert.ok(storyUtterances(body).errors.length)
    assert.equal(speechEstimate(body).speechFloorSec,null)
  }
  const [,review]=await collect(seed,prose,{...draft,body:draft.body.replace('慢些。」','慢些。』')})
  assert.equal(review.input.source.timing.speechFloorSec,null)
  assert.match(review.input.errors.join(),/成对标注/u)
})

test('末句不同只提示对应字段，原文角色不得编造相貌补齐 portrait',async()=>{
  const [writer,review]=await collect(seed,prose,{...draft,ending:'不匹配。'})
  for(const r of [writer,review])assert.match(r.system,/portrait 必填.*不编造相貌/u)
  assert.equal(review.input.errors.length,1)
  assert.match(review.input.errors[0],/ending.*body 末句/u)
  assert.doesNotMatch(review.input.errors[0],/重复输入/u)
})

import {groupSpeechCues} from '../src/story-utterances.mjs'
test('群称提示只按外层发言出现顺序取证，不接管人名、内引语、题字或无法配对的原话',()=>{
  const text='阮咸云：「可。」丞相曰：「曾闻，皆曰『然』。」题〈咸云「可。」〉。咸云「可。」皆曰：“可。”'
  assert.deepEqual(groupSpeechCues(text),[{turn:3,cue:'咸云'},{turn:4,cue:'皆曰'}])
  for(const plain of ['阮咸云：「善。」','阮咸曰：「善。」','丞相曰：「然。」','咸云：「未完。','甲：「咸云。」','门上书〈咸云「善」〉','宾客曰：「然。」']){
    assert.deepEqual(groupSpeechCues(plain),[])
  }
})
test('群称线索交给首稿和独立复核共同判断，不造实名发言锁',async()=>{
  const [writer,review]=await collect('众人同至，咸云「慢些。」',prose,draft)
  assert.deepEqual(writer.input.constraints,review.input.source.constraints)
  assert.match(writer.input.constraints.requirement,/咸云.*同名人物.*群体未指明/u)
  assert.equal(writer.input.constraints.locked,undefined)
  const [plain]=await collect('阮咸云「慢些。」',prose)
  assert.doesNotMatch(plain.input.constraints.requirement,/群体未指明/u)
})
test('独立古文行首群称需成对引号，剧本标签和明示锁词继续拦截',()=>{
  for(const text of ['咸云：「可也。」','皆云：“然。”','俱言：「未可。」']){
    assert.deepEqual(storyRoute({text},prose).locked,[])
  }
  for(const text of ['咸云：我来了。','咸云：「未完。','阿云：「去吧。」','第一场\n咸云：「善。」','咸云：「无妨。」 LOCKED','皆云（哭）：「是。」'])
    assert.throws(()=>storyRoute({text},prose),{code:'PRODUCTION_INPUT'})
})

import {identicalQuoteCount} from '../src/story-utterances.mjs'
test('逐字比对拒绝漏句、增句、错序、残缺引号和切句，标题与内引号不增加发言数',()=>{
 const a='甲「我说『不』。」乙「好。」',body='甲说「我说『不』。」\n乙答「好。」'
 const rows=(...texts)=>[{speech:texts.map(text=>({text}))}]
 const exact=rows('我说『不』。','好。')
 assert.equal(identicalQuoteCount(a,body,exact),2)
 for(const source of ['「好。」','「好。」'+a,'「好。」「我说『不』。」',a+'「断','〈我说『不』。〉乙「好。」'])
    assert.equal(identicalQuoteCount(source,body,exact),0)
 assert.equal(identicalQuoteCount(a,body+'「断',exact),0)
 for(const x of [rows('我说『不』。','好！'),rows('我说','『不』。','好。'),rows('好。')])assert.equal(identicalQuoteCount(a,body,x),0)
})

test('明示听闻后发言可分段，保留单次知情和完整原话，提示只对外层发言生效',async()=>{
  const text='有人传来旧信。客闻之曰：「慢些。」众人依旧停步。'
  const [author,review]=await collect(text,prose,draft)
  assert.equal(author.input.seed,text)
  assert.equal(review.input.source.original,text)
  for(const {system} of [author,review])assert.match(system,/听闻与发言.*只写一次.*不拆.*原话/u)
  for(const other of ['客闻之，未言。','客曰：「他闻之曰：『慢些。』」','〈他闻之曰：「慢些。」〉','客闻之曰：「慢些。']){
    const [a]=await collect(other,prose)
    assert.doesNotMatch(a.system,/听闻与发言/u)
  }
})

test('忠实转写明示 B 级的二选一约束，不能因动机不明把两栏一起清空',async()=>{
  const sample=structuredClone(draft)
  Object.assign(sample.character_bios[1],{tier:'B',inner:'',choice:''})
  const [writer,review]=await collect(seed,prose,sample)
  for(const {system} of [writer,review])assert.match(system,/B级.*inner.*choice.*至少.*不.*动机/u)
  assert.match(review.input.errors.join(),/character_bios\[1\] 缺少 inner 或 choice/u)
  assert.equal(review.input.draft.character_bios[1].choice,'')
})

test('多项引语审校给出本轮计时依据，题字与内引语不单列，正文改后重算',async()=>{
  const body='名「阿白」。门上〈「慢点」〉。他说「来『看看』吧。」又说「来『看看』吧。」'
  const opt={locate:true}
  assert.deepEqual(speechEstimate(body,opt).marked,['阿白','来『看看』吧。','来『看看』吧。'])
  assert.deepEqual(speechEstimate(body.replace('「阿白」','阿白'),opt).marked,['来『看看』吧。','来『看看』吧。'])
  assert.equal(speechEstimate(body+'「',opt).marked,undefined)
  assert.equal(speechEstimate(body.repeat(12),opt).marked,undefined)
  assert.equal(speechEstimate(body,opt).speechFloorSec,speechEstimate(body).speechFloorSec)
  const [,review]=await collect(body,prose,{...draft,body})
  assert.deepEqual(review.input.source.timing.marked,speechEstimate(body,opt).marked)
  assert.match(review.system,/计时由程序按新稿重算/u)
})

test('原文中单列的名称与试题给出核对位置，保留外层发言及同词发言，模型按上下文消歧',async()=>{
  const text='有犬名「白雪」。是日应试「春风赋」。客曰「白雪」。他又说「试『春风赋』可好？」'
  const [a,r]=await collect(text,prose,draft)
  for(const q of [a,r]){
    assert.match(q.system,/第1处.*名称.*第2处.*试题.*《》.*保留.*原话/u)
    assert.doesNotMatch(q.system,/第[34]处/u)
  }
  assert.equal(r.input.source.original,text)
  assert.equal(a.input.seed,text)
  assert.deepEqual(storyUtterances(text).turns.map(q=>q.text),['白雪','春风赋','白雪','试『春风赋』可好？'])
  for(const seed of ['他说：「犬名『白雪』。」','有人喊名：「白雪！」','题字〈试「春风赋」〉','犬名「黄女。','他试「行吗？」','她报名「我来」','她曰：「试试。」']){
    assert.deepEqual(proseLabelCues(seed),[])
  }
})

test('独立原文仅对仍处名称或试题语境且与原文一致的标记退修，不改原词或删除其他发言',async()=>{
  const text='昔有兽名「青儿」。试「新月赋」。童子曰「青儿」。'
  const sample=structuredClone(draft)
  sample.body='昔有兽名「青儿」。\n客入场应试「新月赋」。\n童子曰：「青儿」。\n他未见来者。\n于是仍在门外等候。'
  const [,r]=await collect(text,prose,sample)
  assert.match(r.input.errors.join(),/第1处.*名称/u)
  assert.match(r.input.errors.join(),/第2处.*试题/u)
  assert.doesNotMatch(r.input.errors.join(),/第3处/u)
  assert.equal(r.input.draft.body,sample.body)
  sample.body=sample.body.replace('名「青儿」','名青儿').replace('「新月赋」','《新月赋》')
  const [,fixed]=await collect(text,prose,sample)
  assert.doesNotMatch(fixed.input.errors.join(),/原稿与本版/u)
  assert.equal(fixed.input.source.timing.turns,1)
  const [,unrelated]=await collect('雪夜，有人到门前敲门。老人说「既来之则安之。」',prose,{...draft,body:text})
  assert.doesNotMatch(unrelated.input.errors.join(),/原稿与本版/u)
})

test('an explicit audience response is checked at authorship and review without assigning it to a speaker',async()=>{
  const {audienceReactionGuide}=await import('../src/story-utterances.mjs')
  const line=seed+'二人答毕。闻者欢笑。'
  const [author,review]=await collect(line,prose,draft)
  for(const r of [author,review]){
    assert.match(r.system,/集体反应.*闻者欢笑.*人物小传.*不指定/u)
  }
  assert.equal(author.input.seed,line)
  assert.equal(review.input.source.original,line)
  for(const other of ['甲说：「闻者欢笑。」','门上写着〈闻者欢笑〉。','他盼闻者欢笑。','若闻者欢笑。','闻者未笑。','闻者欢笑了吗？','众人纷纷离开。','他指着听者。']){
    assert.equal(audienceReactionGuide(other),'')
  }
})

test('正文事件以连续动作和结果为界，保留原文省略与主语归属，允许同一事件跨相邻句',async()=>{
  const [author,review]=await collect(seed,prose,draft)
  for(const {system} of [author,review]){
    assert.match(system,/同一事件.*相邻句.*不跨场/u)
    assert.match(system,/行动者.*上下文.*歧义/u)
    assert.match(system,/静态.*不必.*独立事件/u)
  }
})

test('赠诗原句随文引用，诗曰本身不能把书面文字变成发言',async()=>{
  const line='庭树新抽叶，门前故客来。'
  const source='友人赠之诗曰：「'+line+'」客闻有人曰：「慢些。」'
  const sample=mark=>({...draft,body:draft.body.replace('院门上有一行字〈请留步。〉','院门上有一行字。友人诗曰：'+mark)})
  const [writer,review]=await collect(source,prose,sample('「'+line+'」'))
  for(const call of [writer,review]){
    assert.match(call.system,/第1处.*诗文.*〈〉.*吟诵/u)
    assert.ok(!call.system.includes(line))
  }
  assert.match(review.input.errors.join(),/第1处.*诗文.*发言/u)
  assert.equal(review.input.source.timing.turns,2)
  const [,fixed]=await collect(source,prose,sample('〈'+line+'〉'))
  assert.deepEqual(fixed.input.errors,[])
  assert.equal(fixed.input.source.timing.turns,1)
  for(const mark of ['', '〈庭树新抽叶。〉',line,'『'+line+'』']){
    const [,bad]=await collect(source,prose,sample(mark))
    assert.match(bad.input.errors.join(),/诗文/u)
  }
})

test('诗文识别避开已明示的诵读、同句复用、内层引用和未闭合引语',async()=>{
  for(const source of ['客吟诗曰：「日暖庭前树。」','帝诵某诗曰：「日暖庭前树。」','先赠诗曰：「日暖庭前树。」又命童子读之。','题诗曰：「日暖庭前树。」客曰：「日暖庭前树。」','友人曰：「他赠诗曰：『日暖庭前树。』」','赋诗曰：「日暖庭前树。','老友曰：「慢些。」']){
    const [writer,review]=await collect(source,prose,draft)
    assert.doesNotMatch(writer.system,/处.*诗文/u)
    assert.deepEqual(review.input.errors,[])
  }
})

test('并举两篇作品时核对第二篇，不能延伸到后面的吟咏和普通对话',async()=>{
  const source='赋旧游诗，南山诗曰：「庭树新抽叶。」又北海诗曰：「故客远道来。」又吟诗曰：「飞鸟归乡晚。」'
  const [writer,review]=await collect(source,prose,draft)
  assert.match(writer.system,/第1处、第2处有诗文/u)
  assert.equal(review.input.errors.filter(m=>m.includes('诗文')).length,2)
  for(const other of ['友人赋诗曰：「庭树新抽叶。」','诗人王得仁贺诗曰：「庭树新抽叶。」','有客赠诗，吟曰：「庭树新抽叶。」']){
    const [call]=await collect(other,prose,draft)
    assert.doesNotMatch(call.system,/处有诗文/u)
  }
})

test('致书和复书按书面引文核对，最后当面评价仍计入发声',async()=>{
 const source='尝致书友人曰：「雪后路可行。」友复书曰：「请等雪消再来。」见面曰：「慢些。」'
 const sample={...draft,body:draft.body.replace('院门上有一行字〈请留步。〉','院门上有一行字。'+source.slice(0,source.indexOf('见面曰')))}
 const [writer,review]=await collect(source,prose,sample)
 for(const c of [writer,review]){
   assert.match(c.system,/第1处、第2处.*书信.*〈〉/u)
   assert.ok(!c.system.includes('雪后路可行'))
 }
 assert.equal(review.input.source.timing.turns,3)
 assert.match(review.input.errors.join(),/第1处书信.*第2处书信/u)
 const [,after]=await collect(source,prose,{...sample,body:sample.body.replace('「雪后路可行。」','〈雪后路可行。〉').replace('「请等雪消再来。」','〈请等雪消再来。〉')})
 assert.equal(after.input.source.timing.turns,1)
 assert.deepEqual(after.input.errors,[])
})
test('明示诵读、指人、普通书名、引文重复或嵌套不按无声书信处理',async()=>{
 for(const source of ['信曰：「雪后路可行。」','掌书曰：「雪后路可行。」','读其复书曰：「雪后路可行。」','客答书云：「雪后路可行。」遂朗读其信。','客复书曰：「雪后路可行。」又曰：「雪后路可行。」','客曰：「复书曰：『雪后路可行。』」','中书令李某曰：「雪后路可行。」','复书曰：「断句未闭']){
   const [writer,review]=await collect(source,prose,draft)
   assert.doesNotMatch(writer.system,/处有书信引录/u)
   assert.deepEqual(review.input.errors,[])
 }
})

test('答书后的另一人提问不改变书信属性，书生发言不按信件处理',async()=>{
 const {letterCues}=await import('../src/story-utterances.mjs')
 for(const lead of ['答书云','答王僧虔书云','與人書云']){
   const text=lead+'：「雪后路可行。」或问其故，曰：「路在何处？」'
   assert.deepEqual(letterCues(text),[{turn:1,text:'雪后路可行。'}])
 }
 assert.deepEqual(letterCues('复书生曰：「雪后路可行。」'),[])
 assert.deepEqual(letterCues('致书生曰：「雪后路可行。」'),[])
 assert.deepEqual(letterCues('答书云：「雪后路可行。」命人读之。'),[])
})

test('原稿逗号后补出主语与会意前的动作缺口只提示核实，不直接退回或指定行动者',async()=>{
 const source='客人在门外候着，轻敲三声，屋里响起脚步。屋里人指向窗外。客人会意，停了下来。'
 const data={...draft,events:['客人在门外候着','客人轻敲三声','客人会意，停了下来','客人仍等在院门外'],
   body:'客人在门外候着。客人轻敲三声，屋里响起脚步。\n屋里人指向窗外。\n客人会意，停了下来。\n有人说「慢些。」\n客人仍等在院门外。'}
 data.character_bios=[{...draft.character_bios[0],evidence:'客人会意，停了下来'},draft.character_bios[1]]
 const [,review]=await collect(source,prose,data)
 assert.match(review.system,/第1段.*character_bios\[0\].*省略主语.*不能据此判错/u)
 assert.match(review.system,/events\[2\].*反应前.*核实/u)
 assert.doesNotMatch(review.system,/轻敲三声|屋里响起脚步/u)
 assert.deepEqual(review.input.errors,[])
 assert.deepEqual(review.input.draft.body,data.body)
 const included={...data,events:[...data.events.slice(0,2),'屋里人指向窗外',...data.events.slice(2)]}
 const [,complete]=await collect(source.replace('，轻敲','。客人轻敲'),prose,included)
 assert.doesNotMatch(complete.system,/省略主语.*不能据此判错|反应前.*核实/u)
})
test('同名、重复原句、引号内或无序摘录不猜测对应人物和事件',async()=>{
 const {proseActionReview:review}=await import('../src/story-utterances.mjs')
 const text='门外候着，轻敲三声，树上忽然落下一片叶子。'
 const row={body:text.replace('，轻敲','。客人轻敲'),character_bios:[{name:'客人'}]}
 assert.match(review(text,row),/第1段/)
 assert.equal(review(text,{...row,character_bios:[...row.character_bios,...row.character_bios]}),'')
 assert.equal(review(text+text,row),'')
 assert.equal(review('「'+text+'」',row),'')
 assert.equal(review(text,{...row,body:'「'+row.body+'」'}),'')
 assert.equal(review(text,{body:'他停下。窗外树叶纷纷飘落。客人见状，走开。',events:['他停下','客人见状，走开','他停下']}),'')
})

test('普通散文只插入换行与段首空白仍须复核，真实转写不误报',async()=>{
  const original=draft.body.replaceAll('\n','')
  const [,copy]=await collect(original,prose,{...draft,body:draft.body.replaceAll('\n','\r\n　')})
  assert.match(copy.input.errors.join(),/原样重复输入.*分段/u)
  const [,edited]=await collect(original,prose,{...draft,body:draft.body.replace('冬日的','寒冬时的')})
  assert.doesNotMatch(edited.input.errors.join(),/原样重复输入/u)
})
