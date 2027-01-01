'use strict'
const { app, BrowserWindow, ipcMain, dialog, shell, desktopCapturer, globalShortcut, screen, Menu, nativeTheme, safeStorage } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Store, newId } = require('./src/store')
const { Recorder } = require('./src/recorder')
const { openWindows } = require('./src/windows')
const { buildHtml } = require('./src/html')
const { buildDocx } = require('./src/docx')
const { buildMarkdown } = require('./src/markdown')
const { startUpdates } = require('./src/updater')
const { Ai, CONNECTIONS, connectionOf } = require('./src/ai')
const cli = require('./src/cli')
const { Autopilot } = require('./src/autopilot')

const REPOSITORY = 'kijung4290/gilnuni'
const KEYS = { snap: 'Control+Shift+F9', finish: 'Control+Shift+F10' }
const web = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
const helper = app.isPackaged ? path.join(process.resourcesPath, 'helper', 'Recorder.exe') : path.join(__dirname, 'helper', 'bin', 'Recorder.exe')
const quiet = process.env.SWALLOW_MANUAL_TEST === '1'   // 시험 중에는 사용 중인 창의 초점을 빼앗지 않는다.
if (quiet) cli.find.fake = process.env.SWALLOW_MANUAL_FAKE_CLI
let store, win, bar, job

if (process.env.SWALLOW_MANUAL_DATA) app.setPath('userData', path.join(process.env.SWALLOW_MANUAL_DATA, 'profile'))
const first = app.requestSingleInstanceLock()
if (!first) app.quit()
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })

function guard(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', e => e.preventDefault())
}
function createMain() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 900, minHeight: 600, title: '길눈이', show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1B1F27' : '#ECEEF2', webPreferences: web })
  guard(win)
  win.once('ready-to-show', () => quiet ? win.showInactive() : win.show())
  win.on('closed', () => { win = null; job?.auto?.stop(); job?.recorder.close(); bar?.destroy(); app.quit() })
  win.loadFile('renderer/index.html')
}

// ---- 설정 ----

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
function settings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) } catch { return {} } }
function writeSettings(next) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 1))
}
// AI 연결 설정. 0.3까지는 Claude API 키 하나만 있었다.
function aiSettings() {
  const s = settings()
  return {
    connection: connectionOf(s.aiConnection) ? s.aiConnection : s.aiKey ? 'claude-key' : '',
    keys: { ...(s.aiKey ? { 'claude-key': s.aiKey } : {}), ...s.aiKeys }, models: { ...(s.aiModel ? { 'claude-key': s.aiModel } : {}), ...s.aiModels }
  }
}
function writeAi({ connection, keys, models }) {
  const { aiKey, aiModel, ...rest } = settings()
  writeSettings({ ...rest, aiConnection: connection, aiKeys: keys, aiModels: models })
}
// API 키는 이 Windows 계정으로만 풀 수 있게 암호화해 둔다. 화면에는 저장 여부만 알려 준다.
const keyOf = id => { try { return safeStorage.decryptString(Buffer.from(aiSettings().keys[id], 'base64')) } catch { return '' } }
function makeAi(connection, key = keyOf(connection), model = aiSettings().models[connection]) {
  const test = quiet && process.env.SWALLOW_MANUAL_AI_URL
  return new Ai({ connection, key, model, urls: test ? { claude: test, openai: test, gemini: test } : {} })
}
function aiInfo() {
  const s = aiSettings(), current = connectionOf(s.connection), hasKey = id => !!keyOf(id)
  return {
    connection: s.connection, ready: !!current && (current.kind === 'login' || hasKey(current.id)), company: current?.company || '',
    list: CONNECTIONS.map(c => ({ id: c.id, kind: c.kind, name: c.name, note: c.note, company: c.company, models: c.models, model: s.models[c.id] || '', hasKey: c.kind === 'key' && hasKey(c.id), tool: c.tool && { name: cli.TOOLS[c.tool].name, install: cli.TOOLS[c.tool].install } }))
  }
}
async function saveAi({ id, key, model }) {
  const c = connectionOf(id)
  if (!c) throw new Error('AI 연결을 고르세요.')
  const value = c.kind === 'key' ? String(key || '').trim() || keyOf(id) : ''
  if (c.kind === 'key' && !value) throw new Error('API 키를 입력하세요.')
  if (value && !safeStorage.isEncryptionAvailable()) throw new Error('이 PC에서는 키를 암호화할 수 없어 저장하지 않았습니다.')
  const ai = makeAi(id, value, String(model || '').slice(0, 100))
  await ai.check()
  const s = aiSettings()
  writeAi({ connection: id, keys: value ? { ...s.keys, [id]: safeStorage.encryptString(value).toString('base64') } : s.keys, models: { ...s.models, [id]: ai.model } })
  return aiInfo()
}
function forgetAi(id) {
  const s = aiSettings()
  delete s.keys[id]
  writeAi({ ...s, connection: s.connection === id ? '' : s.connection })
  return aiInfo()
}
async function aiStatus() {
  const list = CONNECTIONS.filter(c => c.kind === 'login')
  return Object.fromEntries(await Promise.all(list.map(async c => [c.id, await cli.status(c.tool)])))
}
const toolOf = id => { const c = connectionOf(id); if (!c?.tool) throw new Error('구독 연결이 아닙니다.'); return c.tool }

