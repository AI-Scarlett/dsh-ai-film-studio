// Both Markdown exporters and the independent reader share this wire format.
// Keep ordinary names readable. Protect delimiters and escape '&' first so
// a literal entity is never decoded twice.
const encode=value=>String(value??'').replace(/[&<>\x60→\r\n]/gu,c=>'&#'+c.codePointAt(0)+';')
const decode=value=>value.replace(/&#(38|60|62|96|8594|13|10);/gu,(_,n)=>String.fromCodePoint(Number(n)))
export function referenceLabel({id,name,slot}){
  if(!id || /[\x60\r\n]/u.test(id))throw new Error('挂图编号无效')
  return '\x60'+id+'\x60 '+encode(name)+(slot?' → '+slot:'')
}

export function manifestRows(text){
  return text.split(/；(?=\s*\x60[^\x60\n]+\x60)/u).map(row=>{
    const m=/^\s*\x60([^\x60]+)\x60\s*([^\x60\n]+)$/u.exec(row)
    if(!m)return null
    // Old labels may contain literal arrows. The final arrow separates
    // the slot. Slot numbering is never inferred from the display name.
    const pos=m[2].lastIndexOf('→')
    const name=decode((pos<0?m[2]:m[2].slice(0,pos)).trim())
    const slot=pos<0?'':m[2].slice(pos+1).trim()
    if(!name || (pos>=0 && !slot))return null
    const subject=Number(slot.match(/<Subject (\d+)>/u)?.[1])||undefined
    const picture=Number(slot.match(/<Picture (\d+)>/u)?.[1])||undefined
    return {id:m[1],name,slot,subject,picture,kind:subject?'character':'asset'}
  })
}
