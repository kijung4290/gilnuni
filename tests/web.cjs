'use strict'
// 브라우저 창에서, Apps Script처럼 다른 주소의 iframe 안에 있는 버튼도 알아보는지 확인한다. 마우스는 움직이지 않는다.
// 실행: NODE_PATH와 PLAYWRIGHT_BROWSERS_PATH로 Playwright 위치를 알려 주고 node tests/web.cjs
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { chromium } = require('playwright')
const { Recorder } = require('../src/recorder')
const dir = path.join(__dirname, '..', 'tmp', 'web')
fs.mkdirSync(dir, { recursive: true })
const inner = `<meta charset=utf-8><style>body{font:16px sans-serif;padding:20px}button,input,select,div{font:inherit;margin:6px;padding:8px}</style>
<button id=add><span>신규 등록</span></button><br><label>이름 <input id=name></label><br><select id=kind aria-label="이용 구분"><option>재가<option>방문</select><br><a id=more href="#">자세히 보기</a><br><div id=plain onclick="1">역할 없는 버튼</div>`
const outer = port => `<meta charset=utf-8><title>시험용 웹앱</title><body style="margin:0"><iframe sandbox="allow-scripts" src="http://127.0.0.1:${port}/inner" style="border:0;width:100vw;height:96vh"></iframe>`

async function main() {
  const serve = body => new Promise(ok => { const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(body()) }).listen(0, '127.0.0.1', () => ok(s)) })
  const a = await serve(() => inner), b = await serve(() => outer(a.address().port))
  const server = await chromium.launchServer({ headless: false, args: ['--window-position=40,240', '--window-size=1000,700'] })
  const browser = await chromium.connect(server.wsEndpoint())
  const recorder = new Recorder(path.join(__dirname, '..', 'helper', 'bin', 'Recorder.exe'), { SWALLOW_MANUAL_TEST: '1' })
  try {
    const page = await browser.newPage({ viewport: null })
    await page.goto(`http://localhost:${b.address().port}/`)
    const frame = page.frames()[1]
    const origin = await page.evaluate(() => ({ x: screenX + (outerWidth - innerWidth) / 2, y: screenY + outerHeight - innerHeight - (outerWidth - innerWidth) / 2, k: devicePixelRatio }))
    const at = await frame.evaluate(() => Object.fromEntries(['add', 'name', 'kind', 'more', 'plain'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [id, { x: r.x + r.width / 2, y: r.y + r.height / 2 }] })))
    let hwnd = 0, covered = false
    const mine = new Set()
    const raw = []
    const receive = recorder.receive.bind(recorder)
    recorder.receive = m => { if (m.type === 'step') raw.push(m); if (m.type === 'skipped') covered ||= mine.has(`${m.x},${m.y}`); receive(m) }
    // 다른 창에 가려지지 않게 초점은 그대로 두고 맨 위로만 올린다.
    // 반드시 시험용 창만 기록한다. 0(모든 창)으로 두면 사용자가 그동안 누른 다른 프로그램의 화면까지 찍힌다.
    hwnd = Number(execFileSync('powershell', ['-NoProfile', '-Command', `$h = (Get-Process -Id ${server.process().pid}).MainWindowHandle; $w = Add-Type -PassThru -Name W -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);'; [void]$w::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13); $h.ToInt64()`], { encoding: 'utf8' }))
    assert.ok(hwnd > 0, '시험용 창을 찾지 못했습니다.')
    await recorder.start({ hwnd, dir })
    const click = id => {
      const x = Math.round((origin.x + at[id].x) * origin.k), y = Math.round((origin.y + at[id].y) * origin.k)
      mine.add(`${x},${y}`)
      recorder.send({ cmd: 'click', x, y })
    }
    // 브라우저는 처음 물어볼 때 접근성 정보를 만들기 시작한다. 실제로는 마우스를 올려 둔 동안 준비된다.
    const cold = Date.now()
    click('add')
    await new Promise(r => setTimeout(r, 1500))
    for (const id of ['add', 'name', 'kind', 'more', 'plain']) { click(id); await new Promise(r => setTimeout(r, 620)) }
    const steps = await recorder.stop()
    if (covered) throw new Error('시험용 창이 다른 창에 가려졌습니다. 창을 치우고 다시 실행하세요.')
    console.log('화면을 찍는 데 걸린 시간(ms):', raw.map(m => m.grab).join(' '))
    console.log(raw.map(m => `${m.app}:${m.control}/${m.name}#${m.id} ${JSON.stringify(m.box)}`).join('\n'))
    console.log(steps.map(s => s.text).join('\n'), Date.now() - cold)
    assert.deepEqual(steps.slice(1).map(s => s.text), ['‘신규 등록’ 버튼을 누르세요.', '‘이름’ 칸에 내용을 입력하세요.', '‘이용 구분’ 목록을 열어 알맞은 항목을 고르세요.', '‘자세히 보기’ 링크를 누르세요.', '표시한 곳을 누르세요.'])
    console.log('통과', path.join(dir, steps[1].image))
  } finally { recorder.close(); await browser.close(); await server.close(); for (const s of [a, b]) { s.closeAllConnections(); s.close() } }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1) })
