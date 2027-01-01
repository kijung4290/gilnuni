'use strict'
// 최소화한 데스크톱 프로그램과 브라우저가 창 목록에 나오고, 고르면 올라와 기록되는지 본다. 마우스를 움직이지 않는다.
// 실행: NODE_PATH와 PLAYWRIGHT_BROWSERS_PATH로 Playwright 위치를 알려 주고 node tests/pick.cjs [포장된 실행 파일]
const { spawn, execFileSync } = require('node:child_process')
const readline = require('node:readline')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { _electron, chromium } = require('playwright')
const { fakeClaude } = require('./fake-claude')
const { openWindows } = require('../src/windows')
const root = path.join(__dirname, '..'), out = path.join(root, 'tmp', 'pick-' + Date.now())
fs.mkdirSync(out, { recursive: true })
const packed = process.argv[2], wait = ms => new Promise(r => setTimeout(r, ms))
const helper = packed ? path.join(path.dirname(packed), 'resources/helper/Recorder.exe') : path.join(root, 'helper/bin/Recorder.exe')
const NAME = '최소화한 업무 프로그램 (시험용)', WEB = '최소화한 웹앱 (시험용)'

const begin = Date.now(), say = m => console.log(((Date.now() - begin) / 1000).toFixed(1).padStart(5), m)

async function main() {
  const shell = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window.ps1'), '-X', '1270', '-Y', '560', '-Minimized', '-Title', NAME], { windowsHide: true })
  const ai = await fakeClaude(state => state.done.length ? { action: 'done', title: '저장하기' } : { action: 'click', n: state.items.find(i => i.name.startsWith('저장')).n, explain: '‘저장’ 버튼을 누르세요.', title: '저장하기' })
  const page1 = path.join(out, 'web.html'), profile = path.join(out, 'profile')
  fs.writeFileSync(page1, `<!DOCTYPE html><meta charset=utf-8><title>${WEB}</title><button>신규 등록</button>`)
  const q = s => `'${s.replace(/'/g, "''")}'`
  const web = Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Start-Process -PassThru -WindowStyle Minimized -FilePath ${q(chromium.executablePath())} -ArgumentList '--no-first-run', ${q(`--user-data-dir="${profile}"`)}, ${q(`"file:///${page1.replace(/\\/g, '/')}"`)}).Id`], { encoding: 'utf8' }))
  let app
  try {
    const at = JSON.parse(await new Promise((ok, no) => { readline.createInterface({ input: shell.stdout }).once('line', ok); shell.on('exit', () => no(new Error('시험용 창이 열리지 않았습니다.'))) }))
    const find = async title => (await openWindows(helper)).find(w => w.title.startsWith(title))
    for (let i = 0; i < 120 && !await find(WEB); i++) await wait(250)
    assert.ok(await find(WEB), '시험용 브라우저가 제때 열리지 않았습니다.')
    assert.deepEqual([(await find(NAME)).minimized, (await find(NAME)).browser], [true, false])
    assert.deepEqual([(await find(WEB)).minimized, (await find(WEB)).browser], [true, true])

    say('최소화한 창 두 개를 목록에서 찾음')
    app = await _electron.launch({ colorScheme: null, executablePath: packed || path.join(root, 'node_modules/electron/dist/electron.exe'), args: ['--disable-features=CalculateNativeWinOcclusion', ...packed ? [] : [root]], env: { ...process.env, SWALLOW_MANUAL_TEST: '1', SWALLOW_MANUAL_DATA: path.join(out, 'data'), SWALLOW_MANUAL_AI_URL: ai.url } })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    say('앱 열림')
    await page.click('#new')
    await page.fill('#title', '창 고르기')
    const tile = (box, name) => page.locator(`${box} button`, { hasText: name })
    const above = (box, name) => tile(box, name).evaluate(n => { while (n && n.tagName !== 'H3') n = n.previousElementSibling; return n.textContent })

    // 직접 기록: 최소화한 프로그램을 고르면 올라오고, 보이는 화면이 단계로 남는다.
    await page.click('#record')
    await tile('#windows', NAME).waitFor()
    assert.equal(await above('#windows', NAME), '데스크톱 프로그램')
    assert.equal(await above('#windows', WEB), '웹 브라우저')
    assert.match(await tile('#windows', NAME).textContent(), /최소화됨/)
    assert.equal(await tile('#windows', NAME).locator('.shot img').count(), 1)
    const titles = await page.locator('#windows button').allTextContents()
    assert.ok(!titles.some(t => t.includes('길눈이')), '길눈이 자신은 목록에 없어야 합니다.')
    // 사진에는 시험용 창만 남긴다. 사용 중인 창의 제목을 파일로 남기지 않는다.
    const only = box => page.evaluate(([box, names]) => { for (const b of document.querySelectorAll(box + ' button')) if (!names.some(n => b.textContent.includes(n))) b.remove() }, [box, [NAME, WEB]])
    await page.waitForFunction(() => document.querySelector('#windows .full'), null, { timeout: 12000 }).catch(() => say('미리보기 없음'))
    say('목록과 미리보기')
    await only('#windows')
    await page.locator('#pick').screenshot({ path: path.join(out, 'pick.png') })
    let opened = app.waitForEvent('window')
    await tile('#windows', NAME).click()
    let bar = await opened
    await bar.waitForLoadState()
    assert.equal((await find(NAME)).minimized, false)
    const items = await app.evaluate(() => globalThis.testRecorder.scan()), save = items.find(i => i.name.startsWith('저장'))
    assert.ok(save, '올라온 창의 버튼을 읽지 못했습니다: ' + items.map(i => i.name))
    await app.evaluate((_, c) => globalThis.testRecorder.send(c), { cmd: 'click', x: save.box.x + 20, y: save.box.y + 10 })
    await bar.getByText('1단계').waitFor()
    await bar.click('[data-do=finish]')
    await page.locator('#locked').waitFor({ state: 'hidden' })
    await page.waitForFunction(() => steps().length === 2)
    const [first] = await page.evaluate(() => steps())
    assert.equal(first.text, '‘저장’ 버튼을 누르세요.')
    assert.ok(first.w > 500 && first.h > 350, '올라온 창이 온전히 찍히지 않았습니다.')
    say('직접 기록 끝')

    // AI로 만들기에도 같은 목록이 나온다.
    execFileSync('powershell', ['-NoProfile', '-Command', `$w = Add-Type -PassThru -Name W -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'; [void]$w::ShowWindow([IntPtr]${at.hwnd}, 7)`])
    await page.click('#auto')
    await page.click('[data-link=claude-key]')
    await page.fill('#aiValue', 'test-key')
    await page.click('#aiUse')
    await tile('#aiWindows', NAME).waitFor()
    assert.equal(await above('#aiWindows', NAME), '데스크톱 프로그램')
    assert.match(await tile('#aiWindows', NAME).textContent(), /최소화됨/)
    await only('#aiWindows')
    await page.locator('#ai').screenshot({ path: path.join(out, 'ai.png') })
    assert.deepEqual(errors, [])
    console.log('통과', out)
  } finally {
    await app?.close()
    shell.kill()
    ai.close?.()
    try { execFileSync('taskkill', ['/T', '/F', '/PID', String(web)], { stdio: 'ignore' }) } catch {}
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
