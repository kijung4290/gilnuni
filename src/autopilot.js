'use strict'
// AI가 고른 동작을 하나씩 실행하며 매뉴얼 단계를 기록한다. 화면을 찍고 저장하는 일은 수동 기록과 같은 코드가 한다.
const { cleanName, commits, personal, usual } = require('./text')

const KINDS = { Button: '버튼', SplitButton: '버튼', MenuItem: '메뉴', TabItem: '탭', Hyperlink: '링크', CheckBox: '체크 상자', RadioButton: '선택 단추', ComboBox: '선택 상자', Edit: '입력칸', TreeItem: '메뉴', Option: '선택 항목', ListItem: '목록 줄', DataItem: '표 줄' }
const wait = ms => new Promise(r => setTimeout(r, ms))
class Stop extends Error {}

// AI에게 보낼 목록. 이름을 알 수 없는 버튼은 무엇을 하는지 모르므로 빼고, 목록·표의 줄은 이름을 숨긴다.
function choices(items) {
  let rows = 0
  return items.flatMap(i => {
    const row = i.control === 'ListItem' || i.control === 'DataItem'
    let name = row ? '' : cleanName(i.name)
    // 표 안의 링크·버튼은 ‘상세’, ‘수정’처럼 흔한 말일 때만 이름을 보낸다.
    const hide = name && (personal(name) || i.row && !usual.test(name))
    if (hide) name = ''
    if (row || hide ? ++rows > 5 : !name && i.control !== 'Edit' && i.control !== 'ComboBox') return []
    if (i.readonly && i.control === 'Edit') return []
    return [{ n: i.n, kind: i.password ? '비밀번호 칸' : KINDS[i.control] || i.control, ...(name ? { name } : {}), ...(i.filled && i.control === 'Edit' ? { filled: true } : {}), ...(i.on ? { on: true } : {}) }]
  }).slice(0, 120)
}

class Autopilot {
  // confirm(message) → 'go' | 'mark', help(message) → 계속할 때까지 기다림, show(mode, message)
  constructor({ recorder, ask, goal, sample = '', show = () => {}, before = () => {}, undo = () => {}, max = 40, pace = 1 }) {
    Object.assign(this, { recorder, ask, goal, sample, show, before, undo, max, pace })
    this.done = []
    this.title = ''
    this.words = ''
    this.abort = new AbortController()
  }
  stop() { this.stopped = true; this.abort.abort(); this.answer?.('stop') }
  pause(on) { this.paused = on; if (!on) this.wake?.() }
  reply(value) { this.answer?.(value) }

  async gate() {
    if (this.stopped) throw new Stop()
    if (!this.paused) return
    this.show('pause', '잠시 멈췄습니다.')
    await new Promise(ok => { this.wake = ok; this.answer = ok })
    this.wake = this.answer = null
    return this.gate()
  }
  async question(mode, message) {
    this.show(mode, message)
    const value = await new Promise(ok => { this.answer = ok })
    this.answer = null
    if (value === 'stop' || this.stopped) throw new Stop()
    return value
  }
  // 화면이 바뀌는 순간에는 읽기에 실패할 수 있어 몇 번 다시 한다.
  async scan() {
    for (let i = 0; ; i++) {
      try { return await this.recorder.scan() } catch (error) { if (i > 2 || this.stopped) throw error; await wait(700 * this.pace) }
    }
  }
  // 창이 열리거나 목록이 채워지는 동안 고르지 않도록, 두 번 이어서 같을 때까지 기다린다.
  async screen() {
    let last = '', items
    for (let i = 0; i < 12; i++) {
      items = await this.scan()
      const now = JSON.stringify(items.map(x => [x.control, x.name, x.box, x.on, x.filled]))
      // 누른 뒤에도 목록이 그대로면 아직 바뀌는 중일 수 있어 조금 더 본다.
      if (now === last && (now !== this.previous || i > 5) || this.pace === 0) { this.previous = now; return items }
      last = now
      await wait(450 * this.pace)
      if (this.stopped) throw new Stop()
    }
    return items
  }
  // 기록된 단계에 AI가 쓴 설명을 붙인다. 사람이 끼어들어 누른 단계는 원래 문구를 쓴다.
  describe(step) {
    if (step.kind === 'screen') return
    if (this.words) step.text = this.words
    this.words = ''
    this.done.push(step.text)
    this.arrived?.()
  }
  async act(item, words, mark, open = false) {
    for (let i = 0; i < 20; i++) {
      await this.gate()
      this.before(item)
      this.words = words
      const arrived = new Promise(ok => { this.arrived = ok })
      const result = await this.recorder.act(item.n, mark, open)
      if (result === 'ok') { await Promise.race([arrived, wait(5000)]); this.words = ''; return true }
      this.words = ''
      if (result === 'stopped') { await wait(100); continue }     // 맨 앞의 gate가 기다리거나 끝낸다.
      if (result === 'blocked') { await this.question('help', '마우스를 움직일 수 없습니다. 관리자 권한으로 열린 프로그램이 앞에 있으면 치우고, 시연할 창을 한 번 누른 뒤 [계속]을 누르세요.'); continue }
      if (result !== 'human') return false
      this.show('think', '마우스를 쓰고 계셔서 기다리고 있습니다.')
      await wait(1200 * this.pace)
    }
    return false
  }

