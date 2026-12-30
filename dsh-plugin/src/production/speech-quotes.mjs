const closing={'“':'”','「':'」','『':'』','"':'"'}

// Keep the original text and offsets. A narrator may read a quotation using
// the same delimiters as the renderer. Pair inside out, emit outside in.
export function* speechQuotes(text){
  const spans=[],pending=new Map()
  for(const m of text.matchAll(/[“”「」『』"\n]/gu)){
    const ch=m[0]
    if(ch==='\n'){pending.clear();continue}
    const stack=pending.get(ch)
    if(stack?.length){
      const span=stack.pop()
      span.end=m.index+1
      // A clip can end mid-quotation. If its outer opening has no balanced
      // end, the first inner closing is the renderer's own delimiter.
      if(stack.length)stack.at(-1).partial??=span.end
    }else if(closing[ch]){
      const close=closing[ch],span={index:m.index,close}
      if(!pending.has(close))pending.set(close,[])
      pending.get(close).push(span)
      spans.push(span)
    }
  }
  let last=0
  for(const {index,close,end,partial} of spans){
    if(index<last || !(end || partial))continue
    last=end || partial
    // The next clip can include the source's closing mark just inside
    // the renderer's. Straight quotes can instead start an adjacent turn.
    if(close!=='"')while(text[last]===close)last++
    if(last>index+2)yield {index,end:last,text:text.slice(index+1,last-1)}
  }
}

export function withoutSpeech(text){
  let cursor=0,out=''
  for(const span of speechQuotes(text)){
    out+=text.slice(cursor,span.index)
    cursor=span.end
  }
  return out+text.slice(cursor)
}