// 이름이 ‘길제비 매뉴얼’이던 때 만든 자료를 이어 쓴다. 옮기지 못하면 있던 자리에서 그대로 쓴다.
function dataFolder() {
  const documents = app.getPath('documents'), old = path.join(documents, '길제비 매뉴얼'), now = path.join(documents, '길눈이')
  if (!fs.existsSync(old)) return now
  if (!fs.existsSync(now)) try { fs.renameSync(old, now); return now } catch { return old }
  // 두 폴더가 다 있으면(다른 PC가 옛 버전으로 만든 경우) 겹치지 않는 매뉴얼을 옮긴다. 못 옮긴 것은 다음에 켤 때 다시 한다.
  try {
    for (const name of fs.readdirSync(old)) if (!fs.existsSync(path.join(now, name))) try { fs.renameSync(path.join(old, name), path.join(now, name)) } catch {}
    fs.rmdirSync(old)
  } catch {}
  return now
}

// ---- 기록 ----

function openBar(display) {
  const area = display.workArea, width = 420, height = 150
  bar = new BrowserWindow({
    width, height, x: area.x + area.width - width - 20, y: area.y + area.height - height - 20,
    frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
    focusable: false, show: false, title: '기록 중', webPreferences: web
  })
  guard(bar)
  bar.setAlwaysOnTop(true, 'screen-saver')
  bar.setContentProtection(true)   // 찍는 화면에 이 막대가 들어가지 않게 한다.
  bar.once('ready-to-show', () => { bar?.showInactive(); showState() })
  bar.on('closed', () => { bar = null })
  bar.loadFile('renderer/bar.html')
}
function showState(message = '') {
  if (!job || !bar) return
  const { recorder, keys, auto } = job
  bar.webContents.send('state', { count: recorder.steps.length, last: recorder.steps.length ? job.section.steps.at(-1)?.text : '', paused: recorder.state === 'paused', busy: !!job.stopping, message, keys, auto: auto && job.mode })
}
function persist() { job.manual = store.save(job.manual); job.section = job.manual.sections.find(s => s.id === job.section.id) }

// 누를 곳 위에 기록 막대가 있으면 맞은편 구석으로 비켜 준다.
function clearBar({ box }) {
  if (!bar) return
  const b = screen.dipToScreenRect(bar, bar.getBounds()), x = box.x + box.w / 2, y = box.y + box.h / 2
  if (x < b.x - 20 || x > b.x + b.width + 20 || y < b.y - 20 || y > b.y + b.height + 20) return
  const { workArea: a } = screen.getDisplayMatching(bar.getBounds()), now = bar.getBounds()
  bar.setPosition(now.x + now.width / 2 > a.x + a.width / 2 ? a.x + 20 : a.x + a.width - now.width - 20, now.y)
}
function startAuto({ goal, sample }) {
  const ai = makeAi(aiSettings().connection)
  const auto = job.auto = new Autopilot({
    recorder: job.recorder, goal, sample, before: clearBar, undo: undoStep, ask: (state, signal) => ai.next(state, signal),
    show: (mode, message) => { if (job?.auto !== auto) return; job.mode = { mode, message }; showState() }
  })
  auto.run().then(({ title }) => {
    if (job?.auto !== auto) return
    if (job.fresh && !job.section.title) job.section.title = title
    finishRecording('', `AI 사용량: 보낸 글 ${ai.usage.input.toLocaleString()}토큰, 받은 글 ${ai.usage.output.toLocaleString()}토큰`)
  }, error => { if (job?.auto === auto) finishRecording(error.message) })
}

