'use strict'
const { crop } = ManualLayout
const $ = s => document.querySelector(s)
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n }
let manual = null, current = '', tool = 'box', saveTimer = 0, saving = Promise.resolve(true), lastFile = ''
let history = [], typing = '', shown = ''
const urls = new Map()

const steps = () => manual.sections.flatMap(s => s.steps)
const step = () => steps().find(p => p.id === current)
const sectionOf = id => manual.sections.find(s => s.steps.some(p => p.id === id))

function toast(message, file = '', stay = !!file) {
  lastFile = file
  $('#toast span').textContent = message
  $('#toast [data-open]').hidden = $('#toast [data-reveal]').hidden = !file
  ;(document.querySelector('dialog[open]') || document.body).append($('#toast'))   // 열린 창 위에도 보이게 한다.
  $('#toast').hidden = false
  clearTimeout(toast.timer)
  if (!stay) toast.timer = setTimeout(() => { $('#toast').hidden = true }, 6000)
}
const guard = fn => async (...args) => { try { await fn(...args) } catch (error) { toast(error.message) } }

async function bytesOf(name) { return new Blob([await api.image(manual.id, name)], { type: 'image/png' }) }
async function urlOf(name) {
  if (!urls.has(name)) {
    const made = bytesOf(name).then(b => URL.createObjectURL(b))
    urls.set(name, made)
    made.catch(() => { if (urls.get(name) === made) urls.delete(name) })   // 다음에 다시 읽어 본다.
  }
  return urls.get(name)
}
async function clearImages() { for (const u of urls.values()) u.then(URL.revokeObjectURL, () => {}); urls.clear() }

// ---- 저장과 되돌리기 ----

function schedule() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400) }
function flush() {
  clearTimeout(saveTimer)
  saveTimer = 0
  if (!manual) return saving
  const copy = structuredClone(manual)
  saving = saving.then(() => api.save(copy)).then(() => true, error => { toast('저장하지 못했습니다. ' + error.message); return false })
  return saving
}
// 저장되지 않은 채로 화면을 떠나면 고친 내용이 사라지므로 멈춘다.
async function saved() { if (!await flush()) throw new Error('고친 내용을 저장하지 못해 멈췄습니다. 잠시 뒤 다시 시도하세요.') }
// 같은 칸에 이어서 쓰는 글은 한 번에 되돌린다.
function change(fn, field = '') {
  if (!field || field !== typing) { history.push(JSON.stringify({ manual, current })); if (history.length > 100) history.shift() }
  typing = field
  fn()
  schedule()
  $('#undo').disabled = false
}
function undo() {
  const last = history.pop()
  if (!last) return
  ;({ manual, current } = JSON.parse(last))
  typing = ''
  schedule()
  render()
}

// ---- 목록 ----

