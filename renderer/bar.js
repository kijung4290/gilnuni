'use strict'
const $ = s => document.querySelector(s)
document.addEventListener('click', e => { const action = e.target.closest('[data-do]')?.dataset.do; if (action) api.bar(action) })
const names = { think: 'AI가 고르는 중', act: 'AI가 누르는 중', confirm: '확인이 필요합니다', replace: '확인이 필요합니다', help: '도움이 필요합니다', pause: '일시정지' }
const answers = { confirm: '누르기', replace: '바꿔 쓰기', help: '계속' }
api.onState(({ count, last, paused, busy, message, keys, auto }) => {
  const asking = !busy && !!answers[auto?.mode]
  $('#status').textContent = busy ? '정리하는 중' : paused ? '일시정지' : auto ? names[auto.mode] : '기록 중'
  document.body.classList.toggle('paused', paused || asking)
  document.body.classList.toggle('asking', asking)
  $('#count').textContent = `${count}단계`
  $('#last').textContent = message || auto?.message || last || '설명할 창에서 평소처럼 눌러 보세요.'
  $('#keys').hidden = asking
  $('#ask').hidden = !asking
  $('[data-do=go]').textContent = answers[auto?.mode] || ''
  $('[data-do=mark]').hidden = auto?.mode !== 'confirm'
  $('[data-do=pause]').textContent = paused ? '계속' : '일시정지'
  $('[data-do=undo]').hidden = $('[data-do=snap]').hidden = !!auto
  $('[data-do=undo]').disabled = !count
  if (keys.snap) $('[data-do=snap]').title = `메뉴를 펼친 채로 찍으려면 ${keys.snap}`
  if (keys.finish) $('#keys [data-do=finish]').title = keys.finish
  for (const b of document.querySelectorAll('button')) if (busy) b.disabled = true
})