function undoStep() {
  if (!job.recorder.undo()) return false
  job.section.steps.pop()
  persist()
  return true
}
async function startRecording({ id, hwnd, sectionId, auto }) {
  if (job) throw new Error('이미 기록하고 있습니다.')
  if (auto) {
    auto = { goal: String(auto.goal || '').trim().slice(0, 500), sample: String(auto.sample || '').trim().slice(0, 2000) }
    if (!auto.goal) throw new Error('무엇을 하는 방법인지 적어 주세요.')
    if (!hwnd) throw new Error('AI로 만들 때는 창을 하나 골라야 합니다.')
    if (!aiInfo().ready) throw new Error('먼저 AI를 연결하세요.')
  }
  const manual = store.read(id)
  let section = manual.sections.find(s => s.id === sectionId)
  const fresh = !section
  if (fresh) manual.sections.push(section = { id: newId(), title: '', steps: [] })
  const recorder = new Recorder(helper)
  job = { recorder, manual, section, fresh, keys: {} }
  if (quiet) globalThis.testRecorder = recorder
  recorder.on('step', step => {
    // 도중에 꺼져도 남도록 한 단계씩 바로 저장한다.
    job.auto?.describe(step)
    if (job.stopping && step.kind === 'screen') step.text = '이 화면이 나오면 끝났습니다.'
    job.section.steps.push(step)
    showState()
    persist()
  })
  recorder.on('problem', message => { showState(message); if (!recorder.child && !job?.stopping) finishRecording(message) })
  try {
    await recorder.start({ hwnd, dir: store.images(id), exclude: [process.pid], focus: !quiet })
  } catch (error) { job = null; throw error }
  for (const [name, action] of [['snap', () => recorder.snap()], ['finish', () => finishRecording()]]) {
    if (globalShortcut.register(KEYS[name], action)) job.keys[name] = KEYS[name].replace('Control', 'Ctrl')
  }
  const display = screen.getDisplayMatching(win.getBounds())
  if (!quiet) win.minimize()
  openBar(display)
  if (auto) startAuto(auto)
}
async function finishRecording(problem = '', note = '') {
  if (!job || job.stopping) return
  job.stopping = true
  job.auto?.stop()
  showState()
  for (const key of Object.values(KEYS)) globalShortcut.unregister(key)
  // 일시정지한 화면은 사용자가 남기고 싶지 않은 것이므로 완료 화면으로 찍지 않는다.
  // 오류로 끝났거나 저장을 누르지 않고 표시만 했을 때도 완료 화면이 아니다.
  if (!problem && job.recorder.steps.length && job.recorder.state === 'recording' && !job.auto?.marked) job.recorder.snap()
  await job.recorder.stop()
  if (job.fresh && !job.section.steps.length) job.manual.sections = job.manual.sections.filter(s => s.id !== job.section.id)
  // 도중에 저장하지 못한 단계가 있어도 여기서 한 번 더 남긴다.
  try { job.manual = store.save(job.manual) } catch (error) { problem = '기록한 단계를 저장하지 못했습니다. ' + error.message }
  const { manual, section } = job
  job = null
  bar?.destroy()
  if (!win) return
  win.webContents.send('recorded', { id: manual.id, sectionId: section.id, problem, note })
  if (quiet) return
  win.restore()
  win.focus()
}

ipcMain.on('bar', (event, action) => {
  if (!job || event.sender !== bar?.webContents) return
  const { recorder } = job
  if (action === 'finish') return finishRecording()
  if (['go', 'mark'].includes(action)) return job.auto?.reply(action)
  if (action === 'pause') { const on = recorder.state !== 'paused'; recorder.pause(on); job.auto?.pause(on) }
  if (action === 'snap') recorder.snap()
  if (action !== 'undo') return showState()
  try { undoStep(); showState() } catch (error) { showState('저장하지 못했습니다. ' + error.message) }
})

// ---- 내보내기 ----

const safeName = s => (s || '사용 매뉴얼').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || '사용 매뉴얼'

