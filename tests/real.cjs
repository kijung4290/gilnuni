'use strict'
// 실제 마우스로 눌러, 메뉴가 닫히기 전 화면이 찍히는지와 끊긴 감지가 되살아나는지 확인한다.
// 커서가 움직이므로 PC를 쓰지 않을 때만 돌린다. 시험용 창이 아닌 곳은 누르지 않는다.
const { spawn } = require('node:child_process')
const readline = require('node:readline')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Recorder } = require('../src/recorder')
const dir = path.join(__dirname, '..', 'tmp', 'real')
fs.mkdirSync(dir, { recursive: true })
const wait = ms => new Promise(r => setTimeout(r, ms))
function run(file, ...args) {
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, file), ...args], { windowsHide: true })
  const lines = readline.createInterface({ input: child.stdout })
  child.next = () => new Promise((ok, no) => { lines.once('line', ok); child.once('exit', () => no(new Error(file + '이 끝났습니다.'))) })
  child.setMaxListeners(50)
  return child
}
async function main() {
  const shell = run('window.ps1', '-Front')
  let mouse
  const recorder = new Recorder(path.join(__dirname, '..', 'helper', 'bin', 'Recorder.exe'), { SWALLOW_MANUAL_TEST: '1' })
  try {
    const at = JSON.parse(await shell.next())
    mouse = run('mouse.ps1', '-Owner', String(at.pid))
    await mouse.next()
    await wait(500)
    const act = async line => { const done = mouse.next(); mouse.stdin.write(line + '\n'); assert.equal(await done, 'ok', '시험용 창이 가려졌거나 마우스가 움직였거나, 관리자 권한 프로그램이 앞에 있어 누르지 않았습니다.') }
    let hooked = 0
    const receive = recorder.receive.bind(recorder)
    recorder.receive = m => { if (m.type === 'rehooked') hooked++; receive(m) }
    await recorder.start({ hwnd: at.hwnd, dir })
    await act(`left ${at.name.x} ${at.name.y}`)
    await wait(700)
    await act(`right ${at.list.x + 40} ${at.list.y}`)
    await wait(700)
    await act(`left ${at.list.x + 80} ${at.list.y + 14}`)       // 펼쳐진 메뉴의 첫 항목. 누르면 메뉴가 사라진다.
    await wait(700)
    recorder.send({ cmd: 'unhook' })
    await wait(1300)
    await act('nudge')
    assert.equal(hooked, 1, `감지를 다시 건 횟수: ${hooked}`)     // 되살아난 뒤에는 다시 걸 일이 없어야 한다.
    await act(`left ${at.save.x} ${at.save.y}`)
    await wait(1200)
    // AI 시연 도중 일시정지하면 이미 움직이던 커서도 누르지 않고, 쓰던 글자도 멈춘다.
    const items = await recorder.scan(), agree = items.find(i => i.name === '개인정보 동의'), name = items.find(i => i.control === 'Edit' && i.name === '이름')
    assert.equal(agree.on, false)
    const going = recorder.act(agree.n)
    await wait(180)
    recorder.pause(true)
    assert.equal(await going, 'stopped')
    recorder.pause(false)
    assert.equal((await recorder.scan()).find(i => i.name === '개인정보 동의').on, false)
    // 다른 칸에 초점이 있으면 쓰지 않는다.
    assert.equal(await recorder.type(items.find(i => i.name === '비밀번호').n, 'x', false), 'gone')
    assert.equal(name.filled, false)
    // 고른 창과 관계없는 창의 항목은 목록에 없어야 한다.
    assert.ok(!items.some(i => /작업 표시줄|시작$|휴지통/.test(i.name)))
    const steps = await recorder.stop()
    for (const s of steps) console.log(s.text, JSON.stringify(s.box), s.image)
    assert.deepEqual(steps.map(s => s.text), ['‘이름’ 칸에 내용을 입력하세요.', '목록에서 표시한 항목을 마우스 오른쪽 버튼으로 누르세요.', '‘상세 보기’ 메뉴를 누르세요.', '‘저장’ 버튼을 누르세요.'])
    console.log('통과')
  } finally {
    recorder.close()
    if (mouse) { mouse.stdin.end(); await Promise.race([new Promise(r => mouse.once('exit', r)), wait(3000)]) }
    shell.kill()
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1) })
