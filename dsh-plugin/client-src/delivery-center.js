    function ReferencePicker({projectId,shotKey,reference,onSaved}) {
      const [image,setImage]=useState(null)
      const [crop,setCrop]=useState(0)
      const [view,setView]=useState(reference.view || "")
      const [preview,setPreview]=useState("")
      const [error,setError]=useState("")
      const [busy,setBusy]=useState(false)
      const [confirmed,setConfirmed]=useState(false)
      const [faces,setFaces]=useState(null)
      useEffect(()=>{
        let active=true
        setConfirmed(false)
        setFaces(null)
        setPreview("")
        if (!image) return
        const canvas=document.createElement("canvas")
        const width=crop?Math.floor(image.width/5):image.width
        const scale=Math.min(1,1800/Math.max(width,image.height))
        canvas.width=Math.round(width*scale)
        canvas.height=Math.round(image.height*scale)
        canvas.getContext("2d").drawImage(image,crop?(crop-1)*width:0,0,width,image.height,0,0,canvas.width,canvas.height)
        const inspect=async()=>{
          let count=null
          try { if (typeof FaceDetector!=="undefined") count=(await new FaceDetector({maxDetectedFaces:5}).detect(canvas)).length } catch {}
          if (active) { setFaces(count);setPreview(canvas.toDataURL("image/png")) }
        }
        void inspect()
        return ()=>{active=false}
      },[image,crop])
      const choose=async e=>{
        const file=e.target.files?.[0]
        if (!file) return
        setError("")
        setImage(null)
        try {
          if (file.size>20*1024*1024) throw new Error("请选择 20 MiB 以内的图片")
          const next=await createImageBitmap(file)
          setCrop(0)
          setImage(next)
        } catch (err) {setError(err.message)}
      }
      const save=async()=>{
        setBusy(true)
        setError("")
        try {
          const result=await postStoryboard("/keyframes/reference",{project_id:projectId,shot_id:shotKey,
            asset_id:reference.assetId,version:reference.version,view,confirmed,face_count:faces,png:preview.split(",")[1]})
          setImage(null)
          onSaved(result)
        } catch(err){setError(err.message)} finally {setBusy(false)}
      }
      return h("div",{className:"fs-col"},
        h("label",null,reference.version?"替换已确认参考图 v"+reference.version:"补充参考图",
          h("input",{type:"file",accept:"image/png,image/jpeg,image/webp",disabled:busy || !projectId,onChange:choose})),
        image && h("div",{className:"fs-col"},
          h("select",{className:"fs-select",value:crop,onChange:e=>setCrop(Number(e.target.value))},
            ["整张单图","横排五视图 · 第 1 格","第 2 格","第 3 格","第 4 格","第 5 格"].map((s,i)=>h("option",{key:i,value:i},s))),
          h("select",{className:"fs-select",value:view,onChange:e=>{setView(e.target.value);setConfirmed(false)}},
            Object.entries({"":"选择用途",front:"正面",side:"侧面",back:"背面",outfit:"服装",scene:"空场景",prop:"单件道具"}).map(([k,v])=>h("option",{key:k,value:k},v))),
          preview && h("img",{src:preview,alt:"待确认裁切结果",style:{width:"100%",maxHeight:"300px",objectFit:"contain"}}),
          h("small",null,faces===null?"未检测人脸数量，请人工核验":"检测到 "+faces+" 张人脸"),
          h("label",null,h("input",{type:"checkbox",checked:confirmed,onChange:e=>setConfirmed(e.target.checked)}),
            "已核对用途和画面，非拼图或剧照。人物为单人、单角度、干净背景，全身或半身。"),
          h(Btn,{disabled:busy || !view || !preview || !confirmed,onClick:save},"确认并写回这张图")),
        error && h("p",{className:"fs-error"},error))
    }

    function DeliveryCenter({ studio }) {
      const projectId = studio.project.project_id
      const [state,setState] = useState({roles:[],outputs:{}})
      const [role,setRole] = useState("01")
      const [field,setField] = useState("")
      const [note,setNote] = useState("")
      const [catalog,setCatalog] = useState({cases:[],vendors:[],dimensions:{}})
      const [vendor,setVendor] = useState("")
      const [mode,setMode] = useState("")
      const [deliveryKind,setDeliveryKind] = useState("api_request_package")
      const [offset,setOffset] = useState(0)
      const [detail,setDetail] = useState(null)
      const [values,setValues] = useState({})
      const [report,setReport] = useState({})
      const [result,setResult] = useState(null)
      const [busy,setBusy] = useState("")
      const [error,setError] = useState("")
      const out = state.outputs[role]
      const profile = catalog.vendors.find(p => p.id === vendor)
      const names = {identity:"人物身份",action:"动作准确性",physics:"动作物理",camera:"镜头语言",performance:"表演情绪",environment:"场景道具",timeline:"时间轴",sound:"声音对白",vendor:"厂商与素材"}
      const call = (action,body={}) => apiCrewRun({project_id:projectId,...body},action)
      const refresh = async (start=offset) => {
        const [roles,records] = await Promise.all([apiCrewState(projectId),call("cases",{offset:start})])
        if (!Array.isArray(roles?.roles) || !roles.outputs) throw new Error("当前服务不支持岗位审批")
        setState(roles)
        if (!Array.isArray(records?.vendors) || !Array.isArray(records?.cases)) throw new Error("当前服务不支持交付评测，请更新 Host 插件")
        setCatalog(records)
        setOffset(start)
      }
      const run = async (label,task) => {
        setBusy(label)
        setError("")
        try { await task() } catch (e) { setError(e.message) } finally { setBusy("") }
      }
      useEffect(() => { run("加载",()=>refresh(0)) },[projectId])
      const decide = action => run("审批",async () => {
        await call("decide",{role_id:role,version:out.version,field,action,reason:note})
        setField("")
        setNote("")
        await refresh()
      })
      const openCase = async id => {
        const data = await call("cases",{case_id:id})
        setDetail(data.cases[0])
        setReport({})
        setValues({})
      }
      const exportPack = review => run(review ? "逐镜复审及导出" : "导出草稿",async () => {
        const saved = await apiCall("film_export_project",{project_id:projectId},{vendor,...(mode ? {modality:mode} : {}),delivery_kind:deliveryKind,review_intent:review})
        setResult(saved)
        await refresh(0)
      })
      const row = (...items) => h("div",{className:"fs-row"},...items)
      const button = (title,fn,disabled=false) => h(Btn,{disabled:Boolean(busy)||disabled,onClick:fn},title)
      const select = (label,value,items,change) => h(Field,{label},h("select",{className:"fs-select",value,disabled:Boolean(busy),onChange:e=>change(e.target.value)},
        items.map(([id,title])=>h("option",{key:id,value:id},title))))
      const input = (key,label) => h(Field,{label},h("textarea",{rows:2,className:"fs-textarea",value:report[key] || "",onChange:e=>setReport({...report,[key]:e.target.value})}))
      const roleOption = r => {
        const record = state.outputs[r.id]
        return [r.id,r.id+" "+r.name+" · "+(record?.status || "未生成")+(record && !record.current && ["APPROVED","LOCKED"].includes(record.status) ? "（已失效）":"")]
      }
      return h(Card,{title:"生产审批与提示词交付",subtitle:"按岗位顺序审核，版本变化后重新确认下游。逐镜复审会调用当前模型，素材不会自动外传。"},
        row(select("剧组岗位",role,state.roles.map(roleOption),id=>{setRole(id);setField("");setNote("")}),
          button("刷新状态",()=>run("刷新",()=>refresh()))),
        h(CrewRoleInline,{key:role+"-"+(out?.version || 0),studio,roleId:role,onSaved:()=>run("刷新",()=>refresh())}),
        out && h("div",{className:"fs-col"},
          h("strong",null,"版本 "+out.version+" · "+(out.mode === "formal" ? "正式流程":"草稿")+" · 审核 "+out.audit_status),
          out.skip_upstream_reason && h("p",null,out.skip_upstream_reason),
          out.data?.production_constraint_audit?.findings?.length>0 && h(Pre,{value:JSON.stringify(out.data.production_constraint_audit.findings,null,2)}),
          (out.coverage_issues || []).map((msg,i)=>h("p",{key:i,className:"fs-warn"},msg)),
          select("审批范围",field,[["","整个岗位产物"],...(out.review_fields || []).map(f=>[f,f+" "+(out.field_decisions?.[f]?.action || "")])],setField),
          field && h(Pre,{value:JSON.stringify(field.split(".").reduce((obj,key)=>obj?.[key],out.data),null,2)}),
          h("textarea",{className:"fs-textarea",rows:2,placeholder:"退回原因或字段修订要求",value:note,onChange:e=>setNote(e.target.value)}),
          row(button("批准",()=>decide("approve")),button("锁定",()=>decide("lock")),button("拒绝",()=>decide("reject"),!note.trim()),
            button("退回返工",()=>decide("rework"),!note.trim()))),
        h("hr"),
        row(select("模型渠道",vendor,[["","按镜头能力推荐"],...catalog.vendors.map(p=>[p.id,p.id+" · "+p.status_badge])],id=>{const next=catalog.vendors.find(p=>p.id===id);setVendor(id);setMode("");if(next)setDeliveryKind(next.capability?.deliverables?.includes("api_request_package")?"api_request_package":next.capability?.deliverables?.includes("prompt_text")?"prompt_text":"api_request_package")}),
          select("生成模式",mode,[["","请选择模式或使用镜头已有模式"],...(profile?.modes || []).map(id=>[id,id])],setMode),
          select("交付类型",deliveryKind,[...(profile?.capability?.deliverables?.includes("api_request_package") ? [["api_request_package","API 请求包"]] : []),...(profile?.capability?.deliverables?.includes("prompt_text") ? [["prompt_text","仅提示词文本"]] : [])],setDeliveryKind)),
        profile && h("p",{className:"fs-muted"},profile.evidence.documentation+" · "+profile.evidence.verified_at+" · 模板设计，未做真实生成验证"),
        row(button("导出草稿",()=>exportPack(false)),button("逐镜复审并导出",()=>exportPack(true))),
        busy && h("p",null,busy+"中…"),
        error && h("p",{className:"fs-error"},error),
        result && h("div",{className:"fs-col"},
          h("strong",null,result.status === "completed" ? "已导出正式制作包" : "已导出草稿，请处理以下问题"),
          h("p",null,result.path),h(Pre,{value:JSON.stringify(result.gate,null,2)})),
        h("h3",null,"提示词交付能力评测中心"),
        h("p",{className:"fs-muted"},"生成前记录提示词设计评分。生成后仅记录你提供的真实结果，复测会追加一条记录。"),
        ...catalog.cases.map(item=>h("div",{key:item.case_id,className:"fs-item"},
          row(h("span",null,item.shot_id+" · "+item.vendor+" · "+formatTime(item.created_at)+" · 设计 "+(item.pre_generation?.total ?? "未评")+" · 实测 "+(item.latest_score ?? (item.failure_type ? "失败 · "+(names[item.failure_type] || item.failure_type) : "未评"))),
            button("查看与评分",()=>run("读取",()=>openCase(item.case_id)))))),
        row(button("上一页",()=>run("读取",()=>refresh(offset-40)),offset===0),button("下一页",()=>run("读取",()=>refresh(offset+40)),catalog.cases.length<40)),
        detail && h("div",{className:"fs-col"},
          h("strong",null,detail.shot_id+" · "+detail.vendor),
          h(Pre,{value:detail.prompt || "本镜未通过编译"}),
          ...(detail.rework || []).map((task,i)=>h("div",{key:i,className:"fs-item"},
            row(h("span",null,task.field+" · "+task.reason),button("定位岗位 "+task.responsible_role,()=>{
              setRole(task.responsible_role)
              setField("")
              setNote(task.shot_id+" "+task.field+" "+task.reason)
            })))),
          h("details",null,h("summary",null,"原始分镜、参数、素材、审核和复测记录"),h(Pre,{value:JSON.stringify(detail,null,2)})),
          detail.review==="needs_review" && h("div",{className:"fs-col"},
            input("reason","核实上方待确认项后填写依据"),
            button("确认本镜并保留依据",()=>run("确认",async()=>{
              await call("confirm",{case_id:detail.case_id,reason:report.reason})
              setDetail(null)
              setResult({gate:"已记录。重新逐镜复审并导出时，仅对同一版本生效。"})
            }),!report.reason?.trim())),
          select("实测结果",report.failure_type || "",[["","已生成视频"],["submission","提交失败"],...Object.entries(names).map(([key,title])=>[key,title+"问题"]),["other","其他失败"]],value=>setReport({...report,failure_type:value})),
          input("result","实际视频文件名或平台任务 ID"),input("defects","观察到的缺陷"),input("revised_prompt","本次复测使用的修改版提示词"),
          row(...Object.entries(catalog.dimensions).map(([key,weight])=>h(Field,{key,label:names[key]+" "+weight+"%"},
            h("input",{type:"number",min:0,max:100,className:"fs-input",value:values[key] ?? "",onChange:e=>setValues({...values,[key]:e.target.value})})))),
          button("保存生成后评分",()=>run("保存",async ()=>{
            await call("result",{case_id:detail.case_id,...report,generation_success:!report.failure_type,scores:report.failure_type?{}:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]))})
            await openCase(detail.case_id)
            await refresh()
          }),!detail.prompt || !report.result?.trim() || !report.failure_type && Object.keys(catalog.dimensions).some(key=>!values[key]?.trim()))))
    }
