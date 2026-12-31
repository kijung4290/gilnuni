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

// 자료를 바꾸거나 밖으로 내보내는 버튼. AI가 누르기 전에 사람에게 묻는다.
const erasing = /제거|지우|비우|폐기|종결|초기화|해지|해약|휴지통|탈퇴|remove|clear|reset|erase|discard/i
const committing = /수정|추가|변경|생성|만들기|반영|실행|이관|배정|동기화|설치|종료|저장|등록|신청|승인|반려|결재|확정|완료|예약|발급|적용|업로드|초기화|취소하|해지|해제|마감|로그아웃|인쇄|출력|초대|공유|게시|save|apply|confirm|approve|reset|upload|print|publish|share|sign ?out|log ?out|create|\badd\b|update|change|execute|\brun\b|install|\byes\b|\bok\b|^예$|^확인$/i
// 탭과 메뉴 나무, 체크 상자는 화면을 옮기거나 표시만 바꾸는 일이 많아 지우고 보내는 말만 본다. 줄 이름은 숨기기 전의 것으로 판단한다.
function commits({ name, control }) {
  if (/^(Edit|ComboBox)$/.test(control || '')) return false
  const text = String(name || '').slice(0, 200)
  return risky.test(text) || erasing.test(text) || /^(Button|SplitButton|MenuItem|Hyperlink|ListItem|DataItem)$/.test(control || '') && committing.test(text)
}

// AI로 보내기 전에 사람 이름처럼 보이는 글자를 가려낸다. 완전하지 않으므로 연습용 자료를 쓰는 것이 원칙이다.
const usual = /관리|신청|등록|조회|안내|정보|이용|전체|주문|결재|서식|문서|공지|사항|설정|목록|보기|보고|실적|통계|상담|일정|예약|접수|출력|인쇄|저장|취소|확인|메뉴|게시|자료|업무|회원|직원|기관|사업|회계|인사|급여|현황|검색|도움|설명|연락|전화|주소|이름|번호|날짜|기간|구분|유형|상태|내용|제목|첨부|파일|수정|삭제|추가|변경|복사|이동|다음|이전|닫기|열기|시작|종료|완료|로그|센터|복지|서비스|프로그램|대상|담당|부서|상세|선택|동의/
const person = /^[김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현][가-힣]{2}(?=$|[\s(,·/]|님|씨)/
const personal = name => !usual.test(name) && (person.test(name) || /[가-힣]{2,4}\s?(님|씨)$/.test(name))

// 창을 옮기거나 화면을 내린 동작은 사용법이 아니므로 단계로 남기지 않는다.
function ignorable({ event, control }) {
  if (['ScrollBar', 'Thumb', 'TitleBar'].includes(control)) return true
  return event === 'drag' && !['ListItem', 'DataItem', 'TreeItem', 'Slider', 'TabItem', 'Image', 'Custom'].includes(control)
}

module.exports = { commits, personal, usual, describe, cleanName, caution, ignorable }
