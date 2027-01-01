'use strict'
// ‘AI로 만들기’를 가짜 Claude와 함께 끝까지 돌린다. 실제 마우스와 키보드가 시험용 창을 조작하므로 PC를 쓰지 않을 때만 돌린다.
// 실행: NODE_PATH와 PLAYWRIGHT_BROWSERS_PATH로 Playwright 위치를 알려 주고 node tests/auto.cjs [포장된 실행 파일] [--minimized]
const { spawn, execFileSync } = require('node:child_process')
const readline = require('node:readline')
const http = require('node:http')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { _electron, chromium } = require('playwright')
const { fakeClaude } = require('./fake-claude')
const root = path.join(__dirname, '..'), out = path.join(root, 'tmp', 'auto-' + Date.now())
fs.mkdirSync(out, { recursive: true })
const packed = process.argv.slice(2).find(a => !a.startsWith('--'))
// --live=claude-login처럼 쓰면 가짜 서버 대신 이 PC에 로그인된 진짜 AI로 돌린다. 구독 한도를 쓴다.
const live = (process.argv.find(a => a.startsWith('--live=')) || '').slice(7), connection = live || 'claude-key'
const minimized = process.argv.includes('--minimized')     // 시연할 창을 최소화해 둔 채로 고른다.
const begin = Date.now(), say = m => console.log(((Date.now() - begin) / 1000).toFixed(1).padStart(5), m)

const inner = `<!DOCTYPE html><meta charset=utf-8><style>body{font:16px sans-serif;padding:18px}button,input,select{font:inherit;margin:6px;padding:7px}td{border:1px solid #ccc;padding:6px}</style>
<button id=add onclick="add.hidden=true;f.hidden=false">신규 등록</button>
<div id=f hidden><label>이름 <input id=name></label><br><label>이용 구분 <select id=kind><option>선택<option>재가<option>방문</select></label><br>
<div style="height:900px;background:linear-gradient(#fff,#eef)">긴 화면</div>
<label><input type=checkbox id=agree>개인정보 동의</label><br><button onclick="done.textContent=[document.getElementById('name').value,kind.value,agree.checked].join('/');f.hidden=true;end.hidden=false">저장</button></div>
<div id=end hidden><b id=done></b> <button>목록 보기</button></div>
<table><tr><td tabindex=0 role=gridcell>김철수 010-1234-5678</td></tr></table>
<table border=1><tr><th>이름</th><th>처리</th></tr><tr><td><a href="#">박영희</a></td><td><button>상세</button></td></tr></table><ul><li><a href="#">공지사항</a></li><li><a href="#">이순신</a></li></ul>`
const serve = body => new Promise(ok => { const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(body) }).listen(0, '127.0.0.1', () => ok(s)) })

// 이름으로 항목을 찾아 정해진 순서대로 시키는 가짜 두뇌
const brain = state => {
  const find = (name, kind) => state.items.find(i => i.name === name && (!kind || i.kind === kind))
  const did = word => state.done.some(d => d.includes(word)), title = '신규 이용자 등록하기'
  if (find('신규 등록')) return { action: 'click', n: find('신규 등록').n, explain: '‘신규 등록’ 버튼을 누르세요.', title }
  if (find('이름', '입력칸') && !did('‘이름’')) return { action: 'type', n: find('이름').n, value: '홍길동', explain: '‘이름’ 칸에 이용자의 이름을 입력하세요.', title }
  if (find('방문', '선택 항목')) return { action: 'click', n: find('방문').n, explain: '‘방문’을 고르세요.', title }
  if (find('이용 구분') && !did('이용 구분')) return { action: 'click', n: find('이용 구분').n, explain: '‘이용 구분’ 목록을 여세요.', title }
  if (find('개인정보 동의') && !did('동의')) return { action: 'click', n: find('개인정보 동의').n, explain: '‘개인정보 동의’를 선택하세요.', title }
  if (find('저장') && !did('저장')) return { action: 'click', n: find('저장').n, explain: '‘저장’ 버튼을 누르세요.', title }
  return { action: 'done', title }
}
const expected = ['‘이름’ 칸에 이용자의 이름을 입력하세요.', '‘이용 구분’ 목록을 여세요.', '‘방문’을 고르세요.', '‘개인정보 동의’를 선택하세요.', '‘저장’ 버튼을 누르세요.']

