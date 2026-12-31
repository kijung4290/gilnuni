'use strict'
// 누른 항목의 이름으로 단계 설명을 만든다. 길제비(swallow-web)의 문구 규칙을 데스크톱 앱까지 넓힌 것이다.
const risky = /삭제|결제|전송|탈퇴|송금|제출|발송|이체|구매|보내기|delete|\bpay\b|\bsend\b|submit|purchase/i

// 버튼 이름에 붙는 단축키 표시 ‘(S)’·‘&S’와 말줄임표를 떼고, 개인정보일 수 있는 이름은 쓰지 않는다.
// ‘R&D 사업’, ‘A(B)형’처럼 이름의 일부인 것은 그대로 둔다.
function cleanName(name) {
  const text = String(name || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(Ctrl|Alt|Shift|Win)\+\S+$/i, '')
    .replace(/\s*(\.{3}|…)$/, '')
    .replace(/\s*\(&?[A-Z]\)$/, '')
    .replace(/\s*(\.{3}|…)$/, '')
    .replace(/(^|\s)&(?=\S)/g, '$1')
    .trim()
  return text && text.length <= 44 && !/\d{4}|@|https?:|\\/.test(text) ? text : ''
}

const kinds = {
  Button: '버튼', SplitButton: '버튼', MenuItem: '메뉴', TabItem: '탭', Hyperlink: '링크', TreeItem: '메뉴',
  HeaderItem: '제목 칸', Spinner: '버튼'
}

function describe({ event = 'click', control = '', name = '', password = false }) {
  if (event === 'screen') return { kind: 'screen', text: '화면을 확인하세요.' }
  const label = cleanName(name)
  const quoted = label ? `‘${label}’ ` : '표시한 '
  if (event === 'drag') return { kind: 'drag', text: '표시한 곳을 누른 채 원하는 위치까지 끌어다 놓으세요.' }
  if (event === 'click' || event === 'double') {
    if (control === 'Edit') return { kind: 'input', text: password ? '비밀번호를 입력하세요.' : `${quoted}칸에 내용을 입력하세요.` }
    if (control === 'ComboBox') return { kind: 'select', text: `${quoted}목록을 열어 알맞은 항목을 고르세요.` }
    if (control === 'CheckBox' || control === 'RadioButton') return { kind: 'click', text: `${quoted}항목을 선택하세요.` }
    if (control === 'Slider') return { kind: 'click', text: `${quoted}막대를 움직여 값을 조절하세요.` }
  }
  // 목록·표의 줄에는 이용자 이름이 들어 있을 수 있어 이름을 옮기지 않는다.
  const noun = kinds[control]
  const what = noun ? (label ? `${quoted}${noun}` : `표시한 ${noun}`) : /^(ListItem|DataItem)$/.test(control) ? '목록에서 표시한 항목' : '표시한 곳'
  const particle = /[탭칸]$/.test(what) || /[곳목]$/.test(what) || /[튼]$/.test(what) ? '을' : '를'
  const verb = { click: '누르세요.', double: '두 번 누르세요.', right: '마우스 오른쪽 버튼으로 누르세요.' }[event]
  return { kind: event, text: `${what}${particle} ${verb}` }
}

const caution = ({ name, control }) => /^(Button|SplitButton|MenuItem|Hyperlink)$/.test(control || '') && risky.test(cleanName(name))
  ? '실제로 처리되는 동작입니다. 내용을 확인한 뒤 누르세요.' : ''

// 창을 옮기거나 화면을 내린 동작은 사용법이 아니므로 단계로 남기지 않는다.
function ignorable({ event, control }) {
  if (['ScrollBar', 'Thumb', 'TitleBar'].includes(control)) return true
  return event === 'drag' && !['ListItem', 'DataItem', 'TreeItem', 'Slider', 'TabItem', 'Image', 'Custom'].includes(control)
}

module.exports = { describe, cleanName, caution, ignorable }
