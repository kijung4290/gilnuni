'use strict'
// 매뉴얼을 파일 하나짜리 웹 문서로 만든다. flat이면 인쇄(PDF)용으로 표시까지 그려진 사진만 넣는다.
const fs = require('node:fs')
const path = require('node:path')
const { crop } = require('../viewer/layout')

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const asset = name => fs.readFileSync(path.join(__dirname, '..', 'viewer', name), 'utf8')
const pct = v => +(v * 100).toFixed(3) + '%'
const dataUrl = ({ type, bytes }) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`
const sectionTitle = (s, i) => s.title || `${i + 1}. 따라 하기`
const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` }

function shot(step, image, flat) {
  if (flat) {
    const c = crop(step)
    // 한 쪽에 두 단계가 들어가도록 높이를 92mm로 묶고, 비율이 변하지 않게 너비로만 크기를 정한다.
    return `<figure class="shot flat" style="width:min(calc(100% - 42px),${Math.round(c.w / step.scale)}px,${(92 * c.w / c.h).toFixed(1)}mm)"><img src="${dataUrl(image)}" alt="${esc(step.text)}"></figure>`
  }
  const c = crop(step)
  const pad = 5 * step.scale
  const ring = step.box ? `<i class="ring" style="left:${pct((step.box.x - c.x - pad) / c.w)};top:${pct((step.box.y - c.y - pad) / c.h)};width:${pct((step.box.w + pad * 2) / c.w)};height:${pct((step.box.h + pad * 2) / c.h)}"></i>` : ''
  return `<figure class="shot" style="aspect-ratio:${c.w}/${c.h};max-width:${Math.round(c.w / step.scale * 1.25)}px"><img id="shot-${esc(step.id)}" src="${dataUrl(image)}" alt="${esc(step.text)}" style="left:${pct(-c.x / c.w)};top:${pct(-c.y / c.h)};width:${pct(step.w / c.w)};height:${pct(step.h / c.h)}">${ring}</figure>`
}

// images: 단계 id → { type, bytes }
function buildHtml(manual, images, { flat = false } = {}) {
  const sections = manual.sections.filter(s => s.steps.length)
  const title = manual.title || '사용 매뉴얼'
  const body = sections.map((s, i) => `<section id="s${i}"><div class="head"><h2>${esc(sectionTitle(s, i))}</h2>${flat ? '' : `<button type="button" class="go" data-practice="${i}">따라 하기</button>`}</div>
<ol class="steps">${s.steps.map((p, n) => `<li class="step"><div class="line"><span class="num">${n + 1}</span><p class="text">${esc(p.text)}</p></div>${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}${shot(p, images[p.id], flat)}</li>`).join('\n')}</ol></section>`).join('\n')
  const data = JSON.stringify(sections.map((s, i) => ({ title: sectionTitle(s, i), steps: s.steps.map(({ id, kind, text, note, w, h, scale, box }) => ({ id, kind, text, note, w, h, scale, box })) }))).replace(/</g, '\\u003c')
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline';script-src 'unsafe-inline'">
<title>${esc(title)}</title><style>${asset('viewer.css')}</style></head><body><main>
<header><h1>${esc(title)}</h1><p class="meta">${[manual.app, day(manual.updatedAt)].filter(Boolean).map(esc).join(' · ')}</p>
${manual.intro ? `<p class="intro">${esc(manual.intro)}</p>` : ''}
${sections.length > 1 ? `<nav class="toc"><b>차례</b><ol>${sections.map((s, i) => `<li><a href="#s${i}">${esc(sectionTitle(s, i))}</a><small>${s.steps.length}단계</small></li>`).join('')}</ol></nav>` : ''}</header>
${body}</main>
${flat ? '' : `<dialog id="practice" aria-label="따라 하기"><div class="stage"><img alt=""><button type="button" class="hot"></button></div>
<div class="tip" aria-live="polite"><small class="count"></small><strong></strong><p class="note"></p><small class="state"></small>
<div class="row"><button type="button" data-go="prev">이전</button><button type="button" data-go="again">다시 하기</button><button type="button" data-go="next">건너뛰기</button><button type="button" class="push" data-go="close">닫기</button></div></div></dialog>
<script type="application/json" id="data">${data}</script><script>${asset('layout.js')}</script><script>${asset('viewer.js')}</script>`}
</body></html>`
}

module.exports = { buildHtml, sectionTitle, day }
