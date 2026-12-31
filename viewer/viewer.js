// 완성된 매뉴얼의 ‘따라 하기’. 화면 사진 위에서 한 곳씩 짚고 직접 누르기를 기다린다.
;(() => {
  'use strict'
  const { crop, placeTip } = ManualLayout
  const sections = JSON.parse(document.getElementById('data').textContent)
  const box = document.getElementById('practice')
  let steps = [], at = 0, title = ''
  const $ = s => box.querySelector(s)
  const put = (el, r, unit = 'px') => Object.assign(el.style, { left: r.x + unit, top: r.y + unit, width: r.w + unit, height: r.h + unit })
  const hints = {
    click: '테두리 안을 직접 눌러 보세요.', double: '테두리 안을 두 번 빠르게 눌러 보세요.', right: '테두리 안을 마우스 오른쪽 버튼으로 눌러 보세요.',
    input: '연습 화면이라 실제로 입력되지 않아요. 칸을 누르면 넘어가요.', select: '연습 화면이라 목록은 열리지 않아요. 칸을 누르면 넘어가요.',
    drag: '확인했으면 다음을 누르세요.', screen: '화면을 살펴본 뒤 다음을 누르세요.'
  }

  function open(index) {
    steps = sections[index].steps
    title = sections[index].title
    at = 0
    if (!box.open) box.showModal()
    show()
  }
  function show() {
    const done = at >= steps.length
    $('.stage').hidden = done
    $('.note').hidden = done || !steps[at].note
    $('[data-go=again]').hidden = !done
    $('[data-go=next]').hidden = done
    $('[data-go=prev]').disabled = at === 0
    if (done) {
      $('.count').textContent = title
      $('strong').textContent = '끝까지 해 보셨어요.'
      $('.state').textContent = '이제 실제 화면에서 같은 순서로 해 보세요.'
      const tip = $('.tip')
      Object.assign(tip.style, { left: (innerWidth - tip.offsetWidth) / 2 + 'px', top: (innerHeight - tip.offsetHeight) / 2 + 'px' })
      $('[data-go=again]').focus()
      return
    }
    const s = steps[at]
    const free = ['drag', 'screen'].includes(s.kind) || !s.box
    $('.count').textContent = `${at + 1} / ${steps.length} 단계`
    $('strong').textContent = s.text
    $('.note').textContent = s.note
    $('.state').textContent = free ? hints.screen : hints[s.kind]
    $('[data-go=next]').textContent = free ? '다음' : '건너뛰기'
    $('.stage img').src = document.getElementById('shot-' + s.id).src
    $('.hot').setAttribute('aria-label', s.text)
    layout()
    ;(free ? $('[data-go=next]') : $('.hot')).focus({ preventScroll: true })
  }
  function layout() {
    if (!box.open || at >= steps.length) return
    const s = steps[at]
    const small = innerWidth < 760
    const part = crop({ ...s, view: small ? 'zoom' : 'full' })
    // 작은 창을 억지로 키우면 흐려지므로 원래 크기의 1.25배까지만 키운다.
    const k = Math.min((innerWidth - (small ? 0 : 48)) / part.w, (innerHeight - (small ? 230 : 48)) / part.h, 1.25)
    const stage = { w: part.w * k, h: part.h * k }
    stage.x = (innerWidth - stage.w) / 2
    stage.y = small ? 0 : (innerHeight - stage.h) / 2
    put($('.stage'), stage)
    put($('.stage img'), { x: -part.x * k, y: -part.y * k, w: s.w * k, h: s.h * k })
    const hot = $('.hot'), tip = $('.tip')
    hot.hidden = !s.box
    const pad = 5
    const mark = s.box ? { x: (s.box.x - part.x) * k - pad, y: (s.box.y - part.y) * k - pad, w: s.box.w * k + pad * 2, h: s.box.h * k + pad * 2 } : null
    if (mark) put(hot, mark)
    const size = { w: tip.offsetWidth, h: tip.offsetHeight }
    const spot = mark && !small ? placeTip({ ...mark, x: mark.x + stage.x, y: mark.y + stage.y }, size, { w: innerWidth, h: innerHeight })
      : { x: (innerWidth - size.w) / 2, y: innerHeight - size.h - 12 }
    Object.assign(tip.style, { left: spot.x + 'px', top: spot.y + 'px' })
  }
  const move = n => { at = Math.max(0, Math.min(steps.length, at + n)); show() }

  for (const b of document.querySelectorAll('[data-practice]')) b.addEventListener('click', () => open(Number(b.dataset.practice)))
  box.addEventListener('click', e => {
    const go = e.target.closest('[data-go]')?.dataset.go
    if (go === 'close') return box.close()
    if (go === 'again') { at = 0; return show() }
    if (go) return move(go === 'prev' ? -1 : 1)
    if (at >= steps.length || e.target.closest('.tip')) return
    const { kind } = steps[at]
    const hit = e.target.closest('.hot')
    // 키보드로 누르면 detail이 0이다. 두 번 누르기와 오른쪽 누르기는 Enter로도 넘어가게 한다.
    if (hit && (['click', 'input', 'select'].includes(kind) || e.detail === 0)) return move(1)
    if (!hit && steps[at].box && kind !== 'drag') $('.state').textContent = '다른 곳을 눌렀어요. 파란 테두리 안을 눌러 보세요.'
  })
  box.addEventListener('dblclick', e => { if (e.target.closest('.hot') && steps[at]?.kind === 'double') move(1) })
  box.addEventListener('contextmenu', e => { if (!e.target.closest('.stage')) return; e.preventDefault(); if (e.target.closest('.hot') && steps[at]?.kind === 'right') move(1) })
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' && at < steps.length) move(1)
    if (e.key === 'ArrowLeft' && at > 0) move(-1)
  })
  addEventListener('resize', layout)
})()
