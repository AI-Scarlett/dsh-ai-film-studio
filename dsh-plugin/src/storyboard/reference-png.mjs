import { inflateSync } from "node:zlib"
import { createHash } from "node:crypto"

// The workbench re-encodes a selected crop with canvas. Decode 8-bit,
// non-interlaced RGB(A) rows to look for gutters inside the actual image.
export function inspectReferencePng(bytes,visit) {
  const invalid=()=>{throw Object.assign(new Error("参考图须为有效的 RGB/RGBA PNG，最大 8 MiB、8 百万像素"),{status:400})}
  if (bytes.length<45 || bytes.length>8*1024*1024 || bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a" ||
      bytes.toString("ascii",12,16)!=="IHDR" || bytes[24]!==8 || ![2,6].includes(bytes[25]) || bytes[28]!==0) invalid()
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),channels=bytes[25]===6?4:3
  if (width<16 || height<16 || width>8192 || height>8192 || width*height>8000000) invalid()
  const chunks=[]
  let end=false
  for(let offset=8;offset+12<=bytes.length;) {
    const n=bytes.readUInt32BE(offset),tag=bytes.toString("ascii",offset+4,offset+8)
    if (offset+n+12>bytes.length) invalid()
    if(tag==="IDAT") chunks.push(bytes.subarray(offset+8,offset+8+n))
    offset+=n+12
    if(tag==="IEND"){end=true;break}
  }
  if (!end || !chunks.length) invalid()
  const stride=width*channels, size=(stride+1)*height
  let pixels
  try {pixels=inflateSync(Buffer.concat(chunks),{maxOutputLength:size})} catch {invalid()}
  if (pixels.length!==size) invalid()
  const columns=new Uint32Array(width), rows=new Uint32Array(height)
  for(let y=0;y<height;y++){
    const start=y*(stride+1)+1,filter=pixels[start-1]
    if (filter>4) invalid()
    for(let i=0;i<stride;i++){
      const pos=start+i, left=i>=channels?pixels[pos-channels]:0, up=y?pixels[pos-stride-1]:0, diagonal=y && i>=channels?pixels[pos-stride-1-channels]:0
      const a=Math.abs(up-diagonal), b=Math.abs(left-diagonal), c=Math.abs(left+up-2*diagonal)
      const predictor=filter===0?0:filter===1?left:filter===2?up:filter===3?(left+up)>>1:a<=b && a<=c?left:b<=c?up:diagonal
      pixels[pos]+=predictor
      if(i%channels===2){
        const lo=Math.min(pixels[pos],pixels[pos-1],pixels[pos-2]),hi=Math.max(pixels[pos],pixels[pos-1],pixels[pos-2])
        if(lo<230 && hi>16 || hi-lo>16){columns[Math.floor(i/channels)]++;rows[y]++}
      }
    }
  }
  if(typeof visit==='function')visit({pixels,width,height,channels,stride:stride+1})
  function panels(lines,span) {
    const min=Math.max(2,Math.floor(lines.length*0.012))
    let blocks=0,gap=min,run=0
    for (const n of lines) {
      if (n<span*0.01){gap++;if(gap>=min) run=0;continue}
      if (++run===min*2) blocks++
      gap=0
    }
    return Math.max(1,blocks)
  }
  return {width,height,format:"png",size_mb:bytes.length/1048576,bytes:bytes.length,
    layout_panels:Math.max(panels(columns,height),panels(rows,width)),sha256:createHash("sha256").update(bytes).digest("hex")}
}
