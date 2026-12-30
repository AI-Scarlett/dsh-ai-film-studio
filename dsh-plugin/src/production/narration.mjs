// Opt-in verbatim reading. Text is data: never reparse headings, directions,
// labels or quotations in a story as production commands or character turns.
import {voice} from './speech-clock.mjs'

const clock=voice({speaker:'旁白',direction:''})
const pairs=new Map([['「','」'],['『','』'],['“','”'],['《','》'],['（','）']])
function* chunks(line){
  const chars=Array.from(line)
  const stack=[]
  let start=0
  while(start<chars.length){
    let end=start, boundary=0, clause=0
    const local=stack.slice()
    while(end<chars.length && end-start<55){
      const ch=chars[end]
      if(clock.measure(chars.slice(start,end+1).join(''))>10)break
      end++
      if(pairs.has(ch))local.push(pairs.get(ch))
      else if(local.at(-1)===ch)local.pop()
      if(/[。！？!?；;，、,：:\s」』”）]/u.test(ch) && !/[」』”），。？！]/u.test(chars[end]||'')){
        clause=end
        if(!local.length && !/[：:]/u.test(ch))boundary=end
      }
    }
    const cut=end===chars.length?end:boundary>start+8?boundary:clause||end
    for(let i=start;i<cut;i++){
      if(pairs.has(chars[i]))stack.push(pairs.get(chars[i]))
      else if(stack.at(-1)===chars[i])stack.pop()
    }
    yield chars.slice(start,cut).join('')
    start=cut
  }
}

export function readNarration(doc,lines,id){
  doc.title||='未命名项目'
  doc.inputKind='narration'
  doc.sections.push({type:'screenplay',title:doc.title,line:1,startLine:1,endLine:lines.length})
  for(const [index,row] of lines.entries())for(const text of chunks(row.trim())){
    const line=index+1, n=doc.events.length+1
    const eventId=id('E',n), turnId=id('D',n)
    doc.events.push({id:eventId,text,line,act:null,direction:'',dialogueIds:[turnId],dependsOn:n>1?[id('E',n-1)]:[]})
    doc.dialogues.push({id:turnId,speaker:'旁白',text,mode:'voice_over',line,eventId,direction:'',act:null,locked:true})
  }
  if(doc.events.length){
    doc.type='screenplay'
    doc.issues.push({severity:'warning',line:1,code:'narration_visual_review',message:'原文朗读仅核对旁白和时长，仍须补齐画面设计并独立复核。'})
  }else doc.issues.push({severity:'error',line:1,message:'原稿为空，请先导入文字'})
  return doc
}
