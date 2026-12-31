'use strict'
// 매뉴얼 하나를 폴더 하나(manual.json + images/)로 이 PC에 보관한다.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const FORMAT = 'swallow-manual-1'
const idPattern = /^\d{8}-[0-9a-f]{8}$/
const imagePattern = /^[0-9A-Za-z-]{1,60}\.png$/
const kinds = ['click', 'double', 'right', 'drag', 'input', 'select', 'screen']
const text = (v, max) => String(v ?? '').slice(0, max)
const newId = () => crypto.randomBytes(6).toString('hex')
const number = v => Number.isFinite(Number(v)) ? Number(v) : 0

function rect(r, w, h) {
  if (!r) return null
  const x = Math.max(0, Math.min(w, number(r.x))), y = Math.max(0, Math.min(h, number(r.y)))
  const box = { x: Math.round(x), y: Math.round(y), w: Math.round(Math.min(w - x, number(r.w))), h: Math.round(Math.min(h - y, number(r.h))) }
  return box.w > 0 && box.h > 0 ? box : null
}

// 손상되었거나 손으로 고친 파일을 읽어도 화면이 깨지지 않게 아는 항목만 남긴다.
function clean(raw) {
  if (raw?.format !== FORMAT || !idPattern.test(raw.id)) throw new Error('매뉴얼 파일을 읽을 수 없습니다.')
  return {
    format: FORMAT, id: raw.id, title: text(raw.title, 100), app: text(raw.app, 100), intro: text(raw.intro, 2000),
    createdAt: text(raw.createdAt, 30), updatedAt: text(raw.updatedAt, 30),
    sections: (Array.isArray(raw.sections) ? raw.sections : []).map(s => ({
      id: text(s.id, 40) || newId(), title: text(s.title, 100),
      steps: (Array.isArray(s.steps) ? s.steps : []).filter(p => imagePattern.test(p?.image) && p.w > 0 && p.h > 0).map(p => ({
        id: text(p.id, 40) || newId(), image: p.image, w: Math.round(p.w), h: Math.round(p.h), scale: number(p.scale) || 1,
        kind: kinds.includes(p.kind) ? p.kind : 'click', text: text(p.text, 500), note: text(p.note, 1000),
        view: p.view === 'zoom' ? 'zoom' : 'full', box: rect(p.box, p.w, p.h),
        masks: (Array.isArray(p.masks) ? p.masks : []).map(m => rect(m, p.w, p.h)).filter(Boolean)
      }))
    }))
  }
}

// 백신이나 색인 프로그램이 파일을 잠깐 잡고 있으면 바꾸기가 실패하므로 조금 뒤 다시 한다.
function replace(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to) } catch (error) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40)
    }
  }
}

class Store {
  constructor(root) { this.root = root }
  dir(id) {
    if (!idPattern.test(id)) throw new Error('매뉴얼 이름이 올바르지 않습니다.')
    return path.join(this.root, id)
  }
  images(id) { return path.join(this.dir(id), 'images') }
  imagePath(id, name) {
    if (!imagePattern.test(name)) throw new Error('이미지 이름이 올바르지 않습니다.')
    return path.join(this.images(id), name)
  }
  list() {
    if (!fs.existsSync(this.root)) return []
    return fs.readdirSync(this.root).filter(n => idPattern.test(n)).flatMap(id => {
      try {
        const m = this.read(id)
        const steps = m.sections.flatMap(s => s.steps)
        return [{ id, title: m.title, app: m.app, updatedAt: m.updatedAt, sections: m.sections.length, steps: steps.length, cover: steps[0]?.image || '' }]
      } catch { return [{ id, broken: true, title: '읽을 수 없는 매뉴얼', updatedAt: '', sections: 0, steps: 0, cover: '' }] }
    }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
  read(id) { return clean(JSON.parse(fs.readFileSync(path.join(this.dir(id), 'manual.json'), 'utf8'))) }
  // 지운 단계의 사진이 폴더에 남지 않도록 매뉴얼을 열 때 정리한다.
  open(id) {
    const manual = this.read(id)
    const used = new Set(manual.sections.flatMap(s => s.steps.map(p => p.image)))
    if (fs.existsSync(this.images(id))) for (const name of fs.readdirSync(this.images(id))) {
      if (!imagePattern.test(name) || used.has(name)) continue
      try { fs.unlinkSync(path.join(this.images(id), name)) } catch {}   // 다른 프로그램이 열고 있으면 다음에 정리한다.
    }
    return manual
  }
  create({ title = '', app = '' } = {}) {
    const now = new Date()
    const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
    const id = `${day}-${crypto.randomBytes(4).toString('hex')}`
    fs.mkdirSync(this.images(id), { recursive: true })
    return this.save({ format: FORMAT, id, title, app, intro: '', createdAt: now.toISOString(), sections: [] })
  }
  save(raw) {
    const manual = clean({ ...raw, updatedAt: new Date().toISOString() })
    const file = path.join(this.dir(manual.id), 'manual.json')
    // 저장하다 꺼져도 앞의 내용이 남도록 새 파일에 쓴 뒤 바꾼다.
    fs.writeFileSync(file + '.tmp', JSON.stringify(manual, null, 1))
    replace(file + '.tmp', file)
    return manual
  }
  addImage(id, bytes) {
    const name = `add-${Date.now()}-${newId()}.png`
    fs.writeFileSync(this.imagePath(id, name), bytes)
    return name
  }
}

module.exports = { Store, clean, newId, FORMAT }
