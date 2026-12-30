// Only source identities tied to this shot. Never infer gender from a name.
const list=value=>Array.isArray(value)?value:[]
export function boundCast(clip,source){
  const ids=new Set(list(clip.bindings).filter(b=>b.kind==='character').map(b=>b.parentId||b.id))
  return list(source?.characters).filter(row=>ids.has(row.id)).map(({id,name,profile})=>({
    id,name,profile:typeof profile==='string'?profile.slice(0,160):''
  }))
}

export function castLanguageErrors(clip,text,source){
  // Be conservative about pronoun ownership. Mixed casts and quoted
  // speech may refer to other people and are left to the independent reader.
  const actors=boundCast(clip,source)
  if(actors.length!==1 || list(source?.characters).length!==1 ||
    list(clip.bindings).filter(b=>b.kind==='character').length!==1)return []
  const [{name,profile}]=actors
  const identity=profile.split(/[，,；;。]/u)[0].trim()
  if(!/^(?:[^的与和男女]{0,18})(?:男孩|女孩|男童|女童|男生|女生|少年男子|少女|男子|女子|男人|女人)$/u.test(identity))return []
  const direction=text.replace(/"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/gu,' ').split('Tone & Style:')[0]
  if(/\b(?:mother|father|grand(?:ma|pa|mother|father)|sister|brother|another|someone|parents?|stranger|off-screen voice of)\b/iu.test(direction))return []
  const male=identity.includes('男')
  const conflict=male?/\b(?:she|her|hers|herself)\b/iu:/\b(?:he|him|his|himself)\b/iu
  return conflict.test(direction)?['英文动作指令的代词与原稿中唯一角色 '+name+'（'+identity+'）不符，改用姓名，保留原声。']:[]
}
