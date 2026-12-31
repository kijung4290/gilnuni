// 화면에서 보여 줄 부분과 말풍선 자리를 계산한다. 편집기와 완성된 매뉴얼이 함께 쓴다.
;(root => {
  'use strict'
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v))

  // 넓은 창은 종이에 넣으면 글자가 읽히지 않으므로 누를 곳 둘레만 보여 준다.
  const wide = step => step.w > 1200 * (step.scale || 1)
  function crop(step) {
    const all = { x: 0, y: 0, w: step.w, h: step.h }
    const b = step.box
    if (step.view !== 'zoom' || !b) return all
    const s = step.scale || 1
    const w = Math.round(Math.min(step.w, Math.max(900 * s, b.w * 1.5)))
    const h = Math.round(Math.min(step.h, Math.max(w * 0.6, b.h * 1.5)))
    return {
      x: Math.round(clamp(b.x + b.w / 2 - w / 2, 0, step.w - w)),
      y: Math.round(clamp(b.y + b.h / 2 - h / 2, 0, step.h - h)), w, h
    }
  }

  // 말풍선이 누를 곳을 가리지 않는 자리를 고른다. 겹치는 넓이가 같으면 앞의 자리를 쓴다. (길제비와 같은 방식)
  function placeTip(target, tip, area, edge = 12, gap = 22) {
    const midY = target.y + target.h / 2 - tip.h / 2, midX = target.x + target.w / 2 - tip.w / 2
    const far = area.w - tip.w - edge, low = area.h - tip.h - edge
    const spots = [[target.x + target.w + gap, midY], [target.x - gap - tip.w, midY], [midX, target.y + target.h + gap], [midX, target.y - gap - tip.h], [far, low], [edge, low], [far, edge], [edge, edge]]
      .map(([x, y]) => ({ x: Math.max(edge, Math.min(far, x)), y: Math.max(edge, Math.min(low, y)) }))
    const cover = p => Math.max(0, Math.min(p.x + tip.w, target.x + target.w + 8) - Math.max(p.x, target.x - 8)) *
      Math.max(0, Math.min(p.y + tip.h, target.y + target.h + 8) - Math.max(p.y, target.y - 8))
    return spots.reduce((best, p) => cover(p) < cover(best) ? p : best)
  }

  const api = { crop, placeTip, wide, clamp }
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.ManualLayout = api
})(globalThis)
