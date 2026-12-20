import test from 'node:test'
import assert from 'node:assert/strict'
import {checkpointSummary,draftArtifacts} from '../src/production/draft-delivery.mjs'
import {parseSource} from '../src/production/source.mjs'
import {planProduction} from '../src/production/plan.mjs'
import {draftZip} from '../client-src/draft-zip.mjs'
test('a stopped writer exposes a readable checkpoint without silently promoting it',async()=>{
 const state={runId:'demo',preflight:{writerFacts:{beats:[{},{}]}},checkpoints:{'01':{draft:{scene_blocks:[{scene_block_id:'S001',action_and_dialogue:[{type:'dialogue',speaker:'甲',line:'停车！'}]}]}}}}
 assert.deepEqual(checkpointSummary(state),[{role_id:'01',completed:1,total:2}]);const artifacts=draftArtifacts(state)
 assert.match(artifacts[1].data,/未完成断点/);assert.match(artifacts[1].data,/停车！/);assert.equal(artifacts[0].data.approved,false)
 const zip=draftZip({runId:'demo',artifacts:[...artifacts,{id:'../../escape',data:{k:1}}]});const bytes=await zip.arrayBuffer();assert.equal(new DataView(bytes).getUint32(0,true),0x04034b50);assert.doesNotMatch(new TextDecoder().decode(bytes),/\.\.\//)
})
test('series intake separates notes from speech and plans per episode without adding dialogue',async()=>{
 const text=['剧名：巡路','单集时长：10-20秒','画幅：9:16竖屏','故事大纲','第1集《巡路》：行走','场次信息','第1集共1场：外景','第一集 巡路','第1场','场景：外景 山路','内外景：外景','状态锁：警示筒','场景描述：班车车门打开。','人物动作：他挥手。','人物对白：','甲：「等一下！」','情绪标注：焦急','音效提示：喇叭','结尾钩子：黑场','第二集 返回','第2场','场景：外景 同一路段','人物动作：他回头。','（无对白）'].join('\n')
 const doc=parseSource(text);assert.equal(doc.episodes.length,2);assert.equal(doc.scriptScenes.length,2);assert.equal(doc.dialogues.length,1);assert.equal(doc.aspectRatio,'9:16');assert.equal(doc.scriptScenes[1].silent,true)
 const p=await planProduction({text,options:{vendor:'minimax-h3',aspect_ratio:'9:16'}});assert.ok(p.source.episodes.every(e=>e.plannedSec>=10&&e.plannedSec<=20));assert.equal(p.clips[0].spatial.hinged,false);assert.equal(p.coverage.dialogues.covered,1)
})
