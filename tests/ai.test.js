'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const cli = require('../src/cli')
const { Ai } = require('../src/ai')
const { Autopilot, choices } = require('../src/autopilot')
const { commits, personal } = require('../src/text')
const { fakeClaude } = require('./fake-claude')

const box = { x: 0, y: 0, w: 9, h: 9 }
const screen = () => [
  { n: 0, control: 'Button', name: '신규 등록', box }, { n: 1, control: 'Edit', name: '이름', filled: false, box }, { n: 2, control: 'Edit', name: '비밀번호', password: true, box },
  { n: 3, control: 'ListItem', name: '홍길동 010-1234-5678', box }, { n: 4, control: 'DataItem', name: '김철수', box }, { n: 5, control: 'Button', name: '', box },
  { n: 6, control: 'Hyperlink', name: 'hong@example.com', box }, { n: 7, control: 'Button', name: '저장(S)', box }, { n: 8, control: 'Edit', name: '메모', filled: true, box }, { n: 9, control: 'Option', name: '방문', box },
  { n: 10, control: 'Hyperlink', name: '박영희', row: true, box }, { n: 11, control: 'Button', name: '상세', row: true, box }, { n: 12, control: 'Hyperlink', name: '특이한말', row: true, box }]

test('AI에게 보내는 목록에서 개인정보일 수 있는 이름을 뺀다', () => {
  const list = choices(screen())
  assert.deepEqual(list.map(i => i.n), [0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12])
  assert.deepEqual(list.at(-2), { n: 11, kind: '버튼', name: '상세' })
  assert.ok(!/홍길동|김철수|박영희|특이한말|010|example/.test(JSON.stringify(list)))
  assert.deepEqual(list.find(i => i.n === 8), { n: 8, kind: '입력칸', name: '메모', filled: true })
})
test('자료가 처리되는 버튼을 구별한다', () => {
  for (const name of ['제거', '지우기', '사례 종결', '수정', '추가', 'Remove', 'Yes', '저장', '신청하기', '삭제', '확인', '결재 올리기', 'Submit', 'OK']) assert.ok(commits({ control: 'Button', name }), name)
  for (const name of ['조회', '이용자 관리', '다음', '닫기']) assert.ok(!commits({ control: 'Button', name }), name)
  assert.ok(!commits({ control: 'Edit', name: '저장 위치' }))
  assert.ok(commits({ control: 'ListItem', name: '삭제' }))
  assert.ok(commits({ control: 'TreeItem', name: '전체 삭제' }) && !commits({ control: 'TreeItem', name: '실적 등록' }))
})
test('사람 이름처럼 보이는 글자를 가려낸다', () => {
  for (const name of ['홍길동', '김민서', '박영희 (여)', '이순신님', '남궁민수 씨']) assert.ok(personal(name), name)
  for (const name of ['이용자', '신청서', '조회수', '안내문', '이름', '신규 등록', '전자결재', '공지사항', '주소록', '방문', '홈']) assert.ok(!personal(name), name)
})

// 가짜 도우미: 누르면 바로 단계가 기록된다.
function rig(answers, { items = screen, results = [], types = [], replies = {} } = {}) {
  const log = [], shown = []
  const recorder = {
    scan: async () => items(),
    act: async (n, mark) => { const r = results.shift() || 'ok'; log.push(`${mark ? '표시' : '누름'} ${n} ${r}`); if (r === 'ok') pilot.describe({ kind: 'click', text: '원래 문구' }); return r },
    type: async (n, text, replace) => { const r = types.shift() || 'ok'; log.push(`입력 ${n} ${text}${replace ? ' 바꿈' : ''}${r === 'ok' ? '' : ' ' + r}`); return r }
  }
  const pilot = new Autopilot({
    recorder, goal: '등록하기', sample: '', pace: 0, ask: async state => { log.state = state; return { n: -1, value: '', explain: '', title: '', ...(answers.shift() || { action: 'done' }) } },
    undo: () => log.push('되돌림'), show: (mode, message) => { shown.push(mode); if (mode in replies) setTimeout(() => replies[mode] === 'stop' ? pilot.stop() : pilot.reply(replies[mode]), 1); else if (['confirm', 'replace', 'help'].includes(mode)) throw new Error('묻지 말아야 할 때 물었습니다: ' + message) }
  })
  return { pilot, log, shown }
}

