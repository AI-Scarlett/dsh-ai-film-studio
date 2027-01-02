// Generated with npm run build:precheck. MIT. Do not edit by hand.

// dsh-plugin/src/production/reading-edit.mjs
var stateNames = { identity: "身份", holder: "持有人", count: "数量", position: "位置", light: "灯光", condition: "状态" };
var routes = { sync: "同步", bridge: "跨切", post: "后配" };
var encode = (x) => typeof x === "string" && x.trim() && !/[\r\n]/u.test(x) ? x.trim().replaceAll("&", "&amp;").replaceAll("｜", "&#65372;").replaceAll("→", "&#8594;").replaceAll("<", "&lt;").replaceAll("`", "&#96;") : "〔无效〕";
var decode = (x) => x.replaceAll("&#65372;", "｜").replaceAll("&#8594;", "→").replaceAll("&lt;", "<").replaceAll("&#96;", "`").replaceAll("&amp;", "&");
var number = (x) => Number.isFinite(x) ? String(x) : "〔无效〕";
var span = (x) => Array.isArray(x) && x.length === 2 ? x.map(number).join("–") + "秒" : "〔无效〕";
var keyed = (names, v) => Object.keys(names).find((k) => names[k] === v);
var list = (x) => x === void 0 ? [] : Array.isArray(x) ? x : [null];
var readDub = (text) => text.split(" ｜ ").map(decode);
function editNotes(r) {
  const lines = [];
  const add = (label2, ...parts2) => lines.push("- " + label2 + "：" + parts2.join(" ｜ "));
  if (r.sourceVersion !== void 0) add("剪辑版本", encode(r.sourceVersion));
  if (r.takes !== void 0) add("素材内取用", list(r.takes).map(span).join("、"));
  if (r.light !== void 0) add("灯态编号", encode(r.light));
  for (const item of list(r.requiredMasks)) add("遮罩任务", encode(item));
  for (const row of list(r.speech)) {
    const { line, route, source, program, speaker, text, reason } = row || {};
    const parts2 = [number(line), routes[route] || "〔无效〕"];
    if (source != null || route !== "post") parts2.push("素材 " + span(source));
    parts2.push("成片 " + span(program));
    for (const [k, v] of Object.entries({ 发声人: speaker, 原词: text, 依据: reason })) if (v != null) parts2.push(k + " " + encode(v));
    add("逐句声音", ...parts2);
  }
  for (const row of list(r.states)) {
    const { id, track, before, after, delta, reason } = row || {};
    const parts2 = [encode(id)];
    if (track != null) parts2.push("时间线 " + encode(track));
    for (const key3 of /* @__PURE__ */ new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
      const format = key3 === "count" ? number : encode;
      parts2.push((stateNames[key3] || "〔无效〕") + " " + format(before?.[key3]) + " → " + format(after?.[key3]));
    }
    if (delta != null) parts2.push("增减 " + number(delta));
    if (reason != null) parts2.push("依据 " + encode(reason));
    add("跨镜状态", ...parts2);
  }
  return lines;
}
function readNotes(header, record, fail) {
  const keys2 = { 剪辑版本: "sourceVersion", 灯态编号: "light", 遮罩任务: "requiredMasks", 逐句声音: "speech", 跨镜状态: "states" };
  const original = new Set(Object.keys(record));
  for (const raw of header.split(/\r?\n/u)) {
    const m = raw.match(/^\s*-\s*(剪辑版本|灯态编号|遮罩任务|逐句声音|跨镜状态)\s*[：:]\s*(.*)$/u);
    if (!m) continue;
    const [, label2, value2] = m, key3 = keys2[label2], parts2 = value2.split(/\s*｜\s*/u);
    const invalid = () => fail(label2 + " 重复或格式无效");
    if (original.has(key3) || value2.includes("〔无效〕") || parts2.some((x) => !x.trim())) {
      invalid();
      continue;
    }
    if (["light", "sourceVersion"].includes(key3)) {
      if (parts2.length !== 1 || Object.hasOwn(record, key3)) invalid();
      else record[key3] = decode(value2);
      continue;
    }
    const rows5 = record[key3] ??= [];
    if (key3 === "requiredMasks") {
      rows5.push(decode(value2));
      continue;
    }
    const state2 = key3 === "states";
    const row = state2 ? { id: decode(parts2.shift()), before: {}, after: {} } : { line: Number(parts2.shift()), route: keyed(routes, parts2.shift()) };
    const labels = state2 ? { 时间线: "track", 增减: "delta", 依据: "reason" } : { 素材: "source", 成片: "program", 发声人: "speaker", 原词: "text", 依据: "reason" };
    const seen = /* @__PURE__ */ new Set();
    for (const part of parts2) {
      const [, name2, v] = part.match(/^(\S+)\s+(.+)$/u) || [];
      if (!v || seen.has(name2)) {
        invalid();
        continue;
      }
      seen.add(name2);
      const field = state2 && keyed(stateNames, name2);
      if (field) {
        const pair2 = v.split(/\s*→\s*/u);
        if (pair2.length !== 2 || pair2.some((s) => !s)) {
          invalid();
          continue;
        }
        const parse = field === "count" ? Number : decode;
        row.before[field] = parse(pair2[0]);
        row.after[field] = parse(pair2[1]);
      } else if (!Object.hasOwn(labels, name2)) invalid();
      else if (name2 === "素材" || name2 === "成片") {
        const range4 = v.match(/^(\d+(?:\.\d+)?)\s*[-–至]\s*(\d+(?:\.\d+)?)秒$/u);
        if (!range4) invalid();
        else row[labels[name2]] = range4.slice(1).map(Number);
      } else row[labels[name2]] = name2 === "增减" ? Number(v) : decode(v);
    }
    rows5.push(row);
  }
}

// dsh-plugin/src/production/oii-evidence.mjs
var caption = /^(?:画面(?:浮现|出现|显示))?(?:手语翻译字幕|字幕翻译手语|手语字幕|字幕翻译|字幕卡|字幕|片尾字幕|结尾字幕卡)[：:]?\s*/u;
var quotes = /“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"\n]+)"/gu;
var cue = /((?:轻声|低声|温柔|轻柔|急促|轻微|哽咽|呜咽|抽泣|哭泣|颤抖|沙哑|含泪){0,4}的?(?:呜咽声|气音|哭声|喘息声))$/u;
var isSpeaker = (s) => typeof s === "string" && s.trim() && !/[“”「」『』"：:]/u.test(s);
function speechFields(value2, speech2) {
  const lines = [], captions = [];
  const spans = [...value2.matchAll(quotes)];
  if (!spans.length) {
    if (caption.test(value2)) return { lines, captions: [value2] };
    const turn = speech2(value2);
    return turn && !/[“”「」『』"]/u.test(value2) ? { lines: [turn], captions } : null;
  }
  if (spans.length > 1 && spans.every((m, i) => !i || m[0][0] === spans[0][0][0] && m.index === spans[i - 1].index + spans[i - 1][0].length) && /^[^“”「」『』"：:，,、；;\s]{1,32}[：:]\s*$/u.test(value2.slice(0, spans[0].index)) && /^[。.\s]*$/u.test(value2.slice(spans.at(-1).index + spans.at(-1)[0].length))) {
    const prefix2 = value2.slice(0, spans[0].index);
    if (!caption.test(prefix2) && !/众人|两人|合声|轮流|依次|分别|字幕|无对白/u.test(prefix2)) {
      const turns = spans.map((m) => speechFields(prefix2 + m[0], speech2));
      if (turns.every((t) => t?.lines?.length === 1)) return { lines: turns.flatMap((t) => t.lines), captions };
    }
  }
  let pos = 0;
  for (const [i, m] of spans.entries()) {
    let head = value2.slice(pos, m.index).trim().replace(/^[+＋/／、；;，,。]+\s*/u, "");
    pos = m.index + m[0].length;
    if (caption.test(head) && !head.replace(caption, "").trim()) {
      captions.push(head + m[0]);
      continue;
    }
    head = head.replace(/[：:]\s*([（(][^（）()]+[）)])$/u, "$1：");
    const lead = head.replace(/[：:]\s*$/u, "").trim();
    if (!isSpeaker(lead)) return null;
    const direction = lead.match(cue)?.[1];
    const speaker = direction ? lead.slice(0, -direction.length).trim() : lead;
    if (!speaker || !/[：:]$/u.test(head) && !/(说|道|答|问|喊)$/u.test(lead)) return null;
    const text = m.slice(1).find((x) => x != null);
    const turn = speech2(speaker + "：“" + text + "”");
    if (!turn || turn.text !== text) return null;
    const tail = value2.slice(pos, spans[i + 1]?.index).match(/^\s*[（(]([^（）()]+)[）)][。.]?/u);
    const notes = [turn.direction, direction];
    if (tail) {
      pos += tail[0].length;
      if (caption.test(tail[1])) captions.push(tail[1]);
      else notes.push(tail[1]);
    }
    turn.direction = notes.filter(Boolean).join("，");
    lines.push(turn);
  }
  return /^[。.\s]*$/u.test(value2.slice(pos)) ? { lines, captions } : null;
}

// dsh-plugin/src/production/dialogue-lines.mjs
function speechCounts(text) {
  const raw = String(text).normalize("NFKC").replace(/(\d+(?:\.\d+)?)%/gu, "百分之$1").replace(/(?<=\d)\.(?=\d)/gu, "点");
  const chars = (raw.match(/[\p{Script=Han}\d]/gu) || []).length;
  const words = (raw.replace(/[\p{Script=Han}\d]/gu, " ").match(new RegExp("\\p{L}+(?:['’]\\p{L}+)*", "gu")) || []).length;
  return { chars, words };
}
function speechBudget(text, span2, direction = "") {
  const { chars, words } = speechCounts(text);
  const slow = /慢拍|放慢|缓慢|慢速|慢半拍|慢悠悠|童声|儿童|低语|温厚平缓|哽咽|\bslow\b/iu.test(direction);
  const minimum = chars / (slow ? 3 : 4.2) + words / (slow ? 2.2 : 2.8);
  const rate = (chars + words) / span2;
  const extreme = chars / 8.4 + words / 5.6 > span2 + 5e-4;
  const message = minimum > span2 + 5e-4 ? chars + words + " 字 / " + rate.toFixed(2) + " 字每秒，净发声窗 " + Number(span2.toFixed(3)) + " 秒，" + (slow ? "慢速或童声" : "常速") + "估时 " + Number(minimum.toFixed(3)) + " 秒，" + (extreme ? "严重超速，请重排或拆句" : "请试读") : "";
  return { minimum, message, extreme };
}
function speechLength(text) {
  const { chars, words } = speechCounts(text);
  return chars + words;
}
var marker = /\[(对白|OS(?:\/画外音)?|画外音|旁白)\]/iu;
var speakerName = /^[\p{L}\p{N}·_ ]{1,24}$/u;
var ignore = /^(?:动作|音效|说明|场景|结论|画面|对白|提示词|Sound|LOCKS|备注|质检|审核|示例|台词|对白统计|时长|证据)$/iu;
function splitSpeechLine(line) {
  const before = line.match(/^[（(]([^）)]+)[）)]\s*(?=\S)/u);
  const body = line.slice(before?.[0].length || 0).trim();
  const text = body.replace(/^(?:“([\s\S]+)”|「([\s\S]+)」|『([\s\S]+)』|"([\s\S]+)")[。.]?$/u, (_, a, b, c, d) => a || b || c || d);
  return { body, text, direction: before?.[1] || "" };
}
function narrativeLabel(value2) {
  const found = value2.match(/^([\p{Script=Han}]{2,4}?)((?:立刻|马上|瞬间|忽然|突然|随即|赶紧|连忙|急忙|慢慢)?(?:换上|露出|摆出|收起|挤出).{0,12}(?:表情|笑容|神色|笑脸|笑意))$/u);
  return found ? { name: found[1], direction: found[2] } : null;
}
var quotes2 = /“([^”]+)”|「([^」]+)」|『([^』]+)』|"([^"]+)"/gu;
var screenCue = /^(?:\*{1,2}|【)?(?:屏显|(?:手机|电脑|电视)?屏幕(?:上)?(?:显示|文字|字幕|提示|弹出|写着)?|手机(?:显示|弹出)|(?:上|下)方显示)(?:\*{1,2}|】)?\s*(?:[：:](?!\s*\[(?:对白|画外音|旁白|OS))|(?=[「“『"]))/u;
var nextTurn = /^(?:\[(?:对白|旁白|画外音|OS)|(?:\*{1,2})?[\p{L}\p{N}·_／/ -]{1,24}(?:[（(][^）)]*[）)])?(?:\*{1,2})?\s*[：:])/u;
var quoteEnds = /* @__PURE__ */ new Map([["「", "」"], ["“", "”"], ["『", "』"], ['"', '"'], ["（", "）"], ["(", ")"]]);
function screenParts(value2) {
  if (!/屏幕|屏显|手机|方显示/u.test(value2) || timedRow.test(value2) || shotRow.test(value2)) return;
  const visible = [], rest = [], stack = [];
  let start = 0, screen = screenCue.test(value2);
  function push(end) {
    const part = value2.slice(start, end).trim();
    if (part) (screen ? visible : rest).push(part);
  }
  for (let i = 0; i < value2.length; i++) {
    const ch = value2[i];
    if (stack.at(-1) === ch) {
      stack.pop();
      continue;
    }
    if (quoteEnds.has(ch)) {
      stack.push(quoteEnds.get(ch));
      continue;
    }
    if (stack.length || !/[；;。，,！？]/u.test(ch)) continue;
    const next = value2.slice(i + 1).trimStart();
    const nextScreen = screenCue.test(next);
    if (!nextScreen && !(screen && nextTurn.test(next))) continue;
    push(!screen && /[。！？]/u.test(ch) && !/[」”』"]$/u.test(value2[i - 1]) ? i + 1 : i);
    start = i + 1;
    screen = nextScreen;
  }
  push(value2.length);
  if (visible.length) return { visible, rest };
}
var dialogueField = /^(?:【(?:台词对白|人物对话|人物对白|人物台词|对白|台词)】\s*[：:]?|(?:台词对白|人物对话|人物对白|人物台词|对白|台词)\s*[：:])\s*/u;
var voiceLabel = /^(?:画外音|旁白|独白)\s*[/／·-]\s*/u;
var voice = /(?:画外音?|旁白|独白|心声|内心|\b(?:V\.?O|O\.?S)\b|voice[-_ ]?over)/iu;
var stamp = String.raw`(?:\d{1,3}[:：](?:[0-5]\d[:：])?[0-5]\d|\d+)(?:\.\d{1,3})?`;
var wholeStamp = new RegExp("^" + stamp + "$", "u");
var timedRow = new RegExp(String.raw`^(\d{1,3})\s+(${stamp})\s*(?:秒|s)?\s*[-–—至~～]\s*(${stamp})(?![\d:：.])(?:\s*(?:秒|s(?![a-z])))?\s*`, "iu");
var shotRow = /^S\d{2,4}\s+/u;
var deliveryOnly = /^(?:轻声|低声|小声|高声|大声|齐声|柔声|沉声|哽咽|笑着|哭着|缓缓|慢慢|急忙|随后|接着|平静地|小心地|轻轻地?)$/u;
var describedSpeech = /(?:同时|一边|轻声|低声|小声|高声|大声|齐声|柔声|沉声|哽咽|笑着|哭着|缓缓|慢慢|急忙|随后|接着|平静地|小心地|轻轻地?|笑)?(?:说|劝|问|答|叫|喊|道)$/u;
var beforeLedger = /^(?:\d+[:：]\d|9[:：](?:16|21))\s*[。；;，,]\s*(.+)$/u;
function ledgerSetting(rows5, marker3 = timedRow) {
  const i = rows5.findIndex((v) => marker3.test(v));
  return i > 0 ? rows5[i - 1].match(beforeLedger)?.[1]?.replace(quotes2, "") || "" : "";
}
var kin = /^(?:父亲|母亲|爸爸|妈妈|老爸|老妈|女儿|儿子|老人|奶奶|爷爷|老太太|弟弟|妹妹|姐姐|哥哥|丈夫|妻子|外公|外婆|孩子|老师|司机)$/u;
var subject = /^(?:把|向|望|仍|抬|站|坐|说|问|答|低|轻|笑|哭|摸|看|抚|拉|伸|蹲|转|摇|点|收|端|捧|推|拿|喘|尝|眼|叫|凑|睁|闭|指|拍|替|冲|举|靠|朝|抓|扶|握|喊|放|躺|走|跑|停|拎|摘|系|对|在|，|：|:)/u;
function settingSpeakers(sentence, setting) {
  if (!setting) return [];
  const found = [];
  for (const n of [2, 3, 4]) {
    const name2 = sentence.slice(0, n);
    if (!/^[\p{Script=Han}]{2,4}$/u.test(name2) || !setting.includes(name2) || deliveryOnly.test(name2) || !subject.test(sentence.slice(n))) continue;
    if (kin.test(name2) || /^(?:[老小阿][\p{Script=Han}]|[\p{Script=Han}](?:师傅|医生|老师|大爷|大娘|奶奶|爷爷|阿姨|叔叔|警官))$/u.test(name2) || !/^(?:他|她|这|那|在|从|把|只|然后|接着|两人|对方|窗外|门外|画外|声音|此时)/u.test(name2) && setting.split(name2).slice(1).some((t) => /^(?:[，。；、]|$|穿|戴|坐|站|在|和|与|正|手|身)/u.test(t))) found.push(name2);
  }
  return found;
}
function ledgerTurns(value2, names, setting) {
  const marker3 = value2.match(timedRow) || value2.match(shotRow);
  if (!marker3) return;
  const turns = [];
  let last = marker3[0].length;
  for (const match of value2.matchAll(/“([^”]+)”|「([^」]+)」|『([^』]+)』/gu)) {
    const prefix2 = value2.slice(last, match.index).trim();
    last = match.index + match[0].length;
    const sentence = prefix2.split(/[。！？；]/u).at(-1).trim();
    const label2 = sentence.split(/[，,]/u).at(-1).replace(/[：:]$/u, "").trim();
    if (screenCue.test(label2 + "：")) continue;
    const off2 = label2.match(/^([\p{Script=Han}]{2,6}?)(?:的)?(?:画外音(?:又|再|接着)?(?:说|问|答|响起)?|声音从画外传来)$/u);
    const voiced = off2 && (/^(?:成年|年幼|年轻)?(?:父亲|母亲|爸爸|妈妈|女儿|儿子|老人|奶奶|爷爷|丈夫|妻子)$/u.test(off2[1]) || names.includes(off2[1]) || setting.includes(off2[1])) ? off2[1] : null;
    if (!voiced && !/(?:[：:]|说|问|劝|答|喊|道|叫|叫了?一声|喊了?一声)$/u.test(prefix2)) continue;
    const aged = label2.match(/^(\d{1,3}岁(?:老)?(?:母亲|父亲|女儿|儿子|老人|男孩|女孩|爷爷|奶奶|姐姐|妹妹|哥哥|弟弟))/u)?.[1];
    const exact2 = label2.replace(/^同时/u, "").replace(describedSpeech, "");
    const parallel = sentence.match(/^([\p{Script=Han}]{2,4})一边[^。！？]{1,70}一边(?:说|问|答|喊)[：:]?$/u)?.[1];
    const synchronous = parallel && setting.includes(parallel) && !deliveryOnly.test(parallel) && !/^(?:两人|他们|她们|大家|有人|对方|画外|旁白|声音)$/u.test(parallel) ? parallel : null;
    const actor = label2 !== exact2 && /^[\p{Script=Han}]{2,4}$/u.test(exact2) && setting.includes(exact2) && !deliveryOnly.test(exact2) && !/^(?:她们|他们|有人|大家|两人|对方|画外|旁白|同时|一起|随后|接着|突然|立刻|马上|慢慢|转身|然后|此时|声音|只听|一边)/u.test(exact2) && prefix2.slice(0, -sentence.length).includes(exact2);
    const pool = [.../* @__PURE__ */ new Set([...names, ...settingSpeakers(label2, setting), ...settingSpeakers(sentence, setting), ...actor ? [exact2] : []])];
    const named2 = pool.filter((n) => label2.startsWith(n) && (describedSpeech.test(label2.slice(n.length)) || subject.test(label2.slice(n.length)) || label2 === n));
    const candidates = named2.length ? named2 : pool.filter((n) => sentence.startsWith(n) || label2.startsWith(n));
    const concurrent = actor && label2.startsWith("同时" + exact2) ? exact2 : synchronous;
    const speaker = voiced || aged || (concurrent && candidates.every((n) => n === concurrent) ? concurrent : candidates.length === 1 ? candidates[0] : null);
    if (!speaker) return;
    turns.push({ speaker, mode: voiced || voice.test(label2) ? "voice_over" : "on_screen", text: match[1] || match[2] || match[3], direction: prefix2 });
  }
  return turns.length ? turns : void 0;
}
function numberedTurns(numbered, setting = "") {
  const names = /* @__PURE__ */ new Set(), starts = /* @__PURE__ */ new Map(), mentions = /* @__PURE__ */ new Map();
  const bodies = numbered.map((row) => row.replace(timedRow, "").replace(shotRow, ""));
  for (const body of bodies) {
    const prefix2 = body.slice(0, 2);
    starts.set(prefix2, (starts.get(prefix2) || 0) + 1);
    const found = /* @__PURE__ */ new Set();
    for (const m of body.matchAll(/[\p{Script=Han}]{2,}/gu)) for (let i = 0; i < m[0].length; i++) {
      for (let n = 2; n <= 4 && i + n <= m[0].length; n++) found.add(m[0].slice(i, i + n));
    }
    for (const name2 of found) mentions.set(name2, (mentions.get(name2) || 0) + 1);
  }
  if (numbered.length >= 2) for (const body of bodies) {
    const familiar = body.match(/^(?:老|小|阿)[\p{Script=Han}](?=把|向|说|笑|看|转|摇|抬|低|点|伸|拿|走|跑|答|问|劝|站|坐)/u)?.[0];
    if (familiar && starts.get(familiar) > 1) names.add(familiar);
    const titled = body.match(/^([\p{Script=Han}](?:师傅|医生|老师|大爷|大娘|奶奶|爷爷|阿姨|叔叔|警官))(?=[，。；：]|把|向|望|看|仍|抬|站|坐|说|问|答|低|轻|笑)/u)?.[1];
    if (titled && mentions.get(titled) > 1) names.add(titled);
    for (const m of body.matchAll(/(?:^|[。，；！？])([\p{Script=Han}]{2,10})[：:]?[“「『]/gu)) {
      const name2 = m[1].replace(describedSpeech, "");
      if (name2 !== m[1] && name2.length >= 2 && name2.length <= 4 && !deliveryOnly.test(name2) && mentions.get(name2) > 1) names.add(name2);
    }
  }
  const candidates = [...names];
  return new Map(numbered.map((v) => [v, ledgerTurns(v, candidates, timedRow.test(v) ? setting : "")]));
}
var notSpeaker = /^(?:无(?:台词|对白|对话)?|静音|无声|无人说话|字幕(?:提示)?|镜头叙事功能|分镜功能|叙事功能|画面描述|人物动作|人物表情与微动作|声音|音乐与音效|环境音|配乐|SFX|BGM)$/iu;
var productionField = /^(?:角色|人物|道具|时间|地点|场次|场景|情绪|状态锁|光影|转场|摄影|机位|镜头|景别|画幅|运镜|音乐|旁注|环境|字卡|叙事字幕|片尾字幕|结尾钩子|音效|动作|灯光|表演|内外景|风格|标题|画面|背景|时空信息|服装|叙事功能|字幕)(?:设定|说明|提示|标注|介绍|信息|参数|描述|要求|清单|关系|小传|动作|设计)?$/u;
var stripBullet = (row) => row.trim().replace(/^(?:[-+⚬●○•◆►]|\d+[.、])\s*/u, "");
var stripMarkup = (row) => stripBullet(row.replace(/\\?\*{1,2}/gu, ""));
function castVoice(previous, turn) {
  if (!previous || /画内|同步口型/u.test(turn.direction)) return false;
  const row = stripMarkup(previous).match(/^(?:角色|人物)\s*[：:]\s*(.+)$/u);
  return !!row && row[1].split(/[、；;]/u).some((field) => {
    const cast = field.trim().match(/^([^（(]+)[（(]([^）)]+)[）)]$/u);
    return cast && cast[1].trim() === turn.speaker && voice.test(cast[2]);
  });
}
function fieldTurn(value2) {
  const m = value2.match(/^([\p{L}\p{N}·_ .／/-]{1,32}?)(?:[（(]([^）)]*)[）)])?\s*[：:]\s*(.+)$/u);
  if (!m) return null;
  const raw = m[1].trim(), direction = m[2] || "";
  const speaker = raw.replace(voiceLabel, "").replace(/(?:画外音|旁白|[ ·/／-](?:V\.?O\.?|O\.?S\.?))$/iu, "").trim() || raw;
  if (!speakerName.test(speaker) || ignore.test(speaker) || notSpeaker.test(speaker)) return null;
  return { speaker, text: m[3].replace(/^“(.*)”$/u, "$1"), direction, voiceOver: voice.test(raw + " " + direction) };
}
function scriptRows(lines, voiceOnly) {
  const rows5 = [], sections2 = [];
  let delimiter = "";
  let inScript = false, hasLedger = false;
  const hasScript = lines.some((line) => {
    const fence3 = line.match(/^\s*(\x60{3,}|~{3,})/u)?.[1];
    if (fence3) {
      if (!delimiter) delimiter = fence3;
      else if (fence3.startsWith(delimiter)) delimiter = "";
      return false;
    }
    if (delimiter) return false;
    if (/^#{1,6}\s/u.test(line)) {
      if (/(?:分场|场次|拍摄|锁定|完整|终版)剧本/u.test(line) && !/质检|复盘|审核|示例/u.test(line)) inScript = true;
      else if (/逐句|对白清单|台词清单|分镜|质检|附录/u.test(line)) {
        if (/逐句台词|逐句对白|对白清单|台词清单|对白汇总/u.test(line)) hasLedger = true;
        inScript = false;
      }
      return false;
    }
    return inScript && /[:：]\s*\S|无对白|无发声/u.test(line);
  });
  let fence2 = null, plainScene = false;
  const scene2 = /^\s*(?:#{1,6}\s*)?(?:第\s*[\d一二三四五六七八九十百零〇]+\s*场|场景\s*[\d一二三四五六七八九十百零〇]+|【人物】|(?:INT|EXT)\.)/iu;
  const board = /^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:导演|参考|完整)?分镜(?:脚本|视频提示词|表)?(?:[：:\s（(]|$)/u;
  for (const [index, raw] of lines.entries()) {
    const delimiter2 = raw.match(/^\s*(\x60{3,}|~{3,})[ \t]*(.*)$/u);
    if (delimiter2) {
      if (!fence2) fence2 = { lang: delimiter2[2].trim(), token: delimiter2[1], scene: false, prompt: false };
      else if (delimiter2[1].startsWith(fence2.token) && !delimiter2[2].trim()) fence2 = null;
      continue;
    }
    if (!fence2 && /^\s*(?:模块[\d一二三四五六七八九十]+\s*[：:]\s*)?附录(?:\s*$|[：:、\s])/u.test(raw)) {
      sections2.length = 1;
      sections2[1] = { skip: true, appendix: true };
      continue;
    }
    const head = !fence2 && raw.match(/^\s*(#{1,6})\s+(.+)$/u);
    if (head) {
      plainScene = false;
      const level = head[1].length, title = head[2].replace(/[*_\x60]/gu, "");
      sections2.length = level;
      const skip = hasScript && /^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:逐句台词|对白清单|台词清单|逐句对白|对白汇总)(?:$|[（(：:])/u.test(title) || /^附录/u.test(title) || board.test(title) || level > 1 && !scene2.test(raw) && /回溯/u.test(title) || level > 1 && /附录|示例|质检|审核|审查|分镜|提示词|删戏测试记录|故事圣经|资产清单|自检|复盘/u.test(title);
      const ledger = !hasScript && hasLedger && /逐句台词|逐句对白|对白清单|台词清单|对白汇总/u.test(title);
      const named3 = !skip && (ledger || /(?:场次|分场|拍摄|正片|完整|终版)剧本|(?:^|[、\s.])剧本(?:$|正文|[（(：:\s])|screenplay|screenwriter/iu.test(title));
      const possible = scene2.test(raw) || /^四、\s*$/u.test(title);
      if (named3 && !sections2.some((s) => s.appendix)) sections2.length = 0;
      sections2[level] = { skip, named: named3, possible, appendix: /附录|示例/u.test(title), board: skip && /分镜/u.test(title) };
      continue;
    }
    if (!fence2 && board.test(stripMarkup(raw))) {
      sections2.push({ skip: true, board: true });
      continue;
    }
    if (!fence2 && /^---+\s*$/u.test(raw) && sections2.some((s) => s.named) && !sections2.some((s) => s.appendix || s.board)) sections2.length = sections2.findIndex((s) => s?.named) + 1;
    if (sections2.some((s) => s.skip)) continue;
    if (!fence2) {
      if (scene2.test(raw)) plainScene = true;
      if (voiceOnly && !plainScene && !sections2.some((s) => s.named || s.possible)) {
        for (const m of stripMarkup(raw).matchAll(/(?:^|[。；;])\s*([\p{L}\p{N}·]{1,12})[，,：:]\s*只(?:出|有|用)画外音/gu)) voiceOnly.add(m[1]);
      }
    }
    if (fence2) {
      if (!/^(?:text|txt|剧本|screenplay|markdown|md)?$/iu.test(fence2.lang)) continue;
      if (scene2.test(raw) || /^(?:剧本|screenplay)$/iu.test(fence2.lang)) fence2.scene = true;
      if (/^\s*(?:绑定图 |References @|\[\s*\d[\d.:]*\s*(?:s|秒)?\s*[-–—])/iu.test(raw)) fence2.prompt = true;
    }
    if (raw.trim() && !/^\s*[|>#]/u.test(raw)) rows5.push({ index, raw, fence: fence2, plainScene, possible: sections2.some((s) => s.possible), named: sections2.some((s) => s.named) });
  }
  const available = rows5.filter((r) => !r.fence?.prompt);
  const named2 = available.some((r) => r.named);
  const scope = named2 ? "named" : available.some((r) => r.possible) ? "possible" : null;
  const scoped = scope ? available.filter((r) => r[scope]) : available;
  const framed = scoped.some((r) => r.fence?.scene);
  return framed ? scoped.filter((r) => r.fence?.scene || named2 && (r.fence || marker.test(r.raw) || /^\s*△/u.test(r.raw))) : scoped;
}
function labelledParts(raw) {
  const marks = [...raw.matchAll(new RegExp(marker, "giu"))];
  if (marks.length < 2) return [raw];
  const offsets = [0];
  for (const m of marks.slice(1)) {
    const prefix2 = raw.slice(0, m.index);
    const speaker = prefix2.match(/(?:^|[\s。！？；!?.”」])([\p{L}\p{N}·_]{1,24}(?:[（(][^）)]*[）)])?\s*[：:]\s*)$/u);
    offsets.push(m.index - (speaker?.[1].length || 0));
  }
  return offsets.map((start, i) => raw.slice(start, offsets[i + 1]));
}
function dialogueLines(script) {
  const lines = String(script).split(/\r?\n/u);
  const result = [];
  const shots = lines.findIndex((s) => /^\s*(?:#{1,6}\s*)?模块[一二三四五六七八九十\d]+\s*[：:]\s*(?:全片逐镜头|完整脚本)/u.test(s));
  const voiceOnly = /* @__PURE__ */ new Set();
  const rows5 = scriptRows(lines, voiceOnly).filter((r) => r.index >= shots || r.named);
  const inScript = (r) => r.named || r.possible || r.plainScene || r.fence?.scene;
  const numbered = rows5.flatMap((r) => {
    const v = stripMarkup(r.raw);
    return timedRow.test(v) || inScript(r) && shotRow.test(v) ? [v] : [];
  });
  const ledger = numberedTurns(numbered, ledgerSetting(rows5.map((r) => stripMarkup(r.raw))));
  for (const row of rows5) for (const raw of (screenParts(stripBullet(row.raw))?.rest ?? [row.raw]).flatMap(labelledParts)) {
    const { index } = row;
    const stripped = stripMarkup(raw);
    const line = stripped.replace(dialogueField, "");
    const locked = /\bLOCKED\b/iu.test(line);
    const add = (speaker2, text, os2 = false, direction = "") => {
      text = text.trim();
      if (text) result.push({ line: index + 1, locked, speaker: speaker2, text, ...direction ? { direction } : {}, ...os2 ? { voiceOver: true } : {} });
    };
    if (timedRow.test(stripped) || shotRow.test(stripped)) {
      if (timedRow.test(stripped) || inScript(row)) for (const turn of ledger.get(stripped) || [])
        add(turn.speaker, turn.text, turn.mode === "voice_over");
      continue;
    }
    const mark2 = line.match(marker);
    if (mark2) {
      const prefix2 = line.slice(0, mark2.index).trim();
      if (prefix2 && !/[：:]$/u.test(prefix2)) continue;
      let label2 = prefix2.replace(/[：:]$/u, "").trim();
      const os2 = mark2[1] !== "对白";
      let body = line.slice(mark2.index + mark2[0].length).split(/\[(?:OS|对白|音效|SFX|旁白|画外音)|\x60?LOCKED\b/iu)[0].trim();
      if (!label2) {
        const inner = body.match(/^([\p{L}\p{N}·_ ]{1,24}(?:[（(][^）)]*[）)])?)\s*[：:]\s*(.+)$/u);
        if (inner && !/(?:点|分|秒)$|^(?:凌晨|上午|下午|早晨|晚上)/u.test(inner[1])) {
          label2 = inner[1].trim();
          body = inner[2];
        }
      }
      const direct = label2.match(/[（(]([^）)]*)[）)]$/u);
      let name3 = direct ? label2.slice(0, direct.index).trim() : label2;
      if (name3 && (!speakerName.test(name3) || ignore.test(name3) || notSpeaker.test(name3))) continue;
      const spoken2 = splitSpeechLine(body);
      const direction = [direct?.[1], spoken2.direction].filter(Boolean).join("，");
      const off3 = os2 || voice.test(direction) || voiceOnly.has(name3) && !/画内|同步口型/u.test(direction);
      let text = spoken2.text;
      if (os2) {
        const recorded = spoken2.body;
        if (!name3) name3 = recorded.match(/^([\p{Script=Han}]{1,8}?)(?=(?:脆生生|轻轻|低声|大声|稚嫩|清脆)?(?:说|喊|念|的一句|的声音|的录音)[「“"『])/u)?.[1] || "";
        const pieces = [...recorded.matchAll(quotes2)];
        if (pieces.length && /^(?:.*(?:童声|语音|说|喊|念|声响|录音|一句))?[「“"『]/u.test(recorded))
          text = pieces.map((m) => m.slice(1).find(Boolean)).join("");
      }
      add(name3, text, off3, direction);
      continue;
    }
    if (line !== stripped) {
      const parsed = speechFields(line.replace(/\s+\x60?LOCKED\x60?\s*$/iu, ""), fieldTurn);
      for (const turn of parsed?.lines || []) add(turn.speaker, turn.text, turn.voiceOver || castVoice(lines[index - 1], turn));
      continue;
    }
    const named2 = line.replace(voiceLabel, "");
    if (inScript(row) && /^\s*\*\*[^*]+\*\*\s*[：:]\s*[^\s“「『"]/u.test(raw)) {
      const parsed = fieldTurn(line.replace(/\s+\x60?LOCKED(?:\s*#\d+)?\x60?\s*$/iu, ""));
      if (parsed && !productionField.test(parsed.speaker)) {
        add(parsed.speaker, parsed.text, parsed.voiceOver || voiceOnly.has(parsed.speaker) && !/画内|同步口型/u.test(parsed.direction));
        continue;
      }
    }
    const speaker = named2.match(/^([\p{L}\p{N}·_ ]{1,24}?)(?:[（(]([^）)]*)[）)])?\s*[：:]\s*([“「『"].*)$/u);
    if (!speaker || ignore.test(speaker[1].trim()) || notSpeaker.test(speaker[1].trim())) continue;
    const name2 = named2 !== line ? speaker[1].trim().replace(/(?<=.)(?:惊呼|喊道|说道|问道|答道)$/u, "") : speaker[1].trim();
    const off2 = named2 !== line || voice.test(speaker[2] || "") || voiceOnly.has(name2) && !/画内|同步口型/u.test(speaker[2] || "");
    for (const m of speaker[3].matchAll(quotes2)) add(narrativeLabel(name2)?.name || name2, m.slice(1).find(Boolean), off2);
  }
  return result;
}

// dsh-plugin/src/production/edit-map.mjs
var ms = (n) => Math.round(n * 1e3) / 1e3;
var near = (a, b) => Math.abs(a - b) < 5e-4;
var valid = (r) => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[0] >= 0 && r[1] > r[0];
var length = (r) => r[1] - r[0];
var includes = (a, b) => a[0] <= b[0] + 5e-4 && a[1] >= b[1] - 5e-4;
var same = (a, b) => near(a[0], b[0]) && near(a[1], b[1]);
var object = (v) => v && typeof v === "object" && !Array.isArray(v);
function readEditRecord(header, fail) {
  const rows5 = [...header.matchAll(/^[ \t]*-?[ \t]*剪辑依据[：:][ \t]*(.*)$/gmu)];
  let record = {};
  if (rows5.length) {
    try {
      record = JSON.parse(rows5[0][1]);
    } catch {
      record = null;
    }
    if (rows5.length !== 1 || !object(record)) {
      fail("剪辑依据重复或 JSON 无效");
      return {};
    }
    for (const key3 of ["light", "sourceVersion"]) {
      if (Object.hasOwn(record, key3) && (typeof record[key3] !== "string" || !record[key3].trim())) {
        fail("剪辑依据 " + key3 + " 须为非空字符串");
        delete record[key3];
      }
    }
    for (const key3 of ["takes", "speech", "states"]) {
      if (Object.hasOwn(record, key3) && !Array.isArray(record[key3])) {
        fail("剪辑依据 " + key3 + " 须为数组");
        delete record[key3];
      }
    }
  }
  readNotes(header, record, fail);
  const local = [...header.matchAll(/^[ \t]*-?[ \t]*(?:素材内取用|素材入出点?|源入出点?)[：:][ \t]*(.*)$/gmu)];
  if (local.length) {
    const spans = local[0][1].split(/[，,、]/u).map((part) => {
      const r = part.match(/^\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*$/iu);
      return r ? [+r[1], +r[2]] : null;
    });
    if (local.length !== 1 || record.takes || !spans.every(valid)) fail("素材内取用重复或入出点无效");
    else record.takes = spans;
  }
  return record;
}
function editSegments(u, fail) {
  const edit = u.editSec ?? u.durationSec;
  const takes = u.editRecord?.takes ?? (near(edit, u.durationSec) ? [[0, u.durationSec]] : null);
  if (!takes) return [];
  if (!Array.isArray(takes) || !takes.length || takes.some((r) => !valid(r) || r[1] > u.durationSec + 5e-4)) {
    fail("素材内取用越界、空缺或逆序");
    return [];
  }
  let cursor = u.startSec;
  const result = takes.map((source) => {
    const start = cursor;
    cursor = ms(cursor + length(source));
    return { source, program: [start, cursor] };
  });
  if (!near(cursor, u.endSec)) fail("素材内取用合计与成片时码不符");
  return result;
}
function projectSource(segments, source) {
  return segments.filter((s) => includes(s.source, source)).map((s) => source.map((n) => ms(s.program[0] + n - s.source[0])));
}
function soundMap(u, end, issue) {
  const assigned = /* @__PURE__ */ new Map();
  for (const r of u.editRecord?.speech || []) {
    const w = u.speechWindows?.[r?.line - 1];
    const post = r?.route === "post";
    if (!w || !Number.isInteger(r.line) || assigned.has(w) || !["sync", "bridge", "post"].includes(r.route) || !valid(r.program) || r.program[1] > end + 5e-4 || r.text != null && r.text !== w.text || r.speaker != null && r.speaker !== w.speaker || (post ? r.source != null : !valid(r.source) || !includes([w.start, w.end], r.source) || !near(length(r.source), length(r.program)))) {
      issue("speech_map", "逐句声音映射的行号、原词、声源或入出点无效");
      continue;
    }
    if (r.route === "sync") {
      if (!u.segments.length || !projectSource(u.segments, r.source).some((p) => same(p, r.program))) {
        const room = Math.max(0, ...u.segments.map(({ source: [a, b] }) => Math.min(b, r.source[1]) - Math.max(a, r.source[0])));
        const missing = ms(length(r.source) - room);
        issue("speech_trim", "第 " + r.line + " 句同步原声未完整落在对应取用段" + (missing > 0 ? "，连续取用缺 " + missing + " 秒" : "，请核对成片映射"));
        continue;
      }
    } else {
      if (!w.voiceOver && (typeof r.reason !== "string" || !r.reason.trim())) {
        issue("speech_route", "第 " + r.line + " 句画内改跨切或后配缺少口型处理依据");
        continue;
      }
      issue("speech_route", "第 " + r.line + " 句已排" + (post ? "后配" : "跨切") + "，须核对原词、口型与实际音轨", "review");
    }
    const budget = speechBudget(w.text, length(r.program), w.direction);
    if (budget.message && (r.route !== "sync" || length(r.program) < w.end - w.start - 5e-4))
      issue("speech_rate", "第 " + r.line + " 句声音映射 " + budget.message, budget.extreme ? "blocker" : "review");
    assigned.set(w, r);
  }
  return assigned;
}
function checkEditTimeline(units, visible = []) {
  const inserts = units.flatMap((u) => [...u.insertsBefore || [], ...u.insertsAfter || []]);
  const stop = [...units, ...inserts].reduce((end, u) => Math.max(end, u.endSec), 0);
  const tracks = /* @__PURE__ */ new Map();
  const timeline = {
    rate: 4.2,
    generatedSec: 0,
    usedSec: 0,
    insertSec: ms(inserts.reduce((n, i) => n + i.endSec - i.startSec, 0)),
    programEndSec: ms(stop),
    speechUnits: 0,
    characters: 0,
    overBudget: [],
    impossible: [],
    missingTakes: [],
    units: []
  };
  for (const u of units) {
    const issue = (code, message, severity = "blocker") => u.unitIssues.push({ code, message, severity });
    const edit = u.editSec ?? u.durationSec;
    if (!(edit > 0) || edit > u.durationSec + 5e-4 || !near(u.endSec - u.startSec, edit))
      issue("edit_duration", "取用时长与生成长度或成片时码冲突");
    if (!u.segments.length && edit < u.durationSec) {
      issue("edit_pending", "缺素材内入出点，无法定位剪辑段", "review");
      timeline.missingTakes.push(u.id);
    }
    const mapped = soundMap(u, stop, issue);
    const windows = u.speechWindows || [];
    for (const w of windows) {
      const actual = mapped.get(w);
      if (!actual || !w.speaker) continue;
      const prev = tracks.get(w.speaker);
      if (prev && actual.program[0] < prev.end - 5e-4)
        issue("speech_map_overlap", w.speaker + " 逐句音轨与 " + prev.id + " 重叠或换序，请核实", "review");
      tracks.set(w.speaker, { id: u.id, end: actual.program[1] });
    }
    const entry2 = {
      id: u.id,
      line: u.headerLine,
      origin: u.origin,
      durationSec: u.durationSec,
      program: [u.startSec, u.endSec],
      takes: u.segments,
      sourceVersion: u.editRecord.sourceVersion,
      voices: windows.map((w, i) => ({
        line: i + 1,
        speaker: w.speaker,
        voiceOver: w.voiceOver,
        window: [w.start, w.end],
        basis: w.source,
        characters: speechLength(w.text),
        mapped: mapped.get(w)
      }))
    };
    timeline.units.push(entry2);
    if (u.postOnly) {
      if (windows.length || u.turns.length || u.bindings.length || !u.post_masks.length || !/片名|标题卡/u.test(u.prompt))
        issue("post_title", "后期标题卡须有对应排版任务，不得带发声或视频挂图");
      if (edit < 3) issue("title_read", "片名卡仅 " + edit + " 秒，建议预留至少 3 秒", "review");
      entry2.postOnly = true;
      timeline.insertSec = ms(timeline.insertSec + edit);
    } else {
      timeline.generatedSec = ms(timeline.generatedSec + u.durationSec);
      timeline.usedSec = ms(timeline.usedSec + edit);
    }
    if (!windows.length) continue;
    timeline.speechUnits++;
    timeline.characters += entry2.voices.reduce((n, w) => n + w.characters, 0);
    const sync = windows.filter((w) => !mapped.has(w) || mapped.get(w).route === "sync");
    const demand = (w) => w.minimum ?? speechBudget(w.text, edit).minimum;
    const estimate = sync.reduce((n, w) => n + demand(w), 0);
    if (estimate > edit + 1e-8) {
      timeline.overBudget.push(u.id);
      issue("edit_estimate", "按逐句语速估算需 " + estimate.toFixed(2) + " 秒，取用 " + edit + " 秒，请试读", "review");
    }
    const pending = sync.filter((w) => !mapped.has(w));
    if (!pending.length) continue;
    if (u.segments.length) {
      for (const w of pending) {
        const room = Math.max(0, ...u.segments.map(({ source: [a, b] }) => Math.min(b, w.end) - Math.max(a, w.start)));
        const label2 = "第 " + (windows.indexOf(w) + 1) + " 句";
        if (room < 5e-4) issue("speech_trim", label2 + " 发声窗与素材内取用无交集");
        else if (room + 5e-4 < w.end - w.start) issue("speech_edge", label2 + " 预排窗仅部分落入取用段，需标出实录入出点", "review");
      }
      continue;
    }
    const left = Math.min(...pending.map((w) => w.end)), right = Math.max(...pending.map((w) => w.start));
    const minimum = Math.max(
      ...pending.map(demand),
      Math.max(...pending.map((w) => w.start + demand(w))) - Math.min(...pending.map((w) => w.end - demand(w)))
    );
    entry2.estimatedSpanSec = Number(minimum.toFixed(4));
    if (right - left >= edit - 1e-8) {
      timeline.impossible.push(u.id);
      issue("speech_span", "连续取用 " + edit + " 秒无法同时取到预排发声，间隔 " + ms(right - left) + " 秒。请核实多段取用、跨切或后配");
    } else if (minimum > edit + 1e-8 && minimum > estimate + 1e-8)
      issue("speech_span_estimate", "按预排位置和逐句语速估计连续取用至少 " + minimum.toFixed(2) + " 秒，须试读", "review");
  }
  const notes = visible.join("\n");
  const total = notes.match(/成片(?:沿用|总时长[：:]?)\s*(\d+(?:\.\d+)?)\s*秒/u);
  if (total) {
    timeline.declaredSec = +total[1];
    if (!near(+total[1], stop)) {
      const tail = ms(+total[1] - stop);
      const note = tail > 0 && /片名卡|片尾字卡/u.test(notes) ? "，片尾只余 " + tail + " 秒，请补片名卡并试读" : "，请核对片尾独立段";
      units.at(-1).unitIssues.push({
        code: "edit_end",
        severity: tail < 0 ? "blocker" : "review",
        message: "成片声明 " + total[1] + " 秒，已登记至 " + ms(stop) + " 秒" + note
      });
    }
  }
  return timeline;
}
function checkNativeEdits(clips, failures, warnings) {
  const units = [], seen = /* @__PURE__ */ new Map();
  let cursor = 0, generatedSec = 0, characters = 0, speechUnits = 0;
  for (const c of clips) {
    const id = c.id ?? c.shot_id;
    const fail = (message) => failures.push(id + " " + message);
    for (const m of c.editErrors || []) fail(m);
    const durationSec = c.durationSec ?? c.duration_sec, editSec = c.editSec ?? c.edit_sec ?? durationSec;
    const times = c.time_range?.split(/\s*[-–—~至]\s*/u).map((s) => s.split(":").reduce((v, n) => v * 60 + Number(n), 0));
    const startSec = c.startSec ?? c.edit_start_sec ?? times?.[0] ?? seen.get(id)?.[0] ?? cursor;
    const endSec = c.endSec ?? c.edit_end_sec ?? times?.[1] ?? ms(startSec + editSec);
    const editRecord = c.editRecord ?? { takes: c.source_takes };
    if (![startSec, endSec, durationSec, editSec].every(Number.isFinite) || !(editSec > 0) || editSec > durationSec + 5e-4 || !near(endSec - startSec, editSec) || (seen.has(id) ? !same(seen.get(id), [startSec, endSec]) : !near(cursor, startSec)))
      fail("生成时长、成片时码或取用秒数不一致");
    if (!Array.isArray(editRecord.takes) && editRecord.takes != null) {
      fail("素材内取用不是数组");
      continue;
    }
    const takes = editSegments({ durationSec, editSec, startSec, endSec, editRecord }, fail);
    if (!takes.length && editSec < durationSec) warnings.push(id + " 缺素材内入出点，无法定位剪辑段");
    const w = c.speechWindow !== void 0 ? c.speechWindow : c.speech_window;
    if (w !== void 0 && (!valid([w?.startSec, w?.endSec]) || w.endSec > editSec + 5e-4))
      fail("镜内发声窗口超出成片取用范围或无效");
    const line = c.dialogue?.line || c.dialogue?.text || typeof c.dialogue === "string" && c.dialogue || c.audio?.dialogue || c.production_note?.post_dialogue?.[1];
    if (line && w === void 0 && !c.speechWindows && editSec < durationSec) warnings.push(id + " 取用段缺发声时窗");
    const voices = [];
    if (c.speechWindows?.length) {
      for (const [i, cue3] of c.speechWindows.entries()) {
        const window = [cue3.start, cue3.end];
        const program = projectSource(takes, window);
        if (takes.length && !program.length) {
          if (!takes.some(({ source: [a, b] }) => Math.min(b, cue3.end) - Math.max(a, cue3.start) > 5e-4))
            fail("第 " + (i + 1) + " 句发声窗与素材内取用无交集");
          else warnings.push(id + " 第 " + (i + 1) + " 句预排窗仅部分落入取用段，需标出实录入出点");
        }
        voices.push({ line: i + 1, speaker: cue3.speaker, voiceOver: cue3.voiceOver, characters: speechLength(cue3.text), basis: cue3.source, window, program });
      }
      if (!seen.has(id)) {
        characters += voices.reduce((n, r) => n + r.characters, 0);
        speechUnits++;
      }
    } else if (typeof line === "string" && line && (w === void 0 || valid([w?.startSec, w?.endSec]))) {
      const span2 = w ? w.endSec - w.startSec : editSec;
      const budget = speechBudget(line, span2, [c.speaking_rate, c.copy_prompt || c.prompt || c.compiled_prompt].join(" "));
      if (budget.message) (budget.extreme ? failures : warnings).push(id + " 对白 " + budget.message);
      voices.push({ characters: speechLength(line), basis: w ? "edit" : "whole", window: w ? [w.startSec, w.endSec] : [0, editSec] });
      if (!seen.has(id)) {
        characters += speechLength(line);
        speechUnits++;
      }
    }
    if (!seen.has(id)) {
      seen.set(id, [startSec, endSec]);
      cursor = endSec;
    }
    generatedSec = ms(generatedSec + durationSec);
    units.push({ id, durationSec, program: [startSec, endSec], takes, speechWindow: w, voices });
  }
  return { generatedSec, programEndSec: cursor, units, characters, speechUnits };
}

// dsh-plugin/src/production/action-consistency.mjs
var door = (s) => /(?:木门|铁门|房门|大门|玻璃门|门扇|防盗门|院门|舱门|推拉门)$|^门$/u.test(s) && !/模型|玩具|微缩|拆下|拆卸|搬运/u.test(s);
function holdingError(label2, actors) {
  if (door(label2)) return "held_props 固定门扇“" + label2 + "”请写推拉动作和开合状态";
  if (actors.has(label2) || /^(?:CHAR|BG)_/u.test(label2) || /^(?:(?:左|右|双)?手(?:腕|臂|掌)?|肩(?:膀|头)?|胳膊)$/u.test(label2) || /(?:的|[左右])(?:手|肩膀|手腕|胳膊)$/u.test(label2))
    return "held_props “" + label2 + "”请改为人物接触动作，注明牵手、搀扶或拥抱";
}
function checkActionText(visual, fail, warn) {
  const actors = /* @__PURE__ */ new Set();
  for (const m of visual.matchAll(/@CHAR_\d+_([\p{L}\d]+)|([\p{Script=Han}]{2,8})（[^（）\n]{1,24}站位）|仅([\p{Script=Han}]{2,8})入镜/gu))
    actors.add(m[1] || m[2] || m[3]);
  if (/按分镜完成核心动作|完成本镜核心动作/u.test(visual)) fail("actions.verb 仍是核心动作占位词，请写明动作与落点");
  if (/由(?:无|无人|空|none|null)持有/iu.test(visual)) fail("holder 无人持有应留空，移除虚构持有人");
  if (/机位[^，。；\n]{0,50}朝朝/u.test(visual)) warn("camera_facing 重复写了朝向前缀");
  if (/门内向外(?:轻|缓缓)?推/u.test(visual) && /(?:门扇)?沿门轴向内(?:旋转|移动|打开)/u.test(visual) || /门外向内(?:轻|缓缓)?推/u.test(visual) && /(?:门扇)?沿门轴向外(?:旋转|移动|打开)/u.test(visual))
    warn("actions.direction 门扇推力方向与开合方向相反，核对门轴和动作先后");
  const focus = visual.match(/对焦[：:]([^；，。\n]{1,12})的眼睛/u)?.[1];
  const included = visual.match(/入画[：:]([^；。\n]{1,36})/u)?.[1];
  if (focus && included && !included.includes(focus) && visual.includes("仅" + focus + "入镜") && /景别[：:]特写/u.test(visual))
    warn("framing_must_include 要求拍摄“" + included + "”，focus_target 和单人入镜却指向" + focus + "，核实揭示时机");
  for (const [, name2] of visual.matchAll(/@SC(?:ENE)?_\d+_([\p{L}\d]+)/gu))
    if (["胸口", "肩膀", "额头", "手腕"].some((part) => visual.includes(part + name2))) warn("actions.target_id 肢体动作后拼接了场景名“" + name2 + "”");
  const description = visual.split(/镜头焦距[：:]/u)[0];
  for (const [, owner2, prop] of visual.matchAll(/(?:^|[，。；\s])(?:([\p{Script=Han}]{1,10}?)，?)?手持([^，。；、\n]{1,24})(?=[，。；、\n]|$)/gu)) {
    if (owner2 && !actors.has(owner2) && /不|禁止|避免|无需|没有|未|切勿|不得/u.test(owner2)) continue;
    const problem = holdingError(prop, actors);
    if (problem) {
      fail(problem);
      continue;
    }
    if (!owner2 || !actors.has(owner2)) continue;
    const noun2 = prop.replace(/^[旧新小大]/u, "");
    if (noun2.length >= 2 && ["倒在一旁", "落在地上", "放在地上"].some((action) => description.includes(noun2 + action)))
      warn("holder " + owner2 + "手持" + prop + "与落地描述并存，请标出拿放时刻");
    for (const actor of actors) if (actor !== owner2 && ["举起", "握住", "拿起"].some((verb) => description.includes(actor + verb + prop)))
      warn("holder " + prop + "的动作主体为" + actor + "，持有人却为" + owner2 + "，请核对交接");
  }
}

// dsh-plugin/src/production/board-readback.mjs
var camera = [
  ["焦距", /(\d+(?:\.\d+)?)\s*(?:mm|毫米)/iu],
  ["光圈", /f\s*\/\s*(\d+(?:\.\d+)?)/iu],
  ["机高", /(?:机高|机位高度|\/)\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*(?:m(?!m)|米)/iu]
];
var epsilon = 1e-3;
function compareValues(shot, body, review) {
  for (const [label2, pattern] of camera) {
    const a = shot.source.match(pattern), b = body.match(pattern);
    if (a && b && +a[1] !== +b[1]) review(shot.id + " " + label2 + "与投喂不一致（" + a[1] + " / " + b[1] + "）");
  }
}
function compareProjection(id, headers, row, names, warn) {
  const projection2 = row[headers.findIndex((h) => /屏幕投影|投影重算|画面落位/u.test(h))];
  const composition = row[headers.findIndex((h) => /构图/u.test(h))];
  if (!projection2 || !composition) return;
  const gaze = /(?:视线|目光)[^，；。]{0,8}?画面?([左右])/u;
  const conflict = (a, b) => a && b && a[1] !== b[1];
  if (conflict(composition.match(gaze), projection2.match(gaze))) warn(id + " 构图与投影的视线方向相反");
  for (const name2 of names) {
    const side = (text) => {
      for (const part of text.split(/[，、；。：]/u)) {
        const start = part.indexOf(name2);
        if (start < 0) continue;
        const tail = part.slice(start + name2.length);
        if (/视线|目光|朝向|望向|看向/u.test(tail)) continue;
        const match = tail.match(/^[^左右画]{0,12}?(?:居|占|在|位于|落在)?画面?([左右])/u);
        if (match) return match;
      }
    };
    if (conflict(side(composition), side(projection2))) warn(id + " " + name2 + "在构图与屏幕投影中的左右位置相反");
  }
}
function indexBoard(unit, source, seen, add) {
  const matches = [...source.matchAll(/^(?:-\s*|\|\s*)(S\d+)\s*[｜|]\s*(\d+(?:\.\d+)?)\s*[-–—~至]\s*(\d+(?:\.\d+)?)s/gimu)];
  if (!matches.length) return;
  const offset = +matches[0][2] === 0 ? 0 : unit.reelStartSec ?? unit.startSec;
  const shots = matches.map((m, i) => ({
    id: m[1].toUpperCase(),
    number: Number(m[1].slice(1)),
    start: +m[2] - offset,
    end: +m[3] - offset,
    source: source.slice(m.index, matches[i + 1]?.index).split(/\n\s*\n/u)[0]
  }));
  unit.boardShots = shots;
  const review = (message) => add("board_consistency", message, "review");
  if (shots.some((s, i) => s.end <= s.start || Math.abs(s.start - (shots[i - 1]?.end ?? 0)) > epsilon) || Math.abs(shots.at(-1).end - unit.durationSec) > epsilon)
    add("unit_board_clock", "分镜时窗断开、重叠或与投喂单元时长不符");
  for (const shot of shots) {
    if (seen.has(shot.number)) add("board_duplicate", shot.id + " 镜号重复，首次出现在 " + seen.get(shot.number));
    else seen.set(shot.number, unit.id);
    const phase = unit.phases.find((p) => Math.abs(p.start - shot.start) < epsilon);
    if (!phase) review(shot.id + " 分镜切点 " + shot.start + "s 与投喂动作段未对齐");
    else compareValues(shot, phase.body, review);
  }
}
function checkSourceShots(unit, source, issue, local) {
  const shots = unit.boardShots;
  if (!shots?.length || !source) return;
  const range4 = source.match(/\bS(\d+)(?:\s*[-–—~至]\s*S?(\d+))?/iu);
  if (!range4) return;
  const first = Number(range4[1]), last = Number(range4[2] ?? range4[1]);
  const expected = local ? shots.filter((s) => s.end > local.start + epsilon && s.start < local.end - epsilon) : shots;
  if (expected.length !== last - first + 1 || expected.some((s, i) => s.number !== first + i))
    issue((local ? "贴屏目标" : "总览") + "镜号 " + range4[0] + " 与分镜和时窗不符");
}

// dsh-plugin/src/production/import-schedule.mjs
var near2 = (a, b) => Math.abs(a - b) < 5e-4;
function clockSeconds(value2) {
  const m = value2.match(/^(\d+):([0-5]\d(?:\.\d{1,3})?)$/u);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}
var pair = (value2, local) => String(value2 || "").split(/\s*[-–—~至]\s*/u).map((v) => local ? v.replace(/(?:秒|s)$/iu, "") : v).map((v) => local && /^\d+(?:\.\d{1,3})?$/u.test(v) ? Number(v) : clockSeconds(v));
var cells = (line) => line.replace(/[\x60*\\]/gu, "").trim().replace(/^\||\|$/gu, "").split("|").map((x) => x.trim());
function columns(row) {
  const find = (re) => row.findIndex((v) => re.test(v));
  const id = find(/^(?:UI|遮罩|任务|叠字|PM)(?:\s*\/\s*遮罩)?\s*(?:ID|编号)$/iu);
  if (id < 0) return;
  return {
    id,
    kind: find(/^(?:性质|类型|任务类型)$/u),
    source: find(/单元|目标画面|关联源镜/u),
    onSource: find(/素材内/u),
    local: find(/素材内|镜内|单元内|start_sec/u),
    program: find(/成片/u),
    region: find(/区域|region/iu),
    detail: find(/合成|文案|文本|叠加内容|处理与文字/u),
    asset: find(/绑定资产/u),
    action: find(/动作/u)
  };
}
function normalizedBox(region) {
  return String(region).replace(/对角坐标（([^）]*)）/gu, (_, values) => "[" + values.replaceAll("，", ",") + "]");
}
function invalidRegion(region) {
  region = normalizedBox(region);
  const tuple = region.match(/\[\s*([+\-.\d,\s]+)\s*\]/u);
  if (tuple) {
    const parts2 = tuple[1].split(",").map((v) => v.trim() ? Number(v) : NaN);
    const [x, y, right, bottom] = parts2;
    return parts2.length !== 4 || !parts2.every(Number.isFinite) || !(x >= 0 && x < right && right <= 1 && y >= 0 && y < bottom && bottom <= 1);
  }
  const fields4 = [...region.matchAll(/\b([xywh])\s*[:：=]\s*([+\-.\d]+)\s*%/giu)];
  if (fields4.length) {
    const { x, y, w, h } = Object.fromEntries(fields4.map(([, k, v]) => [k.toLowerCase(), Number(v)]));
    return !(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 100 && y + h <= 100);
  }
  return false;
}
function checkLayer(unit, job, line) {
  const { start_sec: start, end_sec: end, text, target, region, asset_id, action } = job;
  const review = (code, message) => unit.unitIssues.push({ code, severity: "review", message: target + " " + message, evidence: line });
  const parts2 = unit.phases.filter((p) => p.start < end && p.end > start);
  const fixed = /\bHUD\b|画面[左右]|独立信息层|固定信息层|全屏字卡/iu.test([asset_id, region, action].join(" "));
  const clock3 = text.match(/倒计时[^\d]*(\d+:\d{2})\s*(?:→|至|->|–)\s*(\d+:\d{2})/u);
  if (clock3 && !/跳时|省略|快进|加速|倍速|蒙太奇/u.test(line + parts2.map((p) => p.body).join(""))) {
    const delta = clockSeconds(clock3[1]) - clockSeconds(clock3[2]);
    if (Math.abs(delta - (end - start)) > 0.05)
      review("story_clock", "倒计时变化 " + delta + " 秒，画面仅 " + Number((end - start).toFixed(3)) + " 秒，请核对实时走秒或标明跳时");
  }
  if (fixed) return;
  const prop = [asset_id, region].join(" ").match(/PROP_\d+/u)?.[0];
  const surface = [asset_id, region, action].join(" ").match(/平板|手机|笔记本|电脑|屏幕|贴屏|日志行区/u)?.[0];
  if (!prop && !surface) return;
  if (parts2.length > 1) review("mask_cut", "贴屏跨镜内切点，请分段跟踪或注明独立信息层");
  if (parts2.some((p) => !(prop && p.body.includes(prop) || surface && p.body.includes(surface)) || /眉眼|眉头|瞳孔|面部近景|侧脸|眼镜片|仰拍面部/u.test(p.body) && !/屏幕居中|屏幕特写|屏幕正面/u.test(p.body)))
    review("mask_visibility", "未能确认贴屏载体正面可见，请核实构图、焦点与可读时长");
  if (parts2.some((p) => /反扣|翻扣|息屏|熄屏|按在膝/u.test(p.body)))
    review("mask_occlusion", "贴屏与反扣或遮挡动作同段，请核实叠字入出点与屏幕可见时间");
}
function attachSchedule(lines, units) {
  if (!units.length) return;
  const byId = new Map(units.map((u) => [u.id, u])), seen = /* @__PURE__ */ new Set(), inserts = [];
  const issue = (message, line, unit = units[0]) => unit.unitIssues.push({ code: "mask_window", severity: "blocker", message, evidence: line });
  let header = "", schema, overview, count = 0, level = 0;
  const close = () => {
    if (header && !count) issue("遮罩表没有可读任务", header);
  };
  for (const line of lines) {
    const heading2 = line.match(/^(#{1,6})\s/u);
    if (heading2) {
      const hasTable = /^#+\s+.*(?:post_masks|后期遮罩.*插入|独立插入.*遮罩)/iu.test(line);
      if (!(hasTable && !schema && !count && (overview || heading2[1].length > level))) close();
      header = hasTable ? line : "";
      level = heading2[1].length;
      overview = null;
      schema = null;
      count = 0;
      continue;
    }
    if (!line.trim().startsWith("|")) continue;
    const row = cells(line);
    if (row[0] === "单元" && row.some((c) => /成片入出/u.test(c)) && row.some((c) => /时长/u.test(c))) {
      overview = { shots: row.findIndex((c) => /包含镜号|镜号范围|源镜号/u.test(c)), span: row.findIndex((c) => /成片入出/u.test(c)), length: row.findIndex((c) => /时长/u.test(c)), refs: row.findIndex((c) => /绑定顺序|挂图顺序/u.test(c)) };
      continue;
    }
    if (overview && /^U\d+$/iu.test(row[0])) {
      const unit2 = byId.get(row[0].toUpperCase());
      const [start2, end2, ...rest] = pair(row[overview.span], false);
      const length2 = Number(row[overview.length]?.replace(/\s*(?:秒|s)$/iu, ""));
      if (!unit2 || rest.length || !near2(start2, unit2.startSec) || !near2(end2, unit2.endSec) || !near2(length2, unit2.editSec ?? unit2.durationSec))
        issue(row[0] + " 单元总览与实际投喂单元或时间窗不符", line, unit2);
      if (unit2) checkSourceShots(unit2, row[overview.shots], (message) => issue(message, line, unit2));
      const tags = (t) => t?.match(/@[\p{L}\p{N}_]+/gu)?.join(" ") || "";
      if (unit2 && overview.refs >= 0 && tags(row[overview.refs]) !== tags(unit2.prompt.split("\n")[0]))
        issue(row[0] + " 总览与绑定图顺序不一致", line, unit2);
      continue;
    }
    const fields4 = columns(row);
    if (fields4 && (header || fields4.program >= 0 && fields4.local >= 0)) {
      if (schema) close();
      overview = null;
      schema = fields4;
      header = line;
      count = 0;
      continue;
    }
    if (!header || /^:?-+/u.test(row[0])) continue;
    if (!schema) {
      if (!overview) issue("无法识别遮罩表列名", line);
      continue;
    }
    count++;
    const { id, source, program, region, detail, asset: asset2, action } = Object.fromEntries(Object.entries(schema).map(([k, i]) => [k, row[i]]));
    const kind = schema.kind < 0 ? "叠加" : row[schema.kind];
    const localRaw = row[schema.local] || "";
    const local = localRaw.replace(/^U\d+\s+/iu, "");
    const key3 = source?.match(/\bU\d+\b/iu)?.[0]?.toUpperCase();
    const unit = byId.get(key3);
    const [start, end, ...extra] = pair(local, true), [a, b, ...more] = pair(program, false);
    const bad = (message) => issue((id || "未命名") + " " + message, line, unit);
    if (!id || !kind || local !== localRaw && localRaw.split(/\s/u)[0].toUpperCase() !== key3 || seen.has(id) || !source || !region || !detail || extra.length || more.length || ![start, end, a, b].every(Number.isFinite) || !(end > start && b > a) || !near2(end - start, b - a)) {
      bad("遮罩或插入段重复、缺项或时间窗无效");
      continue;
    }
    seen.add(id);
    if (/独立(?!信息层)|插入|片尾|片头/u.test(kind)) {
      if (!near2(start, 0)) {
        bad("独立段须从本段 0 秒开始");
        continue;
      }
      if (invalidRegion(region)) bad("独立段区域无效");
      inserts.push({ id, startSec: a, endSec: b, line, region, text: detail });
    } else if (/叠|遮罩|跟踪/u.test(kind)) {
      const onSource = schema.onSource >= 0;
      if (!unit || start < 0 || (onSource ? !projectSource(unit.segments, [start, end]).some((p) => near2(p[0], a) && near2(p[1], b)) : end > (unit.editSec ?? unit.durationSec) + 5e-4 || !near2(unit.startSec + start, a) || !near2(unit.startSec + end, b))) {
        bad("遮罩缺少所属单元或镜内与成片时间不符");
        continue;
      }
      const segment = unit.segments.find((s) => s.program[0] <= a + 5e-4 && s.program[1] >= b - 5e-4);
      const offset = segment ? segment.source[0] - segment.program[0] : 0;
      const span2 = segment ? { start: a + offset, end: b + offset } : { start, end };
      if (!segment && unit.editSec != null) unit.unitIssues.push({ code: "mask_cut", severity: "review", message: id + " 缺素材定位或跨取用段，请分段跟踪" });
      if (segment) checkSourceShots(unit, source, bad, span2);
      if (schema.action >= 0 && !action) bad("缺少叠加动作");
      if (invalidRegion(region)) bad("遮罩矩形越界、倒置或尺寸无效");
      const prop = [asset2, region].join(" ").match(/\bPROP_\d+/iu)?.[0];
      if (prop && !unit.bindings.some((b2) => b2.id === prop)) bad("贴屏载体 " + prop + " 未绑定到本单元");
      const job = { target: id, action: action || kind, asset_id: asset2 || region.match(/PROP_\d+/u)?.[0] || "", region, text: detail, start_sec: start, end_sec: end };
      unit.post_masks.push({ ...job, start_sec: Number((a - unit.startSec).toFixed(3)), end_sec: Number((b - unit.startSec).toFixed(3)) });
      if (segment) checkLayer(unit, { ...job, start_sec: span2.start, end_sec: span2.end }, line);
    } else bad("未识别的后期任务类型");
  }
  close();
  checkStoryTime(units);
  inserts.sort((a, b) => a.startSec - b.startSec);
  let cursor = 0, n = 0;
  function consume(unit) {
    const { line, ...item } = inserts[n++];
    if (/片名|字卡/u.test(item.text) && item.endSec - item.startSec < 3)
      unit.unitIssues.push({ code: "card_read", severity: "review", message: item.id + " 字卡不足 3 秒，请试读核对可读性", evidence: line });
    if (!near2(cursor, item.startSec)) issue(item.id + " 独立段与时间轴重叠或断开", line, unit);
    cursor = item.endSec;
    return item;
  }
  const transitionNotes = lines.filter((line) => /白闪|闪白|转场|独立插入/u.test(line)).join("\n");
  for (const [index, u] of units.entries()) {
    u.insertsBefore = [];
    while (n < inserts.length && inserts[n].startSec < u.startSec) u.insertsBefore.push(consume(u));
    if (!near2(cursor, u.startSec)) {
      const skipped = units[index - 1]?.sourceShots.at(-1) + 1;
      const missing = u.explicitEdit && u.startSec > cursor && !inserts.length && u.sourceShots[0] === skipped + 1 && new RegExp("\\bS0*" + skipped + "\\b", "iu").test(transitionNotes);
      u.unitIssues.push({
        code: "unit_gap",
        severity: missing ? "review" : "blocker",
        message: "前后单元时间窗不连续 " + cursor + "–" + u.startSec + " 秒，需核实独立插入段"
      });
    }
    cursor = u.endSec;
  }
  const last = units.at(-1);
  last.insertsAfter = [];
  while (n < inserts.length) last.insertsAfter.push(consume(last));
}
function checkStoryTime(units) {
  const time = (u) => {
    const m = u.header.match(/(?:凌晨|清晨|早晨|上午|中午|午后|下午|黄昏|傍晚|夜晚|夜|晚上|剧中时间)[ （(]*(\d{1,2}):([0-5]\d)\b/u);
    if (m && +m[1] < 24) return +m[1] * 60 + +m[2];
  };
  for (const [i, u] of units.entries()) {
    const at = time(u);
    if (at === void 0) continue;
    for (const job of u.post_masks) {
      const m = job.text?.match(/(?:服务|有效期|可用时间)?剩余\s*(\d+):([0-5]\d):([0-5]\d)/u);
      if (!m) continue;
      const stop = units.slice(i + 1).find((v) => time(v) !== void 0 && /(?:已|完全|彻底)(?:完全)?(?:关机|停服|停机|断电|停止服务)/u.test(v.prompt));
      if (!stop) continue;
      const elapsed = (time(stop) - at + 1440) % 1440;
      if (elapsed && Math.abs(+m[1] * 60 + +m[2] + +m[3] / 60 - elapsed) > 1)
        u.unitIssues.push({ code: "story_expiry", severity: "review", message: job.target + " " + m[0] + "，至 " + stop.id + " 按最近一次剧中时钟推算为 " + Math.floor(elapsed / 60) + " 小时 " + elapsed % 60 + " 分，请确认跨日或提前结束的原因", evidence: job.text });
    }
  }
}

// dsh-plugin/src/production/import-units.mjs
var clean = (s) => s.replace(/[\\*\x60]/gu, "").trim();
var heading = /^#{3,5}\s+(?:单元\s*)?(U\d+)\b(.*)$/iu;
var replacement = /^#{3,5}\s+(?:应急单镜|补拍镜头|补拍单镜|补拍)\s*.*?\b(S\d+)\b(.*)$/iu;
var unitHeader = /^#{3,5}[ \t]+(?:单元[ \t]*)?[\\*\x60]*U\d+\b/imu;
var range = /(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)/u;
var duration = /(?:^|[\s[【（(])(\d+(?:\.\d+)?)\s*(?:s\b|秒)/iu;
function splitUnits(lines) {
  const rows5 = [], visible = [], units = [], pickups = [];
  let section = null, fence2 = false, payload = null;
  for (const [i, line] of lines.entries()) {
    const delim = /^ {0,3}\x60{3}/u.test(line);
    visible.push(fence2 || delim ? "" : line);
    if (delim) {
      if (fence2 && payload) {
        section.prompt = payload.join("\n").trim();
        section = null;
      }
      payload = !fence2 && section && /^ {0,3}\x60{3}(?:text|txt)?\s*$/iu.test(line) ? [] : null;
      fence2 = !fence2;
      continue;
    }
    if (fence2) {
      payload?.push(line);
      continue;
    }
    if (!/^#{1,6}\s/u.test(line)) {
      if (section) section.metadata += line + "\n";
      continue;
    }
    section = null;
    const title = clean(line);
    const pickup = title.match(replacement);
    const m = pickup || title.match(heading);
    if (!m) continue;
    section = {
      id: m[1].toUpperCase(),
      unit: true,
      imported: true,
      header: line,
      headerLine: i + 1,
      prompt: "",
      metadata: "",
      dialogueIds: [],
      eventIds: []
    };
    if (pickup) section.pickup = true;
    rows5.push(section);
  }
  const groups = /* @__PURE__ */ new Map();
  for (const u of rows5) {
    const title = clean(u.header);
    if (!u.pickup && !u.prompt && /^(?:\s*-\s*[\x60*]*S\d+[｜|]|\s*\|\s*[\x60*]*S\d+[\x60*]*\s*\|)/imu.test(u.metadata)) {
      if (!groups.has(u.id)) groups.set(u.id, []);
      groups.get(u.id).push(u);
      continue;
    }
    if (u.pickup) pickups.push(u);
    else units.push(u);
  }
  const missingGroups = [];
  for (const [id, rows6] of groups) if (!units.some((u) => u.id === id)) missingGroups.push(...rows6);
  const defaults = visible.slice(0, (rows5[0]?.headerLine ?? 1) - 1).flatMap((line) => {
    const m = clean(line).match(/^(?:制作草稿|全片档案|视频厂商档案|厂商档案)[：: ·]*[^@\n]*?([\w.-]+@[\w.-]+)(?:\s*[·｜|]\s*(?:模态[：:]\s*)?([a-z0-9_]+)\b)?/iu);
    return m ? [m] : [];
  });
  let cursor = 0, editCursor = 0;
  for (const u of [...units, ...pickups]) {
    const title = clean(u.header);
    const meta = clean(u.metadata).split("\n").map((s) => s.match(/^\s*[-*]?\s*时长\s*[：:]\s*(.+)/u)?.[1]).find(Boolean) || "";
    const group = groups.get(u.id)?.[0];
    const reel = (part) => part.split(/成片(?:取用|入出点?|时码)?\s*[:：]?\s*\d+:/u)[0].match(range);
    const window = reel(title) || reel(meta) || !u.pickup && group?.header.match(range);
    const declared = title.split(/成片取用/u)[0].match(duration) || meta.match(duration);
    const spec = title + "\n" + clean(u.metadata);
    const errors = u.headerErrors = [];
    const pick = (pattern, label2) => {
      const values = [...new Set([...spec.matchAll(pattern)].map((m) => m[1]))];
      if (values.length > 1) errors.push(label2 + "声明冲突");
      return values[0];
    };
    const profile = pick(/(?:^|[\s[｜|])(?:vendor|厂商(?:档案)?|渠道)\s*[:：=]\s*([\w.-]+@[\w.-]+)/gimu, "渠道");
    const mode = pick(/(?:^|[\s[｜|])(?:modality|模态)\s*[:：=]\s*([\w.-]+)/gimu, "模态");
    const global = defaults.length === 1 ? defaults[0] : null;
    u.postOnly = /\[vendor=post-edit\]/u.test(title) && mode === "title_card" && !profile;
    u.vendor = u.postOnly ? "post-edit" : profile || global?.[1];
    u.declaredMode = mode || (!profile || profile === global?.[1] ? global?.[2] : void 0);
    u.vendorSource = profile ? "unit" : global ? "document" : null;
    const program = spec.match(/(?:^|[\s[（(｜|])成片(?:取用|入出点?|时码)?\s*[:：]?\s*(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)(?:\s*[｜|]\s*(\d+(?:\.\d+)?)\s*秒)?/mu);
    if (!program && /成片(?:取用|入出点?|时码)\s*[:：\d]/u.test(spec)) errors.push("成片取用时码不可读");
    if ((spec.match(/成片(?:取用|入出点?|时码)?\s*[:：]?\s*\d+:/gu) || []).length > 1) errors.push("重复声明成片时码");
    u.reelStartSec = u.pickup ? 0 : window ? clockSeconds(window[1]) : cursor;
    u.durationSec = declared ? Number(declared[1]) : window ? clockSeconds(window[2]) - u.reelStartSec : program ? clockSeconds(program[2]) - clockSeconds(program[1]) : 0;
    u.reelEndSec = window ? clockSeconds(window[2]) : u.reelStartSec + u.durationSec;
    u.startSec = program ? clockSeconds(program[1]) : window ? u.reelStartSec : editCursor;
    u.endSec = program ? clockSeconds(program[2]) : window ? u.reelEndSec : u.startSec + u.durationSec;
    if (program) {
      if (window && !/成片(?:取用|入出|时码)/u.test(program[0]) && (clockSeconds(program[1]) !== u.reelStartSec || clockSeconds(program[2]) !== u.reelEndSec))
        errors.push("标题与元数据成片时间不一致，素材卷另用成片取用标注");
      u.explicitEdit = true;
      u.editSec = Number((u.endSec - u.startSec).toFixed(3));
      if (program[3] && Math.abs(Number(program[3]) - u.editSec) > 5e-4) errors.push("成片取用秒数和时码不符");
    }
    if (window && !(u.reelEndSec > u.reelStartSec)) errors.push("标题时间窗无效");
    if (!u.pickup) {
      cursor = u.reelEndSec;
      editCursor = u.endSec;
    }
    if (group && !u.pickup) u.board = group.metadata;
  }
  return { units, pickups, visible, missingGroups };
}
function timeValue(value2) {
  const t = value2.replace(/\s*(?:秒|s)$/iu, "");
  return /^\d+(?:\.\d{1,3})?$/u.test(t) ? Number(t) : clockSeconds(t);
}
function phaseWindows(prompt) {
  const audio = /^[ \t]*(?:声音设计|音效设计|音轨|Sound|Audio)[：:]/imu.exec(prompt);
  const visual = prompt.slice(0, audio?.index);
  const markers = [...visual.matchAll(/\[\s*(\d[\d.:]*(?:[ \t]*(?:s|秒))?)\s*[-–—~至]\s*([\d.:]*(?:[ \t]*(?:s|秒))?)\s*\]/giu)];
  const phases = [];
  for (const [i, m] of markers.entries()) {
    const offset = m.index + m[0].length;
    const fragment = visual.slice(offset, markers[i + 1]?.index);
    phases.push({
      from: m[1],
      to: m[2],
      start: timeValue(m[1]),
      end: timeValue(m[2]),
      body: fragment.trim(),
      offset,
      limit: offset + fragment.length
    });
  }
  return phases;
}

// dsh-plugin/src/prop-counts.mjs
var list2 = (x) => Array.isArray(x) ? x : [];
var integer = (n) => Number.isSafeInteger(n) && n >= 0;
var digits = "零一二三四五六七八九";
function number2(s) {
  if (/^\d+$/.test(s)) return Number(s);
  const [a, b] = s.replace("两", "二").split("十");
  return b === void 0 ? digits.indexOf(a) : 10 * (a ? digits.indexOf(a) : 1) + (b ? digits.indexOf(b) : 0);
}
var knownAliases = /* @__PURE__ */ new Map([["中国结", ["红结"]], ["红结", ["中国结"]]]);
function totals(text, name2, aliases2 = []) {
  const terms = /* @__PURE__ */ new Set([name2, ...list2(aliases2), ...list2(knownAliases.get(name2))]);
  return [...terms].filter((x) => typeof x === "string" && x).flatMap((x) => literalTotals(text, x));
}
function literalTotals(text, name2) {
  if (!name2) return [];
  const result = [];
  for (const part of String(text).split(name2).slice(0, -1)) {
    const m = part.match(/(\d+|[零一二两三四五六七八九十]{1,3})[个只件张枚杯把瓶支盒台辆本顶袋颗块条根盏幅盘碗封双套份部朵扇箱包座架枝片串]\s*$/u);
    if (!m || /其中|仅见|可见|特写|拿起|拿走|递给|递出|打碎|吃掉|喝掉|取出|放下|遮住|拍到|一共中的|又添|新增|第/u.test(part.slice(0, m.index).slice(-5))) continue;
    const n = number2(m[1]);
    if (integer(n)) result.push(n);
  }
  return result;
}
function quantityConflicts(text) {
  const errors = [];
  for (const m of text.matchAll(/([\p{L}\d_]{1,30})总数严格为(\d+)(?:→(\d+))?/gu)) {
    const limit = Math.max(+m[2], +(m[3] ?? m[2]));
    for (const n of totals(text, m[1])) if (n > limit) errors.push(m[1] + " 数量锁冲突：上限 " + limit + "，画面出现 " + n);
  }
  return [...new Set(errors)];
}

// dsh-plugin/src/production/speech-quotes.mjs
var closing = { "“": "”", "「": "」", "『": "』", '"': '"' };
function* speechQuotes(text) {
  const spans = [], pending = /* @__PURE__ */ new Map();
  for (const m of text.matchAll(/[“”「」『』"\n]/gu)) {
    const ch = m[0];
    if (ch === "\n") {
      pending.clear();
      continue;
    }
    const stack = pending.get(ch);
    if (stack?.length) {
      const span2 = stack.pop();
      span2.end = m.index + 1;
      if (stack.length) stack.at(-1).partial ??= span2.end;
    } else if (closing[ch]) {
      const close = closing[ch], span2 = { index: m.index, close };
      if (!pending.has(close)) pending.set(close, []);
      pending.get(close).push(span2);
      spans.push(span2);
    }
  }
  let last = 0;
  for (const { index, close, end, partial } of spans) {
    if (index < last || !(end || partial)) continue;
    last = end || partial;
    if (close !== '"') while (text[last] === close) last++;
    if (last > index + 2) yield { index, end: last, text: text.slice(index + 1, last - 1) };
  }
}
function withoutSpeech(text) {
  let cursor = 0, out = "";
  for (const span2 of speechQuotes(text)) {
    out += text.slice(cursor, span2.index);
    cursor = span2.end;
  }
  return out + text.slice(cursor);
}

// dsh-plugin/src/production/clip-evidence.mjs
var list3 = (a) => Array.isArray(a) ? a : [];
function actionWindows(prompt) {
  const bracketed = phaseWindows(prompt);
  if (bracketed.length) return bracketed;
  const markers = [...prompt.matchAll(/(?:^|[。！？；\s])(\d+(?:\.\d+)?)(?:s|秒)?\s*[-–—~至]\s*(\d+(?:\.\d+)?)(?:s|秒)[ \t]+/giu)];
  return markers.map((m, i) => ({ start: +m[1], end: +m[2], body: prompt.slice(m.index + m[0].length, markers[i + 1]?.index).trim() }));
}
function lostActions(phases, takes) {
  if (!takes?.length) return [];
  return phases.filter((p) => !/^(?:仅)?(?:留白|剪辑余量|无动作余量|前摇余量|尾帧保持|保持落幅|静止余量|handles?\b)/iu.test(p.body) && !takes.some(([a, b]) => Math.min(b, p.end) - Math.max(a, p.start) > 5e-4));
}
function suppliedMasks(input) {
  if (typeof input !== "string") return list3(input?.mask_schedule);
  const section = input.split(/^### 后期遮罩秒数表\s*$/mu)[1]?.split(/^#/mu)[0] || "";
  return section.split("\n").filter((s) => s.startsWith("|")).slice(2).map((s) => {
    const [, shot_id, target, , , region, text] = s.split("|").map((v) => v.trim());
    return { shot_id, target, region, text };
  });
}
function checkMasks(c, text, rows5, warn, fail, accept) {
  const jobs = rows5.filter((r) => r?.shot_id === (c.id ?? c.shot_id));
  if (c.unit) jobs.push(...c.post_masks.filter((r) => r.region));
  const details = jobs.map((j) => [j.target, j.asset_id, j.action, j.text, j.region].join(" "));
  const requested = c.editRecord?.requiredMasks ?? c.required_masks;
  if (requested !== void 0) {
    if (!Array.isArray(requested) || !requested.every((x) => typeof x === "string" && x.trim())) fail("requiredMasks 须为非空目标名数组");
    else {
      const available = [...jobs];
      for (const key3 of requested) {
        const index = available.findIndex((j) => [j.target, j.asset_id, j.id, [j.asset_id, j.target].filter(Boolean).join(" ")].includes(key3));
        if (index === -1) fail("缺少指定后期目标 " + key3);
        else available.splice(index, 1);
      }
    }
  }
  for (const j of jobs) {
    const region = normalizedBox(j.region ?? "");
    if (!c.unit && invalidRegion(region)) fail((j.target || "后期任务") + " 遮罩矩形越界、倒置或尺寸无效");
    else if (accept && !/\[[\s\d.,]+\]|全幅|全屏|全画幅|全画面|x\s*[:=：]\s*\d+(?:\.\d+)?%/iu.test(region))
      warn((j.target || "后期任务") + " 缺归一化区域，须定位跟踪");
  }
  if (!accept) return;
  const regions = /* @__PURE__ */ new Map(), copies = /* @__PURE__ */ new Map();
  for (const j of jobs) {
    if (!Number.isFinite(j.start_sec) || !Number.isFinite(j.end_sec)) continue;
    const match = (j.action || "").match(/(纸条|纸张|红纸|卡片|标签|标牌|信封|票据|贴纸|结心)\s*([0-9一二三四五六七八九十]+)/u);
    const box = normalizedBox(j.region).match(/\[[\s\d.,]+\]/u)?.[0];
    if (!box) continue;
    let coords;
    try {
      coords = JSON.parse(box);
    } catch {
      continue;
    }
    if (coords.length !== 4) continue;
    const name2 = match ? match[1] + match[2] : "";
    const previous = regions.get(coords.join());
    if (previous && previous.start_sec < j.end_sec - 5e-4 && j.start_sec < previous.end_sec - 5e-4) {
      const message = previous.target + " 和 " + j.target + " 同时使用相同遮罩框，核对独立载体";
      if (name2 && previous.name && name2 !== previous.name) fail(message);
      else warn(message);
    }
    if (!previous || j.end_sec > previous.end_sec) regions.set(coords.join(), { ...j, name: name2 });
    if (match && /同文|字形完全一致|文字完全相同|同一段(?:文字|题字)|同一份文案/u.test(text)) {
      const value2 = String(j.text || "").replace(/\s/gu, "");
      const prior = copies.get(match[1]);
      if (prior && prior.value !== value2) fail(prior.target + " 和 " + j.target + " 标明同文的载体贴字不一致");
      else copies.set(match[1], { value: value2, target: j.target });
    }
  }
  const paper = /手写字|毛笔字|纸(?:面|上|条).{0,16}(?:字迹|文字|字形)|字形.{0,12}纸条/u;
  const paperTargets = details.filter((t) => /纸条|纸面|红纸|信纸|手写|毛笔|墨迹|贴字/u.test(t));
  if (paper.test(text) && !paperTargets.length)
    warn("纸面文字缺少对应后期目标，核对载体与逐张贴字");
  if (/福字/u.test(text) && !details.some((t) => /福/u.test(t))) warn("可见福字缺少对应贴图或遮罩，请区分各载体");
  if (/(?:后期叠字|跟踪替字|逐帧贴字|核准贴图|两行完整手写字)/u.test(text) && !jobs.length)
    warn("正文指定后期文字，本镜缺少遮罩台账");
  const count = text.match(/(\d{1,3}|[二两三四五六七八九十])张[^。；\n]{0,12}纸条/u)?.[1];
  const sheets2 = Number(count) || "零一二三四五六七八九十".indexOf(count?.replace("两", "二"));
  if (sheets2 > 1 && /字形|贴字|逐张|并排|一字排开/u.test(text) && paperTargets.length < sheets2)
    warn("纸条 " + sheets2 + " 张，识别到 " + paperTargets.length + " 个后期任务，请核对逐张定位");
}
function checkClipEvidence(clips, timeline, input, failures, warnings, { accept = false } = {}) {
  const masks = suppliedMasks(input);
  const entries2 = new Map(timeline?.units.map((u) => [u.id, u]));
  const cuts = /* @__PURE__ */ new Map();
  if (typeof input === "string") {
    const appendix = input.split(/^#{2,4} (?:七、)?剪辑说明\s*$/mu)[1]?.split(/^#/mu)[0] || "";
    for (const m of appendix.matchAll(/^- (\S+) ｜ ([\d.]+)–([\d.]+) 秒 ｜ (.*)$/gmu)) {
      if (/提案.{0,40}未批准|未批准.{0,40}提案/u.test(m[4])) continue;
      const entries3 = cuts.get(m[1]) || [];
      entries3.push([+m[2], +m[3]]);
      cuts.set(m[1], entries3);
    }
  }
  if (accept && timeline) {
    const targets = typeof input === "string" ? [...input.split(/^##\s/mu)[0].matchAll(/^(?:[-*>]\s*)?(?:体量[：:][^\n]*?)?(?:剪辑目标|目标成片时长|成片目标|目标时长)[：:\s约]*([\d.]+)\s*(?:秒|s\b)/gimu)].map((m) => Number(m[1])) : [input?.header?.targetSec ?? input?.targetSec];
    const values = [...new Set(targets.filter((t) => Number.isFinite(t) && t > 0))];
    const end = timeline.programEndSec;
    if (values.length > 1) warnings.push("目标时长有多个不同值，请统一剪辑目标");
    if (values.length === 1 && Number.isFinite(end)) {
      timeline.targetSec = values[0];
      timeline.deltaSec = Number((end - values[0]).toFixed(3));
      if (timeline.deltaSec) warnings.push("剪辑目标 " + timeline.targetSec + " 秒，已排 " + end + " 秒，需" + (timeline.deltaSec > 0 ? "缩短 " : "补足 ") + Math.abs(timeline.deltaSec) + " 秒，请核对逐镜取用和发声窗");
    }
    const whole = timeline.units.flatMap((u) => u.voices || []).filter((v) => v.basis === "whole").length;
    if (whole) timeline.estimatedSpeech = whole;
  }
  if (accept && typeof input === "string") {
    const ids4 = new Set(clips.map((c) => c.id));
    let music = false;
    for (const line of input.split(/\r?\n/u)) {
      if (/^#{1,6} /u.test(line)) music = /配乐|音乐曲线/u.test(line);
      if (music && line.startsWith("|")) {
        for (const [key3] of line.matchAll(/\bU\d+[a-z]?\b/giu))
          if (!ids4.has(key3)) warnings.push(key3 + " 配乐表引用未登记单元，请核对拆镜或重排后的编号");
      }
    }
  }
  for (const c of clips) {
    const id = c.id ?? c.shot_id;
    const entry2 = entries2.get(id);
    const text = c.copy_prompt || c.prompt || c.compiled_prompt || "";
    const origin = c.origin && /^S\d+$/u.test(c.origin) ? "（" + c.origin + "）" : "";
    const warn = (s) => warnings.push(id + " " + s + origin);
    const fail = (s) => failures.push(id + " " + s);
    const times = cuts.get(id);
    const program = entry2?.program ?? [c.startSec, c.endSec];
    if (times?.some((pair2) => pair2.some((t, i) => !Number.isFinite(t) || Math.abs(t - program[i]) > 5e-4)))
      fail("剪辑附录与成片入出点不符，须按剪入时长重算");
    const phases = c.phases ?? actionWindows(text);
    const takes = (c.segments ?? entry2?.takes ?? []).map((s) => s.source);
    for (const p of lostActions(phases, takes)) warn("动作段 " + p.start + "–" + p.end + "s 与素材取用无交集，请核对动作落点");
    const visual = withoutSpeech(text.split(/(?:声音设计|音效设计|overall_soundscape)[：:]/iu)[0]);
    for (const msg of quantityConflicts(visual)) fail(msg);
    checkActionText(visual, fail, warn);
    if (accept && entry2?.voices?.some((v) => v.basis === "whole")) warn("无逐句净发声窗，仅按整镜估算，剪辑前需标明入出点");
    for (const [type] of visual.matchAll(/(?:顶灯|吊灯|壁灯)(?=[^。；\n]{0,9}(?:亮起|铺满暖光|亮了))/gu)) {
      if (new RegExp("(?:阴影(?:与辅光)?|光源|主光|光质)[：:][^。；\\n]{0,32}" + type + "未开", "u").test(visual))
        warn(type + "亮灯动作与摄影灯态冲突，请核实开关事件");
    }
    if (/(?:齐声|同时开口)/u.test(visual) && /[\p{L}]{1,12}，嘴唇清晰张合/u.test(text))
      warn("群声与单人口型同时出现，请核对合声、声线与画内对象");
    if (/(?:片名|标题).{0,16}(?:居中|入画|字面)/u.test(visual) && /无画面文字/u.test(visual))
      warn("片名入画与禁字冲突，须注明后期合成或核准首帧");
    checkMasks(c, visual, masks, warn, fail, accept);
    if (accept) {
      if (/【[^】\n]{0,18}(?:硬伤已修|已软化|修复S\d+|改稿备注|待修改)[^】\n]*】/u.test(visual))
        warn("投喂正文夹带修订批注，请移入制作备注");
      if (/(?:光圈\s*f\s*\/|机位高度|机高\s*[\d约])/iu.test(c.metadata || "") && !/(?:f\s*\/\s*\d|光圈|机位高度|机高|景深|反差|光质|阴影)/iu.test(visual))
        warn("摄影与光影仅见制作备注，复制正文缺少镜头参数，请按镜补入");
      for (const p of phases) {
        if (/^(?:标题卡|片名卡)[｜|，。：:\s]/u.test(p.body) && p.end - p.start < 3)
          warn("片名卡仅 " + Number((p.end - p.start).toFixed(3)) + " 秒，建议独立排版并预留至少 3 秒");
      }
      if (c.speechWindows?.length > 2) warn("单元包含 " + c.speechWindows.length + " 段发声，核对分句、口型和拆镜");
      const scene2 = c.metadata?.match(/场景[：:]\s*[\x60*]*(SC(?:ENE)?_\d+)/u)?.[1]?.replace("SC_", "SCENE_");
      const bound = [...text.split("\n")[0].matchAll(/@SC(?:ENE)?_(\d+)/gu)].map((m) => "SCENE_" + m[1]);
      if (scene2 && bound.length && !bound.includes(scene2)) warn("标称场景 " + scene2 + " 与绑定场景 " + bound.join("、") + " 不符");
    }
  }
  for (const id of cuts.keys()) if (!clips.some((c) => (c.id ?? c.shot_id) === id)) failures.push(id + " 剪辑附录无对应成片镜头");
}

// dsh-plugin/src/production/event-contract.mjs
var phrase = (x) => typeof x === "string" && x.trim().length > 0 && x.length <= 120 && !/[\r\n]/u.test(x);
var alternatives = (v) => Array.isArray(v) && v.length > 0 && v.length <= 24 && v.every(phrase);
var range2 = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] >= 0 && v[1] > v[0];
var keys = ["id", "kind", "anchors", "actor", "object", "exclude", "after", "units", "window", "route", "reaction", "scene"];
function validateEvents(events) {
  const ids4 = /* @__PURE__ */ new Set();
  if (!Array.isArray(events) || !events.length || events.length > 200) throw Error("剧情事件须为 1–200 项有序清单");
  for (const e of events) {
    if (!e || !phrase(e.id) || ids4.has(e.id) || !["action", "sound"].includes(e.kind) || Object.keys(e).some((k) => !keys.includes(k)) || !Array.isArray(e.anchors) || !e.anchors.length || e.anchors.length > 12 || !e.anchors.every(alternatives) || ["actor", "object", "exclude", "after", "units", "reaction", "scene"].some((k) => k in e && !alternatives(e[k])) || e.after?.some((id) => !ids4.has(id)) || "window" in e && !range2(e.window) || "route" in e && (e.kind !== "sound" || !["post", "native"].includes(e.route)))
      throw Error("剧情事件编号、锚点、声路、时窗或前置依赖无效 " + String(e?.id).slice(0, 80));
    ids4.add(e.id);
  }
  return events;
}
var clean2 = (s) => String(s || "").replace(/《[^》]*》/gu, "").replace(/[「“"][^」”"\n]*[」”"]/gu, "").replace(/(?:字幕|片名|禁项|负面提示词|审片|引文|说明|标题|对白|台词|旁白|贴字)[：:].*/gu, "").replace(/(?:@?(?:CHAR|SCENE|SC|PROP)_\d+_?|\[Image \d+\])/gu, "").replace(/\s+/gu, "");
var parts = (s) => clean2(s).split(/[。；！？，,]/u).filter(Boolean);
var positive = (s, word2) => {
  if (!word2) return false;
  for (let i = s.indexOf(word2); i !== -1; i = s.indexOf(word2, i + word2.length)) {
    const prefix2 = s.slice(0, i).split(/[。，,；！？]/u).at(-1);
    if (!/(?:未发生|只提及|提到|假设|不许|不准|不能|禁止|没有|并未|尚未|未曾|不出现|不响|避免|不得|不再|无|未|不|勿|别|取消|去掉|删掉|等待|如果|假如|准备|即将|回忆|听到|听见|闻声)[^，,；。]{0,12}$/u.test(prefix2) && !/^(?:未响|尚未|没有响|并未发生|被取消)/u.test(s.slice(i + word2.length))) return true;
  }
  return false;
};
var contains = (s, words) => words.some((w) => positive(s, clean2(w)));
function actorBefore(prefix2, actor) {
  const pos = prefix2.lastIndexOf(actor);
  if (pos < 0 || !actor || /让|请|叫|把|交给|递给|向|对|替|被/u.test(prefix2.slice(Math.max(0, pos - 2), pos))) return false;
  return !/[他她由让请交递向对]/u.test(prefix2.slice(pos + actor.length));
}
function matchEvent(text, e) {
  const s = clean2(text);
  if (!s || e.exclude?.some((w) => positive(s, clean2(w)))) return false;
  if (!e.anchors.every((words) => contains(s, words))) return false;
  if (e.kind === "sound" && !/(?:响|声|音|鸣|啼|哭|笑|喊|叫|敲|雷|铃|嘀|咔|砰|SFX|sound|ring|cry|bang|click)/iu.test(s)) return false;
  const verbs2 = e.anchors[0];
  return parts(s).some((p) => verbs2.some((w) => {
    const v = clean2(w), i = p.indexOf(v);
    return i >= 0 && positive(p, v) && (!e.actor || e.actor.some((a) => actorBefore(p.slice(0, i), clean2(a)))) && (!e.object || contains(p, e.object));
  }));
}
var cues = [["啼哭", "啼叫声", "婴儿哭声", "婴儿的哭声", "新生儿哭声", "哇地哭", "哇的一声"], ["枪响", "枪声"], ["门铃", "门铃声"], ["电话铃", "手机铃", "来电铃"], ["汽笛", "鸣笛"], ["敲门声", "叩门声"], ["爆炸声", "爆响"], ["刹车声", "制动声"], ["快门声", "快门响"], ["警报声", "警报响"]];
function inferEvents(text) {
  const rows5 = String(text || "").split(/\n/u).filter((s) => !/^#|^片名|^《[^》]+》\s*$/u.test(s));
  const events = [];
  for (const words of cues) {
    if (rows5.some((r) => parts(r).some((s) => contains(s, words) && /音效|SFX|一声|第一声|响|突[然发]|忽然|划破|传来|打破|穿透|紧接|伴随|响起|落下/iu.test(s))))
      events.push({ id: "声响·" + words[0], kind: "sound", anchors: [words] });
  }
  for (const r of rows5.filter((s) => /^\s*\[(?:SFX|音效[^主\]]*)\]/iu.test(s))) {
    for (const p of parts(r.replace(/^\s*\[[^\]]+\]/u, ""))) {
      const word2 = p.match(/(?:一声|突然|忽然|第一声)([\p{Script=Han}]{2,10}声)(?:响起|传来|$)/u)?.[1];
      if (word2 && !events.some((e) => e.anchors[0].some((w) => word2.includes(w))))
        events.push({ id: "声响·" + word2, kind: "sound", anchors: [[word2]] });
    }
  }
  return events;
}
var take = ["抽出", "掏出", "取出", "拿出", "拽出", "取下", "拿起", "抽走"];
function inferTransfers(source, script, events) {
  const found = /* @__PURE__ */ new Map();
  for (const text of [source, script]) {
    const s = clean2(text.replace(/\n/gu, "。"));
    for (const m of s.matchAll(/唯一(?:的)?(?:一[件张把只条本封个枚袋])?([^，。；！、（）()]{2,24}?)(?=[，。；！、（）()]|裹住|交给|递给|塞给|盖在|放进|$)/gu)) {
      const prefix2 = s.slice(Math.max(0, m.index - 80), m.index);
      const noun2 = m[1].slice(-2);
      if (!take.some((v) => positive(prefix2.split(/[。；，]/u).at(-1), v))) continue;
      const after = events.filter((e) => e.kind === "sound" && e.anchors[0].some((w) => prefix2.includes(w)) && /后|随后|接着|才|然后|再|响起/u.test(prefix2)).map((e) => e.id);
      if (found.get(noun2)?.after) continue;
      found.set(noun2, { id: "取用·" + noun2, kind: "action", anchors: [take], object: noun2 === "毛巾" ? ["毛巾", "棉巾"] : [noun2], ...after.length ? { after } : {} });
    }
  }
  return [...found.values()];
}
function seconds(v) {
  return Number(v[1]) * 60 + Number(v[2]);
}
function postCues(text, e) {
  return text.split("\n").filter((r) => !/字幕|叠加|片名|遮罩|负面/u.test(r)).flatMap((row) => row.split(/[，。；]/u).flatMap((p) => {
    const m = p.match(/(\d+):([0-5]\d(?:\.\d+)?)(?:\s*[-–至]\s*(\d+):([0-5]\d(?:\.\d+)?))?/u);
    if (!m || !matchEvent(p, e) || !/后配|后期配|补录|响|起入|铺入|音效|SFX/iu.test(p)) return [];
    const at = seconds(m);
    return [{ at, end: m[3] ? 60 * Number(m[3]) + Number(m[4]) : at, post: /后配|后期配|补录/u.test(p), quote: p }];
  }));
}
function slices(c) {
  const prompt = c.copy_prompt || c.prompt || "";
  const phases = c.phases?.length && prompt === c.prompt ? c.phases : actionWindows(prompt);
  const split = prompt.search(/(?:声音设计|音效设计|声音轨|音效)[：:]/u);
  const rows5 = phases.filter((p) => split < 0 || p.offset == null || p.offset < split).map((p) => ({ text: p.body.split(/(?:声音设计|音效设计|声音轨|音效)[：:]/u)[0], span: [p.start, p.end] }));
  const head = prompt.slice(0, Math.min(phases.length ? phases[0].offset ?? 0 : Infinity, split < 0 ? Infinity : split));
  const body = head.split("\n").filter((s) => !/^(?:绑定|参考图|挂图|画幅|标题|#|审片|字幕|禁止|说明)/u.test(s)).join("\n");
  if (body) rows5.push({ text: body, span: null, opening: phases.length > 0 });
  if (split >= 0) rows5.push(...prompt.slice(split).split(/[。\n；]/u).map((text) => ({ text, audio: true })));
  return rows5;
}
function project(c, row) {
  const timed = row.audio && row.text.match(/(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—至]\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu);
  const at = row.text.match(/第\s*(\d+(?:\.\d+)?)\s*秒(?:起|时|响|进入)/u);
  const exact2 = at ? Number(at[1]) : null;
  const segments = editSegments(c, () => {
  });
  if (exact2 !== null) return segments.filter((s) => s.source[0] <= exact2 && exact2 < s.source[1]).map((s) => ({ at: s.program[0] + exact2 - s.source[0], end: s.program[0] + exact2 - s.source[0], exact: true }));
  if (!segments.length) return null;
  const span2 = timed ? [+timed[1], +timed[2]] : row.span || [0, c.durationSec];
  if (!range2(span2)) return [];
  return projectSource(segments, span2).map(([at2, end]) => ({ at: at2, end, exact: false }));
}
var overlap = (a, b) => a.at < b[1] && a.end >= b[0] && a.at >= b[0] && a.end <= b[1];
function auditEvents({ events, clips, script = "", story = "", beats = "", board = "", post = "", source = "", links = [], discover = true }) {
  const explicit = events === void 0 ? [] : validateEvents(events);
  const inferred = discover ? inferEvents([source, script, beats].join("\n")).filter((e) => !explicit.some((x) => x.id === e.id || x.kind === "sound" && x.anchors.flat().some((w) => e.anchors[0].includes(w)))) : [];
  const planned = [...explicit, ...inferred];
  if (discover) {
    for (const e of inferTransfers(source, script, planned))
      if (!explicit.some((v) => v.id === e.id || v.kind === "action" && v.anchors[0].some((w) => take.includes(w)) && v.object?.some((o) => e.object.includes(o)))) planned.push(e);
  }
  const rows5 = [], issues = [], all = clips.filter((c) => !c.postOnly).map((c) => ({ c, slices: slices(c) }));
  for (const e of planned) {
    const required = explicit.includes(e), hits = [], lost = [], reactions = [];
    const row = { id: e.id, origin: required ? "task" : "inferred", hits, stages: {}, locations: {} };
    rows5.push(row);
    const issue = (code, message, unit, severity = "blocker") => issues.push({ code, unit, role: code === "event_script" ? "01" : ["event_stage", "event_board", "event_order", "event_stage_order"].includes(code) ? "04" : code === "event_reaction" ? "06" : "11", event: e.id, severity, message: e.id + " " + message });
    for (const [k, text] of Object.entries({ story, beats, script, board })) {
      if (!text) continue;
      const lines = k === "story" || k === "script" ? text.split(/[\n。；]/u) : text.split("\n");
      const found = lines.flatMap((line, i) => !/^#|^【人物|^【道具|^\s*[^：:]{1,14}[：:]\s*\[(?:对白|OS|VO)\]/iu.test(line) && line.split(/[。；]/u).some((s) => matchEvent(s, e)) ? [i] : []);
      row.locations[k] = found.map((i) => i + 1);
      row.stages[k] = found.length > 0;
      const prev = rows5.filter((r) => e.after?.includes(r.id) && r.locations[k]?.length);
      for (const p of prev) if (found.length && found[0] + 1 < p.locations[k][0]) {
        issue("event_stage_order", { story: "故事", beats: "节拍", board: "导演表", script: "剧本" }[k] + "中早于前置事件 " + p.id, null, k === "story" ? "review" : "blocker");
      }
      if (required && !row.stages[k] && k === "script") issue("event_script", "场次剧本缺少动作或声响依据");
      else if (required && !row.stages[k]) issue("event_stage", { story: "故事", beats: "节拍", board: "导演表" }[k] + "未能定位对应事件", null, "review");
    }
    const cues2 = e.kind === "sound" ? postCues(post, e) : [];
    const linked = links.find((x) => x.event_id === e.id);
    const inScope = (c) => (!e.units || e.units.includes(c.id) || e.units.includes(c.serial)) && (!linked || c.eventIds?.some((id) => linked.source_ids?.includes(id)));
    for (const { c, slices: slices2 } of all) {
      for (const r of slices2) {
        const reaction2 = e.reaction ? contains(clean2(r.text), e.reaction) : e.kind === "sound" && /听到|听见/u.test(r.text) && e.anchors[0].some((w) => r.text.includes(w));
        if (reaction2 && r.span) for (const t of project(c, r) || []) reactions.push({ ...t, id: c.id });
        if (r.audio && e.kind !== "sound" || r.opening && e.kind === "action" || !matchEvent(r.text, e)) continue;
        if (!inScope(c) || e.scene && !e.scene.some((s) => [c.editRecord?.light, c.scene_id, ...c.slotIds || []].includes(s))) {
          lost.push(c.id + " 场景或镜号不符");
          continue;
        }
        const times = project(c, r);
        if (!times?.length) {
          lost.push(c.id + (times ? " 事件窗未完整剪入" : " 缺取用映射"));
          continue;
        }
        for (const t of times) hits.push({ ...t, id: c.id, quote: r.text.slice(0, 160), route: "native", audio: !!r.audio });
      }
    }
    const audio = new Set(hits.filter((h) => h.audio).map((h) => h.id));
    for (let i = hits.length - 1; i >= 0; i--) if (audio.has(hits[i].id) && !hits[i].audio) hits.splice(i, 1);
    if (e.exclude) {
      for (const { c, slices: slices2 } of all) if (inScope(c) && slices2.some((r) => contains(clean2(r.text), e.exclude) && project(c, r)?.length))
        issue("event_counterexample", "取用片段出现任务指定的反证", c.id);
    }
    if (e.route === "post" && hits.length) issue("event_route", "指定后配，正文仍生成同一声响", hits[0].id);
    if (e.route === "native" && cues2.some((q) => q.post)) issue("event_route", "指定现场声，后期又安排同一声响");
    if (e.kind === "sound" && e.route !== "native") for (const q of cues2.filter((x) => x.post && x.end > x.at)) {
      const c = clips.find((c2) => c2.startSec <= q.at && q.at < c2.endSec && inScope(c2));
      if (c && (!e.scene || e.scene.includes(c.editRecord?.light) || e.scene.includes(c.scene_id)) && q.end <= clips.at(-1).endSec) hits.push({ ...q, id: c.id, route: "post", exact: true });
    }
    if (e.route === "post") row.hits = hits.filter((h) => h.route === "post");
    row.hits.sort((a, b) => a.at - b.at);
    const hit = row.hits[0];
    if (!hit) {
      issue("event_missing", "未找到可剪入的正向" + (e.route === "post" ? "后配时窗" : e.kind === "sound" ? "声音" : "动作") + "证据 " + lost.slice(0, 4).join("、"), e.units?.[0]);
      continue;
    }
    if (e.kind === "sound" && hits.some((h) => h.route === "post") && hits.some((h) => h.route === "native") && !e.route)
      issue("event_route", "同一声响同时有现场和后配指令，需明确唯一声路", hit.id);
    if (required && board && row.locations.board?.length) {
      const units = row.locations.board.flatMap((n) => board.split("\n")[n - 1].match(/^\|\s*(U\d+)\s*\|/u)?.slice(1) || []);
      if (units.length && !units.includes(hit.id)) issue("event_board", "导演表定位 " + units.join("、") + " 与实际首个落点不符", hit.id);
    }
    if (e.window && !overlap(hit, e.window)) issue("event_window", "发生窗偏离任务要求 " + e.window.join("–") + " 秒", hit.id);
    if (cues2.length && hit.route === "native" && !cues2.some((q) => hit.exact ? Math.abs(hit.at - q.at) < 1e-3 : hit.at <= q.at && q.at < hit.end))
      issue("event_sound_cut", "首个声响与后期时码不符，正文 " + hit.at + " 秒，后期 " + cues2[0].at + " 秒", hit.id);
    for (const id of e.after || []) {
      const before = rows5.find((r) => r.id === id).hits[0];
      if (!before) continue;
      if (before.at >= hit.at && before.exact || before.at >= hit.end) issue("event_order", "前置事件 " + id + " 缺失或倒序", hit.id);
      else if (before.end > hit.at) issue("event_order_pending", "与 " + id + " 同窗，无法证明先后", hit.id, "review");
    }
    const reaction = reactions.sort((a, b) => a.at - b.at)[0];
    if (e.reaction && !reaction) issue("event_reaction", "应有的反应未剪入", hit.id);
    if (reaction && reaction.end <= hit.at) issue("event_response_time", "反应早于触发，反应 " + reaction.at + "–" + reaction.end + " 秒，声画触发 " + hit.at + " 秒", reaction.id);
    else if (reaction && reaction.at < hit.at && hit.exact) issue("event_response_pending", "反应窗跨过触发点，请核实反应起点", reaction.id, "review");
    row.reaction = reaction;
  }
  return { scope: explicit.length ? "task" : planned.length ? "internal" : "unverified", rows: rows5, issues };
}

// dsh-plugin/src/production/event-sheet.mjs
function readEventSheet(text) {
  const lines = text.trim().split(/\r?\n/u).map((s) => s.trim()).filter(Boolean);
  if (lines.shift() !== "# 剧情事件清单") throw Error("事件清单首行应为「# 剧情事件清单」");
  const events = [];
  const list8 = (s) => s.split("、").map((v) => v.trim());
  const names = { 主体: "actor", 对象: "object", 反证: "exclude", 前置: "after", 单元: "units", 场景: "scene", 反应: "reaction" };
  for (const [i, line] of lines.entries()) {
    const [id, type, anchors, ...fields4] = line.replace(/^-\s*/u, "").split("｜").map((s) => s.trim());
    const e = { id, kind: type === "动作" ? "action" : type === "声音" ? "sound" : null, anchors: anchors?.split("＋").map(list8) };
    const seen = /* @__PURE__ */ new Set();
    for (const field of fields4) {
      const pair2 = field.split("＝").map((s) => s.trim());
      const [key3, value2] = pair2;
      const bad = () => {
        throw Error("事件清单第 " + (i + 1) + " 项字段无效或重复 " + key3);
      };
      if (pair2.length !== 2 || !value2 || seen.has(key3)) bad();
      seen.add(key3);
      if (Object.hasOwn(names, key3)) e[names[key3]] = list8(value2);
      else if (key3 === "成片窗" && /^\d+(?:\.\d+)?[-–]\d+(?:\.\d+)?$/u.test(value2)) e.window = value2.split(/[-–]/u).map(Number);
      else if (key3 === "声路" && ["后配", "现场"].includes(value2)) e.route = value2 === "后配" ? "post" : "native";
      else bad();
    }
    events.push(e);
  }
  return { events: validateEvents(events) };
}

// dsh-plugin/src/production/media-check.mjs
import { createHash } from "node:crypto";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { readFileSync, realpathSync, statSync } from "node:fs";

// dsh-plugin/src/production/asset-readback.mjs
var canon = (s) => String(s ?? "").replace(/^@/u, "").replace(/^SC_/iu, "SCENE_");
var base = (id) => id.match(/^(?:SCENE|CHAR|PROP|ASSET)_\d+[A-Z]?/u)?.[0] ?? id;
var scene = (id) => id.startsWith("SCENE_");
var period = /^SCENE_\d+_(DAY\d*|DAWN|DUSK|NIGHT|EVENING|MORNING|NOON|AFTERNOON|MIDNIGHT)(?:_|$)/u;
var variant = (id) => id.match(period)?.[1];
var variantId = (id) => variant(id) ? base(id) + "_" + variant(id) : id;
function compatible(a, b) {
  if (a === b) return true;
  if (base(a) !== base(b)) return false;
  if (scene(a) && (a.startsWith(b + "_") || b.startsWith(a + "_"))) return true;
  if (variant(a) && variant(b)) return variant(a) === variant(b);
  return a === base(a) || b === base(b) || scene(a) && !!(variant(a) || variant(b));
}
function byTime(id, text) {
  if (!scene(id) || variant(id)) return variantId(id);
  const time = /凌晨|深夜|夜晚|夜景|雨夜|夜\s*\d|\bnight\b|\b0?[0-4]:[0-5]\d\s*am\b/iu.test(text) ? "NIGHT" : /清晨|黎明|破晓|晨光|晨曦|dawn/iu.test(text) ? "DAWN" : /黄昏|傍晚|dusk/iu.test(text) ? "DUSK" : /白天|日间|午后|daytime/iu.test(text) ? "DAY" : "";
  return time ? base(id) + "_" + time : id;
}
function readCoverage(reg, line) {
  if (/^[- ]*资产回查：(?:通过|[^。\n]*(?<!未)全部建卡完成)，缺失实体：无(?:[。.]|$)/u.test(line)) reg.evidence = true;
  if (/^[- ]*资产回查：.*(?:缺失实体：(?!无(?:[。.]|$))|仍缺|尚缺|未登记实体：[^\s无]|未通过)/u.test(line)) reg.negative = true;
  if (/^[- ]*资产回查：(?:未通过|失败)/u.test(line)) reg.negative = true;
  if (/覆盖率\s*[:：]?\s*(?!100(?:\.0+)?%)\d+(?:\.\d+)?%/iu.test(line)) reg.negative = true;
  if (/\bcoverage_qc\b/iu.test(line)) reg.qcBlock = true;
  if (!reg.qcBlock) return;
  for (const m of line.matchAll(/\bpassed\s*[:=：]\s*(true|false)\b/giu)) {
    if (m[1].toLowerCase() === "true") reg.qcPass = true;
    else reg.negative = true;
  }
  if (/\bmissing_entities\s*[:=：]/iu.test(line)) {
    if (/\bmissing_entities\s*[:=：]\s*\[\s*\]/iu.test(line)) reg.qcEmpty = true;
    else reg.negative = true;
  }
  reg.evidence = reg.qcPass && reg.qcEmpty;
}
var objects = /筷子|竹筷|木筷|鼠标|汤碗|饭碗|瓷碗|茶杯|水杯|玻璃杯|纸巾盒|热敷袋|桌垫|毛巾|钥匙|雨伞|手电筒|遥控器|剪刀|钢笔|信封|钱包|公文包|行李箱|药瓶|眼镜盒|纸杯|水瓶|保温杯|扳手|螺丝刀|打火机|相机|录音笔|布包|警务终端|手持终端|对讲机|指示牌/gu;
var noun = (s) => s.replace(/竹筷|木筷/gu, "筷子").replace(/茶杯|玻璃杯|水杯/gu, "杯子").replace(/瓷碗|汤碗|饭碗/gu, "碗");
function checkProps(reg, parsed) {
  if (!reg.registry.length) return;
  const table3 = noun(reg.registry.join("\n"));
  const seen = /* @__PURE__ */ new Set();
  const declared = (item) => {
    const key3 = noun(item).replace(/^.*的/u, "").trim();
    if (!key3 || /^(?:无|无新增|无道具|同上|同前|同场|—|无新增道具)$/u.test(key3)) return true;
    if (table3.includes(key3)) return true;
    if (key3.length < 3) return false;
    return table3.includes(key3.slice(-2)) || table3.includes(key3.slice(0, 3)) || /盘$/u.test(key3) && table3.includes("盘") && table3.includes(key3.slice(0, 2));
  };
  function mark2(item, where) {
    const key3 = noun(item.match(objects)?.at(-1) ?? item);
    if (seen.has(key3) || table3.includes(key3)) return;
    seen.add(key3);
    reg.warn(where + " 交互物件「" + item + "」未在资产表找到，请核对辅助道具或登记别名");
  }
  const scan = (line, where) => {
    for (const m of line.matchAll(objects)) {
      const item = m[0], prefix2 = line.slice(Math.max(0, m.index - 20), m.index);
      if (/(?:无|没有|禁止|不出现|不含|去掉)\s*$/u.test(prefix2)) continue;
      if (/(?:举|撑|挥|持|端|握|夹|拿|拎|扶|递|碰|攥|取|放|推|接|压|按|提|伸|倒|掏|抬|【道具】)/u.test(prefix2) || /^(?:滚轮|放平|握在|拿起)/u.test(line.slice(m.index + item.length))) mark2(item, where);
    }
  };
  for (const { raw, index } of scriptRows(parsed.visibleSource)) {
    const list8 = raw.match(/^\s*【道具】\s*(.*)$/u);
    if (list8) {
      for (const word2 of list8[1].replace(/[（(][^）)]*[）)]/gu, "").split(/[、；，,;]/u)) {
        const item = word2.trim();
        if (!declared(item)) mark2(item, "L" + (index + 1));
      }
    } else if (/^\s*(?:△|动作[：:])/u.test(raw)) scan(raw, "L" + (index + 1));
  }
  for (const u of parsed.units) for (const phase of u.phases ?? [])
    scan(phase.body.replace(/「[^」]*」|“[^”]*”|"[^"]*"/gu, ""), u.id);
}
function checkBodySides(reg, units) {
  const locks = /* @__PURE__ */ new Map();
  const side = /(?:仅|只有|唯一位于)(?:自身)?([左右])(胸|耳|肩|臂|腿|手腕|眼|手背)/gu;
  for (const row of reg.registry) {
    const actor = row.match(/\bCHAR_\d+/u)?.[0];
    if (!actor) continue;
    for (const [, direction, part] of row.matchAll(side)) locks.set(actor + part, direction);
  }
  for (const u of units) for (const phase of u.phases ?? []) {
    let actor;
    for (const m of phase.body.matchAll(/@CHAR_\d+|(?:仅|只有|唯一位于)(?:自身)?([左右])(胸|耳|肩|臂|腿|手腕|眼|手背)/gu)) {
      if (m[0].startsWith("@")) {
        actor = m[0].slice(1);
        continue;
      }
      const locked = locks.get(actor + m[2]);
      if (locked && locked !== m[1]) reg.warn(u.id + " " + phase.start + "s " + actor + " 的" + m[1] + m[2] + "与资产单侧锁 " + locked + m[2] + " 不一致");
    }
  }
}
function sceneAliases(visible) {
  const candidates = /* @__PURE__ */ new Map(), counts = /* @__PURE__ */ new Map();
  for (const line of visible) {
    const m = line.match(/^#{3,5}\s+@?(SC(?:ENE)?_\d+_[A-Z])(?:[｜|\s]+)(.+)$/u);
    if (!m) continue;
    const id = canon(m[1]), times = [...new Set((m[2].match(/清晨|黎明|破晓|晨光|晨曦|黄昏|傍晚|白天|日间|午后|夜晚|深夜|夜景/gu) || []).map((v) => byTime(id, v)))];
    if (candidates.has(id) || times.length !== 1) {
      candidates.set(id, null);
      continue;
    }
    candidates.set(id, times[0]);
    counts.set(times[0], 1 + (counts.get(times[0]) || 0));
  }
  return new Map([...candidates].filter(([, v]) => v && counts.get(v) === 1));
}

// dsh-plugin/src/production/media-check.mjs
function verifyMedia(manifest, file, plan) {
  if (!Array.isArray(plan) || !plan.length || !Array.isArray(manifest?.requests)) throw Error("素材核对需要阅读版及逐单元请求清单");
  const root = dirname(realpathSync(file)), seen = /* @__PURE__ */ new Set(), checked = /* @__PURE__ */ new Map();
  for (const request of manifest.requests) {
    if (seen.has(request?.id)) throw Error("重复的素材请求单元");
    const row = plan.find((v) => v.id === request?.id);
    if (!row || !Array.isArray(request.slots) || request.slots.length !== row.slots.length) throw Error("素材请求单元或槽位数量与正文不一致");
    seen.add(row.id);
    for (const [i, slot] of request.slots.entries()) {
      const label2 = row.id + " 挂图槽 " + (i + 1);
      if (canon(slot?.asset) !== row.slots[i] || !slot.file || isAbsolute(slot.file)) throw Error(label2 + " 资产编号或路径错误");
      const path = realpathSync(resolve(root, slot.file)), rel = relative(root, path);
      if (!rel || isAbsolute(rel) || rel.startsWith("..")) throw Error(label2 + " 须位于清单目录内");
      if (!checked.has(path)) {
        const stat = statSync(path);
        if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error(label2 + " 请选择不超过 64 MiB 的普通图片");
        const bytes = readFileSync(path);
        const magic = bytes.subarray(0, 12).toString("hex");
        if (!/^(?:89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/u.test(magic)) throw Error(label2 + " 无法识别 PNG、JPEG 或 WebP 文件头");
        checked.set(path, createHash("sha256").update(bytes).digest("hex"));
      }
      if (checked.get(path) !== slot.sha256) throw Error(label2 + " 文件版本与请求指纹不一致");
    }
  }
  if (plan.some((row) => row.slots.length && !seen.has(row.id))) throw Error("缺少对应单元的实图请求清单");
  if (!checked.size) throw Error("未读取到任何图片，文生视频无需素材清单");
  return { files: checked.size, requests: seen.size };
}

// dsh-plugin/src/storyboard/prompt-guides.mjs
var prompt_guides_default = JSON.parse('{"happywan@replicate":{"rules":["有多份参考时，先逐一指定人物、商品、地点各自取用的特征；不要把定妆照背景带入正片。","连续拍摄先交代共同空间，分时段描述视线或手部变化与对应声音；改变视点时才标切镜，最后留清楚的动作落点。"],"case_note":"Replicate 陈列的防晒棒短片分别绑定出镜人、商品和地点，港口长片先锁定共同环境再分段。","sources":[{"kind":"official","title":"HappyWan · 概要、绑定、整体设定、分镜设计","url":"https://help.aliyun.com/zh/model-studio/happywan-video-generation-prompt-guide"},{"kind":"channel","title":"Replicate · HappyWan 公开生成案例","url":"https://replicate.com/alibaba/happywan/examples"}]},"wan27@aliyun-bailian":{"rules":["文生先交代主体、环境和动作方向，再写景别、光源及运镜；图生以原图为起点，只补动态与镜头需求。","多镜头按叙事顺序划定时间和景别，前后镜明确同一物体的位置；对白、环境声和配乐不要混成一条说话内容。"],"case_note":"阿里云的多镜头范例和万相 2.7 森林探险参考案例把空间建立、主体动作和局部揭示分开。","sources":[{"kind":"official","title":"阿里云 · 视频生成 Prompt 指南","url":"https://help.aliyun.com/zh/model-studio/text-to-video-prompt"},{"kind":"official","title":"万相 2.7 · 参考生视频","url":"https://help.aliyun.com/zh/model-studio/video-to-video-guide"}]},"minimax-h3@api":{"rules":["分开说明身份、动作、场景、音色分别取自哪份素材，首尾帧与自由参考用途不得混用。","本工作室使用六段式整理：摘要交代事件，保持项只锁不变事实，细节写真实运动，环境声与配乐分开；不要把人物名字读成台词。"],"case_note":"官方舞蹈示例用图确定人物、用视频指定动作；社区 H3-0014 用微小眼神和下颌动作串联回答。六段式是工作室模板，并非官方唯一写法。","sources":[{"kind":"official","title":"MiniMax H3 · 生成与参考用例","url":"https://platform.minimax.io/docs/guides/video-generation.md"},{"kind":"community","title":"ecomimagelab · H3-0014","url":"https://github.com/ecomimagelab/awesome-minimax-h3-prompts"}]},"seedance20@vercel-gateway":{"rules":["按上传顺序分别给图和视频编号，说明哪一项锁身份、哪一项只参考动作；纯文生不用素材标签。","把抽象情绪改写成眼神、呼吸或接触点的变化；用一个主运镜引导观众看关键反应，保持角色与道具位置可追踪。"],"case_note":"Vercel 用图与视频分别引入主体和动作；BytePlus 建议用具体身体反应表现情感，社区连续镜头案例补充了动作与环境光的组织方式。","sources":[{"kind":"official","title":"BytePlus · Seedance 2.0 提示指南","url":"https://docs.byteplus.com/en/docs/modelark/seedance-2-0-prompt-guide"},{"kind":"channel","title":"Vercel · 参考素材指代","url":"https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video"},{"kind":"community","title":"imagineVid · 创作者分镜案例","url":"https://github.com/imagineVid/Awesome-seedance-2-0-prompts-and-skills"}]},"kling30@fal":{"rules":["只对实际绑定的元素按顺序用 @Element1 等标记；纯文生直接描述人物和物体，不能编造元素。","单镜只写一次连续动作；多镜按段给时长、主体运动、相机方向和落点，下一段从前一段的动作结果接起。"],"case_note":"fal 用多段 prompt 指定每段动作和时长，用 elements 保持主体；多镜头不是每条提示词的强制要求。","sources":[{"kind":"channel","title":"fal · Kling 3.0 多镜头及元素案例","url":"https://fal.ai/learn/tools/how-to-use-kling-3-0-pro"},{"kind":"channel","title":"fal · Kling 3.0 Standard 通道","url":"https://fal.ai/docs/model-api-reference/video-generation-api/kling-video-v3-standard"}]},"veo31@gateway":{"rules":["用英文交代景别、空间、光线和一个看得见的变化；文生时跨镜沿用相同的人物与声音特征。","独立说明环境声和对白。保留台词原语种，明确说话人与语气；若渠道允许，优先在说话动作后用冒号引出台词，减少画面生成文字。"],"case_note":"Google 的档案馆示例跨场复用同一人物和声音特征。社区对话对照提醒先确认谁说话、谁作反应。","sources":[{"kind":"official","title":"Google Cloud · 视频生成最佳实践","url":"https://docs.cloud.google.com/gemini/platform/models/video/best-practice"},{"kind":"community","title":"manallen · 双人对白分模型对照","url":"https://github.com/manallen/awesome-ai-video-prompts/blob/main/prompts/scenes/scene-04-two-person-dialogue.json"}]},"sora2@openai":{"archived":true,"rules":["按摄影简报写英文：先明确取景、光线方向和机位，再分步骤描述单个动作的启动、经过和结束。","把对白从场景描述中分离，点明发言人；每次只改变一个主要创作变量，避免镜头与人物动作互相冲突。"],"case_note":"历史模板，仅供迁移：OpenAI 已宣布 Sora 2 和 Videos API 于 2026-09-24 停用。归档例子将微距画面、动作、旁白分别交代，不代表当前服务可用。","sources":[{"kind":"official","title":"OpenAI · Sora 视频服务状态与历史示例","url":"https://developers.openai.com/api/docs/guides/video-generation"},{"kind":"official","title":"OpenAI · Sora 2 提示手册（归档）","url":"https://developers.openai.com/cookbook/examples/sora/sora2_prompting_guide.md"}]},"runway45@magnific":{"rules":["图生时用位置或短称指代图中主体，优先写移动方向、速度和停下的时机；不要重画首帧服装和背景。","文生没有首帧可依赖，需另写主体和场景。把镜头移动和环境动态分清，使用简短肯定句。"],"case_note":"Runway 官方把主体动作、环境变化、相机移动和节奏拆开说明；图生的运动优先策略不应硬套在文生上。","sources":[{"kind":"official","title":"Runway · Gen-4.5","url":"https://help.runwayml.com/hc/en-us/articles/46974685288467-Creating-with-Gen-4-5"},{"kind":"official","title":"Runway · 图生视频写法","url":"https://help.runwayml.com/hc/en-us/articles/48324313115155-Image-to-Video-Prompting-Guide"},{"kind":"channel","title":"Magnific · Runway Gen-4.5","url":"https://docs.magnific.com/api-reference/video/runway-gen-4-5/overview"}]},"luma-ray32@agents":{"rules":["首尾帧之间写清主体如何抵达终点，指出移动方向、速度变化和固定的环境参照物；不要重复两份静态设定。","多关键帧只锚定有意义的转折；保持视角、颜色和位置对应。编辑已有素材时明确保留哪些原片运动。"],"case_note":"Ray 3.2 的首尾锚点示例通过转身和表情过渡连接两幅图，多关键帧允许在中间补充特定时刻的画面限制。","sources":[{"kind":"official","title":"Luma · Ray 3.2 视频与多关键帧","url":"https://docs.agents.lumalabs.ai/guides/videos/generation/index.md"},{"kind":"official","title":"Luma · 转场设计","url":"https://lumalabs.ai/news/ai-video-transition-prompts"}]},"pika22-t2v@scenario":{"rules":["从文字建立主体、尺度、位置与环境，给出最醒目的变化和一个明确的结尾。","短片先把动作说清楚，再补镜头和风格；无需首帧或素材引用，不向画面强加配音台词。"],"case_note":"Scenario 将纯文本生成和其他三种入口分开。短片聚焦一个动作是工作室建议，不是厂商动作数限制。","sources":[{"kind":"channel","title":"Scenario · Pika 文生视频","url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika"}]},"pika22-i2v@scenario":{"rules":["第一张图决定主体和构图；描述画面哪个局部先动，哪个部位保持稳定，动作最后停在哪里。","少用会重塑原图的外貌和材质词，把速度变化和相机移动写成短句。"],"case_note":"Scenario 的单图入口用文字引导首图变化；稳定轮廓和移动局部的取舍属于创作建议。","sources":[{"kind":"channel","title":"Scenario · Pika 2.2 单图输入","url":"https://app.scenario.com/api/models/model_pika-2-2-i2v/markdown"}]},"pika22-scenes@scenario":{"rules":["按上传顺序给素材分工：人物负责身份、物体负责外形、场景负责空间；不要将三份背景拼到一起。","说明主体相对位置、尺寸与光照关系，明确谁碰触哪个物件、接触后物件是否换手。"],"case_note":"Pikascenes 是多素材合成而非按帧转场。这里的空间关系和受光约束用于避免素材漂浮，非参数规范。","sources":[{"kind":"channel","title":"Scenario · Pika 多参考素材","url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika"}]},"pika22-frames@scenario":{"rules":["按时间排列关键帧，逐对说明起点、运动轨迹、终点与过渡时长，末帧不再另加一段动作。","核对相邻关键帧的主体位置、视线与光向，用连续变化连接，不要把素材列表误当作硬切镜头。"],"case_note":"Scenario 的 Pikaframes 示例区分全局转场说明与逐段过渡说明；两帧只需写一段过渡。","sources":[{"kind":"channel","title":"Scenario · Pika 关键帧转场","url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika"}]},"pixverse-v7@wavespeed":{"rules":["用 [0s-2s] 等方括号时间段把动作、运镜、声音排在同一条时间线上；让声音发生在对应接触点。","只有实际命名的参考素材才用 @名称 加空格指代。长片在每次动作转折处重申关键物件归属，不必为用满时长加戏。"],"case_note":"官方预览用舞蹈节拍说明时间控制，用滑板跟拍说明镜头与主体轨迹；通道另列参考素材的命名规则。","sources":[{"kind":"official","title":"PixVerse · V7 时间与声音案例","url":"https://pixverse.ai/zh/model/pixverse-v7"},{"kind":"channel","title":"WaveSpeed · V7 引用素材","url":"https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/reference-to-video"},{"kind":"channel","title":"WaveSpeed · V7 文生视频","url":"https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video"}]},"seedance25@vercel-gateway":{"rules":["先分清新拍、延长还是局部替换；参考图锁身份、参考视频锁轨迹时分别说明用途，不要一边要求保留一边要求重拍。","长镜头沿动作因果排列数个阶段，交代方向、前后景与关键物件的位置变化；声音跟随事件落点，最后保留可衔接的姿态。"],"case_note":"Vercel 将延长片段、替换成片中的主体与从参考生成新场景分开；参考数量和标签以实际入口为准，不沿用其他渠道的硬上限。","sources":[{"kind":"channel","title":"Vercel · Seedance 2.5 生成与延长","url":"https://vercel.com/changelog/seedance-2-5-now-available-on-vercel-ai-gateway"},{"kind":"channel","title":"Vercel · 视频编辑","url":"https://vercel.com/docs/ai-gateway/modalities/video-generation/video-editing"},{"kind":"channel","title":"Vercel · 多参考素材的编号","url":"https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video"}]},"happyoyster15@web":{"rules":["先锁定世界背景、角色外观与音色、光色、空间和环境音，再写因果相连的脚本及单独的画面和声音禁忌。","长段按起、推、转、延、收安排。实时控制一次只改变一个动作、机位或环境变量；不要为凑段落增加人物道具。"],"case_note":"采用 HappyOyster 系列 Directing 指南，非 1.5 API 合约。角色图和道具图须在实际网页绑定。","sources":[{"kind":"official","title":"阿里云 · HappyOyster 实时导演指南","url":"https://help.aliyun.com/zh/model-studio/happyoyster-guide"},{"kind":"official","title":"HappyOyster 网页入口","url":"https://www.happyoyster.cn/"}]},"kling45-preview@kling":{"rules":["按时间段写清铺垫、动作和回应；图生沿用首图的材质、站位和光线，不能虚构 3.0 元素标签。","写明何时跟随、何时停下、谁开口谁倾听；给结尾留出反应时间，接触音和动作同拍。"],"case_note":"官方演示强调连续动作的中间过程；创作者纸艺短片按叙事阶段组织镜头，铅笔画案例为结尾留出安静构图。","sources":[{"kind":"official","title":"Kling 4.5 Preview 发布与案例","url":"https://kling.ai/blog/kling45preview-is-now-live-subscribers-get-early-access"},{"kind":"community","title":"AI Primer · 创作者时间线与收幅案例","url":"https://www.ai-primer.com/creative/stories/kling-4-5-preview-access-pricing"}]}}');

// dsh-plugin/src/storyboard/prompt-measure.mjs
function measurePrompt(text, counting = "characters", { tokenizer = null } = {}) {
  const valueText = String(text ?? "");
  if (counting === "characters") {
    return { value: [...valueText].length, counting: "characters", unknown: false };
  }
  if (counting === "words") {
    const count = valueText.trim() ? valueText.trim().split(/\s+/u).filter(Boolean).length : 0;
    return { value: count, counting: "words", unknown: false };
  }
  if (counting === "tokens") {
    if (typeof tokenizer === "function") {
      const count = Number(tokenizer(valueText));
      if (Number.isFinite(count) && count >= 0) {
        return { value: count, counting: "tokens", unknown: false };
      }
    }
    return { value: null, counting: "tokens", unknown: true };
  }
  return { value: null, counting: String(counting || "unknown"), unknown: true };
}

// dsh-plugin/src/storyboard/modalities.mjs
var catalog = JSON.parse('{"version":1,"modalities":[{"id":"t2v","zh":"文生视频","en":"Text to video","aliases":["text_to_video"],"frames":[]},{"id":"i2v","zh":"图生视频","en":"Image to video","aliases":["image_to_video","参考图生视频"],"frames":["start"]},{"id":"v2v","zh":"视频生视频","en":"Video to video","aliases":["video_to_video"],"frames":[],"video_required":true},{"id":"ref_video","zh":"参考生视频","en":"Reference video","aliases":["reference_video","参考视频","r2v"],"frames":[],"ref_images_required":true},{"id":"start_end","zh":"首尾帧","en":"First and last frame","aliases":["first_last"],"frames":["start","end"]},{"id":"multi_ref","zh":"多参考","en":"Multi-reference","aliases":[],"frames":[],"ref_images_required":true},{"id":"multi_shot","zh":"多镜头","en":"Multi-shot","aliases":[],"frames":[]}]}');
var rows = catalog.modalities;
if (catalog.version !== 1 || !Array.isArray(rows) || !rows.length) throw new Error("modalities.json has an unsupported or empty registry version");
var aliases = /* @__PURE__ */ new Map();
var ids = /* @__PURE__ */ new Set();
for (const mode of rows) {
  if (!mode.id || ids.has(mode.id) || !mode.zh || !mode.en || !Array.isArray(mode.frames) || mode.frames.some((side) => !["start", "end"].includes(side)) || !Array.isArray(mode.aliases)) throw new Error("Invalid modality definition");
  ids.add(mode.id);
  for (const name2 of [mode.id, mode.zh, mode.en, ...mode.aliases]) {
    if (typeof name2 !== "string" || !name2.trim()) throw new Error("Invalid modality alias");
    const key3 = name2.trim().toLowerCase();
    if (aliases.has(key3) && aliases.get(key3) !== mode.id) throw new Error("Ambiguous modality " + key3);
    aliases.set(key3, mode.id);
  }
}
var STANDARD_MODALITIES = Object.freeze(rows.map(({ id, zh, en }) => Object.freeze({ id, zh, en })));
var MODALITY_ALIASES = Object.freeze(Object.fromEntries(aliases));
var FRAME_REQUIREMENTS = Object.freeze(Object.fromEntries(rows.map((mode) => [mode.id, Object.freeze({
  frames: Object.freeze(mode.frames),
  video_required: mode.video_required === true,
  ref_images_required: mode.ref_images_required === true
})])));

// dsh-plugin/src/storyboard/vendor-preflight.mjs
var MODES = STANDARD_MODALITIES.map((mode) => mode.id);
function validateVendorProfile(profile) {
  const errors = [];
  for (const key3 of ["model_id", "channel", "source_url", "verified_at", "duration", "resolutions", "aspect_ratios", "negative", "audio", "references", "mutual_exclusions", "reference_syntax", "param_names", "prompt_template"]) {
    if (profile?.[key3] === void 0 || profile?.[key3] === null) errors.push(`missing ${key3}`);
  }
  if (profile?.source_verified !== true) errors.push("source_url has not been verified against the named channel");
  if (!profile?.prompt_limits || typeof profile.prompt_limits !== "object") errors.push("missing prompt_limits");
  else for (const mode of MODES) if (!Object.hasOwn(profile.prompt_limits, mode) || profile.prompt_limits[mode] === void 0) errors.push(`missing prompt_limits.${mode}`);
  if (!Array.isArray(profile?.modes) || profile.modes.length === 0) errors.push("missing modes");
  for (const key3 of ["duration", "resolution", "aspect_ratio", "prompt"]) {
    const combined = Object.values(profile?.combined_parameters || {}).some((item) => item?.source_keys?.includes(key3));
    if (!profile?.param_names?.[key3] && !combined) errors.push(`missing param_names.${key3}`);
  }
  if (profile?.negative?.supported === true && !profile?.param_names?.negative_prompt) errors.push("negative_prompt is supported but param_names.negative_prompt is missing");
  for (const [kind, rule] of Object.entries(profile?.references || {})) {
    if (Number(rule?.max_count ?? 0) > 0 && !profile?.param_names?.[`reference_${kind}`]) errors.push(`missing param_names.reference_${kind}`);
  }
  if (profile?.max_actions_kind !== "heuristic") errors.push("max_actions must be identified as a heuristic");
  return errors;
}
function mapVendorRequest(profile, values = {}) {
  const params = profile?.param_names || {};
  const result = {};
  for (const key3 of ["duration", "resolution", "aspect_ratio", "prompt", "negative_prompt", "seed", "task_type", "prompt_extend", "cfg_scale", "fps", "ingredients_mode", "generate_audio", "reference_images", "reference_videos", "reference_audios", "first_frame_image", "last_frame_image", "multi_prompt"]) {
    const source = key3 === "duration" ? "duration_sec" : key3;
    const target = params[key3];
    if (target && (!Array.isArray(values[source]) || values[source].length) && values[source] !== void 0 && !(typeof values[source] === "string" && !values[source].trim())) result[target] = values[source];
  }
  for (const [target, definition] of Object.entries(profile?.combined_parameters || {})) {
    if (target === "size" && definition?.format === "resolution_aspect") {
      const sizes = definition.values || {};
      const key3 = `${values.aspect_ratio}|${values.resolution}`;
      if (sizes[key3]) result[target] = sizes[key3];
    }
  }
  if (profile.adapter_format === "dashscope_video") {
    const { prompt, negative_prompt, first_frame_image, last_frame_image, aspect_ratio, ...parameters } = result;
    const input = { prompt };
    if (negative_prompt) input.negative_prompt = negative_prompt;
    if (first_frame_image) input.media = [{ type: "first_frame", url: first_frame_image }];
    if (last_frame_image) (input.media ??= []).push({ type: "last_frame", url: last_frame_image });
    return { input, parameters: { ...parameters, ratio: aspect_ratio } };
  }
  return result;
}

// dsh-plugin/src/storyboard/vendor-capabilities.mjs
import { createHash as createHash2 } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
var samples = JSON.parse('{"happywan@replicate":{"t2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","generate_audio":false},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","generate_audio":false}},"i2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","first_frame_image":"first.png","generate_audio":false},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","first_frame_image":"first.png","generate_audio":false}},"ref_video":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","reference_images":["identity.png"],"generate_audio":false,"reference_audios":["audio.wav"],"reference_videos":["video.mp4"]},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","reference_images":["identity.png"],"generate_audio":false,"reference_audios":["audio.wav"],"reference_videos":["video.mp4"]}},"start_end":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","first_frame_image":"first.png","last_frame_image":"last.png","generate_audio":false},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"480p","prompt":"A hand opens a door.","first_frame_image":"first.png","last_frame_image":"last.png","generate_audio":false}}},"wan27@aliyun-bailian":{"t2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720P","prompt":"A hand opens a door."},"expected":{"input":{"prompt":"A hand opens a door."},"parameters":{"duration":4,"resolution":"720P","ratio":"9:16"}}},"i2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720P","prompt":"A hand opens a door.","first_frame_image":"first.png"},"expected":{"input":{"prompt":"A hand opens a door.","media":[{"type":"first_frame","url":"first.png"}]},"parameters":{"duration":4,"resolution":"720P","ratio":"9:16"}}},"start_end":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720P","prompt":"A hand opens a door.","first_frame_image":"first.png","last_frame_image":"last.png"},"expected":{"input":{"prompt":"A hand opens a door.","media":[{"type":"first_frame","url":"first.png"},{"type":"last_frame","url":"last.png"}]},"parameters":{"duration":4,"resolution":"720P","ratio":"9:16"}}}},"kling30@fal":{"t2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door."},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door."}},"i2v":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door.","first_frame_image":"first.png"},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door.","first_frame_image":"first.png"}},"multi_ref":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door.","reference_images":["identity.png"]},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"720p","prompt":"A hand opens a door.","reference_images":["identity.png"]}},"multi_shot":{"input":{"duration_sec":4,"aspect_ratio":"9:16","resolution":"720p","multi_prompt":[{"prompt":"A hand opens a door.","duration_sec":4}]},"expected":{"duration":4,"aspect_ratio":"9:16","resolution":"720p","multi_prompt":[{"prompt":"A hand opens a door.","duration_sec":4}]}}},"pixverse-v7@wavespeed":{"t2v":{"input":{"duration_sec":4,"aspect_ratio":"16:9","resolution":"720p","prompt":"A hand opens a door."},"expected":{"duration":4,"resolution":"720p","aspect_ratio":"16:9","prompt":"A hand opens a door."}},"i2v":{"input":{"duration_sec":4,"aspect_ratio":"16:9","resolution":"720p","prompt":"A hand opens a door.","first_frame_image":"first.png"},"expected":{"duration":4,"resolution":"720p","aspect_ratio":"16:9","prompt":"A hand opens a door.","image":"first.png"}},"multi_ref":{"input":{"duration_sec":4,"aspect_ratio":"16:9","resolution":"720p","prompt":"@mia opens the door.","reference_images":["identity.png"],"generate_audio":false,"seed":7},"expected":{"duration":4,"resolution":"720p","aspect_ratio":"16:9","prompt":"@mia opens the door.","images":["identity.png"],"generate_audio_switch":false,"seed":7}}}}');
var MODE_IDS = STANDARD_MODALITIES.map((item) => item.id);
var REQUIRED_PROFILE_FIELDS = ["schema_version", "model_id", "channel", "source_url", "verified_at", "source_verified", "modes", "prompt_limits", "duration", "resolutions", "aspect_ratios", "max_actions", "max_reference_images", "supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot", "param_names", "references", "mutual_exclusions", "reference_syntax", "prompt_template", "audio"];
var shippedCatalog = JSON.parse('{"version":2,"axis":"E","role":"厂商语法适配器：决定语言、语序、字数软上限、时间轴切片写法与负面词字段。","profiles":[{"id":"happywan@replicate","model_id":"alibaba/happywan","channel":"replicate","source_url":"https://replicate.com/alibaba/happywan/api/schema","verified_at":"2026-12-12","lang":"zh","aliases":["happywan"],"modes":["t2v","i2v","ref_video","start_end"],"prompt_limits":{"t2v":25000,"i2v":25000,"v2v":null,"ref_video":25000,"start_end":25000,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"min":2,"max":45,"special_values":[-1],"special_modes":["t2v","i2v","ref_video","start_end"]},"resolutions":["480p","720p","1080p"],"aspect_ratios":["adaptive","21:9","16:9","4:3","1:1","3:4","9:16"],"max_duration_sec":45,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":50,"supports_audio":true,"supports_start_end":true,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":50,"formats":["jpg","jpeg","png","webp","bmp","gif","tif","tiff","heic"]},"videos":{"max_count":10,"max_total_sec":45,"min_duration_sec":2,"max_duration_sec":45,"formats":["mp4","mov"]},"audios":{"max_count":10,"max_total_sec":45,"formats":["wav","mp3"]}},"mutual_exclusions":[["boundary_frames","reference_images"],["boundary_frames","reference_videos"],["boundary_frames","reference_audios"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","task_type":"task_type","generate_audio":"generate_audio"},"schema_version":2,"zh":"HappyWan","en":"HappyWan","order":"按动作顺序写主体变化、镜头运动与场景光线。","timeline":"required","audio":{"native":true,"dialogue":true,"reference_audio":true},"reference_syntax":"Image 1 / Video 1 / Audio 1","prompt_template":"timeline","source_verified":true,"adapter_contract":{"model_id":"alibaba/happywan","channel":"replicate","verified_modes":["t2v","i2v","ref_video","start_end"],"evidence_url":"https://replicate.com/alibaba/happywan/api/schema","verified_at":"2026-12-12","evidence_kind":"offline_request_snapshot","sample_request_hash":"cce64d121680ad2a739472b85a857a618f8e55628be2a1f254b71900e007d5e5"}},{"id":"wan27@aliyun-bailian","model_id":"wan2.7","channel":"aliyun-bailian","source_url":"https://help.aliyun.com/zh/model-studio/text-to-video-api-reference","verified_at":"2026-12-11","lang":"zh","aliases":["wan"],"modes":["t2v","i2v","start_end"],"prompt_limits":{"t2v":5000,"i2v":5000,"v2v":null,"ref_video":null,"start_end":5000,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[2,3,4,5,6,7,8,9,10,11,12,13,14,15]},"resolutions":["720P","1080P"],"aspect_ratios":["16:9","9:16","1:1","4:3","3:4"],"max_duration_sec":15,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":4,"supports_audio":true,"supports_start_end":true,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":true,"field":"negative_prompt","max_chars":500,"default":"低清, 变形, 畸形手, 文字, 台标, 噪点, 画面发灰"},"references":{"images":{"max_count":4,"formats":["jpg","jpeg","png","webp"]},"videos":{"max_count":1,"max_total_sec":15,"formats":["mp4","mov"]}},"mutual_exclusions":[["reference_images","first_frame_image"],["reference_images","last_frame_image"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":"negative_prompt","reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","prompt_extend":"prompt_extend","fps":"fps"},"schema_version":2,"zh":"通义万相 Wan 2.7","en":"Wan 2.7","order":"精确分镜使用结构化时间轴，prompt_extend关闭。","timeline":"required","audio":{"native":true,"dialogue":true,"reference_audio":false},"reference_syntax":"Image 1","prompt_template":"timeline","source_verified":true,"adapter_contract":{"model_id":"wan2.7","channel":"aliyun-bailian","verified_modes":["t2v","i2v","start_end"],"evidence_url":"https://help.aliyun.com/zh/model-studio/text-to-video-api-reference","verified_at":"2026-12-11","evidence_kind":"offline_request_snapshot","sample_request_hash":"1da6c163ba89495dc4dcfd7df7a95d6f7f048fdf48b1391684346aac3a412ab7"},"adapter_format":"dashscope_video","mode_models":{"t2v":"wan2.7-t2v","i2v":"wan2.7-i2v","start_end":"wan2.7-i2v"}},{"id":"minimax-h3@api","model_id":"MiniMax-H3","channel":"minimax-api","source_url":"https://platform.minimax.io/docs/guides/video-generation.md","verified_at":"2026-12-15","lang":"zh","aliases":["minimax-h3"],"modes":["t2v","i2v","ref_video","start_end"],"prompt_limits":{"t2v":7000,"i2v":7000,"v2v":null,"ref_video":7000,"start_end":7000,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[4,5,6,7,8,9,10,11,12,13,14,15]},"resolutions":["768p","2K"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":15,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":9,"supports_audio":true,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":9,"formats":["jpg","jpeg","png","webp"],"max_mb":30,"min_edge":256,"max_edge":5760,"min_aspect_ratio":0.4,"max_aspect_ratio":2.5},"videos":{"max_count":3,"min_duration_sec":2,"max_duration_sec":15,"max_total_sec":15,"formats":["mp4","mov"]},"audios":{"max_count":3,"min_duration_sec":2,"max_duration_sec":15,"max_total_sec":15,"formats":["wav","mp3"]}},"mutual_exclusions":[["boundary_frames","reference_images"],["boundary_frames","reference_videos"],["boundary_frames","reference_audios"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_image_urls","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"MiniMax H3","en":"MiniMax H3","order":"按六段式输出主体、摘要、保持项、细节、环境音与配乐。","timeline":"none","audio":{"native":true,"dialogue":true,"reference_audio":true},"reference_syntax":"<Subject N> / <Picture N> / <Video N> / <Audio N>","prompt_template":"h3_six_section","source_verified":true,"evidence_type":"official_documentation","deployment_mode":"online_api","requirements":[{"requires_any":["reference_images","reference_videos"],"when":{"reference_audios_nonempty":true},"message":"reference_audios requires reference_images or reference_videos"}],"max_total_inputs":12},{"id":"seedance20@vercel-gateway","model_id":"seedance-2.0","channel":"vercel-ai-gateway","source_url":"https://vercel.com/ai-gateway/models/bytedance/seedance-2.0","verified_at":"2026-12-15","lang":"zh","aliases":["seedance"],"modes":["t2v","i2v","ref_video","start_end","multi_ref"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"min":4,"max":15,"special_values":["auto"],"special_modes":["t2v","i2v","ref_video","start_end","multi_ref"]},"resolutions":["480p","720p","1080p"],"aspect_ratios":["adaptive","21:9","16:9","4:3","1:1","3:4","9:16"],"max_duration_sec":15,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":9,"supports_audio":true,"supports_start_end":true,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":9},"videos":{"max_count":3,"max_total_sec":15},"audios":{"max_count":3,"max_total_sec":15}},"mutual_exclusions":[["boundary_frames","reference_images"],["reference_audios","reference_videos"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_image_urls","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"Seedance 2.0","en":"Seedance 2.0","order":"按参考清单说明每项素材用途、动作、运镜与声音。","timeline":"required","audio":{"native":true,"dialogue":true,"reference_audio":true},"reference_syntax":"[Image 1] / [Video 1]","prompt_template":"reference_list","source_verified":true,"requirements":[{"requires_any":["reference_images","reference_videos"],"when":{"reference_audios_nonempty":true},"message":"reference_audios cannot be submitted without reference_images or reference_videos"}],"reference_label_template":"[Image {n}]","prompt_limit_note":"当前渠道未核实字符硬上限；不套用其他渠道或旧型号限制。"},{"id":"kling30@fal","model_id":"kling-video-v3","channel":"fal","source_url":"https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video/api","verified_at":"2026-12-11","lang":"zh","aliases":["kling"],"modes":["t2v","i2v","multi_ref","multi_shot"],"prompt_limits":{"t2v":2500,"i2v":2500,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":2500,"multi_shot":2500},"prompt_counting":"characters","duration":{"enum":[3,4,5,6,7,8,9,10,11,12,13,14,15]},"resolutions":["720p","1080p"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":15,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":3,"supports_audio":true,"supports_start_end":true,"supports_timeline":true,"supports_multi_shot":true,"negative":{"supported":true,"field":"negative_prompt","max_chars":2500,"default":"塑料感, 变形, 面部崩坏, 文字, 水印, 过曝, 拖影"},"references":{"images":{"max_count":3}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":"negative_prompt","reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","cfg_scale":"cfg_scale","multi_prompt":"multi_prompt"},"schema_version":2,"zh":"Kling 3.0","en":"Kling 3.0","order":"多镜头按multi_prompt数组逐段映射并保持总时长。","timeline":"required","audio":{"native":true,"dialogue":true,"reference_audio":false},"reference_syntax":"@Element1","prompt_template":"multi_prompt","source_verified":true,"adapter_contract":{"model_id":"kling-video-v3","channel":"fal","verified_modes":["t2v","i2v","multi_ref","multi_shot"],"evidence_url":"https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video/api","verified_at":"2026-12-11","evidence_kind":"offline_request_snapshot","sample_request_hash":"7677883b74f4aff73956e1a430997337934d96c2df8dec89273fba70924a1acf"},"reference_label_template":"@Element{n}"},{"id":"veo31@gateway","model_id":"veo-3.1-generate-001","channel":"vercel-ai-gateway","source_url":"https://vercel.com/ai-gateway/models/google/veo-3.1-generate-001","verified_at":"2026-12-11","lang":"en","aliases":["veo"],"modes":["t2v","i2v","start_end","multi_ref"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"tokens","duration":{"enum":[4,6,8]},"resolutions":["720p","1080p","4K"],"aspect_ratios":["16:9","9:16"],"max_duration_sec":8,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":3,"supports_audio":true,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":false,"negative":{"supported":true,"field":"negativePrompt","max_chars":2500,"default":"distorted face, extra limbs, text, subtitles, logo, motion blur artifacts, overexposed"},"references":{"images":{"max_count":3},"videos":{"max_count":0}},"mutual_exclusions":[["boundary_frames","reference_images"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":"negativePrompt","reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"Veo 3.1","en":"Veo 3.1","order":"自然语言动作、引号对白与单独negativePrompt字段。","timeline":"none","audio":{"native":true,"dialogue":true,"reference_audio":false},"reference_syntax":"no numbered reference syntax","prompt_template":"prose","source_verified":true,"conditional_rules":[{"when":{"resolution_in":["1080p","4K"]},"equals":{"duration_sec":8},"message":"1080p/4K requires duration_sec=8"},{"when":{"reference_images_nonempty":true},"equals":{"duration_sec":8},"message":"reference images require duration_sec=8 for this profile"}],"prompt_limit_note":"当前渠道计量与上限未核实；不以字符估算官方 token。"},{"id":"sora2@openai","model_id":"sora-2","channel":"openai-api","source_url":"https://developers.openai.com/api/reference/typescript/resources/videos/methods/extend","verified_at":"2026-12-11","lang":"en","aliases":["sora"],"modes":["t2v","i2v","start_end","multi_shot"],"prompt_limits":{"t2v":32000,"i2v":32000,"v2v":null,"ref_video":null,"start_end":32000,"multi_ref":null,"multi_shot":32000},"prompt_counting":"characters","duration":{"enum":[4,8,12,16,20]},"resolutions":["720p"],"aspect_ratios":["16:9","9:16"],"max_duration_sec":20,"max_actions":3,"max_actions_kind":"heuristic","max_reference_images":1,"supports_audio":true,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":true,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":1,"formats":["jpg","jpeg","png","webp"]}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":null,"aspect_ratio":null,"prompt":"prompt","negative_prompt":null,"reference_images":"input_reference","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"Sora 2","en":"Sora 2","order":"分开摄影、动作、对白；参数只写请求字段。","timeline":"none","audio":{"native":true,"dialogue":true,"reference_audio":false},"reference_syntax":"no numbered reference syntax","prompt_template":"sora_cinematics","source_verified":true,"combined_parameters":{"size":{"source_keys":["aspect_ratio","resolution"],"format":"resolution_aspect","values":{"16:9|720p":"1280x720","9:16|720p":"720x1280"}}}},{"id":"runway45@magnific","model_id":"gen4.5","channel":"magnific-api","source_url":"https://docs.magnific.com/api-reference/video/runway-gen-4-5/overview","verified_at":"2026-12-15","lang":"en","aliases":["runway"],"modes":["t2v","i2v"],"prompt_limits":{"t2v":2000,"i2v":2000,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[2,3,4,5,6,7,8,9,10]},"resolutions":["1280:720","720:1280","1104:832","832:1104","960:960","1584:672"],"aspect_ratios":["1280:720","720:1280"],"max_duration_sec":10,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":1,"supports_audio":false,"supports_start_end":false,"supports_timeline":false,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":1}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"ratio","prompt":"promptText","negative_prompt":null,"reference_images":"promptImage","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","seed":"seed"},"schema_version":2,"zh":"Runway Gen-4.5","en":"Runway Gen-4.5","order":"图生只描述主体与镜头运动，不重复静态图像内容。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"first frame image","prompt_template":"runway_motion_only","source_verified":true,"evidence_type":"channel_documentation"},{"id":"luma-ray32@agents","model_id":"ray-3.2","channel":"luma-agents","source_url":"https://aidtoolstack.com/blog/luma-dream-machine-api-video","verified_at":"2026-12-11","lang":"en","aliases":["luma"],"modes":["t2v","i2v","start_end","multi_ref"],"prompt_limits":{"t2v":6000,"i2v":6000,"v2v":null,"ref_video":null,"start_end":6000,"multi_ref":6000,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[5,10]},"resolutions":["360p","540p","720p","1080p"],"aspect_ratios":["9:16","16:9","1:1","4:3","3:4","21:9"],"max_duration_sec":10,"max_actions":1,"max_actions_kind":"heuristic","max_reference_images":64,"supports_audio":false,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":64}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"Luma Ray 3.2","en":"Luma Ray 3.2","order":"短句表达连续动作与运镜，首尾帧按帧参数传入。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"keyframes indexes","prompt_template":"keyframe","source_verified":false,"conditional_rules":[{"when":{"mode_in":["start_end","multi_ref"]},"equals":{"duration_sec":5},"message":"start/end frames and keyframes are limited to 5 seconds"}]},{"id":"pika22-t2v@scenario","model_id":"pika-2.2","channel":"scenario-api","source_url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika","verified_at":"2026-12-11","lang":"zh","aliases":[],"modes":["t2v"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[5,10]},"resolutions":["720p","1080p"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":10,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":0,"supports_audio":false,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":true,"negative":{"supported":false,"field":null,"max_chars":null},"references":{},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","multi_prompt":null},"schema_version":2,"zh":"Pika 2.2","en":"Pika 2.2","order":"依据子模型区分文本、单图、场景多参考与关键帧。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"ingredient image order","prompt_template":"standard","source_verified":false},{"id":"pika22-i2v@scenario","model_id":"pika-2.2","channel":"scenario-api","source_url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika","verified_at":"2026-12-11","lang":"zh","aliases":[],"modes":["i2v"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[5,10]},"resolutions":["720p","1080p"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":10,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":1,"supports_audio":false,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":true,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":1,"formats":["jpg","jpeg","png","webp"]}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","multi_prompt":null},"schema_version":2,"zh":"Pika 2.2","en":"Pika 2.2","order":"依据子模型区分文本、单图、场景多参考与关键帧。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"ingredient image order","prompt_template":"keyframe","source_verified":false},{"id":"pika22-scenes@scenario","model_id":"pika-2.2","channel":"scenario-api","source_url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika","verified_at":"2026-12-11","lang":"zh","aliases":[],"modes":["multi_ref"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"enum":[5,10]},"resolutions":["720p","1080p"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":10,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":10,"supports_audio":false,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":true,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":10,"formats":["jpg","jpeg","png","webp"]}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","multi_prompt":null},"schema_version":2,"zh":"Pika 2.2","en":"Pika 2.2","order":"依据子模型区分文本、单图、场景多参考与关键帧。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"ingredient image order","prompt_template":"ingredient","source_verified":false,"requirements":[{"equals":{"ingredients_mode":"precise"},"message":"Scenes requires ingredients_mode=precise"}]},{"id":"pika22-frames@scenario","model_id":"pika-2.2","channel":"scenario-api","source_url":"https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika","verified_at":"2026-12-11","lang":"zh","aliases":[],"modes":["multi_shot"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"min":5,"max":25},"resolutions":["720p","1080p"],"aspect_ratios":["16:9","9:16","1:1"],"max_duration_sec":10,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":5,"supports_audio":false,"supports_start_end":true,"supports_timeline":false,"supports_multi_shot":true,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"min_count":2,"max_count":5,"formats":["jpg","jpeg","png","webp"]}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_images","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image","multi_prompt":"multi_prompt"},"schema_version":2,"zh":"Pika 2.2","en":"Pika 2.2","order":"依据子模型区分文本、单图、场景多参考与关键帧。","timeline":"none","audio":{"native":false,"dialogue":false,"reference_audio":false},"reference_syntax":"ingredient image order","prompt_template":"multi_prompt","source_verified":false,"exact_counts":[]},{"id":"pixverse-v7@wavespeed","model_id":"pixverse-v7","channel":"wavespeed","source_url":"https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video","verified_at":"2026-12-15","evidence_type":"channel_documentation","lang":"zh","aliases":["pixverse","pixverse-v7","pixverse7"],"modes":["t2v","i2v","multi_ref"],"prompt_limits":{"t2v":20000,"i2v":20000,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":20000,"multi_shot":null},"prompt_counting":"characters","duration":{"min":3,"max":60},"resolutions":["480p","720p","1080p","2k"],"aspect_ratios":["auto","16:9","4:3","1:1","3:4","9:16","2:3","3:2","21:9"],"max_duration_sec":60,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":30,"supports_audio":true,"supports_start_end":false,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":30,"formats":["jpg","jpeg","png","webp"],"max_mb":20},"videos":{"max_count":5,"min_duration_sec":3,"max_duration_sec":30,"max_total_sec":30,"formats":["mp4","mov"],"max_mb":50},"audios":{"max_count":5,"min_duration_sec":3,"max_duration_sec":30,"max_total_sec":30,"formats":["mp3","wav"],"max_mb":15}},"mutual_exclusions":[],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"images","reference_videos":"videos","reference_audios":"audios","first_frame_image":"image","last_frame_image":null,"seed":"seed","generate_audio":"generate_audio_switch","multi_prompt":null},"schema_version":2,"zh":"PixVerse V7","en":"PixVerse V7","order":"按时间提示（[2s-4s]）写动作、运镜、对白与音效；参考物用 @name / @video1 / @audio1。","timeline":"required","timeline_style":"bracket","audio":{"native":true,"dialogue":true,"reference_audio":true},"reference_syntax":"@name / @video1 / @audio1","prompt_template":"timeline","source_verified":true,"adapter_contract":{"model_id":"pixverse-v7","channel":"wavespeed","verified_modes":["t2v","i2v","multi_ref"],"evidence_url":"https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video","verified_at":"2026-12-15","evidence_kind":"offline_request_snapshot","sample_request_hash":"db600c084619e07cddfcc8478ff12f8c365fed1942b8e47e9a7a392c5a33352c"},"documentation_urls":["https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video","https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/image-to-video","https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/reference-to-video"]},{"id":"seedance25@vercel-gateway","model_id":"seedance-2.5","channel":"vercel-ai-gateway","source_url":"https://vercel.com/ai-gateway/models/bytedance/seedance-2.5","verified_at":"2026-12-15","lang":"zh","aliases":["seedance-2.5","seedance25","seedance2.5"],"modes":["t2v","i2v","ref_video","start_end","multi_ref"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"characters","duration":{"min":4,"max":30},"resolutions":["480p","720p","1080p"],"aspect_ratios":["adaptive","21:9","16:9","4:3","1:1","3:4","9:16"],"max_duration_sec":30,"max_actions":2,"max_actions_kind":"heuristic","max_reference_images":30,"supports_audio":true,"supports_start_end":true,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":30,"formats":["jpeg","png","webp","bmp","tiff","gif","heic","heif"],"max_mb":30},"videos":{"max_count":10,"min_duration_sec":2,"max_duration_sec":30,"formats":["mp4","mov"],"max_mb":200},"audios":{"min_duration_sec":2,"max_duration_sec":30,"formats":["mp3","wav"],"max_mb":15}},"mutual_exclusions":[["boundary_frames","reference_images"],["reference_audios","reference_videos"]],"param_names":{"duration":"duration","resolution":"resolution","aspect_ratio":"aspect_ratio","prompt":"prompt","negative_prompt":null,"reference_images":"reference_image_urls","reference_videos":"reference_videos","reference_audios":"reference_audios","first_frame_image":"first_frame_image","last_frame_image":"last_frame_image"},"schema_version":2,"zh":"Seedance 2.5","en":"Seedance 2.5","order":"按参考清单说明每项素材用途、动作、运镜与声音。","timeline":"required","audio":{"native":true,"dialogue":true,"reference_audio":true},"reference_syntax":"[Image 1] / [Video 1]","prompt_template":"reference_list","source_verified":true,"requirements":[{"requires_any":["reference_images","reference_videos"],"when":{"reference_audios_nonempty":true},"message":"reference_audios cannot be submitted without reference_images or reference_videos"}],"reference_label_template":"[Image {n}]","prompt_limit_note":"当前渠道未核实字符硬上限；不套用其他渠道或旧型号限制。","max_total_inputs":50},{"id":"kling45-preview@kling","model_id":"kling-4.5-preview","channel":"kling-web","zh":"可灵 Kling 4.5 Preview","en":"Kling 4.5 Preview","aliases":["kling45","kling-4.5-preview","kling45-preview","Kling 4.5 Preview","可灵4.5"],"source_url":"https://kling.ai/blog/kling45preview-is-now-live-subscribers-get-early-access","verified_at":"2026-12-15","source_verified":true,"evidence_type":"official_documentation","schema_version":2,"lang":"zh","modes":["t2v","i2v"],"prompt_limits":{"t2v":16000,"i2v":16000,"v2v":null,"ref_video":null,"start_end":null,"multi_ref":null,"multi_shot":null},"prompt_counting":"tokens","duration":{"min":3,"max":45},"resolutions":["480p","1080p"],"aspect_ratios":["16:9","9:16"],"max_duration_sec":45,"max_actions":3,"max_actions_kind":"heuristic","max_reference_images":1,"supports_audio":true,"supports_start_end":false,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":1}},"mutual_exclusions":[],"param_names":{},"audio":{"native":true,"dialogue":true,"reference_audio":false},"prompt_template":"timeline","timeline":"required","reference_syntax":"图生使用起始图；无元素编号","order":"长片段按时间顺序组织铺垫、动作、回应与落点，明确运镜触发、角色停顿和同步环境声。","prompt_limit_note":"预览版官方标注 16000 tokens；本地不模拟精确 token 数。时间轴为工作室创作约定。"},{"id":"happyoyster15@web","model_id":"happyoyster15-directing-prompt-only","channel":"happyoyster-web","zh":"HappyOyster 1.5 快乐生蚝 · 实时导演（仅提示词）","en":"HappyOyster 1.5 Directing (prompt only)","aliases":["happyoyster15","HappyOyster1.5","HappyOyster 1.5","happyoyster1.5","快乐生蚝1.5"],"source_url":"https://help.aliyun.com/zh/model-studio/happyoyster-guide","verified_at":"2026-12-16","source_verified":false,"schema_version":2,"lang":"zh","modes":["multi_ref"],"prompt_limits":{"t2v":null,"i2v":null,"v2v":null,"ref_video":null,"multi_ref":null,"start_end":null,"multi_shot":null},"prompt_counting":"characters","duration":{"min":1,"max":180},"max_duration_sec":180,"resolutions":["720p"],"aspect_ratios":["16:9"],"max_actions":5,"max_actions_kind":"heuristic","max_reference_images":4,"supports_audio":true,"supports_start_end":false,"supports_timeline":true,"supports_multi_shot":false,"negative":{"supported":false,"field":null,"max_chars":null},"references":{"images":{"max_count":4}},"mutual_exclusions":[],"param_names":{},"audio":{"native":true,"dialogue":true,"reference_audio":false},"prompt_template":"directing","timeline":"optional","reference_syntax":"按角色和物品名称关联网页已上传图片，不假定 API 编号语法。","order":"世界观、人物、风格、场景、完整脚本、负面清单。实时干预一次只写一个可观察动作。","prompt_limit_note":"参考系列 Directing 指南；1–180 秒、4 张参考图是工作室编排范围，不是已核实的 1.5 接口限制。仅网页创作稿。"}]}');
function loadVendorCatalog() {
  return structuredClone(shippedCatalog);
}
function validateProfiles(catalog2) {
  const profiles = Array.isArray(catalog2?.profiles) ? catalog2.profiles : [];
  if (!profiles.length) throw new Error("vendors.json is missing model/channel profiles");
  const seen = /* @__PURE__ */ new Set();
  for (const profile of profiles) {
    if (!profile?.id || seen.has(profile.id)) throw new Error(`vendors.json has missing or duplicate profile id: ${profile?.id || ""}`);
    seen.add(profile.id);
    if (profile.schema_version !== 2) throw new Error(`vendors.json ${profile.id} has unsupported schema_version`);
    for (const field of REQUIRED_PROFILE_FIELDS) if (profile[field] === void 0 || profile[field] === null) throw new Error(`vendors.json ${profile.id} missing ${field}`);
    for (const mode of MODE_IDS) if (!Object.hasOwn(profile.prompt_limits, mode)) throw new Error(`vendors.json ${profile.id} missing prompt_limits.${mode}`);
    for (const mode of profile.modes) {
      if (!MODE_IDS.includes(mode)) throw new Error(`vendors.json ${profile.id} has unregistered modality ${mode}`);
      const limit = profile.prompt_limits[mode];
      if (limit !== null && (!Number.isFinite(Number(limit)) || Number(limit) <= 0)) throw new Error(`vendors.json ${profile.id} has invalid prompt_limits.${mode}`);
    }
    if (profile.adapter_contract !== void 0) {
      const registered = profile.adapter_contract?.verified_modes;
      if (!Array.isArray(registered) || registered.some((mode) => !profile.modes.includes(mode)) || new Set(registered).size !== registered.length) throw new Error(`vendors.json ${profile.id} has invalid adapter_contract.verified_modes`);
    }
    if (!/^https?:\/\//.test(String(profile.source_url)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(profile.verified_at))) throw new Error(`vendors.json ${profile.id} has invalid source_url/verified_at`);
    for (const flag of ["supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot"]) if (typeof profile[flag] !== "boolean") throw new Error(`vendors.json ${profile.id} missing ${flag}`);
  }
  return profiles;
}
function adapterChecks(profile) {
  const contract = profile?.adapter_contract || {};
  const fixture = samples[profile.id];
  const digest = fixture && createHash2("sha256").update(JSON.stringify(fixture)).digest("hex");
  const validEvidence = fixture && digest === contract.sample_request_hash && contract.evidence_url === profile.source_url && /^https:\/\//.test(contract.evidence_url) && contract.verified_at === profile.verified_at && /^\d{4}-\d{2}-\d{2}$/.test(contract.verified_at);
  const matches = contract.model_id === profile.model_id && contract.channel === profile.channel;
  const checks = {};
  for (const mode of profile.modes || []) {
    const example = fixture?.[mode];
    let adapter = "pending";
    if (validEvidence && example && contract.verified_modes?.includes(mode)) {
      const actual = mapVendorRequest(profile, { ...example.input, mode });
      adapter = matches && !validateVendorProfile(profile).length && isDeepStrictEqual(actual, example.expected) ? "passed" : "failed";
    }
    checks[mode] = {
      adapter,
      limit: profile.prompt_limits?.[mode],
      counting: profile.prompt_counting,
      evidence_url: contract.evidence_url || null,
      verified_at: contract.verified_at || null,
      sample_request_hash: contract.sample_request_hash || null,
      evidence_kind: "offline_request_snapshot"
    };
  }
  return checks;
}
function promptReadiness(profile) {
  const reasons = [];
  if (profile.source_verified !== true) reasons.push("unverified");
  if (vendorEvidence(profile).documentation === "inferred") reasons.push("inferred");
  if (!String(profile.prompt_template || "").trim()) reasons.push("missing_template");
  if (!profile.modes?.length || !profile.modes.every((mode) => Number.isFinite(profile.prompt_limits?.[mode]) && profile.prompt_limits[mode] > 0)) reasons.push("pending_limits");
  if (profile.prompt_counting === "tokens") reasons.push("pending_tokenizer");
  else if (!["characters", "words"].includes(profile.prompt_counting)) reasons.push("unknown_measure");
  return reasons;
}
function computeDeliverability(profile = {}) {
  const reasons = promptReadiness(profile);
  const checks = adapterChecks(profile);
  if (!profile.modes?.every((mode) => checks[mode].adapter === "passed")) reasons.push("pending_adapter");
  return { deliverable: !reasons.length, status_badge: reasons[0] || "deliverable", pending_reasons: reasons };
}
function modelCapability(profile, catalog2 = loadVendorCatalog()) {
  const id = String(profile?.id || profile?.profile_id || "");
  const existing = validateProfiles(catalog2).find((item) => item.id === id || item.aliases?.includes(id));
  const source = existing ? { ...existing, ...profile || {} } : profile || {};
  const modes = Array.isArray(source.modes) ? source.modes : [];
  const reasons = promptReadiness(source);
  const textReady = reasons.length === 0;
  const adapter = adapterChecks(source);
  const requestReady = textReady && modes.every((mode) => adapter[mode]?.adapter === "passed");
  const provider = source.provider_verification || {};
  const generation = source.generation_verification || {};
  const providerAccepted = textReady && provider.status === "accepted" && Boolean(provider.verified_at && provider.evidence_url);
  const generationValidated = textReady && generation.status === "validated" && Number(generation.sample_count) > 0 && Boolean(generation.verified_at && generation.evidence_url && generation.quality_standard);
  const level = generationValidated ? "L4" : providerAccepted ? "L3" : requestReady ? "L2" : textReady ? "L1" : "L0";
  const labels = {
    L0: "Profile Only",
    L1: "Prompt Ready",
    L2: "Adapter Verified",
    L3: "Provider Accepted",
    L4: "Generation Validated"
  };
  const deliverables = {
    L0: ["profile"],
    L1: ["prompt_text"],
    L2: ["prompt_text", "api_request_package"],
    L3: ["prompt_text", "api_request_package", "provider_accepted_request"],
    L4: ["prompt_text", "api_request_package", "provider_accepted_request", "generation_evidence"]
  };
  const promptGuidanceReady = Boolean(String(source.prompt_template || "").trim()) && (source.lang === "zh" || source.lang === "en");
  const levelDeliverables = [...deliverables[level]];
  if (promptGuidanceReady && !levelDeliverables.includes("prompt_text")) levelDeliverables.splice(1, 0, "prompt_text");
  return {
    level,
    label: labels[level],
    pending_reasons: textReady && !requestReady ? ["pending_adapter"] : reasons,
    deliverables: levelDeliverables,
    prompt_guidance_ready: promptGuidanceReady,
    provider_accepted: providerAccepted,
    generation_validated: generationValidated,
    evidence: {
      source_verified: source.source_verified === true,
      prompt_profile_ready: textReady,
      adapter_modes: adapter,
      provider: providerAccepted ? provider : { status: provider.status || "not_run" },
      generation: generationValidated ? generation : { status: generation.status || "not_run" }
    }
  };
}
function vendorCapabilities(catalog2 = loadVendorCatalog()) {
  return validateProfiles(catalog2).map((profile) => ({
    ...profile,
    ...computeDeliverability(profile),
    archived: prompt_guides_default[profile.id]?.archived === true,
    guidance: prompt_guides_default[profile.id] || null,
    capability: modelCapability(profile, catalog2),
    evidence: vendorEvidence(profile),
    verification: {
      version: profile.model_version || profile.model_id,
      profile_revision: profile.verified_at,
      channel: profile.channel,
      source_url: profile.source_url,
      verified_at: profile.verified_at,
      modes: adapterChecks(profile),
      generation_test: "not_run"
    },
    vendor_id: profile.id,
    profile_id: profile.id,
    version: Number(catalog2.version || 2),
    lang: profile.lang,
    limits: profile.prompt_limits,
    supported_modalities: [...profile.modes],
    max_duration_sec: Number(profile.max_duration_sec || profile.duration.max || Math.max(...profile.duration.enum || [0])),
    negative_field: profile.negative?.supported ? profile.negative.field : "",
    negative_text: profile.negative?.supported ? String(profile.negative.default || "") : "",
    unknown: false
  }));
}
var ALLOWED_EVIDENCE_TYPES = Object.freeze([
  "official_documentation",
  "channel_documentation",
  "official_api_sample",
  "manual_verification",
  "generation_test"
]);
function vendorEvidence(profile, { now = /* @__PURE__ */ new Date() } = {}) {
  const source = URL.canParse(profile.source_url) ? new URL(profile.source_url) : null;
  const domain = source?.protocol === "https:" && !source.username && !source.password ? source.hostname : "";
  const official = ["help.aliyun.com", "developers.openai.com", "platform.minimax.io", "minimaxh3.studio"].includes(domain);
  const channel = ["replicate.com", "vercel.com", "fal.ai", "docs.scenario.com", "docs.magnific.com"].includes(domain);
  const explicitType = ALLOWED_EVIDENCE_TYPES.includes(profile.evidence_type) ? profile.evidence_type : "";
  const documentation = explicitType || (official ? "official_documentation" : channel ? "channel_documentation" : "inferred");
  const verifiedAt = String(profile.verified_at || "");
  const maxAgeDays = Number(profile.evidence_max_age_days || 180);
  const verifiedDate = /^\d{4}-\d{2}-\d{2}$/.test(verifiedAt) ? /* @__PURE__ */ new Date(`${verifiedAt}T00:00:00Z`) : null;
  const ageDays = verifiedDate ? Math.floor((now.getTime() - verifiedDate.getTime()) / 864e5) : null;
  const stale = Boolean(
    profile.evidence_expires_at && new Date(profile.evidence_expires_at).getTime() < now.getTime()
  ) || Boolean(ageDays !== null && ageDays > maxAgeDays);
  const deploymentMode = profile.deployment_mode || (/local|self_host|comfyui|ollama/i.test(String(profile.channel || "")) ? "local_model" : "online_api");
  const generationTest = profile.generation_verification?.status || "not_run";
  return {
    source_url: profile.source_url,
    verified_at: verifiedAt,
    channel: profile.channel,
    deployment_mode: deploymentMode,
    evidence_type: documentation,
    documentation,
    evidence_stale: stale,
    evidence_age_days: ageDays,
    channel_verified: (channel || documentation === "channel_documentation") && profile.source_verified === true,
    template: "template_design",
    action_limit: "heuristic",
    generation_test: generationTest
  };
}

// dsh-plugin/src/production/story-acts.mjs
var GATE0_RULES = ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION", "AI_ERA_ANACHRONISM"];
var ACT_KEYS = ["act_1_setup", "act_2_escalation", "act_3_twist", "act_4_climax", "act_5_resolution"];
function validActArray(acts) {
  if (!Array.isArray(acts) || acts.length !== ACT_KEYS.length) return false;
  const numbered = acts.some((a) => a?.act != null);
  return ACT_KEYS.every((_, i) => {
    const row = acts[i], body = row?.body ?? row?.text;
    return typeof body === "string" && !!body.trim() && (!numbered || String(row.act) === String(i + 1));
  });
}
function namedActs(input) {
  if (!validActArray(input?.acts) || ACT_KEYS.some((k) => Object.hasOwn(input, k))) return input;
  return Object.fromEntries(ACT_KEYS.map((k, i) => [k, input.acts[i]?.body ?? input.acts[i]?.text ?? ""]));
}
var panoramaNouns = /全景(?:声(?:家庭影院|影院|影厅|电影院)|式?(?:咖啡[厅馆]|餐厅|观景台|(?:落地|天)?(?:玻璃)?窗|玻璃|阳台|露台|地图|图像))/gu;
var cameraWords = /第\s*\d+\s*场|内景|外景|内\/外|特写|全景|中景|近景|远景(?!规划|目标|展望)|俯拍|仰拍|运镜|[推拉]镜头|摇镜|跟拍/u;
var cameraMove = /镜头[ \t]*(?:(?:缓缓|缓慢|慢慢|徐徐|逐渐|快速|迅速|突然|轻轻|平稳|慢速|匀速)地?[ \t]*)?(?:[向往朝][左右上下前后][ \t]*)?(?:推[至到向近进远]|拉[至到向近远开回]|摇[至到向过]|移[至到向近开]|平移|横移|跟随|跟进|上摇|下摇|左摇|右摇)/u;
var speech = /「[^「」\n]*」|“[^“”\n]*”|『[^『』\n]*』|‘[^‘’\n]*’|"[^"\n]*"/gu;
function hasShotVocabulary(text) {
  const prose = String(text ?? "").replace(speech, "。").replace(panoramaNouns, "。");
  return cameraWords.test(prose) || cameraMove.test(prose);
}
var shotVocabulary = Object.freeze({ test: hasShotVocabulary });
var calendarYear = /(?:^|[^\d.])(?=\d*[1-9])\d{4}\s*年(?!代)/u;
var historicalYear = /(?:公元\s*前?\s*|西元\s*前?\s*|纪元前\s*)[1-9]\d{0,3}\s*年(?!代)/u;
var regnalYear = /(?:建元|元狩|元鼎|元封|太初|建武|永平|建安|黄初|章武|建兴|太康|永和|开皇|大业|武德|贞观|永徽|开元|天宝|大历|元和|会昌|建隆|太平兴国|庆历|熙宁|元丰|元祐|靖康|建炎|绍兴|淳熙|至元|至正|洪武|建文|永乐|洪熙|宣德|正统|景泰|天顺|成化|弘治|正德|嘉靖|隆庆|万历|泰昌|天启|崇祯|顺治|康熙|雍正|乾隆|嘉庆|道光|咸丰|同治|光绪|宣统)\s*(?:元|[1-9]\d?|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])\s*年(?!代)/u;
function preciseYear(era) {
  return calendarYear.test(era) || historicalYear.test(era) || /古代/u.test(era) && (regnalYear.test(era) || /(?:^|[^\d.])[1-9]\d{2}\s*年(?!代)/u.test(era));
}
function shortYearHint(value2) {
  const era = String(value2 ?? "").normalize("NFKC");
  if (!/古代/u.test(era) || preciseYear(era)) return "";
  const year = era.match(/(?:^|[^\d.])([1-9]\d?)\s*年(?!代)/u)?.[1];
  return year ? "若“" + year + "年”指具体年份，请按原文写成“公元" + year + "年”或“公元前" + year + "年”，也可用西元或西元前。若为年号纪年，请保留年号。" : "";
}
function vagueEra(value2) {
  const era = String(value2 ?? "").normalize("NFKC").trim();
  if (!era || /某年|^近世$/u.test(era)) return true;
  if (!/现代|古代|当代/u.test(era)) return false;
  return !preciseYear(era);
}
function storyParts(text) {
  const turns = [], monologueTurns = [];
  const action = String(text ?? "").replace(/「([^」]*)」|“([^”]*)”|『([^』]*)』/gu, (_, spoken2, curly, thought) => {
    const body = (spoken2 ?? curly ?? thought).replace(/\s/gu, "");
    if (body) (thought === void 0 ? turns : monologueTurns).push(body);
    return "";
  }).replace(/\s/gu, "").length;
  return { action, dialogue: turns.join("").length, monologue: monologueTurns.join("").length, turns, monologueTurns };
}

// dsh-plugin/src/production/reading-contract.mjs
var rows2 = (lines) => lines.filter((l) => l.startsWith("|")).map((l) => l.slice(1, -1).split("|").map((v) => v.trim()));
var number3 = (id) => Number(id.slice(1));
function includesUnit(value2, clip) {
  const n = number3(clip.id);
  for (const [, a, b] of value2.matchAll(/U(\d+)(?:\s*[-–—~至]\s*U?(\d+))?/giu))
    if (n >= +a && n <= +(b || a)) return true;
  const time = value2.match(/(\d+):([\d.]+)\s*[-–—~至]\s*(\d+):([\d.]+)/u);
  return !!time && clip.startSec >= 60 * time[1] + Number(time[2]) && clip.endSec <= 60 * time[3] + Number(time[4]);
}
var ids2 = (s) => [...s.matchAll(/(?:CHAR|PROP|SCENE|SC)_\d+(?:_[\p{L}\p{N}_]+)?/gu)].map((m) => canon(m[0]));
function uploadOrder(c) {
  const meta = (c.metadata || "").replace(/[\x60*]/gu, "");
  const text = meta.match(/(?:nativeRef|挂图清单)[：:]([^\n]+)/iu)?.[1] || "";
  return [...text.matchAll(/(?:CHAR|PROP|SCENE|SC|FRAME|ASSET|DETAIL|VAR|LAYOUT)_[\p{L}\p{N}_]+/gu)].map((m) => canon(m[0]));
}
function assets(lines, clips, negative, failures, warnings) {
  const mapping = sceneAliases(lines);
  const actual = clips.filter((c) => !c.postOnly).map((c) => [c, uploadOrder(c)]);
  for (const row of rows2(lines)) {
    const key3 = canon(row[0]), label2 = row.at(-1);
    if (!/^(?:CHAR|SCENE|PROP)_\d+/u.test(key3) || !/\bU\d+/u.test(label2)) continue;
    for (const [, id] of label2.matchAll(/(U\d+)/gu)) if (!clips.some((c) => c.id === id)) failures.push(key3 + " 引用不存在的单元 " + id);
    const diff = actual.filter(([c, slots]) => c.modality === "ref_video" && includesUnit(label2.replace(/（[^）]*(?:仅电话|仅画外|仅声音)[^）]*）/gu, ""), c) !== slots.some((s) => variant(key3) ? variantId(key3) === variantId(s) : base(s) === base(key3)));
    if (diff.length) warnings.push(key3 + " 登记范围与实际挂图不同，请区分出镜和上传 " + diff.map(([c]) => c.id).join("、"));
  }
  if (/按第八章.*顺序上传.*张/u.test(negative) && new Set(actual.map(([, slots]) => slots.join("|"))).size > 1)
    warnings.push("第十一章要求全片统一上传，但各镜挂图数量或顺序不同，请按单元上传");
  let card = "", hasPrompt = false;
  for (const line of lines) {
    if (/^#{3,6} /u.test(line) || /^- @/u.test(line)) {
      card = ids2(line)[0] || "";
      if (hasPrompt && !card && /报告|附录|验收|说明|质检|小结|进度/u.test(line)) failures.push("资产提示词和第九章之间插入了无关内容 " + line.slice(0, 50));
    }
    if (!/中文[：:]|中文生图提示词[：:]/u.test(line)) continue;
    hasPrompt = true;
    const side = line.match(/([左右])侧停靠[^，。]{0,20}大巴/u)?.[1];
    if (card.startsWith("SCENE_") && side) {
      for (const [c, slots] of actual) {
        if (!slots.some((v) => variantId(v) === (mapping.get(card) || variantId(card)))) continue;
        const direction = c.metadata.match(/([左右])侧大巴(?:车)?门/u)?.[1];
        if (direction && side !== direction && !/换机位|反打/u.test(c.metadata))
          warnings.push(c.id + " 车门方位待核，空景在" + side + "侧，本镜在" + direction + "侧，请核对机位");
      }
    }
    if (card.startsWith("SCENE_") && /白底[三四]视图|白底拼图|水平三格/u.test(line) && !/禁止|不要|不得/u.test(line))
      warnings.push(card + " 空景采用多视图，请按机位拆成单幅再上传");
    if (/露出数字|清晰可读的文字/u.test(line) && /任何可读屏幕文字|禁.*(?:文字|数字)|不生成.*(?:字|数字)|无可读/u.test(negative))
      warnings.push(card + " 纸面印字与禁字要求有冲突，请区分纹理和后期叠字");
  }
}
function auditReading({ visible, section, bible, fields: fields4 }, clips, failures, warnings) {
  const profile = vendorCapabilities().find((v) => v.id === fields4.渠道档案);
  const title = visible.find((l) => l.startsWith("# ")) || "";
  const named2 = title.match(/(?:seedance\s*2\.?5|happywan)(?:@[\w-]+)?/iu)?.[0];
  if (named2 && !fields4.渠道档案?.toLowerCase().startsWith(named2.toLowerCase().replace(/[\s.]/gu, "")))
    failures.push("标题渠道 " + named2 + " 与第一章 " + fields4.渠道档案 + " 不一致");
  if (!/^(?:adaptive|[1-9]\d*:[1-9]\d*)$/u.test(fields4.画幅)) failures.push("画幅格式错误 " + fields4.画幅);
  else if (profile?.aspect_ratios?.length && !profile.aspect_ratios.includes(fields4.画幅)) failures.push(profile.id + " 不支持画幅 " + fields4.画幅);
  const beats = rows2(section(3)).filter((r) => r[0] !== "节拍" && !/^:?-+/u.test(r[0]));
  const missing = clips.filter((c) => !beats.some((row) => row[2] && includesUnit(row[1] || "", c)));
  if (missing.length) failures.push("节拍未覆盖 " + missing.map((c) => c.id).join("、"));
  const qc = section(5).join("\n").trim(), summary2 = section(11).join("\n").trim();
  if (!/对白|画内|画外|台词|发声|默片|无声/u.test(qc)) failures.push("第六章缺少剧本质检依据，请列出对白、声源、锁句及风险处理");
  if (!/核验|渠道|实投|待核|交付|验收/u.test(summary2) || /^(?:未通过|不通过)|有阻断|禁止定稿|不能投喂/mu.test(summary2))
    failures.push("第十二章核验状态冲突或缺少核验范围、缺项及处理说明");
  const generated = clips.filter((c) => !c.postOnly);
  const optics = generated.filter((c) => /焦距|机位高度/u.test(c.metadata) && !/焦距|\d+\s*mm|近景|特写|中景|全景|运镜|固定机位|跟拍/iu.test(c.prompt));
  if (optics.length) warnings.push("摄影参数仅见于备注，单独复制正文时请补充景别或镜头 " + optics.map((c) => c.id).join("、"));
  const turns = clips.flatMap((c) => c.turns || []), off2 = turns.filter((t) => t.voiceOver).length;
  for (const c of generated) {
    if (/(?:禁止|不得|不生成|任何可读).*?(?:屏幕文字|字幕|文字)/u.test(section(10).join("\n")) && /(?:必须|直接|要求)(?:生成|显示|写出)(?:清晰|可读)*?(?:文字|字幕|屏幕文字)/u.test(c.prompt))
      failures.push(c.id + " 正文要求生成可读文字，与禁字要求冲突，请改为后期处理");
  }
  if (off2 && /(?:全部|所有|全片)(?:发声|台词|对白)?(?:均|都)?为?画内/u.test(section(9).join("\n")))
    failures.push("剪辑概述称全部画内，与 " + clips.filter((c) => c.turns?.some((t) => t.voiceOver)).map((c) => c.id).join("、") + " 画外发声冲突");
  for (const [label2, re, n] of [["画外", /(?:电话)?画外(?:音)?\s*(\d+)\s*句/u, off2], ["画内", /画内(?:对白)?\s*(\d+)\s*句/u, turns.length - off2]]) {
    const match = qc.match(re);
    if (match && +match[1] !== n) failures.push("第六章 " + label2 + " 声明 " + match[1] + " 句，正文 " + n + " 句");
  }
  const parts2 = storyParts(Object.values(bible.five_act_narrative).join(""));
  const counts = qc.match(/五幕正文动作\s*(\d+)\s*字、对白\s*(\d+)\s*字/u);
  if (counts && (+counts[1] !== parts2.action || +counts[2] !== parts2.dialogue))
    failures.push("五幕统计应为动作 " + parts2.action + " 字、对白 " + parts2.dialogue + " 字，请与成片发声分开统计");
  if (/三遍审片/u.test(qc)) for (const row of rows2(section(5))) {
    if (!/^U\d+$/u.test(row[0])) continue;
    const c = clips.find((v) => v.id === row[0]);
    for (const [, quote] of row.join("|").matchAll(/「([^」]+)」/gu))
      if (!c?.prompt?.includes(quote)) warnings.push(row[0] + " 审片引文未在本镜正文找到 " + quote.slice(0, 50));
  }
  assets(section(7), clips, section(10).join("\n"), failures, warnings);
}
function checkTask(task, clips, fields4, failures) {
  if (!task || typeof task !== "object" || Array.isArray(task)) throw Error("任务要求须为对象");
  const keys2 = ["vendor", "modality", "aspect_ratio", "durationSec", "budget", "lockedLines", "lockedFacts", "events"];
  if (!Object.keys(task).length || Object.keys(task).some((k) => !keys2.includes(k))) throw Error("任务字段应为 " + keys2.join("、"));
  for (const [k, name2] of [["vendor", "渠道档案"], ["modality", "模态"], ["aspect_ratio", "画幅"], ["durationSec", "成片总时长"], ["budget", "资产上限"]]) {
    if (!Object.hasOwn(task, k)) continue;
    const expected = task[k];
    if (k === "durationSec" ? !(Number.isFinite(expected) && expected > 0) : typeof expected !== "string" || !expected.trim()) throw Error("无效任务要求 " + k);
    const actual = k === "durationSec" ? parseFloat(fields4[name2]) : fields4[name2];
    if (expected !== actual) failures.push("任务要求 " + name2 + " " + expected + "，文件为 " + (actual || "未提供"));
  }
  for (const key3 of ["lockedLines", "lockedFacts"]) {
    const lines = task[key3] ?? [];
    if (!Array.isArray(lines) || lines.some((s) => typeof s !== "string" || !s.trim())) throw Error("锁定原文须为非空文本列表");
    const source = key3 === "lockedLines" ? clips.flatMap((c) => c.turns?.map((t) => t.text) || []) : clips.map((c) => c.prompt || "");
    for (const s of lines) if (!source.some((t) => key3 === "lockedLines" ? t === s : t.includes(s) && matchEvent(t, { kind: "action", anchors: [[s]] }))) failures.push("投喂正文缺少任务锁定原文 " + s.slice(0, 80));
  }
}
function reviewPatterns(clips, warnings) {
  const recurring = /* @__PURE__ */ new Map();
  for (const c of clips) {
    if (c.postOnly) continue;
    const text = c.copy_prompt || c.prompt || "";
    const normalized = text.replace(/整场只有|全场只有|整场仅有/gu, "全场仅").replace(/全场仅一/gu, "全场仅1").replace(/用上身和两手|用两手和上身/gu, "用双手与上身");
    for (const m of normalized.matchAll(/全场仅\d+[^（，。；\n]{1,12}|用双手与上身|色温[：:=]\s*\d+K/gu)) {
      if (!recurring.has(m[0])) recurring.set(m[0], /* @__PURE__ */ new Set());
      recurring.get(m[0]).add(c.id);
    }
    const scene2 = c.metadata?.match(/场景[：:]\s*([^\n｜]+)/u)?.[1] || "";
    if (/河畔|户外|街道|步道/u.test(scene2) && /室内|办公室|家中/u.test(text.slice(0, 100)))
      warnings.push(c.id + " 室内动作与场景 " + scene2 + " 可能不符，请复核场景归属");
    const item = text.match(/([\p{L}]{2,10})位于人物手中或身上可见位置，完整，由([\p{L}]+)持有/u);
    if (item && /穿在|身上|口袋|披在/u.test(text.slice(0, 90)) && text.slice(0, 90).includes(item[1].slice(-2)))
      warnings.push(c.id + " 请核对穿着与持有人的交接 " + item[1] + " → " + item[2]);
  }
  const repeated = [...recurring].filter(([, ids4]) => ids4.size >= 6 && ids4.size >= clips.length * 0.85);
  if (repeated.length >= 2) warnings.push("跨镜重复模板，请核对场景与动作 " + repeated.map(([v, ids4]) => v + " × " + ids4.size).join("、"));
}
function groupMessages(messages) {
  const groups = /* @__PURE__ */ new Map();
  for (const message of new Set(messages)) {
    const unit = message.match(/^([US]\d+)\s/u)?.[1];
    const kind = message.replace(/^[US]\d+\s+/u, "").replace(/（S\d+）$/u, "");
    if (!groups.has(kind)) groups.set(kind, { kind, units: [] });
    if (unit) groups.get(kind).units.push(unit);
  }
  return [...groups.values()].map(({ kind, units }) => units.length ? units.join("、") + " " + kind : kind);
}

// dsh-plugin/src/production/precheck-cli.mjs
import { existsSync, readFileSync as readFileSync2, realpathSync as realpathSync2 } from "node:fs";
import { createHash as createHash3 } from "node:crypto";
import { pathToFileURL } from "node:url";
function isPrecheckEntry(url) {
  const entry2 = process.argv[1];
  return !!entry2 && existsSync(entry2) && pathToFileURL(realpathSync2(entry2)).href === url;
}
var hash = (value2) => createHash3("sha256").update(value2).digest("hex");
function executePrecheck(check, flags = [], entry2) {
  const argv = process.argv.slice(2), args = [], inputs = {}, extra = {};
  const paired2 = flags.includes("--accept") && argv.includes("--accept");
  let invalidPair = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (paired2 && ["--source", "--peer", "--task", "--baseline", "--media"].includes(k)) {
      const path = argv[++i];
      if (inputs[k.slice(2)] || !path || path.startsWith("-")) invalidPair = true;
      else inputs[k.slice(2)] = path;
    } else args.push(k);
  }
  const files = args.filter((a) => a === "-" || !a.startsWith("-"));
  const invalid = args.find((a) => a !== "-" && a.startsWith("-") && a !== "--strict" && !flags.includes(a));
  const accept = flags.includes("--accept") && args.includes("--accept");
  let result, bytes, baseline;
  try {
    if (invalidPair) throw Error("--source、--peer、--task、--media 和 --baseline 须各自指定一个本地文件，不得重复");
    if (invalid || files.length > 1) throw Error("用法 node pre-check.mjs [--strict] " + flags.map((f) => "[" + f + "]").join(" ") + " [文件或 -]");
    bytes = readFileSync2(!files.length || files[0] === "-" ? 0 : files[0]);
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (accept && args.some((a) => flags.includes(a) && a !== "--accept" && a !== "--reading")) throw Error("--accept 已固定全案、制片和渠道检查，请勿混用其他范围");
    if (!raw.trim()) throw Error("输入为空，请提供文件或标准输入");
    const options = {};
    let media;
    for (const [key3, path] of Object.entries(inputs)) {
      const data = readFileSync2(path);
      const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
      if (!text.trim()) throw Error("对照文件为空");
      extra[key3 + "Sha256"] = hash(data);
      if (key3 === "media") {
        media = JSON.parse(text);
        continue;
      }
      if (key3 === "baseline") {
        const ref = JSON.parse(text);
        baseline = ref.receipt || ref;
        if ((ref.receipt || ref).inputSha256 !== hash(bytes)) throw Error("最终文件已变更，旧验收回执失效，请重新验收");
        continue;
      }
      if (key3 === "task") {
        options.task = text.trimStart().startsWith("#") ? readEventSheet(text) : JSON.parse(text);
        if (!options.task) throw Error("任务记录不能为空");
      } else options[key3] = key3 === "peer" && text.trimStart().startsWith("{") ? JSON.parse(text) : text;
    }
    if (baseline) {
      for (const key3 of ["taskSha256", "sourceSha256", "peerSha256"])
        if (baseline[key3] && baseline[key3] !== extra[key3]) throw Error("验收依据变化或缺失 " + key3 + "，旧回执失效");
    }
    result = check(raw, args, options);
    if (inputs.media) {
      const plan = result.evidence?.uploadPlan;
      if (result.failures.length) throw Error("请先修复文件阻断，再核对素材");
      result.evidence.media = verifyMedia(media, inputs.media, plan);
      Object.assign(result.evidence.layers, { materials: "matched", request: "local_match" });
    }
  } catch (error) {
    result = { ok: false, failures: [{ rule: "PRECHECK_INPUT", detail: error.message }], warnings: [] };
  }
  const status = !result.ok ? "blocked" : result.warnings?.length ? "review_required" : "passed";
  const output = { ...result, status, ready: status === "passed" };
  const exitCode = !output.ok ? 1 : (accept || args.includes("--reading") || args.includes("--strict")) && !output.ready ? 2 : 0;
  if (accept) output.receipt = {
    version: "film-accept/1.0.0",
    command: "--accept",
    strict: true,
    all: true,
    full: true,
    promptLimits: true,
    ...extra,
    inputSha256: bytes ? hash(bytes) : null,
    checkerSha256: hash(readFileSync2(new URL(entry2))),
    status,
    ready: output.ready,
    exitCode,
    failures: output.failures.length,
    warnings: output.warnings.length
  };
  if (flags.includes("--reading") && args.includes("--reading")) {
    const layers = output.evidence?.layers;
    const proof = output.evidence?.proof;
    const label2 = (status2) => ({ passed: "通过", review_required: "待核", blocked: "阻断" })[status2] || "未核验";
    console.log([
      "# 阅读版验收",
      output.ready ? "本地文字检查通过" : "未通过正式交付检查",
      output.failures.length + " 项阻断，" + output.warnings.length + " 项待核",
      ...layers ? [
        "文字 " + label2(layers.text) + " · 渠道 " + label2(layers.channel) + " · 编译来源未核验 · 实图" + (layers.materials === "not_applicable" ? "不适用" : layers.materials === "matched" ? "与本地清单一致" : "未核验") + " · 未实投",
        "检查范围　十二章阅读版 · " + (inputs.task ? "已对照任务" : "仅核对文件内部") + " · 文件指纹 " + hash(bytes)
      ] : [],
      ...proof ? [
        "剧情核对　" + { task: "含独立事件清单", internal: "只核对文本线索", unverified: "未取得事件依据" }[proof.events.scope],
        ...proof.events.rows.map((e) => "- " + e.id + "　" + (e.hits.map((h) => h.id + " " + h.at + (h.end === h.at ? "" : "–" + h.end) + "秒").join("、") || "未定位")),
        "审片引文命中 " + proof.review.quoted + "/" + proof.review.units + " 镜，三遍审片和独立判断仍需单独核验"
      ] : [],
      ...groupMessages(output.failures.map((v) => v.detail ?? v)).map((v) => "- 阻断　" + v),
      ...groupMessages(output.warnings.map((v) => v.detail ?? v)).map((v) => "- 待核　" + v)
    ].join("\n"));
  } else console.log(JSON.stringify(output, null, 2));
  process.exitCode = exitCode;
}

// dsh-plugin/src/production/stage-proof.mjs
var cells2 = (s) => s.trim().slice(1, -1).split("|").map((v) => v.trim());
var table = (lines) => lines.filter((s) => s.trim().startsWith("|")).map(cells2);
var key = (s) => base(canon(s?.match(/(?:CHAR|SCENE|SC|PROP)_\d+[A-Z]?/u)?.[0]));
var name = (s) => s.replace(/@?(?:CHAR|SCENE|SC|PROP)_\d+_?/gu, "").replace(/\s+/gu, "");
var dangerous = (s) => /(?:拉起|拉好|拉紧|先拉|启动|启用)(?:手刹|驻车制动)(?:(?!松开|解除|放下|停车后重新).){0,135}(?:把车[^。]{0,8}靠|打方向盘|驶向路边|继续行驶)/u.test(s);
function inventory(project2, add) {
  const cards = /* @__PURE__ */ new Map();
  for (const line of project2.section(7)) {
    if (!/^(?:#{3,6} |-\s*@|\|\s*@?(?:CHAR|SC|SCENE|PROP)_)/u.test(line)) continue;
    const id = key(line);
    if (!id) continue;
    const label2 = line.split(/[｜|]/u).map((x) => x.trim()).filter(Boolean)[1] || line.split("_").at(-1);
    const old = cards.get(id);
    cards.set(id, { label: old?.label || label2, aux: old?.aux || /辅助道具|辅助角色|随身物|非核心|依附于|[BC]级|[BC]档/u.test(line) });
  }
  const caps = project2.fields["资产上限"]?.split("/").map(Number) || [];
  const counted = {};
  for (const [i, [prefix2, field]] of [["CHAR_", "A级角色"], ["SCENE_", "核心场景"], ["PROP_", "核心道具"]].entries()) {
    const declared = (project2.fields[field] || "").split(/[、，,]/u).map(key).filter(Boolean);
    const actual = [...cards].filter(([id, x]) => id.startsWith(prefix2) && (!x.aux || declared.includes(id))).map(([id]) => id);
    counted[field] = actual;
    if (actual.length > caps[i]) add("asset_cap", "09", field + "登记 " + actual.length + "，超出 " + caps[i] + "，请核对 " + actual.filter((id) => !declared.includes(id)).join("、") + " 或明确标注辅助归属");
    for (const id of declared) if (actual.length && !cards.has(id)) add("asset_missing", "10", "项目声明的 " + id + " 未在资产卡找到", null, "review");
  }
  return { cards, counted };
}
var periods = [/清晨|晨光|破晓|黎明|MORNING|DAWN/iu, /黄昏|傍晚|暮色|DUSK|EVENING/iu, /深夜|午夜|NIGHT/iu];
function sceneCheck(script, units, add) {
  const scenes = script.split(/^### (?=第.+?场)/mu).filter((s) => /^第/u.test(s));
  for (const c of units) for (const t of c.turns || []) {
    if (!t.text) continue;
    const candidates = scenes.filter((s) => s.includes(t.text));
    if (candidates.length !== 1) continue;
    const title = candidates[0].split("\n")[0];
    const actual = periods.filter((r) => r.test(c.editRecord?.light || ""));
    const expected = periods.filter((r) => r.test(title));
    if (actual.length === 1 && expected.length === 1 && actual[0] !== expected[0] && !/声桥|跨场|画外|闪回/u.test(c.metadata) && !t.voiceOver)
      add("speech_scene", "02", title + " 的对白「" + t.text + "」落到 " + c.editRecord.light, c.id);
  }
}
function states(c, cards, brief2, add) {
  const prompt = name(c.prompt), action = name(c.phases.map((p) => p.body).join("。"));
  for (const row of c.editRecord?.states || []) {
    if (!row?.after || !row?.before || typeof row.id !== "string" || !row.id.startsWith("PROP_")) continue;
    const item = row.id.split("_")[2] || cards.get(key(row.id))?.label || "";
    if (item.length < 2) continue;
    const noun2 = item.slice(-2);
    const side = row.after.position?.match?.(/([左右])手$/u)?.[1];
    if (side) for (const m of action.matchAll(/([左右])手(?:拎起|拿起|抓住|提起|接住|捡起|握住|举起)([^。；，]{1,20})/gu)) {
      if (m[1] !== side && m[2].includes(noun2) && !/换手|转交|倒手|另只手|转到/u.test(action))
        add("hand_side", "06", item + " 台账落在" + side + "手，动作写「" + m[0] + "」", c.id);
    }
    const single = brief2.split(/[，。；、]/u).some((s) => /唯一一[件把只张条枚本辆个封袋]/u.test(s) && s.includes(noun2));
    if (single || row.before.count === 1 && row.after.count === 1) {
      for (const m of action.matchAll(/([两二三四五六七八九十]|[2-9]\d*)[件把只张条枚本辆个封袋][^，。；]{0,15}/gu))
        if (m[0].includes(noun2)) add("prop_count", "09", item + " 限定一件，正文写「" + m[0] + "」", c.id);
    }
    const holder = row.after.holder;
    if (holder && holder !== "无" && holder === row.before.holder) {
      for (const [id, x] of cards) if (id.startsWith("CHAR_") && x.label && x.label !== holder && id !== holder && prompt.split(/[。；]/u).some((s) => s.includes(x.label + "，手持") && s.includes(noun2)))
        add("prop_holder", "09", item + " 台账始终为 " + holder + "，正文明确由 " + x.label + " 手持", c.id);
    }
  }
}
function inspectShot(c, board, cards, brief2, add) {
  const p = c.prompt || "", action = c.phases.map((x) => x.body).join("。");
  states(c, cards, brief2, add);
  if (dangerous(action)) add("movement_order", "04", "驻车制动在车辆靠边或继续行驶之前，请核对停车顺序", c.id);
  if (/只拍手部|仅拍双手|只见双手/u.test(p) && /(?:对焦|焦点)[：:]?[^，。；\n]{0,12}(?:眼睛|双眼|眼睑)/u.test(p) && !/转焦|移焦|摇至|抬镜/u.test(p))
    add("focus_outside", "05", "手部限定构图的焦点落在眼睛", c.id);
  if (/驾驶|开车|驶入/u.test(board) && /方向盘|驾驶座/u.test(p) && /站立/u.test(p) && !/站起|起身/u.test(p))
    add("driver_posture", "04", "核对驾驶者站姿与驾驶动作是否属于同一人", c.id, "review");
  for (const [label2, re] of [["光圈", /f\s*\/\s*(\d+(?:\.\d+)?)/giu], ["色温", /(\d{4,5})\s*K/giu]]) {
    const values = (text) => new Set([...text.matchAll(re)].map((m) => Number(m[1])));
    const a = values(c.metadata), b = values(p);
    if (a.size === 1 && b.size === 1 && ![...a].some((v) => b.has(v)) && !/渐变|调整光圈|色温变化/u.test(p))
      add("optics_conflict", "05", label2 + " 摄影记录 " + [...a] + " 与正文 " + [...b] + " 冲突", c.id);
  }
  for (const [id, x] of cards) if (id.startsWith("CHAR_") && x.label) {
    const who = x.label;
    if (p.includes(who + "，手持") && [board, action].some((s) => s.split(/[。；]/u).some((v) => v.includes(who) && /双手捂脸|双手抱头|两手捂脸/u.test(v))))
      add("hands_full", "06", who + " 双手已占用，同时声明手持道具", c.id);
    for (const m of board.matchAll(/([\p{Script=Han}]{1,6})扶[着住]?([^，。；]{2})/gu)) {
      if (!m[1].endsWith(who)) continue;
      for (const [ref, y] of cards) if (ref.startsWith("CHAR_") && y.label !== who && action.split(/[，。；]/u).some((s) => s.includes(y.label) && s.includes("扶") && s.includes(m[2])))
        add("actor_changed", "11", board.slice(0, 70) + "，分段动作改由 " + y.label + " 扶" + m[2], c.id);
    }
  }
}
function productionNotes(project2, units, post, add) {
  const lights = /* @__PURE__ */ new Map();
  for (const c of units) {
    const tag = c.editRecord?.light;
    if (!tag || /调光依据|灯光变化依据|光向变化依据|色温变化|白平衡调整|lighting_change/u.test(c.metadata)) continue;
    const k = c.metadata.match(/色温[：:=]\s*(\d{4,5})K/iu)?.[1] || c.prompt.match(/(\d{4,5})K/iu)?.[1];
    if (!k) continue;
    if (!lights.has(tag)) lights.set(tag, /* @__PURE__ */ new Map());
    const map = lights.get(tag);
    if (!map.has(k)) map.set(k, c.id);
  }
  for (const [tag, map] of lights) if (map.size > 1) {
    add("temperature_change", "05", tag + " 同灯态有多组色温 " + [...map].map(([k, id]) => id + " " + k + "K").join("、") + "，请核对实际光源或白平衡变化", null, "review");
  }
  for (const m of post.matchAll(/(U\d+)\s*(?:至|到|→|[-–])\s*(U\d+)[^。\n]{0,15}?(\d+(?:\.\d+)?)\s*秒[^。\n]{0,5}叠化/gu)) {
    const a = units.find((u) => u.id === m[1]), b = units.find((u) => u.id === m[2]);
    if (!a || !b) continue;
    const tail = a.editRecord.takes?.at(-1)?.[1], head = b.editRecord.takes?.[0]?.[0];
    if (a.durationSec - tail + head + (a.endSec - b.startSec) < Number(m[3]) - 1e-4)
      add("edit_handles", "04", m[1] + " 至 " + m[2] + " 叠化 " + m[3] + " 秒缺取用余量，请补素材或重算成片", m[1], "review");
  }
  const f = project2.fields;
  if (f.画幅 === "9:16" && /单幅横向|横版构图|横屏构图/u.test(project2.section(7).join("\n")))
    add("asset_aspect", "10", "竖屏任务使用横向素材，请核对裁切安全区", null, "review");
  if (/新闻|报道|引自|https?:/u.test(f.故事来源) && !/改编|创作|虚构|设定|化名|另拟/u.test(f.改编边界))
    add("provenance", "00", "引用报道需分列已核事实、用户设定与创作补充", null, "review");
  const voice3 = units.filter((c) => new Set(c.turns?.map((t) => t.speaker)).size > 1);
  if (voice3.length && /(?:全片|全部|每镜|每单元)[^。\n]{0,12}(?:单一声源|单人发声|单声源)/u.test(post))
    add("voice_owners", "11", "单声源声明与同镜多位发言人不符 " + voice3.map((c) => c.id).join("、"));
}
function auditStages(project2, clips, task, original) {
  const issues = [], section = (n) => project2.section(n).join("\n");
  const add = (code, role2, message, unit, severity = "blocker") => issues.push({ code, role: role2, message, unit, severity });
  const script = section(4), post = section(9), brief2 = [project2.fields["改编边界"], section(1), script].join("\n");
  const { cards, counted } = inventory(project2, add);
  const units = clips.filter((c) => !c.postOnly);
  const board = new Map(table(project2.section(6)).map((r) => [r[0], r[4] || ""]));
  productionNotes(project2, units, post, add);
  const story = Object.values(project2.bible?.five_act_narrative || {}).join("\n");
  const events = auditEvents({ events: task?.events, clips, script, story, beats: section(3), board: section(6), post, source: [project2.fields["改编边界"], section(1).split("###")[0], typeof original === "string" ? original : ""].join("\n") });
  issues.push(...events.issues);
  if (dangerous(script)) add("movement_script", "02", "剧本先拉驻车制动再靠边，需在剧本和分镜同时修正");
  sceneCheck(script, units, add);
  for (const row of table(project2.section(2))) if (row[1] === "PASS" && /缺少行动|全由口头解释|完全靠对白|明显违反|预算超限|存在安全隐患/u.test(row[3]))
    add("gate_contradiction", "00", row[0] + " 判为通过，说明却写「" + row[3].slice(0, 50) + "」");
  for (const c of units) inspectShot(c, board.get(c.id) || "", cards, brief2, add);
  const claims = section(11);
  if (/(?:已实投成功|渠道已通过|实投通过|已获平台批准)/u.test(claims))
    add("provider_claim", "12", "渠道结果仅有自述，需核验请求与返回凭证", null, "review");
  if (issues.length && /(?:issues?\s*[:：=]?\s*0\b|评分\s*[:：=]?\s*99|全部通过|零问题)/iu.test(claims))
    add("review_conflict", "12", "交付结论与当前回读发现冲突，旧评分不可沿用", null, "review");
  const reviewRows = table(project2.section(5)).filter((r) => /^U\d+$/u.test(r[0]));
  const quoted = units.filter((c) => reviewRows.some((r) => r[0] === c.id && [...r.join("").matchAll(/「([^」]+)」/gu)].some((m) => c.prompt.includes(m[1])))).length;
  return { events, inventory: counted, review: { quoted, units: units.length, judgement: "unverified", independent: "unverified" }, issues };
}

// dsh-plugin/src/production/reading-pack.mjs
var readingMark = "> 全量包阅读版 1.0";
var chapters = [
  "一、项目与改编边界",
  "二、故事圣经与人物小传",
  "三、独立审查（Gate 0）",
  "四、节拍与大纲",
  "五、场次剧本",
  "六、剧本质检",
  "七、导演分镜表",
  "八、资产清单与双语生图提示词",
  "九、逐单元视频提示词",
  "十、声音与剪辑后期",
  "十一、负面提示词与使用说明",
  "十二、交付核验"
];
var projectFields = ["故事来源", "改编边界", "渠道档案", "画幅", "模态", "片型", "集数", "单集目标秒", "成片总时长", "时代地点", "资产上限", "A级角色", "核心场景", "核心道具", "时代禁物", "禁用词"];
var boardColumns = ["单元", "源镜号", "成片入出", "取用时长", "画面与表演", "声音与切点"];
var soundColumns = ["单元", "发声人", "声音路线", "素材窗", "成片窗"];
var isReading = (text) => /^> 全量包阅读版/mu.test(text);
var cells3 = (s) => s.trim().slice(1, -1).split("|").map((x) => x.trim());
var list4 = (text) => !text || text === "无" ? [] : text.split("、").map((x) => x.trim());
var ids3 = (text) => list4(text).map((id) => ({ id }));
var good = (s) => s && !/^(?:待填|待补(?:充)?|未知|同上|略|未提供|[-—…]+|TBD)$/iu.test(s);
function machineData(input) {
  const s = input.replace(/&quot;|&#34;/giu, '"').replace(/&#123;|&#x7b;/giu, "{").replace(/&lt;/giu, "<");
  return /(?:\x60{3,}|~{3,})\s*(?:application\/)?json|<!--|<details\b|\{\s*(?:\}|["'“]|[\p{L}_][\w\p{L}.-]*\s*[:：])|\[\s*(?:\]|"(?:[^"\\]|\\.)*"\s*[,\]]|(?:-?\d+(?:\.\d+)?|true|false|null)\s*[,\]])/iu.test(s);
}
function readProject(text, failures = []) {
  const visible = splitUnits(text.split(/\r?\n/u)).visible;
  const heads = visible.flatMap((line, i) => line.startsWith("## ") ? [{ line, i }] : []);
  const section = (n) => {
    const index = heads.findIndex((h) => h.line === "## " + chapters[n]);
    return index < 0 ? [] : visible.slice(heads[index].i + 1, heads[index + 1]?.i);
  };
  const fields4 = {};
  for (const key3 of projectFields) {
    const rows5 = section(0).filter((s) => s.startsWith("- " + key3 + "："));
    const value2 = rows5[0]?.slice(key3.length + 3).trim();
    if (rows5.length !== 1 || !good(value2)) failures.push("项目字段缺失、重复或空白 " + key3);
    fields4[key3] = value2;
  }
  const story = section(1), acts = {};
  let active;
  for (const line of story) {
    if (/^###/u.test(line)) {
      active = ACT_KEYS["一二三四五".indexOf(line.match(/^### 第([一二三四五])幕/u)?.[1])];
      if (active) acts[active] = "";
    } else if (active) acts[active] += line.trim();
  }
  const bios = story.flatMap((line) => {
    const m = line.match(/^- (CHAR_\w+)｜([^｜]+)｜(.+)$/u);
    return m ? [{ char_id: m[1], name: m[2], bio: m[3] }] : [];
  });
  const budget = (fields4.资产上限 || "").split("/").map(Number);
  const world = { characters: ids3(fields4.A级角色), core_scenes: ids3(fields4.核心场景), core_props: ids3(fields4.核心道具) };
  const setup = {
    format_type: fields4.片型 === "连续剧" ? "serial" : "single",
    episode_count: Number(fields4.集数),
    duration_per_episode_sec: Number(fields4.单集目标秒),
    budget_lock: { a_tier_characters: budget[0], core_scenes: budget[1], core_props: budget[2] }
  };
  const bible = {
    project_setup: setup,
    world_and_assets: world,
    character_bios: bios,
    five_act_narrative: acts,
    era_env_lock: { exact_era: fields4.时代地点, era_tech_rules: { anachronism_blacklist: list4(fields4.时代禁物) }, era_dialogue_rules: { forbidden_modern_slang: list4(fields4.禁用词) } }
  };
  return { bible, fields: fields4, visible, heads, section };
}
function checkReading(text, clips, failures, warnings = []) {
  if (typeof text !== "string") {
    failures.push("阅读版须提交 Markdown");
    return;
  }
  const fieldErrors = [];
  const doc = readProject(text, fieldErrors);
  const { bible, fields: fields4, visible, heads, section } = doc;
  if (!isReading(text) && heads.filter((h) => chapters.includes(h.line.slice(3))).length < 5) {
    failures.push("全量包缺少阅读版标记和十二章结构，请保留旧稿并迁移副本。未执行依赖章节的检查");
    return;
  }
  failures.push(...fieldErrors);
  auditReading(doc, clips, failures, warnings);
  if (visible.filter((s) => s === readingMark).length !== 1 || visible.filter((s) => /^# /u.test(s)).length !== 1) failures.push("阅读版缺少唯一片名或版本行");
  if (machineData(text)) failures.push("阅读版含机器数据、隐藏回执或折叠附件，请改为中文字段和表格");
  if (/〔[^〕\n]+〕|（待补全）|^> (?:草稿|待补)|^缺项[：\s]/mu.test(text)) failures.push("阅读版仍有草稿、缺项或模板占位");
  if (heads.length !== chapters.length) failures.push("全量包只允许十二个规定的二级章节");
  for (const [n, name2] of chapters.entries()) {
    if (heads[n]?.line !== "## " + name2) failures.push("章节缺失、重复或顺序错误 " + name2);
    if (!section(n).some((s) => !/^\s*(?:#|$|\|[\s:|-]+$)/u.test(s) && good(s.trim()))) failures.push("空章节 " + name2);
  }
  const count = bible.project_setup.episode_count;
  if (!["单片", "连续剧"].includes(fields4.片型) || !Number.isSafeInteger(count) || count < 1 || fields4.片型 === "单片" && count !== 1 || !/^\d+\/\d+\/\d+$/u.test(fields4.资产上限) || !/^\d+(?:\.\d+)?秒$/u.test(fields4.成片总时长)) failures.push("片型、集数、成片总时长或资产上限格式错误");
  const goal = count * bible.project_setup.duration_per_episode_sec;
  const duration2 = parseFloat(fields4.成片总时长);
  if (Number.isFinite(goal + duration2) && Math.abs(goal - duration2) > 5e-4) warnings.push("目标 " + goal + " 秒，成片 " + duration2 + " 秒，须核实差额 " + Math.abs(goal - duration2) + " 秒");
  if (!section(4).some((line) => /^(?:### )?第\s*[一二三四五六七八九十0-9]+\s*场/u.test(line))) failures.push("第五章缺少可读场次");
  if (!section(3).some((s) => /^\|\s*节拍\s*\|/u.test(s)) || section(3).filter((s) => s.startsWith("|")).length < 3) failures.push("第四章缺少节拍表或事件行");
  if (!section(9).includes("### 剪辑执行")) failures.push("第十章缺少剪辑执行");
  const assets2 = section(7).join("\n");
  for (const [k, re] of [["A级角色", /^CHAR_\d+$/u], ["核心场景", /^SC(?:ENE)?_\d+$/u], ["核心道具", /^PROP_\d+$/u]]) {
    const names = list4(fields4[k]);
    if (names.length !== new Set(names).size || names.some((id) => !re.test(id))) failures.push(k + " 编号重复或无效");
    for (const id of names) {
      if (re.test(id) && !new RegExp("\\b" + id + "(?!\\d)", "u").test(assets2)) failures.push("资产清单缺少 " + id);
      if (k === "A级角色" && bible.character_bios.filter((b) => b.char_id === id && good(b.bio)).length !== 1) failures.push("人物小传缺失或重复 " + id);
    }
  }
  const gate = section(2).filter((s) => s.startsWith("|")).map(cells3);
  for (const id of GATE0_RULES) {
    const rows6 = gate.filter((r) => r[0] === id);
    if (rows6.length !== 1 || rows6[0].length !== 4 || !rows6[0].every(good) || rows6[0][1] !== "PASS") failures.push("独立审查缺少已通过的证据或说明 " + id);
  }
  const board = section(6).filter((s) => s.startsWith("|")).map(cells3);
  const rows5 = board.filter((r) => /^U\d+$/u.test(r[0]));
  if (!board.some((r) => r.join("|") === boardColumns.join("|")) || !clips.length || rows5.length !== clips.length || rows5.some((r, i) => r.length !== boardColumns.length || !r.every(good) || r[0] !== clips[i].id))
    failures.push("导演分镜表须按顺序覆盖每个单元，含后期卡");
  const voices = clips.flatMap((c) => (c.editRecord?.speech || []).map((r) => ({ id: c.id, r, w: c.speechWindows?.[r.line - 1] })));
  const sound = section(9).filter((s) => s.startsWith("|")).map(cells3);
  const entries2 = sound.filter((row) => /^U\d+$/u.test(row[0]));
  const same3 = (value2, range4) => Array.isArray(range4) && value2?.replace(/\s|秒/gu, "") === range4.join("–");
  if (voices.length && (!sound.some((r) => r.join("|") === soundColumns.join("|")) || entries2.length !== voices.length)) failures.push("第十章逐句声音表未覆盖全部发声");
  for (const [i, { id, r, w }] of voices.entries()) {
    const row = entries2[i], route = { post: "后配", bridge: "跨切", sync: "同步" }[r.route];
    if (r.route === "sync" && w && row?.[2] !== (w.voiceOver ? "画外同步" : "画内同步"))
      failures.push(id + " 第 " + r.line + " 句 " + w.speaker + " 应为" + (w.voiceOver ? "画外" : "画内") + "同步，声音表为 " + (row?.[2] || "缺失"));
    if (!row || row[0] !== id || w?.speaker && row[1] !== w.speaker || !row[2]?.includes(route) || r.route !== "post" && !same3(row[3], r.source) || !same3(row[4], r.program))
      failures.push(id + " 第 " + r.line + " 句声音表与单元的发声人、路线或时窗不符");
  }
  const block = text.split("## " + chapters[8])[1]?.split("## " + chapters[9])[0] || "";
  if ((block.match(/^`{3}text\s*$/gmu) || []).length !== clips.length) failures.push("每单元须有一份独立投喂正文或后期说明");
  const headers = new Set(section(8));
  for (const [i, c] of clips.entries()) {
    if (!c.unit || !headers.has(c.header)) failures.push(c.id + " 须在第九章按 U 编号交付");
    if (c.postOnly) continue;
    if (!c.origin || rows5[i]?.[1] !== c.origin) failures.push(c.id + " 源镜号缺失或与分镜表不符");
    if (!c.explicitEdit || !c.editRecord?.takes?.length || !c.editRecord?.sourceVersion) failures.push(c.id + " 缺少成片取用、素材内取用或剪辑版本");
    if (c.vendor !== fields4.渠道档案 || c.modality !== fields4.模态) failures.push(c.id + " 渠道或模态与项目不一致");
    if (!c.editRecord?.states?.length) failures.push(c.id + " 缺跨镜状态");
    if (!c.editRecord?.light) failures.push(c.id + " 缺灯态编号");
    if ((c.turns?.length || 0) !== (c.editRecord?.speech?.length || 0)) failures.push(c.id + " 缺逐句声音映射");
    if (!/挂图清单|nativeRef/u.test(c.metadata || "")) failures.push(c.id + " 缺挂图清单");
  }
}

// dsh-plugin/src/production/continuity-readback.mjs
var named = (v) => typeof v === "string" && !!v.trim();
var fields = ["identity", "holder", "count", "position", "light", "condition"];
function validState(v) {
  return v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length && Object.entries(v).every(([k, x]) => fields.includes(k) && (k === "count" ? Number.isSafeInteger(x) && x >= 0 : named(x)));
}
function trackStates(u, history, fail, review) {
  const seen = /* @__PURE__ */ new Set();
  for (const row of u.editRecord?.states || []) {
    if (!named(row?.id) || !validState(row.before) || !validState(row.after) || fields.some((k) => Object.hasOwn(row.before, k) !== Object.hasOwn(row.after, k)) || row.track != null && !named(row.track) || row.delta != null && (!Number.isSafeInteger(row.delta) || row.before.count == null)) {
      fail("state_schema", "状态台账须有编号、相同的起止字段和有效数量");
      continue;
    }
    const { id, track = "main", before, after, delta = 0, reason } = row;
    if ([before, after].some((s) => /^(?:向[内外])?(?:敞开|关闭|开启|打开|紧闭|半开|虚掩|闭合)(?:状态)?$/u.test(s.holder)))
      fail("state_holder", id + " 请将开合状态写入 condition，holder 只登记持有人");
    const key3 = JSON.stringify([track, id]);
    if (seen.has(key3)) {
      fail("state_duplicate", id + " 同一时间线重复登记");
      continue;
    }
    seen.add(key3);
    const prev = history.get(key3);
    for (const k of fields) {
      if (before[k] === void 0) continue;
      if (prev?.[k] && prev[k].value !== before[k])
        fail("state_conflict", id + " " + k + " 与 " + prev[k].unit + " 落点冲突，" + prev[k].value + " → " + before[k]);
      if (before[k] === after[k]) continue;
      if (k === "identity") fail("identity_conflict", id + " 同一实体的身份发生变化");
      else if (!named(reason)) review("state_reason", id + " " + k + " 变化缺交接、动作或灯态依据");
    }
    if (after.count === 0 && named(after.holder) && !/^(?:无|空|无人|none)$/iu.test(after.holder))
      review("empty_holder", id + " 数量归零仍有持有人，请区分库存与实体转手");
    if (before.count !== void 0 && before.count + delta !== after.count)
      fail("state_balance", id + " 数量不守恒，期初 " + before.count + "，增减 " + delta + "，期末 " + after.count);
    const next = { ...prev };
    for (const [k, value2] of Object.entries(after)) next[k] = { unit: u.id, value: value2 };
    history.set(key3, next);
  }
}
var numeral = (s) => /^\d+$/u.test(s) ? Number(s) : "零一二三四五六七八九十".indexOf(s.replace("两", "二"));
var cells4 = (line) => line.replace(/[\x60*\\]/gu, "").trim().slice(1, -1).split("|").map((x) => x.trim());
var alias = (s) => canon(s?.match(/(?:SCENE|SC|CHAR|PROP)_\d+(?:_[\p{L}\p{N}_]+)?/u)?.[0]);
function checkContinuity({ units, visible }) {
  const variants = sceneAliases(visible);
  const states2 = /* @__PURE__ */ new Map(), lights = /* @__PURE__ */ new Map(), sizes = /* @__PURE__ */ new Set(), totals2 = /* @__PURE__ */ new Map();
  const observations = [];
  const note = (code, message, line, evidence, severity = "review", unit) => observations.push({ code, message, line, evidence: evidence.slice(0, 500), severity, unit });
  let head;
  for (const [index, line] of visible.entries()) {
    if (!line.trim().startsWith("|")) {
      head = null;
      continue;
    }
    const row = cells4(line);
    if (!head) {
      head = row;
      continue;
    }
    if (/^:?-+/u.test(row[0])) continue;
    const get = (re) => row[head.findIndex((col) => re.test(col))];
    const location = alias(get(/^(?:场景|scene_id|scene$)/iu));
    const light2 = get(/主光|光源|^(?:source|key_light)$/iu);
    if (location && light2) {
      const key3 = get(/^(?:灯态(?:键)?(?:\s*[（(]light[)）])?|光照变体|lighting_id|key)$/iu) || "";
      const target = variants.get(location) || variantId(location);
      if (!lights.has(target)) lights.set(target, []);
      const entries2 = lights.get(target);
      if (entries2.some((e) => e.key === key3 && e.light !== light2))
        note("light_variant", location + " 同一场景键有多组主光，请分配灯态编号及适用镜号", index + 1, light2);
      entries2.push({ key: key3, light: light2, line: index + 1, temp: get(/色温|temperature/iu) });
    }
    const id = alias(row[0]);
    if (id.startsWith("CHAR_") && /手部/u.test(line) && /(?:用|戴|穿)[^，。；]{1,20}[，；][^，；]{2,18}(?:用|戴|穿)/u.test(line))
      note("identity_mix", id + " 局部资产可能同时描述多个角色，请逐人核对指甲、饰物和袖口", index + 1, row.slice(0, 4).join(" ").slice(0, 150));
    if (id.startsWith("PROP_") && /(?:高|长|宽|直径|尺寸)[约为 ]*[\d零一二三四五六七八九十]+(?:公分|厘米|毫米|cm|mm)/iu.test(line))
      sizes.add(id.split("_").slice(0, 2).join("_"));
  }
  let stateRows = 0;
  for (const u of units) {
    const add = (code, message, severity = "review", evidence = u.header) => note(code, message, u.headerLine, evidence, severity, u.id);
    if (u.postOnly) {
      if (/(?:^绑定图\s+@|\[Image\s+\d+\]|视频生成请求|^References @)/mu.test(u.prompt) || u.slotIds?.length)
        add("post_conflict", "后期卡含生成绑定或请求，须按生成单元核验", "blocker");
      continue;
    }
    const ledger = u.metadata.split("\n").find((line) => /(?:剪辑依据|跨镜状态)[：:]/u.test(line));
    trackStates(u, states2, (c, m) => add(c, m, "blocker", ledger), add);
    stateRows += u.editRecord?.states?.length || 0;
    const binding = u.prompt.split("\n")[0];
    const tag = u.editRecord?.light;
    const byKey = tag ? [...lights].filter(([, rows5]) => rows5.some((r) => canon(r.key) === canon(tag))) : [];
    const scene2 = alias(binding.match(/@SC(?:ENE)?_\d+[\p{L}\p{N}_]*/u)?.[0] || u.slotIds?.find((id) => /^SC(?:ENE)?_\d+/u.test(id))) || (u.modality === "t2v" && byKey.length === 1 ? byKey[0][0] : "");
    const records = lights.get(variantId(scene2)) || lights.get(base(scene2)) || [];
    const selected = tag ? records.filter((r) => canon(r.key) === canon(tag)) : records;
    const declared = canon(tag);
    if (variant(declared) && variant(scene2) && variantId(declared) !== variantId(scene2))
      add("light_mismatch", scene2 + " 挂图时段与灯态 " + tag + " 不符", "blocker");
    if (visible.some((line) => line.startsWith("> 全量包阅读版")) && tag && !selected.length && records.length && records.every((r) => r.key)) {
      add("light_missing", scene2 + " 灯态编号没有登记 " + tag + "，可用 " + records.map((r) => r.key).join("、"), "blocker");
    } else if (tag && !selected.length) add("light_unknown", scene2 + " 灯态编号没有登记 " + tag);
    if (!tag && records.length > 1 && records.every((e) => e.key)) add("light_pending", scene2 + " 缺适用灯态编号");
    if (selected.length === 1) {
      const ref = selected[0], current = u.metadata.match(/主光[：:=]\s*([^\n｜]+)/u)?.[1] || "";
      const temp = u.metadata.match(/色温[：:=]\s*(\d{3,5})K/iu)?.[1];
      const flip = (a, b) => a && b && a !== b;
      const direction = (re) => flip(ref.light.match(re)?.[0], current.match(re)?.[0]);
      const changed = direction(/[左右]/u) || direction(/[逆顺]光/u);
      if (changed && !/反打|反向机位|换机位|调光依据|光向变化依据/u.test(u.metadata))
        add("light_direction", "主光方向待核，灯表 L" + ref.line + " " + ref.light + " " + (ref.temp || "") + "，本镜 " + current + (temp ? " " + temp + "K" : "") + "。请核对机位与光源");
    }
    const source = u.prompt.match(/主光[：:]\s*([^，；。｜\n]+)/u)?.[1] || "";
    if (selected.length === 1 && /无[^；。]{0,6}灯泡/u.test(selected[0].light) && /灯泡/u.test(source) && !/无|未亮|熄灭/u.test(source))
      add("light_continuity", scene2 + " 主光与灯光表 L" + selected[0].line + " 疑似冲突", "review", selected[0].light + " / " + source);
    const actions = u.phases.map((p) => p.body).join("\n");
    if (/白炽灯/u.test(source) && /卤素灯/u.test(actions) || /卤素灯/u.test(source) && /白炽灯/u.test(actions))
      add("light_type", "主光与动作分别提及白炽灯和卤素灯，请核实是否同一光源", "review", source);
    for (const [, id] of actions.matchAll(/[大小]一号[^，。\n]{0,10}@(PROP_\d+)/gu)) {
      if (sizes.has(id)) add("prop_size", id + " 已登记尺寸，动作出现不同规格，请核对变体");
    }
    const prop = [...binding.matchAll(/@(PROP_\d+)/gu)].map((m) => m[1]);
    for (const [, text] of u.metadata.matchAll(/道具状态[：:]\s*([^｜|\n]+)/gu)) {
      const total = text.match(/^共\s*(\d+|[一二两三四五六七八九十])([只件个张条枚本])/u);
      if (total && prop.length === 1) totals2.set(prop[0] + total[2], { n: numeral(total[1]), id: u.id });
      const sale = text.match(/(?:带走|卖出|取走|拿走)(\d+|[一二两三四五六七八九十])([只件个张条枚本])，(?:摊余|剩余|还剩|余)(\d+|[零一二两三四五六七八九十])\2/u);
      if (sale) for (const id of prop) {
        const opening = totals2.get(id + sale[2]);
        if (opening && numeral(sale[1]) + numeral(sale[3]) > opening.n)
          add("stock_review", id + " 带走与余量之和超过 " + opening.id + " 登记的 " + opening.n + sale[2] + "，请核实补货或数量", "review", text);
      }
    }
  }
  return { stateRows, unitsWithStates: units.filter((u) => u.editRecord?.states?.length).length, lightKeys: lights.size, observations };
}

// dsh-plugin/src/production/turn-proof.mjs
var norm = (s) => String(s ?? "").normalize("NFKC").replace(/[\s\p{P}]/gu, (c, i, t) => c === "." && /\d/u.test(t[i - 1]) && /\d/u.test(t[i + 1]) ? c : "");
var off = (s) => /画外|旁白|\bOS\b/iu.test(s);
var same2 = (a, b) => a.speaker === b.speaker && !!a.voiceOver === !!b.voiceOver;
var key2 = (t) => JSON.stringify([t.speaker, !!t.voiceOver, norm(t.text)]);
var brief = (t) => t ? (t.id || "行" + t.line) + " " + (t.speaker || "未署名") + (t.voiceOver ? "画外" : "画内") : "结束";
function runs(turns) {
  const result = [];
  for (const t of turns) {
    const text = norm(t.text);
    if (!text) continue;
    const last = result.at(-1);
    if (last && same2(last, t)) last.text += text;
    else result.push({ ...t, text });
  }
  return result;
}
function originRows(raw) {
  const lines = raw.split(/\r?\n/u), found = [];
  let shot = "", fence2 = false, active = false;
  for (const [i, line] of lines.entries()) {
    if (/^\s*(?:\x60{3}|~~~)/u.test(line)) {
      fence2 = !fence2;
      continue;
    }
    if (fence2) continue;
    if (/^#{1,6}\s/u.test(line) && !/^#{1,6}\s+\**(?:镜头\s*|S)\d/u.test(line)) {
      active = /分镜剧本|逐镜剧本/u.test(line);
      shot = "";
    }
    const marker3 = line.match(/^\s*(?:#{1,6}\s*)?\**(?:镜头\s*|S)(\d+)\**\s*(?:[｜|]|$)/u);
    if (marker3) {
      shot = "S" + marker3[1];
      continue;
    }
    if (!shot || !active) continue;
    const m = line.match(/^\s*\**([\p{L}\p{N}·_]{1,32})\**\s*([（(][^）)]*[）)])?\s*[：:]\s*["“「『](.+)["”」』]\s*$/u);
    if (m && !/^(?:字卡|字幕|音效|拟音|画面|动作|配乐)$/u.test(m[1]))
      found.push({ speaker: m[1], text: m[3], voiceOver: off(m[2] || ""), line: i + 1, id: shot, continuation: /承接上一镜|接上镜|接前句/u.test(m[2]) });
  }
  const script = dialogueLines(raw);
  if (found.length && script.length && runs(found).map(key2).join("|") !== runs(script).map(key2).join("|")) {
    const a = runs(found), b = runs(script);
    const i = a.findIndex((v, j) => !b[j] || key2(v) !== key2(b[j]));
    found.conflict = "分镜与剧本或逐句表冲突，首个差异 " + brief(a[i < 0 ? a.length : i]) + " → " + brief(b[i < 0 ? a.length : i]);
  }
  return found.length ? found : script;
}
function compareSpeech(expected, actual, label2, failures, warnings) {
  const src = typeof expected === "string" ? originRows(expected) : expected;
  const pool = /* @__PURE__ */ new Map();
  for (const row of actual) pool.set(key2(row), (pool.get(key2(row)) || 0) + 1);
  let matched = 0, joined = 0;
  const source = src.map((t) => ({ ...t, text: norm(t.text) }));
  const exact2 = source.map((t, i) => {
    const k = key2(t), left2 = pool.get(k) || 0;
    if (left2) {
      matched++;
      pool.set(k, left2 - 1);
    }
    return !!left2;
  });
  for (let i = 1; i < source.length; i++) {
    const a = source[i - 1], b = source[i];
    if (!b.continuation || a.speaker !== b.speaker || !b.text || !a.text.endsWith(b.text)) continue;
    const prefix2 = a.text.slice(0, -b.text.length);
    if (prefix2 && actual.some((v, j) => same2(v, a) && norm(v.text) === prefix2 && actual[j + 1] && same2(actual[j + 1], b) && norm(actual[j + 1].text) === b.text)) {
      a.text = prefix2;
      joined++;
    } else if (exact2[i] && exact2[i - 1]) warnings.push(label2 + " " + brief(b) + " 承接的尾词已在前句出现，请核实重读或回声");
  }
  const left = runs(source), right = runs(actual);
  const textEqual = left.map((t) => t.text).join("") === right.map((t) => t.text).join("");
  const index = left.findIndex((t, i) => !right[i] || key2(t) !== key2(right[i]));
  const silent = typeof expected === "string" && /^(?:-\s*)?(?:全片|本片|本集)?(?:无对白且无旁白|无对白|无发声|纯默片)[。.]?\s*$/mu.test(expected) && !/[:：]\s*(?:\[|[“「])/u.test(expected) && !left.length && !right.length;
  const equal = !src.conflict && (silent || !!left.length && index < 0 && left.length === right.length);
  if (src.conflict) failures.push(label2 + " " + src.conflict);
  if (silent) return { expected: 0, actual: 0, matchedTurns: 0, continuations: 0, textEqual: true, aligned: true, silent: true };
  if (!left.length) {
    const lines = typeof expected === "string" ? expected.split(/\r?\n/u) : [];
    const names = lines.filter((s) => /^#+ /u.test(s)).slice(0, 6).map((s) => s.slice(0, 30));
    const candidates = lines.filter((s) => /[:：]\s*(?:\[|[“「])/u.test(s));
    failures.push(label2 + " 未识别可核对的发言，请提供分镜剧本或逐句剧本。扫描 " + names.join("、") + "，候选 " + candidates.length + " 句，未找到有效署名与正文，示例 " + (candidates[0] || "无").slice(0, 50));
  } else if (!equal) {
    const i = index < 0 ? left.length : index;
    let a = left[i], b = right[i];
    if (textEqual && a && b && same2(a, b)) {
      if (a.text.length < b.text.length) a = left[i + 1];
      else b = right[i + 1];
    }
    failures.push(label2 + " " + (textEqual ? "字面连续但发言人或画内外不符" : "投喂对白内容或顺序不符") + "，首个差异 " + brief(a) + " → " + brief(b));
  }
  const result = { expected: src.length, actual: actual.length, matchedTurns: matched, continuations: joined, textEqual, aligned: equal };
  if (textEqual) {
    let i = 0, offset = 0, end = right[0]?.text.length || 0, speakerConflicts = 0, routeConflicts = 0;
    for (const t of source) {
      const stop = offset + t.text.length;
      let wrongSpeaker = false, wrongRoute = false;
      while (offset < stop && i < right.length) {
        wrongSpeaker ||= right[i].speaker !== t.speaker;
        wrongRoute ||= !!right[i].voiceOver !== !!t.voiceOver;
        offset = Math.min(stop, end);
        if (offset === end) {
          i++;
          end += right[i]?.text.length || 0;
        }
      }
      if (wrongSpeaker) speakerConflicts++;
      if (wrongRoute) routeConflicts++;
    }
    Object.assign(result, { speakerConflicts, routeConflicts });
  }
  return result;
}
function nativeTurns(c) {
  const prompt = c.prompt || "", rows5 = [];
  let last = 0;
  for (const { index, end, text } of speechQuotes(prompt)) {
    const prefix2 = prompt.slice(last, index).split(/[。；\n]/u).at(-1);
    last = end;
    const on = prefix2.match(/(?:^|[，,])\s*([\p{L}\p{N}_·]+?)(?:以[^，]{1,16}入镜)?，嘴唇清晰张合.*开口说道[：:]\s*$/u);
    const vo = prefix2.match(/原生画外音，不驱动口型，([^，,]+)[，,]/u);
    if (on || vo) rows5.push({ id: c.id, speaker: (on || vo)[1], voiceOver: !!vo, text });
  }
  if (rows5.length) return rows5;
  if (c.speechWindows?.length) return c.speechWindows.map((w) => ({ ...w, id: c.id }));
  if (c.audio?.speechRoute === "post") return [{ id: c.id, speaker: c.audio.speaker, text: c.audio.dialogue, voiceOver: c.mode === "voice_over" }];
  return c.dialogue ? [{ id: c.id, speaker: c.speaker || "", text: c.dialogue, voiceOver: c.mode === "voice_over" }] : [];
}
function executableTurns(clips) {
  return clips.flatMap((c) => c.unit ? c.turns.map((t) => ({ ...t, id: c.id })) : nativeTurns(c));
}
function auditNativeTable(input, clips, failures, warnings) {
  const rows5 = /* @__PURE__ */ new Map();
  let cols = null, fence2 = false;
  for (const line of input.split(/\r?\n/u)) {
    if (/^\s*(?:\x60{3}|~~~)/u.test(line)) {
      fence2 = !fence2;
      cols = null;
      continue;
    }
    if (fence2 || !line.startsWith("|")) {
      cols = null;
      continue;
    }
    const cells6 = line.split("|").slice(1, -1).map((s) => s.replace(/[*\x60]/gu, "").trim());
    if (cells6.includes("镜号") && cells6.includes("原时长") && cells6.includes("生成时长") && cells6.includes("台词")) {
      cols = cells6;
      continue;
    }
    if (!cols) continue;
    const get = (k) => cells6[cols.indexOf(k)] || "";
    const id = get("镜号");
    if (!/^S\d+$/u.test(id)) continue;
    if (rows5.has(id)) failures.push(id + " 分镜表镜号重复");
    const parts2 = get("台词").split(/[；;]\s*(?=[\p{L}\p{N}·_]{1,32}[：:])/u);
    const turns = parts2.flatMap((p) => {
      const m = p.trim().match(/^([\p{L}\p{N}·_]{1,32})([（(][^）)]*[）)])?[：:](.+)$/u);
      return m ? [{ speaker: m[1], text: m[3], marked: !!m[2], voiceOver: off(m[2] || "") }] : [];
    });
    rows5.set(id, { turns, sec: parseFloat(get("原时长")), title: /标题卡|片名卡/u.test(get("原景别")) });
  }
  if (!rows5.size) return;
  let total = 0, mismatched = 0, short = 0, checked = 0;
  for (const c of clips) {
    const row = rows5.get(c.id);
    if (!row) continue;
    checked++;
    const { turns, sec, title } = row;
    const actual = nativeTurns(c);
    if (title && !turns.length && !/开口说道|原生画外音|声音设计[：:]|音轨[：:]/u.test(c.prompt)) {
      if (/(?:片名卡|标题卡)[：:]\s*[「“"]/u.test(c.prompt) && [...speechQuotes(c.prompt)].length === 1) {
        c.dialogue = "";
        c.mode = "none";
      }
      if (/仅.{1,16}入镜|手持.{1,12}[；，。]/u.test(c.prompt)) warnings.push(c.id + " 字卡夹带人物或持物动作，须独立排版");
    }
    if (!turns.length) {
      if (title && sec < 3) warnings.push(c.id + " 分镜表片名卡仅 " + sec + " 秒，建议独立排版并预留至少 3 秒");
      continue;
    }
    total += turns.length;
    const src = turns.map((t) => norm(t.text)).join("");
    if (norm(actual.map((t) => t.text).join("")) !== src) {
      failures.push(c.id + " 投喂台词与分镜表原词或顺序不同");
      continue;
    }
    let start = 0;
    const spans = actual.map((t) => {
      const from = start;
      start += norm(t.text).length;
      return { ...t, from, to: start };
    });
    start = 0;
    for (const [i, t] of turns.entries()) {
      const end = start + norm(t.text).length;
      const other = spans.find((v) => v.from < end && v.to > start && (v.speaker !== t.speaker || t.marked && v.voiceOver !== t.voiceOver));
      if (other) {
        mismatched++;
        const msg = c.id + " 第" + (i + 1) + "句分镜表声源 " + t.speaker + " 与投喂 " + (other.speaker || "未署名") + " 不符，请按发言轮次拆分";
        if (other.speaker) failures.push(msg);
        else warnings.push(msg);
      }
      start = end;
    }
    if (!c.speechWindows?.length && c.speechWindow == null) warnings.push(c.id + " 无逐句净发声窗，整段生成时长不能证明剪入可行");
    if (Number.isFinite(sec) && sec > 0 && c.editSec == null && c.durationSec > sec + 5e-4) {
      short++;
      if (speechBudget(src, sec).message) warnings.push(c.id + " 按分镜表原时长 " + sec + " 秒剪回可能截词，请给出取用和后配安排");
    }
  }
  if (short) warnings.push(short + " 个有声镜生成时长超过原时长，缺明确取用，时间线按全段估计");
  return { rows: rows5.size, checked, turns: total, speakerConflicts: mismatched, unmappedTrims: short };
}

// dsh-plugin/src/production/delivery-document.mjs
var deliverySchema = "film-delivery/v1";
var requireValue = (ok, key3) => {
  if (!ok) throw Error(deliverySchema + " 字段无效 " + key3);
};
var string = (v) => typeof v === "string" && !!v.trim();
var clock = (value2) => {
  const n = Math.round(value2 * 1e3);
  requireValue(Number.isFinite(value2) && value2 >= 0 && Number.isSafeInteger(n), "时码");
  return String(Math.floor(n / 6e4)).padStart(2, "0") + ":" + String(Math.floor(n / 1e3) % 60).padStart(2, "0") + "." + String(n % 1e3).padStart(3, "0");
};
var range3 = (pair2) => {
  requireValue(Array.isArray(pair2) && pair2.length === 2, "入出点");
  return pair2.map(clock).join("–");
};
function table2(lines, title, headers, rows5) {
  if (!rows5.length) return;
  lines.push("## " + title, "| " + headers.join(" | ") + " |", "|" + headers.map(() => "---").join("|") + "|");
  for (const row of rows5) {
    requireValue(row.every((v) => string(v) && !/[|\r\n]/u.test(v)), title);
    lines.push("| " + row.join(" | ") + " |");
  }
  lines.push("");
}
function renderDelivery(doc) {
  requireValue(doc?.schema === deliverySchema && Array.isArray(doc.units) && doc.units.length, "units");
  const lines = [doc.preamble || "", ""];
  table2(
    lines,
    "场景灯光登记表",
    ["场景 ID", "灯态", "主光", "色温", "反差", "光质", "阴影"],
    (doc.lights || []).map((l) => [l.scene, l.key, l.source, l.temperature, l.contrast, l.quality, l.shadow])
  );
  lines.push("## 分镜与视频生成提示词", "");
  for (const u of doc.units) {
    requireValue(/^U\d+$/u.test(u.id) && Number.isFinite(u.durationSec) && u.durationSec > 0 && (/^[\w.-]+@[\w.-]+$/u.test(u.vendor) || u.vendor === "post-edit" && u.modality === "title_card") && /^[a-z0-9_]+$/u.test(u.modality || "") && string(u.prompt) && !/^ {0,3}\x60{3}/mu.test(u.prompt), u.id || "单元");
    if (u.origin != null) requireValue(/^S\d+(?:–S\d+)?$/u.test(u.origin), "origin");
    lines.push(
      "### " + u.id + " [" + u.durationSec + "s] [vendor=" + u.vendor + "] [modality=" + u.modality + "]" + (u.origin ? " 原镜 " + u.origin : ""),
      "- 成片取用 " + range3(u.program),
      ...editNotes(u),
      u.metadata || "",
      "```text",
      u.prompt,
      "```",
      ""
    );
  }
  table2(
    lines,
    "后期遮罩与独立插入 post_masks",
    ["任务ID", "类型", "单元", "镜内", "成片入出", "区域", "叠加内容", "动作"],
    (doc.post_masks || []).map((j) => [
      j.id,
      j.kind,
      j.unit,
      range3(j.local),
      range3(j.program),
      Array.isArray(j.region) ? "对角坐标（" + j.region.join("，") + "）" : j.region,
      j.text,
      j.action
    ])
  );
  return lines.join("\n");
}
function checkNativeRef(doc, failures) {
  let checked = 0, mediaPending = 0;
  for (const u of doc.units) {
    if (!Object.hasOwn(u, "nativeRef")) continue;
    const ref = u.nativeRef;
    const error = (reason) => failures.push(u.id + " nativeRef " + reason);
    if (!string(ref?.prompt) || !Array.isArray(ref.references)) {
      error("缺少正文或有序引用表");
      continue;
    }
    checked++;
    const [head, ...lines] = u.prompt.split("\n");
    const bound = /^(?:绑定图 |References @)/u.test(head);
    const ids4 = bound ? [...head.matchAll(/@([\p{L}\p{N}_]+)/gu)].map((m) => m[1]) : [];
    const refs2 = ref.references;
    if (ids4.length !== refs2.length || new Set(ids4).size !== ids4.length || refs2.some((r, i) => r?.alias !== ids4[i] || !["Image " + (i + 1), "[Image " + (i + 1) + "]"].includes(r?.slot))) {
      error("绑定顺序、别名或 Image 槽位不一致");
      continue;
    }
    mediaPending += refs2.filter((r) => !r.media).length;
    const slots = new Map(refs2.map((r) => [r.alias, r.slot]));
    const expected = (bound ? lines.join("\n") : u.prompt).replace(/@([\p{L}\p{N}_]+)/gu, (raw, id) => slots.get(id) ?? raw);
    if (expected.trim() !== ref.prompt.trim()) error("原生投喂与绑定稿不一致，请核对发言人、原句、时窗和画面");
  }
  return checked ? { checked, mediaPending } : void 0;
}
function importCase(input) {
  requireValue(Array.isArray(input.units) && input.units.length, "units");
  const units = input.units.map((r) => {
    requireValue(r && string(r.uid) && Array.isArray(r.aliases) && Array.isArray(r.dialogue) && Array.isArray(r.segments), "单元结构");
    const shots = r.origin_shots;
    requireValue(Array.isArray(shots) && shots.length > 0 && shots.every((s) => /^S\d+$/u.test(s)), "origin_shots");
    const origin = shots.length === 1 ? shots[0] : shots.length === 2 ? shots.join("–") : void 0;
    return {
      id: r.uid,
      durationSec: r.dur,
      program: [r.start, r.end],
      origin,
      prompt: r.prompt,
      vendor: input.vendor?.profile,
      modality: input.project?.mode
    };
  });
  return { schema: deliverySchema, units };
}
function checkCase(input, clips, failures) {
  const near3 = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 5e-4;
  if (!near3(input.total_sec, clips.at(-1)?.endSec)) failures.push("单元 JSON 总时长与时码不符");
  for (const [i, r] of input.units.entries()) {
    const c = clips[i], id = r.uid;
    if (!c || c.id !== id) {
      failures.push(id + " 单元缺失或顺序不符");
      continue;
    }
    const refs2 = c.prompt.split("\n")[0].match(/@[\p{L}\p{N}_]+/gu) || [];
    if (refs2.length !== r.aliases.length || refs2.some((a, j) => a !== r.aliases[j]?.alias)) failures.push(id + " JSON 绑定顺序与投喂不符");
    if (c.phases.length !== r.segments.length || r.segments.some((s, j) => !near3(s?.t0, c.phases[j].start) || !near3(s?.t1, c.phases[j].end) || !r.origin_shots.includes(s.shot)))
      failures.push(id + " JSON 分段与动作窗或来源不符");
    if (r.dialogue.length !== c.speechWindows.length || r.dialogue.length !== c.turns.length)
      failures.push(id + " JSON 发言数、投喂或逐句发声窗不一致");
    for (const [j, d] of r.dialogue.entries()) {
      const w = c.speechWindows[j], t = c.turns[j];
      if (!w || !t || !["on", "vo", "sync"].includes(d?.mode) || d.speaker !== t.speaker || d.text !== w.text || d.mode === "vo" !== !!w.voiceOver || !near3(d.t0, w.start) || !near3(d.t1, w.end) || !r.origin_shots.includes(d.shot))
        failures.push(id + " JSON 第" + (j + 1) + "句与投喂的台词、声源、来源或时窗不符");
    }
  }
}

// dsh-plugin/src/production/story-precheck.mjs
function budgetCaps(formatType) {
  return formatType === "serial" ? { characters: 5, scenes: 4, props: 2 } : { characters: 3, scenes: 2, props: 2 };
}
var STORY_TIME = {
  actionCharsPerSecond: 12,
  dialogueCharsPerSecond: 4.2,
  monologueCharsPerSecond: 3.6
};
function listOf(value2) {
  return Array.isArray(value2) ? value2 : [];
}
function narrativeText(bible) {
  const narrative = bible?.five_act_narrative;
  if (typeof narrative === "string") return narrative;
  if (narrative && ACT_KEYS.some((k) => Object.hasOwn(narrative, k))) return ACT_KEYS.map((k) => narrative[k] || "").join("\n");
  if (narrative && Array.isArray(narrative.acts)) {
    return narrative.acts.map((act) => act?.body ?? act?.text ?? "").join("\n");
  }
  return typeof narrative?.body === "string" ? narrative.body : "";
}
function precheckStoryBible(bible, options = {}) {
  const failures = [], warnings = [];
  const formatType = options.formatType ?? bible?.project_setup?.format_type ?? "single";
  const caps = budgetCaps(formatType);
  for (const key3 of Object.keys(caps)) {
    const override = options.approvedBudget?.[key3];
    if (Number.isInteger(override) && override >= 0) caps[key3] = override;
  }
  const lock = bible?.project_setup?.budget_lock ?? {};
  for (const [field, key3] of [["a_tier_characters", "characters"], ["core_scenes", "scenes"], ["core_props", "props"]]) {
    if (lock[field] != null && (!Number.isInteger(lock[field]) || lock[field] < 0 || lock[field] > caps[key3]))
      failures.push({ rule: "BUDGET_LOCK", detail: field + " 非法或超过授权上限 " + caps[key3] });
  }
  const assets2 = bible?.world_and_assets ?? {};
  const characters = listOf(assets2.characters ?? assets2.a_tier_characters ?? bible?.characters);
  const scenes = listOf(assets2.core_scenes ?? bible?.core_scenes ?? bible?.scenes);
  const props = listOf(assets2.core_props ?? bible?.core_props);
  const inventory2 = listOf(assets2.props ?? bible?.props);
  if (!props.length && inventory2.length) failures.push({ rule: "CORE_PROPS_UNMAPPED", detail: "全量道具 " + inventory2.length + " 件，需列出 core_props，不能用总数代替核心道具预算" });
  if (!scenes.length) failures.push({ rule: "SCENE_UNREADABLE", detail: "未识别场景清单" });
  if (typeof bible?.era_env_lock === "string") failures.push({ rule: "ERA_LOCK_SHAPE", detail: "时代锁需提供 exact_era，不能用说明文字代替" });
  const counts = {
    characters: characters.length,
    scenes: scenes.length,
    props: props.length
  };
  if (counts.characters > (lock.a_tier_characters ?? caps.characters)) {
    failures.push({ rule: "BUDGET_CHARACTERS", detail: `${counts.characters} 超过 A 级人物上限` });
  }
  if (counts.scenes > (lock.core_scenes ?? caps.scenes)) {
    failures.push({ rule: "BUDGET_SCENES", detail: `${counts.scenes} 超过核心场景上限` });
  }
  if (counts.props > (lock.core_props ?? caps.props) || counts.props < 1) {
    failures.push({ rule: "BUDGET_PROPS", detail: `核心道具 ${counts.props} 件，必须是 1–2 件` });
  }
  const text = narrativeText(bible);
  const acts = bible?.five_act_narrative;
  if (acts && Object.hasOwn(acts, "acts") && !validActArray(acts.acts))
    failures.push({ rule: "NARRATIVE_INCOMPLETE", detail: "acts 需恰有五幕非空正文，标号时须按 1 至 5 连续排列" });
  if (acts && ACT_KEYS.some((k) => Object.hasOwn(acts, k)) && ACT_KEYS.some((k) => !String(acts[k] || "").trim()))
    failures.push({ rule: "NARRATIVE_INCOMPLETE", detail: "五幕缺少正文" });
  if (!text.trim()) failures.push({ rule: "NARRATIVE_UNREADABLE", detail: "缺少五幕正文，无法核验叙事与时长" });
  const { action, dialogue, monologue } = storyParts(text);
  const seconds3 = action / STORY_TIME.actionCharsPerSecond + dialogue / STORY_TIME.dialogueCharsPerSecond + monologue / STORY_TIME.monologueCharsPerSecond;
  const setup = bible?.project_setup ?? {};
  const declared = options.durationSec ?? options.duration_per_episode_sec ?? setup.duration_per_episode_sec;
  const perEpisode = Number(declared);
  const episodes = Math.max(1, Number(options.episodeCount ?? options.episode_count ?? setup.episode_count) || 1);
  if (declared != null && (!Number.isFinite(perEpisode) || perEpisode <= 0))
    failures.push({ rule: "INVALID_DURATION", detail: "单集秒数必须为正数" });
  if (Number.isFinite(perEpisode) && perEpisode > 0 || options.checkDuration) {
    const target = (Number.isFinite(perEpisode) && perEpisode > 0 ? perEpisode : 90) * episodes;
    if (seconds3 < target * 0.85 || seconds3 > target * 1.15) {
      const structured2 = acts && (validActArray(acts.acts) || ACT_KEYS.every((k) => String(acts[k] || "").trim()));
      const timingIssues = structured2 && !options.strictDuration ? warnings : failures;
      timingIssues.push({ rule: "WORD_COUNT", detail: `估算 ${Math.round(seconds3)} 秒，目标 ${Math.round(target * 0.85)}–${Math.round(target * 1.15)} 秒` });
    }
  }
  if (hasShotVocabulary(text)) {
    failures.push({ rule: "SHOT_VOCAB", detail: "正文出现场次号、内外景或景别运镜词" });
  }
  const era = String(bible?.era_env_lock?.exact_era ?? "").trim();
  if (vagueEra(era)) {
    failures.push({ rule: "VAGUE_ERA", detail: [`exact_era=${era || "空"}`, shortYearHint(era)].filter(Boolean).join("。") });
  }
  const tech = bible?.era_env_lock?.era_tech_rules ?? {};
  const dialogueRules = bible?.era_env_lock?.era_dialogue_rules ?? {};
  const blacklist = listOf(tech.anachronism_blacklist);
  const slang = listOf(dialogueRules.forbidden_modern_slang);
  const hit = [...blacklist, ...slang].filter((word2) => word2 && text.includes(word2));
  if (hit.length) {
    failures.push({ rule: "ERA_LEXICON", detail: `命中 ${hit.join("、")}` });
  }
  const missingProjectFields = ["version", "visual_events", "asset_bible", "character_bios"].filter((k) => bible?.[k] == null);
  return { ok: failures.length === 0, failures, warnings, counts, inventoryProps: inventory2.length, estimatedSeconds: seconds3, missingProjectFields };
}
function findBible(text) {
  if (isReading(text)) return readProject(text).bible;
  for (const block of text.matchAll(/^ {0,3}\x60{3}json[ \t]*\r?\n([\s\S]*?)^ {0,3}\x60{3}[ \t]*\r?$/gimu)) {
    try {
      const obj = JSON.parse(block[1]);
      if (obj?.five_act_narrative) return obj;
    } catch {
    }
  }
}
function scriptLocks(bible) {
  const era = bible?.era_env_lock;
  return {
    character_bios: bible?.character_bios,
    anachronismBlacklist: era?.era_tech_rules?.anachronism_blacklist,
    forbiddenSlang: era?.era_dialogue_rules?.forbidden_modern_slang ?? era?.era_dialogue_rules?.forbidden_terms
  };
}

// dsh-plugin/src/production/literary-review.mjs
var literaryGuide = "文学复核逐项给出场次、原句与反证。区分当前已持有数、未来打算及角色误会，检查数量揭示时点。对照成长经历、职业、性格与压力下的选择，核对可见触发。重复和齐声分别检验是否有铺垫、回扣或人物转变。原作争议单列，不因审美偏好判硬错。保真保留原话、声源和人物关系。仅在用户明确授权的改编范围内提出有依据的替代及影响，锁定项不动。";
function literaryQuestions(turns, bios) {
  const questions = [], phrases = /* @__PURE__ */ new Map();
  const add = (kind, t, question, extra) => questions.push({
    kind,
    line: t.line,
    speaker: t.speaker,
    quote: t.text,
    locked: !!t.locked,
    question,
    ...extra
  });
  for (const t of turns) {
    if (/齐声|同声|众人|合声|异口同声/u.test(t.speaker))
      add("chorus", t, "齐声是否已有共同动机和动作铺垫，是否需要保留人物各自的反应？");
    if (/正好|刚好|每.{0,3}一[个只件张条份]|一.{1,3}一[个只件张条份]/u.test(t.text))
      add("quantity", t, "把当时已到手的数量与分配目标逐项对照，这句话是打算、误会还是事实？");
    const bio = Array.isArray(bios) ? bios.find((b) => b?.name === t.speaker) : bios?.[t.speaker];
    const trait = String(bio?.profile ?? bio?.personality ?? "").match(/怯生生|怕生|内向|腼腆|胆怯|沉默寡言/u)?.[0];
    if (trait && /就要|快来|来买|您看|您试|试试|选这个|买这个/u.test(t.text))
      add("character_choice", t, "小传中的性格与这次主动开口之间，能否从已有情境看出触发原因？", { trait });
    for (const phrase2 of new Set(t.text.split(/[。！？，、…；!?.,]/u).filter((p) => p.length >= 4))) {
      const ending = phrase2.slice(-5);
      const key3 = t.speaker + "\n" + ending, first = phrases.get(key3);
      if (first && first.line !== t.line) add("repetition", t, "相同句尾再次出现后，信息或关系是否有变化？核实是回扣还是重复说明。", { firstLine: first.line, phrase: ending });
      else phrases.set(key3, t);
    }
  }
  return questions;
}

// dsh-plugin/src/production/script-precheck.mjs
var LITERARY = /竟然|倘若|宛如|不可理喻|毋庸置疑|显而易见|罢了|不禁/;
function precheckScript(script, locks = {}) {
  const failures = [], warnings = [];
  const text = String(script ?? "");
  const turns = dialogueLines(text);
  const markedLocks = turns.some((t) => t.locked);
  if (!turns.length && !locks.allowSilent) failures.push({ rule: "DIALOGUE_UNREADABLE", detail: "未识别到发言，无法核验对白。已确认的无对白剧本可设置 allowSilent" });
  if (!markedLocks && locks.lockedDialogueLines?.some((n) => !turns.some((t) => t.line === n)))
    failures.push({ rule: "LOCKED_LINE_MISSING", detail: "锁定行未匹配到对白，请按原文物理行号核对" });
  for (const item of turns) {
    const words = speechLength(item.text);
    const notices = item.voiceOver || item.locked || !markedLocks && locks.lockedDialogueLines?.includes(item.line) ? warnings : failures;
    if (words > 18) {
      notices.push({ rule: "DIALOGUE_TOO_LONG", line: item.line, detail: `${words} 字：${item.text}` });
    }
    if (LITERARY.test(item.text)) {
      notices.push({ rule: "LITERARY_DICTION", line: item.line, detail: item.text });
    }
  }
  const rows5 = scriptRows(text.split(/\r?\n/u));
  for (const [rule, words] of [["FORBIDDEN_SLANG", locks.forbiddenSlang], ["ANACHRONISM", locks.anachronismBlacklist]]) {
    for (const word2 of words ?? []) {
      const hit = word2 && rows5.find((row) => row.raw.includes(word2));
      if (hit) failures.push({ rule, line: hit.index + 1, detail: word2 });
    }
  }
  const questions = literaryQuestions(turns, locks.character_bios);
  return {
    ok: failures.length === 0,
    failures,
    warnings,
    ...questions.length ? { literaryQuestions: questions } : {},
    ...locks.lockedDialogueLines?.length ? { lockSource: markedLocks ? "inline" : "lines" } : {},
    dialogueCount: turns.filter((t) => !t.voiceOver).length,
    voiceOverCount: turns.filter((t) => t.voiceOver).length,
    speechCount: turns.length,
    lockedCount: turns.filter((t) => t.locked || !markedLocks && locks.lockedDialogueLines?.includes(t.line)).length
  };
}

// dsh-plugin/src/production/handoff-check.mjs
var sections = {
  故事圣经: /故事圣经|story[-_ ]bible/iu,
  独立审查: /^(?:[一二三四五六七八九十0-9]+[、. ]\s*)?(?:gate\s*0|独立审查)|gate0-reviewer/iu,
  节拍或大纲: /节拍|大纲/u,
  场次剧本: /^(?!.*(?:质检|审核|复盘|附录)).*(?:场次剧本|分场剧本|拍摄剧本|screenwriter|(?:^|、)剧本(?:正文)?$)/iu,
  剧本质检: /剧本质检|剧本逻辑质检|script-qc/iu,
  资产清单: /资产(?:表|清单|提取|登记)|asset-lead/iu,
  双语提示: /双语|生图提示/u,
  分镜: /分镜|storyboard/iu
};
var clean3 = (s) => s.replace(/[*\x60]/gu, "").trim();
function gateCheck(lines, bible, failures, warnings) {
  const sources = [];
  const collect = (v) => {
    if (typeof v === "string") sources.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  for (const [key3, value2] of Object.entries(bible ?? {}))
    if (!["state_transitions", "character_bios", "story_body"].includes(key3)) collect(value2);
  const acts = namedActs(bible?.five_act_narrative);
  const scope = { DRAMA_SLOW_OPENING: ACT_KEYS[0], DRAMA_FLAT_ENDING: ACT_KEYS[4] };
  const seen = /* @__PURE__ */ new Set(), invalid = [];
  let evidence = -1, verified = 0;
  for (const raw of lines) {
    if (!raw.trim().startsWith("|")) continue;
    const cells6 = raw.trim().split("|").map(clean3);
    const header = cells6.findIndex((c) => /evidence|证据|依据|支撑原文/iu.test(c));
    const rule = cells6.find((c) => GATE0_RULES.includes(c));
    if (!rule) {
      if (header >= 0) evidence = header;
      continue;
    }
    if (seen.has(rule)) warnings.push("Gate 0 重复规则 " + rule);
    seen.add(rule);
    if (cells6.includes("FAIL")) failures.push("Gate 0 " + rule + " 明确未通过");
    else if (!cells6.includes("PASS")) warnings.push("Gate 0 " + rule + " 未给出有效结论");
    const value2 = cells6[evidence] || "";
    const strings = scope[rule] ? [acts?.[scope[rule]]] : sources;
    if ([...value2].length < 2 || [...value2].length > 60 || !strings.some((s) => typeof s === "string" && s.includes(value2)))
      invalid.push(rule);
    else verified++;
  }
  const absent = GATE0_RULES.filter((id) => !seen.has(id));
  if (absent.length) warnings.push("Gate 0 缺少规则 " + absent.join("、"));
  if (invalid.length) warnings.push("Gate 0 证据需从单个原文字段连续摘录 2–60 字，说明另列。请复核 " + invalid.join("、"));
  return { rules: seen.size, verified };
}
function verifyBodies(lines, bible, warnings, failures) {
  const marks = lines.flatMap((s, i) => {
    const m = s.match(/^(?:#{2,5}\s+|\*\*)第\s*([一二三四五六七八九\d]+)\s*幕/u);
    return m ? [{ i, n: "一二三四五".indexOf(m[1]) + 1 || Number(m[1]) }] : [];
  });
  if (!marks.length) {
    warnings.push("未识别可与附录核对的五幕正文");
    return 0;
  }
  if (marks.length !== 5 || marks.some(({ n }, i) => n !== i + 1)) failures.push("正文五幕缺项、重复或顺序不正确");
  const acts = namedActs(bible?.five_act_narrative);
  let verified = 0;
  for (const { i, n } of marks) {
    let body = "";
    for (let j = i + 1; j < lines.length; j++) {
      if (/^(?:\*\*第|##|---|[-*]\s+\*{0,2}(?:节拍表|节拍清单|大纲))/u.test(lines[j])) break;
      body += lines[j].trim();
    }
    if (!body) failures.push("第" + n + "幕正文为空");
    else if (acts?.[ACT_KEYS[n - 1]] && body !== acts[ACT_KEYS[n - 1]].replace(/\r?\n/gu, ""))
      warnings.push("第" + n + "幕正文与故事 JSON 不一致");
    else if (acts?.[ACT_KEYS[n - 1]]) verified++;
  }
  return verified;
}
function checkHandoff(input, parsed, all, failures, warnings, spec) {
  if (typeof input !== "string") {
    if (all) failures.push("全案检查需要含章节和故事附录的 Markdown，结构化制片包请使用 --full");
    return;
  }
  const { visible } = parsed ?? splitUnits(input.split(/\r?\n/u));
  const heads = visible.flatMap((raw, i) => /^#{1,3}\s+/u.test(raw) ? [{ i, title: clean3(raw.replace(/^#+\s+/u, "")) }] : []);
  const find = (re) => heads.find((h) => re.test(h.title));
  const gate = find(sections.独立审查);
  if (!all && !gate && !find(sections.故事圣经) && !find(/全案交付包|全量交付包/u)) return;
  for (const [name2, re] of Object.entries(sections)) {
    if (name2 === "双语提示" && spec?.assets > 0 && spec.bilingual >= spec.assets && !spec.missingBilingual?.length) continue;
    if (!find(re)) failures.push("全案缺少章节 " + name2);
  }
  const bible = findBible(input);
  const story = bible ? precheckStoryBible(bible) : null;
  if (!story) warnings.push("全案缺少可解析的故事圣经 JSON，无法核验五幕及审查依据");
  else for (const error of story.failures) failures.push("故事 " + error.rule + " " + error.detail);
  const storyHead = find(sections.故事圣经);
  const storyEnd = heads.find((h) => h.i > storyHead?.i && /^##\s/u.test(visible[h.i]))?.i;
  const verifiedActs = verifyBodies(storyHead ? visible.slice(storyHead.i, storyEnd) : [], bible, warnings, failures);
  const lists = heads.filter((h) => /^(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:逐句台词|对白清单|台词清单|逐句对白|对白汇总)(?:$|[（(：:])/u.test(h.title));
  if (lists.length && find(sections.场次剧本)) {
    const turns = dialogueLines(input);
    for (const h of lists) {
      const end2 = heads.find((next) => next.i > h.i)?.i;
      const ledger = dialogueLines(visible.slice(h.i + 1, end2).join("\n"));
      if (!ledger.length) warnings.push("未识别可比对的台词清单，请核对场次剧本");
      else if (ledger.length !== turns.length || ledger.some((t, i) => t.speaker !== turns[i].speaker || t.text !== turns[i].text || !!t.voiceOver !== !!turns[i].voiceOver))
        warnings.push("台词清单与场次剧本逐句内容、声源或顺序不符，按场次剧本计数");
    }
  }
  const script = precheckScript(input, {
    ...scriptLocks(bible),
    allowSilent: !!find(/剧本.*(?:无对白|无声剧本)|^无对白剧本$/u)
  });
  for (const row of script.failures) failures.push("剧本 " + (row.line ? "L" + row.line + " " : "") + row.rule + " " + row.detail);
  for (const row of script.warnings) warnings.push("剧本 L" + row.line + " " + row.rule + " " + row.detail);
  const end = heads.find((h) => h.i > gate?.i && /^##\s/u.test(visible[h.i]))?.i;
  const gate0 = gateCheck(gate ? visible.slice(gate.i, end) : [], bible, failures, warnings);
  return { story: story?.ok ?? null, ...isReading(input) ? { actSource: "正文回读", readActs: verifiedActs, verifiedActs: 0 } : { verifiedActs }, gate0, script: script.ok, speech: script.speechCount, literaryQuestions: script.literaryQuestions || [] };
}

// dsh-plugin/src/exporters/copy-prompt.mjs
import { createHash as createHash4 } from "node:crypto";
var list5 = (v) => Array.isArray(v) ? v : [];
var esc = (v) => String(v).replace(/[.*+?^$()|[\]{}\\]/gu, "\\$&");
var safe = (v) => String(v ?? "").normalize("NFKC").replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/gu, "");
var hash2 = (v) => createHash4("sha256").update(v).digest("hex");
var prefix = { characters: "CHAR", character: "CHAR", scenes: "SCENE", scene: "SCENE", props: "PROP", prop: "PROP", keyframe: "FRAME", layout: "LAYOUT", detail: "DETAIL", variant: "VAR" };
var quotes3 = /“[^”\n]*”|「[^」\n]*」|"[^"\n]*"|<d>[\s\S]*?<\/d>/giu;
var token = /@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu;
var plain = (s) => s.replace(quotes3, "");
function assetAlias(ref) {
  const kind = prefix[ref.kind] || "ASSET";
  const key3 = safe(ref.id);
  const short = key3.match(/^(?:CHAR|SCENE|PROP|C|S|P)?_?(\d+)$/iu);
  const code = short ? short[1].padStart(2, "0") : key3.replace(new RegExp("^" + kind + "_", "iu"), "");
  const name2 = safe(ref.name);
  return code && name2 ? "@" + kind + "_" + code + "_" + Array.from(name2).slice(0, 18).join("") : "";
}
function bindingRows(seg) {
  const route = seg.frame_continuity?.input;
  const frames = route === "pair" || seg.mode === "start_end" ? ["start", "end"] : route === "previous_end" ? ["previous"] : route === "first" || seg.mode === "i2v" ? ["start"] : [];
  if (!frames.length) return ["t2v", "v2v"].includes(seg.mode) ? [] : list5(seg.reference_list);
  return frames.map((type, i) => {
    const id = type === "previous" ? seg.previous_id || seg.frame_continuity?.start_frame_ref?.replace(/^@|_尾帧$/gu, "") : seg.shot_id;
    const name2 = type === "start" ? "首帧" : "尾帧";
    const [zh, en] = { start: ["首帧静帧", "start frame still"], end: ["尾帧静帧", "end frame still"], previous: ["上一镜尾帧", "previous shot end frame"] }[type];
    return {
      id: id && id + "_" + (type === "start" ? "A" : "B"),
      name: name2,
      kind: "keyframe",
      source_id: seg.frame_sources?.[i]?.id,
      slot: "@（" + zh + "）",
      alternate: "@（" + en + "）"
    };
  });
}
function aliasErrors(text, bindings) {
  const errors = [];
  const [head, ...lines] = String(text ?? "").split("\n");
  const body = plain(lines.join("\n"));
  const ids4 = bindings.map((b) => b.alias);
  if (new Set(ids4).size !== ids4.length) errors.push("首行重复挂图");
  if (ids4.length && !body.replace(token, "").replace(/[\s\p{P}\p{S}]/gu, "")) errors.push("内联位置只有清单，缺少画面正文");
  if (ids4.length && !["绑定图 ", "References "].some((k) => head === k + ids4.join(" ｜ "))) errors.push("正文首行固定资产绑定缺失或顺序错误");
  for (const a of ids4) if (!(body.match(token) || []).includes(a)) errors.push("正文缺少内联 " + a);
  for (const a of plain(String(text ?? "")).match(token) || []) if (!ids4.includes(a)) errors.push("正文出现未绑定资产 " + a);
  if (/@（(?:人物参考图|资产参考图|(?:character|asset) reference image|首帧静帧|上一镜尾帧|尾帧静帧|(?:start frame|end frame) still|previous shot end frame)）/iu.test(body)) errors.push("正文残留匿名挂图槽位");
  return [...new Set(errors)];
}
function copyPayload(seg, source = seg.compiled_prompt, lang = seg.prompt_dialect?.lang) {
  const native = String(source ?? "");
  const rows5 = bindingRows(seg).map((r) => ({ ...r, alias: assetAlias(r) }));
  const errors = [];
  if (!rows5.length) return { text: native, rows: rows5, errors: aliasErrors(native, []) };
  if (["i2v", "start_end"].includes(seg.mode) && list5(seg.reference_list).length) errors.push("帧输入与普通挂图不能混用");
  const byPhrase = /* @__PURE__ */ new Map();
  const bind = (s, r, slot) => {
    if (!s) return;
    if (!byPhrase.has(s)) byPhrase.set(s, /* @__PURE__ */ new Map());
    byPhrase.get(s).set(r.alias, { r, slot });
  };
  for (const r of rows5) {
    if (!r.alias || /[/\\]|:\/\/|[\r\n]/u.test(r.id) || /^参考图\s*\d+$/u.test(r.name)) errors.push("缺少真实资产编号或短名 " + (r.id || ""));
    const names = r.kind === "keyframe" ? [] : [...new Set([r.prompt_name, r.name].filter(Boolean))];
    for (const slot of [r.slot, r.alternate].filter(Boolean)) {
      bind(slot, r, true);
      for (const name2 of names) for (const sep of ["", " "]) bind(slot + sep + name2, r, true);
    }
    for (const name2 of names) bind(name2, r, false);
  }
  if (new Set(rows5.map((r) => r.alias)).size !== rows5.length) errors.push("同镜资产别名冲突，须使用不同编号");
  const phrases = [...byPhrase.keys()].sort((a, b) => b.length - a.length);
  if (!phrases.length) return { text: native, rows: rows5, errors: [...errors, "缺少可内联的命名或槽位"] };
  const matcher = new RegExp(quotes3.source + "|" + phrases.map((x) => (/^[a-z0-9]/iu.test(x) ? "(?<![a-zA-Z0-9_])" : "") + esc(x) + (/[a-z0-9]$/iu.test(x) ? "(?![a-zA-Z0-9_])" : "")).join("|"), "gu");
  const seen = /* @__PURE__ */ new Set(), patches = [];
  const body = native.replace(matcher, (part, pos) => {
    const candidates = byPhrase.get(part);
    if (!candidates) return part;
    const choices = [...candidates.values()];
    if (choices.length > 1 && choices.every((v) => v.slot) && !part.startsWith("@（")) errors.push("厂商槽位重复 " + part);
    if (choices.length > 1 && !choices.some((v) => v.slot) && choices.some((v) => !seen.has(v.r.alias))) errors.push("同名资产首次出现无法区分，请明确槽位 " + part);
    const item = choices.length === 1 ? choices[0] : choices.find((v) => v.slot && !seen.has(v.r.alias));
    if (!item || !item.slot && seen.has(item.r.alias)) return part;
    const alias2 = item.r.alias;
    seen.add(alias2);
    const replacement2 = alias2 + (/^[\p{L}\p{N}_]/u.test(native.slice(pos + part.length)) ? " " : "");
    patches.push([alias2, part, replacement2.length - alias2.length]);
    return replacement2;
  });
  const text = (lang === "en" ? "References " : "绑定图 ") + rows5.map((r) => r.alias).join(" ｜ ") + "\n" + body;
  errors.push(...aliasErrors(text, rows5));
  const data = { hash: hash2(text), native: hash2(native), names: rows5.map((r) => r.alias), manifest: seg.production_note?.reference_list?.join("；"), patches };
  return { text, rows: rows5, errors, receipt: "<!-- film-bind " + Buffer.from(JSON.stringify(data)).toString("base64") + " -->" };
}
function readCopy(header, text) {
  const match = header.match(/<!-- film-bind ([A-Za-z0-9+/=]+) -->/u);
  if (!match && !/^(?:绑定图 |References @)/u.test(text) && !header.includes("固定别名校验")) return { prompt: text };
  try {
    const data = JSON.parse(Buffer.from(match[1], "base64").toString());
    if (data.manifest && data.manifest !== header.match(/挂图清单[：:](.*)/u)?.[1]) throw Error();
    if (data.hash !== hash2(text) || aliasErrors(text, data.names.map((alias2) => ({ alias: alias2 }))).length) throw Error();
    let i = 0;
    const prompt = text.slice(text.indexOf("\n") + 1).replace(new RegExp(quotes3.source + "|" + token.source + " ?", "gu"), (word2) => {
      if (!word2.startsWith("@")) return word2;
      const [alias2, original, space] = data.patches[i++];
      if (word2.trimEnd() !== alias2) throw Error();
      return original + word2.slice(alias2.length + space);
    });
    if (hash2(prompt) !== data.native || i !== data.patches.length) throw Error();
    return { prompt, copy_prompt: text };
  } catch {
    return { prompt: text, unitIssues: [{ code: "copy_binding", severity: "blocker", message: "投喂正文固定别名或内容已改变，须从核准稿重新编译并复核" }] };
  }
}
function prepareCopies(pack) {
  const byId = /* @__PURE__ */ new Map(), byAlias = /* @__PURE__ */ new Map(), issues = [];
  for (const group of pack.video_prompt_groups) for (const seg of group.segments) {
    const payload = copyPayload(seg);
    const problems = [...payload.errors];
    const actual = new Set(payload.rows.map((r) => r.id));
    for (const id of list5(seg.required_reference_ids)) if (!actual.has(id)) problems.push("缺少实际参考图绑定 " + id);
    if (seg.copy_bindings?.length && !seg.copy_prompt) problems.push("缺少可复制绑定正文");
    for (const row of payload.rows) {
      if (byId.has(row.id) && byId.get(row.id) !== row.alias || byAlias.has(row.alias) && byAlias.get(row.alias) !== row.id) problems.push("全片资产编号或别名不一致 " + row.alias);
      byId.set(row.id, row.alias);
      byAlias.set(row.alias, row.id);
    }
    if (seg.copy_prompt != null && seg.copy_prompt !== payload.text) problems.push("固定别名正文与核准槽位不一致，请重新编译");
    if (seg.copy_bindings != null && JSON.stringify(seg.copy_bindings) !== JSON.stringify(payload.rows)) problems.push("绑定表与实际上传清单不一致");
    seg.copy_prompt = payload.text;
    seg.copy_bindings = payload.rows;
    seg.copy_receipt = payload.receipt;
    if (seg.translation) {
      const translated = copyPayload(seg, seg.translation.text, seg.translation.lang);
      problems.push(...translated.errors);
      if (seg.translation.copy_prompt != null && seg.translation.copy_prompt !== translated.text) problems.push("译文绑定已修改，须重新编译");
      seg.translation.copy_prompt = translated.text;
      seg.translation.copy_receipt = translated.receipt;
    }
    if (problems.length) {
      seg.format_check = { ...seg.format_check, ok: false, errors: [.../* @__PURE__ */ new Set([...list5(seg.format_check?.errors), ...problems])] };
      seg.status = "failed";
      issues.push(...problems.map((x) => seg.shot_id + " " + x));
    }
  }
  if (issues.length) {
    pack.format_check = { ok: false, errors: [.../* @__PURE__ */ new Set([...list5(pack.format_check?.errors), ...issues])] };
    pack.draft = true;
    if (pack.compile_summary) pack.compile_summary.passed = pack.video_prompt_groups.flatMap((g) => g.segments).filter((s) => s.format_check?.ok).length;
  }
  return pack;
}

// dsh-plugin/src/production/import-annex.mjs
function readAnnex(text, units) {
  const byId = new Map(units.map((u) => [u.id, u])), errors = [], masks = [];
  const seen = /* @__PURE__ */ new Set(), keys2 = /* @__PURE__ */ new Set();
  const eq = (x, y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 5e-4;
  let active = "", fence2 = false, lines = [];
  for (const line of text.split(/\r?\n/u)) {
    if (!fence2) {
      if (/^\s*(?:\x60{3}|~~~)/u.test(line)) {
        fence2 = true;
        lines = [];
        if (!/^\s*\x60{3}json\s*$/iu.test(line)) active = "";
      } else if (/^(?:#{1,5}\s*|(?:<|&lt;)summary(?:>|&gt;))附录[^。]*(?:剪辑附录|后期遮罩)/u.test(line) && !/示例|样例/u.test(line))
        active = /后期遮罩/u.test(line) ? "required_masks" : "source_takes";
      else if (line.trim()) active = "";
      continue;
    }
    if (!/^\s*(?:\x60{3}|~~~)\s*$/u.test(line)) {
      if (active) lines.push(line);
      continue;
    }
    fence2 = false;
    if (!active) continue;
    const kind = active;
    active = "";
    let d;
    try {
      d = JSON.parse(lines.join("\n"));
    } catch {
    }
    if (!Array.isArray(d?.[kind])) {
      errors.push("附录 " + kind + " 无法解析");
      continue;
    }
    if (kind === "source_takes") {
      if (d.total_source_sec != null && !eq(d.total_source_sec, units.reduce((s, u) => s + u.durationSec, 0)) || d.total_edit_sec != null && !eq(d.total_edit_sec, units.reduce((s, u) => s + u.endSec - u.startSec, 0))) errors.push("剪辑附录声明总长与逐单元累计不符");
      if (d.source_takes.length !== units.length || d.total_units != null && d.total_units !== units.length) errors.push("剪辑附录单元数不符");
    } else if (d.total_masks != null && d.total_masks !== d.required_masks.length) errors.push("遮罩附录任务数不符");
    for (const r of d[kind]) {
      const u = byId.get(r?.unit_id);
      if (!u) {
        errors.push(kind + " 附录缺少有效单元");
        continue;
      }
      if (kind === "source_takes") {
        if (seen.has(u.id)) errors.push(u.id + " 剪辑附录重复");
        seen.add(u.id);
        if (!eq(r.source_sec, u.durationSec) || !eq(r.program_in, u.startSec) || !eq(r.program_out, u.endSec) || !eq(r.edit_sec, u.endSec - u.startSec) || !eq(r.source_out - r.source_in, r.edit_sec) || ![r.source_in, r.source_out].every(Number.isFinite))
          errors.push(u.id + " 剪辑附录与单元时长、素材入出点或成片时码不符");
        u.annex = { takes: [[r.source_in, r.source_out]], requiredMasks: r.requiredMasks, origin: r.orig_shot };
      } else {
        const { mask_id: id, region, local_start_sec: a, local_end_sec: b, program_start_sec: x, program_end_sec: y } = r;
        if (typeof id !== "string" || !id.trim() || keys2.has(id) || !Array.isArray(region) || region.length !== 4 || !region.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) || region[2] <= region[0] || region[3] <= region[1] || ![a, b, x, y].every(Number.isFinite) || a < 0 || b <= a || y > u.endSec + 5e-4 || !eq(u.startSec + a, x) || !eq(u.startSec + b, y)) {
          errors.push(u.id + " 遮罩附录任务重复、坐标或时窗无效");
          continue;
        }
        keys2.add(id);
        masks.push([u, { target: id, action: String(r.label || r.target_type || ""), text: r.text || "", region: JSON.stringify(region), start_sec: a, end_sec: b }]);
      }
    }
  }
  if (active && fence2) errors.push("附录 JSON 未闭合");
  return { errors, masks };
}

// dsh-plugin/src/production/import-speech.mjs
var os = /画外音|[（(]\s*画外(?:[·，,]|\s*[）)])|旁白|\bOS\b/iu;
var cue2 = /(?<![\d.])(\d+(?::\d+)?(?:\.\d+)?(?:[ \t]*(?:s|秒))?)\s*[-–—~至]\s*(\d+(?::\d+)?(?:\.\d+)?(?:[ \t]*(?:s|秒))?)(?![\d.])/giu;
var norm2 = (t) => t.replace(/[\s，。！？、,.!?…]/gu, "");
function explicitRange(prefix2, u) {
  const m = [...prefix2.matchAll(cue2)].filter((m2) => /[:秒s]/iu.test(m2[0])).at(-1);
  if (!m) return;
  const start = timeValue(m[1]), end = timeValue(m[2]);
  if (!/(?:成片|全片|绝对时码)\s*[：:]?\s*$/u.test(prefix2.slice(0, m.index))) return { start, end };
  const segment = u.segments?.find((s) => s.program[0] <= start && s.program[1] >= end);
  if (u.segments?.length && !segment) return { start: NaN, end: NaN };
  const offset = segment ? segment.source[0] - segment.program[0] : -u.startSec;
  return { start: Number((start + offset).toFixed(3)), end: Number((end + offset).toFixed(3)) };
}
function timedSpeech(u, turns, cast, add, script = []) {
  const windows = [];
  const phases = u.phases?.[0]?.offset != null ? u.phases : phaseWindows(u.prompt);
  const instructions = (u.metadata || "").replace(/[\x60*\\]/gu, "");
  const declared = [];
  for (const line of instructions.split("\n")) {
    const row = line.match(/^\s*[-*]?\s*([\p{L}\p{N}·_]{0,20})\s*(\[(?:对白|OS(?:\/画外音)?|画外音|旁白)\])?\s*[（(]/iu);
    if (!row) continue;
    for (const { text, index } of speechQuotes(line)) {
      const range4 = explicitRange(line.slice(0, index), u);
      if (range4) declared.push({ speaker: row[1], voiceOver: os.test(row[2] || ""), ...range4, text });
    }
  }
  const used = /* @__PURE__ */ new Set(), shared = /* @__PURE__ */ new Map();
  const candidates = [];
  let last = 0;
  for (const { text, index, end } of speechQuotes(u.prompt)) {
    const phase = phases.find((p) => p.offset <= index && index < p.limit);
    const prefix2 = u.prompt.slice(Math.max(phase?.offset ?? 0, last), index).split(/[\n。；]/u).at(-1);
    last = end;
    if (/(?:\[(?:音效|SFX)|(?:音效|拟音|屏幕文案|字幕)[：:])/iu.test(prefix2)) continue;
    const after = u.prompt.slice(end).match(/^[ \t]*[|｜][ \t]*(\d+(?:\.\d+)?(?:s|秒)?\s*[-–—~至]\s*\d+(?:\.\d+)?(?:s|秒))/iu);
    const before = explicitRange(prefix2, u), suffix = after && explicitRange(after[1], u);
    if (after) last += after[0].length;
    if (before && suffix && (before.start !== suffix.start || before.end !== suffix.end)) add("speech_cue", "同一句前后发声窗冲突");
    candidates.push({ text, prefix: prefix2, phase, range: before || suffix });
  }
  const audio = candidates.filter((c) => !c.phase && c.range);
  for (const { text, prefix: prefix2, phase, range: range4 } of candidates) {
    if (phase && !range4) {
      const overlapping = audio.filter((c) => c.range.start < phase.end && c.range.end > phase.start && os.test(c.prefix) === os.test(prefix2));
      if (overlapping.some((c) => norm2(c.text).includes(norm2(text)))) continue;
      if (overlapping.length && /(?:说完?|喊道|问道|低语|对白)[：:\s]*$/u.test(prefix2)) {
        const locked = overlapping.some((c) => script.some((t) => t.locked && norm2(t.text) === norm2(c.text)));
        add("speech_conflict", phase.start + "s 动作段台词与" + (locked ? "锁定" : "") + "音轨原文不一致", locked ? "blocker" : "review");
      }
    }
    const turn = turns.find((t) => !used.has(t) && norm2(t.text) === norm2(text));
    const row = declared.find((t) => !t.used && norm2(t.text) === norm2(text));
    const voiceOver = os.test(prefix2) || !!turn?.voiceOver;
    if (!turn && !voiceOver && !row && !/\[对白|(?:说完?|喊道|问道|低语)[：:\s]*$/u.test(prefix2)) continue;
    if (turn) used.add(turn);
    if (!turn && voiceOver) turns.push({ text, speaker: row?.speaker || "", voiceOver: true });
    if (turn && voiceOver) turn.voiceOver = true;
    const explicit = range4 || row;
    if (!explicit && !phase) {
      add("speech_window", (voiceOver ? "画外音" : "对白") + "「" + text.slice(0, 24) + "」未找到发声时窗，请补充入出点", "review");
      continue;
    }
    const { start, end } = explicit || phase;
    if (row) {
      row.used = true;
      if (row.start !== start || row.end !== end || voiceOver !== row.voiceOver)
        add("speech_cue", "音轨表与正文的时窗或声源不一致 " + start + "–" + end + "s");
      if (turn && row.speaker && cast.has(turn.speaker) && row.speaker !== turn.speaker)
        add("speech_speaker", "音轨表与投喂正文发言人不一致 " + start + "–" + end + "s");
      if (turn && row.speaker && !cast.has(turn.speaker) && /说|答|问|喊|淡回|画外音|旁白|嘟囔/u.test(turn.speaker)) turn.speaker = row.speaker;
    }
    const label2 = (voiceOver ? "画外音" : "对白") + " " + start + "–" + end + "s";
    if (!(start >= 0 && end > start && end <= u.durationSec)) {
      add("speech_window", label2 + " 发声时窗越界或逆序");
      continue;
    }
    if (!explicit) add("speech_phase", label2 + " 仅按动作段估算，未指定逐句发声时窗，请核对实际入出点", "review");
    const { minimum: min, message, extreme } = speechBudget(text, end - start, prefix2);
    if (message) add("speech_budget", label2 + "，" + message, extreme && explicit ? "blocker" : "review");
    const cutAcrossTakes = u.segments?.some(({ source: [a, b] }, i) => i > 0 && a > start && a < end && b > start && u.segments[i - 1].source[1] > start && u.segments[i - 1].source[1] < end && Math.abs(a - u.segments[i - 1].source[1]) > 5e-4);
    if (cutAcrossTakes || phases.some((p, i) => i > 0 && p.start > start && p.start < end && /^(?:硬切|切至|切到|切回|反打|转切|特写切入|cut to\b)/iu.test(p.body)))
      add("speech_cut", label2 + " 跨切点，请核对连续音轨", "review");
    if (phase) {
      if (!shared.has(phase)) shared.set(phase, []);
      shared.get(phase).push({ min, explicit });
    }
    const speaker = row?.speaker || (cast.has(turn?.speaker) ? turn.speaker : "");
    windows.push({ start, end, text, voiceOver, speaker, minimum: min, direction: prefix2, source: explicit ? "explicit" : "phase" });
  }
  const tracks = /* @__PURE__ */ new Map();
  for (const w of windows.filter((w2) => w2.source === "explicit").sort((a, b) => a.start - b.start)) {
    const key3 = (w.voiceOver ? "画外音" : "对白") + w.speaker;
    const prev = tracks.get(key3);
    if (prev && prev.end > w.start + 1e-3)
      add("speech_overlap", key3 + " 发声时窗重叠 " + w.start + "–" + Math.min(prev.end, w.end) + "s，请核实声道与入出点", "review");
    if (!prev || prev.end < w.end) tracks.set(key3, w);
  }
  for (const [p, rows5] of shared) {
    if (rows5.length > 1 && rows5.some((r) => !r.explicit) && rows5.reduce((s, r) => s + r.min, 0) > p.end - p.start + 1e-3)
      add("speech_budget", p.from + "–" + p.to + " 多句共用动作段，合计建议时长超出，请分句标记发声时窗", "review");
  }
  for (const part of u.prompt.split(/[\n；]/u)) {
    if (/(?:\[(?:对白|OS|旁白|画外音)|(?:对白|旁白|画外音)[：:])/iu.test(part) && !/[“「『"]/u.test(part) && !/(?:无对白|无旁白|无画外音|[：:]\s*无\s*$)/u.test(part))
      add("speech_window", "未能核验逐句发声时窗与原词，请用引号标明对白或画外音", "review");
  }
  for (const row of declared) if (!row.used) add("speech_cue", "音轨表 " + row.start + "–" + row.end + "s 未在投喂正文匹配，核对后配录音", "review");
  return windows;
}

// dsh-plugin/src/storyboard/prompt-quotes.mjs
var paired = /* @__PURE__ */ new Map([["“", "”"], ["「", "」"], ["『", "』"]]);
var closes = new Set(paired.values());

// dsh-plugin/src/production/scene-space.mjs
var list6 = (v) => Array.isArray(v) ? v : [];
var label = (v) => typeof v === "string" && !!v.trim() && v.length <= 100 && !/[\r\n`]/u.test(v) && !/^(?:无|待定|同上|未知|待确认|未指定|auto|null|undefined)$/iu.test(v.trim());
var point = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e5);
var mark = (plan, key3) => plan?.points && Object.hasOwn(plan.points, key3) ? plan.points[key3] : null;
var distinct = (a) => new Set(a).size === a.length;
var layoutFields = "layout={points:{固定地标名:[东坐标,北坐标]},furniture:[{name,count,places:[地标名],facing:按地标交代朝向及摆法}],slots:[{place:固定格名,item:物件名,structure:关键结构,forbidden:不可添加的部件,adjacent:相邻格名}],landmarks:[背景地标名],openings:[{place:地标名,kind:门或门洞或窗或门窗或固定隔断,operation:实际开合方式或固定,passable:能否通行的布尔值}]}。places、格名、背景地标均须在 points 登记，各件家具分别占一个点。每场首镜一次性列全各镜所需地标与坐标，同场后镜保持同一平面图。并肩两人也须分占不同的点。landmarks 只能逐字使用 points 的键名。固定物件与可拿走物件分开。关键器物明确结构与禁添部件，如敞口、无盖，仅有实际相邻格时填 adjacent 指向另一格，孤立物件省略 adjacent，不可凭空添格。门窗与格栅必须明确性质和开法，禁止将固定隔断当门。只有明确无门扇且常开可通行的门洞才填 kind=门洞、operation=无门扇常开、passable=true，不能添加门扇交互。仅凭地标名称不能推定开合。空镜写作“地标为门（向外推开，可通行）”，结构按“敞口，无盖，紧邻香炉”顺序逐项写原词。";
var layoutSchema = layoutFields + "slots 仅登记全场始终占位的固定器物。中途取下、手持再放回的道具只在 points 保留起落点，逐镜用 action 和 prop_handoff 交代结构、持有人与位置变化，不列作固定格。只有确实不存在的类别才能填空数组。";
var inheritedLayout = layoutFields + "只核对本场实际使用的布景。原稿、导演、已有参考和镜内动作均未涉及门窗或隔断时，openings=[] 表示本场未登记，不推断实景绝无门窗，不补造或只因此要求确认。若已指定门窗、通行、开合或依赖具体窗户采光，仍须核对登记与原文，缺失或冲突须指出。逐镜机位 view.eye 可变，不要求逐个写入固定地标。图上参考机位点不锁定后镜机位。camera_anchor 明确沿用具名固定机位点时，view.eye 必须与该点坐标一致。若明确约定了同一机位、改动固定物或越轴，仍须核实。";
var geometryFor = (schema) => "多人同框、正反打、围桌座次或有固定道具格时，在 spatial_lock 交同场固定平面图和本镜观察点。" + schema + '世界坐标东为+x北为+y，禁止用画左画右命名固定点。view={eye:[x,y],target:[x,y],hfov:水平视角度数}，斜拍仍按光轴投影。positions 每人加 world_mark 对应点名，screen_side 填 auto 由程序推算，画外须有取景依据，完全遮挡时 view.hidden 按点名写原因，格式为 {"已有地标名":"遮挡依据"}，不能用数组。未遮挡时省略该字段。所有同场后镜沿用同一张图，按每镜 view 重算人物、固定道具和背景的左右、近远及出画关系。斜拍、反打不统一翻转。朝向和视线以场内地标为准。换机位只改 view 和对应摄影说明，真实换位在 move_evidence 逐字引用本人实际动作，单个分句写清姓名和走位，不可借用他人、命令、台词、视线或运镜。仍在取景内的前镜人物不能遗漏，确实离开场地时在离场镜该人的 exit_evidence 引用离场动作。起止接点只继承物理事实。单侧状态另列 spatial_lock.asymmetry:[{owner:自身参照主体,part:部位,side:left或right,feature:数量和特征,absent:对侧没有的物件}]，不能用屏幕方向代替身体侧。';
var geometryBrief = geometryFor(layoutSchema);
var inheritedGeometry = geometryFor(inheritedLayout);
var cutBrief = "时间轴文本有内切时用 spatial_lock.cuts:[{at:对应动作阶段起秒,eye,target,hfov,anchor:新机位描述,facing:新朝向}]，首段使用 view。每次换机重算全图，切点必须对应 action_phases[].t。禁止把不同景别当作一个固定镜头，单镜模型或无分段能力时拆镜。";
var passage = (o) => ["门洞", "门"].includes(o?.kind) && typeof o.operation === "string" && /^(?:固定门框[，、, ]*)?(?:无门扇[，、, ]*(?:常开|始终敞开)|(?:常开|始终敞开)[，、, ]*无门扇)[。]?\s*$/u.test(o.operation);
function openingFault(o, valid4) {
  if (!valid4(o?.place)) return "place 须指向本场 points 内的实际坐标";
  if (!["门", "门洞", "窗", "门窗", "固定隔断"].includes(o.kind)) return "kind 仅限门、门洞、窗、门窗、固定隔断";
  if (!label(o.operation)) return "operation 须写实际开合方式";
  if (typeof o.passable !== "boolean") return "passable 须填布尔值 true 或 false";
  if (o.kind === "门洞" || /无门扇/u.test(o.operation)) {
    if (!passage(o) || !o.passable) return "仅有据的常开通道可用门洞，须填 operation=无门扇常开 且 passable=true。若装有门扇须按实际门型与开法登记";
    return;
  }
  if (o.kind === "窗" && o.passable) return "窗不能作通道，核对 kind 与 passable";
  if (o.kind === "固定隔断" || /固定|不可开/u.test(o.operation)) {
    if (o.passable) return "固定隔断或不可开启结构不可通行，核对 operation 和 passable。固定门框与无门扇常开的门洞须区分";
    if (/推开|拉开|可开启/u.test(o.operation.replace(/不可开启/gu, ""))) return "固定结构与开合动作冲突，核对 operation";
  }
}
function layoutErrors(plan) {
  if (!plan?.points || typeof plan.points !== "object" || Array.isArray(plan.points) || !Object.keys(plan.points).length) return ["缺少场景固定地标 layout.points"];
  const errors = [];
  if (Object.entries(plan.points).some(([k, v]) => !label(k) || /画面?[左右]|屏幕|screen[-_ ]?(left|right)/iu.test(k) || !point(v))) errors.push("地标须用固定名称和有限二维坐标，不能用画面左右命名");
  const valid4 = (k) => label(k) && point(mark(plan, k));
  for (const k of ["furniture", "slots", "landmarks"]) if (!Array.isArray(plan[k])) errors.push("layout 缺少 " + k + "，经核实没有才填 []");
  const seats = [], slots = [], types = [];
  for (const f of list6(plan.furniture)) {
    if (!label(f?.name) || !Number.isSafeInteger(f.count) || f.count < 1 || f.count !== list6(f.places).length || !list6(f.places).every(valid4) || !label(f.facing) || /画面?[左右]/u.test(f.facing)) errors.push("家具须逐件登记点位、精确总数与固定朝向 " + (f?.name || ""));
    seats.push(...list6(f?.places));
    types.push(f?.name);
  }
  const distinctPoints = (keys2) => distinct(keys2.map((k) => JSON.stringify(mark(plan, k))));
  if (!distinct(seats) || !distinct(types) || !distinctPoints(seats)) errors.push("重复家具类别或家具点位，按类别核对总数");
  for (const s of list6(plan.slots)) {
    if (!valid4(s?.place) || !label(s?.item)) errors.push("桌面道具缺固定格位或名称");
    slots.push(s?.place);
  }
  if (!distinct(slots) || !distinctPoints(slots)) errors.push("多个道具占用同一桌面格位");
  if (!list6(plan.landmarks).every(valid4) || !distinct(list6(plan.landmarks))) errors.push("背景地标重复或没有坐标");
  for (const s of list6(plan.slots)) {
    for (const k of ["structure", "forbidden"]) if (s?.[k] != null && !label(s[k])) errors.push("器物结构或排除项无效 " + s.item);
    if (s?.adjacent != null && (s.adjacent === s.place || !slots.includes(s.adjacent))) errors.push("相邻格须指向另一固定格位 " + s.item);
    if (s?.forbidden && label(s.forbidden) && String(s.structure || "").replace(/无盖|无柄|无把手|无底座/gu, "").includes("有" + s.forbidden)) errors.push("器物结构与禁添部件冲突 " + s.item);
  }
  const openings = list6(plan.openings);
  if (plan.openings != null && !Array.isArray(plan.openings) || !distinct(openings.map((o) => o?.place))) errors.push("门窗性质须逐个地标唯一登记");
  for (const o of openings) {
    if (valid4(o?.place) && !list6(plan.landmarks).includes(o.place)) errors.push("门窗 " + o.place + " 已有坐标，须将该点名加入同场 layout.landmarks");
    const fault = openingFault(o, valid4);
    if (fault) errors.push("门窗性质、开合方式或通行能力无效 " + (o?.place || "") + "，" + fault);
  }
  for (const key3 of list6(plan.landmarks)) if (/格栅|推拉门|落地窗/u.test(key3) && !openings.some((o) => o?.place === key3)) errors.push("缺门窗或格栅性质、开合方式和通行能力 " + key3);
  return errors;
}

// dsh-plugin/src/storyboard/prompt-linter.mjs
var SPEAKING_RATE_ZH = Object.freeze({
  slow: "放慢语速",
  steady: "平稳语速",
  normal: "正常语速",
  medium: "正常语速",
  fast: "急促语速",
  very_fast: "极快语速"
});
var AMPLITUDE_ZH = Object.freeze({
  small: "动作幅度克制",
  medium: "动作幅度自然",
  large: "动作幅度舒展"
});
var SPEED_ZH = Object.freeze({
  slow: "节奏缓慢",
  steady: "节奏平稳",
  fast: "节奏利落"
});
var DIALOGUE_MODES = Object.freeze(["on_screen", "voice_over", "none"]);
var textOf = (value2) => {
  if (Array.isArray(value2)) return value2.map(textOf).join(" ");
  if (value2 && typeof value2 === "object") return Object.values(value2).map(textOf).join(" ");
  return String(value2 ?? "").trim();
};
function computeDialogueMinDuration(shot = {}) {
  const rawLine = String(shot?.dialogue?.line ?? shot?.dialogue?.text ?? shot?.dialogue ?? "").trim();
  if (!rawLine) return { has_dialogue: false, char_count: 0, rate: 0, buffer_sec: 0, min_duration_sec: 0 };
  const cleaned = rawLine.replace(/^[^：:\n]{1,24}[：:]\s*/u, "").replace(/（[^）]*）|\([^)]*\)/gu, "").trim();
  const { chars: zhChars, words: enWords } = speechCounts(cleaned);
  const emotionalSignal = /哽咽|哭腔|低语|压抑|独白|儿童|童声|child|soft child|crying|sob|tear|泪|哭|颤抖/iu.test(
    textOf([shot?.tone, shot?.speech_tone, shot?.voice_profile?.timbre, shot?.expression, shot?.emotion])
  ) || String(shot?.voice_profile?.speaking_rate || shot?.speech_rate || "").toLowerCase() === "slow";
  const zhRate = emotionalSignal ? 3 : 3.8;
  const enRate = emotionalSignal ? 2.2 : 2.8;
  const bufferSec = 1.5;
  const speechSec = Math.ceil(zhChars / zhRate + enWords / enRate);
  const minDurationSec = zhChars > 0 || enWords > 0 ? bufferSec + speechSec : 0;
  return {
    has_dialogue: zhChars > 0 || enWords > 0,
    char_count: zhChars + enWords,
    is_chinese: zhChars > 0,
    emotional_or_child: emotionalSignal,
    rate: zhChars > 0 ? zhRate : enRate,
    buffer_sec: bufferSec,
    min_duration_sec: minDurationSec
  };
}

// dsh-plugin/src/production/unit-audit.mjs
function readTurns(text, cast) {
  const turns = [];
  text = text.replace(
    /([\p{L}\p{N}·_]+)[：:]\s*\[(OS(?:\/画外音)?|旁白|画外音|对白)\]\s*([“「『"])/giu,
    (_, name2, kind, quote) => (kind === "对白" ? "" : "画外音 ") + name2 + "：" + quote
  );
  const pattern = /([\p{L}\p{N}·_]{1,48})(?:[（(][^）)\n]*[）)])?[ \t]*[：:][ \t]*$/u;
  let last = 0, previousEnd = 0;
  for (const { text: line, index, end } of speechQuotes(text)) {
    const m = text.slice(previousEnd, index).match(pattern);
    previousEnd = end;
    if (!m) continue;
    const tag = m[1];
    const start = index - m[0].length;
    const fragment = text.slice(Math.max(last, start - 150), start + tag.length).split(/\n|[。！？；]/u).at(-1);
    const context = fragment.replace(/\[[^\]\n]{1,40}\]/gu, "");
    last = end;
    if (/^(?:Sound|SFX|音效|拟音|环境声|环境音)$/iu.test(tag)) continue;
    let speaker = tag;
    const ref = text[start - 1] === "@" && tag.match(/^(CHAR_\d+)(?:_([\p{L}\p{N}_]+))?$/u);
    if (ref && cast.has("@" + tag)) speaker = cast.get("@" + tag);
    else if (!cast.has(tag) && /说|喊|道|问|吼|答|补刀|甩锅|追问|叹|念|开口|低语|鞠躬/u.test(tag)) {
      const clauses = context.split(/[，、,：:—]/u).reverse();
      for (const clause of clauses) {
        const subject2 = clause.trim().replace(/^(?:画面?[左中右]|左前景|右前景|前\d+秒|第\d+秒)\s*/u, "");
        const name2 = [...cast.keys()].find((k) => subject2.startsWith(k) || subject2.startsWith("@CHAR_") && subject2.split("_")[2]?.startsWith(k));
        if (name2) {
          speaker = cast.get(name2);
          break;
        }
        if ([...cast.keys()].some((k) => subject2.includes(k))) break;
        if (clause === tag && !/^(?:微笑|嘴角|语调|像|低声|轻声|大声|含笑|笑|怒|缓缓|轻轻|冷冷|点头|摇头|开口|沉声)/u.test(tag)) break;
      }
    } else if (cast.has(tag)) speaker = cast.get(tag);
    const voiceOver = /画外音|旁白|\bOS\b/iu.test(fragment) || /[（(]\s*(?:画外音?|旁白|OS)(?:[·，,]|\s*[）)])/iu.test(m[0]);
    if (!cast.has(speaker) && /说|喊|答|问|嘟囔|开口|低语|画外音|旁白/u.test(tag)) {
      const subjects = [...context.matchAll(/@CHAR_\d+(?:_[\p{L}\p{N}]+)?/gu)];
      let subject2 = subjects.at(-1);
      if (subjects.length === 2 && /(?:冲向|扑向|走向|面向|向|抓住|搂住|抱住|望向|拦住)[^，。]{0,24}$/u.test(context.slice(0, subject2.index))) subject2 = subjects[0];
      if (subject2 && !/(?:问|对|朝|向|看着|望向)\s*$/u.test(context.slice(0, subject2.index))) {
        const mapped = cast.get(subject2[0]) || cast.get(subject2[0].split("_")[2]);
        if (mapped) speaker = mapped;
      }
    }
    if (!cast.has(speaker) && /说出|开口|哭喊|喊出|回答/u.test(tag)) {
      const subject2 = context.split(/[，,]/u)[0].trim();
      const name2 = [...cast.keys()].find((n) => subject2.startsWith(n));
      if (name2) speaker = cast.get(name2);
    }
    turns.push({ speaker, text: line, ...voiceOver ? { voiceOver: true } : {} });
  }
  return turns;
}
function separateAliases(prompt, names) {
  const [head, ...body] = prompt.split("\n");
  const fixed = body.join("\n").replace(/@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu, (word2) => {
    if (names.includes(word2)) return word2;
    const matches = names.filter((name2) => word2.startsWith(name2));
    if (matches.length !== 1) return word2;
    const tail = word2.slice(matches[0].length);
    return /^(?:佩戴|戴|持|与|和|仅|无字|自然|假装|目光|淡定|憋笑|慈笑|缓缓|轻轻|抬手|拿起|坐下|站起|转身|开口|说|喊|问|答)/u.test(tail) ? matches[0] + " " + tail : word2;
  });
  return head + "\n" + fixed;
}
var plain2 = (s) => s.replace(/[\\*\x60]/gu, "").trim();
var norm3 = (s) => s.normalize("NFKC").replace(/[\s\p{P}]/gu, (c, i, t) => c === "." && /\d/u.test(t[i - 1]) && /\d/u.test(t[i + 1]) ? c : "");
var timeRange = /(\d+:\d{2}(?:\.\d+)?)\s*[-–—~至]\s*(\d+:\d{2}(?:\.\d+)?)/u;
var assetId = /(?:CHAR|SCENE|SC|PROP)_\d+/gu;
function readNativeSound(c, failures, warnings) {
  const prompt = c.copy_prompt || c.prompt || "";
  if (c.speechWindow !== void 0 || !/^(?:声音设计|音轨)[：:]/mu.test(prompt) || !/^\s*(?:成片\s*)?\d[\d:.]*(?:s|秒)?\s*[-–—~至]\s*\d[\d:.]*(?:s|秒)?\s+/imu.test(prompt)) return;
  const add = (code, message, severity = "blocker") => (severity === "blocker" ? failures : warnings).push(c.id + " " + message);
  const cast = /* @__PURE__ */ new Map();
  const turns = readTurns(prompt, cast);
  for (const t of turns) cast.set(t.speaker, t.speaker);
  const unit = { ...c, prompt, phases: phaseWindows(prompt), segments: editSegments(c, () => {
  }) };
  const windows = timedSpeech(unit, turns, cast, add);
  if (!windows.length) return;
  c.speechWindows = windows;
  if (windows.length < turns.length) warnings.push(c.id + " 部分发言没有单独的发声窗，须逐句核对");
}
function readLongUnits(text) {
  return readSections(text).units;
}
function readSections(text) {
  const lines = text.split(/\r?\n/u);
  const { units, pickups, visible, missingGroups } = splitUnits(lines);
  const tables = visible.flatMap((line, i) => {
    const m = plain2(line).match(/^\|\s*模型\s*\|\s*([\w./-]+)\s*[（(]([\w.-]+)[）)]\s*\|$/u);
    if (!m) return [];
    const mode = plain2(visible[i + 1] || "").match(/^\|\s*模态\s*\|\s*([\w-]+)\b/u)?.[1];
    return vendorCapabilities().filter((p) => p.model_id === m[1] && p.channel === m[2].toLowerCase()).map((p) => ({ id: p.id, mode }));
  });
  if (tables.length === 1) for (const u of units) {
    if (u.vendor) continue;
    u.vendor = tables[0].id;
    u.declaredMode ??= tables[0].mode;
    u.vendorSource = "table";
  }
  const annex = readAnnex(text, units);
  const script = dialogueLines(text);
  const namesInScript = [...new Set(script.map((t) => t.speaker).filter(Boolean))];
  const cast = new Map(namesInScript.sort((a, b) => b.length - a.length).map((x) => [x, x]));
  for (const u of units) {
    const head = u.prompt.split("\n")[0];
    for (const [, name2] of head.matchAll(/@CHAR_\d+_([\p{L}\p{N}]+)/gu)) {
      const full = namesInScript.filter((x) => x.endsWith(name2));
      if (!cast.has(name2) && full.length === 1 && name2.length >= 2) cast.set(name2, full[0]);
    }
  }
  for (const row of visible) {
    const cells6 = plain2(row).split("|").map((c) => c.trim());
    const id = cells6.findIndex((c) => /^CHAR_\d+$/u.test(c));
    const name2 = cells6[id + 1]?.split(/[（(]/u)[0].trim();
    if (id > 0 && name2 && cast.has(name2)) cast.set("@" + cells6[id], name2);
  }
  for (const u of units) {
    for (const [alias2, id, name2] of u.prompt.split("\n")[0].matchAll(/@(CHAR_\d+)_([\p{L}\p{N}_]+)/gu)) {
      const owner2 = cast.get("@" + id);
      if (cast.has(name2) && (!owner2 || owner2 === cast.get(name2))) cast.set(alias2, cast.get(name2));
    }
  }
  const spoken2 = (text2) => readTurns(text2, cast);
  const seen = /* @__PURE__ */ new Set(), boardIds = /* @__PURE__ */ new Map(), owners = /* @__PURE__ */ new Map(), aliases2 = /* @__PURE__ */ new Map();
  for (const [i, u] of [...units, ...pickups].entries()) {
    const prompt = u.prompt;
    const firstLine = prompt.split("\n")[0];
    const spec = plain2(u.header + "\n" + u.metadata + "\n" + firstLine + "\n" + (prompt.split("\n")[1]?.match(/^\[([^\]]+)\]/u)?.[1] || ""));
    const refLine = prompt.match(/References\s*[:：]([^\n]+)/iu)?.[1] || "";
    const header = /^(?:绑定图 |References @)/u.test(firstLine) ? firstLine : "";
    const names = [...header.matchAll(/@(?:CHAR|SCENE|SC|PROP|FRAME|LAYOUT|DETAIL|VAR|ASSET)_[\p{L}\p{N}_]+/gu)].map((m) => m[0]);
    const declared = plain2(u.metadata).match(/(?:挂图清单|绑定图|References)\s*[：:]([^\n]+)/iu)?.[1] || "";
    const refs2 = [...new Set([...[refLine, declared, header].join(" ").matchAll(assetId)].map((m) => m[0]))];
    const declarations = [...plain2(u.metadata).matchAll(/^[ \t]*-?[ \t]*nativeRef[ \t]*[：:][ \t]*(.*)$/gimu)];
    const slotPairs = (line) => [...line.matchAll(/(?:\[?Image\s+(\d+)\]?)\s*=\s*@?((?:CHAR|SCENE|PROP|SC)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?)/gu)];
    const inlineSlots = slotPairs(firstLine);
    const table3 = declarations[0]?.[1] || "";
    const ordered = slotPairs(declared);
    const slots = declarations.length ? slotPairs(table3) : ordered.length ? ordered : inlineSlots;
    u.slotIds = slots.map((m) => m[2]);
    for (const id of u.slotIds) if (!refs2.includes(id)) refs2.push(id);
    const prev = spec.match(/@(U\d+)_(?:尾帧|end_frame)/iu)?.[1].toUpperCase();
    const frameMode = names.some((n) => n.startsWith("@FRAME_")) || /\bFrames\b|I2V|延续帧|首尾帧|首帧静帧/iu.test(spec);
    const inferred = names.filter((n) => n.startsWith("@FRAME_")).length === 2 || /start_end|首尾帧|尾帧静帧/iu.test(spec) ? "start_end" : frameMode ? "i2v" : refs2.length || /References|ref_video/iu.test(spec) ? "ref_video" : "t2v";
    const modality = u.declaredMode || inferred;
    const turns = spoken2(prompt);
    const issues = [];
    const add = (code, message, severity = "blocker") => issues.push({ code, message, severity });
    u.editRecord = readEditRecord(u.metadata, (message) => add("edit_record", message));
    const orderAliases = (line) => [...line.matchAll(/@(?:CHAR|SCENE|SC|PROP|ASSET)_\d+[\p{L}\p{N}_]*/gu)].map((m) => canon(m[0]));
    const order = ordered.length ? ordered.map((m) => canon(m[2])) : orderAliases(declared);
    const bound = orderAliases(firstLine);
    const checkOrder = (actual, expected) => {
      if (!actual.length || !expected.length) return;
      const i2 = Array.from({ length: Math.max(actual.length, expected.length) }, (_, j) => j).find((j) => actual[j] !== expected[j]);
      if (i2 != null) add("slot_order", "挂图槽 " + (i2 + 1) + " 清单 " + (expected[i2] || "缺失") + " 与正文 " + (actual[i2] || "缺失") + " 不符");
    };
    checkOrder(bound, order);
    if (declarations.length) checkOrder(order.length ? order : bound, slots.map((m) => canon(m[2])));
    if (/^绑定\s*\[Image/iu.test(firstLine) && !inlineSlots.length) {
      const labels = [...firstLine.matchAll(/\[Image\s+(\d+)\]\s*([^、，,。｜|\s]+)/giu)];
      if (!slots.length || labels.length !== slots.length) add("slot_order", "绑定名称与挂图槽数不一致");
      for (const [j, m] of labels.entries()) {
        const id = slots[j]?.[2];
        if (+m[1] !== j + 1 || !id || !(id.endsWith("_" + m[2]) || canon(id) === canon(m[2])))
          add("slot_order", "挂图槽 " + (j + 1) + " 清单 " + (id || "缺失") + " 与正文 " + m[2] + " 不符");
        else if (slots.filter((v) => v[2].endsWith("_" + m[2])).length > 1) add("slot_ambiguous", "挂图名称不唯一 " + m[2], "review");
      }
    }
    if (declarations.length && !(declarations.length === 1 && u.postOnly && /^无挂图/u.test(table3))) {
      const slotUsage = inlineSlots.length ? prompt.slice(firstLine.length) : prompt;
      const called = new Set([...withoutSpeech(slotUsage).matchAll(/\[Image\s+(\d+)\]/giu)].map((m) => Number(m[1])));
      const rest = slots.reduce((s, m) => s.replace(m[0], ""), table3);
      if (declarations.length !== 1 || !slots.length || /[^\s,，、|｜;；]/u.test(rest) || new Set(u.slotIds).size !== slots.length)
        add("slot_order", "nativeRef 需要唯一的 Image 槽位与资产映射");
      if (inlineSlots.length && inlineSlots.map((m) => m[1] + "=" + m[2]).join() !== slots.map((m) => m[1] + "=" + m[2]).join())
        add("slot_order", "正文首行与 nativeRef 映射冲突");
      if (called.size !== slots.length || slots.some((m) => !called.has(Number(m[1]))))
        add("slot_order", "正文 Image 序号与 nativeRef 声明不一致");
    } else if (!slots.length && /\[Image\s+\d+\]/iu.test(prompt) && !refs2.length)
      add("copy_binding", "正文含 Image 槽位但未提供可核对的挂图清单", "review");
    if (slots.some((m, j) => +m[1] !== j + 1)) add("slot_order", "Image 槽位须从 1 起连续且不重复");
    const slotNames = plain2(u.metadata).match(/^\s*-\s*绑定[：:]\s*([^｜|\n]+)/mu)?.[1];
    if (slotNames && slots.length) {
      const expected = [...slotNames.matchAll(/@([\p{L}\p{N}_]+)/gu)].map((m) => m[1]);
      if (expected.length && expected.join() !== u.slotIds.join()) add("slot_order", "绑定清单与 Image 槽位不一致");
    }
    if (u.annex) {
      for (const key3 of ["takes", "requiredMasks"]) if (u.annex[key3] !== void 0) {
        if (u.editRecord[key3] !== void 0 && JSON.stringify(u.editRecord[key3]) !== JSON.stringify(u.annex[key3])) add("edit_record", "剪辑依据与附录冲突 " + key3);
        else u.editRecord[key3] = u.annex[key3];
      }
    }
    u.segments = editSegments(u, (message) => add("edit_source", message));
    for (const message of u.headerErrors) add("unit_header", message);
    if (u.declaredMode && (frameMode && modality !== inferred || refs2.length && modality === "t2v"))
      add("mode_binding", "声明模态与实际绑定图或帧槽冲突");
    if (!Number.isFinite(u.startSec + u.endSec) || !prompt || !u.durationSec || !Number.isFinite(u.durationSec) || !(u.endSec > u.startSec)) add("unit_incomplete", "缺少可读投喂正文、时长或有效时间窗");
    if (seen.has(u.id)) add("unit_duplicate", "单元编号重复");
    seen.add(u.id);
    if (u.durationSec && Math.abs(u.reelEndSec - u.reelStartSec - u.durationSec) > 1e-3)
      add("unit_duration", "标称 " + u.durationSec + " 秒，源窗 " + (u.reelEndSec - u.reelStartSec).toFixed(2) + " 秒，须标明实际取用和独立插入时长", "review");
    const missing = refs2.filter((id) => !u.slotIds.some((s) => canon(s) === canon(id) || canon(s).startsWith(canon(id) + "_")) && !names.some((n) => canon(n) === canon(id) || canon(n).startsWith(canon(id) + "_")));
    if (names.some((n) => /^@(?:CHAR|PROP|SCENE|SC)_\d+$/u.test(n)))
      add("alias_legacy", "已按原名读取简写资产，交付前需核对完整别名和场景变体", "review");
    if (missing.length || frameMode && !names.some((n) => n.startsWith("@FRAME_"))) add("copy_binding", "缺少固定别名绑定头或实际输入帧 " + missing.join("、"));
    if (!names.length && /@(?:CHAR|PROP|SCENE|SC|FRAME)_/u.test(prompt)) add("copy_binding", "内联资产缺首行绑定头");
    if (names.length) {
      const separated = separateAliases(prompt, names);
      if (separated !== prompt) add("alias_spacing", "中文动作紧接别名，请在别名后加空格以明确边界", "review");
      const problems = aliasErrors(separated, names.map((alias2) => ({ alias: alias2 })));
      if (problems.length) add("copy_inline", problems.join("，"));
      for (const name2 of names) {
        const code = name2.match(assetId)?.[0]?.replace(/^SC_/u, "SCENE_");
        const variant2 = name2.match(/^@SC(?:ENE)?_\d+_(DAY|NIGHT|DAWN|DUSK)(?:_|$)/u)?.[1];
        const id = variant2 ? code + "_" + variant2 : code;
        if (!id) continue;
        if (aliases2.has(id) && canon(aliases2.get(id)) !== canon(name2)) add("copy_drift", id + " 全片别名不一致");
        aliases2.set(id, name2);
      }
    }
    if (frameMode && !/^(?:绑定图 |References @)/u.test(firstLine) && /\bReferences\s*[:：]/iu.test(prompt) && !refs2.length) add("frame_reference_conflict", "帧模式混入普通参考清单");
    if (frameMode && refs2.length) add("frame_reference_conflict", "帧模式正文同时列普通参考图，须区分静帧制图来源和实际视频上传槽");
    if (!u.pickup && prev && prev !== units[i - 1]?.id) add("frame_source", "尾帧引用并非紧邻上一个单元");
    if (prev && modality === "start_end") add("frame_source", "承接尾帧与独立起止帧同时声明");
    const phases = phaseWindows(prompt);
    u.phases = phases;
    if (!u.pickup) indexBoard(u, plain2(u.board || u.metadata), boardIds, add);
    u.speechWindows = timedSpeech(u, turns, cast, add, script);
    if (!phases.length && prompt) add("unit_phase", "缺少可核验的动作时间段");
    if (missingGroups.length && i === 0) for (const g of missingGroups) add("unit_missing", g.id + " 有分镜但未找到投喂正文");
    let t = 0;
    const unmapped = [], masks = [];
    for (const { from, to, start, end, body } of phases) {
      const lines2 = spoken2(body).filter((t2) => !u.speechWindows.some((w) => norm3(w.text) === norm3(t2.text)));
      const budget = computeDialogueMinDuration({ dialogue: lines2.length ? "发言：" + lines2.map((t2) => t2.text).join("，") : "", speech_rate: /缓慢|温厚平缓|慢拍|哽咽/u.test(body) ? "slow" : "normal" });
      if (budget.min_duration_sec > end - start + 1e-3)
        add("speech_budget", from + "–" + to + " 对白建议预留 " + budget.min_duration_sec + " 秒，需试读或核对跨镜声音", "review");
      const visual = withoutSpeech(body);
      const newView = /景别[：:]|反打|过肩|越肩|硬切|切至|切到|切回/u.test(visual);
      if (newView && /(?:双人|三人|多人)(?!床|沙发|座椅|餐桌|桌|位沙发)|双前景|过肩|越肩|对坐/u.test(visual) && !(/画(?:面)?左/u.test(visual) && /画(?:面)?右/u.test(visual)) && !/画外|被遮挡|前后重叠/u.test(visual)) unmapped.push(from);
      const mask = visual.match(/(?:遮罩|后期叠字|跟踪替字)[：:]\s*([^。；，,]{1,60})/u);
      if (mask) masks.push({ target: mask[1], start_sec: start, end_sec: end, action: "后期遮罩" });
      else if (/后期叠字|无字(?:面板|光幕|表格)|空白表格/u.test(visual) && !/后期遮罩秒数表/u.test(text)) add("mask_pending", from + "–" + to + " 是画面时窗，缺少后期遮罩对象、跟踪区域或确切入出点", "review");
      if (!body || !Number.isFinite(start + end) || Math.abs(start - t) > 1e-3 || end <= start) add("unit_phase", "单元内部时间码断开、重叠或逆序");
      t = end;
      if (/硬切|切至|切到|(?:，|。)切(?=[\p{Script=Han}])/u.test(visual.replace(/^(?:硬切|切至|切到)/u, "")))
        add("cut_window", "同一时间段又切换视点，需注明切点和新构图", "review");
    }
    if (unmapped.length) add("cut_projection", "多人或肩后机位缺少明确画左、画右或遮挡关系，需按平面图复核 " + unmapped.join("、"), "review");
    u.post_masks = masks;
    if (phases.length && u.durationSec && Math.abs(t - u.durationSec) > 1e-3) add("unit_phase", "内部时间码终点与生成时长不符");
    if (!u.speechWindows.length && phases.length > 1 && turns.length && !phases.some((m) => spoken2(m.body).length))
      add("speech_window", "对白未绑定到动作时间段，需说明各句发声时窗或后期音轨", "review");
    const mapping = plain2(u.metadata).match(/映射原镜\s*[:：]\s*([^｜|\n（(]+)/iu)?.[1];
    const origin = plain2(u.header).match(/原镜\s*[：:]?\s*(S\d+(?:\s*[-–—~至]\s*S?\d+)?)/iu)?.[1];
    u.origin = mapping?.trim() || origin || plain2(u.header).match(/[（(](S\d+[a-z]?)[)）]/iu)?.[1];
    if (u.annex?.origin && u.origin && u.origin !== u.annex.origin) add("edit_record", "原镜与剪辑附录不符");
    u.sourceShots = [];
    if (mapping && !u.pickup) {
      for (const part of mapping.trim().split(/\s*[,，、;；]\s*/u)) {
        const range4 = part.match(/^S(\d{1,6})(?:\s*[-–—~至]\s*S?(\d{1,6}))?$/iu);
        if (!range4) {
          add("unit_range", "源镜编号或范围无法解析");
          break;
        }
        const a = Number(range4[1]), b = Number(range4[2] || range4[1]);
        if (a > b || u.sourceShots.length + b - a >= 800) {
          add("unit_range", "源镜范围无效或过大");
          break;
        }
        for (let n = a; n <= b; n++) {
          if (owners.has(n)) {
            if (!issues.some((x) => x.code === "unit_overlap")) add("unit_overlap", "与 " + owners.get(n) + " 重复认领源镜 S" + n + " 等，须按实际取用范围去重或标明拆分点");
          } else owners.set(n, u.id);
          u.sourceShots.push(n);
        }
      }
    }
    Object.assign(u, {
      modality,
      turns,
      mode: turns.length ? "on_screen" : "none",
      dialogue: turns.map((t2) => t2.text).join(""),
      speaker: "",
      bindings: refs2.map((id) => ({ id, name: id })),
      unitIssues: issues
    });
  }
  attachSchedule(visible, units);
  for (const message of annex.errors) units[0]?.unitIssues.push({ code: "appendix", severity: "blocker", message });
  const maskIds = new Set(units.flatMap((u) => u.post_masks.map((m) => m.target)));
  for (const [u, m] of annex.masks) {
    if (maskIds.has(m.target)) u.unitIssues.push({ code: "mask_duplicate", severity: "blocker", message: "遮罩表和附录重复登记 " + m.target });
    else u.post_masks.push(m);
  }
  const timeline = units.length ? checkEditTimeline(units, visible) : null;
  const continuity = checkContinuity({ units, visible });
  return { units, pickups, visible, script, spoken: spoken2, owners, timeline, continuity };
}
function unitFindings(text, parsed) {
  const out = [];
  if (/^###\s+镜头\s+/mu.test(text)) {
    for (const [i, block] of text.split(/^###\s+镜头\s+/mu).slice(1).entries()) {
      const header = block.split("```")[0];
      const match = block.match(/^\x60{3}(?:text|txt)?[ \t]*\n([\s\S]*?)^\x60{3}/mu);
      const payload = match?.[1].trim() || "";
      const id = header.match(/镜号[：:]\s*([^\s｜]+)/u)?.[1] || String(i + 1);
      const restored = readCopy(header, payload);
      if (restored.unitIssues?.length || !restored.copy_prompt && /挂图清单[：:]\s*\x60|模态：(?:i2v|start_end)/u.test(header)) {
        const missing = !header.includes("<!-- film-bind ");
        out.push({ category: "copy_binding", claim: id + (missing ? " 缺少固定挂图别名校验凭据，旧稿或凭据已移除。请从原工程核对绑定后重新导出，禁止放行" : " 固定挂图别名或正文回读不一致，禁止放行"), location: id, severity: "blocker", evidence: payload.split("\n")[0].slice(0, 500) || header.split("\n")[0] });
      }
    }
  }
  if (!unitHeader.test(text)) return out;
  const { units, pickups, visible, script, spoken: spoken2, owners, continuity } = parsed || readSections(text);
  const push = (category, claim, evidence, location, severity = "blocker") => {
    out.push({ category, claim, evidence: evidence.slice(0, 900), location, severity });
  };
  for (const item of continuity.observations) {
    const location = item.unit || "L" + item.line;
    push(item.code, location + " " + item.message, item.evidence, location, item.severity);
  }
  for (const u of [...units, ...pickups]) {
    for (const issue of u.unitIssues) push(issue.code, u.id + (u.pickup ? " 补拍 " : " ") + issue.message, issue.evidence || (/^copy_|frame_reference/.test(issue.code) ? u.prompt.split("\n")[0] || u.header : u.header), u.id, issue.severity);
  }
  const lines = text.split(/\r?\n/u);
  const shots = [];
  for (const line of visible) {
    if (!line.startsWith("|")) continue;
    const cells6 = plain2(line).split("|").map((s) => s.trim());
    const sid = cells6[1]?.match(/^S(\d+)\b/u);
    if (!sid) continue;
    const unit = /\[UI_\d+/u.test(cells6[1]) ? void 0 : cells6[1].match(/\bU\d+\b/iu)?.[0];
    const body = cells6.slice(4).join(" ").split("对白：")[1]?.split(/；\s*音效/u)[0] || "";
    const span2 = cells6[2]?.match(timeRange);
    shots.push({ sid: sid[0], unit, line, turns: spoken2(body), start: span2 && clockSeconds(span2[1]), end: span2 && clockSeconds(span2[2]) });
  }
  for (const m of text.matchAll(/^\x60{3}json\s*\n([\s\S]*?)^\x60{3}/gmu)) {
    let data;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const plan = data?.layout ?? data;
    if (!plan?.points || !(plan.furniture || plan.slots || plan.openings)) continue;
    for (const problem of layoutErrors(plan)) push("layout_invalid", problem, m[1].trim(), "layout");
  }
  for (const pickup of pickups) {
    const shot = shots.find((s) => s.sid === pickup.id);
    if (!shot && shots.length) push("pickup_unknown", "补拍没有对应源镜", pickup.header, pickup.id);
    if (!shot) continue;
    const signature = (rows5) => rows5.map((t) => t.speaker + "\n" + norm3(t.text)).join("\n");
    if (signature(shot.turns) !== signature(pickup.turns))
      push("pickup_dialogue", "补拍与源镜发言人或对白不一致", pickup.header, pickup.id);
    if (Math.abs(shot.end - shot.start - pickup.durationSec) > 1e-3)
      push("pickup_duration", "补拍时长与源镜不同，请注明剪辑取用点", pickup.header, pickup.id, "review");
  }
  const byId = new Map(units.map((u) => [u.id, u]));
  const matches = (turns, t) => turns.some((x) => x.speaker === t.speaker && norm3(x.text).includes(norm3(t.text)));
  for (const shot of shots) {
    const owner2 = owners.get(Number(shot.sid.slice(1)));
    if (owner2 && owner2 !== shot.unit || shot.unit && !byId.has(shot.unit) || shot.unit && byId.get(shot.unit)?.sourceShots.length && !owner2)
      push("unit_owner", shot.sid + " 的分镜归属与单元映射不一致", shot.line, shot.sid);
    if (!byId.has(shot.unit)) continue;
    for (const t of shot.turns) {
      if (norm3(t.text).length < 4 || matches(byId.get(shot.unit).turns, t)) continue;
      const found = units.filter((u) => matches(u.turns, t));
      if (found.length === 1) {
        push("unit_speech_moved", shot.sid + " 标在 " + shot.unit + "，同角色原句只出现在 " + found[0].id, shot.line, shot.sid);
        break;
      }
    }
  }
  if (shots.length) {
    const present2 = new Set(shots.map((s) => Number(s.sid.slice(1))));
    for (const u of units) {
      if (u.sourceShots.some((n) => !present2.has(n))) push("unit_missing_shot", "映射的源镜在分镜中未找到，请核实是否只提交了节选", u.header, u.id, "review");
      const rows5 = shots.filter((s) => s.unit === u.id);
      if (!rows5.length || !rows5.every((s) => s.end > s.start)) continue;
      if (Math.abs(rows5[0].start - u.startSec) > 1e-3 || Math.abs(rows5.at(-1).end - u.endSec) > 1e-3 || rows5.some((s, i) => i && Math.abs(s.start - rows5[i - 1].end) > 1e-3))
        push("unit_edit_mismatch", "分镜与成片时间窗不一致，需核对源镜剪辑取用点", u.header, u.id, "review");
    }
  }
  const board = shots.flatMap((s) => s.turns);
  const sound = units.flatMap((u) => u.turns);
  const tracks = [false, true].map((voice3) => sound.filter((r) => !!r.voiceOver === voice3).map((r) => ({ speaker: r.speaker, rest: norm3(r.text) })));
  const take2 = (rows5, t) => {
    const target = norm3(t.text);
    if (!target) return false;
    for (let i = 0; i < rows5.length; i++) {
      if (!rows5[i].rest) continue;
      let remaining = target;
      for (let j = i; j < rows5.length; j++) {
        const row = rows5[j];
        if (!row.rest || t.speaker && row.speaker !== t.speaker || row.speaker !== rows5[i].speaker) break;
        if (row.rest.startsWith(remaining)) {
          const skipped = rows5.slice(0, i).filter((r) => r.rest && !r.reported);
          for (const earlier of skipped) earlier.reported = true;
          if (skipped.length)
            push("speech_order", "请核对发言顺序或未对应的前句", t.text, "L" + t.line, "review");
          for (let n = i; n < j; n++) rows5[n].rest = "";
          row.rest = row.rest.slice(remaining.length);
          return true;
        }
        if (!remaining.startsWith(row.rest)) break;
        remaining = remaining.slice(row.rest.length);
      }
    }
    return false;
  };
  const carries = (rows5, t) => {
    let span2 = "";
    for (const row of rows5) {
      span2 = row.speaker === t.speaker ? span2 + norm3(row.text) : "";
      if (span2.includes(norm3(t.text))) return true;
    }
    return false;
  };
  const postCues2 = visible.filter((line) => /后配|后期配|对齐|配入/u.test(line) && /原声|画外音|旁白|配音/u.test(line)).map((line) => ({ line, range: line.match(timeRange) })).filter((c) => c.range && clockSeconds(c.range[1]) < clockSeconds(c.range[2]) && units.some((u) => clockSeconds(c.range[1]) >= u.startSec && clockSeconds(c.range[2]) <= u.endSec && /后期配|后配/u.test(u.prompt)));
  for (const t of script) {
    const track = sound.filter((r) => !!r.voiceOver === !!t.voiceOver);
    const matched = take2(tracks[Number(!!t.voiceOver)], t);
    if (!t.locked) {
      if (!matched && !t.voiceOver) push("speech_missing", (t.speaker || "未署名") + "的普通对白未按原词和发言人匹配，请核对删句、换人或分句", lines[t.line - 1], "L" + t.line, "review");
      if (!matched && t.voiceOver) push("voice_pending", "画外音原词未在投喂段匹配，请核实后配音轨", lines[t.line - 1], "L" + t.line, "review");
      continue;
    }
    if (!matched && t.voiceOver && postCues2.length && !track.some((r) => norm3(r.text) === norm3(t.text))) {
      const cue3 = postCues2.find((c) => !c.used && (t.speaker && c.line.includes(t.speaker) || /原声/u.test(lines[t.line - 1]) && /父亲|爸爸|爸/u.test(t.text) && /(?:父亲|爸爸)(?:修复|生前)?原声/u.test(c.line)));
      if (cue3) {
        cue3.used = true;
        const span2 = clockSeconds(cue3.range[2]) - clockSeconds(cue3.range[1]);
        const minimum = computeDialogueMinDuration({ dialogue: "发言：" + t.text }).min_duration_sec;
        if (span2 + 1e-3 < minimum) push("voice_duration", "锁定后配时窗过短，建议预留 " + minimum + " 秒", cue3.line, "L" + t.line, "review");
        push("voice_pending", (t.speaker || "画外音") + "锁定原声已安排 " + cue3.range[0] + " 后配，需按剧本逐字复核音轨", lines[t.line - 1], "L" + t.line, "review");
        continue;
      }
    }
    const missing = [];
    if (!t.voiceOver && board.length && !carries(board, t)) missing.push("分镜");
    if (!matched) missing.push(t.voiceOver ? "画外音轨" : "投喂");
    if (missing.length) push("locked_dialogue_changed", (t.speaker || "未署名画外音") + "的锁定原话在" + missing.join("与") + "未完整匹配，须核对发言人、分句或后期音轨", lines[t.line - 1], "L" + t.line);
  }
  if (script.length) {
    for (const row of tracks.flat()) {
      if (row.rest) push("speech_extra", "投喂仍有未对应剧本的发言，请核实重复或改词", row.rest, row.speaker || "未署名", "review");
    }
  }
  return out;
}

// dsh-plugin/src/reference-manifest.mjs
var decode2 = (value2) => value2.replace(/&#(38|60|62|96|8594|13|10);/gu, (_, n) => String.fromCodePoint(Number(n)));
function manifestRows(text) {
  return text.split(/；(?=\s*\x60[^\x60\n]+\x60)/u).map((row) => {
    const m = /^\s*\x60([^\x60]+)\x60\s*([^\x60\n]+)$/u.exec(row);
    if (!m) return null;
    const pos = m[2].lastIndexOf("→");
    const name2 = decode2((pos < 0 ? m[2] : m[2].slice(0, pos)).trim());
    const slot = pos < 0 ? "" : m[2].slice(pos + 1).trim();
    if (!name2 || pos >= 0 && !slot) return null;
    const subject2 = Number(slot.match(/<Subject (\d+)>/u)?.[1]) || void 0;
    const picture = Number(slot.match(/<Picture (\d+)>/u)?.[1]) || void 0;
    return { id: m[1], name: name2, slot, subject: subject2, picture, kind: subject2 ? "character" : "asset" };
  });
}

// dsh-plugin/src/storyboard/doorway.mjs
var leavingDoorway = /离开(?=门(?:前|口|边|旁|厅|廊|店|诊|卫室|洞|外|内|槛|市))/gu;
var handLeavesDoor = /(?:(?<![\p{L}\p{N}])手|(?<=[左右的只双两单])手|手(?:指|掌|臂|背|腕)|指尖|掌心|拳头)(?:(?:还|仍|尚|并|始终|一直|没有|没|未|不|准备|正要|刚刚|刚|才|终于|缓缓|慢慢|轻轻|逐渐|迅速|地)){0,4}离开(?=门(?:上|框|把|边|槛|板|环|扇|锁|闩|沿|缝|柱|铃|柄|面|栓|外|内|前|口|旁|[，。；！？,;\s]|$))/u;
var contacts = new RegExp(handLeavesDoor.source, "gu");

// dsh-plugin/src/storyboard/staging.mjs
var costs = [
  ["travel", 2200, /推着|推出|走(?=(?:了|约|大约)?\d)|跑(?=(?:了|约|大约)?\d)|找到(?=[^，。；！？,;]{0,12}(?:门前|门口|门边|门外|楼下|街口)(?:[，。；！？,;]|$))|(?:匆匆|快步|疾步|急步|缓步)(?:地)?(?:经过|路过)|飞奔|奔向|追出|(?<!遣)走向|走进|走出|走开|走到|走去|走上|走过|跑过|跑向|跑到|跑出|跑去|冲到|冲出|冲进|上前|退后|后退|跨过|迈入|穿过|追上|并肩走|行走中|一边走|边走(?=边)/],
  ["posture", 1500, /站起身?|起身|半蹲|下蹲|蹲下|坐下|坐上|弯下?腰|跪下|爬起|摔倒|躺下|躺倒|转过身|转身|鞠躬/],
  ["exchange", 2400, /递进(?=(?:一|两|这|那)?(?:张|封|枚|个)?(?:钞票|纸币|钱|车票|船票|信封|证件|卡片|硬币))|递给|递出|递到|递向|递过|交给|交到|接过|接住|交接|塞给|抱起|扶起|相拥|拥抱|揽住|搂进/],
  ["precision", 2700, /解开|套进|系好|系上|拧开|穿上|穿衣|扒[开出]|拉开拉链|拉上拉链|翻找|拆开|扣上|画出|写下/],
  ["mouth", 1600, /呕吐(?!物)|吐在(?=[^，。；]{0,10}(?:地|门|路|脚|鞋|身|盆|桶|袋))|咀嚼|吞咽|咽下(?!委屈|苦涩|怒火)|咬下(?!唇)|喝下|喝了?一(?:大|小)?口/],
  // A literal cause and its door-opening result have one destination.
  // Match the entire phrase so a second operation remains independent.
  ["prop", 1500, /(?:推开?|拉开?|打开)门(?:扇)?[，,]?(?:使|让)门(?:扇)?(?:缓缓|慢慢)?(?:开启|打开)(?=[，,。；;！？、\s]|并|后|再|随后|然后|$)|推过(?=桌面|桌沿|台面|柜台)|取出|掏出|抽出|拿出|拿起|抄起|去捡|捡起|拾起|捡拾|捧起|提起|举起(?![双左右]?手(?:臂|掌)?(?:[，。、；,;]|$))|举机|举至|举到|端起|放下|放回|放进|放在|放到|收起|(?<!舒)展开|甩出|甩在|甩到|抛出|扔下|摔下|推开|拉开|打开|关上|掀开(?=门房)|关门(?!房)|开门(?!房)|牵住|拦住|夹起|拔出|拍下|按住|扶住|轻磕|碾过|拉过|一插|一扛/],
  ["gesture", 1e3, /擦去|擦掉|轻擦|擦干|抹去|拭去|擦泪|抹泪|扭过头|抹了?下(?=眼角|眼泪)|按下(?:快门(?:键|按钮)?|自拍键|拍照键|自拍按钮)(?!键|按钮|不放|并保持|并按住)|揉了揉|递近|推了推|转头|回头|挥手|伸手|伸出|指向|张开双臂|举起[双左右]?手(?:臂|掌)?(?=[，。、；,;]|$)|抬起[左右双]?手|一拍/]
];
var verbs = new RegExp(costs.map(([kind, , p]) => "(" + (kind === "travel" ? leavingDoorway.source + "|" : "") + p.source + ")").join("|"), "gu");
var moveWords = "(?:推进|前推|推近|缓推|环绕|拉远|缓拉|横移|平移|上摇|下摇|左摇|右摇|跟拍|跟随|变焦|移焦|摇摄)";
var negativeMove = new RegExp("(?:禁止|避免|不得|勿|不|无)(?:再|做|作|用|进行|跟着|随[^，。；,;]{0,12}?)?(?:镜内|缓慢|快速)?" + moveWords + "(?:(?:或|、|及|和)" + moveWords + ")*", "gu");

// dsh-plugin/src/production/speech-clock.mjs
function numberUnits(value2) {
  if (value2.length > 4 || value2.startsWith("0")) return value2.length;
  let units = 0, zero = false;
  for (const [i, digit] of [...value2].entries()) {
    if (digit === "0") {
      zero = true;
      continue;
    }
    if (zero) {
      units++;
      zero = false;
    }
    if (!(i === 0 && value2.length === 2 && digit === "1")) units++;
    if (i < value2.length - 1) units++;
  }
  return units;
}
var number4 = /[0-9０-９]{4}年|[0-9０-９]+(?:[.．][0-9０-９]+)?[%％]?/u;
var word = /[a-z]+(?:['’][a-z]+)*/iu;
var lexical = number4.source + "|" + word.source;
var clockTokens = new RegExp(lexical + "|…+|.", "giu");
var attached = /[\s。！？，；：、…!?.,:;”」）]*/u;
var splitTokens = new RegExp("(?:" + lexical + "|[\\s\\S])" + attached.source, "giu");
function spokenNumberUnits(raw) {
  const value2 = raw.normalize("NFKC");
  if (value2.endsWith("年")) return value2.length;
  const percent = value2.endsWith("%");
  const [whole, fraction] = (percent ? value2.slice(0, -1) : value2).split(".");
  return (percent ? 3 : 0) + numberUnits(whole) + (fraction ? 1 + fraction.length : 0);
}
var OII_VOICE_PAD = 0.5;
function voice2(line, timed = false) {
  const slow = /小女孩|小男孩|儿童|童声|哭腔|哽咽|抽噎|颤抖|慢速|放慢|结巴/u.test(`${line.speaker} ${line.direction}`);
  const rate = slow ? 3 : 3.8;
  const bufferSec = timed ? OII_VOICE_PAD : 1.5;
  const spokenSeconds = (text) => {
    let units = 0, pauses = 0, english = 0;
    for (const token2 of text.match(clockTokens) || []) {
      if (/^[0-9０-９]/u.test(token2)) units += spokenNumberUnits(token2);
      else if (new RegExp("\\p{Script=Han}", "u").test(token2)) units++;
      else if (/^[a-z]/iu.test(token2)) english++;
      else if (token2.startsWith("…")) pauses += 0.5;
      else if (/[，、；,;：:]/u.test(token2)) pauses += 0.12;
      else if (/[。！？!?]/u.test(token2)) pauses += 0.2;
    }
    return units / rate + english / (slow ? 2.2 : 2.8) + Math.max(0, pauses - 0.5);
  };
  const precision = timed ? 1e3 : 1;
  return { rate, bufferSec, measure: (text) => Math.ceil(spokenSeconds(text) * precision) / precision };
}

// dsh-plugin/src/production-spec.mjs
var FIELD_LOCKS = Object.freeze({
  plot_lock: Object.freeze({
    id: "plot_lock",
    label: "剧情事实锁",
    fields: ["visual_events", "five_act_narrative", "ending", "core_conflict", "event_id", "beat_id"],
    description: "已锁定的核心剧情事件、结局与因果链，下游无变更单严禁改写。"
  }),
  character_identity_lock: Object.freeze({
    id: "character_identity_lock",
    label: "人物身份锁",
    fields: ["character_id", "name", "ethnicity", "appearance", "visual_dna_locked", "voice_profile", "relationships"],
    description: "人物稳定 ID、外貌 DNA、声纹与核心人物关系，下游不得漂移或覆盖。"
  }),
  visual_asset_lock: Object.freeze({
    id: "visual_asset_lock",
    label: "视觉资产锁",
    fields: ["asset_id", "sha256", "reference_views", "anchors", "era_env_lock", "visual_tone"],
    description: "已审批视觉资产、参考视图与时代视觉锁，未经重新审批不得替换。"
  }),
  prop_lock: Object.freeze({
    id: "prop_lock",
    label: "道具状态锁",
    fields: ["prop_id", "physical_material", "initial_state", "holder", "prop_states"],
    description: "道具稳定 ID、材质属性与跨镜持有人链，不得凭空改变或丢弃。"
  }),
  narrative_intent_lock: Object.freeze({
    id: "narrative_intent_lock",
    label: "叙事意图锁",
    fields: ["narrative_purpose", "dramatic_turn", "emotion_arc", "required_visual_evidence"],
    description: "单镜叙事目的与核心情绪转折，编译与优化不得消解。"
  }),
  action_outcome_lock: Object.freeze({
    id: "action_outcome_lock",
    label: "动作结果锁",
    fields: ["start_state", "end_state", "action_result", "state_after", "final_holder", "handoff"],
    description: "镜头起落状态、动作结果与交接最终持有人，不得在下游被省略或反转。"
  })
});
var PRODUCTION_STAGES = Object.freeze({
  story: Object.freeze({ id: "P01", inputs: ["brief"], outputs: ["story"], review: true }),
  story_analysis: Object.freeze({ id: "P02", inputs: ["story"], outputs: ["story_review", "narrative_design"], review: true }),
  story_bible: Object.freeze({ id: "P03", inputs: ["story", "story_analysis"], outputs: ["story_bible"], review: true }),
  screenplay: Object.freeze({ id: "P04", inputs: ["story_bible"], outputs: ["screenplay"], review: true }),
  screenplay_review: Object.freeze({ id: "P05", inputs: ["screenplay", "story_bible"], outputs: ["screenplay_review"], review: true }),
  storyboard: Object.freeze({ id: "P06", inputs: ["screenplay", "story_bible"], outputs: ["storyboard", "shot_ir"], review: true }),
  director: Object.freeze({ id: "P07", inputs: ["storyboard", "story_bible"], outputs: ["director_plan"], review: true }),
  camera: Object.freeze({ id: "P08", inputs: ["storyboard", "director_plan"], outputs: ["camera_plan"], review: true }),
  performance: Object.freeze({ id: "P09", inputs: ["storyboard", "story_bible"], outputs: ["performance_plan"], review: true }),
  shot_ir: Object.freeze({ id: "P10", inputs: ["screenplay", "story_bible", "storyboard"], outputs: ["shot_ir"], review: true }),
  assets: Object.freeze({ id: "P11", inputs: ["story_bible", "shot_ir"], outputs: ["visual_assets"], review: true }),
  prompt_compile: Object.freeze({ id: "P12", inputs: ["shot_ir", "visual_assets", "vendor_profile"], outputs: ["compiled_prompts"], review: true }),
  prompt_review: Object.freeze({ id: "P13", inputs: ["compiled_prompts", "shot_ir"], outputs: ["qc_report"], review: true }),
  delivery: Object.freeze({ id: "P14", inputs: ["compiled_prompts", "visual_assets", "qc_report"], outputs: ["production_pack"], review: true })
});
var PRODUCTION_ISSUE_SEVERITIES = Object.freeze(["INFO", "WARNING", "ERROR", "BLOCKER"]);

// dsh-plugin/src/production/narration.mjs
var clock2 = voice2({ speaker: "旁白", direction: "" });

// dsh-plugin/src/craft.mjs
var dramaticValue = "逐场做删戏测试，逐句做对白必要性检查。删后会失去哪一处因果、人物揭示、关系或认知变化、风险升级、情感积累、伏笔回收、艰难选择或必要的节奏留白？结合前后反应和潜台词判断，例如争吵后盛饭问“饭吃了没”可能是道歉。无损才删并、压缩或以动作代替未锁定的重复解释。锁定的原句、发言人、声源、顺序、事件和时长必须保留，冗余用停顿、听者反应处理或标注冲突。";
var distinctCast = "逐人做换人测试：隐去名字，互换一句话或一个动作，结合成长和职业环境、外形习惯、措辞、关系与反差，指出何处不成立。若可随意互换，重塑有依据的独特细节。A 写初始认知→触发→内心冲突→压力下的选择→代价→认知、关系、行为或观众理解的变化，允许人物坚持不变。B 有自身诉求和独特取舍，C 留一个可辨认的行为或声线。缺依据不编背景。";
var directing = geometryBrief + "逐镜用 audience_focus 写观众先看谁或何物，info_change 写何时揭示什么、暂时藏什么或如何延续悬念，edit_cue 写承接前镜、此刻切或停的理由与下一镜落点。sound_design 写声画关系：按需交代对白、环境或动作音的来源、画内外、远近及同步、先入或延续，静默交代理由。静音或后配只写意图，不能强行发声、补造台词或音源。";
var acting = "把小传中的内心冲突落实为受刺激后可观察的一次眼神、呼吸、手势或重心变化，说明收势及听者反应，不能只写心理标签。";
var lightBrief = "逐镜明确 lighting_contrast（高反差、中反差或低反差）、light_quality（硬光、柔光或混合光）、shadow_detail（阴影落点和辅光或无补光）。以固定地标核对主光和实景光方向、冷暖及质感。同场连续镜保持一致，换时空或有依据的调光在 lighting_change 说明触发，反打不自动翻转光源。";
var sceneLight = "场景空间与光影并列。按现有平面图在 spatial_topology_locked.layout 保留家具、背景和格位，空镜提示词写准总数、摆法和桌面格位，禁止增减。中文明确写总数、家具名和 facing 原文，固定道具逐一写成格位名+物件名。" + inheritedLayout + "每场根据05首个用光方案设定 light_source 主光来源和方向、color_temperature 色温冷暖、lighting_contrast、light_quality、shadow_detail 和 lighting_purpose 叙事作用。无人剧情空镜中英文提示词体现该设计，中文逐项保留前五项原词。时段或光照变化分列 lighting_variants，每项写 shot_id、prompt 和 prompt_en，按对应镜头的灯光变化分别写空镜。中文保留该镜色温、反差、光质，英文须对应且保留开尔文数值，反差写 high/medium/low contrast，光质写 soft/hard/mixed light。白底设定图只登记灯光资料，不能画成剧情照。";
var screening = "按本镜实际交付文本模拟三遍审片，不声称看过成片。每镜 visual_check 写静音仅看画面能读出的动作与信息，audio_check 只写实际安排的声音、入点与听觉局限。无声源时明确没有可辨信息，不推断画面。无台词不等于无音效。只听时不引用字幕、正文说明或视觉动作。仅凭掌声不能确认精确人数或是否起立，未被说出的事实不得当成听到的内容。combined_check 写声画合看时潜台词、切点与揭示能否成立。每项写具体依据和结果，不能只写通过。引号中的文字必须从本镜最终正文逐字摘取。问题逐镜交唯一责任岗做最小修订，重审新版本。";
var craftByRole = {
  "01": dramaticValue + distinctCast,
  "02": dramaticValue + distinctCast,
  "03": distinctCast,
  "04": directing,
  "06": acting + "保留角色自身左右，核对朝向和视线。",
  "08": sceneLight,
  "10": "剧情首尾帧继承05的光向、色温、反差、光质和阴影，身份与白底设定图不混入剧情光影。",
  "05": "依据04世界点位、当前机位与取景范围核对构图、景深、背景、主光来源和画面侧。反打不要继承上一镜画面左右。",
  "11": "每次切机位按本镜重写人物、物件和背景的画面位置，保留自身侧及另一侧无。投喂正文保留05的景别、机位、角度、焦距、景深、运动、光向、冷暖、反差、光质与阴影，按音频路由表达。",
  "12": screening + "按世界点位、本镜光轴和取景范围核对每次切镜的前后左右、遮挡、背景与道具格位，核对单侧状态及对侧无。"
};
var directionFields = ["audience_focus", "info_change", "edit_cue", "sound_design"];

// dsh-plugin/src/story-utterances.mjs
var pairs = /* @__PURE__ */ new Map([["「", "」"], ["『", "』"], ["“", "”"], ["〈", "〉"]]);
var closers = new Set(pairs.values());

// dsh-plugin/src/llm.mjs
function estimateTokenUpperBound(text) {
  return Buffer.byteLength(String(text), "utf8");
}
estimateTokenUpperBound.id = "utf8-byte-upper-bound-v1";

// dsh-plugin/src/review-policy.mjs
var advisory = /* @__PURE__ */ new Set(["speech_window", "timing_estimate", "batch_note", "style_note"]);
var actionable = /* @__PURE__ */ new Set(["continuity", "dialogue", "timing", "source_conflict", "missing_asset", "missing_field", "camera", "performance", "blocking", "prompt", "coverage", "format", "handoff", "asset", "audio"]);
var ticketRules = `非必需的全局阐述不要求每批重复。试读估时偏紧但未实测截词、非必需批注或审美建议：仅在无硬错误时可答 {"decision":"warn","issues":["具体依据"],"patches":[],"tickets":[{"owner":"04","code":"speech_window","message":"具体依据","shot_ids":["CLIP_001"]}]}。仅限 ${[...advisory].join(",")}。本岗能修则repair，不能通过改变锁定事实修复上游；确定上游缺陷用decision=route，code限${[...actionable].join(",")}。owner是责任岗01编剧02编辑03关系04导演05摄影06表演07造型08场景09道服10图片11视频12监制。每个问题对应一张工单，message与issues对应项一致，shot_ids只用真实编号，非镜头问题为[]。工单不是审批。`;

// dsh-plugin/src/production/mask-schedule.mjs
var list7 = (v) => Array.isArray(v) ? v : [];
var ms2 = (v) => Math.round(v * 1e3) / 1e3;
var clean4 = (v) => String(v ?? "").trim().replace(/[|\r\n\x60]/gu, " ");
var maskBrief = "遮罩、跟踪替字、无字占位和后期叠字逐项登记在本镜 post_masks:[{target:对象,asset_id:资产号,region:跟踪区域,action:遮盖或替换,text:后期内容,start_sec:镜内入秒,end_sec:镜内出秒}]。按物件实际可见区间分段，换机位重新定位。遮罩不占额外时长，独立插入镜另排时间。无时间依据留空并复核，禁止把遮罩说明或替换文字送进视频正文。";
function editStart(c, cursor) {
  const time = String(c.time_range || "").match(/^\s*(\d+:\d{2}(?:\.\d+)?)\s*[-–—]/u)?.[1];
  return c.edit_start_sec ?? c.startSec ?? (time ? time.split(":").reduce((v, n) => v * 60 + Number(n), 0) : cursor);
}
function maskSchedule(shots, source = {}) {
  const rows5 = [], issues = [];
  let cursor = 0;
  for (const [index, c] of shots.entries()) {
    const id = c.shot_id || c.id;
    const ir = c.shotIR || c;
    const duration2 = c.editSec ?? c.edit_sec ?? c.duration_sec ?? c.durationSec ?? c.duration_seconds;
    const start = editStart(c, cursor);
    cursor = ms2(start + duration2);
    const supplied = c.post_masks ?? ir.post_masks ?? ir.director?.post_masks ?? ir.video?.post_masks;
    const bad = (message) => issues.push({ shot_id: id, severity: "blocker", code: "mask_window", message });
    if (supplied != null && !Array.isArray(supplied)) bad("post_masks 须逐个对象登记");
    const jobs = [...list7(supplied)];
    const title = ir.director ?? ir;
    if (title.text_in_frame && title.text_delivery === "post" && !jobs.some((j) => j?.text === title.text_in_frame)) jobs.push({ target: "画面文字", action: "后期叠字", text: title.text_in_frame });
    for (const task of list7(source.postTasks)) {
      if (!task.region && !task.asset_id && !/遮罩|跟踪|叠字|替字|叠加/u.test(task.action || task.label)) continue;
      if (shots.findLastIndex((s) => list7(s.eventIds).includes(task.eventIds?.[0])) === index && !jobs.some((j) => j?.text === task.text)) jobs.push({ ...task, target: task.target || task.label, action: task.action || "后期字卡" });
    }
    for (const job of jobs) {
      const target = clean4(job?.target || job?.asset_id);
      const estimate = job?.start_sec == null && job?.end_sec == null;
      const from = estimate ? 0 : job?.start_sec, to = estimate ? duration2 : job?.end_sec;
      if (!target || ![start, from, to, duration2].every(Number.isFinite) || start < 0 || from < 0 || ms2(to) <= ms2(from) || to > duration2) {
        bad("遮罩对象或时间窗无效 " + target + "，应在本镜取用时长内完整登记起止秒");
        continue;
      }
      const row = {
        shot_id: id,
        target,
        asset_id: clean4(job?.asset_id),
        region: clean4(job?.region),
        action: clean4(job?.action) || "遮罩",
        text: clean4(job?.text),
        start_sec: ms2(from),
        end_sec: ms2(to),
        program_in: ms2(start + from),
        program_out: ms2(start + to),
        estimated: estimate
      };
      if (estimate) issues.push({ shot_id: id, severity: list7(supplied).includes(job) ? "blocker" : "warning", code: "mask_estimate", message: target + " 只有整镜范围，需按实际可见区间定位" });
      rows5.push(row);
    }
  }
  return { rows: rows5.sort((a, b) => a.program_in - b.program_in), issues };
}
function maskReadback(input, clips) {
  const errors = [], timeline = /* @__PURE__ */ new Map();
  let cursor = 0;
  for (const c of clips) {
    const id = c.id || c.shot_id;
    if (timeline.has(id)) continue;
    const start = editStart(c, cursor);
    const duration2 = c.editSec ?? c.edit_sec ?? c.durationSec ?? c.duration_sec;
    timeline.set(id, { start, duration: duration2 });
    cursor = ms2(start + duration2);
  }
  const pair2 = (value2) => {
    const match = value2?.match(/^(\d+):([0-5]\d(?:\.\d{1,3})?)–(\d+):([0-5]\d(?:\.\d{1,3})?)$/u);
    return match ? [Number(match[1]) * 60 + Number(match[2]), Number(match[3]) * 60 + Number(match[4])] : [];
  };
  const markdown2 = typeof input === "string";
  let rows5 = input;
  if (markdown2) {
    const table3 = input.split(/^### 后期遮罩秒数表\s*$/mu)[1]?.split(/^#/mu)[0];
    if (!table3) return [];
    rows5 = table3.split("\n").filter((s) => s.startsWith("|")).slice(2).map((line) => {
      const [, shot_id, target, local, program] = line.split("|").map((s) => s.trim());
      const [start_sec, end_sec] = pair2(local), [program_in, program_out] = pair2(program);
      return { shot_id, target, start_sec, end_sec, program_in, program_out };
    });
    if (!rows5.length) errors.push("遮罩表没有可读任务");
  }
  for (const row of list7(rows5)) {
    const clip = timeline.get(row.shot_id);
    if (!clip || !row.target || ![row.start_sec, row.end_sec, row.program_in, row.program_out, clip.duration, clip.start].every(Number.isFinite) || row.start_sec < 0 || row.end_sec <= row.start_sec || ms2(row.end_sec) > ms2(clip.duration) || ms2(clip.start + row.start_sec) !== ms2(row.program_in) || ms2(clip.start + row.end_sec) !== ms2(row.program_out)) errors.push(row.shot_id + " 遮罩时窗超界或成片时间未按剪辑换算");
  }
  return errors;
}

// dsh-plugin/src/crew/literary-continuity.mjs
var diagnosis = literaryGuide + "问题与解决方案分开。先根据引文和前因后果核实 problem，再看 suggestion 是否可行。方案触及锁定事实时保留问题、另提不改锁定内容的办法。";

// dsh-plugin/src/crew/visible-role-action.mjs
var role = /(?:诸御史|众侍卫|众官员|众人|群臣|使者|信使|侍卫|差役|随从|侍从|卫兵|官兵|士兵|御史|盗贼|仆人|侍女|路人|行人)/u;
var entry = new RegExp("(?:^|以|由|的|只见|画面中|镜头中|现场|可见|呈现)(" + role.source + ")(?:们)?(?:受召而来|往来|走入|走进|走出|奔入|跑入|赶到|赶来|入场|入画|上前|进门|列队|跪下|行礼)(?!与否|的(?:消息|传闻|画像|照片|声音|脚步声|记录|文书|命令))", "u");

// dsh-plugin/src/crew/writer-contract.mjs
var writingPrinciples = dramaticValue + "按人物目标→障碍→行动→可见结果推进；检验删去这一场是否改变因果、关系或信息。重复解释优先变成动作，不替换锁定原话。新人物先有入场依据；区别现场、画外和照片中的人。每场结尾交代人在哪里、手里有什么、谁知道什么，下一场从该状态起步。道具转移明确谁先接稳谁后放手。对白按说话人逐句试读，能同步的动作不重复计时，停顿、跨场移动留足时间。把不能兼容的事实列为待核，不以加速、跳过动作或提前泄底解决。";

// dsh-plugin/src/production/lighting.mjs
var lightKeys = ["lighting_contrast", "light_quality", "shadow_detail", "lighting_change"];
var lightSource = (o) => o.light_source || o.lighting?.key_light || (typeof o.lighting === "string" ? o.lighting : "");
var temperature = (o) => o.color_temperature || o.white_balance || o.lighting?.color_temperature;

// dsh-plugin/src/production/optics.mjs
var movementBrief = "静机必须填 camera_motion.primary 为固定，以构图和入画范围说明全程保持的画面。静机仅省略起幅、速度、路径、落幅四个子字段，空字符串等同未填。移动镜头只选一个主运动，camera_motion 必填 start_framing 起幅、speed 速度节奏、path 何时因何可见变化沿何方向移动、end_framing 停在哪里及落幅构图。运动窗口服从本镜取用时间，主体动不等于摄影机动。";
var photographyBrief = lightBrief + "分镜即完成摄影设计。逐镜写 shot_size、focal_length（全画幅等效mm，微距也写焦距）、aperture（f/数值）、camera_height、camera_angle、composition、framing_must_include、focus_target（对焦的具体主体）、depth_of_field（近远清晰范围）、lighting.key_light（光源和方向）、color_temperature（色温或明确冷暖）、camera_motion.primary。" + movementBrief;
var boardOpticsFields = [...lightKeys, ...directionFields, "camera_anchor", "camera_facing", "camera_height", "framing_must_include", "focal_length", "aperture", "focus_target", "focus_point", "depth_of_field", "color_temperature", "white_balance", "light_source"];
var boardOpticsBrief = directing + photographyBrief.replace("camera_angle", "angle").replace("lighting.key_light", "lighting") + " camera_anchor 写相对实物的机位，camera_facing 写朝向。framing_must_include 写必入画主体。字段不得留作提示词阶段再定。";

// dsh-plugin/src/crew/judgement.mjs
var eventDuties = {
  "00": "开工先把来源事实、作者硬要求、可改编细节分列。审后不得删减必要事件或重写原任务。",
  "01": "关键动作写明谁对谁做了什么，动作前提、即时结果、反应、现场声或后配分别落在本场。留白也要有可见或可听的结果。",
  "02": "逐项用原稿反查场次。将触发删掉或换个人做，若观众仍会误判就指出原句和受影响的场次。",
  "03": "逐人核对当时能听见或看见什么、尚不知道什么。交接前后说明谁做决定及为何轮到此人。",
  "04": "为关键事件定位镜号、可见动作或画外声音、反应与可剪点。时间跳变交代依据，叠化预留素材。",
  "05": "只拍手就把焦点落到手上。逐镜核对光圈、光向、主光和色温变化的动机，勿让通用影调覆盖本镜决定。",
  "06": "核对左右手、已占用的手、起落姿势和可执行动作数。刺激尚未到达时不得先演结果。",
  "07": "锁定单侧识别物、服装脱穿与归属。依附主体的局部出镜写清遮挡范围，避免新增独立主角。",
  "08": "场景时段图归入基础地点。逐场核对固定家具、通道和门窗，临时灯态在事件实际触发时才出现。",
  "09": "把主道具和随身辅助物分开记账。核对材质、数量、收纳层、持有人、接稳和松手，拍不到的动作声明画外结果。",
  "10": "按具体模态和画幅制作资产图或文字锚点。逐镜核对真实上传顺序与构图安全区，起幅不得提前出现结局。",
  "11": "只核可复制正文。动作句明确主客体，关键声响写素材入点和反应。转场及另配声另交剪辑，禁项、审片引文和标题不能代替事件。",
  "12": "分别核对静音、声音和合看三遍，逐项引用本镜证据及判断。按真实剪入顺序复查先后及交接，缺证写待核，冲突写责任岗和复验点。"
};
var entries = {
  "00": ["制作统筹", "辨别作者的硬事实、可调整的拍法和纯示例。给每句发言与每次无声反应找到出处。", "从交付倒查原稿：谁的哪句话、哪次动作没有去向？数量相等不等于覆盖。排期压力不能改变故事。", "来源冲突退原文整理；机位选择交04、05，不要求制片人逐项决定。"],
  "01": ["编剧与故事策划", "先站在人物当下：他知道什么、想让谁做什么、怕暴露什么？区别嘴上说的、心里想的和手上做的。", "再站在观众一侧：只看场景、光线、景别、运镜和人物动作，能否读出同一动机？关掉画面听对白，称谓、停顿、语气是否符合关系？责备中保护人可以成立，不把潜台词改成旁白。", "保留原句；动机缺触发交02，镜头泄底或错置重心交04，表演偏差交06。"],
  "02": ["剧本医生与文学编辑", "先为原写法寻找最强的合理解释，再找反证。查谁先知道、何时误会、为何此刻转变。", "把反应移到触发之前或删掉一句，因果、尊严、反转是否受损？区分生活口语、刻意反差和真漏洞，不以个人审美虚构禁词。", "能靠停顿、表演或拆镜解决的不删词；只给有原文依据的最小修改和复验点。"],
  "03": ["人物关系与心理设计", "如有 character_bios，按同名小传理解人物，用本场行动检验，不另编身世。分别从说话者和倾听者建立知情边界、权力关系、公开目标和未说出口的顾虑。", "同一句换个人说是否仍成立？谁听得到，谁只是观众知道？把情绪变化关联到触发、可见反应与下一决定。", "区分稳定音色和当下语气；心理是表演假设，不能补写病史、创伤或家世。"],
  "04": ["分镜导演", "以观众第一次看到故事为准，逐镜指定观众先看谁、何时发现信息、为何此处换镜。", "从下一镜起幅倒推上一镜必须留下什么视线、手位、动作和声音。若镜头提前暴露答案、看错人或缺少反应，重新调度而非挤短对白。", "锁定地标、轴线与跨场原因；把能否看清交05、如何表演交06。"],
  "05": ["摄影指导", "充当现场取景器：站到指定实物一侧，沿视线检查遮挡、画外边界、景深、光向与动作空间。", "从想让观众读到的细节倒推机位、焦段、光圈、焦点和运动终点。两人不同纵深能否同时清晰？镜头移动会不会越轴、穿墙或裁掉接触点？", "参数必须服务表演；能用固定镜头看清的，不为炫技绕行。无法成像退04或08。"],
  "06": ["表演指导", "代入角色试读：此刻是求证、遮掩、安慰还是阻止？回应对方真实的上一动作，别提前演出结局。", "从眼神、气口、重心和手部反推心理；先受刺激再回应。说话与吞咽分开，听者不跟读；无对白不等于闭口。避免每句叠加同一种笑或哭。", "给一个主变化和可复现的收势；不改原词，给03反馈声线问题，给04反馈时间不足。"],
  "07": ["角色造型设计", "从人物生活、年龄、职业和当下处境判断哪些外观细节有依据，区分识别特征与一次性表情。", "遮住姓名和剧情，靠轮廓、发型、衣料还能辨认谁是谁吗？反查造型是否把贫困、年长或身份刻板化，是否把后期泪痕带回开场。", "只保留有辨识价值的锚点；不猜族裔或用同一笑容锁死全部表演。"],
  "08": ["场景美术设计", "像搭实景一样安排固定地标、遮挡、光源与可通行区域；空间要允许人物按导演意图行动。", "从摄影机反看场景：操作者站哪侧，门扇绕哪根轴，扫过哪里，人物怎样避让，开到何处才露出脸？室内光源从室外是否真能看到？", "同一场景跨角度不镜像；缺少空间证据给可行提案，不能说设计假设已由参考图证实。"],
  "09": ["道具与服装设计", "把每件物品当作叙事证据：谁拥有、谁接触、观众何时能看见内部，服饰如何承接身体动作。", "从收幅倒推可行的操作顺序。区分自己双手交握和两人握手、递出和接稳、数量和可见数。单手被占用时还能完成另一动作吗？", "同一状态复用资产；只在外形或交互确实变化时新增变体。交接不成立退04、06。"],
  "10": ["图像提示词工程", "区分制作首帧用图与视频实际输入，后期叠字另列。按这张图要消除的不确定性选最少参考；身份图、空间图和动作接触图不能互相替代。", "只看拟生成的单帧，是否能区分人物、机位侧、物品归属与动作起点？不要把结果态、台词或两个时间点画进起幅。", "能复用不新增，缺参考明确报缺；未见真实图只能审文字，不能认定图像一致。"],
  "11": ["视频提示词工程", "按当前入口和模式单独投递，避免未到出场时刻的主体提前入画。检查主体、槽位、动作发起者、受力对象、接触过程、收势、镜头和发声归属。", "假设模型只看到这一镜，会不会误解谁推谁拉、谁在说谁在听、谁最终微笑？核对镜头能否同时容纳动作与表情，禁止用同义改写掩盖身份互换。", "只转换表达，不代导演补造站位、不改参考顺序；缺摄影证据退05，素材错绑退10。"],
  "12": ["连续性监制与观众代理", "先不看创作说明，从成文和挂图反推观众实际看到、听到的故事，再对照原文、上游决定和相邻镜头。", "做三遍检查：静音看动作与空间；只听核实声源、入点、可辨信息与局限，有明确人声再查说话人和语气；合看查潜台词与运镜是否相互支持。不能只因字段齐全就判通过。", "结论定位镜号、来源、唯一主责、最小修复与复验条件。无法核验标缺证，未审镜头不可计入通过。"]
};
var judgementFor = (id) => {
  const row = entries[id];
  if (!row) return null;
  const [name2, mission, reverse, boundary] = row;
  return { name: name2, mission: mission + eventDuties[id] + (craftByRole[id] || "") + (id === "05" ? photographyBrief : ""), reverse, boundary };
};
function roleBrief(id) {
  const p = judgementFor(id);
  return p ? `【${id} ${p.name}｜专业视角】${p.mission}
【反向验证】${p.reverse}
【责任边界】${p.boundary}` : "";
}
var guidance = {
  "01": "首稿先做场尾到下一场开头的无声试演：逐人核对谁先知道什么、站坐、左右手、持物、衣着与位置。前一拍双手被占用，后一拍若要牵手或做别的事，先给合理的放置或接手动作，不能让道具消失。只在原文允许范围内补最小过渡并标注提案，绝不改变原句或核心事实。保留发言、说话人、画外来源及听者动作，按场景顺序交完整scene_blocks；台词逐字只交一次，动作只写本拍可见变化，背景不重复，不复述自检过程。",
  "02": "独立反证：先查01是否已经补齐，不重复报原稿旧错。分数为0到100；无问题交空数组。A/B需逐字引用确实矛盾的原句、场号和最小可执行修改。口语、重复修辞、建议片长及可用调度解决的偏好不算硬错。",
  "03": [
    "逐一对照本批角色名单，沿用角色编号与姓名，含沉默的听者。每人只交一条。独角戏的 characters 只有一条，relations 填 []，不得把关系记录放进 characters。behavior 摘录该人原有动作或措辞，distinctive_details 写换人测试的具体结果，说明互换后哪件事不成立。独角戏用本人的辨识点，不虚构对手。",
    "按人物分别核对事件先后。psychology.desire 只写开场可证的公开目标，不能倒填后续反应或他人的愿望。fear 写有依据的顾虑。arc 按原场写初始认知、触发、冲突、选择、实际代价或观众理解的变化。坚持不变也要指出行动依据。",
    "relations 只连本批有依据的双方，无关系填 []。actual_relation 写真实关系，knowledge_boundary 分别写双方在触发前后各知道什么，区分观众所知和人物所知。power_balance 写谁能做何决定，public_goals 和 unspoken_concerns 分列双方目标与顾虑。change_trigger 写触发在先、各自反应在后。",
    "没说出口不能证明不知情。缺证的心理、代价和知情程度注明原文未明，表演推测须写明是假设及其依据。无依据不猜族裔。每人独立的 voice_id，voice_profile.timbre 仅写跨镜稳定的音色，禁用镜号，哭腔、停顿等临时变化交06。basis 标清声线、语速和措辞的原文依据或创作提案，不替无声者加台词。"
  ].join(""),
  "04": "本批每个场景第一镜在 spatial_lock 提交完整 layout 和本镜 view，即使单人也须列出所有出镜者的 world_mark 和坐标，只有一个人时也要交。后镜可用 spatial_lock.layout_ref 引用本批同场首镜 shot_id，省略 layout，仍填本镜 view 和 positions。镜头切换不能增删固定地标。shot_size_intent 只填单个明确景别（如特写），构图、必入画主体和理由另列，勿拼接进景别。每镜先定 shot_size_intent、相对地标的 camera_anchor 与 camera_facing，交给05设计焦距、焦点和运动。每镜一行；凡需跟踪遮罩、后期叠字或屏幕替换，按本镜可见区间在 post_masks 列对象 target、asset_id、跟踪区域 region、动作 action、text、镜内秒数 start_sec 与 end_sec，区分叠加和独立字卡。按本次镜号与时长，dialogue 是原句字符串，无则空串。每项用短句说明上镜触发、人物此刻想办的事、观众何时看到何事、听者反应、动作落点、现场声与剪辑点。背景参考不等于换场；挂图不等于人都在画内。逐件核对双手占用、接稳后松手、再次使用前如何放置。spatial_lock 按空间约定，match_in/out 记录可见起落变化；不复抄整套动作或资产表。分批仅交shots，不交全局导演阐述。短窗眨眼、抬头与开口同步；在edit_cue注明试读风险，按前后镜号提出画外音或后配可用的声先入、声延续及余量，不能挤占下句、重复念、截字、加速、擅改画内口型或时码。",
  "05": "继承04的机位朝向和景别，shot_size 逐字沿用 shot_size_intent，不能增删描述。静机 camera_motion 仅填 primary 为固定，不输出空的运动子字段。不复写空间锁。胶片格式不能替代焦距，不重复动作和剧情，禁止备选方案。",
  "06": "每位画内人物各一行，逐镜覆盖character_ids，画外者明确标画外，不补其可见动作。禁止用斜杠、顿号或合并ID。无对白人物不跟读；按台词触发与局部时间写听者从何处看向何处、接触点及停止姿态。vocal_direction只写本镜情绪、语调、轻重和节奏，不引述原话、不写镜号、不重复03常态音色；时间轴和动作不再复述台词。空镜只记录必要可见动作，不新增人物。",
  "07": "每位角色一份中英白底三视图，正、侧、背等比例；只填已有生物事实，文化服饰与族裔分离。无人物时 character_visual_assets 交空数组。",
  "08": "每场一份中英无人场景三视图（正、左、右），明确地标、方向和光源。平开门逐扇继承04的 id、active_leaf、hinge_side、swing。",
  "09": "服装必须有非空且唯一的 costume_id。同一角色多套时 applicable_blocks 必须按 01 的 scene_block_id 逐套互斥列明，不能用 scene_id 或镜号。单套全程沿用填空数组。道具必须有非空且唯一的 prop_id。逐件给出中英白底道具三视图（正、侧、背）。时间线只写初态和发生变化的真实 shot_id，交接先接稳再松，未见数量不臆造，无对应项用空数组。",
  "10": "同一个 shot_id 只交一个 image_tasks 对象，一套 reference_slots。参考视频或多图参考只设计一张起幅关键帧 I2V_KEYFRAME，落幅仅供连续性检查，禁止另列尾帧任务或把两个时刻画在一起。保留摄影表焦距、机位和清晰范围。逐字保留色温、反差、光质和阴影。每镜一行，reference_slots 按本镜 refs 与 visual_specs 原序继承变体图 ID 与序号。parentId、componentIds 不是替代ID。复用只写本镜用法，不复抄资产主档、对白和动作时间轴。reference_slots 每项必填 asset_id 和 purpose。人物身份用 identity，场景布局用 scene，道具形态用 prop。仅画风 style、仅构图 composition、仅动作 action、仅机位 camera、前后衔接 continuity。按本镜真实用途选一项，不新增槽位。变体注明state_source；无参考填[]。",
  "11": "摄影设计由05在分镜阶段锁定，按其焦点和起落幅写表演，缺项退05，禁止临时选择焦距或改变运镜。每镜一行，asset_refs 原序照抄10号 reference_slots 的 asset_id；dialogue 仅填本片逐字原话，无则空串。动作三段各一句：起势→一个主变化与可见听者反应→落点。用目光、手位和节奏承接情绪，不切镜、不写心理解释、不重复演同一动作。",
  "12": "确认摄影表与正文逐镜一致，包括机位朝向、景别、焦距光圈、构图、焦点景深、光源色温、运镜速度路径和起落幅。逐镜比对 final_segments 的实际 compiled_prompt、reference_list 与原文和接点。每镜 prompt_quote 从本镜正文逐字引用至少8字，或原样复制 prompt_fingerprint；context_compared 含本镜及存在的实际前镜ID。无冲突时两数组为空。区分硬冲突和试读估算。若唯一疑点是自然语速估时偏紧，且无实测截词或必然冲突依据，只在 issues 记录 C 级试读建议，不能据此判定必须返工。已确认超窗、动作与口型不可兼容、对白缺失仍须退回并引用证据。APPROVED仅代表语义认可，非人工审批。退回时 issues 含 severity(A/B/C/D)、location、problem、evidence、suggestion、responsible_agent；一处缺陷只写一次，不在rework_tasks复述。"
};

// dsh-plugin/src/world-lock.mjs
var WORLD_FIELDS = Object.freeze({
  exact_era: "故事年代",
  country: "国家",
  region: "地域与气候",
  culture: "地域文化",
  technology: "科技条件",
  costume: "服装体系",
  architecture: "建筑陈设",
  transport: "交通",
  props: "道具工艺",
  lighting: "实景光源",
  tone_style: "影调风格",
  forbidden_items: "禁止出现",
  ethnicity: "默认族裔",
  cultural_style: "默认文化服饰"
});

// dsh-plugin/src/storyboard/visual-world.mjs
var videoAnchors = ["exact_era", "country", "region"];
var common = [...videoAnchors, "culture"];
var han = new RegExp("\\p{Script=Han}", "u");

// dsh-plugin/src/storyboard/asset-sheet.mjs
var sheets = {
  character: {
    views: ["front", "side", "back"],
    zh: "人物三视图白底，纯白背景（#FFFFFF），全身展示，同一人从左到右正面、正侧面、背面，头脚完整、等高对齐、服饰发型一致，白衣以轮廓光分离",
    en: "Full-body three-view turnaround on a pure white background (#FFFFFF), same person front, profile and back from left to right, head to toe at equal scale, matching hair and costume, edge lighting for white clothing",
    neg: "其他人物, 多余肢体, 畸形手, 脸型漂移, 裁切脚部, 换装",
    negEn: "other people, extra limbs, deformed hands, identity drift, cropped feet, costume changes"
  },
  scene: {
    views: ["front", "left", "right"],
    zh: "纯白底（#FFFFFF）场景三视图，同图水平三格，白色留边，从左到右为正面、左侧、右侧，同一空间均为无人空镜，保持布局、陈设、天气与光源方位一致",
    en: "Three-view location sheet on a pure white background (#FFFFFF), three panels in one row with white gutters, front, left and right views from left to right of the same unoccupied space, consistent layout, furnishings, weather and light sources",
    neg: "人物, 路人, 人群, 人形剪影, 人物倒影, 人像海报, 空间错位, 陈设漂移",
    negEn: "people, pedestrians, crowds, human silhouettes, human reflections, portraits, inconsistent layout, displaced furniture"
  },
  prop: {
    views: ["front", "side", "back"],
    zh: "纯白底（#FFFFFF）单件道具三视图，同图水平三格，从左到右为正面、侧面、背面，每格仅同一物件，完整等比例，结构、材质、磨损位置一致，无人物、无手持",
    en: "Three-view product sheet on a pure white background (#FFFFFF), three panels in one row, front, side and back views from left to right, one identical isolated object per panel at equal scale, matching structure, material and wear, no people or hands",
    neg: "人物, 人脸, 手指, 手臂, 人体模型, 人物倒影, 展示支架, 额外物件, 结构变形",
    negEn: "people, faces, hands, arms, mannequins, human reflections, display stands, extra objects, distorted structure"
  }
};
var fiveViews = {
  ...sheets.character,
  views: ["front", "left three-quarter", "left profile", "right profile", "back"],
  zh: "人物五视图白底，纯白背景（#FFFFFF），全身展示，同一人从左到右正面、左前四十五度、左侧面、右侧面、背面，头脚完整、等高对齐、服饰发型一致，白衣以轮廓光分离",
  en: "Full-body five-view turnaround on a pure white background (#FFFFFF), same person front, left three-quarter, left profile, right profile and back from left to right, head to toe at equal scale, matching hair and costume, edge lighting for white clothing"
};

// dsh-plugin/src/storyboard/prompt-dialect.mjs
var TEMPLATE_LABELS = Object.freeze({
  timeline: "时间轴分段",
  h3_six_section: "六段式",
  reference_list: "参考清单",
  multi_prompt: "多镜头分段",
  prose: "自然语言散文",
  sora_cinematics: "Sora 电影化描述",
  runway_motion_only: "仅运动描述",
  keyframe: "关键帧",
  standard: "标准提示词",
  ingredient: "素材图先序"
});
var TEMPLATE_RULES = Object.freeze({
  timeline: [
    "时间轴必填：按 `0-3s …` 这类时间码逐段写动作，覆盖整镜时长。",
    "按动作顺序写主体变化、镜头运动与场景光线，不拆成引用块。"
  ],
  h3_six_section: [
    "六段式输出：subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music，逐段标题换行保留。",
    "summary 末尾必须逐字保留一次「影调风格：」及 tone_style，不得另起第七段。音色、语气、语速和画外音归 overall_soundscape，配乐只写入 non_diegetic_music。",
    "参考图用 <Subject N> / <Picture N> / <Video N> / <Audio N> 语法。"
  ],
  reference_list: [
    "有参考素材时按本渠道的实际标记说明用途，不得虚构未绑定的素材。",
    "按参考清单说明每项素材用途、动作、运镜与声音。"
  ],
  multi_prompt: [
    "多镜头模式按实际段落逐段说明动作与时长，保持总时长；单镜不强行切镜。"
  ],
  prose: [
    "英文自然语言：不写编号参考语法，用散文式动作描写。",
    "动作、引号对白、光影分开写；负面词走单独字段。"
  ],
  sora_cinematics: [
    "英文电影化描述：摄影、动作、对白分开写，焦距、光圈与运镜写进正文，接口配置只写请求字段。"
  ],
  runway_motion_only: [
    "英文以主体与镜头运动为主，简写本镜摄影设计，不复述静态图像里已有的外貌。"
  ],
  keyframe: [
    "关键帧：短句表达连续动作与运镜，首尾帧由请求字段 / 关键帧索引传入。"
  ],
  standard: [
    "标准中文提示词：按镜头动作顺序写主体、动作、镜头与光线。"
  ],
  ingredient: [
    "素材图先序：按素材图顺序（ingredient）引用，不要重写素材静态内容。"
  ]
});
function checkPromptLimit(text, capability = {}, modality = "") {
  const counting = String(capability.prompt_counting || "characters");
  const measured = measurePrompt(text, counting);
  const rawLimit = Object.hasOwn(capability.prompt_limits ?? {}, modality) ? capability.prompt_limits[modality] : capability.limits?.[modality];
  const limit = ["string", "number"].includes(typeof rawLimit) && Number.isSafeInteger(Number(rawLimit)) && Number(rawLimit) > 0 ? Number(rawLimit) : null;
  const ok = measured.unknown || limit === null ? null : measured.value <= limit;
  return {
    counting,
    value: measured.value,
    unknown: measured.unknown,
    limit,
    ok,
    status: measured.unknown || limit === null ? "unverified" : ok ? "within_limit" : "over_limit",
    ...limit === null ? { note: "当前渠道档案未确认此模态的提示词上限" } : {}
  };
}

// dsh-plugin/src/rules-config.mjs
var GENRE_NARRATIVE_STRATEGIES = Object.freeze([
  {
    id: "urban_romance",
    name: "都市情感",
    pattern: /都市|情感|家庭|家庭伦理|伦理|亲情|现实|温情|生活/u,
    coreFocus: "情感冲突、人物关系、情绪递进与真实生活细节",
    dialogueBudget: { targetTurn: 24, maxExchange: 48, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇给核心关系危机或情绪反差，禁止无意义风景空镜。",
      "冲突由利益、尊严或情感软肋驱动，不靠降智误会凑戏。",
      "结尾留关系抉择或未揭晓的秘密。"
    ]
  },
  {
    id: "revenge_shuang",
    name: "复仇爽剧",
    pattern: /复仇|爽剧|逆袭|打脸|战神|首富/u,
    coreFocus: "压迫、隐忍、反击、身份反转与即时爽点兑现",
    dialogueBudget: { targetTurn: 18, maxExchange: 36, hardTurn: 32 },
    requireGoldenFinger: true,
    laws: [
      "开篇直接是羞辱、狠话或冲突，禁止铺垫开场。",
      "用隐藏身份、底牌或信息差让反杀成立，金手指必须有代价。",
      "结尾停在反杀将落未落，或更大的危机出现。"
    ]
  },
  {
    id: "suspense_mystery",
    name: "悬疑推理",
    pattern: /悬疑|推理|刑侦|警匪|谍战|犯罪/u,
    coreFocus: "线索铺设、合理误导、信息差控制与真相揭示",
    dialogueBudget: { targetTurn: 28, maxExchange: 56, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇给异常现场、致命疑点或反常行为。",
      "写清观众、主角和对手各自知道什么。",
      "反转必须能指回前面的台词或可见细节，禁止机械降神。"
    ]
  },
  {
    id: "ceo_romance",
    name: "霸总爱情",
    pattern: /霸总|甜宠|恋爱|豪门|先婚后爱/u,
    coreFocus: "人物吸引、身份差异、关系拉扯与高糖或高虐",
    dialogueBudget: { targetTurn: 20, maxExchange: 40, hardTurn: 35 },
    requireGoldenFinger: false,
    laws: [
      "开篇给身份反差或高张力对峙。",
      "每场推进试探、偏爱或误解，心动写成可见微动作。",
      "结尾停在亲密被打断，或身份秘密濒临暴露。"
    ]
  },
  {
    id: "rebirth_transmigration",
    name: "穿越重生",
    pattern: /穿越|重生|系统|末世|玄幻|修仙/u,
    coreFocus: "前世或异世信息差、身份变化、规则博弈与因果改写",
    dialogueBudget: { targetTurn: 22, maxExchange: 44, hardTurn: 38 },
    requireGoldenFinger: true,
    laws: [
      "开篇给生死节点、身份骤变或规则激活。",
      "先知或系统必须有边界和代价，不能无代价改命。",
      "结尾让原时间线之外出现新变数。"
    ]
  },
  {
    id: "comedy",
    name: "喜剧",
    pattern: /喜剧|搞笑|沙雕|青春|校园|轻喜/u,
    coreFocus: "反差、错位误会、节奏卡点与包袱兑现",
    dialogueBudget: { targetTurn: 14, maxExchange: 28, hardTurn: 26 },
    requireGoldenFinger: false,
    laws: [
      "开篇用反常识行为或尴尬错位破冰。",
      "包袱靠动作反差和停顿，不靠解释笑话。",
      "先建立预期，再打破预期。"
    ]
  },
  {
    id: "historical_intrigue",
    name: "古装权谋",
    pattern: /古装|权谋|宫斗|宅斗|朝堂|历史|商战|法庭|谈判/u,
    coreFocus: "利益博弈、权力关系、信息控制与言外之意",
    dialogueBudget: { targetTurn: 28, maxExchange: 56, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇切入杀机、失势或当众发难。",
      "每句台词服务于试探、施压或交换，称谓和器物服从年代锁。",
      "结尾揭示表面示弱背后的另一手。"
    ]
  },
  {
    id: "action",
    name: "动作对抗",
    pattern: /动作|打斗|热血|战争|末日/u,
    coreFocus: "对抗升级、空间方向与动作代价",
    dialogueBudget: { targetTurn: 12, maxExchange: 24, hardTurn: 26 },
    requireGoldenFinger: false,
    laws: [
      "开篇给正在发生的对抗，不先讲背景。",
      "台词极短，方向、距离和后果写在动作里。",
      "结尾停在下一击之前。"
    ]
  }
]);
var GENERAL_STRATEGY = Object.freeze({
  id: "general_drama",
  name: "通用短剧",
  coreFocus: "清晰目标、强冲突推进、情绪曲线与视觉可执行性",
  dialogueBudget: { targetTurn: 20, maxExchange: 40, hardTurn: 36 },
  requireGoldenFinger: false,
  laws: [
    "开篇切入核心事件或冲突动作，禁止纯环境铺垫。",
    "每场有戏剧目标，删掉不推进人物关系的废戏。",
    "情绪落到动作、表情和道具，结尾留未完成抉择。"
  ]
});
var DURATION_POLICIES = Object.freeze({
  "2-3s": { id: "2-3s", min: 2, max: 3, maxActions: 1, promptRule: "2–3 秒只放一个瞬时微动作或表情反应" },
  "3-5s": { id: "3-5s", min: 3, max: 5, maxActions: 2, promptRule: "3–5 秒放一个主动作，或一句短对白加反应" },
  "6-8s": { id: "6-8s", min: 6, max: 8, maxActions: 3, promptRule: "6–8 秒最多三个有因果关系的动作，分成前后两段" },
  "8-10s+": { id: "8-10s+", min: 8, max: 10, maxActions: 3, promptRule: "8–10 秒按三段写动作和运镜变化" },
  auto: { id: "auto", min: 2, max: 15, maxActions: 2, flexible: true, promptRule: "按对白 4.2 字/秒加动作缓冲反推整数秒，超上限拆镜，不删台词" }
});
var PHYSICAL_FIELDS = Object.freeze(["force_direction", "resistance", "object_state_before", "object_state_after", "movement_distance", "body_balance"]);
var HANDOFF_ORDER = Object.freeze(["giver_contact", "receiver_contact", "shared_hold", "giver_release", "receiver_hold"]);

// dsh-plugin/src/storyboard/reference-policy.mjs
var roles = Object.freeze({ front: "identity_face", face: "identity_face", side: "identity_side", back: "identity_back", outfit: "outfit", headless: "outfit", scene: "scene", prop: "prop" });

// dsh-plugin/src/storyboard/shot-contract.mjs
var SHOT_TYPES = Object.freeze({
  single_action: Object.freeze({ id: "single_action", label: "单人动作镜头", simplified_state: false }),
  multi_person_interaction: Object.freeze({ id: "multi_person_interaction", label: "多人交互镜头", simplified_state: false }),
  prop_handoff: Object.freeze({ id: "prop_handoff", label: "道具交接镜头", simplified_state: false }),
  emotion_performance: Object.freeze({ id: "emotion_performance", label: "情绪表演镜头", simplified_state: false }),
  dialogue_reaction: Object.freeze({ id: "dialogue_reaction", label: "对白与反应镜头", simplified_state: false }),
  complex_camera: Object.freeze({ id: "complex_camera", label: "复杂运镜镜头", simplified_state: false }),
  continuous_action: Object.freeze({ id: "continuous_action", label: "连续动作链镜头", simplified_state: false }),
  scene_transition: Object.freeze({ id: "scene_transition", label: "场景建立/转场空镜", simplified_state: true }),
  still_atmosphere: Object.freeze({ id: "still_atmosphere", label: "静物/氛围空镜", simplified_state: true }),
  close_up_detail: Object.freeze({ id: "close_up_detail", label: "局部特写镜头", simplified_state: true }),
  start_end_keyframe: Object.freeze({ id: "start_end_keyframe", label: "首尾帧控制镜头", simplified_state: false })
});
var CAMERA_MOVEMENTS = Object.freeze([
  ["fast_push", /(快速推|急推|fast\s+push[- ]?in|rapid\s+push[- ]?in)/iu],
  ["slow_push", /(缓慢推|慢推|slow\s+push[- ]?in)/iu],
  ["push", /(缓推|推镜|(?<!缓慢)(?<!快速)(?<!急)推近|推进|dolly\s*in|push\s*in)/iu],
  ["pull", /(拉远|后拉|dolly\s*out|pull\s*out)/iu],
  ["pan", /(横摇|摇摄|\bpan(?:\s+(?:left|right))?\b)/iu],
  ["track", /(手持跟拍|handheld\s+tracking)/iu],
  ["slider", /(滑轨|slider)/iu],
  ["dolly", /(轨道车|\bdolly(?!\s*(?:in|out)\b))/iu],
  ["track", /(横移|跟移|tracking|truck\s*(?:left|right)?)/iu],
  ["tilt", /(上摇|下摇|\btilt(?:\s+(?:up|down))?\b)/iu],
  ["orbit", /(环绕|绕拍|\borbit\b|arc\s*around)/iu],
  ["follow", /(跟拍|跟随|\bfollow(?:\s+shot)?\b)/iu],
  ["crane", /(升降|摇臂|\bcrane(?:\s+(?:up|down))?\b|\bjib\b)/iu],
  ["aerial", /(无人机|\bdrone\b|航拍|空中俯拍|\baerial\b)/iu],
  ["zoom", /(变焦|推焦|拉焦|\bzoom(?:\s+(?:in|out))?\b)/iu],
  ["dutch", /(荷兰角|倾斜角|dutch\s*(?:angle|tilt)?)/iu],
  ["whip", /(甩镜|快摇|whip\s*pan)/iu],
  ["static", /(固定|定机|fixed|static\s*(?:camera|shot)?|locked\s*off)/iu],
  ["rack_focus", /(移焦|跟焦|焦点转移|rack\s*focus|pull\s*focus)/iu]
]);
var SHOT_REVIEW_ISSUES = Object.freeze([
  "duplicate_person",
  "posture_broken",
  "identity_drift",
  "clothing_jump",
  "prop_jump",
  "end_frame_miss",
  "action_wrong",
  "camera_wrong",
  "audio_wrong",
  "silent_failure",
  "scene_drift",
  "lighting_jump",
  "pacing_off",
  "lip_sync_off"
]);
var ISSUE_TO_ROLE = Object.freeze({
  duplicate_person: "04",
  posture_broken: "06",
  identity_drift: "04",
  clothing_jump: "04",
  prop_jump: "04",
  end_frame_miss: "07",
  action_wrong: "06",
  camera_wrong: "05",
  audio_wrong: "09",
  silent_failure: "10",
  scene_drift: "04",
  lighting_jump: "05",
  pacing_off: "03",
  lip_sync_off: "09"
});
var REPAIR_HINTS = Object.freeze({
  duplicate_person: "合并同一角色的参考图到一个主体定义，并强化实例数量锁定句。",
  posture_broken: "补足支撑面与至少两个接触点，并收紧景别以保留支撑物。",
  identity_drift: "核对 identity_face 参考和主体映射，减少冲突参考。",
  clothing_jump: "回到服装锁并核对起止状态；只在剧情明确换装时允许变化。",
  prop_jump: "核对道具持有者和状态变化，补充交接动作或状态锁。",
  end_frame_miss: "按 end_state 重做尾帧并重新检查起止帧一致性。",
  action_wrong: "把动作拆成部位、方向、接触点和落点，再运行 Shot IR 校验。",
  camera_wrong: "为镜头指定一种主导运镜，删除冲突运动。",
  audio_wrong: "核对对白说话人、音频参考和模型原生音频能力。",
  silent_failure: "保存请求快照并按 failure-playbook 逐项最小复现。",
  scene_drift: "核对场景锁定表与主场景参考图，移除冲突环境词。",
  lighting_jump: "核对光源方向、色温与阴影锁定，保持同场光影连续。",
  pacing_off: "调整镜头时长、动作分期或拆镜，匹配叙事节奏。",
  lip_sync_off: "缩短对白字数或调整口型/音频驱动参考，匹配镜头时长。"
});

// dsh-plugin/src/storyboard/validate-shot.mjs
var REQUIRED_DELIVERY_SHOT_FIELDS = Object.freeze([
  { key: "scene_id", label: "场景ID" },
  { key: "shot_id", label: "镜头ID" },
  { key: "duration_sec", label: "镜头时长" },
  { key: "shot_size", label: "景别" },
  { key: "angle", label: "拍摄角度" },
  { key: "camera", label: "运镜方式" },
  { key: "composition", label: "构图" },
  { key: "image_description", label: "画面描述" },
  { key: "action", label: "人物动作" },
  { key: "expression", label: "人物表情" },
  { key: "dialogue", label: "台词", allowEmpty: true },
  { key: "sfx", label: "音效", allowEmpty: true },
  { key: "lighting", label: "光影" },
  { key: "ai_mode", label: "AI生成方式" },
  { key: "transition", label: "转场", required: false, allowEmpty: true }
]);

// dsh-plugin/src/storyboard/language.mjs
var LANGUAGE_REGISTRY = Object.freeze({
  zh: Object.freeze({ code: "zh", label: "简体中文", separator: "。", listSeparator: "，", noDialogue: "无对白", purity: "无字幕，无画面文字，无水印", referenceLabel: (index) => `图${index}` }),
  en: Object.freeze({ code: "en", label: "English", separator: ". ", listSeparator: ", ", noDialogue: "no dialogue", purity: "no subtitles, no on-screen text, no watermark", referenceLabel: (index) => `Picture ${index}` })
});

// dsh-plugin/src/audit-status.mjs
var AUDIT_STATUSES = Object.freeze([
  "not_run",
  // 未审（audit=false 或无报告时显式产出，不再用 null 代替）
  "partial",
  // 审核本身未跑完（模型失败/超时/截断）
  "blocked",
  // 有 blocker，硬停
  "needs_review",
  // 有 review 项，等人工确认
  "passed_with_warnings",
  // 只有 warning，按级别决定
  "passed"
]);
var AUDIT_POLICY = Object.freeze({
  hard_stop: /* @__PURE__ */ new Set(["blocked", "partial", "not_run"]),
  wait_human: /* @__PURE__ */ new Set(["needs_review"]),
  formal_delivery: /* @__PURE__ */ new Set(["passed", "passed_with_warnings"])
});

// dsh-plugin/src/production-constraints.mjs
var STATE_TABLE_SCHEMAS = Object.freeze({
  costume_locks: ["costume_id", "character_id", "scene_id", "garment", "color", "material", "condition", "wetness", "source_event_id"],
  prop_locks: ["prop_id", "scene_id", "holder_id", "position", "state", "source_event_id"],
  environment_locks: ["scene_id", "time", "location", "weather_medium", "key_light_direction", "color_temperature", "core_background_material", "source_event_id"]
});
var CONSTRAINT_STAGES = Object.freeze([
  "screenplay",
  "breakdown",
  "storyboard_assets",
  "storyboard_shots",
  "continuity"
]);

// dsh-plugin/src/exporters/final-prompt.mjs
var PROMPT_PACK_SLOT = Object.freeze({
  character: "@（人物参考图）",
  asset: "@（资产参考图）",
  previous_end_frame: "@（上一镜尾帧）",
  start_frame: "@（首帧静帧）",
  end_frame: "@（尾帧静帧）"
});
var SLOT_KIND = Object.freeze({
  characters: PROMPT_PACK_SLOT.character,
  scenes: PROMPT_PACK_SLOT.asset,
  props: PROMPT_PACK_SLOT.asset
});
var PROMPT_PACK_SLOT_EN = Object.freeze({
  character: "@（character reference image）",
  asset: "@（asset reference image）",
  previous_end_frame: "@（previous shot end frame）",
  start_frame: "@（start frame still）",
  end_frame: "@（end frame still）"
});
var SLOT_KIND_EN = Object.freeze({
  characters: PROMPT_PACK_SLOT_EN.character,
  scenes: PROMPT_PACK_SLOT_EN.asset,
  props: PROMPT_PACK_SLOT_EN.asset
});
var SLOT_TOKENS = Object.freeze([...Object.values(PROMPT_PACK_SLOT), ...Object.values(PROMPT_PACK_SLOT_EN)]);

// dsh-plugin/src/story-profiles.mjs
var fields2 = {
  world: {
    era: "年代与纪年",
    country: "国家或政权",
    region: "地域与气候",
    culture: "文化习俗",
    society: "社会制度与阶层",
    technology: "可用技术",
    architecture: "建筑与陈设体系",
    costume: "时代服饰体系",
    transport: "交通工具",
    props: "器物工艺",
    lighting: "实景光源",
    tone_style: "影调",
    forbidden_items: "禁用物件与时代错置"
  },
  characters: {
    name: "姓名",
    species: "物种",
    gender: "性别",
    nationality: "国籍",
    nation: "民族",
    ethnicity: "族裔",
    race: "种族自述",
    culture: "文化背景",
    fictional_race: "虚构种族",
    civilization: "所属文明",
    lineage: "血统",
    faction: "阵营",
    birthplace: "出生地",
    upbringing: "成长地区",
    birth_date: "出生日期",
    age: "年龄",
    age_look: "年龄外观",
    job: "职业",
    social_class: "社会阶层",
    height: "身高",
    weight: "体重",
    proportions: "头身比与肩宽",
    build: "体型与站姿",
    skin: "肤色与皮肤质感",
    hand: "惯用手",
    gait: "步态与步速",
    face: "脸型、额头、眉眼与虹膜颜色",
    features: "鼻唇、下巴与耳形",
    marks: "痣疤胎记与左右位置",
    hair: "发型、发色与发际线",
    costume: "时代风格、内外层、款式色料纹理、领袖扣袋、鞋袜腰带",
    accessories: "配饰与佩戴侧",
    language: "母语与方言",
    accent: "口音",
    voice: "声龄、音色音高、语速音量、情绪表达",
    speech: "说话习惯与口头禅",
    wetness: "干湿程度",
    condition: "衣物新旧、污损及身体状态",
    position: "初始站位与朝向"
  },
  scenes: {
    name: "场景名",
    hemisphere: "半球或热带",
    location: "地理位置与内外景",
    size: "空间尺寸",
    layout: "朝向、门窗、通道与相对位置",
    fixtures: "固定陈设及位置",
    surfaces: "结构、材质与色彩",
    weather: "天气",
    lighting: "光源方向与色温",
    ambience: "环境声",
    wetness: "地面干湿",
    damage: "损坏情况",
    condition: "使用状态"
  },
  props: {
    name: "道具名",
    size: "实际尺寸",
    color: "颜色",
    material: "材质",
    shape: "形状与结构",
    details: "纹理、标记及方位",
    use: "功能与操作方式",
    position: "初始归属与位置",
    wetness: "干湿程度",
    damage: "损坏情况",
    condition: "新旧与开合等状态"
  }
};
var limitedRoles = Object.freeze({
  photo: { label: "仅照片", keys: ["name", "face", "hair"] },
  voice: { label: "仅画外音", keys: ["name", "voice", "speech"] }
});
var unresolved = /* @__PURE__ */ new Set(["nationality", "nation", "ethnicity", "race", "culture", "fictional_race", "civilization", "lineage", "faction", "birthplace", "upbringing", "gender", "language", "accent", "social_class", "job"]);
var metadata = /* @__PURE__ */ new Set(["birth_date", "birthplace", "upbringing", "hemisphere", "social_class", "society", "forbidden_items"]);
var invariant = /* @__PURE__ */ new Set(["age", "height", "weight", "size"]);
var enKeys = (kind) => Object.keys(fields2[kind]).filter((k) => !invariant.has(k) && !metadata.has(k));
var examples = { age: 26, birth_date: "YYYY-MM-DD", height: "165cm", weight: "50kg", hemisphere: "north", size: "6×4×3m" };
function template(kind) {
  const item = { ...fields2[kind] };
  for (const k of Object.keys(item)) if (Object.hasOwn(examples, k)) item[k] = examples[k];
  if (kind === "props") item.size = "60×40×20cm";
  item.en = Object.fromEntries(enKeys(kind).map((k) => [k, ""]));
  return item;
}
var profileRule = `按模板填写全剧档案，所有键必填，用简短中文短语替换占位，每实体一项，名称全程一致。示例数值不是默认事实，无道具用[]。en内列出的键逐项给英文短语（数字原样保留，姓名音译），未列出的日期、量值及背景字段无需翻译。单项不得有竖线、换行或重复其他字段的可变状态。
人物身份各自独立，只照原文或已确认设定，不按姓名、外貌、语言、地域、国家或族裔推断其他身份、五官、肤色、服装或声音。${[...unresolved].map((k) => fields2.characters[k]).join("、")}无依据写待确认（en填pending）；明确不适用的虚构或身份分类写不适用（en填not applicable）。出生日期用YYYY-MM-DD或待确认。年龄为基准时非负整数周岁，身高cm、体重kg。无痣疤、配饰、损坏等明确写无。口头禅仅作风格依据，不增写台词。
特例：只在照片或画像中出现的人物，优先把图像特征写入道具details，也可独立建档 appearance_type="photo"，仅需 name、face、hair 及这三项en；仅画外音且从不现身者 appearance_type="voice"，仅需 name、voice、speech 及这三项en。其余无关字段省略，不编造生日、步态或体重。真人哪怕仅出现一次也不得使用这两个类型。
半球用north/south/tropical。尺寸为正数长×宽×高（外景或平面物可长×宽），末尾统一单位mm/cm/m。可变项只写初态，固定描述勿混入天气、位置或换装等状态。
${JSON.stringify({ world: template("world"), characters: [template("characters")], scenes: [template("scenes")], props: [template("props")] })}`;

// dsh-plugin/src/visual-lock.mjs
var fields3 = {
  人物: ["年龄", "身高", "体态", "面部", "发型", "服装"],
  场景: ["尺寸", "布局", "固定陈设"],
  道具: ["尺寸", "颜色", "材质", "造型"]
};
var visualRule = `逐一覆盖所有出镜人物、场景、关键道具。每项一行，严格照此格式（替换字段名为具体值，末列为含名称和所有数据的完整英文译文）：
${Object.entries(fields3).map(([type, keys2]) => `【${type}锁】名称｜${keys2.join("｜")}｜英文译文`).join("\n")}
年龄用数字岁，身高用数字cm；体态写体型与站姿，面部写脸型与五官，发型含发色。场景给长×宽×高（外景为可拍范围长×宽）和门窗方位，道具给实际尺寸，统一用数字×数字及mm/cm/m单位，英文保留数字。已有事实不得改动；虚构作品缺少的美术细节在此作具体设计供审稿，不推断族裔，不能确认的事实标待确认并暂停交付。无关键道具时单列【道具锁】无。不要在台词中念参数。`;

// dsh-plugin/src/storyboard/image-prompt-compiler.mjs
var han2 = new RegExp("\\p{Script=Han}", "u");

// dsh-plugin/src/storyboard/engine.mjs
var shotEvidenceRules = `【起止状态、拍摄主体与声音】
${boardOpticsBrief}
${cutBrief}
${maskBrief}
${["04", "05", "06"].map(roleBrief).join("\n")}
start_state、end_state 都是完整定格，不得只交差量。根层只写本镜公共空间与主体基准，人物动作过程归 actions 和 action_phases，不得把整段画面或动作复制到场景、人物、道具。
characters 只放画内人物，禁止场景、物品、纯画外音进入 characters。按真实资产 ID 逐人填写 position_facing、posture、held_props（空手为 []），即使姿态相同也不得省略任何人。可选 state 只写该人物可见的增量变化，未变留空。props 逐件填 position、state、holder（持有人 ID 与 held_props 对应，无人持有为 null）。无对应实体时用 {}。模板人名、方位和动作仅示例，不照抄；禁用“既定位置、叙事方向、本镜既定状态、动作落点位置、画面位置及朝向、位置和朝向”等占位语。
在 shot_size 和 image_description 明确特写拍摄主体（脸、手、脚、物品或环境）和可见范围，移动镜头写起止焦点。camera、camera_motion、画面描述和动作阶段的运镜一致，连续上摇不能同时写成切镜；transition 只写镜间衔接。保留动作接触对象与最终落点。
tone_style 只写视觉影调。voice_profile 分开写音色 timbre、语气 tone、语速 speaking_rate，与顶层 tone、speech_rate 一致。画外音用 voice_over，标明真实说话人，不驱动口型同步，保留进食、呼吸、微笑等自然动作，不把无对白当作静音。环境与动作音归 sfx，配乐风格及变化归 music，未指定配乐留空，静音不添加声音。`;
var frameTemplate = JSON.stringify({
  position_facing: "门外，朝向门板",
  posture: "standing",
  held_props: [],
  characters: { char_01: { position_facing: "画面左侧朝右", posture: "standing", held_props: [], state: "" } },
  props: {}
});

// dsh-plugin/src/production/planner.mjs
var movements = /起身|站起|蹲下|坐下|坐上|走向|走进|跑出|转身|退后|后退|跑去|伸手|推着|推出|解开|扒开|递给|接过|抱起|鞠躬|套进|系好|牵住|夹起|咬下|拦住/gu;
var stagedMovements = new RegExp(movements.source + "|掏出|举起|捡起|弯下腰|推开|关上|放回|放下|捧起|摔倒|扶起|跪下|爬起|冲出|冲进|抽出|甩出|递出|取出|拿起|抛出|接住|扔下|转头", "gu");

// dsh-plugin/src/production/shot-master.mjs
var owner = Object.freeze({ timing: "00", dialogue: "00", voice: "03", scene_id: "04", actors: "04", cut: "04", door: "04", camera: "05", delivery: "06", reference_ids: "10", action: "11" });

// dsh-plugin/src/production/audit.mjs
var clean5 = (s) => String(s ?? "").trim();
var spoken = (s) => [...speechQuotes(s)].flatMap(({ text, index, end }) => {
  const before = s.slice(0, index), after = s.slice(end);
  if (/^(?:笃|咚|砰|咔哒|叮当|哐当|滴答|啪){1,3}$/u.test(text) && /(?:^|[。.]\s*)(?:环境音|音效|Ambient sound)[：:]\s*(?:门边|门外|门口|门板|窗外|窗边|铁盆|钟表|桌面|地板)(?:传来|响起|发出)?[一二两三四五六七八九十几数]声\s*$/iu.test(before) && /^(?:[，,；;。.]|$)/u.test(after)) return [];
  if (/(?:^|[。.]\s*)(?:环境音|Ambient sound)[:：][^“”「」『』"\n]*?(?:避开|避让|错开|压低至|对齐)\s*$/iu.test(before) && /^(?:的)?(?:字头|字尾|起音|尾音|重音)/u.test(after)) return [];
  return [text];
});
var voiceMode = (value2) => {
  const text = value2.replace(/\boff[- ]?screen\s+(?:(?:soft|hard|diffused|warm|cool|natural|artificial|overhead|practical|key|fill|rim|back|side|main|ambient|directional|white|studio|window|motivated)\s+){0,5}(?:light(?:ing|s)?|lamps?|softbox|light source)\b/giu, "");
  const off2 = /画外音|旁白|\bvoice[- ]?over\b|\boff[- ]?screen\b/iu.test(text);
  if (off2 && /\bon[- ]screen dialogue with synchronized lips by\b/iu.test(text)) return "ambiguous";
  return off2 ? "voice_over" : "on_screen";
};
var soundOf = (s) => /^overall_soundscape:/mu.test(s) ? s.match(/^overall_soundscape:[ \t]*(.*)$/mu)[1] : /^subject_definitions:/mu.test(s) ? "" : s;
var seconds2 = (s) => s.split(":").reduce((n, x) => 60 * n + Number(x), 0);
function taggedSpeech(prompt, edit) {
  const detail = prompt.match(/^(?:detailed_description|integrated_multimodal_description):[ \t]*([\s\S]*?)(?=^overall_soundscape:)/mu)?.[1];
  if (!detail || !/<\/?d>/iu.test(detail)) return;
  const turns = [...detail.matchAll(/<d>\s*(?:\[[a-z -]+\]\s*)?([^<>]+?)\s*<\/d>/giu)];
  const pieces = turns.map((m) => m[1].trim());
  if (!turns.length || pieces.includes("") || (detail.match(/<\/?d>/giu) || []).length !== 2 * turns.length) return { pieces, invalid: true };
  const markers = [...detail.matchAll(/^\[Shot\s+(\d+)\][ \t]*(?:At\s+(\d+:[0-5]\d(?:\.\d+)?))?/gimu)];
  const starts = markers.map((m, i) => m[2] ? seconds2(m[2]) : i ? void 0 : 0);
  if (markers.some((m, i) => Number(m[1]) !== i + 1 || !(starts[i] < edit) || i && starts[i] <= starts[i - 1])) return { pieces, invalid: true };
  if (!markers.length) return { pieces, window: { startSec: 0, endSec: edit } };
  const cuts = [];
  let k = -1;
  for (const [i, turn] of turns.entries()) {
    while (markers[k + 1]?.index < turn.index) k++;
    if (k < 0) return { pieces, invalid: true };
    if (cuts.at(-1)?.shot !== k + 1) cuts.push({ shot: k + 1, from: i, count: 0, startSec: starts[k], endSec: starts[k + 1] ?? edit });
    cuts.at(-1).count++;
  }
  return { pieces, cuts, window: { startSec: cuts[0].startSec, endSec: cuts.at(-1).endSec } };
}
function refs(header) {
  const manifest = header.match(/挂图清单[：:](.*)/u)?.[1];
  if (manifest) return manifestRows(manifest).filter(Boolean);
  return [...header.matchAll(/`<Picture (\d+)>`\s*([^\s。；`]+)/gu)].map(([, n, id]) => ({ id, picture: Number(n), name: id, kind: /^CHAR_/iu.test(id) ? "character" : "asset" }));
}
function parsePack(markdown2) {
  const text = String(markdown2 ?? "").replace(/\r\n?/gu, "\n");
  const vendor = text.match(/(?:厂商档案|视频厂商档案)[：:]\s*`?([\w.-]+@[\w.-]+)/u)?.[1];
  const intro = text.split(/^###\s+镜头/mu)[0];
  const profiles = [...intro.matchAll(/(?:^|｜)[ \t　]*([\w.-]+@[\w.-]+)[ \t　]*｜[ \t　]*(ref_video|i2v|t2v|multi_ref|multi_shot|start_end|v2v)[ \t　]*(?=｜|$)/gmu)];
  const profile = profiles.length === 1 ? profiles[0] : null;
  let cursor = 0;
  if (unitHeader.test(text)) {
    const units = readLongUnits(text);
    if (units.length) return units;
  }
  const blocks = !/^###\s+镜头/mu.test(text);
  return text.split(blocks ? /^# +块 +(?=\d+)/mu : /^###\s+镜头\s*/mu).slice(1).map((block, i) => {
    const part = blocks ? block : block.split(/^##\s+/mu)[0];
    const header = part.split("```")[0];
    const pasted = clean5(part.match(/^```(?:text|txt)?[ \t]*\n([\s\S]*?)^```/mu)?.[1]);
    const restored = readCopy(header, pasted);
    const manifests = [...header.matchAll(/挂图清单[：:](.*)/gu)];
    if (manifests.length > 1 || manifests[0]?.[1].trim().startsWith("`") && manifestRows(manifests[0][1]).includes(null))
      restored.unitIssues = [...restored.unitIssues || [], { code: "copy_binding", severity: "blocker", message: "重复或损坏的挂图清单，须核对原始行" }];
    if (!blocks && !restored.copy_prompt && !restored.unitIssues && (refs(header).length || /- 模态：(?:i2v|start_end)|模态：(?:i2v|start_end)/u.test(header))) restored.unitIssues = [{ code: "copy_binding", severity: "blocker", message: "有附件但缺少投喂正文绑定头与内联标记" }];
    const { prompt } = restored;
    const id = blocks ? "B" + header.match(/^\d+/u)[0] : header.match(/镜号[：:]\s*([^\s｜]+)/u)?.[1] || header.match(/^([A-Za-z][\w.-]*)/u)?.[1] || `S${String(i + 1).padStart(2, "0")}`;
    const durationSec = Number(header.match(/(?:时长[：:]|｜)\s*约?\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/iu)?.[1] || 0);
    const trims = [...header.matchAll(/^- 取材[ \t　]+(\d+:[0-5]\d(?:\.\d{1,3})?)–(\d+:[0-5]\d(?:\.\d{1,3})?)[ \t　]*→[ \t　]*成片[ \t　]+(\d+:[0-5]\d(?:\.\d{1,3})?)–(\d+:[0-5]\d(?:\.\d{1,3})?)[ \t　]*$/gmu)];
    const trim = trims[0];
    const range4 = header.match(/(?:时间范围|时间轴)[：:]\s*([\d:]+(?:\.\d+)?)\s*[-–~至]\s*([\d:]+(?:\.\d+)?)/u);
    const startSec = range4 ? Math.round(seconds2(range4[1]) * 1e3) / 1e3 : trim ? seconds2(trim[3]) : cursor;
    const endSec = range4 ? Math.round(seconds2(range4[2]) * 1e3) / 1e3 : trim ? seconds2(trim[4]) : startSec + durationSec;
    const cut = header.match(/^- 剪辑取用：([\d.]+) 秒/mu);
    const editErrors = [];
    if (/^- 剪辑取用[：:]/mu.test(header) && (!cut || (header.match(/^- 剪辑取用[：:]/gmu) || []).length !== 1))
      editErrors.push("剪辑取用重复或无法解析");
    const editRecord = readEditRecord(header, (msg) => editErrors.push(msg));
    if (/^- 取材[ \t　]/mu.test(header)) {
      if (trims.length !== 1 || cut || range4 || editRecord.takes) editErrors.push("取材与成片时码重复或无法解析");
      else editRecord.takes = [[seconds2(trim[1]), seconds2(trim[2])]];
    }
    if (cut && !range4) editErrors.push("剪辑取用缺少成片时码");
    const markers = header.match(/^- 镜内发声窗口.*$/gmu) || [];
    const bounds = markers.length === 1 && markers[0].match(/^-\s*镜内发声窗口[：:]\s*(\d+(?:\.\d+)?)\s*[-–至]\s*(\d+(?:\.\d+)?)\s*秒\s*$/u);
    const timing = markers.length ? { speechWindow: bounds ? { startSec: Number(bounds[1]), endSec: Number(bounds[2]) } : null } : {};
    cursor = endSec;
    const tagged = taggedSpeech(prompt, cut ? Number(cut[1]) : durationSec);
    if (tagged) {
      if (tagged.invalid) timing.speechWindow = null;
      else if (!markers.length) timing.speechWindow = tagged.window;
      else if (bounds && Number(bounds[2]) <= (cut ? Number(cut[1]) : durationSec))
        timing.speechWindow = { startSec: Math.max(tagged.window.startSec, Number(bounds[1])), endSec: Math.min(tagged.window.endSec, Number(bounds[2])) };
    }
    const sound = soundOf(prompt), dialogue = [...tagged?.pieces || [], ...spoken(sound)].join("");
    const job = header.match(/^- 后期对白任务：(.*)$/mu)?.[1];
    let audio;
    if (job) {
      try {
        const pair2 = job.startsWith("[") ? JSON.parse(job) : readDub(job);
        if (Array.isArray(pair2) && pair2.length === 2 && pair2.every((v) => typeof v === "string" && v.trim())) audio = { speechRoute: "post", speaker: pair2[0], dialogue: pair2[1] };
      } catch {
      }
    }
    const voiceText = tagged ? prompt.split(/^(?:detailed_description|integrated_multimodal_description):/mu).at(-1).split(/<d>/iu)[0] : sound.split(/[“「『"]/u)[0];
    const mode = !dialogue ? "none" : voiceMode(voiceText);
    const modality = header.match(/(?:模态[：:]|｜)\s*(ref_video|i2v|t2v|multi_ref|multi_shot|start_end|v2v)/u)?.[1];
    return { id, ...restored, imported: true, header: header.split("\n")[0], metadata: header, audio, editErrors, editRecord, title: header.split("\n")[0].split("｜")[1]?.trim() || "", vendor: header.match(/厂商[：:]\s*([\w.-]+@[\w.-]+)/u)?.[1] || vendor || profile?.[1], modality: modality || profile?.[2], mode, durationSec, startSec, endSec, ...timing, ...cut ? { editSec: Number(cut[1]) } : trim ? { editSec: Math.round((endSec - startSec) * 1e3) / 1e3 } : {}, prompt, dialogue, dialogueIds: [], eventIds: [], bindings: refs(header), action: prompt.match(/^detailed_description:(.*)$/mu)?.[1]?.trim() || "", speaker: "", draft: /待修复草稿/u.test(header) };
  });
}

// dsh-plugin/src/production/ensemble-layout.mjs
var valid2 = (v) => typeof v === "string" && !!v.trim();
var exact = (a, b) => Array.isArray(a) && a.length === b.length && a.every((id, i) => id === b[i]);
function ensembleLayout(plate, direct, master) {
  const parts2 = plate?.componentIds;
  if (!/^layout:[1-9]\d*$/u.test(plate?.id) || !Array.isArray(parts2) || parts2.length < 3 || !parts2.every(valid2) || new Set(parts2).size !== parts2.length || new Set(direct).size !== direct.length || plate.name !== parts2.length + "人站位合成图" || master(plate.id)) return;
  const actors = [], aliases2 = [];
  for (const id of direct) {
    const a = master(id);
    if (!valid2(id) || /^layout:/iu.test(id) || !valid2(a?.name) || a.id !== id || a.name === id || !["character", "scene", "prop"].includes(a.kind) || a.parentId || a.componentIds?.length) return;
    if (a.kind === "character") actors.push(id);
    aliases2.push(assetAlias(a));
  }
  if (actors.length !== parts2.length || !actors.every((k) => parts2.includes(k))) return;
  const alias2 = assetAlias({ ...plate, kind: "layout" });
  return { actors, alias: alias2, aliases: [...aliases2, alias2] };
}
function ensembleProof(plate, direct, master, prompt, shot) {
  const group = ensembleLayout(plate, direct, master), proof = shot?.ensemble;
  return !!group && group.alias === plate.alias && !aliasErrors(prompt, group.aliases.map((alias2) => ({ alias: alias2 }))).length && proof?.id === plate.id && exact(proof.componentIds, plate.componentIds) && valid2(proof.basis);
}

// dsh-plugin/src/production/coverage-appendix.mjs
import { createHash as createHash5 } from "node:crypto";
var marker2 = "\n\n## 独立场记回溯（文字草稿）\n\n";
var fence = "```";
var hash3 = (text) => createHash5("sha256").update(text).digest("hex");
var valid3 = (s) => typeof s === "string" && !!s.trim();
var rows3 = (v) => Array.isArray(v) ? v : [];
var denyEnglish = /\b(?:no|without|never|not|avoid|omit|disable|exclude|forbid)(?:\s+(?:a|any|the|an|to|use|add|include|using|adding|additional))*\s+(?:voice[- ]?over|off[- ]?screen\s+(?:voice|dialogue))\b/iu;
var denyChinese = /(?:无|不|未|勿|禁止|避免|取消|没有|不得|严禁)(?:要|能|可|允许|添加|使用|出现|安排|设置|需要|提供|设|加|含|带|任何){0,4}\s*(?:画外音|旁白)/u;
var cuePattern = /(?:^|[。！？!?;；.:：])\s*((?:off[- ]?screen\s+(?:voice|dialogue)|voice[- ]?over)\b|[\p{Script=Han}·]{0,24}(?:画外音|旁白))([^。！？!?"“”「」『』\n]*[:：])\s*$/iu;
var contradicted = new RegExp("[.]\\s+\\p{L}|画内发声|画内对白|\\bon[- ]?screen\\s+(?:voice|dialogue)|\\b(?:absent|disabled|forbidden|muted|omitted|none|no speech|no dialogue)\\b|(?:取消|静音|不发声|无对白)|[:：]\\s*无(?:\\s|[，,；;:：])", "iu");
var kinship = [
  /^(?:母亲|妈妈|妈|mother|mom|mum|mommy|mummy)$/iu,
  /^(?:父亲|爸爸|爸|father|dad|daddy)$/iu,
  /^(?:(?:成年)?女儿|(?:adult )?daughter)$/iu,
  /^(?:(?:成年)?儿子|(?:adult )?son)$/iu
];
function speakerConflict(cue3, speaker) {
  if (!valid3(speaker)) return false;
  const aside = cue3[2].match(/^\s*[（(]([\p{L}· ]+)[)）]/u)?.[1]?.trim();
  const name2 = cue3[1].match(/^(.+?)(?:的)?(?:画外音|旁白)$/u)?.[1] || cue3[2].match(/^\s*(?:of|by|from)\s+(?:the\s+)?([^,，;；:：]+)/iu)?.[1] || cue3[2].match(/^\s*[:：]\s*([\p{L}· ]+?)(?:说|道)?\s*[:：]/u)?.[1] || (aside && kinship.some((r) => r.test(aside)) ? aside : "");
  if (!valid3(name2)) return false;
  const who = name2.trim(), expected = speaker.trim();
  if (who.toLowerCase() === expected.toLowerCase()) return false;
  const role2 = kinship.find((r) => r.test(expected));
  if (role2 && kinship.some((r) => r.test(who))) return !role2.test(who);
  return new RegExp("\\p{Script=Han}", "u").test(who) === new RegExp("\\p{Script=Han}", "u").test(expected);
}
function voiceEvidence(prompt, quote, dialogue, speaker, legacy = false) {
  if (!valid3(prompt) || !valid3(quote) || !valid3(dialogue) || /[\n\r]/u.test(quote)) return false;
  const lines = prompt.split("\n").filter((s) => !/^\s*(?:绑定图|References\b|subject_definitions:)/iu.test(s));
  const quoted = /“([^”\n]*)”|「([^」\n]*)」|『([^』\n]*)』|"([^"\n]*)"/gu;
  const directions = lines.join("\n").replace(quoted, "");
  if (denyEnglish.test(directions) || denyChinese.test(directions)) return false;
  for (const line of lines) {
    const at = line.indexOf(quote);
    if (at < 0) continue;
    for (const match of line.matchAll(quoted)) {
      if (match.slice(1).find((v) => v !== void 0) !== dialogue) continue;
      const prefix2 = line.slice(0, match.index);
      const cue3 = prefix2.match(cuePattern);
      if (!cue3 || speakerConflict(cue3, speaker)) continue;
      const direction = cue3[2].replace(/, source audio absent, stable voice undetermined; reversible proposal:/iu, ", reversible proposal:");
      if (contradicted.test(direction)) continue;
      const start = cue3.index + cue3[0].indexOf(cue3[1]);
      if (at > start || at + quote.length <= start) continue;
      if (at + quote.length >= match.index + match[0].length) return true;
      if (legacy && at === start && /^[:：]\s*$/u.test(prefix2.slice(at + quote.length))) return true;
    }
  }
  return false;
}
var layoutClip = (c) => rows3(c.bindings).some((b) => b?.kind === "layout" || /^layout:/iu.test(b?.id)) || /@LAYOUT_/u.test(c.copy_prompt || c.prompt);
var layoutTitle = "### 合成参考图来源";
var layoutHeader = "镜号|合成图 ID|固定挂图名|来源主资产 ID";
function layoutEvidence(body, clips, ids4, assets2, states2, propIds, section, shots) {
  const ensembles = rows3(shots).filter((r) => r?.ensemble != null);
  if (ensembles.some((r) => !clips.some((c) => c.id === r.shot && layoutClip(c) && rows3(c.bindings).length > 1))) return;
  const slots = clips.filter(layoutClip), layoutRows = assets2.filter((a) => a?.use === "component");
  if (!slots.length && !layoutRows.length && !body.includes(layoutTitle)) return [];
  if (!slots.length || body.split(layoutTitle + "\n").length !== 2 || body.split("### 参考素材与变体\n").length !== 2) return;
  const table3 = section("合成参考图来源").trim().split("\n");
  if (table3.length !== slots.length + 2 || table3.some((s) => !s.startsWith("|") || !s.endsWith("|"))) return;
  const [keys2, rule, ...entries2] = table3.map((line) => line.slice(1, -1).split("|").map((s) => s.trim()));
  if (keys2.join("|") !== layoutHeader || rule.length !== 4 || rule.some((s) => s !== "---")) return;
  const masters = /* @__PURE__ */ new Map();
  for (const [title, kind] of [["角色", "character"], ["场景", "scene"], ["道具", "prop"]]) {
    for (const [, name2, id] of section(title).matchAll(/^#### (.+?)（主资产[^）]*）\s+\x60([^\x60\n]+)\x60\s*$/gmu)) {
      if (masters.has(id) || !ids4.has(id)) return;
      masters.set(id, { id, name: name2, kind });
    }
  }
  if (masters.size !== ids4.size || new Set(ids4.values()).size !== ids4.size) return;
  const ledger = section("参考素材与变体").split("\n").filter((s) => s.startsWith("- "));
  const records = (id) => ledger.filter((s) => s.startsWith("- " + id + " · "));
  const layouts = /* @__PURE__ */ new Map(), aliases2 = /* @__PURE__ */ new Map(), components = /* @__PURE__ */ new Set();
  for (const c of slots) {
    const matches = entries2.filter((r) => r[0] === c.id);
    if (matches.length !== 1 || matches[0].length !== 4 || !rows3(c.bindings).length || !valid3(c.copy_prompt) || c.unitIssues?.length || ["i2v", "t2v", "start_end", "v2v"].includes(c.modality)) return;
    const [, id, alias2, sources] = matches[0], b = c.bindings.at(-1), parts2 = sources.split("、");
    const ensemble = c.bindings.length > 1, direct = c.bindings.slice(0, -1), directIds = direct.map((r) => r.id);
    if (!valid3(id) || b?.id !== id || b.parentId || !valid3(b.name) || ids4.has(id) || b.kind && !["layout", "asset"].includes(b.kind) || !/^@LAYOUT_[\p{L}\p{N}_]+$/u.test(alias2) || assetAlias({ ...b, kind: "layout" }) !== alias2 || !ensemble && aliasErrors(c.copy_prompt, [{ alias: alias2 }]).length || aliases2.has(alias2) && aliases2.get(alias2) !== id || parts2.length < 2 || new Set(parts2).size !== parts2.length || b.componentIds && rows3(b.componentIds).join("、") !== sources) return;
    if (ensemble) {
      const reviewed = rows3(shots).filter((r) => r?.shot === c.id);
      const others = assets2.filter((a) => a?.shot === c.id && a.use === "direct");
      if (!["multi_ref", "ref_video"].includes(c.modality) || reviewed.length !== 1 || !ensembleProof({ id, name: b.name, alias: alias2, componentIds: parts2 }, directIds, (k) => masters.get(k), c.copy_prompt, reviewed[0]) || direct.some((a) => a.name !== masters.get(a.id)?.name || a.parentId || a.componentIds?.length || "@" + ids4.get(a.id) !== assetAlias(masters.get(a.id))) || directIds.length !== others.length || directIds.some((key3) => !others.some((a) => a.id === key3)) || !layouts.has(id) && directIds.filter((k) => masters.get(k)?.kind === "character").join("、") !== sources) return;
    } else if (/^layout:\d+$/u.test(id)) return;
    const lines = c.copy_prompt.split("\n").slice(1);
    if (lines.some((line) => /^\s*(?:绑定图|References\b)/iu.test(line))) return;
    const inline = lines.join("\n").replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|<d>[\s\S]*?<\/d>/giu, "").match(/(?<![a-zA-Z0-9_.])@[\p{L}\p{N}_]+/gu);
    const allowed = /* @__PURE__ */ new Set([alias2, ...directIds.map((k) => "@" + ids4.get(k))]);
    if (!inline?.length || inline.some((token2) => !allowed.has(token2))) return;
    const count = id.match(/^layout:CLIP_\d+:(\d+)$/u);
    if (count && Number(count[1]) !== parts2.length) return;
    const prior = layouts.get(id);
    if (prior && (prior.sources !== sources || prior.alias !== alias2 || prior.name !== b.name)) return;
    if (!prior) layouts.set(id, { alias: alias2, sources, name: b.name, shots: [] });
    layouts.get(id).shots.push(c.id);
    aliases2.set(alias2, id);
    const proof = assets2.filter((a) => a?.shot === c.id && (ensemble ? a.use === "direct" && parts2.includes(a.id) : a.use === "component")), citations = /* @__PURE__ */ new Map();
    if (proof.length !== parts2.length || assets2.some((a) => a?.shot === c.id && a.use === (ensemble ? "component" : "direct"))) return;
    for (const part of parts2) {
      const master = masters.get(part);
      if (!valid3(part) || !ids4.has(part) || /^layout:/iu.test(part) || !master || master.name === part) return;
      const a = proof.find((r) => r.id === part);
      if (!a || (ensemble ? a.layoutId != null : a.layoutId !== id) || !valid3(a.quoteId) || !valid3(a.quote) || !valid3(a.basis) || /[\n\r]/u.test(a.quote) || !lines.some((line) => !/^\s*subject_definitions:/iu.test(line) && line.includes(a.quote)) || citations.has(a.quoteId) && citations.get(a.quoteId) !== a.quote) return;
      citations.set(a.quoteId, a.quote);
      const text = a.quote.replace(/@[\p{L}\p{N}_]+|<(?:Picture|Subject) \d+>/gu, "").trim();
      if (Array.from(text).length < 8 || !new RegExp("\\p{L}", "u").test(text)) return;
      if (propIds.has(part)) {
        const entries3 = states2.filter((r) => r[0] === c.id && r[1] === part);
        if (entries3.length !== 1 || entries3[0].length !== 7 || entries3[0][2] !== "道具合成参考" || !entries3[0].slice(4).every(valid3) || entries3[0][4] !== a.state) return;
      }
      components.add(part);
    }
  }
  for (const [id, { name: name2, sources, shots: shots2 }] of layouts) {
    const recordsForId = records(id);
    const expected = "- " + id + " · " + name2 + "（站位合成图 · 实际挂图） → " + shots2.join(" / ") + " ｜ 来源：" + sources;
    if (recordsForId.length !== 1 || recordsForId[0].replace(/ ｜ 英文待补全$/u, "").replace(" · 计划变体） → ", "） → ") !== expected) return;
  }
  for (const id of components) {
    const main = records(id);
    if (main.length !== 1 || main[0].split(" ｜ 负面词：")[0].includes(" ｜ 来源：")) return;
    const attached2 = clips.filter((c) => rows3(c.bindings).some((b) => b?.id === id)).map((c) => c.id);
    const direct = assets2.filter((a) => a?.id === id && a.use === "direct");
    if (direct.length !== attached2.length || direct.some((a) => !attached2.includes(a.shot)) || main[0].split(" → ")[1]?.split(" ｜ ")[0] !== (attached2.join(" / ") || "未直接挂入视频")) return;
  }
  if (assets2.some((a) => a?.use === "component" ? !layouts.get(a.layoutId)?.shots.includes(a.shot) : a?.layoutId != null || components.has(a?.id) && a.use !== "direct" && !(a.use === "tracked_prop" && propIds.has(a.id)))) return;
  if (states2.some(([shot, id, mode]) => mode === "道具合成参考" && !layoutRows.some((a) => a.shot === shot && a.id === id && propIds.has(id)))) return;
  if (states2.some(([shot, id, mode]) => mode === "道具登记，未直接挂图" && components.has(id) && !assets2.some((a) => a?.shot === shot && a.id === id && a.use === "tracked_prop"))) return;
  return [...components];
}
function nativeCoverage(reg, input, clips) {
  const parts2 = input.split(marker2);
  const reject = (reason) => {
    reg.negative = true;
    reg.warn("独立场记回溯无效，" + reason);
    return [];
  };
  if (parts2.length === 1) return clips.some(layoutClip) ? reject("合成参考图缺少独立逐项核对") : [];
  const [body, record] = parts2;
  let review;
  try {
    if (parts2.length !== 2 || !record.startsWith(fence + "json\n") || !record.trimEnd().endsWith(fence)) throw Error();
    review = JSON.parse(record.trimEnd().slice(8, -3));
  } catch {
    return reject("请检查附录格式");
  }
  if (review?.markdownHash !== hash3(body)) return reject("导出稿已变化，请重新核对");
  const { events, assets: assets2, coverage_qc: qc } = review.result ?? {};
  if (review.passed !== true || !Array.isArray(review.missing) || review.missing.length || qc?.passed !== true || !Array.isArray(qc.missing_entities) || qc.missing_entities.length) return reject("仍有遗漏或未确认项目");
  const ledger = body.match(/^### 事件台账 · 分配 [^\n]+\n((?:- [^\n]+\n?)+)/mu)?.[1] || "";
  const links = new Map([...ledger.matchAll(/^- (E\d+) .*?→ (.+)$/gmu)].map((m) => [m[1], new Set(m[2].match(/CLIP_\d+/gu) || [])]));
  const locations = new Map(clips.map((c) => [c.id, c]));
  const ids4 = reg.nativeIds;
  if (!links.size || links.size !== rows3(events).length || new Set(events.map((e) => e?.id)).size !== links.size || !ids4.size || !rows3(assets2).length || locations.size !== clips.length) return reject("原文事件或资产范围不完整");
  const mapped = /* @__PURE__ */ new Map(), textOnly = /* @__PURE__ */ new Set();
  for (const e of events) {
    if (!links.has(e?.id) || !valid3(e?.evidence) || !rows3(e.ids).length) return reject("缺事件依据");
    for (const id of e.ids) {
      if (!ids4.has(id)) return reject("事件引用未登记资产");
      if (!mapped.has(id)) mapped.set(id, /* @__PURE__ */ new Set());
      for (const clip of links.get(e.id)) mapped.get(id).add(clip);
      if (!assets2.some((a) => a?.id === id && links.get(e.id).has(a.shot))) return reject("事件与资产的镜号不匹配");
    }
  }
  const props = body.split(/^### 道具\s*$/mu)[1]?.split(/^#{1,3} /mu)[0] || "";
  const propIds = new Set([...props.matchAll(/^#### [^\n]+\x60([^\x60\n]+)\x60\s*$/gmu)].map((m) => m[1]));
  const section = (title) => body.split("### " + title + "\n")[1]?.split(/^#{1,3} /mu)[0] || "";
  const table3 = (title) => section(title).split("\n").filter((l) => l.startsWith("| CLIP_") && l.endsWith("|")).map((l) => l.slice(1, -1).split("|").map((s) => s.trim()));
  const states2 = table3("服装与道具逐镜核对依据");
  const voices = table3("原声画外音依据");
  const components = layoutEvidence(body, clips, ids4, assets2, states2, propIds, section, review.result.shots);
  if (!components) return reject("合成参考图与主资产、挂图槽、逐镜状态或引文不一致");
  if (components.length) {
    for (const e of events) {
      const expected = new Set(assets2.filter((a) => links.get(e.id).has(a?.shot)).map((a) => a.id));
      if (new Set(e.ids).size !== e.ids.length || e.ids.length !== expected.size || e.ids.some((id) => !expected.has(id)))
        return reject("合成参考图事件漏核或重复登记资产");
    }
  }
  const cast = new Set([...section("角色").matchAll(/^#### [^\n]+（主资产[^）]*）\s+\x60([^\x60\n]+)\x60\s*$/gmu)].map((m) => m[1]));
  const checked = /* @__PURE__ */ new Set(), mixedProps = /* @__PURE__ */ new Set();
  const isMixed = (id) => components.includes(id) || assets2.some((a) => a?.id === id && a.use === "direct");
  function trace(id, use, ledger2) {
    const entries2 = ledger2.filter((r) => r[1] === id), proof = assets2.filter((a) => a?.id === id);
    const range4 = mapped.get(id);
    if (!range4 || range4.size !== entries2.length || proof.length !== entries2.length || entries2.some(([shot]) => !range4.has(shot)) || new Set(entries2.map((r) => r[0])).size !== range4.size) return false;
    const mixed = use === "tracked_prop" && isMixed(id);
    return entries2.every((entry2) => {
      const [shot, , mode, value2, state2, start, end] = entry2;
      const c = locations.get(shot);
      const item = proof.find((a) => a.shot === shot && (mixed || a.use === use));
      if (!item || !c || !valid3(item.basis) || !valid3(item.quote) || item.quote.replace(/@[\p{L}\p{N}_]+/gu, "").trim().length < 8 || /[\n\r]/u.test(item.quote)) return false;
      if (mixed) {
        const registration = { direct: "道具参考", component: "道具合成参考", tracked_prop: item.offscreen === true ? "画外登记" : "道具登记，未直接挂图" };
        if (item.offscreen === true && item.use !== "tracked_prop" || item.use === "component" && !components.includes(id)) return false;
        const text = item.quote.replace(/@[\p{L}\p{N}_]+|<(?:Picture|Subject) \d+>/gu, "").trim();
        if (entry2.length !== 7 || registration[item.use] !== mode || ![state2, start, end].every(valid3) || item.state !== state2 || !valid3(item.quoteId) || !valid3(c.copy_prompt) || c.unitIssues?.length || Array.from(text).length < 8 || !new RegExp("\\p{L}", "u").test(text) || !c.copy_prompt.split("\n").some((line) => !/^\s*(?:绑定图|References\b|subject_definitions:)/iu.test(line) && line.includes(item.quote)) || assets2.some((a) => a?.quoteId === item.quoteId && (a.shot !== shot || a.quote !== item.quote))) return false;
        const slots = rows3(c.bindings).filter((b) => b?.id === id || b?.parentId === id);
        if (item.use === "direct") return slots.length === 1 && slots[0].id === id && !slots[0].parentId && assetAlias({ ...slots[0], kind: "prop" }) === "@" + ids4.get(id);
        return !slots.length && ![...c.copy_prompt.matchAll(/@([\p{L}\p{N}_]+)/gu)].some((m) => m[1] === ids4.get(id));
      }
      if (use === "tracked_prop") return range4.size > 1 && mode === (item.offscreen === true ? "画外登记" : "道具登记，未直接挂图") && valid3(state2) && valid3(start) && valid3(end) && item.state === state2;
      return valid3(mode) && valid3(value2) && c.mode === "voice_over" && c.dialogue === value2 && !rows3(c.bindings).some((b) => b === id || b?.id === id || b?.parentId === id) && (!c.audio?.speechRoute || c.audio.speechRoute === "native") && item.speaker === mode && item.dialogue === value2 && (!valid3(c.speaker) || c.speaker === mode) && voiceEvidence(c.copy_prompt || c.prompt, item.quote, value2, mode, !item.quoteId);
    });
  }
  for (const a of assets2) {
    const clip = locations.get(a?.shot);
    if (!clip || !mapped.get(a.id)?.has(a.shot)) return reject("资产没有对应的剧本事件和执行片");
    const key3 = JSON.stringify([a.id, a.shot]);
    if (checked.has(key3)) return reject("同镜资产核对重复");
    checked.add(key3);
    const prompt = (clip.copy_prompt || clip.prompt || "").replace(/^(?:绑定图\s|References\s*[@：:])[^\n]*/imu, "");
    if (!valid3(a.quote) || a.quote.trim().length < 8 || !prompt.includes(a.quote) || !valid3(a.basis)) return reject("逐镜正文引文或用途依据不匹配");
    const alias2 = ids4.get(a.id);
    if (a.use === "component") continue;
    if (a.use === "tracked_prop" || a.use === "voice_only") {
      const prop = a.use === "tracked_prop";
      const mixed = prop && isMixed(a.id);
      if (mixed && mixedProps.has(a.id)) continue;
      if (!mixed && (alias2 !== a.id || reg.used.has(alias2)) || !(prop ? propIds : cast).has(a.id) || !trace(a.id, a.use, prop ? states2 : voices)) return reject("跨镜道具或画外音缺逐镜正文与登记依据");
      if (mixed) mixedProps.add(a.id);
      else textOnly.add(a.id);
    } else if (a.use === "single_prop" && propIds.has(a.id) && alias2 === a.id && mapped.get(a.id).size === 1 && !reg.used.has(alias2)) {
      textOnly.add(a.id);
    } else if (a.use !== "direct" || ![...prompt.matchAll(/@([\p{L}\p{N}_]+)/gu)].some((m) => m[1] === alias2)) {
      return reject("挂图或单镜道具用途与实际正文不符");
    }
  }
  if (mapped.size !== ids4.size || new Set(assets2.map((a) => a.id)).size !== ids4.size) return reject("存在未回溯资产");
  if (components.length) {
    reg.coveredComponents = components;
    reg.layoutSlots = clips.filter(layoutClip).length;
  }
  reg.evidence = true;
  return [...textOnly];
}

// dsh-plugin/src/production/delivery-camera.mjs
var cameraLabels = {
  shot_size: "景别",
  focal_length: "焦距|焦段",
  aperture: "光圈",
  camera_height: "机高|机位高度|摄影机高度",
  camera_angle: "角度|拍摄角度|机位角度|angle",
  composition: "构图",
  framing_must_include: "必入画|入画必含|必须入画|入画范围|必含",
  focus_target: "焦点|对焦(?:主体|目标)?|focus_point",
  depth_of_field: "景深",
  lighting: "主光(?:方向)?|光向|光源(?:方向)?|光源及方向|灯光|light_source|lighting\\.key_light",
  color_temperature: "色温(?:冷暖)?|冷暖|white_balance",
  camera_motion: "运镜|镜头运动|主运镜|camera_motion\\.primary"
};
var value = (v) => typeof v === "string" && v.trim() && !/^(?:具体对焦主体|景深和清晰范围|必须入画的接触点|色温或冷暖|拍摄角度|光源与方向|构图|相对高度|自动|待补(?:充)?|待确认|待定|待核|未填|未提供|未知|默认|同上|略|无|不详|[-—–/…]+|TBD|N\/?A|null|undefined)[。.]?$/iu.test(v.trim());
var kelvin = /(?<![\d.])[1-9]\d{2,4}\s*(?:K(?:elvin)?|开尔文)(?![a-z])/iu;
var tone = /暖|冷|中性|日光平衡|warm|cool|cold|neutral|daylight/iu;
var hasTemperature = (v) => value(v) && (kelvin.test(v) || tone.test(v));
function missingCameraFields(raw) {
  const c = raw ?? {};
  const normalized = {
    ...c,
    camera_angle: c.camera_angle ?? c.angle,
    focus_target: c.focus_target ?? c.focus_point,
    lighting: lightSource(c),
    color_temperature: temperature(c),
    camera_motion: typeof c.camera_motion === "string" ? c.camera_motion : c.camera_motion?.primary
  };
  return Object.keys(cameraLabels).filter((key3) => {
    const v = normalized[key3];
    if (key3 === "framing_must_include" && Array.isArray(v)) return !v.length || !v.every(value);
    if (!value(v)) return true;
    if (key3 === "focal_length") return !/(?<![-−.\d])(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)\s*(?:mm|毫米)/iu.test(v);
    if (key3 === "aperture") return !/f\s*\/\s*(?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*)/iu.test(v);
    if (key3 === "color_temperature") return !hasTemperature(v);
    if (key3 === "lighting") {
      const source = v.replace(new RegExp(kelvin, "giu"), "").replace(/[+，、\s/]/gu, "");
      return !value(source) || /^(?:偏?[冷暖]|中性|warm|cool|cold|neutral)$/iu.test(source);
    }
    return false;
  });
}
var byLabel = Object.entries(cameraLabels).map(([key3, alias2]) => [key3, new RegExp("^(?:" + key3 + "|" + alias2 + ")$", "iu")]);
var keyOf = (label2) => byLabel.find(([, re]) => re.test(label2.trim()))?.[0];
function framingCell(out, text) {
  const parts2 = text.split(/[；;]/u).map((s) => s.trim());
  for (const [i, part] of parts2.entries()) {
    const frame = part.match(/^(?:必入画|入画必含|必须入画|必含)[：:\s]*(.*)$/u);
    const focus = part.match(/^(?:对焦(?:于|主体|目标)?|焦点(?:在|落在)?|聚焦(?:于)?)[：:\s]*(.*)$/u);
    if (frame) out.framing_must_include = frame[1];
    if (focus) out.focus_target = focus[1];
    if (/景深/u.test(part)) out.depth_of_field = part.replace(/^景深[：:\s]*/u, "");
    if (!i && !frame && !focus && !/景深/u.test(part)) out.composition = part;
  }
}
function projection(text) {
  return text?.split(/[，,。；;：:]/u).find((part) => !/目光|视线|看向|望向|朝向|机位|镜头/u.test(part) && /[\p{L}\p{N}）)](?:居|位于|落在|在|占)?画面?[左中右]|画面?[左中右][（(][^）)]+[）)]/u.test(part));
}
function readCameraTable(headers, row) {
  const out = {};
  for (const [i, header] of headers.entries()) {
    const cell = row[i] ?? "";
    const keys2 = header.split(/[／/]/u).map(keyOf);
    if (keys2.length === 1) {
      if (keys2[0]) out[keys2[0]] = cell;
      continue;
    }
    const parts2 = cell.split(/(?<![fF])[／/]/u).map((p) => p.trim());
    if (keys2.includes("composition") && (parts2.length === 1 || /[；;]/u.test(cell))) {
      framingCell(out, cell);
      if (!out.composition) {
        const column = headers.findIndex((h) => /屏幕投影|画面位置|画面落位/u.test(h));
        out.composition = projection(row[column]);
      }
    } else if (keys2[0] === "lighting" && keys2[1] === "color_temperature") {
      out.lighting = parts2[0];
      const joined = parts2.length < keys2.length && (parts2.length === 1 || /反差|对比/u.test(parts2[1]));
      out.color_temperature = joined ? parts2[0] : parts2[1];
    } else {
      for (const [j, k] of keys2.entries()) if (k) out[k] = parts2[j];
    }
  }
  return combinedTemperature(out);
}
function combinedTemperature(fields4) {
  if (fields4.color_temperature == null && hasTemperature(fields4.lighting)) fields4.color_temperature = fields4.lighting;
  return fields4;
}

// dsh-plugin/src/production/delivery-spec.mjs
var light = {
  lighting_contrast: "(?:光影)?反差",
  light_quality: "(?:软硬)?光质",
  shadow_detail: "阴影(?:落点)?(?:与?补光)?|阴影与辅光"
};
var state = {
  position_and_orientation: "位置(?:与?朝向)?|起",
  action_endpoint: "动作(?:接点|起点|终点|落点)|接",
  prop_state: "道具(?:状态)?",
  camera_inertia: "(?:运镜|镜头)?惯性"
};
var present = (v) => typeof v === "string" && !!v.trim() && !/^(?:[-—–/]+|待补(?:充)?|待定|待确认|待核|未填写|未提供|未知|同上|略|未填|TBD|N\/A|null|undefined)$/iu.test(v.trim());
var clean6 = (s) => s.replace(/[\x60*\\]/gu, "").trim();
var cells5 = (s) => clean6(s).replace(/^\||\|$/gu, "").split("|").map((c) => c.trim());
var rows4 = (v) => Array.isArray(v) ? v : [];
var asset = /\b(?:(?:SCENE|SC|CHAR|PROP|ASSET)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?|BG_[\p{L}\p{N}_]+)/iu;
var idOf = (s) => canon(String(s ?? "").match(asset)?.[0]);
function readFields(text, schema) {
  const fields4 = {};
  for (const [key3, pattern] of Object.entries(schema)) {
    const re = new RegExp("(?:^|[\\s；;｜|，、（：:])(?:" + key3 + "|" + pattern + ")(?:[ \\t]*[：:=][ \\t]*|[ \\t]+)([^\\n｜|；;]*)", "imu");
    fields4[key3] = text.match(re)?.[1]?.trim();
  }
  return fields4;
}
function readCamera(text) {
  return combinedTemperature(readFields(text, { ...cameraLabels, ...light }));
}
function hasCameraData(camera2) {
  return [...Object.keys(cameraLabels), ...Object.keys(light)].some((k) => camera2?.[k] != null && camera2[k] !== "");
}
function inspectShot2(reg, id, camera2, states2, scope = "shotRows") {
  if (scope) reg[scope]++;
  const inline = reg.inlineOptics?.has(id);
  let partial = false;
  const fields4 = missingCameraFields(camera2);
  if (fields4.length) {
    if (inline) partial = true;
    else reg.warn(id + " 基础摄影 缺少或无效 " + fields4.join("、"));
  }
  const check = (label2, schema, data) => {
    const missing = Object.keys(schema).filter((k) => !present(data?.[k]));
    if (inline && missing.length && label2 === "摄影光影") {
      partial = true;
      return;
    }
    if (missing.length) reg.warn(id + " " + label2 + " 缺少 " + missing.join("、"));
  };
  check("摄影光影", light, camera2);
  if (partial) reg.warn(id + " 正文有摄影与光影描述，结构化摄影表缺项或无效，请补齐并核对对焦主体");
  for (const [label2, values] of Object.entries(states2)) check("状态继承 " + label2, state, values);
}
function statesOf(text) {
  const parts2 = [...text.matchAll(/(?:start_state|end_state|起始状态|结束状态|起幅状态|落幅状态)\s*[:：=]/giu)];
  if (!parts2.length) return { "": readFields(text, state) };
  const out = { start_state: {}, end_state: {} };
  for (const [i, m] of parts2.entries()) {
    const key3 = /start|起始|起幅/iu.test(m[0]) ? "start_state" : "end_state";
    out[key3] = readFields(text.slice(m.index + m[0].length, parts2[i + 1]?.index), state);
  }
  return out;
}
function addImage(reg, id, zh, en) {
  if (!id) return;
  const pair2 = reg.images.get(id) || {};
  en = en?.replace?.(/\b(?:SCENE|SC|PROP|CHAR|BG|ASSET)_\d+[\w_]*/giu, "");
  if (scene(id) && !variant(id)) {
    const zhId = byTime(id, zh), enId = byTime(id, en);
    if (variant(zhId)) reg.imageTimes.set(zhId, { ...reg.imageTimes.get(zhId), zh: true });
    if (variant(enId)) reg.imageTimes.set(enId, { ...reg.imageTimes.get(enId), en: true });
  }
  if (present(zh) && new RegExp("\\p{Script=Han}", "u").test(zh)) pair2.zh = true;
  if (present(en) && /[a-z]{2}/iu.test(en)) pair2.en = true;
  reg.images.set(id, pair2);
}
function references(reg, prompt) {
  const body = String(prompt ?? "").replace(/^(?:绑定图\s|References\s*[@：:])[^\n]*/imu, "");
  for (const m of body.matchAll(/(?<![a-zA-Z0-9_.])@([\p{L}\p{N}_]+)/gu)) {
    const id = canon(m[1]);
    if (!/^(?:U\d+_|FRAME_|LAYOUT_|DETAIL_|VAR_|Image\d|Element\d)/iu.test(id)) reg.used.add(id);
  }
}
function readTable(reg, headers, row) {
  const find = (re) => headers.findIndex((h) => re.test(h));
  const get = (re) => row[find(re)];
  const idCol = find(/^(?:资产\s*(?:ID|编号|别名|名)|ID|别名|asset_id)$/iu);
  if (idCol >= 0 && find(/类型|类别|层级|名称|材质|视觉|锚点/u) >= 0 || find(/^(?:名称|物件|道具名)$/u) >= 0 && find(/场次|材质|状态/u) >= 0)
    reg.registry.push(row.join(" "));
  const idValue = row[idCol] || "";
  const id = idOf(idValue) || (idValue.startsWith("@") ? canon(idValue) : "");
  if (id) {
    const zh = get(/中文|prompt_zh/iu), en = get(/英文|English|prompt_en/iu);
    if (zh != null || en != null) addImage(reg, id, zh, en);
    if (zh == null && en == null || find(/类型|类别|层级|名称|材质|视觉/u) >= 0) reg.assets.add(id);
  }
  const locationField = get(/^(?:场景|scene_id|scene$)/iu);
  const location = reg.nativeIds?.get(locationField) || idOf(locationField);
  if (location && find(/主光|光源|色温|反差|光质|^(?:source|temperature|contrast|quality|shadow|key_light)$/iu) >= 0) {
    const missing = [
      ["主光|光源", /主光|光源|^(?:source|key_light)$/iu],
      ["色温", /色温|^(?:color_)?temperature$/iu],
      ["反差", /反差|^(?:lighting_)?contrast$/iu],
      ["光质", /光质|^(?:light_)?quality$/iu],
      ["阴影", /阴影|^shadow(?:_detail)?$/iu]
    ].filter(([, pattern]) => !present(get(pattern))).map(([label2]) => label2);
    if (missing.length) reg.warn(location + " 场景灯光登记表缺少 " + missing.join("、"));
    if (find(/叙事作用/u) >= 0 && !present(get(/叙事作用/u))) reg.warn(location + " 灯光表缺少叙事作用");
    const key3 = idOf(get(/^(?:灯态|key|lighting_id)$/iu));
    if (key3 && base(key3) !== base(location)) reg.warn(location + " 灯态编号与场景不符 " + key3);
    const lightId = key3 && base(key3) === base(location) ? key3 : /变体/u.test(locationField) ? byTime(location, locationField) : location;
    reg.lights.push(lightId);
  }
  const shot = get(/^(?:镜号|镜头(?:编号|号|ID)?|shot_id)$/iu)?.match(/^(?:[SU]\d+|CLIP_\d+)\b/iu)?.[0];
  if (!shot) return;
  if (headers.length === 7 && headers.join("|") === "镜号|档案 ID|登记方式|人物或持有人|09 状态|11 全镜起势|11 全镜落点") return;
  if (headers.length === 4 && headers.join("|") === "镜号|角色 ID|发言人|原句") return;
  if (headers.length === 4 && headers.join("|") === "镜号|合成图 ID|固定挂图名|来源主资产 ID") return;
  if (/^U\d+/iu.test(shot) && !headers.some((h) => /景别|焦距|机位|摄影|状态继承/u.test(h))) return;
  if (reg.nativeShots) {
    if (reg.nativeShots.has(shot)) reg.warn(shot + " 摄影表重复登记");
    reg.nativeShots.add(shot);
  }
  compareProjection(shot, headers, row, reg.names, reg.warn);
  const pairs2 = headers.map((h, i) => h + "：" + (row[i] || "")).join("\n");
  const camera2 = { ...readFields(pairs2, light), ...readCameraTable(headers, row) };
  const column = find(/反差.*光质.*阴影/u);
  if (column >= 0) {
    const parts2 = (row[column] || "").split(/\s*\/\s*/u);
    const start = parts2.findIndex((v) => /反差/u.test(v));
    for (const [i, k] of Object.keys(light).entries()) camera2[k] = start < 0 ? void 0 : parts2[start + i];
  }
  const inheritance = get(/状态继承/u);
  inspectShot2(reg, shot, camera2, statesOf(inheritance ?? pairs2));
  return shot;
}
function markdown(reg, parsed) {
  const checkedRows = /* @__PURE__ */ new Set(), imageCards = /* @__PURE__ */ new Set();
  let headers = null, current = "", imageSection = false;
  for (const raw of parsed.visible) {
    const line = clean6(raw);
    if (!line || /^#/u.test(line)) reg.qcBlock = false;
    if (!line.startsWith("|")) headers = null;
    if (!line || line.startsWith(">")) continue;
    if (line.startsWith("|")) {
      const row = cells5(line);
      if (!headers || /^(?:资产\s*ID|镜号|编号|场景\s*ID|场景变体|ID|层级|名称)$/iu.test(row[0])) headers = row;
      else if (!/^:?-+/u.test(row[0]) && readTable(reg, headers, row)) checkedRows.add(line);
      continue;
    }
    if (/^#+\s/u.test(line)) {
      if (/^#{1,2}\s/u.test(line)) imageSection = /生图|资产提示词|双语|空景提示词/u.test(line);
      const entry2 = imageSection && reg.nativeIds && raw.match(/^#### .+?(?:（主资产[^）]*）)?\s+\x60([^\x60]+)\x60\s*$/u);
      current = entry2 ? entry2[1] : idOf(line);
      if (imageSection && current && !entry2 && /^#{3,4}\s+@?(?:CHAR|PROP|SCENE|SC)_/iu.test(line)) {
        if (reg.nativeIds) {
          reg.nativeIds.set(current, current);
          reg.assets.add(current);
        } else imageCards.add(current);
      }
      if (entry2) {
        reg.nativeIds.set(current, current);
        reg.assets.add(current);
      }
      continue;
    }
    const alias2 = imageSection && reg.nativeIds?.has(current) && line.match(/^-\s*固定挂图名\s+@([\p{L}\p{N}_]+)$/u)?.[1];
    if (alias2) {
      reg.assets.delete(current);
      reg.nativeIds.set(current, canon(alias2));
      current = canon(alias2);
      reg.assets.add(current);
    }
    const card = imageSection && line.match(/^-\s*@?((?:SCENE|SC|PROP|CHAR)_\d+[A-Z]?(?:_[\p{L}\p{N}_]+)?)[｜|][^\n]*?中文[：:]\s*(.*?)\s*[｜|]\s*英文[：:]\s*(.+)$/u);
    if (card) {
      const id = canon(card[1]);
      imageCards.add(id);
      addImage(reg, id, card[2], card[3]);
      continue;
    }
    const lang = line.match(/^(?:-\s*)?(?:(\S+)\s+)?(中文|英文|English|CN|EN|ZH)(?:\s*(?:生图)?(?:提示词|(?:Image\s+)?Prompt))?\s*[：:]\s*(.*)$/iu);
    if (lang && (current || imageSection)) {
      const id = idOf(lang[1]) || current;
      if (/中文|CN|ZH/iu.test(lang[2])) addImage(reg, id, lang[3]);
      else addImage(reg, id, null, lang[3]);
    }
    readCoverage(reg, line);
  }
  if (!reg.assets.size) {
    for (const id of imageCards) if (reg.images.has(id)) reg.assets.add(id);
  }
  reg.units = parsed.units.filter((u) => !u.postOnly).length;
  for (const u of parsed.units) {
    if (u.postOnly) continue;
    const label2 = clean6(u.header);
    const location = idOf(label2);
    if (scene(location) && /清晨|深夜|夜\s*\d|黎明|黄昏|白天/u.test(label2))
      reg.times.add(byTime(location, label2));
    const board = clean6(u.board || u.metadata || "");
    const markers = [...board.matchAll(/^\s*-\s*(S\d+)\s*[｜|]/gimu)];
    for (const [i, m] of markers.entries()) {
      const text = board.slice(m.index, markers[i + 1]?.index);
      inspectShot2(reg, m[1], readCamera(text), statesOf(text));
    }
    if (!markers.length && !board.split("\n").some((line) => checkedRows.has(line.trim()))) {
      const inline = u.prompt.split(/^(?:声音设计|音轨)[：:]/mu)[0].split("\n").map((line) => line.replace(/^【(?:12\s*\+\s*3\s*)?摄影参数】/u, "摄影参数：")).filter((line) => /^(?:摄影参数|【整体设定】|起幅状态|落幅状态)/u.test(line)).join("\n");
      const fields4 = board + "\n" + inline;
      const camera2 = readCamera(fields4);
      inspectShot2(reg, u.id, camera2, statesOf(fields4), hasCameraData(camera2) ? "unitSpecs" : null);
    }
    for (const id of u.slotIds || []) reg.used.add(canon(id));
    references(reg, u.prompt);
  }
}
function structured(reg, input) {
  const doc = { ...input, ...input.prompt_pack, ...input.storyboard };
  const cameras = new Map(rows4(doc.shot_camera_specs).map((x) => [x?.shot_id, x]));
  const segments = rows4(doc.video_prompt_groups).flatMap((g) => rows4(g?.segments));
  reg.units = rows4(doc.units).length || rows4(doc.video_prompt_groups).length;
  const shots = rows4(doc.shots).length ? doc.shots : segments.length ? segments : rows4(doc.units);
  for (const s of shots) {
    const id = s?.shot_id || s?.id || s?.unit_id;
    const camera2 = cameras.get(id) ?? s?.camera ?? s?.camera_spec ?? s;
    const states2 = s?.state_inheritance ?? s;
    const isShot = shots === doc.shots || shots === segments && s?.shot_id && !/^U\d+$/iu.test(id);
    const kind = isShot ? "shotRows" : hasCameraData(camera2) ? "unitSpecs" : null;
    inspectShot2(reg, id || "未编号镜头", camera2, { start_state: states2?.start_state, end_state: states2?.end_state }, kind);
    cameras.delete(id);
  }
  for (const [id, camera2] of cameras) inspectShot2(reg, id || "未编号镜头", camera2, { "": null });
  const assets2 = doc.asset_bible ?? doc.assets ?? doc;
  for (const item of [...rows4(assets2), ...rows4(assets2.a_tier_assets), ...rows4(assets2.b_tier_extras), ...rows4(doc.asset_table)]) {
    const id = canon(typeof item === "string" ? item : item?.id || item?.asset_id || item?.alias);
    if (id) reg.assets.add(id);
    if (item?.prompt_zh || item?.prompt_en) addImage(reg, id, item.prompt_zh, item.prompt_en);
  }
  for (const row of rows4(doc.image_prompts ?? doc.asset_prompts))
    addImage(reg, canon(row?.asset_id || row?.id), row?.prompt_zh ?? row?.zh, row?.prompt_en ?? row?.en);
  for (const l of rows4(doc.scene_lighting ?? doc.scene_lighting_registry ?? assets2.scene_lighting)) {
    if (!l?.scene_id) continue;
    const id = canon(l.scene_id);
    reg.lights.push(id);
    if (!present(l.key_light) || !present(l.color_temperature) || Object.keys(light).some((k) => !present(l[k])))
      reg.warn(id + " 场景灯光登记表缺少主光、色温或光影字段");
  }
  const qc = doc.coverage_qc ?? assets2.coverage_qc;
  reg.evidence = qc?.passed === true && Array.isArray(qc.missing_entities);
  reg.negative = qc?.passed === false || !!qc?.missing_entities?.length;
  for (const s of /* @__PURE__ */ new Set([...shots, ...segments]))
    references(reg, s?.copy_prompt ?? s?.compiled_prompt ?? s?.prompt);
}
function checkProductionSpec(input, parsed, warnings, full = false, native) {
  const text = typeof input === "string";
  if (!input) return;
  if (text) {
    parsed ??= splitUnits(input.split(/\r?\n/u));
    if (!full && !/(?:^#{1,6} .*?(?:资产(?:清单|登记|表)|场景灯光登记|状态继承|全案交付|光影连续性|分镜表|摄影设计)|^\|.*(?:资产\s*(?:ID|编号)|镜号.*(?:景别|焦距|光质|状态继承))|shot_size|focal_length|framing_must_include|camera_motion|lighting_contrast|light_quality|shadow_detail|position_and_orientation|action_endpoint|camera_inertia|prop_state|start_state|end_state|四字段状态继承|摄影\s*12\+3)/imu.test(parsed.visible.join("\n"))) return;
  } else if (!full) {
    const fields4 = ["shots", "shot_camera_specs", "a_tier_assets", "asset_bible", "assets", "asset_table", "coverage_qc", "scene_lighting", "image_prompts"];
    if (![input, input.prompt_pack, input.storyboard].some((d) => d && fields4.some((k) => k in Object(d)))) return;
  }
  const reg = { assets: /* @__PURE__ */ new Set(), used: /* @__PURE__ */ new Set(), lights: [], images: /* @__PURE__ */ new Map(), times: /* @__PURE__ */ new Set(), imageTimes: /* @__PURE__ */ new Map(), registry: [], units: 0, shotRows: 0, unitSpecs: 0, warn: (s) => warnings.push(s) };
  if (text) {
    reg.names = new Set((parsed.script ?? []).map((t) => t.speaker).filter(Boolean));
    for (const u of parsed.units) for (const [, name2] of u.prompt.split("\n")[0].matchAll(/@CHAR_\d+_([\p{L}\p{N}]+)/gu)) reg.names.add(name2);
    if (native) {
      reg.nativeIds = /* @__PURE__ */ new Map();
      reg.nativeShots = /* @__PURE__ */ new Set();
      reg.inlineOptics = /* @__PURE__ */ new Set();
      for (const c of native) {
        const text2 = (c.copy_prompt || c.prompt || "").replace(/镜头焦距：/gu, "；焦距：").replace(/；入画：/gu, "；必入画：");
        const camera2 = readCamera(text2);
        if (!missingCameraFields(camera2).length && Object.keys(light).every((k) => present(camera2[k]))) reg.inlineOptics.add(c.id);
      }
    }
    markdown(reg, parsed);
    const aliases2 = sceneAliases(parsed.visible);
    reg.lights = reg.lights.map((id) => aliases2.get(id) || id);
    for (const [from, to] of aliases2) if (reg.images.has(from) && !reg.images.has(to)) reg.images.set(to, reg.images.get(from));
    if (native) {
      reg.units = native.length;
      for (const c of native) {
        if (!reg.nativeShots.has(c.id)) reg.warn(c.id + (reg.inlineOptics.has(c.id) ? " 正文有摄影与光影描述，待补逐镜摄影表与状态继承记录" : " 缺少对应的逐镜摄影与状态继承记录"));
        references(reg, c.copy_prompt || c.prompt);
      }
      const ids4 = new Set(native.map((c) => c.id));
      for (const id of reg.nativeShots) if (!ids4.has(id)) reg.warn(id + " 摄影表无对应投喂正文");
    }
    checkBodySides(reg, parsed.units);
    checkProps(reg, { units: parsed.units, visibleSource: input.split(/\r?\n/u) });
  } else structured(reg, input);
  if (!reg.shotRows && !reg.unitSpecs && !reg.inlineOptics?.size) reg.warn("未读到基础摄影 12 项、逐镜光影 lighting_contrast、light_quality、shadow_detail 与四字段状态继承");
  const assets2 = [...reg.assets], used = [...reg.used], lights = [...reg.lights], images = [...reg.images.keys()];
  const missing = (ids4, targets) => ids4.filter((id) => !targets.some((t) => compatible(id, t)));
  const textOnly = native ? nativeCoverage(reg, input, native) : [];
  const plain3 = parsed?.units?.filter((c) => !c.postOnly && c.modality === "t2v") || [];
  const variantProof = [];
  if (plain3.length) {
    const lines = parsed.visible.join("\n");
    for (const card of lines.matchAll(/^### ((?:CHAR|PROP|SC(?:ENE)?)_\d+(?:_[A-Z]+)?)(?:｜([^\n]+))\n([^#]*)(?=^#|$)/gmu)) {
      const original = canon(card[1]), id = base(original), label2 = card[2]?.trim();
      if (label2?.length >= 2 && plain3.some((c) => c.prompt.includes(label2))) textOnly.push(id);
      if (!scene(id)) continue;
      const periods2 = [
        ["MORNING", /清晨|晨光|早晨/u, /morning|dawn/iu],
        ["EVENING", /傍晚|暮色/u, /dusk|evening/iu],
        ["DAWN", /清晨|晨光|早晨|破晓|黎明/u, /morning|dawn/iu],
        ["DUSK", /傍晚|暮色|黄昏/u, /dusk|evening/iu]
      ];
      for (const [suffix, zh, en] of periods2) {
        const tagged = id + "_" + suffix;
        if ((!variant(original) || original === tagged) && plain3.some((c) => canon(c.editRecord?.light) === tagged && zh.test(c.prompt))) {
          textOnly.push(id);
          if (reg.images.get(original)?.zh && reg.images.get(original)?.en && zh.test(card[3]) && en.test(card[3])) variantProof.push(tagged);
        }
      }
    }
  }
  const coveredComponents = reg.coveredComponents || [];
  const represented = /* @__PURE__ */ new Set([...textOnly, ...coveredComponents.map((id) => reg.nativeIds.get(id))]);
  const absent = missing(used, assets2), unused = missing(assets2, used).filter((id) => !represented.has(id));
  if (!assets2.length) reg.warn("缺少可核对的资产登记表");
  if (absent.length) reg.warn("投喂正文引用未登记资产 " + absent.map((id) => "@" + id).join("、"));
  if (unused.length) reg.warn("资产表中未在投喂正文引用，请确认用途 " + unused.join("、"));
  if (!reg.evidence || reg.negative) reg.warn("资产覆盖率回溯缺失或未通过，请核对 coverage_qc 与 missing_entities");
  if (!lights.length) reg.warn("缺少场景灯光登记表");
  const baseAssets = new Set(assets2.map(base));
  const sceneVariants = new Set([...assets2, ...used, ...reg.times, ...lights].filter(variant).map(variantId));
  const required = [.../* @__PURE__ */ new Set([...assets2, ...sceneVariants])];
  const missingEvidence = (ids4, targets) => ids4.filter((id) => !targets.some((t) => variant(id) ? variantId(t) === variantId(id) : compatible(id, t)));
  const missingLight = missingEvidence(required.filter(scene), lights);
  if (missingLight.length) reg.warn("场景灯光未登记 " + missingLight.join("、"));
  const bilingual = images.filter((id) => reg.images.get(id).zh && reg.images.get(id).en);
  const timedImages = [...reg.imageTimes].filter(([, v]) => v.zh && v.en).map(([id]) => id);
  const missingPrompt = missingEvidence(required.filter((id) => !id.startsWith("BG_")), [...bilingual, ...timedImages, ...variantProof]);
  if (missingPrompt.length || !images.length) reg.warn("缺少中英双语生图提示词 " + missingPrompt.join("、"));
  return {
    ...reg.inlineOptics?.size ? { inlineOptics: reg.inlineOptics.size } : {},
    units: reg.units,
    shotRows: reg.shotRows,
    unitSpecs: reg.unitSpecs,
    assets: assets2.length,
    baseAssets: baseAssets.size,
    sceneVariants: sceneVariants.size,
    referenced: used.length,
    unregistered: absent,
    unused,
    ...textOnly.length ? { textOnly } : {},
    ...coveredComponents.length ? { coveredComponents, layoutSlots: reg.layoutSlots } : {},
    lightingRows: lights.length,
    bilingual: bilingual.length,
    ...missingPrompt.length ? { missingBilingual: missingPrompt } : {}
  };
}

// dsh-plugin/src/production/delivery-precheck.mjs
function readPromptLimits(clips, failures, warnings, accept) {
  const profiles = vendorCapabilities();
  const groups = /* @__PURE__ */ new Map();
  for (const c of clips) {
    if (c.postOnly) continue;
    const profile = profiles.find((p) => p.id === c.vendor || !accept && !c.unit && p.aliases?.includes(c.vendor));
    if (accept && c.unit && !c.declaredMode) warnings.push(c.id + " 未声明模态，仅按绑定推测 " + c.modality);
    if (accept && profile && c.modality && !profile.modes.includes(c.modality))
      failures.push(c.id + " " + profile.id + " 不支持 " + c.modality);
    if (accept && profile) {
      const { min, max, enum: allowed } = profile.duration;
      if (c.durationSec < min || c.durationSec > max || allowed?.length && !allowed.includes(c.durationSec))
        failures.push(c.id + " 生成时长不在 " + profile.id + " 档案范围内");
      if (profile.max_reference_images != null && c.bindings?.length > profile.max_reference_images)
        failures.push(c.id + " 参考图数量超过 " + profile.id + " 档案上限");
      if (profile.pending_reasons?.length) warnings.push(profile.id + " 档案待核实 " + profile.pending_reasons.join("、"));
    }
    if (!profile || !profile.modes.includes(c.modality)) {
      warnings.push(c.id + " 缺少可核验的渠道与模态，未判定提示词长度");
      continue;
    }
    const key3 = profile.id + "/" + c.modality;
    const raw = checkPromptLimit(c.prompt, profile, c.modality);
    const copy = c.copy_prompt ? checkPromptLimit(c.copy_prompt, profile, c.modality) : null;
    if (!groups.has(key3)) groups.set(key3, {
      vendor: profile.id,
      modality: c.modality,
      source: profile.source_url,
      counting: raw.counting,
      limit: raw.limit,
      status: "within_limit",
      shots: []
    });
    const group = groups.get(key3);
    group.shots.push({ id: c.id, native: raw.value, copy: copy?.value ?? null, ...accept ? { source: c.vendorSource || "header" } : {} });
    if (raw.ok === false || copy?.ok === false) {
      group.status = "over_limit";
      failures.push(c.id + " " + key3 + " 正文或挂图稿超过渠道上限 " + raw.limit + " " + raw.counting + "，请拆镜或精简后复核");
    } else if (raw.ok === null || copy?.ok === null) {
      if (group.status !== "over_limit") group.status = "unverified";
      warnings.push(key3 + " 渠道上限或计量方式未核实，不能判定是否超限");
    }
  }
  return [...groups.values()];
}
function summary(failures, warnings) {
  const status = failures.length ? "blocked" : warnings.length ? "review_required" : "passed";
  return { status, ready: status === "passed", failures: new Set(failures).size, warnings: new Set(warnings).size };
}
function checkInventory(parsed, warnings) {
  const { units, visible } = parsed;
  const notes = visible.join("\n");
  const claimed = notes.match(/时间段[：:]\s*(\d+)\s*个/u);
  const phases = units.reduce((n, u) => n + u.phases.length, 0);
  if (claimed && +claimed[1] !== phases) warnings.push("动作时间段声明 " + claimed[1] + " 个，实际 " + phases + " 个");
  const shared = units.filter((u) => u.speechWindows.some((w, i, all) => w.source === "phase" && all.some((v, j) => j < i && v.source === "phase" && v.start === w.start && v.end === w.end)));
  if (shared.length && /每句独占/u.test(notes)) warnings.push("台词声明逐句独占，实际共用动作段 " + shared.map((u) => u.id).join("、"));
  const ids4 = /* @__PURE__ */ new Set();
  let repeated = false;
  for (const u of units) {
    const m = u.origin?.match(/^S(\d+)(?:\s*[-–—~至]\s*S?(\d+))?$/iu);
    if (m && !u.sourceShots.length && !u.editRecord.sourceVersion) {
      const start = +m[1], end = Number(m[2] || m[1]);
      if (!Number.isSafeInteger(end) || end < start || end - start >= 800) {
        warnings.push(u.id + " 原镜范围不可读");
        continue;
      }
      for (let n = start; n <= end; n++) {
        if (ids4.has(n)) repeated = true;
        ids4.add(n);
      }
    }
    for (const job of u.post_masks) {
      if (/逐张|[二三四五六七八九十\d]组四角/u.test(job.action))
        warnings.push(u.id + " " + job.target + " 多个目标共用一个区域，须拆分定位");
    }
  }
  if (repeated) warnings.push("原镜编号重复引用，最高 S" + [...ids4].reduce((a, b) => Math.max(a, b), 0) + "，请补来源版本及拆分对照");
  if (!units.some((u) => u.post_masks.length) && units.some((u) => /核准贴图|跟踪替字|后期叠字|逐帧贴/u.test(u.prompt)))
    warnings.push("正文要求后期贴图或叠字，缺少带入出点及归一化区域的遮罩台账");
}
function precheckDelivery(input, { full = false, all = false, promptLimits = false, accept = false, reading = false, source, peer, task } = {}) {
  if (typeof input === "string" && accept && (/^# [^\n]*全量包/mu.test(input) || isReading(input))) reading = true;
  if (reading) {
    accept = true;
    if (typeof input !== "string") return { ok: false, status: "blocked", ready: false, failures: ["阅读版须提交 Markdown"], warnings: [] };
  }
  if (accept) full = all = promptLimits = true;
  const legacy = input?.schema === "dsh-full-case/1.0" ? input : null;
  const doc = legacy ? importCase(legacy) : input?.schema === deliverySchema ? input : null;
  if (doc) input = renderDelivery(doc);
  const channelErrors = [], channelNotes = [], upstreamErrors = [], upstreamNotes = [];
  let continuity, nativeTimeline;
  const failures = [], warnings = [];
  const evidence = {};
  if (doc && accept && doc.units.some((u) => Object.hasOwn(u, "nativeRef"))) evidence.nativeRef = checkNativeRef(doc, failures);
  if (input?.schema && !doc && Array.isArray(input.units))
    failures.push("未支持的单元格式 " + String(input.schema).slice(0, 80) + "，请导出 film-delivery/v1 或可回读 Markdown，不能只更改 schema 名称");
  let count = 0, coverage, readback, parsed, native, lengths;
  if (typeof input === "string") {
    parsed = unitHeader.test(input) ? readSections(input) : null;
    const clips = parsed?.units.length ? parsed.units : parsePack(input);
    if (!parsed?.units.length && /^## 一、素材资产提示词\s*$/mu.test(input) && /^### 镜头\s*(?:[SU]|CLIP_)?\d+/mu.test(input)) native = clips;
    if (parsed?.units.length) coverage = {
      units: clips.length,
      pickups: parsed.pickups.length,
      overlays: clips.reduce((n, c) => n + c.post_masks.length, 0),
      inserts: clips.reduce((n, c) => n + c.insertsBefore.length + (c.insertsAfter?.length || 0), 0)
    };
    if (coverage && clips.some((c) => c.postOnly)) {
      coverage.postOnly = clips.filter((c) => c.postOnly).length;
      coverage.generated = clips.length - coverage.postOnly;
      coverage.inserts += coverage.postOnly;
      coverage.overlays -= clips.filter((c) => c.postOnly).reduce((n, c) => n + c.post_masks.length, 0);
    }
    if (coverage) {
      const voiceOver = parsed.script.filter((t) => t.voiceOver).length;
      readback = {
        phases: clips.reduce((n, u) => n + u.phases.length, 0),
        bindings: clips.reduce((n, u) => n + u.bindings.length, 0),
        dialogue: parsed.script.length - voiceOver,
        voiceOver,
        speech: parsed.script.length,
        locked: parsed.script.filter((t) => t.locked).length,
        phaseSpeech: clips.reduce((n, u) => n + u.speechWindows.filter((w) => w.source === "phase").length, 0),
        timedSpeech: clips.reduce((n, u) => n + u.speechWindows.length, 0)
      };
    }
    count = clips.length;
    if (accept) {
      evidence.scope = reading ? "reading" : "production";
      evidence.task = task ? "provided" : "internal_only";
      if (task) checkTask(task, clips, readProject(input).fields, upstreamErrors);
      const generated = clips.filter((c) => !c.postOnly);
      if (reading || task?.events) {
        const proof = reading ? auditStages(readProject(input), clips, task, source) : auditEvents({ clips, events: task.events });
        evidence.proof = proof;
        for (const i of proof.issues) (i.severity === "blocker" ? upstreamErrors : upstreamNotes).push(
          (i.unit ? i.unit + " " : "") + "岗位 " + i.role + " " + i.message
        );
      }
      if (reading) {
        reviewPatterns(generated, warnings);
        evidence.uploadPlan = generated.map((c) => ({ id: c.id, slots: uploadOrder(c) }));
      }
      evidence.materials = generated.some((c) => c.modality && c.modality !== "t2v") ? "unverified" : "not_applicable";
    }
    if (reading || isReading(input)) checkReading(input, clips, upstreamErrors, upstreamNotes);
    if (promptLimits) lengths = readPromptLimits(clips, channelErrors, channelNotes, accept);
    if (parsed?.units.length) {
      continuity = parsed.continuity;
      if (accept) {
        const generated = clips.filter((c) => !c.postOnly);
        const tracked = generated.filter((c) => c.editRecord.states?.length).length;
        if (generated.length > 1 && tracked < generated.length)
          warnings.push("跨镜结构化状态台账覆盖 " + tracked + "/" + generated.length + " 单元，未覆盖部分须按原文复核");
        checkInventory(parsed, warnings);
      }
    }
    if (!coverage && (accept || native || clips.some((c) => c.editSec != null || c.editErrors?.length || c.editRecord?.takes || c.speechWindow !== void 0 || c.dialogue))) {
      for (const clip of clips) readNativeSound(clip, failures, warnings);
      if (accept) evidence.board = auditNativeTable(input, clips, failures, warnings);
      nativeTimeline = checkNativeEdits(clips, failures, warnings);
      const units = clips.map((c) => ({
        ...c,
        header: c.header || c.id,
        metadata: c.metadata || "",
        prompt: c.copy_prompt || c.prompt,
        phases: actionWindows(c.copy_prompt || c.prompt || "")
      }));
      continuity = checkContinuity({ units, visible: splitUnits(input.split(/\r?\n/u)).visible });
      for (const o of continuity.observations) (o.severity === "blocker" ? failures : warnings).push(o.unit + " " + o.message);
      if (accept && (native || /^###\s+镜头/mu.test(input))) {
        coverage = { units: units.length, pickups: 0, overlays: suppliedMasks(input).length, inserts: 0 };
        const voices = units.flatMap((c) => c.speechWindows ?? (c.dialogue || c.audio?.dialogue ? [{ voiceOver: c.mode === "voice_over", timed: !!c.speechWindow }] : []));
        const voiceOver = voices.filter((c) => c.voiceOver).length;
        readback = {
          phases: units.reduce((n, u) => n + u.phases.length, 0),
          bindings: units.reduce((n, u) => n + u.bindings.length, 0),
          dialogue: voices.length - voiceOver,
          voiceOver,
          speech: voices.length,
          locked: null,
          timedSpeech: voices.filter((c) => c.timed || c.source).length
        };
        if (units.length > 1 && continuity.unitsWithStates < units.length)
          warnings.push("跨镜结构化状态台账覆盖 " + continuity.unitsWithStates + "/" + units.length + " 单元，未覆盖部分须按原文复核");
      }
    }
    if (legacy) {
      checkCase(legacy, clips, failures);
      evidence.importedSchema = legacy.schema;
      warnings.push("仅从单元 JSON 回读投喂与整段时码，未提供的全案章节、素材取用和摄影参数须另行核实");
    }
    if (accept || source != null || peer != null) {
      const turns = executableTurns(clips);
      if (readback) {
        readback.promptTurns = turns.length;
        readback.promptOffscreen = turns.filter((t) => t.voiceOver).length;
      }
      if (source != null) evidence.source = compareSpeech(source, turns, "对照剧本", failures, warnings);
      if (peer != null) {
        const other = peer?.schema === deliverySchema ? renderDelivery(peer) : peer?.schema === "dsh-full-case/1.0" ? renderDelivery(importCase(peer)) : peer;
        if (typeof other !== "string") failures.push("渠道对照须使用交付 Markdown 或 film-delivery/v1");
        else {
          const reference = parsePack(other);
          const peerFailures = [], peerNotes = [];
          auditNativeTable(other, reference, peerFailures, peerNotes);
          if (peerFailures.length) warnings.push("对照渠道自身有 " + peerFailures.length + " 条分镜表冲突，请分别验收两个文件");
          evidence.peer = compareSpeech(executableTurns(reference), turns, "对照渠道", failures, warnings);
        }
      }
    }
    checkClipEvidence(clips, parsed?.timeline ?? nativeTimeline, input, failures, warnings, { accept });
    failures.push(...maskReadback(input, clips));
    for (const item of unitFindings(input, parsed)) (item.severity === "blocker" ? failures : warnings).push((item.location && !item.claim.startsWith(item.location) ? item.location + " " : "") + item.claim);
    for (const [index, c] of clips.entries()) {
      if (!c.prompt || c.draft) failures.push(c.id + " 无有效投喂正文或仍是待修复草稿");
      if (!c.unit && c.unitIssues?.some((i) => i.code === "copy_binding") && !failures.some((s) => s.startsWith(c.id + " ") || s.startsWith(index + 1 + " 缺少固定挂图"))) failures.push(c.id + " 绑定未通过");
    }
    if (clips.some((c) => c.unit)) {
      for (const i of maskSchedule(clips).issues) (i.severity === "blocker" ? failures : warnings).push(i.message);
    }
  } else {
    if (source != null || peer != null) failures.push("对照检查需要交付 Markdown 或 film-delivery/v1");
    if (promptLimits) channelErrors.push("渠道长度回读需要带厂商、模态和投喂原文的 Markdown 文件");
    const pack = structuredClone(input?.prompt_pack ?? input);
    if (Array.isArray(pack?.video_prompt_groups)) {
      const segments = pack.video_prompt_groups.flatMap((g) => g.segments);
      count = segments.length;
      for (const seg of segments) if (!seg?.copy_prompt || !Array.isArray(seg.copy_bindings) || !seg.format_check?.ok) failures.push(seg?.shot_id + " 缺少已复核的投喂正文或绑定表");
      if (accept || segments.some((s) => s?.edit_sec != null || s?.source_takes != null || s?.speech_window !== void 0))
        nativeTimeline = checkNativeEdits(segments, failures, warnings);
      if (segments.some((s) => s?.states != null)) {
        const units = segments.map((c) => ({
          id: c.shot_id,
          header: c.shot_id,
          metadata: "",
          prompt: c.copy_prompt || c.compiled_prompt || "",
          phases: actionWindows(c.copy_prompt || c.compiled_prompt || ""),
          editRecord: { states: Array.isArray(c.states) ? c.states : [] }
        }));
        for (const c of segments) if (c.states != null && !Array.isArray(c.states)) failures.push(c.shot_id + " 剪辑依据 states 须为数组");
        continuity = checkContinuity({ units, visible: [] });
        for (const o of continuity.observations) (o.severity === "blocker" ? failures : warnings).push(o.unit + " " + o.message);
      }
      checkClipEvidence(segments, nativeTimeline, pack, failures, warnings, { accept });
      prepareCopies(pack);
      if (!pack.format_check?.ok) failures.push(...pack.format_check?.errors?.length ? pack.format_check.errors : ["未通过交付校验"]);
      failures.push(...maskReadback(pack.mask_schedule, segments));
      for (const m of pack.mask_schedule || []) {
        if (m.estimated) warnings.push(m.shot_id + " 整镜估算待定位");
      }
    }
  }
  const specChecks = checkProductionSpec(input, parsed, warnings, full || all, native);
  const handoff = (full || all) && checkHandoff(input, parsed, all, upstreamErrors, upstreamNotes, specChecks);
  if (!count) failures.push("没有可复核镜头");
  const checks = accept ? {
    production: summary(failures, warnings),
    handoff: summary(upstreamErrors, upstreamNotes),
    channel: summary(channelErrors, channelNotes)
  } : void 0;
  if (accept) {
    evidence.groups = { failures: groupMessages(failures.concat(upstreamErrors, channelErrors)), warnings: groupMessages(warnings.concat(upstreamNotes, channelNotes)) };
    evidence.layers = {
      text: summary([...failures, ...upstreamErrors], [...warnings, ...upstreamNotes]).status,
      compilation: "unverified",
      channel: checks.channel.status,
      materials: evidence.materials || "unverified",
      request: "unverified",
      provider: "not_run",
      review: "unverified"
    };
  }
  failures.push(...upstreamErrors, ...channelErrors);
  warnings.push(...upstreamNotes, ...channelNotes);
  const { status } = summary(failures, warnings);
  if (accept) {
    const groups = /* @__PURE__ */ new Map();
    for (const raw of new Set(warnings)) {
      const message = raw.replace(/^(?:U|S)\d+(?:-\d+)?\s+/u, "").replace(/（S\d+）$/u, "");
      const kind = ["正文有摄影与光影描述", "基础摄影", "摄影光影", "状态继承", "灯态编号没有登记", "缺少可核验的渠道", "未声明模态", "无逐句净发声窗", "摄影与光影仅见", "可见福字", "合计建议时长", "未找到发声时窗", "按分镜表原时长", "缺素材内入出点"].find((s) => message.includes(s)) || message;
      const row = groups.get(kind) || { kind, count: 0, example: raw };
      row.count++;
      groups.set(kind, row);
    }
    evidence.warningGroups = [...groups.values()].filter((g) => g.count > 1).sort((a, b) => b.count - a.count);
  }
  return { ...accept || source != null || peer != null ? { evidence } : {}, ...accept ? { checks, continuity, timeline: parsed?.timeline ?? nativeTimeline } : {}, ok: !failures.length, status, ready: status === "passed", count, ...lengths ? { promptLimits: lengths } : {}, ...handoff ? { handoff } : {}, ...specChecks ? { specChecks } : {}, ...coverage ? { coverage } : {}, ...readback ? { readback } : {}, failures: [...new Set(failures)], warnings: [...new Set(warnings)] };
}

// .dsh/skills/storyboard-and-prompt-engineer/pre-check.mjs
function runDeliveryCli() {
  executePrecheck((raw, args, options) => precheckDelivery(
    raw.trimStart().startsWith("{") ? JSON.parse(raw) : raw,
    { ...options, reading: args.includes("--reading"), accept: args.includes("--accept"), full: args.includes("--full"), all: args.includes("--all"), promptLimits: args.includes("--prompt-limits") }
  ), ["--full", "--all", "--prompt-limits", "--accept", "--reading"], import.meta.url);
}
if (isPrecheckEntry(import.meta.url)) runDeliveryCli();
export {
  isPrecheckEntry,
  precheckDelivery,
  renderDelivery,
  runDeliveryCli
};
