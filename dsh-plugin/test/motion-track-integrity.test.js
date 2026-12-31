import test from 'node:test'
import assert from 'node:assert/strict'
import {bindCamera,stagingDefects} from '../src/storyboard/staging.mjs'
import {checkStagingTracks} from '../src/production/unattended-packet.mjs'

const push={primary:'push',label:'缓慢推近',startSec:1,endSec:4,reason:'反应后推近'}
const stage={windowSec:8,minimumSec:5,limit:2,camera:push,
  timeline:[{cue:'转头',startSec:0.25,endSec:1.25},{cue:'挥手',startSec:1.25,endSec:2.25}],
  speech:{startSec:1,endSec:4,limitSec:6}}
const pathErrors=path=>stagingDefects(stage,{primary:'推近',path})

test('运镜逐段检验分秒与秒，允许停稳及不再运镜的余量',()=>{
  for(const path of ['00:01–00:04推近 4至8秒停稳，不再跟随','00：00：01–00：00：04秒推近 4到8秒静止',
    '1s-2.25s推近 2.25秒至4秒缓推 4至8秒不再推近','推近 1到4秒 停稳4至8秒',
    '1到4秒推近，停在距门1.2–1.5米处','固定 1–4秒推近 4–8秒静止']){
    assert.deepEqual(pathErrors(path),[],path)
  }
})

test('同句第二个越界或冲突的运镜、倒置与非法分秒均被指出',()=>{
  for(const path of ['00:00.999–00:04推近','推近00:01–00:04.001','1–3秒推近 3–5秒推近',
    '推近1–3秒 推近3–5秒','1到2秒推近 2–4秒拉远','3–4秒推近 1–2秒推近','3–4秒推近，随后1–2秒推近',
    '00:04–00:01推近','00:01–00:60推近','-1–4秒推近','1至1秒推近']){
    assert.match(pathErrors(path).join(''),/运镜路径/u,path)
  }
})

test('表演轨按完整时码识别倒置及剪辑点后新增动作',()=>{
  const defects=time=>stagingDefects(stage,{microTimeline:[{time,action:'转身'}]})
  assert.deepEqual(defects('00:01–00:03'),[])
  assert.match(defects('00:03–00:01')[0],/倒置/u)
  assert.match(defects('00:08.000–00:09.000')[0],/只留收势/u)
})

const clip=()=>({id:'C1',durationSec:10,editSec:8,staging:structuredClone(stage)})
function reject(c,reason,plan){
  assert.throws(()=>checkStagingTracks(c,plan),error=>error.code==='AUDIT_PACKET_INVALID' && reason.test(error.message))
}

test('动作可首尾相接，摄影和发言可与动作并行。拒绝单轨重叠、越剪辑点、空区间或非数值',()=>{
  checkStagingTracks(clip(),stage)
  for(const row of [{startSec:1},{endSec:8.1},{endSec:1.25},{startSec:-1},{endSec:NaN},{startSec:'1.25'}]){
    const c=clip()
    Object.assign(c.staging.timeline[1],row)
    reject(c,/动作轨第 2 项/u)
  }
  for(const row of [{startSec:-1},{endSec:9},{endSec:1},{startSec:Infinity}]){
    const c=clip()
    Object.assign(c.staging.camera,row)
    reject(c,/摄影轨/u)
  }
  for(const row of [{limitSec:3},{limitSec:9},{endSec:'4'},{endSec:Infinity}]){
    const c=clip()
    Object.assign(c.staging.speech,row)
    reject(c,/发言时间窗/u)
  }
})

test('预排绑定允许明确选用备选机位，拒绝单独改写镜头、发言或动作',()=>{
  const plan={...stage,camera:{primary:'static',startSec:0,endSec:8},cameraOption:push}
  for(const primary of ['固定','推近']){
    const c=clip(),camera_motion={primary}
    c.shotIR={camera:{camera_motion}}
    c.staging=structuredClone(bindCamera(plan,camera_motion))
    checkStagingTracks(c,plan)
    c.staging.camera=primary==='固定'?push:plan.camera
    reject(c,/预排/u,plan)
  }
  const c=clip()
  delete c.staging.camera
  reject(c,/摄影轨/u,stage)
  for(const track of ['行动','发言']){
    const copy=clip()
    if(track==='行动')copy.staging.timeline.pop()
    else copy.staging.speech.endSec=3
    reject(copy,/预排/u,stage)
  }
})
