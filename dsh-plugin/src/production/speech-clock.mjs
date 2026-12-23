// Clock the spoken form of numbers without changing the verbatim transcript.
function numberUnits(value) {
  if (value.length>4 || value.startsWith('0')) return value.length
  let units=0, zero=false
  for (const [i,digit] of [...value].entries()) {
    if (digit==='0') {zero=true;continue}
    if (zero) {units++;zero=false}
    if (!(i===0 && value.length===2 && digit==='1')) units++
    if (i<value.length-1) units++
  }
  return units
}

// Source-timed takes already have explicit in/out points. Reserve one shared
// half-second handle for the voice and motion, not two rounded-up handles.
export const OII_VOICE_PAD=0.5
// Local edit time. An estimated speech end is not a deadline. A following
// sequential action, the final cut or an explicit reservation is.
export function speechWindow(clip){
  const edit=clip.editSec??clip.durationSec
  const speech=clip.staging?.speech,declared=clip.speechWindow
  if(!speech && declared===undefined)return
  if(declared!==undefined && (!Number.isFinite(declared?.startSec) || !Number.isFinite(declared?.endSec) ||
     declared.startSec<0 || declared.endSec<=declared.startSec || declared.endSec>edit+0.0005))return null
  const startSec=Math.max(speech?.startSec??0,declared?.startSec??0)
  const endSec=Math.min(edit,speech?.limitSec??edit,declared?.endSec??edit)
  if(!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec>=endSec ||
    speech && (!Number.isFinite(speech.startSec) || speech.startSec<0))return null
  return {startSec,endSec}
}
export function fitsEdit(clip){
  const {clocks,editSec}=clip
  const window=speechWindow(clip)
  const spoken=clocks?.spokenSec??clocks?.speechSec??0
  return window!==null && spoken<=(window?window.endSec-window.startSec:editSec)+0.0005 &&
    Math.max(clocks?.actionSec||0,clocks?.cameraSec||0,clip.staging?.minimumSec||0)<=editSec
}
export function oiiSpeechSeconds(line){
  return voice(line,true).measure(String(line.text || ''))
}
export function voice(line,timed=false) {
  const slow=/小女孩|小男孩|儿童|童声|哭腔|哽咽|抽噎|颤抖|慢速|放慢|结巴/u.test(`${line.speaker} ${line.direction}`)
  const rate=slow ? 3 : 3.8
  const bufferSec=timed?OII_VOICE_PAD:1.5
  const spokenSeconds=text=>{
    let units=0, pauses=0, english=0
    for (const token of text.match(/\d+|[a-z]+(?:['’][a-z]+)*|…+|./giu) || []) {
      if (/^\d/u.test(token)) units+=numberUnits(token)
      else if (/\p{Script=Han}/u.test(token)) units++
      else if (/^[a-z]/iu.test(token)) english++
      else if (token.startsWith('…')) pauses+=0.5
      else if (/[，、；,;：:]/u.test(token)) pauses+=0.12
      else if (/[。！？!?]/u.test(token)) pauses+=0.2
    }
    // Short punctuation can fit within the ordinary breath allowance.
    return units/rate+english/(slow?2.2:2.8)+Math.max(0,pauses-0.5)
  }
  const precision=timed?1000:1
  return {rate,bufferSec,measure:text=>Math.ceil(spokenSeconds(text)*precision)/precision}
}
