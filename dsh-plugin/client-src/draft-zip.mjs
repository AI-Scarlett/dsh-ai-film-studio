// Local, uncompressed ZIP32 for text artifacts. No external scripts, host paths or uploads.
export function draftZip(job){
  if(!job?.runId||!Array.isArray(job.artifacts)||job.artifacts.length>512)throw Error('Invalid draft')
  const encoder=new TextEncoder(),parts=[],directory=[]
  const crcTable=Uint32Array.from({length:256},(_,x)=>{for(let k=0;k<8;k++)x=x&1?0xedb88320^(x>>>1):x>>>1;return x>>>0})
  let offset=0
  function file(name,value){
    const path=encoder.encode(name),bytes=encoder.encode(typeof value==='string'?value:JSON.stringify(value,null,2))
    if(bytes.length+offset>128*1024*1024)throw Error('Draft too large')
    let crc=0xffffffff
    for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8)
    const header=central=>{
      const size=central?46:30,buf=new Uint8Array(size+path.length),view=new DataView(buf.buffer)
      const u16=(i,v)=>view.setUint16(i,v,true),u32=(i,v)=>view.setUint32(i,v,true)
      u32(0,central?0x02014b50:0x04034b50)
      if(central){u16(4,20);u32(42,offset)}
      const p=central?6:4
      u16(p,20);u16(p+2,0x800);u16(p+8,33);u32(p+10,~crc);u32(p+14,bytes.length);u32(p+18,bytes.length);u16(p+22,path.length)
      buf.set(path,size);return buf
    }
    const h=header(false);directory.push(header(true));parts.push(h,bytes);offset+=h.length+bytes.length
  }
  const {runId,status,engine,selection,progress,issues,usage,limits,updatedAt,sourceSha256,checkpointSummary}=job
  const audit=job.approvalMode==='unattended'?{approvalMode:job.approvalMode,unattended:job.summary?.unattended}:{}
  file('运行记录.json',{runId,status,engine,selection,progress,issues,usage,limits,updatedAt,sourceSha256,checkpointSummary,...audit,approved:false})
  if(job.markdown)file('制作草稿.md',job.markdown)
  for(const [i,a] of job.artifacts.entries()){
    if(a?.data==null)continue
    const id=String(a.id||'data').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,56)
    if(id==='reading-md' && typeof a.data==='string')file('全量包阅读版.DRAFT.md',a.data)
    else if(id==='screenplay-md'&&typeof a.data==='string')file('编剧草稿.md',a.data)
    else if(id==='craft-md' && typeof a.data==='string')file('创作审核记录.md',a.data)
    else if(id==='storyboard-md' && typeof a.data==='string')file('分镜草稿.md',a.data)
    else if(id==='keyframes-md' && typeof a.data==='string')file('逐镜图像提示词草稿.md',a.data)
    else if(id==='pre-audit' && typeof a.data==='string')file('验收前底稿.md',a.data)
    else if(id==='independent-review' && typeof a.data==='object')file('独立文字复核记录.json',a.data)
    else file(`artifacts/${String(i+1).padStart(3,'0')}-${id}.${typeof a.data==='string'?'txt':'json'}`,a.data)
  }
  const footer=new Uint8Array(22),v=new DataView(footer.buffer)
  v.setUint32(0,0x06054b50,true);v.setUint16(8,directory.length,true);v.setUint16(10,directory.length,true)
  v.setUint32(12,directory.reduce((n,h)=>n+h.length,0),true);v.setUint32(16,offset,true)
  return new Blob([...parts,...directory,footer],{type:'application/zip'})
}
export function downloadDraftZip(job){
  let url
  try{
    const anchor=document.createElement('a')
    url=URL.createObjectURL(draftZip(job));anchor.href=url
    anchor.download=String(job.runId).replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)+'.DRAFT.zip'
    anchor.click();return true
  }catch{return false}
  finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
