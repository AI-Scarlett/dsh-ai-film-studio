// Read-only artifact projections. A checkpoint is not an approved role version.
const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'?x.trim():''
export function checkpointSummary(s){
  return Object.entries(s.checkpoints||{}).filter(([id,c])=>/^(0[1-9]|1[0-2])$/.test(id)&&c).map(([role_id,c])=>{
    const writer=role_id==='01' && c.draft?.scene_blocks
    const completed=writer?writer.length:list(c.completed_ids).length
    return {role_id,completed,total:writer?list(s.preflight?.writerFacts?.beats).length:list(c.input_ids).length}
  })
}
export function screenplayText(s){
  const checkpoint=s.checkpoints?.['01']?.draft
  const writer=s.outputs?.['01']
  const data=checkpoint||writer?.data
  if(!data)return ''
  const blocks=list(data.scene_blocks)
  if(!blocks.length&&!text(data.screenplay_text))return ''
  const title=text(s.options?.title)||text(s.preflight?.source?.title)||text(data.title)||'未命名'
  const state=checkpoint?`未完成断点 · 已保存 ${blocks.length} 段`:`编剧草稿 v${writer.version} · 不代表全流程完成`
  const body=[`# ${title}`,`> ${state} · 未经人工批准 · ${s.runId}`]
  if(text(data.logline))body.push(text(data.logline))
  if(!blocks.length)body.push(text(data.screenplay_text))
  for(const b of blocks){
    body.push(`## ${text(b.scene_block_id)}　${text(b.scene_name)}`)
    if(text(b.time_weather))body.push(text(b.time_weather))
    for(const line of list(b.action_and_dialogue)){
      if(line.type==='dialogue')body.push(`**${text(line.speaker)}**${text(line.emotion_cue)?'（'+text(line.emotion_cue)+'）':''}：${text(line.line)}`)
      else if(text(line.content))body.push(text(line.content))
    }
    if(text(b.sfx_cue))body.push('音效：'+text(b.sfx_cue))
  }
  if(!checkpoint && writer.continuity_proposals?.length){
    body.push('## 衔接提案（未批准）',...writer.continuity_proposals.map(p=>`- ${p.previous_id} → ${p.scene_block_id} · ${p.prop_id}：${text(p.reason)}`))
  }
  return body.join('\n\n')+'\n'
}
export function draftArtifacts(s){
  const rows=[]
  for(const {role_id} of checkpointSummary(s)){
    const c=s.checkpoints[role_id],draft=c.draft||c.mergedData
    if(draft)rows.push({id:role_id+'-checkpoint',name:'未完成断点 '+role_id,data:{approved:false,draft}})
  }
  const md=screenplayText(s)
  if(md)rows.push({id:'screenplay-md',name:'可读剧本（草稿）',data:md})
  return rows
}
