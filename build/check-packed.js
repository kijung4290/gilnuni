'use strict'
// 포장한 앱 안에서 필요한 모듈이 불러와지고 기록 도우미가 켜지는지 확인한다: npm run check-packed
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const dir = path.resolve('dist/win-unpacked')
const exe = path.join(dir, fs.readdirSync(dir).find(f => f.endsWith('.exe')))
const asar = path.join(dir, 'resources', 'app.asar')
const names = ['node_modules/electron-updater', 'node_modules/@anthropic-ai/sdk', 'src/updater', 'src/store', 'src/recorder', 'src/windows', 'src/ai', 'src/cli', 'src/autopilot', 'src/html', 'src/docx', 'src/markdown', 'viewer/layout']
const files = ['renderer/index.html', 'renderer/bar.html', 'renderer/logo.svg', 'renderer/pj/clay.css', 'renderer/pj/PretendardVariable.woff2', 'renderer/pj/LICENSE.txt', 'viewer/viewer.js', 'viewer/viewer.css']
const code = `for (const m of ${JSON.stringify(names)}) require(${JSON.stringify(asar)} + '/' + m); for (const f of ${JSON.stringify(files)}) require('fs').accessSync(${JSON.stringify(asar)} + '/' + f)`
execFileSync(exe, ['-e', code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit', timeout: 60000 })
if (!fs.readFileSync(path.join(dir, 'resources', 'app-update.yml'), 'utf8').includes('kijung4290/gilnuni')) throw new Error('업데이트 주소가 없습니다.')
const helper = spawn(path.join(dir, 'resources', 'helper', 'Recorder.exe'), [], { stdio: ['pipe', 'pipe', 'inherit'] })
const timer = setTimeout(() => { console.error('기록 도우미가 응답하지 않습니다.'); process.exit(1) }, 20000)
if (!Array.isArray(JSON.parse(execFileSync(path.join(dir, 'resources', 'helper', 'Recorder.exe'), ['windows'], { encoding: 'utf8', timeout: 20000 })).windows)) throw new Error('창 목록을 읽지 못했습니다.')
helper.stdout.once('data', data => {
  clearTimeout(timer)
  helper.stdin.end()
  if (!String(data).includes('"ready"') && !String(data).includes('"error"')) { console.error(String(data)); process.exit(1) }
  console.log('포장된 앱 확인 완료', String(data).trim().split('\n')[0])
})