async function home() {
  if (manual) { await saved(); manual = null; clearImages() }
  $('#editor').hidden = true
  $('#home').hidden = false
  const list = await api.list()
  $('#how').hidden = !!list.length
  $('#manuals').replaceChildren(...(list.length ? list.map(m => {
    const open = el('button', { className: 'open', disabled: !!m.broken, onclick: guard(() => edit(m.id)) }, el('b', { textContent: m.title || '제목 없는 매뉴얼' }),
      el('small', { textContent: [m.app, `작업 ${m.sections}개 · ${m.steps}단계`, m.updatedAt && new Date(m.updatedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ') }))
    const trash = el('button', { className: 'btn btn-secondary btn-sm', textContent: '휴지통으로', onclick: guard(async () => {
      if (!confirm(`‘${m.title || '제목 없는 매뉴얼'}’을(를) 휴지통으로 옮길까요?`)) return
      await api.trash(m.id)
      await home()
    }) })
    return el('li', { className: 'clay-surface' }, el('img', { src: 'pj/icon-book.svg', alt: '' }), open, trash)
  }) : [el('li', { className: 'none clay-sunken', textContent: '아직 만든 매뉴얼이 없습니다.' })]))
}
async function edit(id, focusSection = '') {
  if (manual) await saved()
  const next = await api.open(id)
  clearImages()
  manual = next
  history = []
  typing = ''
  const section = manual.sections.find(s => s.id === focusSection)
  current = (section || manual.sections[0])?.steps[0]?.id || ''
  $('#home').hidden = true
  $('#editor').hidden = false
  render()
}

// ---- 편집 화면 ----

function render() {
  $('#title').value = manual.title
  $('#app').value = manual.app
  $('#intro').value = manual.intro
  $('#undo').disabled = !history.length
  $('#export').disabled = !steps().length
  if (!step()) current = ''
  outline()
  detail()
}
function outline() {
  const top = $('#outline').scrollTop
  const intro = el('button', { className: 'step', textContent: '매뉴얼 소개 글', onclick: () => select('') })
  intro.setAttribute('aria-current', String(!current))
  $('#outline').replaceChildren(intro, ...manual.sections.map((s, i) => {
    const title = el('input', { className: 'clay-input', value: s.title, placeholder: `${i + 1}번째 작업 이름`, maxLength: 100, oninput: e => change(() => { s.title = e.target.value }, 'section' + s.id) })
    title.setAttribute('aria-label', `${i + 1}번째 작업 이름`)
    const remove = el('button', { className: 'chip danger', textContent: '작업 삭제', onclick: () => { if (s.steps.length && !confirm('이 작업과 단계를 모두 지울까요?')) return; change(() => manual.sections.splice(manual.sections.indexOf(s), 1)); render() } })
    return el('div', { className: 'section clay-surface' }, el('div', { className: 'row' }, title, remove), ...s.steps.map((p, n) => {
      const img = el('img', { alt: '' })
      urlOf(p.image).then(u => { img.src = u }, () => {})
      const button = el('button', { className: 'step', onclick: () => select(p.id) }, img, el('span', { textContent: `${n + 1}. ${p.text}` }))
      button.dataset.step = p.id
      button.setAttribute('aria-current', String(p.id === current))
      if (p.id !== current) return button
      return el('div', {}, button, el('div', { className: 'moves' },
        el('button', { className: 'chip', textContent: '위로', onclick: () => move(-1) }), el('button', { className: 'chip', textContent: '아래로', onclick: () => move(1) }),
        el('button', { className: 'chip', textContent: '여기서 작업 나누기', disabled: n === 0, onclick: () => split(n) }), el('button', { className: 'chip danger', textContent: '삭제', onclick: removeStep })))
    }))
  }))
  $('#outline').scrollTop = top
}
function select(id) { current = id; typing = ''; outline(); detail(); document.querySelector('#outline [aria-current=true]')?.scrollIntoView({ block: 'nearest' }) }
function move(by) {
  const s = sectionOf(current), i = s.steps.findIndex(p => p.id === current), at = manual.sections.indexOf(s)
  const next = manual.sections[at + by]
  if ((by < 0 ? i === 0 : i === s.steps.length - 1) && !next) return
  change(() => {
    const [p] = s.steps.splice(i, 1)
    // 작업의 끝에서는 옆 작업으로 넘어간다.
    if (i + by >= 0 && i + by <= s.steps.length) s.steps.splice(i + by, 0, p)
    else if (by < 0) next.steps.push(p)
    else next.steps.unshift(p)
  })
  outline()
}
function split(n) {
  const s = sectionOf(current)
  change(() => manual.sections.splice(manual.sections.indexOf(s) + 1, 0, { id: crypto.randomUUID(), title: '', steps: s.steps.splice(n) }))
  render()
}
function removeStep() {
  const all = steps(), i = all.findIndex(p => p.id === current)
  const next = all[i + 1] || all[i - 1]
  change(() => { const s = sectionOf(current); s.steps = s.steps.filter(p => p.id !== current) })
  current = next?.id || ''
  render()
}
async function detail() {
  const p = step()
  $('#detail').hidden = !p
  $('#empty').hidden = !!p
  $('#empty h2').textContent = steps().length ? '매뉴얼 소개 글' : '아직 단계가 없습니다'
  $('#empty p').hidden = !!steps().length
  if (!p) return
  $('#text').value = p.text
  $('#note').value = p.note
  $('#shot').alt = p.text
  marks()
  // 앞 단계의 화면 위에 표시를 그리지 않도록 새 화면이 준비될 때까지 감춘다.
  if (shown !== p.image) $('#canvas').style.visibility = 'hidden'
  $('#canvas').style.width = `min(100%, ${p.w / p.scale}px, calc(max(180px, 100vh - 352px) * ${p.w / p.h}))`
  try {
    const url = await urlOf(p.image)
    if (step()?.id !== p.id) return
    if ($('#shot').src !== url) $('#shot').src = url
    await $('#shot').decode()
    if (step()?.id !== p.id) return
    shown = p.image
    $('#canvas').style.visibility = ''
  } catch (error) {
    if (step()?.id === p.id) { shown = ''; toast('이 단계의 화면을 읽지 못했습니다. ' + error.message) }
  }
}
function marks(draft) {
  const p = step()
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool))
  $('#toolHint').textContent = tool === 'box' ? '화면에서 눌러야 할 곳을 끌어서 네모로 그리면 표시가 옮겨집니다.' : '가릴 곳을 끌어서 네모로 그리세요. 내보낸 파일에서는 그 부분의 그림이 완전히 지워집니다.'
  $('#view').textContent = p.view === 'zoom' ? '창 전체 보여 주기' : '누를 곳 확대해 보여 주기'
  $('#view').disabled = $('#clearBox').disabled = !p.box
  $('#maskAll').disabled = !p.masks.length
  const place = (node, r) => { Object.assign(node.style, { left: r.x / p.w * 100 + '%', top: r.y / p.h * 100 + '%', width: r.w / p.w * 100 + '%', height: r.h / p.h * 100 + '%' }); return node }
  const list = p.masks.map((m, i) => {
    const remove = el('button', { textContent: '×', onclick: () => { change(() => p.masks.splice(i, 1)); marks() } })
    remove.setAttribute('aria-label', '가린 곳 지우기')
    return place(el('div', { className: 'mask' }, remove), m)
  })
  if (p.view === 'zoom') list.push(place(el('div', { className: 'frame' }), crop(p)))
  if (p.box) list.push(place(el('div', { className: 'ring' }), p.box))
  if (draft) list.push(place(el('div', { className: 'draft' }), draft))
  $('#marks').replaceChildren(...list)
}

// 화면 위에서 끌어 네모를 그린다.
$('#canvas').addEventListener('pointerdown', e => {
  if (e.button || e.target.closest('button')) return
  const p = step(), area = $('#shot').getBoundingClientRect()
  const at = ev => ({ x: Math.max(0, Math.min(p.w, (ev.clientX - area.x) / area.width * p.w)), y: Math.max(0, Math.min(p.h, (ev.clientY - area.y) / area.height * p.h)) })
  const from = at(e)
  let rect = null
  $('#canvas').setPointerCapture(e.pointerId)
  const onMove = ev => { const to = at(ev); rect = { x: Math.round(Math.min(from.x, to.x)), y: Math.round(Math.min(from.y, to.y)), w: Math.round(Math.abs(to.x - from.x)), h: Math.round(Math.abs(to.y - from.y)) }; marks(rect) }
  const end = ev => {
    $('#canvas').removeEventListener('pointermove', onMove)
    $('#canvas').removeEventListener('pointerup', end)
    $('#canvas').removeEventListener('pointercancel', end)
    if (ev.type === 'pointerup' && rect && rect.w > 5 && rect.h > 5) change(() => { if (tool === 'mask') p.masks.push(rect); else p.box = rect })
    marks()
  }
  $('#canvas').addEventListener('pointermove', onMove)
  $('#canvas').addEventListener('pointerup', end)
  $('#canvas').addEventListener('pointercancel', end)
})

// ---- 화면 붙여 넣기 ----

async function addPicture(blob) {
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  const image = await api.addImage(manual.id, new Uint8Array(await png.arrayBuffer()))
  const p = { id: crypto.randomUUID(), image, w: bitmap.width, h: bitmap.height, scale: 1, kind: 'click', text: '표시한 곳을 누르세요.', note: '', view: 'full', box: null, masks: [] }
  change(() => {
    if (!manual.sections.length) manual.sections.push({ id: crypto.randomUUID(), title: '', steps: [] })
    const s = sectionOf(current) || manual.sections.at(-1)
    const i = s.steps.findIndex(x => x.id === current)
    s.steps.splice(i < 0 ? s.steps.length : i + 1, 0, p)
  })
  current = p.id
  render()
}

// ---- 기록 ----

async function pickWindow() {
  await saved()
  $('#where').replaceChildren(el('option', { value: '', textContent: '새 작업으로 추가' }), ...manual.sections.map((x, i) => el('option', { value: x.id, textContent: `‘${x.title || `${i + 1}번째 작업`}’에 이어서` })))
  $('#whereRow').hidden = !manual.sections.length
  $('#pick').showModal()
  await listWindows()
}
let listing = 0
async function listWindows(box = $('#windows'), pick = record) {
  const turn = ++listing
  box.replaceChildren(el('p', { className: 'sub', textContent: '열려 있는 창을 찾고 있습니다.' }))
  const list = await api.windows().catch(error => { if (turn === listing) box.replaceChildren(el('p', { className: 'sub', textContent: error.message })); throw error })
  if (turn !== listing) return
  const shots = new Map()
  const tile = w => {
    const icon = () => w.icon ? el('img', { src: w.icon, alt: '' }) : ''
    const shot = el('div', { className: 'shot' }, icon())
    shots.set(w.hwnd, shot)
    const state = [w.minimized && '최소화됨', w.admin && '관리자 권한'].filter(Boolean)
    return el('button', { type: 'button', onclick: guard(() => pick(w.hwnd)) }, shot,
      el('b', {}, icon(), el('span', { textContent: w.program || w.title })),
      w.program ? el('span', { className: 'name', textContent: w.title }) : '',
      state.length ? el('span', { className: 'state' }, ...state.map(s => el('span', { className: 'badge badge-yellow', textContent: s }))) : '')
  }
  const group = (name, some) => some.length ? [el('h3', { textContent: name }), ...some.map(tile)] : []
  const groups = [...group('데스크톱 프로그램', list.filter(w => !w.browser)), ...group('웹 브라우저', list.filter(w => w.browser))]
  box.replaceChildren(...groups.length ? groups : [el('p', { className: 'sub', textContent: '열려 있는 창이 없습니다. 설명할 프로그램을 연 뒤 새로고침을 누르세요.' })])
  // 미리보기를 얻지 못해도 아이콘과 이름으로 고를 수 있다.
  const previews = await api.previews().catch(() => [])
  if (turn === listing) for (const [hwnd, src] of previews) shots.get(hwnd)?.replaceChildren(el('img', { className: 'full', src, alt: '' }))
}
async function record(hwnd) {
  $('#pick').close()
  await begin({ hwnd, sectionId: $('#where').value })
}
// ---- AI로 만들기 ----

let ai = null, aiState = {}, picked = ''
const link = id => ai.list.find(c => c.id === id)

function showAi(editing) {
  $('#aiReady').hidden = editing
  $('#aiConnect').hidden = !editing
  $('#aiAsk').hidden = $('#aiPick').hidden = $('#aiRefresh').hidden = editing
  const now = link(ai.connection)
  if (now) $('#aiReady span').textContent = `${now.name} · ${now.models.find(m => m.id === now.model)?.name.split(' · ')[0] || now.model || now.models[0]?.name}`
  $('#aiCompany').textContent = editing ? '고른 AI 회사' : ai.company
  if (editing) links()
}
function links() {
  for (const box of document.querySelectorAll('.links')) box.replaceChildren(...ai.list.filter(c => c.kind === box.dataset.kind).map(c => {
    const s = aiState[c.id]
    const [text, tone] = c.kind === 'key' ? c.hasKey ? ['키 저장됨', 'green'] : ['키 필요', 'blue'] : !s ? ['확인 중', 'blue'] : !s.installed ? ['설치 필요', 'yellow'] : s.signedIn ? ['로그인됨', 'green'] : ['로그인 필요', 'yellow']
    const b = el('button', { type: 'button', onclick: guard(() => choose(c.id)) }, el('b', { textContent: c.name }), el('span', { className: `badge badge-${tone}`, textContent: text }))
    b.dataset.link = c.id
    b.setAttribute('aria-pressed', String(c.id === picked))
    return b
  }))
  const c = link(picked), s = aiState[picked]
  $('#aiForm').hidden = !c
  if (!c) return
  const login = c.kind === 'login', usable = !login || !!s?.signedIn
  $('#aiNote').textContent = c.note
  $('#aiTool').hidden = usable
  $('#aiTool span').textContent = !s ? '연결 상태를 확인하고 있습니다.' : !s.installed ? `${c.tool.name}을(를) 먼저 설치하세요.${c.tool.install ? ` 명령: ${c.tool.install}` : ''}` : `${c.tool.name}에 로그인하면 쓸 수 있습니다.`
  $('#aiHelp').hidden = !s || s.installed
  $('#aiLogin').hidden = !s?.installed
  $('#aiAgain').hidden = !s
  $('#aiKeyRow').hidden = login
  $('#aiValue').placeholder = c.hasKey ? '그대로 두면 저장된 키를 씁니다' : c.note
  $('#aiModelRow').hidden = $('#aiUse').hidden = !usable
  $('#aiRemove').hidden = !c.hasKey
}
function models(list, chosen) {
  $('#aiModel').replaceChildren(...(list.length ? list : [{ id: '', name: '알맞은 모델을 자동으로 고릅니다' }]).map(m => el('option', { value: m.id, textContent: m.name })))
  $('#aiModel').value = chosen ?? list[0]?.id ?? ''
  if ($('#aiModel').selectedIndex < 0) $('#aiModel').selectedIndex = 0
}
// 고른 연결에서 쓸 수 있는 모델을 회사나 도구에 물어 채운다.
async function choose(id) {
  picked = id
  links()
  const c = link(id)
  $('#aiValue').value = ''
  models(c.models, c.model || undefined)
  if (c.kind === 'key' ? !c.hasKey : !aiState[id]?.signedIn) return
  const { list, best } = await api.aiModels({ id })
  if (picked === id) models(list, list.some(m => m.id === c.model) && c.model ? c.model : best)
}
async function checkTools() {
  aiState = await api.aiStatus()
  if (!$('#ai').open || $('#aiConnect').hidden) return
  // 확인하는 동안 API 키를 쓰고 있었다면 건드리지 않는다.
  if (picked && link(picked).kind === 'key') return links()
  await choose(picked || ai.list.find(c => c.kind === 'login' && aiState[c.id]?.signedIn)?.id || 'claude-login')
}
async function connect() {
  picked = ''
  showAi(true)
  if (link(ai.connection)?.kind === 'key') await choose(ai.connection)
  else picked = ai.connection
  links()
  await checkTools()
}
async function openAi() {
  await saved()
  ai = await api.aiInfo()
  $('#ai').showModal()
  if (!ai.ready) return connect()
  showAi(false)
  $('#goal').focus()
  await listWindows($('#aiWindows'), recordAuto)
}
async function useAi() {
  $('#aiConnect').inert = true       // 확인하는 동안 키를 지우거나 다른 연결을 고르지 못하게 한다.
  $('#aiUse').textContent = '확인하는 중'
  try {
    ai = await api.aiSave({ id: picked, key: $('#aiValue').value, model: $('#aiModel').value })
    $('#toast').hidden = true
    showAi(false)
  } finally { $('#aiConnect').inert = false; $('#aiUse').textContent = '이 AI 쓰기' }
  $('#goal').focus()
  await listWindows($('#aiWindows'), recordAuto)
}
async function recordAuto(hwnd) {
  const auto = { goal: $('#goal').value.trim(), sample: $('#sample').value.trim() }
  if (!auto.goal) { $('#goal').focus(); throw new Error('무엇을 하는 방법인지 먼저 적어 주세요.') }
  $('#ai').close()
  await begin({ hwnd, sectionId: '', auto })
  $('#goal').value = ''
}

// 기록 중에 고친 내용은 저장할 수 없으므로 끝날 때까지 편집을 막는다.
async function begin(options) {
  lock(true)
  try { await api.record({ id: manual.id, ...options }) } catch (error) { lock(false); throw error }
}
function lock(on) {
  $('#editor').inert = on
  $('#locked').hidden = !on
}
api.onRecorded(guard(async ({ id, sectionId, problem, note }) => {
  lock(false)
  manual = null
  await edit(id, sectionId)
  if (problem) toast(problem, '', true)
  else if (note && steps().length) toast(note)
  else if (!steps().length) toast('기록된 단계가 없습니다. 고른 창 안을 눌렀는지 확인하세요.')
}))

// ---- 내보내기 ----

// 가린 곳은 원래 그림을 지우고 칠한다. 표시와 확대는 형식에 따라 여기서 그려 넣는다.
async function bake(p, flat) {
  const bitmap = await createImageBitmap(await bytesOf(p.image))
  const c = flat ? crop(p) : { x: 0, y: 0, w: p.w, h: p.h }
  const canvas = new OffscreenCanvas(c.w, c.h), g = canvas.getContext('2d')
  g.drawImage(bitmap, -c.x, -c.y)
  bitmap.close()
  g.fillStyle = '#cfd6df'
  for (const m of p.masks) g.fillRect(m.x - c.x, m.y - c.y, m.w, m.h)
  if (flat && p.box) {
    const s = p.scale, pad = 5 * s
    const path = grow => { g.beginPath(); g.roundRect(p.box.x - c.x - pad - grow, p.box.y - c.y - pad - grow, p.box.w + (pad + grow) * 2, p.box.h + (pad + grow) * 2, 8 * s); g.stroke() }
    g.lineWidth = 7 * s; g.strokeStyle = '#fff'; path(0)
    g.lineWidth = 3 * s; g.strokeStyle = '#2b66ff'; path(0)
  }
  const type = flat ? 'image/png' : 'image/webp'
  const blob = await canvas.convertToBlob({ type, quality: 0.9 })
  return { type, bytes: new Uint8Array(await blob.arrayBuffer()) }
}
async function exportAs(format) {
  $('#save').close()
  toast('매뉴얼을 만들고 있습니다.')
  await saved()
  const images = {}
  for (const p of steps()) images[p.id] = await bake(p, format !== 'html')
  const file = await api.export({ id: manual.id, format, images })
  if (file) toast('저장했습니다. ' + file, file)
  else $('#toast').hidden = true
}

// ---- 업데이트 ----

// 새 버전은 저절로 받아 두고 프로그램을 닫을 때 설치한다. 기다리기 싫으면 바로 다시 시작할 수 있다.
let notified = ''
function showUpdate(s) {
  if (!s) return
  const text = { checking: '새 버전을 확인하고 있습니다', downloading: `새 버전 ${s.version || ''} 받는 중 (${s.percent}%)`, downloaded: `새 버전 ${s.version} 준비 완료`, latest: '최신 버전입니다', error: '업데이트를 확인하지 못했습니다' }[s.phase]
  $('#version').textContent = [`버전 ${s.currentVersion}`, s.available && text].filter(Boolean).join(' · ')
  $('#check').hidden = !s.available || ['checking', 'downloading', 'downloaded'].includes(s.phase)
  $('#update').hidden = s.phase !== 'downloaded'
  if (s.phase !== 'downloaded') return
  $('#update strong').textContent = `새 버전(${s.version})이 준비됐습니다.`
  $('#update span').textContent = '프로그램을 닫으면 저절로 설치됩니다.'
  if (manual && notified !== s.version) toast(`새 버전(${s.version})을 받았습니다. 프로그램을 닫으면 저절로 설치됩니다.`)
  notified = s.version
}
api.update.on(showUpdate)
api.update.state().then(showUpdate)
$('#check').onclick = () => api.update.check()
$('#install').onclick = guard(async () => { if (manual) await saved(); if (!await api.update.install()) toast('지금은 다시 시작할 수 없습니다. 프로그램을 닫으면 설치됩니다.') })

// ---- 연결 ----

$('#new').onclick = guard(async () => { await edit((await api.create({})).id); $('#title').focus() })
$('#back').onclick = guard(home)
$('#undo').onclick = undo
$('#record').onclick = guard(pickWindow)
$('#refresh').onclick = guard(() => listWindows())
$('#auto').onclick = guard(openAi)
$('#aiChange').onclick = guard(connect)
$('#aiRemove').onclick = guard(async () => { ai = await api.aiForget(picked); await choose(picked) })
$('#aiForm').onsubmit = e => { e.preventDefault(); guard(useAi)() }
$('#aiAgain').onclick = guard(async () => { aiState = {}; links(); await checkTools() })
$('#aiHelp').onclick = guard(() => api.aiHelp(picked))
$('#aiLogin').onclick = guard(async () => { await api.aiLogin(picked); toast('새로 열린 창과 브라우저에서 로그인한 뒤 돌아오면 자동으로 다시 확인합니다.') })
// 로그인이나 설치를 마치고 돌아오면 상태를 다시 본다.
addEventListener('focus', guard(async () => { if ($('#ai').open && !$('#aiConnect').hidden && link(picked)?.kind === 'login' && aiState[picked] && !aiState[picked].signedIn) await checkTools() }))
$('#aiRefresh').onclick = guard(() => listWindows($('#aiWindows'), recordAuto))
$('#all').onclick = guard(() => record(0))
$('#export').onclick = () => $('#save').showModal()
$('#title').oninput = e => change(() => { manual.title = e.target.value }, 'title')
$('#app').oninput = e => change(() => { manual.app = e.target.value }, 'app')
$('#intro').oninput = e => change(() => { manual.intro = e.target.value }, 'intro')
$('#note').oninput = e => change(() => { step().note = e.target.value }, 'note' + current)
$('#text').oninput = e => {
  change(() => { step().text = e.target.value }, 'text' + current)
  const s = sectionOf(current)
  document.querySelector(`[data-step="${CSS.escape(current)}"] span`).textContent = `${s.steps.indexOf(step()) + 1}. ${e.target.value}`
}
$('#view').onclick = () => { change(() => { const p = step(); p.view = p.view === 'zoom' ? 'full' : 'zoom' }); marks() }
$('#clearBox').onclick = () => { change(() => { step().box = null; step().view = 'full' }); marks() }
$('#maskAll').onclick = () => {
  const p = step(), same = steps().filter(x => x !== p && x.w === p.w && x.h === p.h)
  if (!same.length) return toast('크기가 같은 화면이 없습니다.')
  change(() => { for (const x of same) for (const m of p.masks) if (!x.masks.some(o => JSON.stringify(o) === JSON.stringify(m))) x.masks.push({ ...m }) })
  toast(`같은 크기 화면 ${same.length}장에도 가렸습니다. 화면마다 위치가 맞는지 확인하세요.`)
}
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => { tool = b.dataset.tool; marks() }
for (const b of document.querySelectorAll('[data-format]')) b.onclick = guard(() => exportAs(b.dataset.format))
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => { if (d.contains($('#toast'))) document.body.append($('#toast')) })
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close()
$('#toast [data-open]').onclick = () => api.show(lastFile, true)
$('#toast [data-reveal]').onclick = () => api.show(lastFile, false)
$('#toast [data-hide]').onclick = () => { $('#toast').hidden = true }
addEventListener('keydown', e => {
  if (e.ctrlKey && e.key.toLowerCase() === 'z' && manual && !document.querySelector('dialog[open]') && !e.target.matches('input,textarea')) { e.preventDefault(); undo() }
})
addEventListener('paste', guard(async e => {
  const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'))
  if (!file || !manual || $('#editor').inert || document.querySelector('dialog[open]')) return
  // 엑셀에서 복사하면 글과 그림이 함께 온다. 글 칸에서는 글을 붙여 넣는다.
  if (e.target.closest?.('input,textarea') && e.clipboardData.types.includes('text/plain')) return
  e.preventDefault()
  await addPicture(file)
}))
addEventListener('beforeunload', () => { if (saveTimer) flush() })
home()
