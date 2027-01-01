'use strict'
// 도우미를 실제로 켜서 시험용 창의 항목을 알아보는지 확인한다. 마우스는 움직이지 않는다.
const { spawn, execFileSync } = require('node:child_process')
const readline = require('node:readline')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Recorder } = require('../src/recorder')
const dir = path.join(__dirname, '..', 'tmp', 'helper')
fs.mkdirSync(dir, { recursive: true })

async function main() {
  const shell = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window.ps1'), '-Title', '도우미 확인 (시험용)'], { windowsHide: true })
  const recorder = new Recorder(path.join(__dirname, '..', 'helper', 'bin', 'Recorder.exe'), { SWALLOW_MANUAL_TEST: '1' })
  try {
    const at = JSON.parse(await new Promise((ok, no) => { readline.createInterface({ input: shell.stdout }).once('line', ok); shell.on('exit', () => no(new Error('시험용 창이 열리지 않았습니다.'))) }))
    await new Promise(r => setTimeout(r, 400))
    const problems = [], raw = []
    recorder.on('problem', m => problems.push(m))
    const receive = recorder.receive.bind(recorder)
    let answer
    recorder.receive = m => { if (m.type === 'elevated') return answer(m.value); if (m.type === 'step') raw.push(m); receive(m) }
    await recorder.start({ hwnd: at.hwnd, dir })
    const click = (p, more = {}) => recorder.send({ cmd: 'click', x: p.x, y: p.y, ...more })
    for (const key of ['name', 'password', 'agree', 'kind', 'list', 'save', 'remove', 'blank', 'title']) click(at[key])
    await new Promise(r => setTimeout(r, 700))
    click(at.list); click(at.list)                                  // 두 번 누르기
    await new Promise(r => setTimeout(r, 700))
    click(at.save, { button: 'right' })
    click(at.blank, { toX: at.blank.x + 80, toY: at.blank.y })      // 빈 곳 끌기: 버린다
    click({ x: 5, y: 5 })                                           // 다른 프로그램: 기록하지 않는다
    recorder.pause(true); click(at.save); recorder.pause(false)
    click(at.scroll)                                                // 스크롤 막대의 화살표: 버린다
    click(at.zoom)
    recorder.snap()
    // 관리자 권한 구별: 이 검사는 아니고, Windows 로그인 프로세스는 맞다.
    const ask = pid => new Promise(ok => { answer = ok; recorder.send({ cmd: 'elevated', pid }) })
    const system = Number(execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process winlogon | Select-Object -First 1).Id'], { encoding: 'utf8' }))
    assert.deepEqual([await ask(process.pid), await ask(system)], [false, true])
    const steps = await recorder.stop()
    for (const s of steps) console.log(s.kind.padEnd(7), s.text, JSON.stringify(s.box), s.note ? '[주의]' : '')
    console.log(raw.map(m => `${m.control}/${m.name}@${m.point ? m.point.x + ',' + m.point.y : ''}`).join(' | '))
    console.log('화면을 찍는 데 걸린 시간(ms):', raw.filter(m => m.point).map(m => m.grab).join(' '))
    assert.deepEqual(problems, [])
    assert.deepEqual(steps.map(s => s.text), [
      '‘이름’ 칸에 내용을 입력하세요.', '비밀번호를 입력하세요.', '‘개인정보 동의’ 항목을 선택하세요.', '‘이용 구분’ 목록을 열어 알맞은 항목을 고르세요.',
      '목록에서 표시한 항목을 누르세요.', '‘저장’ 버튼을 누르세요.', '‘삭제’ 버튼을 누르세요.', '표시한 곳을 누르세요.',
      '목록에서 표시한 항목을 두 번 누르세요.', '‘저장’ 버튼을 마우스 오른쪽 버튼으로 누르세요.', '‘글자 크기’ 막대를 움직여 값을 조절하세요.', '화면을 확인하세요.'])
    assert.ok(!JSON.stringify(steps).includes('010-1234'))
    const save = steps[5].box
    assert.ok(Math.abs(save.w - at.save.w) < 8 && Math.abs(save.h - at.save.h) < 8, '표시 크기가 버튼과 다릅니다.')
    assert.equal(fs.readdirSync(dir).filter(f => steps.some(s => s.image === f)).length, steps.length)
    console.log('통과', path.join(dir, steps[5].image))
  } finally { recorder.close(); shell.kill() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
