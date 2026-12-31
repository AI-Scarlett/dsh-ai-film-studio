const id=value=>typeof value==='string' && value.trim()===value && !!value
const ids=values=>Array.isArray(values) && values.length>0 && values.every(id) && new Set(values).size===values.length

// Join the 01 event ledger to 09 by scene block. A location may recur
// after a change of clothing. Never join on location, shot order or name.
export function costumeForClip(clip,actor,costumes,blocks){
  const choices=costumes.filter(g=>g?.character_id===actor)
  if(!id(actor) || !choices.length || choices.some(g=>!id(g.costume_id) ||
    costumes.filter(x=>x?.costume_id===g.costume_id).length!==1))return
  const scope=choices[0].applicable_blocks
  if(choices.length===1 && (scope===undefined || Array.isArray(scope) && !scope.length))return choices[0]
  if(!ids(clip?.eventIds) || !Array.isArray(blocks) || !ids(blocks.map(b=>b?.scene_block_id)))return

  const owner=new Map()
  for(const block of blocks){
    if(!ids(block.event_ids))return
    for(const event of block.event_ids){
      if(owner.has(event))return
      owner.set(event,block.scene_block_id)
    }
  }
  const known=new Set(blocks.map(b=>b.scene_block_id))
  const byBlock=new Map()
  for(const garment of choices){
    if(!ids(garment.applicable_blocks))return
    for(const block of garment.applicable_blocks){
      if(!known.has(block) || byBlock.has(block))return
      byBlock.set(block,garment)
    }
  }
  // A clip can contain several events. One ledger row is sufficient
  // only when the same explicit garment covers every one of them.
  const director=clip.shotIR?.director
  if(director?.shot_id!==undefined && director.shot_id!==clip.id)return
  let chosen
  for(const event of clip.eventIds){
    const block=owner.get(event),garment=byBlock.get(block)
    if(!garment || chosen && garment!==chosen ||
      director?.scene_block_id!==undefined && director.scene_block_id!==block)return
    chosen=garment
  }
  return chosen
}

// Send identifiers only. The catalogue can span several windows but no
// writer prose, subsequent action or unverified location is a binding.
export function wardrobeMap(blocks){
  if(!Array.isArray(blocks) || !ids(blocks.map(b=>b?.scene_block_id)) ||
    !blocks.every(b=>ids(b.event_ids)) || !ids(blocks.flatMap(b=>b.event_ids)))return []
  return blocks.map(b=>[b.scene_block_id,b.event_ids])
}

export function scopedWardrobe(shots,costumes,blocks){
  const selected=[],errors=[]
  if(Array.isArray(costumes))for(const shot of shots){
    const id=shot?.shot_id||shot?.id
    const actors=Array.isArray(shot?.character_ids)?shot.character_ids:[]
    for(const actor of new Set(actors)){
      if(typeof actor!=='string')continue
      const choices=costumes.filter(g=>g?.character_id===actor)
      if(!choices.length || choices.length===1 && (choices[0].applicable_blocks===undefined ||
        Array.isArray(choices[0].applicable_blocks) && !choices[0].applicable_blocks.length))continue
      const garment=costumeForClip({id,eventIds:shot.event_ids,shotIR:{director:shot}},actor,costumes,blocks)
      if(garment)selected.push([id,actor,garment.costume_id])
      else errors.push(id+' '+actor+' 服装无法唯一匹配，请核对 01 的场次与 09 的 applicable_blocks，不按地点或镜号猜测换装。')
    }
  }
  return {selected,errors}
}

// Derive the reviewer's interpretation from the same join used at export.
// Empty scopes are global only when the wardrobe is unique for that actor.
export function wardrobeScopeBrief(costumes){
  if(!Array.isArray(costumes))return ''
  const common=costumes.filter(c=>id(c?.character_id) && Array.isArray(c.applicable_blocks) &&
    !c.applicable_blocks.length && costumeForClip({},c.character_id,costumes,[])===c)
  return common.length?'逐人计数，单套全程沿用的 applicable_blocks=[] 表示此人全部出现场次。当前解析为全程的 [人物,服装]：'+
    JSON.stringify(common.map(c=>[c.character_id,c.costume_id]))+'。只读场次映射用于核对，不要求把编号抄进空数组。若同人有换装证据、遗漏衣着或场次矛盾仍须退回。':''
}
