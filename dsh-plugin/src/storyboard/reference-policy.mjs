const roles = Object.freeze({front:"identity_face",face:"identity_face",side:"identity_side",back:"identity_back",outfit:"outfit",headless:"outfit",scene:"scene",prop:"prop"})
export function deriveReferenceRole(asset={},kind="") {
  const view = String(asset.view || asset.reference_views?.[0] || "").toLowerCase()
  const explicit = asset.reference_role || asset.role || ""
  if (view && (!roles[view] || explicit && roles[view] !== explicit)) return ""
  return roles[view] || (Object.values(roles).includes(explicit) || ["composition","voice","first_frame","last_frame"].includes(explicit) ? explicit : roles[kind] || "")
}
export function inspectReferenceAsset(asset={}) {
  const views = [asset.reference_views, asset.views].find(Array.isArray) || []
  const numericCount = value => Number.isInteger(Number(value)) && Number(value) > 1 ? Number(value) : 1
  const count = Math.max(1, numericCount(asset.view_count), views.filter(value => String(value || "").trim()).length,
    numericCount(asset.layout_panels), numericCount(asset.panel_count), numericCount(asset.face_count))
  const evidenceText = [asset.asset_type,asset.layout_type,asset.layout,asset.name,asset.filename]
    .map(value => typeof value === "string" ? value : "").join(" ")
  const explicitSheet = /contact[_ -]?sheet|multi[_ -]?view|setting[_ -]?sheet|turnaround|character[_ -]?sheet|collage|五视图|三视图|四视图|多视图|拼图|设定图|剧照|film[_ -]?still/iu.test(evidenceText)
  const ratio = Number(asset.width) > 0 && Number(asset.height) > 0 ? Number(asset.width) / Number(asset.height) : 0
  const wideLayoutHint = ratio >= 2.2 && (Number(asset.layout_panels) > 1 || Number(asset.panel_count) > 1 || views.length > 1)
  const multiview = count > 1 || explicitSheet || wideLayoutHint
  return {is_multiview:multiview,view_count:count,split_items:views.map(value => String(value || "").trim()).filter(Boolean)}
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
