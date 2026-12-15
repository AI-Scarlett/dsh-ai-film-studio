#!/usr/bin/env node
/** Regenerate comparison docs only from locally accepted, unedited delivery text. */
import { readFile, writeFile } from 'node:fs/promises'
import { runMatrix } from './vendor-prompt-benchmark.mjs'
import guides from '../dsh-plugin/src/storyboard/data/prompt-guides.json' with { type: 'json' }

const groups = runMatrix().filter(row => row.representative)
const failures = groups.filter(r => r.errors.length)
if (failures.length) throw new Error(failures.map(x => `${x.profile.id}: ${x.errors.join('；')}`).join('\n'))
const labels = { t2v: '文生视频', i2v: '图生视频', multi_ref: '多素材参考', ref_video: '参考生成', start_end: '首尾帧', multi_shot: '关键帧过渡' }
const table = ['# 返航的信号｜十六份视频模型档案，同一动作的写法', '',
  '灯塔值班室里，守塔人岑岚用右手把铜铃举到肩侧，铃口朝下，手腕停下后铃舌回落。原生对白版本说「船回来了。」英文版本使用人工预先配对的英文分镜和台词。无原生对白的版本按静音画面编排，声音另制。', '',
  '以下为**原创合成分镜经插件本地编译、导出后的原样正文**，未调用大模型润色或生成视频。相同模态有时会产生相近文字；不要把这些差异解读成模型优劣。所列秒数为本例选择，不是推荐上限。素材均为测试描述，需自行准备对应图片并在实际平台完成绑定。', '',
  '| 模型档案 | 本例入口 | 时长 | 对比重点 |', '|---|---|---:|---|']
const sections = []
for (const { profile, mode, segment, shot } of groups) {
  const { rules, sources, archived } = guides[profile.id]
  const title = `${profile.zh}${archived ? '（已停服，仅历史参考）' : ''}`
  const refs = segment.reference_list.map(ref => `\`${ref.slot}\` ${ref.name}`)
  const frames = mode === 'start_end' || mode === 'multi_shot' ? '起幅：铃在胸前；落幅：铃在肩侧。按此顺序准备两张静帧。' : mode === 'i2v' ? '首帧：守塔人在窗前，铜铃置于胸前。' : ''
  table.push(`| ${title} | ${labels[mode]} | ${shot.duration_sec} 秒 | ${rules[0]} |`)
  sections.push(`## ${title} · ${labels[mode]}`, '', `- 厂商档案：\`${profile.id}\` ｜ ${shot.duration_sec} 秒 ｜ ${shot.aspect_ratio} ｜ ${shot.dialogue ? '原生对白' : '静音画面，后期配音'}`,
    `- 制作备注：${frames || refs.join('；') || '纯文本，不挂参考图。'}`,
    `- 观察点：${rules[1]}`, `- 公开依据：${sources.map(src => `[${src.title}](${src.url})`).join(' · ')}`, '',
    '```text', segment.compiled_prompt, '```', '')
}
const output = [...table, '', ...sections].join('\n')
const url = new URL('../docs/vendor-prompt-examples.md', import.meta.url)
if (process.argv.includes('--check')) {
  if (await readFile(url, 'utf8') !== output) throw new Error('案例已过期，请重新生成对照文档')
} else await writeFile(url, output)
console.log(`${groups.length} 个档案示例；仅核对文本，不代表已生成视频。`)
