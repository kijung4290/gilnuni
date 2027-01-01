'use strict'
// 기록할 수 있는 창의 목록을 도우미(helper/Windows.cs)에게 묻는다.
const { execFile } = require('node:child_process')

const BROWSERS = /^(chrome|msedge|whale|brave|vivaldi|opera|firefox|iexplore)\.exe$/i

function toWindow({ hwnd, title, program, path, minimized, admin }) {
  return { hwnd, title, program: program === title ? '' : program, path, minimized, admin, browser: BROWSERS.test(path.split('\\').pop()) }
}
function openWindows(exe, skip = []) {
  return new Promise((resolve, reject) => execFile(exe, ['windows', ...skip.map(String)], { windowsHide: true, timeout: 10000, maxBuffer: 1 << 22, encoding: 'utf8' }, (error, out) => {
    if (error) return reject(new Error('열려 있는 창을 찾지 못했습니다. 새로고침을 눌러 주세요.'))
    try { resolve(JSON.parse(out).windows.map(toWindow)) } catch { reject(new Error('열려 있는 창을 찾지 못했습니다. 새로고침을 눌러 주세요.')) }
  }))
}

module.exports = { openWindows, toWindow }
