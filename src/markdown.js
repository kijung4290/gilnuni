'use strict'
// 블로그에 옮기기 쉬운 글(.md)과 사진 묶음으로 만든다.
const { sectionTitle } = require('./html')
const two = n => String(n).padStart(2, '0')
const line = s => String(s ?? '').replace(/([\\`*_[\]<>#])/g, '\\$1').replace(/\n/g, '  \n')

function buildMarkdown(manual, images) {
  const files = []
  const out = [`# ${line(manual.title || '사용 매뉴얼')}`, '']
  if (manual.intro) out.push(line(manual.intro), '')
  manual.sections.filter(s => s.steps.length).forEach((s, i) => {
    out.push(`## ${line(sectionTitle(s, i))}`, '')
    s.steps.forEach((p, n) => {
      const name = `images/${two(i + 1)}-${two(n + 1)}.png`
      files.push([name, images[p.id].bytes])
      // 빈 줄이 있으면 굵은 글씨와 인용이 거기서 끊긴다.
      out.push(`**${n + 1}. ${line(p.text.trim().replace(/\n\s*\n/g, '\n'))}**`, '')
      if (p.note) out.push(p.note.trim().split('\n').map(t => t.trim() ? `> ${line(t)}  ` : '>').join('\n'), '')
      out.push(`![${line(sectionTitle(s, i))} ${n + 1}단계](${name})`, '')
    })
  })
  return { text: out.join('\n'), files }
}
module.exports = { buildMarkdown }
