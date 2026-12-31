'use strict'
const { app, BrowserWindow, ipcMain, dialog, shell, desktopCapturer, globalShortcut, screen, Menu, nativeTheme } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Store, newId } = require('./src/store')
const { Recorder } = require('./src/recorder')
const { buildHtml } = require('./src/html')
const { buildDocx } = require('./src/docx')
const { buildMarkdown } = require('./src/markdown')
const { startUpdates } = require('./src/updater')

const REPOSITORY = 'kijung4290/swallow-manual'
const KEYS = { snap: 'Control+Shift+F9', finish: 'Control+Shift+F10' }
const web = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
const helper = app.isPackaged ? path.join(process.resourcesPath, 'helper', 'Recorder.exe') : path.join(__dirname, 'helper', 'bin', 'Recorder.exe')
const quiet = process.env.SWALLOW_MANUAL_TEST === '1'   // 시험 중에는 사용 중인 창의 초점을 빼앗지 않는다.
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
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 900, minHeight: 600, title: '길제비 매뉴얼', show: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#1B1F27' : '#ECEEF2', webPreferences: web })
  guard(win)
  win.once('ready-to-show', () => quiet ? win.showInactive() : win.show())
  win.on('closed', () => { win = null; job?.recorder.close(); bar?.destroy(); app.quit() })
  win.loadFile('renderer/index.html')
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
  const { recorder, keys } = job
  bar.webContents.send('state', { count: recorder.steps.length, last: recorder.steps.at(-1)?.text || '', paused: recorder.state === 'paused', busy: !!job.stopping, message, keys })
}
function persist() { job.manual = store.save(job.manual); job.section = job.manual.sections.find(s => s.id === job.section.id) }

async function startRecording({ id, hwnd, sectionId }) {
  if (job) throw new Error('이미 기록하고 있습니다.')
  const manual = store.read(id)
  let section = manual.sections.find(s => s.id === sectionId)
  const fresh = !section
  if (fresh) manual.sections.push(section = { id: newId(), title: '', steps: [] })
  const recorder = new Recorder(helper)
  job = { recorder, manual, section, fresh, keys: {} }
  if (quiet) globalThis.testRecorder = recorder
  recorder.on('step', step => {
    // 도중에 꺼져도 남도록 한 단계씩 바로 저장한다.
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
}
async function finishRecording(problem = '') {
  if (!job || job.stopping) return
  job.stopping = true
  showState()
  for (const key of Object.values(KEYS)) globalShortcut.unregister(key)
  // 일시정지한 화면은 사용자가 남기고 싶지 않은 것이므로 완료 화면으로 찍지 않는다.
  if (job.recorder.steps.length && job.recorder.state === 'recording') job.recorder.snap()
  await job.recorder.stop()
  if (job.fresh && !job.section.steps.length) job.manual.sections = job.manual.sections.filter(s => s.id !== job.section.id)
  // 도중에 저장하지 못한 단계가 있어도 여기서 한 번 더 남긴다.
  try { job.manual = store.save(job.manual) } catch (error) { problem = '기록한 단계를 저장하지 못했습니다. ' + error.message }
  const { manual, section } = job
  job = null
  bar?.destroy()
  if (!win) return
  win.webContents.send('recorded', { id: manual.id, sectionId: section.id, problem })
  if (quiet) return
  win.restore()
  win.focus()
}

ipcMain.on('bar', (event, action) => {
  if (!job || event.sender !== bar?.webContents) return
  const { recorder } = job
  if (action === 'finish') return finishRecording()
  if (action === 'pause') recorder.pause(recorder.state !== 'paused')
  if (action === 'snap') recorder.snap()
  if (action !== 'undo' || !recorder.undo()) return showState()
  job.section.steps.pop()
  try { persist(); showState() } catch (error) { showState('저장하지 못했습니다. ' + error.message) }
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
    const own = BrowserWindow.getAllWindows().map(w => w.getMediaSourceId().split(':')[1])
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 300, height: 190 } })
    return sources.filter(s => !own.includes(s.id.split(':')[1])).map(s => ({ hwnd: Number(s.id.split(':')[1]), name: s.name, thumbnail: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }))
  },
  record: options => startRecording(options),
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
  store = new Store(process.env.SWALLOW_MANUAL_DATA || path.join(app.getPath('documents'), '길제비 매뉴얼'))
  if (quiet) globalThis.testStore = store
  startUpdates({ repository: REPOSITORY, rendererFile: path.join(__dirname, 'renderer', 'index.html'), busy: () => !!job, enabled: !quiet })
  Menu.setApplicationMenu(null)
  createMain()
})
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => app.quit())
