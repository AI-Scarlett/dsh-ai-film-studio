import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {verifyMedia} from '../src/production/media-check.mjs'
import {freshRepairs} from '../src/crew/first-pass.mjs'
import {reviewPatterns,groupMessages} from '../src/production/reading-contract.mjs'
import {sceneAliases} from '../src/production/asset-readback.mjs'

test('只对明确指定的本地素材核对槽位顺序、文件版本与完整性',()=>{
  const file=fileURLToPath(new URL('../icon.png',import.meta.url))
  const sha256=createHash('sha256').update(readFileSync(file)).digest('hex')
  const slot={asset:'SC_01_DAY',file:'icon.png',sha256}
  const plan=[{id:'U01',slots:['SCENE_01_DAY']}]
  const check=slots=>verifyMedia({requests:[{id:'U01',slots}]},file,plan)
  assert.deepEqual(check([slot]),{files:1,requests:1})
  assert.throws(()=>check([{...slot,sha256:'old'}]),/指纹/u)
  assert.throws(()=>check([{...slot,asset:'SC_01_NIGHT'}]),/资产编号/u)
  assert.throws(()=>check([{...slot,file}]),/路径/u)
  assert.throws(()=>check([]),/数量/u)
})
test('变体只按唯一时段映射，同名歧义不自动补全',()=>{
  const known='### SC_02_B｜车站（傍晚）'
  assert.equal(sceneAliases([known]).get('SCENE_02_B'),'SCENE_02_DUSK')
  assert.equal(sceneAliases([known,'### SC_02_A｜车站（黄昏）']).size,0)
  assert.equal(sceneAliases(['### SC_02_B｜清晨和傍晚']).size,0)
})
test('同一个错误不重复请求，其余单元仍可返修',()=>{
  const task=new Map([['01',new Map([['S01','对白'],['S02','动作']])]])
  const past={targets:{'01':[['S01','对白']]}}
  const next=freshRepairs(task,[past])
  assert.deepEqual([...next.fresh.get('01').keys()],['S02'])
  assert.equal(next.skipped[0].key,'S01')
})
test('跨镜复用线索只提示一次，原始镜号保留',()=>{
  const messages=[]
  reviewPatterns(Array.from({length:8},(_,i)=>({id:'S0'+i,prompt:'色温：4400K，固定机位，全场仅1把椅子。'})),messages)
  assert.equal(messages.length,1)
  assert.deepEqual(groupMessages(['U01 未登记','U02 未登记','U01 未登记']),['U01、U02 未登记'])
})

test('单独调用阅读验收也返回中文分组与文件指纹',async()=>{
  const {spawnSync}=await import('node:child_process')
  const {existsSync}=await import('node:fs')
  const cli=fileURLToPath(new URL('../../.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs',import.meta.url))
  if(!existsSync(cli))return
  const result=spawnSync(process.execPath,[cli,'--reading','-'],{input:'# 测试全量包\n正文',encoding:'utf8'})
  assert.equal(result.status,1)
  assert.match(result.stdout,/文件指纹 [a-f0-9]{64}/u)
  assert.match(result.stdout,/迁移副本/u)
})
