'use strict'
// 앱을 켜서 새 매뉴얼 → 기록 → 편집 → 내보내기까지 끝까지 해 본다. 시험용 창만 기록하고 마우스는 움직이지 않는다.
// 실행: NODE_PATH와 PLAYWRIGHT_BROWSERS_PATH로 Playwright 위치를 알려 주고 node tests/app.cjs [포장된 실행 파일]
const { spawn } = require('node:child_process')
const readline = require('node:readline')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { _electron, chromium } = require('playwright')
const root = path.join(__dirname, '..')
const out = path.join(root, 'tmp', 'app-' + Date.now())
const data = path.join(out, 'data'), files = path.join(out, 'files')
for (const d of [data, files]) fs.mkdirSync(d, { recursive: true })
const begin = Date.now(), say = m => console.log(((Date.now() - begin) / 1000).toFixed(1).padStart(5), m)
const wait = ms => new Promise(r => setTimeout(r, ms))
const packed = process.argv.slice(2).find(a => !a.startsWith('--'))

async function main() {
  // 기록 막대가 뜨는 오른쪽 아래에 시험용 창을 두어, 막대가 사진에 찍히지 않는지도 함께 본다.
  const shell = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window.ps1'), '-X', '1270', '-Y', '690'], { windowsHide: true })
  let app, log
  try {
    const at = JSON.parse(await new Promise((ok, no) => { readline.createInterface({ input: shell.stdout }).once('line', ok); shell.on('exit', () => no(new Error('시험용 창이 열리지 않았습니다.'))) }))
    say('시험용 창 열림')
    app = await _electron.launch({ colorScheme: null, executablePath: packed || path.join(root, 'node_modules/electron/dist/electron.exe'), args: ['--disable-features=CalculateNativeWinOcclusion', ...packed ? [] : [root]], env: { ...process.env, SWALLOW_MANUAL_TEST: '1', SWALLOW_MANUAL_DATA: data } })
    const page = await app.firstWindow()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('dialog', d => d.accept())
    await page.getByText('아직 만든 매뉴얼이 없습니다.').waitFor()
    say('앱 열림')
    if (process.argv.includes('--dark')) await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' })
    await page.screenshot({ path: path.join(out, 'first.png') })
    await page.click('#new')
    await page.fill('#title', '이용자 관리 매뉴얼')
    await page.fill('#app', '시험용 프로그램')
    await page.fill('#intro', '처음 쓰는 직원을 위한 안내입니다.')
    await page.click('#record')
    const tile = page.locator('#windows button', { hasText: '이용자 관리 (시험용)' })
    await tile.waitFor()
    say('창 목록 ' + await page.locator('#windows button').count() + '개')
    const opened = app.waitForEvent('window')
    await tile.click()
    const bar = await opened
    await bar.waitForLoadState()
    say('기록 시작')
    await wait(500)
    page.setDefaultTimeout(12000)
    bar.setDefaultTimeout(8000)
    // 시험용 창이 다른 창에 가려져 건너뛴 것을 기록 누락과 구별한다.
    await app.evaluate(() => { const r = globalThis.testRecorder, receive = r.receive.bind(r); globalThis.testLog = []; r.receive = m => { globalThis.testLog.push(m.type === 'step' ? `${m.event} ${m.control} ${m.image}` : JSON.stringify(m)); receive(m) } })
    log = () => app.evaluate(() => globalThis.testLog)
    const click = (p, more = {}) => app.evaluate((_, c) => globalThis.testRecorder.send(c), { cmd: 'click', x: p.x, y: p.y, ...more })
    for (const key of ['name', 'kind', 'list', 'remove']) await click(at[key])
    await bar.getByText('4단계').waitFor()
    await bar.click('[data-do=undo]')
    await bar.getByText('3단계').waitFor()
    await bar.click('[data-do=pause]')
    await bar.getByText('일시정지', { exact: true }).waitFor()
    await click(at.agree)
    await bar.click('[data-do=pause]')
    await wait(150)
    await click(at.save)
    await bar.getByText('4단계').waitFor()
    await bar.screenshot({ path: path.join(out, 'bar.png') })
    say('끝내기 누름')
    await bar.click('[data-do=finish]')
    await page.locator('#outline .step').nth(5).waitFor()
    const said = await page.locator('#outline [data-step] span').allTextContents()
    assert.deepEqual(said, ['1. ‘이름’ 칸에 내용을 입력하세요.', '2. ‘이용 구분’ 목록을 열어 알맞은 항목을 고르세요.', '3. 목록에서 표시한 항목을 누르세요.', '4. ‘저장’ 버튼을 누르세요.', '5. 이 화면이 나오면 끝났습니다.'])

    say('기록 끝')
    // 이용자 목록을 가리고 같은 크기 화면에 모두 적용한다.
    await page.fill('#outline .section input', '신규 이용자 등록하기')
    await page.fill('#note', '저장하기 전에 이름을 확인하세요.')
    await page.click('[data-tool=mask]')
    await page.locator('#shot').evaluate(img => img.decode())
    const b = await page.locator('#shot').boundingBox(), size = await page.evaluate(() => { const p = step(); return { w: p.w, h: p.h } })
    const point = (x, y) => [b.x + x / size.w * b.width, b.y + y / size.h * b.height]
    const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up() }
    await drag(point(330, 50), point(592, 244))
    assert.equal(await page.locator('#marks .mask').count(), 1)
    await page.click('#maskAll')
    await page.screenshot({ path: path.join(out, 'editor.png') })
    assert.deepEqual(await page.evaluate(() => steps().map(p => p.masks.length)), [1, 1, 1, 1, 1])
    await page.click('#undo')
    assert.deepEqual(await page.evaluate(() => steps().map(p => p.masks.length)), [1, 0, 0, 0, 0])
    await page.click('#maskAll')

    // 두 작업으로 나누고, 순서를 바꿨다가 되돌린다.
    await page.locator('#outline [data-step]').nth(3).click()
    await page.getByText('여기서 작업 나누기').click()
    await page.locator('#outline .section input').nth(1).fill('저장하고 확인하기')
    assert.deepEqual(await page.evaluate(() => manual.sections.map(s => s.steps.length)), [3, 2])
    await page.getByText('위로', { exact: true }).click()
    assert.deepEqual(await page.evaluate(() => manual.sections.map(s => s.steps.length)), [4, 1])
    await page.click('#undo')

    // 넓은 화면을 붙여 넣고 표시 위치를 그린 뒤 확대해서 보여 준다.
    const paste = () => page.evaluate(async () => {
      const c = new OffscreenCanvas(1920, 1080), g = c.getContext('2d')
      g.fillStyle = '#eef1f5'; g.fillRect(0, 0, 1920, 1080); g.fillStyle = '#334'; g.font = '16px sans-serif'
      for (let y = 40; y < 1080; y += 40) for (let x = 20; x < 1900; x += 200) g.fillText('항목 ' + x + '-' + y, x, y)
      g.fillStyle = '#2a7'; g.fillRect(1600, 900, 120, 40); g.fillStyle = '#fff'; g.fillText('보고서 만들기', 1612, 925)
      await addPicture(await c.convertToBlob())
    })
    await paste()
    assert.equal(await page.evaluate(() => steps().length), 6)
    await page.click('[data-tool=box]')
    await page.waitForFunction(() => document.querySelector('#shot').naturalWidth === 1920)
    const wide = await page.locator('#shot').boundingBox(), spot = (x, y) => [wide.x + x / 1920 * wide.width, wide.y + y / 1080 * wide.height]
    await page.evaluate(() => { document.querySelector('#toast').hidden = true })
    await drag(spot(1600, 900), spot(1720, 940))
    await page.fill('#text', '‘보고서 만들기’ 버튼을 누르세요.')
    await page.click('#view')
    assert.equal(await page.evaluate(() => step().view), 'zoom')
    await page.screenshot({ path: path.join(out, 'zoom.png') })
    // 한 장 더 붙여 넣었다가 지운다.
    await paste()
    await page.locator('#outline').getByText('삭제', { exact: true }).click()
    assert.equal(await page.evaluate(() => steps().length), 6)

    say('편집 끝')
    // 이어서 기록: 새로고침해도 넣을 곳이 유지되고, 기록 중에는 고칠 수 없고, 일시정지한 채 끝내면 화면을 더 찍지 않는다.
    const target = await page.evaluate(() => manual.sections[0].id)
    await page.click('#record')
    await page.selectOption('#where', target)
    await page.click('#refresh')
    await tile.waitFor()
    assert.equal(await page.inputValue('#where'), target)
    const again = app.waitForEvent('window')
    await tile.click()
    const second = await again
    await second.waitForLoadState()
    await page.locator('#locked').waitFor()
    assert.deepEqual(await page.evaluate(async () => [document.querySelector('#editor').inert, await api.save(manual).catch(e => e.message), await api.trash(manual.id).catch(e => e.message)]), [true, '기록 중에는 고칠 수 없습니다.', '기록 중에는 옮길 수 없습니다.'])
    await wait(400)
    await click(at.agree)
    await second.getByText('1단계').waitFor()
    await second.click('[data-do=pause]')
    await second.getByText('일시정지', { exact: true }).waitFor()
    await second.click('[data-do=finish]')
    await page.locator('#locked').waitFor({ state: 'hidden' })
    await page.waitForFunction(() => steps().length === 7)
    assert.deepEqual(await page.evaluate(() => [manual.sections.length, manual.sections[0].steps.at(-1).text]), [2, '‘개인정보 동의’ 항목을 선택하세요.'])
    await page.locator('#outline [data-step]').nth(3).click()
    await page.locator('#outline').getByText('삭제', { exact: true }).click()

    // 엑셀처럼 글과 그림이 함께 복사된 것은 글 칸에서 단계를 만들지 않는다.
    await page.locator('#text').evaluate(node => { const d = new DataTransfer(); d.items.add(new File(['x'], 'a.png', { type: 'image/png' })); d.setData('text/plain', '글'); node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })
    // 저장에 실패하면 고친 내용을 버리고 목록으로 나가지 않는다.
    await app.evaluate(() => { const s = globalThis.testStore; s.save = () => { throw new Error('잠김') } })
    await page.fill('#app', '고친 이름')
    await page.click('#back')
    await page.waitForFunction(() => document.querySelector('#toast span').textContent.includes('저장하지 못해'))
    assert.ok(await page.locator('#editor').isVisible())
    await app.evaluate(() => { delete globalThis.testStore.save })
    await page.fill('#app', '시험용 프로그램')
    assert.equal(await page.evaluate(() => steps().length), 6)
    say('이어서 기록·저장 실패 확인')

    for (const format of ['html', 'pdf', 'docx', 'markdown']) {
      const file = path.join(files, `매뉴얼.${format}`)
      await app.evaluate(({ dialog }, { file, files }) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [files] }) }, { file, files })
      await page.click('#export')
      if (format === 'html') await page.screenshot({ path: path.join(out, 'export.png') })
      await page.click(`[data-format=${format}]`)
      await page.waitForFunction(end => document.querySelector('#toast span').textContent.endsWith(end), format === 'markdown' ? '.md' : '.' + format)
    }
    await page.click('#back')
    await page.getByText('작업 2개 · 6단계').waitFor()
    await page.screenshot({ path: path.join(out, 'home.png') })
    assert.deepEqual(errors, [])
    await app.close()
    app = null
    say('내보내기 끝')
    await check(files)
    console.log('통과', out)
  } catch (error) {
    if (app && log) console.error(await log().catch(() => ''))
    throw error
  } finally { await app?.close(); shell.kill() }
}

