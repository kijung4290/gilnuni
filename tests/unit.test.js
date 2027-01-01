'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { describe, cleanName, caution, ignorable } = require('../src/text')
const { crop, placeTip } = require('../viewer/layout')
const { Store, clean } = require('../src/store')
const { toStep } = require('../src/recorder')
const { toWindow } = require('../src/windows')
const { buildHtml } = require('../src/html')
const { buildDocx } = require('../src/docx')
const { buildMarkdown } = require('../src/markdown')

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const said = o => describe({ event: 'click', ...o }).text

test('누른 항목의 종류에 맞는 설명을 만든다', () => {
  assert.equal(said({ control: 'Button', name: '저장(&S)' }), '‘저장’ 버튼을 누르세요.')
  assert.equal(said({ control: 'MenuItem', name: '다른 이름으로 저장...\tCtrl+S' }), '‘다른 이름으로 저장...’ 메뉴를 누르세요.'.replace('...', ''))
  assert.equal(said({ control: 'TabItem', name: '이용자' }), '‘이용자’ 탭을 누르세요.')
  assert.equal(said({ control: 'Hyperlink', name: '더 보기' }), '‘더 보기’ 링크를 누르세요.')
  assert.equal(said({ control: 'Edit', name: '이름' }), '‘이름’ 칸에 내용을 입력하세요.')
  assert.equal(said({ control: 'Edit', name: '비밀번호', password: true }), '비밀번호를 입력하세요.')
  assert.equal(cleanName('R&D 사업'), 'R&D 사업')
  assert.equal(cleanName('A(B)형'), 'A(B)형')
  assert.equal(cleanName('받은 편지(3)'), '받은 편지(3)')
  assert.equal(cleanName('열기(O)...'), '열기')
  assert.equal(cleanName('&File'), 'File')
  assert.equal(said({ control: 'Pane', name: '무엇' }), '표시한 곳을 누르세요.')
  assert.equal(describe({ event: 'double', control: 'ListItem' }).text, '목록에서 표시한 항목을 두 번 누르세요.')
  assert.equal(describe({ event: 'right', control: 'Button', name: '표' }).text, '‘표’ 버튼을 마우스 오른쪽 버튼으로 누르세요.')
})
test('개인정보일 수 있는 이름은 설명에 옮기지 않는다', () => {
  assert.equal(said({ control: 'DataItem', name: '홍길동' }), '목록에서 표시한 항목을 누르세요.')
  for (const name of ['010-1234-5678', 'a@b.kr', 'https://a.b', 'C:\\사용자', '가'.repeat(45)]) assert.equal(cleanName(name), '')
})
test('위험한 동작에는 주의 문구를 붙인다', () => {
  assert.ok(caution({ control: 'Button', name: '삭제' }))
  assert.equal(caution({ control: 'Button', name: '조회' }), '')
  assert.equal(caution({ control: 'Edit', name: '삭제 사유' }), '')
})
test('창 옮기기와 화면 내리기는 단계로 남기지 않는다', () => {
  assert.ok(ignorable({ event: 'click', control: 'TitleBar' }))
  assert.ok(ignorable({ event: 'drag', control: 'Document' }))
  assert.ok(!ignorable({ event: 'drag', control: 'ListItem' }))
  assert.ok(!ignorable({ event: 'click', control: 'Document' }))
})
test('넓은 창은 둘째 단계부터 누를 곳 둘레만 보여 준다', () => {
  const m = { type: 'step', image: 'a.png', event: 'click', control: 'Button', name: '확인', w: 1920, h: 1080, scale: 1, box: { x: 1850, y: 1040, w: 60, h: 30 }, point: { x: 1870, y: 1050 } }
  assert.equal(toStep(m, true).view, 'full')
  const step = toStep(m)
  assert.equal(step.view, 'zoom')
  assert.deepEqual(crop(step), { x: 1020, y: 540, w: 900, h: 540 })
  assert.equal(toStep({ ...m, w: 800, h: 600, box: null, point: { x: 5, y: 5 } }).view, 'full')
})
test('창 전체가 잡히면 누른 자리 둘레만 표시한다', () => {
  const step = toStep({ image: 'a.png', event: 'click', control: 'Pane', w: 1000, h: 800, scale: 1, box: { x: 0, y: 0, w: 1000, h: 800 }, point: { x: 10, y: 400 } })
  assert.deepEqual(step.box, { x: 0, y: 374, w: 52, h: 52 })
})
test('말풍선은 누를 곳을 가리지 않는다', () => {
  for (const [x, y] of [[0, 0], [900, 600], [450, 300], [0, 640], [940, 0]]) {
    const target = { x, y, w: 60, h: 40 }, tip = { w: 300, h: 160 }, p = placeTip(target, tip, { w: 1000, h: 700 })
    assert.ok(p.x + tip.w <= target.x || p.x >= target.x + target.w || p.y + tip.h <= target.y || p.y >= target.y + target.h, `${x},${y}`)
  }
})