test('고른 순서대로 누르고 입력하며 AI의 설명을 단계에 붙인다', async () => {
  const { pilot, log } = rig([{ action: 'click', n: 9, explain: '‘방문’을 고르세요.' }, { action: 'type', n: 1, value: '홍길동', explain: '이름을 입력하세요.', title: '이용자 등록하기' }, { action: 'done' }])
  assert.deepEqual(await pilot.run(), { title: '이용자 등록하기', steps: 2 })
  assert.deepEqual([...log], ['누름 9 ok', '누름 1 ok', '입력 1 홍길동'])
  assert.deepEqual(pilot.done, ['‘방문’을 고르세요.', '이름을 입력하세요.'])
})
test('저장 앞에서 묻고, 표시만 고르면 누르지 않고 마친다', async () => {
  const yes = rig([{ action: 'click', n: 7, explain: '저장하세요.' }], { replies: { confirm: 'go' } })
  await yes.pilot.run()
  assert.deepEqual([...yes.log], ['누름 7 ok'])
  const no = rig([{ action: 'click', n: 7, explain: '저장하세요.' }, { action: 'click', n: 9 }], { replies: { confirm: 'mark' } })
  await no.pilot.run()
  assert.deepEqual([...no.log], ['표시 7 ok'])
  assert.equal(no.pilot.marked, true)
  const stop = rig([{ action: 'click', n: 7 }], { replies: { confirm: 'stop' } })
  await stop.pilot.run()
  assert.deepEqual([...stop.log], [])
})
test('비밀번호 칸과 이미 내용이 있는 칸은 마음대로 쓰지 않는다', async () => {
  const secret = rig([{ action: 'type', n: 2, value: 'x' }], { replies: { help: 'go' } })
  await secret.pilot.run()
  assert.deepEqual([...secret.log], [])
  const filled = rig([{ action: 'type', n: 8, value: '새 글' }], { replies: { replace: 'go' } })
  await filled.pilot.run()
  assert.deepEqual([...filled.log], ['누름 8 ok', '입력 8 새 글 바꿈'])
})
test('목록에 없는 번호와 입력할 수 없는 곳은 실행하지 않는다', async () => {
  const { pilot, log, shown } = rig([{ action: 'click', n: 5 }, { action: 'click', n: 99 }, { action: 'type', n: 0, value: 'a' }], { replies: { help: 'go' } })
  await pilot.run()
  assert.deepEqual([...log], [])
  assert.ok(shown.includes('help'))
})
test('같은 곳을 되풀이하면 멈추고 사람에게 묻고, 사람이 마우스를 쓰면 기다린다', async () => {
  const again = { action: 'click', n: 9 }
  const loop = rig([again, again, again], { replies: { help: 'go' } })
  await loop.pilot.run()
  assert.deepEqual([...loop.log], ['누름 9 ok', '누름 9 ok'])
  const busy = rig([again], { results: ['human', 'human', 'ok'] })
  await busy.pilot.run()
  assert.deepEqual([...busy.log], ['누름 9 human', '누름 9 human', '누름 9 ok'])
  const stuck = rig([again], { results: ['blocked', 'ok'], replies: { help: 'go' } })
  await stuck.pilot.run()
  assert.deepEqual([...stuck.log], ['누름 9 blocked', '누름 9 ok'])
})

const asked = { goal: '등록', sample: '', done: [], items: choices(screen()) }
const open = (server, connection, model) => new Ai({ connection, model, key: 'test-key', urls: { claude: server.url, openai: server.url, gemini: server.url } })

