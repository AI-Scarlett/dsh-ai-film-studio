const roles = Object.freeze({front:"identity_face",face:"identity_face",side:"identity_side",back:"identity_back",outfit:"outfit",headless:"outfit",scene:"scene",prop:"prop"})
export function deriveReferenceRole(asset={},kind="") {
  const view = String(asset.view || asset.reference_views?.[0] || "").toLowerCase()
  const explicit = asset.reference_role || asset.role || ""
  if (view && (!roles[view] || explicit && roles[view] !== explicit)) return ""
  return roles[view] || (Object.values(roles).includes(explicit) || ["composition","voice","first_frame","last_frame"].includes(explicit) ? explicit : roles[kind] || "")
}
export function inspectReferenceAsset(asset={}) {
  const views = asset.reference_views || asset.views || []
  const wide = Number(asset.width)/Number(asset.height) >= 2.2
  const count = Math.max(1, Number(asset.view_count || 0),views.length || 0, Number(asset.layout_panels || 0))
  const multiview = count>1 || wide || Number(asset.face_count)>1 ||
    /contact_sheet|multiview|setting_sheet|collage|五视图|四视图|拼图|剧照|film_still/iu.test([asset.asset_type,asset.layout_type,asset.name,asset.filename].join(" "))
  return {is_multiview:multiview,view_count:count,split_items:[]}
}
export function referenceErrors(asset,kind="images") {
  const errors = []
  if (asset?.status !== "approved" || !asset.approved_at || !Number.isInteger(asset.version) || asset.version<1 ||
      !/^[0-9a-f]{64}$/i.test(asset.sha256 || "")) errors.push("参考素材缺少人工批准、版本或 SHA-256")
  if (kind === "images") {
    const role = deriveReferenceRole(asset)
    if (!role) errors.push("参考图缺少有效视图用途或视图与用途冲突")
    if (inspectReferenceAsset(asset).is_multiview) errors.push("禁止拼图、五视图或剧照作为单一身份参考，请裁成独立图片")
    if (/^identity_/.test(role) && (!asset.view || !asset.single_subject || !asset.clean_background ||
        (asset.face_count != null && asset.face_count !== 1 && role === "identity_face"))) errors.push("身份图须为已核验的单人、单角度、干净背景图")
  }
  return errors
}
