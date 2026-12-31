'use strict'
const $ = s => document.querySelector(s)
document.addEventListener('click', e => { const action = e.target.closest('[data-do]')?.dataset.do; if (action) api.bar(action) })
api.onState(({ count, last, paused, busy, message, keys }) => {
  $('#status').textContent = busy ? '정리하는 중' : paused ? '일시정지' : '기록 중'
  document.body.classList.toggle('paused', paused)
  $('#count').textContent = `${count}단계`
  $('#last').textContent = message || last || '설명할 창에서 평소처럼 눌러 보세요.'
  $('[data-do=pause]').textContent = paused ? '계속' : '일시정지'
  $('[data-do=undo]').disabled = !count
  if (keys.snap) $('[data-do=snap]').title = `메뉴를 펼친 채로 찍으려면 ${keys.snap}`
  if (keys.finish) $('[data-do=finish]').title = keys.finish
  for (const b of document.querySelectorAll('button')) if (busy) b.disabled = true
})
