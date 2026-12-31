'use strict'
// 화면 기록 도우미(helper/Recorder.cs)를 켜고 받은 클릭을 매뉴얼 단계로 바꾼다.
const { spawn } = require('node:child_process')
const { EventEmitter } = require('node:events')
const readline = require('node:readline')
const fs = require('node:fs')
const path = require('node:path')
const { describe, caution, ignorable } = require('./text')
const { wide } = require('../viewer/layout')
const { newId } = require('./store')

// 이름을 알 수 없는 곳이나 창 전체가 잡힌 경우에는 누른 자리 둘레만 표시한다.
function targetBox(m) {
  if (m.event === 'screen' || !m.point) return null
  const s = m.scale || 1, b = m.box
  if (b && b.w * b.h < m.w * m.h * 0.35) return b
  const r = Math.round(26 * s)
  const x = Math.max(0, m.point.x - r), y = Math.max(0, m.point.y - r)
  return { x, y, w: Math.min(m.w - x, r * 2), h: Math.min(m.h - y, r * 2) }
}

function toStep(m, first = false) {
  const { kind, text } = describe(m)
  const step = { id: newId(), image: m.image, w: m.w, h: m.h, scale: m.scale, kind, text, note: caution(m), box: targetBox(m), masks: [], view: 'full' }
  // 첫 단계는 어느 창인지 알 수 있게 전체를 보여 준다.
  if (!first && step.box && wide(step)) step.view = 'zoom'
  return step
}

class Recorder extends EventEmitter {
  constructor(exe, env = {}) { super(); this.exe = exe; this.env = env; this.steps = []; this.state = 'idle'; this.asked = new Map(); this.asking = 0 }

  async start({ hwnd = 0, dir, exclude = [], focus = false }) {
    if (this.state !== 'idle') throw new Error('이미 기록하고 있습니다.')
    if (!fs.existsSync(this.exe)) throw new Error('화면 기록 도우미가 없습니다. ‘npm run helper’로 먼저 만들어 주세요.')
    this.state = 'starting'
    this.steps = []
    this.dir = dir
    const child = this.child = spawn(this.exe, [], { windowsHide: true, env: { ...process.env, ...this.env }, stdio: ['pipe', 'pipe', 'ignore'] })
    child.stdin.on('error', () => {})
    readline.createInterface({ input: child.stdout }).on('line', line => {
      try { this.receive(JSON.parse(line)) } catch (error) { this.emit('problem', '단계를 저장하지 못했습니다. ' + error.message) }
    })
    child.on('error', error => this.fail(error))
    child.on('exit', () => { if (this.child !== child) return; this.child = null; this.fail(new Error('화면 기록 도우미가 멈췄습니다. 지금까지 기록한 단계는 남아 있습니다.')) })
    try {
      const ready = await this.once('ready')
      if (!ready.hook) throw new Error('마우스 클릭을 감지할 수 없습니다.')
      this.send({ cmd: 'start', dir, hwnd, exclude, focus })
      await this.once('started')
      this.state = 'recording'
    } catch (error) { this.close(); throw error }
  }
  // 기다리던 답이 오거나 오류가 나면 끝난다.
  once(type, ms = 8000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(reject, new Error('화면 기록 도우미가 응답하지 않습니다.')), ms)
      const done = (fn, value) => { clearTimeout(timer); this.waiting = null; fn(value) }
      this.waiting = { type, resolve: m => done(resolve, m), reject: e => done(reject, e) }
    })
  }
  send(command) { if (this.child?.stdin.writable) this.child.stdin.write(JSON.stringify(command) + '\n') }
  receive(m) {
    if (m.type === 'reply') {
      const answer = this.asked.get(m.id)
      this.asked.delete(m.id)
      return m.error ? answer?.reject(new Error(/창이 닫혔/.test(m.error) ? '시연하던 창이 닫혀 여기까지 기록했습니다.' : '화면을 읽지 못했습니다. ' + m.error)) : answer?.resolve(m)
    }
    if (this.waiting?.type === m.type) return this.waiting.resolve(m)
    if (m.type === 'error') {
      if (this.waiting && this.waiting.type !== 'stopped') return this.waiting.reject(new Error(m.message))
      return this.emit('problem', m.message)
    }
    if (m.type !== 'step') return
    if (ignorable(m)) return fs.unlink(path.join(this.dir, m.image), () => {})
    const step = toStep(m, this.steps.length === 0)
    this.steps.push(step)
    this.emit('step', step)
  }
  fail(error) {
    const { waiting } = this
    if (waiting) waiting.reject(error)
    else if (this.state !== 'idle') this.emit('problem', error.message)
  }
  pause(on) {
    if (!['recording', 'paused'].includes(this.state)) return
    this.state = on ? 'paused' : 'recording'
    this.send({ cmd: on ? 'pause' : 'resume' })
  }
  // 도우미에게 묻고 답을 기다린다.
  request(command, ms = 30000) {
    return new Promise((resolve, reject) => {
      if (!this.child) return reject(new Error('기록이 끝났습니다.'))
      const id = ++this.asking
      const timer = setTimeout(() => { this.asked.delete(id); reject(new Error('프로그램이 응답하지 않습니다.')) }, ms)
      this.asked.set(id, { resolve: m => { clearTimeout(timer); resolve(m) }, reject: e => { clearTimeout(timer); reject(e) } })
      this.send({ ...command, id })
    })
  }
  async scan() { return (await this.request({ cmd: 'scan' })).items }
  async act(n, mark = false, open = false) { return (await this.request({ cmd: 'act', n, mark, open })).result }
  async type(n, text, replace) { return (await this.request({ cmd: 'type', n, text, replace }, 60000)).result }
  snap() { this.send({ cmd: 'snap' }) }
  undo() {
    const step = this.steps.pop()
    if (step) fs.unlink(path.join(this.dir, step.image), () => {})
    return step
  }
  async stop() {
    if (this.child && this.child.exitCode === null) {
      this.send({ cmd: 'stop' })
      // 마지막 화면까지 저장된 뒤에 끝낸다. 응답이 없어도 받은 단계는 남긴다.
      await this.once('stopped', 20000).catch(() => {})
    }
    this.close()
    return this.steps
  }
  close() {
    const { child } = this
    this.child = null
    this.state = 'idle'
    for (const { reject } of this.asked.values()) reject(new Error('기록이 끝났습니다.'))
    this.asked.clear()
    if (child && child.exitCode === null) { child.stdin.end(); setTimeout(() => { if (child.exitCode === null) child.kill() }, 1500).unref() }
  }
}

module.exports = { Recorder, toStep, targetBox }