test('Claude API에 보내는 요청의 형식과 내용', async () => {
  const server = await fakeClaude(state => ({ action: 'click', n: state.items[0].n, explain: '누르세요.' }))
  try {
    const ai = open(server, 'claude-key', 'claude-opus-5-6')
    await ai.check()
    assert.equal((await ai.next(asked)).action, 'click')
    const { request, headers } = server.requests[0]
    assert.equal(request.model, 'claude-opus-5-6')
    assert.equal(request.output_config.format.type, 'json_schema')
    assert.equal(request.fallbacks, 'default')
    assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/)
    assert.deepEqual(ai.usage, { input: 1000, output: 100 })
    await open(server, 'claude-key', 'claude-haiku-5-5').next(asked)
    assert.equal(server.requests[1].request.fallbacks, undefined)
  } finally { server.close() }
})
test('OpenAI와 Gemini API: 모델을 스스로 고르고 정해진 형식으로 묻는다', async () => {
  const server = await fakeClaude(state => ({ action: 'click', n: state.items[0].n, explain: '누르세요.' }))
  try {
    const openai = open(server, 'openai-key'), gemini = open(server, 'gemini-key')
    await Promise.all([openai.check(), gemini.check()])
    assert.deepEqual([openai.model, gemini.model], ['gpt-6.3-astra', 'gemini-4-carbon'])
    assert.deepEqual((await openai.models()).list.map(m => m.id), ['gpt-6.3-astra', 'gpt-6'])
    assert.equal((await openai.next(asked)).n, 0)
    assert.equal((await gemini.next(asked)).n, 0)
    const [first, second] = server.requests
    assert.equal(first.url, '/v1/responses')
    assert.equal(first.request.text.format.strict, true)
    assert.equal(first.request.store, false)
    assert.equal(second.url, '/v1beta/models/gemini-4-carbon:generateContent')
    assert.equal(second.request.generationConfig.responseMimeType, 'application/json')
    assert.deepEqual([openai.usage, gemini.usage], [{ input: 1000, output: 100 }, { input: 1000, output: 100 }])
  } finally { server.close() }
})
test('어느 회사로 보내든 이름·전화번호·그림이 들어가지 않는다', async () => {
  const server = await fakeClaude(() => ({ action: 'done' }))
  try {
    for (const id of ['claude-key', 'openai-key', 'gemini-key']) await open(server, id, 'm').next(asked)
    assert.equal(server.requests.length, 3)
    for (const { body } of server.requests) assert.ok(!/김철수|박영희|010-1234|example\.com|inline_data|input_image|"image"/.test(body))
  } finally { server.close() }
})
test('틀린 키, 한도, 거절, 읽을 수 없는 답을 알아듣게 알려 준다', async () => {
  let answer
  const server = await fakeClaude(() => answer)
  try {
    for (const id of ['claude-key', 'openai-key', 'gemini-key']) {
      await assert.rejects(new Ai({ connection: id, key: 'wrong', model: 'm', urls: { claude: server.url, openai: server.url, gemini: server.url } }).check(), /API 키가 맞지 않습니다/, id)
    }
    answer = { code: 429, raw: { error: { code: 'insufficient_quota' } } }
    const quota = server.requests.length
    await assert.rejects(open(server, 'openai-key', 'm').next(asked), /잔액/)
    assert.equal(server.requests.length - quota, 1)
    answer = { raw: { stop_reason: 'refusal', content: [] } }
    await assert.rejects(open(server, 'claude-key', 'm').next(asked), /거절/)
    answer = { raw: { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'x' }] }] } }
    await assert.rejects(open(server, 'openai-key', 'm').next(asked), /거절/)
    answer = { raw: { candidates: [], promptFeedback: { blockReason: 'SAFETY' } } }
    await assert.rejects(open(server, 'gemini-key', 'm').next(asked), /거절/)
    answer = { action: '이상한 답' }
    const before = server.requests.length
    await assert.rejects(open(server, 'openai-key', 'm').next(asked), /읽지 못했습니다/)
    assert.equal(server.requests.length - before, 2)
  } finally { server.close() }
})
test('잠깐의 오류는 다시 물어 이어 간다', async () => {
  const server = await fakeClaude((_, count) => count < 3 ? { code: count === 1 ? 429 : 503, raw: { error: { message: '잠시 뒤' } } } : { action: 'done' })
  try {
    assert.equal((await open(server, 'gemini-key', 'm').next(asked)).action, 'done')
    assert.equal(server.requests.length, 3)
  } finally { server.close() }
})
test('형식 지정을 받지 않는 Gemini 모델에는 형식을 글로 적어 다시 묻는다', async () => {
  const server = await fakeClaude((_, count) => count === 1 ? { code: 400, raw: { error: { status: 'INVALID_ARGUMENT', message: 'responseJsonSchema is not supported' } } } : { action: 'done' })
  try {
    assert.equal((await open(server, 'gemini-key', 'm').next(asked)).action, 'done')
    assert.equal(server.requests[1].request.generationConfig.responseJsonSchema, undefined)
  } finally { server.close() }
})

