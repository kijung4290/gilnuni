'use strict'
// 이 PC에 설치된 Claude Code·Codex·Antigravity를 불러 구독으로 답을 받는다. 로그인 정보는 각 도구가 관리하며 여기서는 읽지 않는다.
const { spawn, execFile, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const TOOLS = {
  claude: { name: 'Claude Code', status: ['auth', 'status', '--json'], login: ['auth', 'login'], help: 'https://code.claude.com/docs/en/setup', install: 'npm install -g @anthropic-ai/claude-code' },
  codex: { name: 'Codex', status: ['login', 'status'], login: ['login'], help: 'https://developers.openai.com/codex/cli', install: 'npm install -g @openai/codex' },
  agy: { name: 'Antigravity CLI', status: ['login', '--status'], login: ['login'], help: 'https://antigravity.google/docs/install?tab=cli', install: '' }
}
// 환경 변수에 API 키가 있으면 구독 대신 API 요금이 나가고, 다른 주소가 있으면 고르지 않은 서버로 갈 수 있어 뺀다.
// 프록시와 인증서, 로그인 폴더, 구독 로그인 토큰은 그대로 넘긴다.
const redirect = /^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_(PID|EFFORT)$|OPENAI_|CODEX_|GEMINI_|GOOGLE_(API_KEY|GENAI|GEMINI|CLOUD)|ELECTRON_RUN_AS_NODE$)/i
const keep = /^(CODEX_HOME|CODEX_CA_CERTIFICATE|CLAUDE_CODE_(GIT_BASH_PATH|CERT_STORE|OAUTH_TOKEN))$/i
function cleanEnv(base = process.env) {
  return Object.fromEntries(Object.entries(base).filter(([name]) => !redirect.test(name) || keep.test(name)))
}

const exists = file => { try { return fs.statSync(file).isFile() } catch { return false } }
const running = new Set()
const onPath = name => (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean).map(d => path.join(d.replace(/^"|"$/g, ''), name)).find(exists)

// 실행 파일과 앞에 붙일 인자를 돌려준다. 없으면 null
function find(tool) {
  if (find.fake) return { file: process.execPath, args: [find.fake, tool], node: true }
  const home = os.homedir(), npm = path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'node_modules')
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), links = path.join(local, 'Microsoft', 'WinGet', 'Links')
  // npm 전역 폴더를 바꿔 쓰는 PC에서는 PATH에 있는 .cmd 옆에 실제 파일이 있다.
  const beside = (cmd, ...rest) => { const at = onPath(cmd); return at && path.join(path.dirname(at), 'node_modules', ...rest) }
  const places = {
    claude: [onPath('claude.exe'), path.join(home, '.local', 'bin', 'claude.exe'), path.join(npm, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), beside('claude.cmd', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), path.join(links, 'claude.exe')],
    codex: [onPath('codex.exe'), path.join(npm, '@openai', 'codex', 'bin', 'codex.js'), beside('codex.cmd', '@openai', 'codex', 'bin', 'codex.js'), path.join(links, 'codex.exe')],
    agy: [onPath('agy.exe'), path.join(local, 'agy', 'bin', 'agy.exe'), path.join(links, 'agy.exe')]
  }
  const file = places[tool].filter(Boolean).find(exists)
  if (!file) return null
  if (!file.endsWith('.js')) return { file, args: [] }
  // npm으로 설치한 Codex는 Node로 켠다. Node가 없으면 이 앱을 Node처럼 쓴다.
  const node = onPath('node.exe')
  return node ? { file: node, args: [file] } : { file: process.execPath, args: [file], node: true }
}

function run(tool, args, { input = '', timeout = 120000, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const found = find(tool)
    if (!found) return reject(new Error(`${TOOLS[tool].name}이(가) 설치되어 있지 않습니다.`))
    if (signal?.aborted) return reject(new Error('중지했습니다.'))
    const env = cleanEnv()
    if (found.node && process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
    const child = spawn(found.file, [...found.args, ...args], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    running.add(child)
    let stdout = '', stderr = '', why = ''
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d })
    child.stderr.setEncoding('utf8').on('data', d => { stderr = (stderr + d).slice(-4000) })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    // 도구가 띄운 하위 프로그램까지 함께 끝낸다.
    const kill = reason => { why = reason; execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => child.kill()) }
    const timer = setTimeout(() => kill(`${TOOLS[tool].name}의 답이 너무 오래 걸려 멈췄습니다.`), timeout)
    const abort = () => kill('중지했습니다.')
    signal?.addEventListener('abort', abort, { once: true })
    const done = () => { running.delete(child); clearTimeout(timer); signal?.removeEventListener('abort', abort) }
    child.on('error', error => { done(); reject(new Error(`${TOOLS[tool].name}을(를) 켜지 못했습니다. ${error.message}`)) })
    child.on('close', code => { done(); why ? reject(new Error(why)) : resolve({ code, stdout, stderr }) })
  })
}

// 앱을 닫을 때 답을 만들던 도구가 남아 구독 한도를 쓰지 않게 모두 끝낸다.
function stopAll() {
  for (const child of running) try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 }) } catch { child.kill() }
}

// 설치와 로그인 여부만 확인한다. 계정 이름이나 메일 주소는 돌려주지 않는다.
async function status(tool) {
  if (!find(tool)) return { installed: false, signedIn: false }
  try {
    const { code, stdout, stderr } = await run(tool, TOOLS[tool].status, { timeout: 25000 })
    if (tool === 'claude') { const j = JSON.parse(stdout); return { installed: true, signedIn: !!j.loggedIn && ['claude.ai', 'oauth_token'].includes(j.authMethod) } }
    if (tool === 'codex') return { installed: true, signedIn: code === 0 && /chatgpt/i.test(stdout + stderr) }
    return { installed: true, signedIn: code === 0 }
  } catch { return { installed: true, signedIn: false } }
}

// 로그인은 도구가 브라우저를 열어 직접 진행한다. 진행 상황이 보이도록 새 창으로 켠다.
function login(tool) {
  const found = find(tool)
  if (!found) throw new Error(`${TOOLS[tool].name}을(를) 먼저 설치하세요.`)
  const line = [found.file, ...found.args, ...TOOLS[tool].login].map(a => `"${a}"`).join(' ')
  const env = cleanEnv()
  if (found.node && process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1'
  spawn('cmd.exe', ['/d', '/s', '/c', `"start "길눈이 로그인" ${line}"`], { env, windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: 'ignore' }).unref()
}

module.exports = { TOOLS, find, run, status, login, cleanEnv, stopAll }