  // 누르지 않고 표시만 남긴다. 가려져 있으면 사람이 치운 뒤 다시 한다.
  async mark(item, explain) {
    this.marked = true
    while (!await this.act(item, explain, true)) {
      await this.question('help', '표시할 버튼이 가려져 있습니다. 가린 것을 치운 뒤 [계속]을 누르세요.')
      const again = (await this.screen()).find(x => x.control === item.control && x.name === item.name)
      if (again) item = again
    }
  }

  async run() {
    try { await this.loop() } catch (error) { if (!(error instanceof Stop) && !this.stopped) throw error }
    return { title: this.title, steps: this.done.length }
  }
  async loop() {
    let failed = 0, last = '', same = 0
    for (let turn = 0; turn < this.max; turn++) {
      await this.gate()
      this.show('think', this.done.at(-1) || '화면을 살펴보고 있습니다.')
      const items = await this.screen()
      const list = choices(items)
      if (!list.length) { await this.question('help', '이름을 읽을 수 있는 버튼이 없습니다. 다음 화면까지 직접 누른 뒤 [계속]을 누르세요.'); continue }
      const pick = await this.ask({ goal: this.goal, sample: this.sample, done: this.done, items: list }, this.abort.signal)
      await this.gate()
      if (typeof pick.title === 'string' && pick.title.trim()) this.title = pick.title.trim().slice(0, 100)
      const explain = String(pick.explain || '').replace(/\s+/g, ' ').trim().slice(0, 300)
      if (pick.action === 'done') return
      if (pick.action === 'stuck') { await this.question('help', explain || '다음에 누를 곳을 찾지 못했습니다. 직접 누른 뒤 [계속]을 누르세요.'); continue }
      const shown = list.find(x => x.n === pick.n), item = shown && items.find(x => x.n === pick.n)
      const typing = pick.action === 'type'
      if (!item || typing && (!['Edit', 'ComboBox'].includes(item.control) || item.readonly)) {
        if (++failed > 2) { await this.question('help', '다음에 누를 곳을 찾지 못했습니다. 직접 누른 뒤 [계속]을 누르세요.'); failed = 0 }
        continue
      }
      if (item.password) { await this.question('help', '비밀번호는 직접 입력해 주세요. 입력한 뒤 [계속]을 누르세요.'); continue }
      const key = `${pick.action} ${item.control} ${item.name} ${JSON.stringify(item.box)}`
      same = key === last ? same + 1 : 0
      last = key
      if (same >= 2) { await this.question('help', '같은 곳을 되풀이하고 있습니다. 직접 다음 화면으로 넘어간 뒤 [계속]을 누르세요.'); last = ''; continue }
      if (typing && item.filled !== false && await this.question('replace', `‘${shown.name || '이 칸'}’ 칸에 이미 내용이 ${item.filled ? '있습니다' : '있을 수 있습니다'}. 지우고 새로 쓸까요?`) !== 'go') return
      if (!typing && commits(item)) {
        const answer = await this.question('confirm', `‘${cleanName(item.name) || '표시한 줄'}’을(를) 누르려고 합니다. 저장·등록 같은 일이 실제로 처리될 수 있습니다.`)
        // 누르지 않으면 다음 화면으로 갈 수 없으므로 표시만 남기고 마친다.
        if (answer !== 'go') return this.mark(item, explain)
      }
      this.show('act', explain || '다음 동작을 하고 있습니다.')
      let ok = await this.act(item, explain, false, !typing)
      if (ok && typing) {
        await wait(150 * this.pace)
        await this.gate()
        const result = await this.recorder.type(item.n, String(pick.value || '').slice(0, 300), item.filled !== false)
        if (['stopped', 'human', 'moved'].includes(result)) {
          await this.gate()
          await this.question('help', '입력하다가 멈췄습니다. 칸의 내용을 확인하고 직접 마저 쓴 뒤 [계속]을 누르세요.')
        } else if (result !== 'ok') { ok = false; this.done.pop(); this.undo() }     // 쓰지 못한 칸이 끝난 단계로 남지 않게 한다.
      }
      failed = ok ? 0 : failed + 1
      if (failed > 2) { await this.question('help', '누르려는 곳이 가려져 있거나 바뀌었습니다. 직접 누른 뒤 [계속]을 누르세요.'); failed = 0 }
      await wait(500 * this.pace)
    }
    await this.question('help', `${this.max}번 넘게 이어져 멈췄습니다. 여기까지로 마치려면 [끝내기]를 누르세요.`)
  }
}

module.exports = { Autopilot, choices }
