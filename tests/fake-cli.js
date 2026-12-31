'use strict'
// 검사용 가짜 구독 도구. claude·codex·agy의 답 모양을 흉내 낸다. FAKE_CLI로 상황을 바꾼다.
const fs = require('node:fs')
const [tool, ...args] = process.argv.slice(2), mode = process.env.FAKE_CLI || ''
const at = args.indexOf('--settings')
const out = v => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v) + '\n')
if (process.env.FAKE_CLI_LOG) fs.appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ tool, args, cwd: process.cwd(), settings: at < 0 ? null : JSON.parse(fs.readFileSync(args[at + 1], 'utf8')), env: Object.keys(process.env).filter(k => /API_KEY|PROXY|BASE_URL|CLAUDECODE|AUTH_TOKEN/i.test(k)) }) + '\n')
const signedOut = mode.includes(tool + ':out')
if (args.includes('status') || args.includes('--status')) {
  if (tool === 'claude') out({ loggedIn: !signedOut, authMethod: signedOut ? 'none' : mode === 'apikey' ? 'api_key' : 'claude.ai', email: 'secret@example.com' })
  if (tool === 'codex') out(signedOut ? 'Not logged in' : 'Logged in using ChatGPT')
  if (tool === 'agy') out(signedOut ? 'Not signed in' : 'Signed in as secret@example.com')
  process.exit(signedOut ? 1 : 0)
}
if (args[0] === 'models') { out('Fetching available models...\ngemini-4-carbon-low\tGemini Carbon (Low)\ngemini-4-neon-low\tGemini Neon (Low)\nclaude-opus-5-5-low\tClaude Opus\n'); process.exit() }
if (mode === 'slow') setTimeout(() => {}, 60000)
else {
  const input = tool === 'agy' ? args[args.indexOf('-p') + 1] : fs.readFileSync(0, 'utf8')
  const state = JSON.parse(input.slice(input.lastIndexOf('{"goal"')))
  const answer = { action: 'click', n: state.items[0].n, value: '', explain: `${tool}: ‘${state.items[0].name}’을 누르세요.`, title: '제목' }
  if (mode === 'limit') { if (tool === 'claude') out({ type: 'result', is_error: true, result: "You've hit your session limit" }); else if (tool === 'codex') out({ type: 'turn.failed', error: { message: 'usage limit reached' } }); else out({ status: 'ERROR', error: 'RESOURCE_EXHAUSTED quota' }) }
  else if (mode === 'old') { process.stderr.write("error: unknown option '--restricted'"); process.exitCode = 2 }
  else if (tool === 'claude') out({ type: 'result', is_error: false, result: JSON.stringify(answer), structured_output: answer, usage: { input_tokens: 2, cache_creation_input_tokens: 998, output_tokens: 100 } })
  else if (tool === 'codex') { out('안내 글이 섞여도 읽는다\n'); out({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(answer) } }); out({ type: 'turn.completed', usage: { input_tokens: 1000, output_tokens: 100 } }) }
  else out({ status: 'SUCCESS', response: '```json\n' + JSON.stringify(answer) + '\n```', usage: { input_tokens: 1000, output_tokens: 60, thinking_tokens: 40 } })
}