// 구독 연결은 가짜 도구로 본다. 환경 변수를 바꾸므로 차례대로 돈다.
test('구독 연결', async t => {
  const log = path.join(os.tmpdir(), `gilnuni-cli-${process.pid}.log`), names = ['claude-login', 'chatgpt-login', 'google-login']
  cli.find.fake = path.join(__dirname, 'fake-cli.js')
  Object.assign(process.env, { FAKE_CLI_LOG: log, OPENAI_API_KEY: 'x', GOOGLE_API_KEY: 'x', ANTHROPIC_API_KEY: 'x', ANTHROPIC_BASE_URL: 'http://x', HTTPS_PROXY: 'http://127.0.0.1:9' })
  try {
    await t.test('답을 읽고, API 키는 빼고 프록시는 남긴 채 빈 폴더에서 부른다', async () => {
      const answers = await Promise.all(names.map(connection => { const ai = new Ai({ connection }); return ai.next(asked).then(a => [a.explain, ai.usage.input, ai.usage.output]) }))
      assert.deepEqual(answers, ['claude', 'codex', 'agy'].map(n => [`${n}: ‘신규 등록’을 누르세요.`, 1000, 100]))
      const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l))
      for (const call of calls) {
        assert.ok(call.env.some(k => k.toUpperCase() === 'HTTPS_PROXY') && !call.env.some(k => /^(OPENAI|GOOGLE|ANTHROPIC|GEMINI|CODEX)_API_KEY$/i.test(k)), call.env.join())
        assert.ok(!call.env.includes('ANTHROPIC_BASE_URL'))
        assert.match(path.basename(call.cwd), /^gilnuni-ai-/)
        assert.ok(!fs.existsSync(call.cwd), '쓰고 난 폴더가 남았습니다.')
      }
      assert.equal(new Set(calls.map(c => c.cwd)).size, 3)
      assert.deepEqual(calls.find(c => c.tool === 'agy').settings.permissions.deny.map(d => d.split('(')[0]), ['read_file', 'write_file', 'read_url', 'execute_url', 'command', 'mcp'])
      const args = Object.fromEntries(calls.map(c => [c.tool, c.args]))
      assert.equal(args.claude[args.claude.indexOf('--tools') + 1], '')
      assert.ok(args.codex.includes('read-only') && args.codex.includes('features.shell_tool=false') && args.agy.includes('--sandbox'))
      assert.ok(!/박영희|김철수|010-1234/.test(JSON.stringify(calls)))
    })
    await t.test('상태에 계정 정보를 넣지 않고, 로그인이 안 되어 있으면 알린다', async () => {
      process.env.FAKE_CLI = 'codex:out'
      const states = await Promise.all(['claude', 'codex', 'agy'].map(cli.status))
      assert.deepEqual(states, [{ installed: true, signedIn: true }, { installed: true, signedIn: false }, { installed: true, signedIn: true }])
      await assert.rejects(new Ai({ connection: 'chatgpt-login' }).check(), /로그인이 필요/)
      process.env.FAKE_CLI = 'apikey'
      assert.equal((await cli.status('claude')).signedIn, false)      // API 키로 쓰는 Claude Code는 구독이 아니다.
      assert.deepEqual((await new Ai({ connection: 'google-login' }).models()).best, 'gemini-4-neon-low')
    })
    await t.test('한도와 오래된 버전을 구별한다', async () => {
      process.env.FAKE_CLI = 'limit'
      for (const connection of names) await assert.rejects(new Ai({ connection }).next(asked), /구독 사용 한도/)
      process.env.FAKE_CLI = 'old'
      await assert.rejects(new Ai({ connection: 'claude-login' }).next(asked), /오래된 버전/)
    })
    await t.test('끝내기를 누르면 답을 기다리지 않고 멈춘다', async () => {
      process.env.FAKE_CLI = 'slow'
      const stop = new AbortController(), begin = Date.now()
      setTimeout(() => stop.abort(), 300)
      await assert.rejects(new Ai({ connection: 'claude-login' }).next(asked, stop.signal), /중지/)
      assert.ok(Date.now() - begin < 6000)
    })
  } finally {
    cli.find.fake = undefined
    for (const k of ['FAKE_CLI', 'FAKE_CLI_LOG', 'OPENAI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'HTTPS_PROXY']) delete process.env[k]
    fs.unlinkSync(log)
  }
})
test('누른 뒤 목록이 늦게 바뀌면 바뀐 화면을 보고 고른다', async () => {
  let scans = 0
  const old = [{ n: 0, control: 'TabItem', name: '첫 화면', box }], fresh = [{ n: 0, control: 'TabItem', name: '다음 화면', box }]
  const asked = []
  const pilot = new Autopilot({
    goal: 'x', pace: 0.01, recorder: { scan: async () => { scans++; return asked.length && scans > 5 ? fresh : old }, act: async () => { pilot.describe({ kind: 'click', text: 'x' }); return 'ok' } },
    ask: async state => { asked.push(state.items[0].name); return asked.length > 1 ? { action: 'done' } : { action: 'click', n: 0, explain: '누르세요.' } }
  })
  await pilot.run()
  assert.deepEqual(asked, ['첫 화면', '다음 화면'])
})
test('쓰지 못한 칸은 단계에서 빼고, 쓰다가 멈추면 사람에게 맡긴다', async () => {
  const write = { action: 'type', n: 1, value: '홍길동', explain: '이름을 입력하세요.' }
  const lost = rig([write, write], { types: ['gone', 'ok'] })
  await lost.pilot.run()
  assert.deepEqual([...lost.log], ['누름 1 ok', '입력 1 홍길동 gone', '되돌림', '누름 1 ok', '입력 1 홍길동'])
  assert.equal(lost.pilot.done.length, 1)
  const moved = rig([write], { types: ['human'], replies: { help: 'go' } })
  await moved.pilot.run()
  assert.deepEqual([...moved.log], ['누름 1 ok', '입력 1 홍길동 human'])
})
test('내용이 있는지 모르는 칸은 묻고, 표시만 하기가 실패하면 다시 한다', async () => {
  const unknown = rig([{ action: 'type', n: 0, value: 'x' }], { items: () => [{ n: 0, control: 'Edit', name: '비고', box }], replies: { replace: 'go' } })
  await unknown.pilot.run()
  assert.deepEqual([...unknown.log], ['누름 0 ok', '입력 0 x 바꿈'])
  const mark = rig([{ action: 'click', n: 7, explain: '저장하세요.' }], { results: ['covered', 'ok'], replies: { confirm: 'mark', help: 'go' } })
  await mark.pilot.run()
  assert.deepEqual([...mark.log], ['표시 7 covered', '표시 7 ok'])
})
test('목록 읽기가 잠깐 실패해도 이어 간다', async () => {
  let broken = 2
  const { pilot, log } = rig([{ action: 'click', n: 9 }], { items: () => { if (broken-- > 0) throw new Error('사라짐'); return screen() } })
  await pilot.run()
  assert.deepEqual([...log], ['누름 9 ok'])
})
