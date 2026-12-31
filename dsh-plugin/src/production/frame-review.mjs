// Optional local post-encode review. PNGs and per-frame subject/eye/mouth
// boxes come from the caller. A difference localizes a change, not its cause.
import {inspectReferencePng} from '../storyboard/reference-png.mjs'
import {readFileSync,lstatSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'

function feature({pixels,width,height,channels,stride},box){
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isInteger))throw Error('取样框应为像素 [x,y,w,h]')
  const [x,y,w,h]=box
  if(x<0||y<0||w<8||h<8||x+w>width||y+h>height)throw Error('取样框越界或小于 8 像素')
  const rgb=new Float64Array(64*3),count=new Uint32Array(64)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const cell=Math.floor(j*8/h)*8+Math.floor(i*8/w),pos=(y+j)*stride+1+(x+i)*channels
    if(channels===4 && pixels[pos+3]!==255)throw Error('成片取样区域不能有透明像素')
    for(let k=0;k<3;k++)rgb[cell*3+k]+=pixels[pos+k]
    count[cell]++
  }
  return rgb.map((v,i)=>v/count[Math.floor(i/3)])
}
function compare(a,b){
  if(!a)return null
  const mean=a.rgb.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/(255*b.length)
  return {shot:a.shot,at:a.at,meanAbsoluteDifference:Number(mean.toFixed(5))}
}
export function frameReview(evidence,manifest,load){
  if(!evidence?.runId || manifest?.runId!==evidence.runId || !evidence.snapshot?.sourceSha256 ||
     manifest.sourceSha256!==evidence.snapshot.sourceSha256 || !Array.isArray(evidence.shots) ||
     !Array.isArray(manifest.samples)||!manifest.samples.length)throw Error('成片样本缺失或制作版本不符')
  const shots=new Map(evidence.shots.map(s=>[s.id,s]))
  if(shots.size!==evidence.shots.length)throw Error('镜号重复')
  const history=new Map(),sampled=new Set(),rows=[]
  for(const sample of [...manifest.samples].sort((a,b)=>a.at-b.at)){
    const {shot,actor,at,regions,png,promptHash}=sample
    const s=shots.get(shot)
    if(!s?.scene || !promptHash || s.promptHash!==promptHash || !s.frameReview?.actors?.includes(actor) ||
       ![at,s.edit?.[0],s.edit?.[1]].every(Number.isFinite) || at<s.edit[0] || at>=s.edit[1])
      throw Error('镜号、角色、提示词版本或剪入范围不符')
    if(!regions?.subject || Object.keys(regions).some(k=>!['subject','eyes','mouth'].includes(k)))throw Error('须登记主体框，眼和口可分别登记')
    const values={}
    const {sha256}=inspectReferencePng(load(png),frame=>{
      for(const [name,box] of Object.entries(regions)){
        const key=JSON.stringify([s.scene,actor,name]),past=history.get(key)
        if(past?.last.at===at)throw Error('同一角色和时刻重复取样')
        const rgb=feature(frame,box),now={shot,at,rgb}
        values[name]={first:compare(past?.first,rgb),previous:compare(past?.last,rgb)}
        history.set(key,{first:past?.first||now,last:now})
      }
    })
    const cues=s.frameReview.tracks?.find(t=>t.character_id===actor)?.cues||[]
    const local=at-s.edit[0]
    rows.push({shot,actor,at,sha256,values,cues:cues.filter(t=>local>=t.sec[0]&&local<t.sec[1])})
    sampled.add(shot)
  }
  return {runId:evidence.runId,scope:'provided_png_samples',rows,unsampled:evidence.shots.filter(s=>!sampled.has(s.id)).map(s=>s.id),
    renderedVideo:null,audioMeasured:null,note:'仅核对所给 PNG 及取样框，差异不能证明身份、口型同步或整片合格。'}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [evidence,manifest]=process.argv.slice(2)
    if(!manifest)throw Error('用法 node src/production/frame-review.mjs 制作依据.json 抽帧清单.json')
    const json=path=>JSON.parse(readFileSync(path,'utf8'))
    console.log(JSON.stringify(frameReview(json(evidence),json(manifest),name=>{
      if(typeof name!=='string' || !/^[^/\\:\0]+\.png$/iu.test(name))throw Error('限清单同目录 PNG 文件名')
      const path=join(dirname(manifest),name),stat=lstatSync(path)
      if(!stat.isFile()||stat.size>8*1024*1024)throw Error('须为不超过 8 MiB 的普通文件')
      return readFileSync(path)
    })))
  }catch(error){console.error(error.message);process.exitCode=1}
}
