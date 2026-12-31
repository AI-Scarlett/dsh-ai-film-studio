import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,rmSync,writeFileSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {precheckDelivery as check} from '../dsh-plugin/src/production/delivery-precheck.mjs'
import {bible,full} from '../dsh-plugin/test/fixtures/handoff.mjs'
import {pack} from '../dsh-plugin/test/fixtures/delivery-pack.mjs'
import {precheckStoryBible} from '../dsh-plugin/src/production/story-precheck.mjs'
import {precheckStoryBible as skillStory} from '../.dsh/skills/story-developer/pre-check.mjs'

test('the story skill exposes the exact validator exercised by the standalone plugin suite',()=>{
  assert.equal(skillStory,precheckStoryBible)
})

test('both skill CLIs read stdin and file, reject empty or invalid input, and have no import side effects',t=>{
  const dir=mkdtempSync(join(tmpdir(),'film-gate-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const [skill,valid,invalid] of [['story-developer',JSON.stringify(bible),'{}'],['script-qc','甲：[对白] 来。','无法识别']]){
    const url=new URL('../.dsh/skills/'+skill+'/pre-check.mjs',import.meta.url)
    const file=join(dir,'文 稿.md')
    const exec=(args,input='')=>spawnSync(process.execPath,args,{input,encoding:'utf8',cwd:dir,timeout:10000})
    const imported=exec(['--input-type=module','-e','import '+JSON.stringify(url.href)])
    assert.deepEqual([imported.status,imported.stdout,imported.stderr],[0,'',''])
    for(const [text,status] of [[valid,0],[invalid,1],['',1],['{bad',1],[full,0]]){
      writeFileSync(file,text)
      for(const args of [[],[file],['-']]){
        const r=exec([fileURLToPath(url),...args],text)
        assert.equal(r.stderr,'')
        assert.equal(r.status,status,r.stdout)
        assert.equal(JSON.parse(r.stdout).ok,status===0)
      }
    }
    if(skill==='script-qc'){
      const r=exec([fileURLToPath(url),'--strict'],'甲：[对白] 竟然下雨了。 LOCKED')
      assert.equal(r.status,2)
      assert.equal(JSON.parse(r.stdout).status,'review_required')
    }
  }
})

test('standalone precheck runs from one file with stdin, strict exit statuses and no warnings',async t=>{
  const temp=mkdtempSync(join(tmpdir(),'film-reader-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const file=join(temp,'pre-check.bundle.mjs')
  copyFileSync(new URL('../.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs',import.meta.url),file)
  for(const [input,status] of [[pack,0],[pack.replace('0–6s','1–6s'),1],[pack.replace('低反差',''),2]]){
    const r=spawnSync(process.execPath,[file,'--strict','--full'],{input,encoding:'utf8',cwd:temp})
    assert.equal(r.stderr,'')
    assert.equal(r.status,status)
    assert.deepEqual(JSON.parse(r.stdout),check(input,{full:true}))
  }
})

test('delivery wrappers explicitly forward CLI options exactly once, imports stay silent',async t=>{
  const dir=new URL('../.dsh/skills/storyboard-and-prompt-engineer/',import.meta.url)
  const temp=mkdtempSync(join(tmpdir(),'film wrapper-'))
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
  const file=join(temp,'交付 包.md')
  writeFileSync(file,pack)
  const entries=['pre-check.mjs','pre-check.bundle.mjs','pre-check.js','pre-check.bundle.js'].map(name=>new URL(name,dir))
  const wrapper=join(temp,'reader.cjs')
  writeFileSync(wrapper,"import("+JSON.stringify(entries[1].href)+").then(m=>m.runDeliveryCli())")
  const exec=(args,input='')=>spawnSync(process.execPath,args,{input,encoding:'utf8',cwd:temp,timeout:15000})
  const imports=exec(['--input-type=module','-e',entries.map(u=>'import '+JSON.stringify(u.href)).join('\n')],pack)
  assert.deepEqual([imports.status,imports.stdout,imports.stderr],[0,'',''])
  const all=check(pack,{all:true})
  assert.equal(all.status,'blocked')
  const review=pack.replace('低反差','')
  for(const path of [...entries.map(u=>fileURLToPath(u)),wrapper]){
    for(const [args,input,status,expected] of [
      [['--all','--strict',file],'',1,all],
      [['--full','--strict','-'],review,2,check(review,{full:true})],
      [['--full','--strict','-'],pack,0,check(pack,{full:true})],
      [['--all','--strict','-'],'',1,null]
    ]){
      const r=exec([path,...args],input)
      assert.equal(r.stderr,'',path)
      assert.equal(r.status,status,path)
      const report=JSON.parse(r.stdout)
      if(expected)assert.deepEqual(report,expected,path)
      else assert.equal(report.failures[0].rule,'PRECHECK_INPUT',path)
    }
  }
})

test('渠道长度与文字通过分开报告，未知、超限、正好到限分别返回2、1、0',()=>{
  const file=fileURLToPath(new URL('../.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs',import.meta.url))
  const body=(vendor,n)=>['视频厂商档案：'+vendor,'### 镜头 1','- 模态：t2v','- 时长：6秒','\x60\x60\x60text','🌿'.repeat(n),'\x60\x60\x60'].join('\n')
  for(const [vendor,n,exit,status] of [['seedance25@vercel-gateway',30,2,'unverified'],
    ['minimax-h3@api',7001,1,'over_limit'],['minimax-h3@api',7000,0,'within_limit']]){
    const input=body(vendor,n)
    const r=spawnSync(process.execPath,[file,'--prompt-limits','--strict','-'],{input,encoding:'utf8'})
    assert.equal(r.stderr,'')
    assert.equal(r.status,exit,r.stdout)
    const report=JSON.parse(r.stdout)
    assert.deepEqual(report,check(input,{promptLimits:true}))
    assert.equal(report.promptLimits[0].status,status)
    assert.equal(report.promptLimits[0].shots[0].native,n)
    assert.equal(check(input).promptLimits,undefined)
  }
  assert.equal(check(body('unknown@vendor',20),{promptLimits:true}).status,'review_required')
  assert.equal(check({prompt_pack:{}},{promptLimits:true}).status,'blocked')
})

test('跨 Agent 回执比较原始字节和离线程序，强制严格模式，三种退出码一致',async t=>{
  const {createHash}=await import('node:crypto')
  const {readFileSync}=await import('node:fs')
  const {prompt}=await import('../dsh-plugin/test/fixtures/handoff.mjs')
  const hash=v=>createHash('sha256').update(v).digest('hex')
  const ready=full.replace(prompt,pack.replace('（6 秒）','（6 秒） [vendor=happywan@replicate] [modality=ref_video]')
    .replace('抬手。','抬手。 1s–5s 甲：“走吧。”'))
  const dir=mkdtempSync(join(tmpdir(),'film-accept-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'检查器.mjs'),data=join(dir,'稿件.md')
  copyFileSync(new URL('../.dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs',import.meta.url),file)
  const run=(args,input)=>spawnSync(process.execPath,[file,'--accept',...args],{input,encoding:'utf8',cwd:dir})
  for(const [body,code] of [[ready,0],[ready.replace('低反差',''),2],[pack,1],['{broken',1],['',1]]){
    const bytes=Buffer.from('\uFEFF'+body.replaceAll('\n','\r\n'))
    writeFileSync(data,bytes)
    const fromFile=run([data]),stdin=run(['-'],bytes)
    assert.equal(fromFile.status,code,fromFile.stdout)
    assert.equal(stdin.status,code)
    assert.equal(fromFile.stderr,'')
    assert.equal(fromFile.stdout,stdin.stdout)
    const {receipt,ready:passed,ok}=JSON.parse(stdin.stdout)
    assert.equal(receipt.inputSha256,hash(bytes))
    assert.equal(receipt.checkerSha256,hash(readFileSync(file)))
    assert.equal(receipt.ready,passed)
    assert.equal(receipt.exitCode,code)
    assert.equal(receipt.strict,true)
    assert.equal(ok,code!==1)
  }
  assert.equal(run(['--full','-'],ready).status,1)
})