async function toPdf(html) {
  const file = path.join(app.getPath('temp'), `swallow-manual-${newId()}.html`)
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } })
  try {
    fs.writeFileSync(file, html)
    await page.loadFile(file)
    return await page.webContents.printToPDF({
      preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font-size:9px;color:#5a6a7d"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
    })
  } finally {
    page.destroy()
    if (fs.existsSync(file)) fs.unlinkSync(file)
  }
}
async function exportManual({ id, format, images }) {
  const manual = store.read(id)
  for (const s of manual.sections) for (const p of s.steps) if (!images[p.id]) throw new Error('일부 화면을 준비하지 못했습니다. 다시 시도하세요.')
  const name = safeName(manual.title)
  if (format === 'markdown') {
    const picked = await dialog.showOpenDialog(win, { title: '글과 사진을 저장할 폴더', properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('documents') })
    if (picked.canceled) return null
    let folder = path.join(picked.filePaths[0], name)
    for (let i = 2; fs.existsSync(folder); i++) folder = path.join(picked.filePaths[0], `${name} (${i})`)
    const { text, files } = buildMarkdown(manual, images)
    fs.mkdirSync(path.join(folder, 'images'), { recursive: true })
    for (const [file, bytes] of files) fs.writeFileSync(path.join(folder, file), bytes)
    const file = path.join(folder, `${name}.md`)
    fs.writeFileSync(file, text)
    return file
  }
  const label = { html: '웹 문서', pdf: 'PDF 문서', docx: 'Word 문서' }[format]
  if (!label) throw new Error('지원하지 않는 형식입니다.')
  const picked = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), `${name}.${format}`), filters: [{ name: label, extensions: [format] }] })
  if (picked.canceled) return null
  const data = format === 'html' ? buildHtml(manual, images) : format === 'pdf' ? await toPdf(buildHtml(manual, images, { flat: true })) : buildDocx(manual, images)
  fs.writeFileSync(picked.filePath, data)
  return picked.filePath
}

// ---- 화면과 주고받기 ----

const exported = new Set()
const handlers = {
  list: () => store.list(),
  open: id => store.open(id),
  create: info => store.create(info),
  save: manual => { if (job) throw new Error('기록 중에는 고칠 수 없습니다.'); return store.save(manual) },
  trash: async id => { if (job) throw new Error('기록 중에는 옮길 수 없습니다.'); await shell.trashItem(store.dir(id)) },
  image: (id, name) => fs.readFileSync(store.imagePath(id, name)),
  addImage: (id, bytes) => store.addImage(id, Buffer.from(bytes)),
  windows: async () => {
    const list = await openWindows(helper, [process.pid])
    const icons = new Map(await Promise.all([...new Set(list.map(w => w.path))].map(async file => [file, file ? await app.getFileIcon(file, { size: 'large' }).then(i => i.toDataURL(), () => '') : ''])))
    return list.map(({ path: file, ...w }) => ({ ...w, icon: icons.get(file) }))
  },
  // 미리보기는 몇 초 걸릴 수 있어 목록을 먼저 보여 준 뒤 채운다. 최소화한 창에는 미리보기가 없다.
  previews: async () => {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 300, height: 190 } })
    return sources.filter(s => !s.thumbnail.isEmpty()).map(s => [Number(s.id.split(':')[1]), s.thumbnail.toDataURL()])
  },
  record: options => startRecording(options),
  aiInfo: () => aiInfo(),
  aiSave: options => saveAi(options),
  aiForget: id => forgetAi(id),
  aiStatus: () => aiStatus(),
  aiModels: ({ id, key }) => makeAi(id, String(key || '').trim() || keyOf(id)).models(),
  aiLogin: id => cli.login(toolOf(id)),
  aiHelp: id => shell.openExternal(cli.TOOLS[toolOf(id)].help),
  export: options => exportManual(options).then(file => { if (file) exported.add(file); return file }),
  // 방금 내보낸 파일만 열 수 있다.
  show: (file, openIt) => { if (!exported.has(file)) return; if (openIt) shell.openPath(file); else shell.showItemInFolder(file) }
}
for (const [name, run] of Object.entries(handlers)) ipcMain.handle(name, async (event, ...args) => {
  if (event.sender !== win?.webContents) return { error: '허용되지 않은 요청입니다.' }
  try { return { value: await run(...args) } } catch (error) { return { error: error.message } }
})

app.whenReady().then(() => {
  if (!first) return
  store = new Store(process.env.SWALLOW_MANUAL_DATA || dataFolder())
  if (quiet) globalThis.testStore = store
  startUpdates({ repository: REPOSITORY, rendererFile: path.join(__dirname, 'renderer', 'index.html'), busy: () => !!job, enabled: !quiet })
  Menu.setApplicationMenu(null)
  createMain()
})
app.on('will-quit', () => { globalShortcut.unregisterAll(); cli.stopAll() })
app.on('window-all-closed', () => app.quit())