async function main() {
  const ai = await fakeClaude(brain), page1 = await serve(inner), page2 = await serve(`<!DOCTYPE html><meta charset=utf-8><title>시험용 웹앱</title><body style="margin:0"><iframe src="http://127.0.0.1:${page1.address().port}/" style="border:0;width:100vw;height:96vh"></iframe>`)
  const server = await chromium.launchServer({ headless: false, args: ['--window-position=60,120', '--window-size=900,640'] })
  const shell = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window.ps1'), '-X', '1100', '-Y', '120', '-Active'], { windowsHide: true })
  let app
  try {
    const at = JSON.parse(await new Promise((ok, no) => { readline.createInterface({ input: shell.stdout }).once('line', ok); shell.on('exit', () => no(new Error('시험용 창이 열리지 않았습니다.'))) }))
    const browser = await chromium.connect(server.wsEndpoint())
    const web = await browser.newPage({ viewport: null })
    await web.goto(`http://localhost:${page2.address().port}/`)
    execFileSync('powershell', ['-NoProfile', '-Command', `$h = (Get-Process -Id ${server.process().pid}).MainWindowHandle; $w = Add-Type -PassThru -Name W -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);'; [void]$w::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13)`])
    app = await _electron.launch({ colorScheme: null, executablePath: packed || path.join(root, 'node_modules/electron/dist/electron.exe'), args: ['--disable-features=CalculateNativeWinOcclusion', ...packed ? [] : [root]], env: { ...process.env, SWALLOW_MANUAL_TEST: '1', SWALLOW_MANUAL_DATA: path.join(out, 'data'), SWALLOW_MANUAL_AI_URL: live ? '' : ai.url } })
    say('앱 켜는 중')
    const page = await app.firstWindow()
    say('앱 열림')
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.click('#new')
    await page.fill('#title', 'AI 시연')
    await page.click('#auto')
    await page.click(`[data-link=${connection}]`)
    if (connection.endsWith('key')) await page.fill('#aiValue', 'test-key')
    await page.locator('#aiUse').click()
    await page.locator('#goal').waitFor()
    say('준비 끝')

    const lower = handle => minimized && execFileSync('powershell', ['-NoProfile', '-Command', `$w = Add-Type -PassThru -Name W -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'; [void]$w::ShowWindow([IntPtr](${handle}), 7)`])
    const make = async (window, answer) => {
      if (!await page.locator('#ai').isVisible()) await page.click('#auto')
      await page.fill('#goal', '신규 이용자를 등록하는 방법')
      if (live) await page.fill('#sample', '이름 홍길동, 이용 구분 방문, 개인정보 동의함')
      const tile = page.locator('#aiWindows button', { hasText: window })
      await page.click('#aiRefresh')      // 창을 내린 뒤의 목록으로 다시 채운다.
      await page.waitForFunction(([name, low]) => [...document.querySelectorAll('#aiWindows button')].some(b => b.textContent.includes(name) && b.textContent.includes('최소화됨') === low), [window, minimized])
      const opened = app.waitForEvent('window')
      await tile.click()
      const bar = await opened
      bar.setDefaultTimeout(live ? 300000 : 45000)
      // 실패했을 때 누르기와 입력이 왜 되지 않았는지 알 수 있게 도우미의 답을 남긴다.
      await app.evaluate(() => { const r = globalThis.testRecorder, receive = r.receive.bind(r); globalThis.testLog = []; r.receive = m => { if (m.type === 'reply' && !m.items) globalThis.testLog.push(m.error || m.result); receive(m) } })
      const seen = []
      // 묻는 버튼마다 답한다. ‘신규 등록’은 화면만 여는 버튼이지만 이름 때문에 묻는다.
      for (;;) {
        await Promise.race([bar.locator('#ask').waitFor(), bar.waitForEvent('close')])
        if (bar.isClosed()) break
        const text = await bar.locator('#last').textContent()
        seen.push(text)
        if (live) say('묻는 말: ' + text)
        if (live && !/누르려고/.test(text)) { await bar.click('#ask [data-do=finish]'); break }     // 도움을 청하면 거기까지로 끝낸다.
        if (text.includes('저장’')) { await bar.screenshot({ path: path.join(out, 'bar.png') }).catch(() => {}); await bar.click(`[data-do=${answer}]`); break }
        if (!live) assert.ok(text.includes('신규 등록'), text)
        await bar.click('[data-do=go]')
        await bar.locator('#ask').waitFor({ state: 'hidden' })
      }
      await page.locator('#locked').waitFor({ state: 'hidden', timeout: live ? 300000 : 45000 })
      return seen
    }

    // 1. 브라우저의 iframe 안 웹앱: 저장까지 실제로 누른다.
    lower(`(Get-Process -Id ${server.process().pid}).MainWindowHandle`)
    await make('시험용 웹앱', 'go')
    say('웹앱 시연 끝')
    const state = () => page.evaluate(() => manual.sections.map(s => ({ title: s.title, steps: s.steps.map(p => p.text) })))
    console.log(JSON.stringify(await state()))
    assert.equal(await web.frames()[1].locator('#done').textContent(), '홍길동/방문/true')
    if (!live) assert.deepEqual(await state(), [{ title: '신규 이용자 등록하기', steps: ['‘신규 등록’ 버튼을 누르세요.', ...expected, '이 화면이 나오면 끝났습니다.'] }])

    // 2. 데스크톱 창: 저장은 누르지 않고 표시만 한다.
    lower(at.hwnd)
    await make('이용자 관리 (시험용)', 'mark')
    say('데스크톱 시연 끝')
    const second = (await state())[1]
    console.log(JSON.stringify(second))
    if (live) assert.ok(second.steps.length >= 4, '단계가 모자랍니다.')
    else assert.deepEqual(second.steps, expected)
    const titles = execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-Process -Id ${shell.pid}).MainWindowTitle`], { encoding: 'utf8' })
    assert.ok(!titles.includes('저장됨'), '누르지 말아야 할 저장을 눌렀습니다.')
    await page.screenshot({ path: path.join(out, 'editor.png') })

    if (live) { assert.deepEqual(errors, []); say(`통과 (${live}) ${out}`); await browser.close(); return }
    // 밖으로 나간 글에 목록의 이름·전화번호나 그림이 없어야 한다.
    const sent = ai.requests.map(r => r.input).join('\n')
    fs.writeFileSync(path.join(out, 'sent.txt'), sent)
    assert.match(sent, /공지사항/)
    assert.match(sent, /상세/)
    assert.ok(!/김철수|박영희|이순신|010-1234|image/.test(sent), '보내지 말아야 할 내용이 있습니다.')
    // 같은 화면을 두 번 물었다면 누르기에 실패했다는 뜻이다.
    const again = ai.requests.map(r => JSON.parse(r.input)).filter((s, i, all) => i && s.done.length && s.done.length === all[i - 1].done.length)
    assert.deepEqual(again, [], '누르지 못하고 다시 물은 차례가 있습니다.')
    assert.deepEqual(errors, [])
    say(`통과 (AI에 ${ai.requests.length}번 물음) ${out}`)
    await browser.close()
  } catch (error) {
    console.error('도우미의 답:', await app?.evaluate(() => globalThis.testLog).catch(() => ''))
    fs.writeFileSync(path.join(out, 'sent.txt'), ai.requests.map(r => r.input).join('\n'))
    throw error
  } finally { await app?.close().catch(() => {}); shell.kill(); await server.close(); ai.close(); for (const s of [page1, page2]) { s.closeAllConnections(); s.close() } }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1) })
