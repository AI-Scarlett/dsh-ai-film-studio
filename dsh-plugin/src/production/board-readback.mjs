// Normalize local and program timestamps before comparing the storyboard
// with the separately authored prompt. One shot may contain several actions.
const camera=[
  ['焦距',/(\d+(?:\.\d+)?)\s*(?:mm|毫米)/iu],
  ['光圈',/f\s*\/\s*(\d+(?:\.\d+)?)/iu],
  ['机高',/(?:机高|机位高度|\/)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(?:m(?!m)|米)/iu],
]
const epsilon=.001
function compareValues(shot,body,review){
  for(const [label,pattern] of camera){
    const a=shot.source.match(pattern),b=body.match(pattern)
    if(a && b && +a[1]!==+b[1])review(shot.id+' '+label+'与投喂不一致（'+a[1]+' / '+b[1]+'）')
  }
}

export function compareProjection(id,headers,row,names,warn){
  const projection=row[headers.findIndex(h=>/屏幕投影|投影重算|画面落位/u.test(h))]
  const composition=row[headers.findIndex(h=>/构图/u.test(h))]
  if(!projection || !composition)return
  const gaze=/(?:视线|目光)[^，；。]{0,8}?画面?([左右])/u
  const conflict=(a,b)=>a && b && a[1]!==b[1]
  if(conflict(composition.match(gaze),projection.match(gaze)))warn(id+' 构图与投影的视线方向相反')
  for(const name of names){
    const side=text=>{
      for(const part of text.split(/[，、；。：]/u)){
        const start=part.indexOf(name)
        if(start<0)continue
        const tail=part.slice(start+name.length)
        if(/视线|目光|朝向|望向|看向/u.test(tail))continue
        const match=tail.match(/^[^左右画]{0,12}?(?:居|占|在|位于|落在)?画面?([左右])/u)
        if(match)return match
      }
    }
    if(conflict(side(composition),side(projection)))warn(id+' '+name+'在构图与屏幕投影中的左右位置相反')
  }
}

export function indexBoard(unit,source,seen,add){
  const matches=[...source.matchAll(/^(?:-\s*|\|\s*)(S\d+)\s*[｜|]\s*(\d+(?:\.\d+)?)\s*[-–—~至]\s*(\d+(?:\.\d+)?)s/gimu)]
  if(!matches.length)return
  const offset=+matches[0][2]===0?0:(unit.reelStartSec??unit.startSec)
  const shots=matches.map((m,i)=>({
    id:m[1].toUpperCase(),number:Number(m[1].slice(1)),start:+m[2]-offset,end:+m[3]-offset,
    source:source.slice(m.index,matches[i+1]?.index).split(/\n\s*\n/u)[0],
  }))
  unit.boardShots=shots
  const review=message=>add('board_consistency',message,'review')
  if(shots.some((s,i)=>s.end<=s.start || Math.abs(s.start-(shots[i-1]?.end??0))>epsilon)
    || Math.abs(shots.at(-1).end-unit.durationSec)>epsilon)
    add('unit_board_clock','分镜时窗断开、重叠或与投喂单元时长不符')
  for(const shot of shots){
    if(seen.has(shot.number))add('board_duplicate',shot.id+' 镜号重复，首次出现在 '+seen.get(shot.number))
    else seen.set(shot.number,unit.id)
    const phase=unit.phases.find(p=>Math.abs(p.start-shot.start)<epsilon)
    if(!phase)review(shot.id+' 分镜切点 '+shot.start+'s 与投喂动作段未对齐')
    else compareValues(shot,phase.body,review)
  }
}

export function checkSourceShots(unit,source,issue,local){
  const shots=unit.boardShots
  if(!shots?.length || !source)return
  const range=source.match(/\bS(\d+)(?:\s*[-–—~至]\s*S?(\d+))?/iu)
  if(!range)return
  const first=Number(range[1]),last=Number(range[2]??range[1])
  const expected=local?shots.filter(s=>s.end>local.start+epsilon && s.start<local.end-epsilon):shots
  if(expected.length!==last-first+1 || expected.some((s,i)=>s.number!==first+i))
    issue((local?'贴屏目标':'总览')+'镜号 '+range[0]+' 与分镜和时窗不符')
}