const sample = () => ({
  format: 'swallow-manual-1', id: '20261231-0a1b2c3d', title: '이용자 <등록> & 조회', app: '시험', intro: '첫 줄\n둘째 줄', updatedAt: '2026-12-31T03:00:00Z',
  sections: [
    { id: 's1', title: '등록하기', steps: [
      { id: 'p1', image: 'a.png', w: 1600, h: 900, scale: 1, kind: 'click', text: '‘저장’ 버튼을 누르세요. </script><b>', note: '조심', view: 'zoom', box: { x: 100, y: 100, w: 80, h: 30 }, masks: [{ x: 1, y: 2, w: 3, h: 4 }] },
      { id: 'p2', image: 'b.png', w: 400, h: 300, scale: 1, kind: 'screen', text: '확인', note: '', view: 'full', box: null, masks: [] }] },
    { id: 's2', title: '', steps: [{ id: 'p3', image: 'c.png', w: 400, h: 300, scale: 1.25, kind: 'input', text: '입력', note: '', view: 'full', box: { x: 1, y: 1, w: 9, h: 9 }, masks: [] }] },
    { id: 's3', title: '빈 작업', steps: [] }]
})
const images = { p1: { type: 'image/png', bytes: png }, p2: { type: 'image/png', bytes: png }, p3: { type: 'image/png', bytes: png } }

