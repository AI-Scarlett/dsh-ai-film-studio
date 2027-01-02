// Opt-in local check. The Markdown being inspected never supplies file paths.
import {createHash} from 'node:crypto'
import {dirname,isAbsolute,relative,resolve} from 'node:path'
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {canon} from './asset-readback.mjs'

export function verifyMedia(manifest,file,plan){
  if(!Array.isArray(plan)||!plan.length||!Array.isArray(manifest?.requests))throw Error('素材核对需要阅读版及逐单元请求清单')
  const root=dirname(realpathSync(file)),seen=new Set(),checked=new Map()
  for(const request of manifest.requests){
    if(seen.has(request?.id))throw Error('重复的素材请求单元')
    const row=plan.find(v=>v.id===request?.id)
    if(!row||!Array.isArray(request.slots)||request.slots.length!==row.slots.length)throw Error('素材请求单元或槽位数量与正文不一致')
    seen.add(row.id)
    for(const [i,slot] of request.slots.entries()){
      const label=row.id+' 挂图槽 '+(i+1)
      if(canon(slot?.asset)!==row.slots[i]||!slot.file||isAbsolute(slot.file))throw Error(label+' 资产编号或路径错误')
      const path=realpathSync(resolve(root,slot.file)),rel=relative(root,path)
      if(!rel||isAbsolute(rel)||rel.startsWith('..'))throw Error(label+' 须位于清单目录内')
      if(!checked.has(path)){
        const stat=statSync(path)
        if(!stat.isFile()||stat.size>64*1024*1024)throw Error(label+' 请选择不超过 64 MiB 的普通图片')
        const bytes=readFileSync(path)
        const magic=bytes.subarray(0,12).toString('hex')
        if(!/^(?:89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/u.test(magic))throw Error(label+' 无法识别 PNG、JPEG 或 WebP 文件头')
        checked.set(path,createHash('sha256').update(bytes).digest('hex'))
      }
      if(checked.get(path)!==slot.sha256)throw Error(label+' 文件版本与请求指纹不一致')
    }
  }
  if(plan.some(row=>row.slots.length&&!seen.has(row.id)))throw Error('缺少对应单元的实图请求清单')
  if(!checked.size)throw Error('未读取到任何图片，文生视频无需素材清单')
  return {files:checked.size,requests:seen.size}
}
