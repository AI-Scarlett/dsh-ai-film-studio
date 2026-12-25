    function inspectImageHeader(file) {
      const fail=()=>{throw new Error("图片格式无效；请使用未损坏的 PNG、JPEG 或 WebP 图片")}
      const cap=40*1024*1024
      if (!file || file.size<32 || file.size>20*1024*1024) throw new Error("请选择 20 MiB 以内的有效图片")
      return file.slice(0,Math.min(file.size,512*1024)).arrayBuffer().then(buffer=>{
        const b=new Uint8Array(buffer),u24=(i)=>b[i]|(b[i+1]<<8)|(b[i+2]<<16)
        let format="",width=0,height=0
        if (b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10) {
          format="png"
          const v=new DataView(buffer)
          width=v.getUint32(16);height=v.getUint32(20)
        } else if (b[0]===255&&b[1]===216) {
          format="jpeg"
          let i=2
          while (i+4<b.length) {
            if (b[i]!==255) {i++;continue}
            while (b[i]===255) i++
            const marker=b[i++]
            if (marker===0xda||marker===0xd9) break
            if ([0xd8,0x01,0xd0,0xd1,0xd2,0xd3,0xd4,0xd5,0xd6,0xd7].includes(marker)) continue
            const length=(b[i]<<8)|b[i+1]
            if (length<2||i+length>b.length) break
            if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
              height=(b[i+3]<<8)|b[i+4];width=(b[i+5]<<8)|b[i+6];break
            }
            i+=length
          }
        } else if (String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP") {
          format="webp"
          const kind=String.fromCharCode(...b.slice(12,16))
          if (kind==="VP8X"&&b.length>=30) {width=1+u24(24);height=1+u24(27)}
          else if (kind==="VP8 "&&b.length>=30&&b[23]===0x9d&&b[24]===0x01&&b[25]===0x2a) {
            width=((b[27]&0x3f)<<8)|b[26];height=((b[29]&0x3f)<<8)|b[28]
          } else if (kind==="VP8L"&&b.length>=25&&b[20]===0x2f) {
            width=1+(((b[22]&0x3f)<<8)|b[21]);height=1+(((b[24]&0x0f)<<10)|(b[23]<<2)|((b[22]&0xc0)>>6))
          }
        }
        const mime={png:"image/png",jpeg:"image/jpeg",webp:"image/webp"}[format]
        if (!format||!width||!height||(file.type&&file.type!==mime)) fail()
        if (width<16||height<16||width>16384||height>16384||width*height>cap) throw new Error("原图尺寸超过 40 MP 安全上限")
        return {format,width,height}
      })
    }

    function ReferencePicker({projectId,shotKey,reference,onSaved}) {
      const [image,setImage]=useState(null)
      const [sourceImage,setSourceImage]=useState(null)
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
        const bitmap=image.bitmap
        const width=crop?Math.floor(bitmap.width/5):bitmap.width
        const scale=Math.min(1,1800/Math.max(width,bitmap.height))
        canvas.width=Math.round(width*scale)
        canvas.height=Math.round(bitmap.height*scale)
        canvas.getContext("2d").drawImage(bitmap,crop?(crop-1)*width:0,0,width,bitmap.height,0,0,canvas.width,canvas.height)
        const inspect=async()=>{
          let count=null
          try { if (typeof FaceDetector!=="undefined") count=(await new FaceDetector({maxDetectedFaces:5}).detect(canvas)).length } catch {}
          const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"))
          if (!blob||blob.size>8*1024*1024) throw new Error("转码后的 PNG 超过 8 MiB 限制")
          const bytes=new Uint8Array(await blob.arrayBuffer())
          const dimensions=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
          const valid=bytes.length>=24&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71
          const outWidth=valid?dimensions.getUint32(16):0,outHeight=valid?dimensions.getUint32(20):0
          if (!valid||outWidth<16||outHeight<16||outWidth>8192||outHeight>8192||outWidth*outHeight>8000000) throw new Error("JPEG/WebP 转为 PNG 后尺寸或格式不符合检查要求")
          const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("读取转码图片失败"));reader.readAsDataURL(blob)})
          if (active) { setFaces(count);setPreview(dataUrl) }
        }
        void inspect().catch(err=>{if(active){setPreview("");setError(err.message)}})
        return ()=>{active=false}
      },[image,crop])
      useEffect(()=>()=>image?.bitmap?.close?.(),[image])
      const choose=async e=>{
        const file=e.target.files?.[0]
        if (!file) return
        setError("")
        setImage(null)
        setConfirmed(false)
        setPreview("")
        try {
          const info=await inspectImageHeader(file)
          const next=await createImageBitmap(file)
          if (next.width<16||next.height<16||next.width*next.height>40*1024*1024) {next.close?.();throw new Error("解码后的图片尺寸超过安全上限")}
          setCrop(0)
          setSourceImage(info)
          setImage({bitmap:next,source:info})
        } catch (err) {setError(err.message)}
      }
      const save=async()=>{
        setBusy(true)
        setError("")
        try {
          const result=await postStoryboard("/keyframes/reference",{project_id:projectId,shot_id:shotKey,
            asset_id:reference.assetId,version:reference.version,view,confirmed,face_count:faces,review_scene:view==="scene",
            source_image:sourceImage?{format:sourceImage.format,width:sourceImage.width,height:sourceImage.height}:null,
            png:preview.split(",")[1]})
          setImage(null)
          onSaved(result)
        } catch(err){setError(err.message)} finally {setBusy(false)}
      }
      return h("div",{className:"fs-col"},
        h("label",null,reference.version?"替换已确认参考图 v"+reference.version:"补充参考图",
          h("input",{type:"file",accept:"image/png,image/jpeg,image/webp",disabled:busy || !projectId,onChange:choose})),
        image && h("div",{className:"fs-col"},
          h("select",{className:"fs-select",value:crop,onChange:e=>{setConfirmed(false);setPreview("");setCrop(Number(e.target.value))}},
            ["整张单图","横排五视图 · 第 1 格","第 2 格","第 3 格","第 4 格","第 5 格"].map((s,i)=>h("option",{key:i,value:i},s))),
          h("select",{className:"fs-select",value:view,onChange:e=>{setView(e.target.value);setConfirmed(false)}},
            Object.entries({"":"选择用途",front:"正面",side:"侧面",back:"背面",outfit:"服装",scene:"空场景",prop:"单件道具"}).map(([k,v])=>h("option",{key:k,value:k},v))),
          preview && h("img",{src:preview,alt:"待确认裁切结果",style:{width:"100%",maxHeight:"300px",objectFit:"contain"}}),
          h("small",null,`${sourceImage?.format?.toUpperCase()||"图片"} 已转为 PNG 并通过尺寸检查；${faces===null?"未检测人脸数量，请人工核验":"检测到 "+faces+" 张人脸"}`),
          h("label",null,h("input",{type:"checkbox",checked:confirmed,onChange:e=>setConfirmed(e.target.checked)}),
            view==="scene"?"已核对无人空景，同意交给当前 DSH 模型核对家具和格位。换图后同场旧提示词和首尾帧需重新生成。":"已核对用途和画面，非拼图或剧照。人物为单人、单角度、干净背景，全身或半身。"),
          h(Btn,{disabled:busy || !view || !preview || !confirmed,onClick:save},"确认并写回这张图")),
        error && h("p",{className:"fs-error"},error))
    }

    function CrewActivity({ state, selectRole }) {
      const events=Array.isArray(state.recent_events) ? state.recent_events.filter(Boolean).slice(0,50) : []
      const progress=Array.isArray(state.role_progress) ? state.role_progress.filter(Boolean) : []
      const kinds={generation:'生成',audit:'复审',delivery:'交付',decision:'人工决定'}
      const statuses={NOT_RUN:'未运行',NO_OUTPUT:'未交付',DRAFT:'草稿',REVIEW:'待审核',APPROVED:'已批准',LOCKED:'已锁定',REVISION_REQUIRED:'需返工',PARSE_ERROR:'解析失败',returned:'模型已返回',failed:'调用失败',invalid_json:'格式错误',aborted:'已中止',approve:'人工批准',lock:'人工锁定',reject:'人工拒绝',rework:'退回返工'}
      return h('details',{className:'fs-details'},
        h('summary',null,`正式项目 · 岗位进度与近期记录（${events.length}）`),
        h('p',{className:'fs-muted'},'记录来自此项目的真实调用与决定，按最近时间倒序，最多显示 50 条。模型已返回不等于交付或人工批准；旧交付可能没有历史日志。'),
        ...progress.map(r=>h('div',{key:r.role_id,className:'fs-item'},
          h('div',{className:'fs-row'},h(Btn,{className:'sm',onClick:()=>selectRole(r.role_id)},`${r.role_id} ${r.role_name}`),
            h(Badge,{tone:r.current?'ok':'neutral'},statuses[r.status] || r.status || '未核实'),
            r.version!=null && `v${r.version} · ${r.current?'当前有效':'非当前有效交付'}`,
            r.logged ? `生成 ${r.call_count} 次 · 复审 ${r.audit_call_count} 次` : r.version!=null ? '历史交付未记调用' : '无调用记录'),
          r.missing_upstream?.length>0 && h('small',null,'缺少有效上游：'+r.missing_upstream.join('、')),
          r.coverage_issues?.length>0 && h('p',{className:'fs-warn'},r.coverage_issues.join('；')))),
        !events.length && h('p',{className:'fs-muted'},'暂无近期记录。'),
        ...events.map((event,index)=>h('details',{className:'fs-details',key:`event-${event.id ?? index}`},
          h('summary',null,[event.at && formatTime(event.at),event.role_id,kinds[event.kind] || event.kind,statuses[event.status] || event.status,event.version!=null?`v${event.version}`:''].filter(Boolean).join(' · ')),
          event.reason && h('p',null,`依据 / 返工原因：${event.reason}`),
          ...(Array.isArray(event.findings)?event.findings:[]).filter(Boolean).map((issue,i)=>h('p',{className:'fs-warn',key:i},[issue.shot_id,issue.responsible_agent,issue.field,issue.message].filter(Boolean).join(' · '))),
          h(Pre,{value:JSON.stringify({run_id:event.run_id,model:event.model,from_version:event.from_version,field:event.field,batch:event.batch,attempt:event.attempt,source_key:event.source_key,dependencies:event.dependencies,input_hash:event.input_hash,output_hash:event.output_hash,elapsed_ms:event.elapsed_ms,code:event.code},null,2)}))))
    }

    function DeliveryCenter({ studio }) {
      const projectId = studio.project.project_id
      const [state,setState] = useState({roles:[],outputs:{}})
      const [role,setRole] = useState("01")
      const [field,setField] = useState("")
      const [note,setNote] = useState("")
      const [catalog,setCatalog] = useState({cases:[],vendors:[],dimensions:{}})
      const [vendor,setVendor] = useState(studio.project.storyboard_meta?.vendors?.[0] || "")
      const [mode,setMode] = useState(studio.project.storyboard_meta?.modalities?.[0] || "")
      const deliveryKind = "prompt_text"
      const [offset,setOffset] = useState(0)
      const [detail,setDetail] = useState(null)
      const [values,setValues] = useState({})
      const [report,setReport] = useState({})
      const [result,setResult] = useState(null)
      const [busy,setBusy] = useState("")
      const [error,setError] = useState("")
      const out = state.outputs[role]
      const progress=state.role_progress?.find(r=>r.role_id===role)
      const maySubmit=out?.mode==='formal' && ['REVIEW','APPROVED'].includes(out.status) && !out.coverage_issues?.length && !progress?.missing_upstream?.length
      const pickRole=id=>{setRole(id);setField('');setNote('')}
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
        h(CrewActivity,{state,selectRole:pickRole}),
        row(select("剧组岗位",role,state.roles.map(roleOption),pickRole),
          button("刷新状态",()=>run("刷新",()=>refresh()))),
        h(CrewRoleInline,{key:role+"-"+(out?.version || 0),studio,roleId:role,onSaved:()=>run("刷新",()=>refresh())}),
        out && h("div",{className:"fs-col"},
          h("strong",null,"版本 "+out.version+" · "+(out.mode === "formal" ? "正式流程":"草稿")+" · 审核 "+out.audit_status),
          out.skip_upstream_reason && h("p",null,out.skip_upstream_reason),
          out.data?.production_constraint_audit?.findings?.length>0 && h(Pre,{value:JSON.stringify(out.data.production_constraint_audit.findings,null,2)}),
          (out.coverage_issues || []).map((msg,i)=>h("p",{key:i,className:"fs-warn"},msg)),
          select("审批范围",field,[["","整个岗位产物"],...(out.review_fields || []).map(f=>[f,f+" "+(out.field_decisions?.[f]?.action || "")])],setField),
          field && h(Pre,{value:JSON.stringify(field.split(".").reduce((obj,key)=>obj?.[key],out.data),null,2)}),
          h('p',{className:'fs-muted'},maySubmit?'请核对本版本及上游证据，填写依据并手动批准。字段批准不代表整个岗位通过，最终权限由服务端复核。':'草稿、缺少上游或非待审版本不可批准。请查看岗位进度，必要时退回返工。'),
          out.human_decision && h('p',null,['上次决定',out.human_decision.action,out.human_decision.at && formatTime(out.human_decision.at),out.human_decision.reason].filter(Boolean).join(' · ')),
          h("textarea",{className:"fs-textarea",rows:2,disabled:Boolean(busy),placeholder:"人工核对依据、退回原因或字段修订要求",value:note,onChange:e=>setNote(e.target.value)}),
          row(button("批准",()=>decide("approve"),!maySubmit || !note.trim()),button("锁定",()=>decide("lock"),!maySubmit || !note.trim() || (!field && out.status!=='APPROVED')),button("拒绝",()=>decide("reject"),!note.trim()),
            button("退回返工",()=>decide("rework"),!note.trim()))),
        h("hr"),
        row(select("模型渠道",vendor,[["","按镜头能力推荐"],...catalog.vendors.map(p=>[p.id,`${p.zh || p.en || p.id} · ${p.id}`])],id=>{setVendor(id);setMode("");setResult(null)}),
          select("生成模式",mode,[["","请选择模式或使用镜头已有模式"],...(profile?.modes || []).map(id=>[id,id])],setMode),
          h(Badge,null,"仅提示词文本")),
        profile && h("p",{className:"fs-muted"},[profile.evidence?.documentation,profile.evidence?.verified_at,"模板设计，未做真实生成验证"].filter(Boolean).join(" · ")),
        row(button("导出草稿",()=>exportPack(false)),button("逐镜复审并导出",()=>exportPack(true)),
          button('从岗位记录补导核对包',()=>run('补导',async()=>{
            const preview=await call('preview',{vendor,modality:mode})
            if(!preview?.markdown || !downloadText('crew-review.DRAFT.md',preview.markdown,'text/markdown;charset=utf-8')) throw new Error('核对包下载失败')
          }),!state.outputs['11'])),
        h('p',{className:'fs-muted'},'补导仅取当前项目各岗最新保存记录，列明缺项，不调用模型、不改变审批；不合并其他项目。'),
        busy && h("p",null,busy+"中…"),
        error && h("p",{className:"fs-error"},error),
        result && h("div",{className:"fs-col"},
          h("strong",null,result.status === "raw_export" ? "远程网关仅保存项目快照；请在独立生产或分镜工作台导出提示词包" : result.status === "completed" ? "已导出正式制作包" : "已导出草稿，请处理以下问题"),
          h("p",null,result.files?.prompt_pack_markdown || result.path),h(Pre,{value:JSON.stringify(result.gate,null,2)})),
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