test('보관한 매뉴얼을 다시 열고, 쓰지 않는 사진은 정리한다', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swallow-manual-test-'))
  const store = new Store(root)
  const made = store.create({ title: '가나다' })
  const kept = store.addImage(made.id, png), left = store.addImage(made.id, png)
  store.save({ ...made, sections: [{ title: '작업', steps: [{ image: kept, w: 10, h: 10, scale: 1, text: '누르세요' }] }] })
  const again = store.open(made.id)
  assert.equal(again.sections[0].steps[0].text, '누르세요')
  assert.deepEqual(fs.readdirSync(store.images(made.id)), [kept])
  assert.ok(left)
  assert.equal(store.list()[0].steps, 1)
  const unlink = fs.unlinkSync
  store.addImage(made.id, png)
  fs.unlinkSync = () => { throw Object.assign(new Error('잠김'), { code: 'EBUSY' }) }
  try { assert.equal(store.open(made.id).title, '가나다') } finally { fs.unlinkSync = unlink }
  store.open(made.id)
  for (const f of [store.imagePath(made.id, kept), path.join(store.dir(made.id), 'manual.json')]) fs.unlinkSync(f)
  fs.rmdirSync(store.images(made.id)); fs.rmdirSync(store.dir(made.id)); fs.rmdirSync(root)
})
test('다른 프로그램이 파일을 잠깐 잡고 있어도 저장된다', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swallow-manual-test-')), store = new Store(root), made = store.create({}), rename = fs.renameSync
  let left = 3
  fs.renameSync = (...a) => { if (left-- > 0) throw Object.assign(new Error('잠김'), { code: 'EPERM' }); return rename(...a) }
  try { store.save({ ...made, title: '저장됨' }) } finally { fs.renameSync = rename }
  assert.equal(store.read(made.id).title, '저장됨')
  fs.unlinkSync(path.join(store.dir(made.id), 'manual.json')); fs.rmdirSync(store.images(made.id)); fs.rmdirSync(store.dir(made.id)); fs.rmdirSync(root)
})
test('폴더 밖을 가리키는 이름은 거절한다', () => {
  const store = new Store('C:/x')
  assert.throws(() => store.dir('../..'))
  assert.throws(() => store.imagePath('20261231-0a1b2c3d', '../manual.json'))
  const bad = sample()
  bad.sections[0].steps[0].image = '../../a.png'
  assert.equal(clean(bad).sections[0].steps.length, 1)
})
test('웹 문서는 글을 코드로 실행하지 않고 인쇄용에는 연습 기능을 넣지 않는다', () => {
  const html = buildHtml(sample(), images)
  assert.ok(html.includes('이용자 &lt;등록&gt; &amp; 조회'))
  assert.equal(html.match(/<\/script>/g).length, 3)
  assert.ok(!html.includes('빈 작업'))
  assert.ok(html.includes('data-practice="1"'))
  const flat = buildHtml(sample(), images, { flat: true })
  assert.ok(!flat.includes('<script') && !flat.includes('data-practice="'))
})
test('Word 문서의 묶음과 내용이 올바르다', () => {
  const buffer = buildDocx(sample(), images)
  const files = {}
  for (let at = 0; buffer.readUInt32LE(at) === 0x04034b50;) {
    const method = buffer.readUInt16LE(at + 8), size = buffer.readUInt32LE(at + 18), n = buffer.readUInt16LE(at + 26)
    const data = buffer.subarray(at + 30 + n, at + 30 + n + size)
    files[buffer.toString('utf8', at + 30, at + 30 + n)] = method ? zlib.inflateRawSync(data) : data
    at += 30 + n + size
  }
  assert.deepEqual(files['word/media/3.png'], png)
  const xml = files['word/document.xml'].toString()
  assert.ok(xml.includes('&lt;/script&gt;&lt;b&gt;') && xml.includes('조심'))
  assert.equal(xml.match(/<w:drawing>/g).length, 3)
  assert.equal(files['word/numbering.xml'].toString().match(/<w:num /g).length, 2)
})
test('글과 사진 묶음은 작업과 단계 순서로 이름을 붙인다', () => {
  const { text, files } = buildMarkdown(sample(), images)
  assert.deepEqual(files.map(f => f[0]), ['images/01-01.png', 'images/01-02.png', 'images/02-01.png'])
  const gap = sample()
  Object.assign(gap.sections[0].steps[0], { text: '가\n\n나', note: '다\n\n라' })
  const spaced = buildMarkdown(gap, images).text
  assert.ok(spaced.includes('**1. 가  \n나**') && spaced.includes('> 다  \n>\n> 라'))
  assert.ok(text.includes('> 조심') && text.includes('\\<등록\\>'))
})

test('창 목록에서 브라우저와 데스크톱 프로그램을 나눈다', () => {
  const make = (path, title, program) => toWindow({ hwnd: 1, title, program, path, minimized: true, admin: false })
  assert.equal(make('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '새 탭', 'Google Chrome').browser, true)
  assert.equal(make('C:\\Program Files\\Naver\\Naver Whale\\Application\\Whale.exe', '새 탭', 'Whale').browser, true)
  assert.equal(make('C:\\HNC\\Hwp.exe', '문서1 - 한글', '한글').browser, false)
  assert.equal(make('C:\\chrome.exe\\memo.exe', '메모', '메모장').browser, false)
  assert.equal(make('', '계산기', '').browser, false)
  assert.equal(make('C:\\a.exe', '사례관리', '사례관리').program, '')      // 제목과 같은 이름을 두 번 보여 주지 않는다.
})