// 완성된 웹 문서를 브라우저로 열어 ‘따라 하기’를 끝까지 눌러 본다.
async function check(folder) {
  assert.equal(fs.readFileSync(path.join(folder, '매뉴얼.pdf')).subarray(0, 5).toString(), '%PDF-')
  assert.equal(fs.readdirSync(path.join(folder, '이용자 관리 매뉴얼', 'images')).length, 6)
  const browser = await chromium.launch({ channel: 'chromium' })
  try {
    for (const [name, viewport] of [['pc', { width: 1280, height: 800 }], ['phone', { width: 390, height: 780 }]]) {
      const page = await browser.newPage({ viewport })
      page.setDefaultTimeout(8000)
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
      await page.goto('file:///' + path.join(folder, '매뉴얼.html').replace(/\\/g, '/'))
      await page.screenshot({ path: path.join(out, `doc-${name}.png`), fullPage: true })
      // 가린 곳의 원래 그림이 파일에 남지 않았는지 사진 자체를 확인한다.
      const colors = await page.locator('.shot img').first().evaluate(async img => { await img.decode(); const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(336, 56, 250, 180).data; let low = 255, high = 0; for (let i = 0; i < d.length; i += 4) { low = Math.min(low, d[i]); high = Math.max(high, d[i]) } return high - low })
      assert.ok(colors < 6, '가린 곳에 그림이 남아 있습니다.')
      await page.locator('[data-practice]').first().click()
      await page.locator('.stage').click({ position: { x: 5, y: 5 } })
      assert.match(await page.locator('.state').textContent(), /다른 곳을 눌렀어요/)
      await page.screenshot({ path: path.join(out, `practice-${name}.png`) })
      for (let i = 0; i < 3; i++) await page.locator('.hot').click()
      await page.getByText('끝까지 해 보셨어요.').waitFor()
      await page.locator('[data-go=close]').click()
      await page.locator('[data-practice]').nth(1).click()
      await page.keyboard.press('Enter')
      await page.getByText('‘보고서 만들기’ 버튼을 누르세요.').last().waitFor()
      await page.screenshot({ path: path.join(out, `practice-wide-${name}.png`) })
      await page.locator('.hot').click()
      await page.locator('[data-go=next]').click()
      await page.getByText('끝까지 해 보셨어요.').waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '화면이 옆으로 넘칩니다.')
      assert.deepEqual(errors, [])
      say('따라 하기 끝 ' + name)
      await page.close()
    }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
