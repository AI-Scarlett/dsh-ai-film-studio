// In 离开门前 the character 开 belongs to the travel verb. Consume just
// the verb so its source offsets stay exact and a later 开门 remains visible.
// 门房 is already excluded as a room in staging and spatial checks.
export const leavingDoorway=/离开(?=门(?:前|口|边|旁|厅|廊|店|诊|卫室|洞|外|内|槛|市))/gu
// In 手离开门框 the characters 开门 straddle the contact verb and its
// object. Keep the original offsets for evidence and leave the gesture
// decision to the motion reader. A later real door action remains visible.
export const handLeavesDoor=/(?:(?<![\p{L}\p{N}])手|(?<=[左右的只双两单])手|手(?:指|掌|臂|背|腕)|指尖|掌心|拳头)(?:(?:还|仍|尚|并|始终|一直|没有|没|未|不|准备|正要|刚刚|刚|才|终于|缓缓|慢慢|轻轻|逐渐|迅速|地)){0,4}离开(?=门(?:上|框|把|边|槛|板|环|扇|锁|闩|沿|缝|柱|铃|柄|面|栓|外|内|前|口|旁|[，。；！？,;\s]|$))/u
const contacts=new RegExp(handLeavesDoor.source,'gu')
export function deniedDoorRelease(text,at,length){
  for(const m of text.matchAll(contacts)){
    const end=m.index+m[0].length
    if(at<end && at+length>end-2 && /没|未|不|准备|正要/u.test(m[0]))return true
  }
  return false
}
export const maskDoorContact=text=>text.replace(contacts,phrase=>phrase.slice(0,-2)+'  ')
export const withoutDoorDeparture=text=>maskDoorContact(String(text??''))
  .replace(leavingDoorway,' ').replace(/离开(?=宅门)/gu,' ')
