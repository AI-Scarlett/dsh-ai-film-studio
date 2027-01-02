// Reopen the exported text. Run-store links constrain where to look, but
// neither a link nor the crew's prose is evidence of a rendered action.
import {parsePack} from './audit.mjs'
import {auditEvents,matchEvent,inferEvents,inferTransfers} from './event-contract.mjs'
const list=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string'?v:''
const sourceEvents=s=>list(s.storyFlow?.development?.bible?.visual_events)
const settings=s=>s.snapshot?.settings?.events||s.options?.events

export function scriptEventIssues(s){
  const script=s.storyFlow?.script?.body
  if(!script)return []
  const events=[...list(settings(s)),...inferEvents(s.text)]
  events.push(...inferTransfers(s.text,'',events).filter(e=>!events.some(x=>x.object?.some(o=>e.object.includes(o)))))
  return events.filter(e=>!script.split(/[\n。；]/u).some(line=>matchEvent(line,e)))
    .map(e=>e.id+' 缺少正向剧本证据，核对原任务、发起人、动作对象与声源')
}
export function checkRunEvents(s,markdown){
  const flow=s.storyFlow,links=list(flow?.script?.links)
  const planned=new Map(list(s.preflight?.shots).map(c=>[c.id,c]))
  const clips=parsePack(markdown).map((c,i)=>{
    const plan=planned.get(c.id)
    return {...c,eventIds:list(plan?.eventIds),scene_id:plan?.spatial?.sceneId,
      serial:'U'+String(i+1).padStart(2,'0'),prompt:c.copy_prompt||c.prompt}
  })
  const result=auditEvents({events:settings(s),clips,links,source:s.text,script:flow?.script?.body||'',
    board:list(s.outputs?.['04']?.data?.shots).map(r=>[r.action,r.sound_design].filter(Boolean).join('。')).join('\n'),
    story:flow?.story?.body||'',beats:list(flow?.development?.structure?.beat_sheet).map(b=>b.key_event||b.description).join('\n'),
    post:markdown.split('制作附录：图片、声音与剪辑')[1]?.split('</details>')[0]||''})
  const lineage=[]
  for(const event of sourceEvents(s)){
    const id=event.event_id,link=links.find(l=>l.event_id===id)
    const ids=list(link?.source_ids)
    const targets=clips.filter(c=>c.eventIds.some(x=>ids.includes(x)))
    const row={id,beat:link?.beat_id,source:ids,units:targets.map(c=>c.id),actions:[]}
    lineage.push(row)
    if(!ids.length||ids.some(x=>!targets.some(c=>c.eventIds.includes(x)))){
      result.issues.push({event:id,code:'event_link',role:'04',severity:'blocker',message:id+' 剧本到实际导出镜头的对应中断'})
      continue
    }
    for(const action of list(event.required_actions).map(text).filter(a=>a.trim().length>=2&&a.length<=120&&!/[\r\n]/u.test(a))){
      // A paraphrase requires review, not a fabricated exact match.
      const test={id,kind:'action',anchors:[[action]]}
      const proof=auditEvents({events:[test],clips:targets,discover:false}).rows[0]
      row.actions.push({action,hits:proof.hits})
      if(!proof.hits.length&&!settings(s)?.some(e=>e.id===id&&e.anchors.flat().some(v=>action.includes(v)))){
        const inverted=targets.find(c=>['没有','未曾','禁止','未','不再','不得'].some(no=>c.prompt.includes(no+action)))
        result.issues.push({event:id,code:'event_action',unit:inverted?.id||targets[0].id,role:'11',
          severity:inverted?'blocker':'review',message:id+' '+(inverted?'正文否定必要动作':'剪入正文未能直接核实动作，请核对同义表演')+'「'+action+'」'})
      }
    }
  }
  for(const i of result.issues){
    const e=result.rows.find(r=>r.id===i.event)
    const c=clips.find(c=>c.serial===i.unit||c.id===i.unit)
    if(c)i.unit=c.id
    if(!i.unit&&i.code==='event_missing'&&e){
      const candidates=clips.filter(c=>list(s.preflight?.source?.events).some(v=>c.eventIds.includes(v.id)&&
        inferEvents(v.text).some(v=>v.id===e.id)))
      if(candidates.length===1)i.unit=candidates[0].id
    }
  }
  return {...result,lineage}
}
