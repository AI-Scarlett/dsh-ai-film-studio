// The model identifies the problem. The caller checks dependency direction and
// actual shot membership before scheduling anything. No free-form tool arguments.
const advisory=new Set(['speech_window','timing_estimate','batch_note','style_note'])
const actionable=new Set(['continuity','dialogue','timing','source_conflict','missing_asset','missing_field','camera','performance','blocking','prompt','coverage','format','handoff','asset','audio'])
const role=/^(?:0[1-9]|1[0-2])$/
const hard=/删减对白|遗漏对白|对白(?:被)?截断|台词(?:缺失|被截|丢失)|时长硬上限|硬性超限|漏镜|缺镜|物件凭空|违反锁定|审批缺失|事实冲突|missing shot|lost dialogue|hard limit exceeded/iu
const themes={speech_window:/对白|语速|试读|口型|气口|发声|台词|speech|dialogue/i,timing_estimate:/预估|试拍|估时|试读|预演|估计|estimate/i,batch_note:/批次|本批|全局阐述|整场|batch/i,style_note:/风格|审美|润色|偏好|style/i}
export const ticketRules=`非必需的全局阐述不要求每批重复。试读估时偏紧但未实测截词、非必需批注或审美建议：仅在无硬错误时可答 {"decision":"warn","issues":["具体依据"],"patches":[],"tickets":[{"owner":"04","code":"speech_window","message":"具体依据","shot_ids":["CLIP_001"]}]}。仅限 ${[...advisory].join(',')}。本岗能修则repair，不能通过改变锁定事实修复上游；确定上游缺陷用decision=route，code限${[...actionable].join(',')}。owner是责任岗01编剧02编辑03关系04导演05摄影06表演07造型08场景09道服10图片11视频12监制。每个问题对应一张工单，message与issues对应项一致，shot_ids只用真实编号，非镜头问题为[]。工单不是审批。`
export function reviewTickets({decision,tickets,issues,patches},{role_id}={}){
  const warn=decision==='warn'
  if(!Array.isArray(tickets)||!tickets.length||tickets.length>16||patches.length||issues.length!==tickets.length)return null
  const out=[]
  for(const [i,t] of tickets.entries()){
    if(!t||typeof t.owner!=='string'||!role.test(t.owner)||typeof t.message!=='string'||!t.message.trim()||t.message.trim()!==issues[i].trim()||t.message.length>600)return null
    if(!Array.isArray(t.shot_ids)||t.shot_ids.length>32||!t.shot_ids.every(id=>typeof id==='string'&&/^[\p{L}\d][\p{L}\d_.:-]{0,79}$/u.test(id)))return null
    if(warn){
      if(!advisory.has(t.code)||hard.test(t.message)||!themes[t.code].test(t.message)||t.severity && t.severity!=='warning')return null
    }else if(!actionable.has(t.code)||role_id===t.owner)return null
    out.push({owner:t.owner,code:t.code,message:t.message.trim(),shot_ids:[...new Set(t.shot_ids)],severity:warn?'warning':'error'})
  }
  return out
}
