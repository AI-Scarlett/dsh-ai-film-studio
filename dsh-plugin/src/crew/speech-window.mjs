import {speechWindow} from '../production/speech-clock.mjs'
import {speechLength} from '../production/dialogue-lines.mjs'

// A numerical cross-check, not a recording or permission to shorten a line.
// This estimate is only defined for unambiguous Han speech and a unique rate.
export function speechWindowBrief(shots,rates){
  const rows=[],bounds=[],margins=[]
  for(const s of shots){
    const text=s.dialogue,window=s.staging?.speech
    if(typeof text!=='string' || !/^[\p{Script=Han}\s，。？！、…；：,.?!“”「」—]+$/u.test(text))continue
    const candidates=rates.filter(([id])=>id===s.shot_id)
    const rate=Number(candidates[0]?.[1]),count=speechLength(text)
    if(!s.shot_id || candidates.length!==1 || !Number.isFinite(rate) || rate<=0 || !count ||
      !Number.isFinite(window?.startSec) || !Number.isFinite(window.endSec) || window.endSec<=window.startSec)continue
    const available=Math.round((window.endSec-window.startSec)*1000)
    const needed=Math.ceil(count*1000/rate)
    if(!Number.isSafeInteger(available) || !Number.isSafeInteger(needed))continue
    rows.push([s.shot_id,count,rate,needed,available,available-needed])
    const editSec=s.edit_sec??s.staging.windowSec
    const span=speechWindow({staging:s.staging,editSec,speechWindow:s.speechWindow??s.speech_window})
    if(Number.isFinite(editSec) && span){
      bounds.push([s.shot_id,span.startSec,window.endSec,span.endSec])
      const usable=Math.floor((span.endSec-span.startSec)*1000+1e-7)
      margins.push([s.shot_id,usable,usable-needed])
    }
  }
  return rows.length?'\n【发声窗复算】镜号、汉字数、字/秒、按字数÷语速向上取整毫秒、预排窗毫秒、剩余毫秒。'+JSON.stringify(rows)+
    (bounds.length?' 【剪辑约束】镜号、起声秒、预计收声秒、剪辑或已声明硬限制的最晚收声秒。'+JSON.stringify(bounds)+' 【硬窗复算】镜号、可用毫秒、扣除发音估算后的可用毫秒。'+JSON.stringify(margins)+' 负数须核查，估算差与硬窗差分别报告。预排窗等于估算发音时长时，零余量指估算值，不能据此认定到达剪辑点。另核实后续动作、表演节奏和原稿明确的时限。':'')+
    ' 标点不计字。非负仅表示按该均速字数可容纳，停顿、情绪和尾音仍需试读，不能据此声称实测通过。接近零时保留试读提醒，不单凭估算置为返工。负余量、实测截词、对白遗漏或动作无法同步仍须指出，禁止删改原话或擅改速度。':''
}
