// Only typed edit/mask records in a labelled appendix count. A receipt,
// example, prompt or unrelated JSON block never overrides a visible record.
export function readAnnex(text,units){
  const byId=new Map(units.map(u=>[u.id,u])),errors=[],masks=[]
  const seen=new Set(),keys=new Set()
  const eq=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<.0005
  let active='',fence=false,lines=[]
  for(const line of text.split(/\r?\n/u)){
    if(!fence){
      if(/^\s*(?:\x60{3}|~~~)/u.test(line)){
        fence=true;lines=[]
        if(!/^\s*\x60{3}json\s*$/iu.test(line))active=''
      }else if(/^(?:#{1,5}\s*|(?:<|&lt;)summary(?:>|&gt;))附录[^。]*(?:剪辑附录|后期遮罩)/u.test(line) && !/示例|样例/u.test(line))
        active=/后期遮罩/u.test(line)?'required_masks':'source_takes'
      else if(line.trim())active=''
      continue
    }
    if(!/^\s*(?:\x60{3}|~~~)\s*$/u.test(line)){if(active)lines.push(line);continue}
    fence=false
    if(!active)continue
    const kind=active
    active=''
    let d
    try{d=JSON.parse(lines.join('\n'))}catch{}
    if(!Array.isArray(d?.[kind])){errors.push('附录 '+kind+' 无法解析');continue}
    if(kind==='source_takes'){
      if(d.total_source_sec!=null&&!eq(d.total_source_sec,units.reduce((s,u)=>s+u.durationSec,0)) ||
          d.total_edit_sec!=null&&!eq(d.total_edit_sec,units.reduce((s,u)=>s+u.endSec-u.startSec,0)))errors.push('剪辑附录声明总长与逐单元累计不符')
      if(d.source_takes.length!==units.length || d.total_units!=null&&d.total_units!==units.length)errors.push('剪辑附录单元数不符')
    }else if(d.total_masks!=null&&d.total_masks!==d.required_masks.length)errors.push('遮罩附录任务数不符')
    for(const r of d[kind]){
      const u=byId.get(r?.unit_id)
      if(!u){errors.push(kind+' 附录缺少有效单元');continue}
      if(kind==='source_takes'){
        if(seen.has(u.id))errors.push(u.id+' 剪辑附录重复')
        seen.add(u.id)
        if(!eq(r.source_sec,u.durationSec)||!eq(r.program_in,u.startSec)||!eq(r.program_out,u.endSec)||!eq(r.edit_sec,u.endSec-u.startSec)||
            !eq(r.source_out-r.source_in,r.edit_sec)||![r.source_in,r.source_out].every(Number.isFinite))
          errors.push(u.id+' 剪辑附录与单元时长、素材入出点或成片时码不符')
        u.annex={takes:[[r.source_in,r.source_out]],requiredMasks:r.requiredMasks,origin:r.orig_shot}
      }else{
        const {mask_id:id,region,local_start_sec:a,local_end_sec:b,program_start_sec:x,program_end_sec:y}=r
        if(typeof id!=='string'||!id.trim()||keys.has(id)||!Array.isArray(region)||region.length!==4||
          !region.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||region[2]<=region[0]||region[3]<=region[1]||
          ![a,b,x,y].every(Number.isFinite)||a<0||b<=a||y>u.endSec+.0005||!eq(u.startSec+a,x)||!eq(u.startSec+b,y)){
          errors.push(u.id+' 遮罩附录任务重复、坐标或时窗无效');continue
        }
        keys.add(id)
        masks.push([u,{target:id,action:String(r.label||r.target_type||''),text:r.text||'',region:JSON.stringify(region),start_sec:a,end_sec:b}])
      }
    }
  }
  if(active&&fence)errors.push('附录 JSON 未闭合')
  return {errors,masks}
}
