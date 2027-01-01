import { H, clamp, dist } from './geometry.js'

export function pointerInput(canvas, instrument, unlock, redraw) {
  const down = new Map()
  function point(e) {
    return { x: e.clientX / canvas.clientWidth, y: e.clientY / canvas.clientHeight * H }
  }
  const radius = e => clamp((e.pointerType === 'touch' ? 23 : 16) / canvas.clientWidth, .012, .046)

  function draw(id, p) {
    if (instrument.begin(id, p)) {
      instrument.strokes.reset(id)
      canvas.style.cursor = 'crosshair'
      redraw()
    }
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    unlock()
    canvas.setPointerCapture(e.pointerId)
    const p = point(e), id = e.pointerId
    const state = { origin: p }
    down.set(id, state)
    if (instrument.grab(id, p, radius(e))) {
      canvas.style.cursor = 'grabbing'
      redraw()
    } else if (e.shiftKey || !instrument.strings.length) {
      draw(id, p)
    } else {
      instrument.sweep(id, p, e.timeStamp)
      state.timer = setTimeout(() => draw(id, p), 360)
    }
  })

  function move(e) {
    const id = e.pointerId
    const state = down.get(id)
    if (!state) {
      if (e.pointerType === 'mouse') canvas.style.cursor = instrument.endpoint(point(e), radius(e)) ? 'grab' : ''
      return
    }
    const p = point(e)
    if (dist(p, state.origin) * canvas.clientWidth > 5) clearTimeout(state.timer)
    if (instrument.holds.has(id)) {
      instrument.move(id, p)
      redraw()
    } else {
      instrument.sweep(id, p, e.timeStamp)
    }
  }
  canvas.addEventListener('pointermove', e => {
    const events = down.has(e.pointerId) && e.getCoalescedEvents?.()
    if (events?.length) events.forEach(move)
    else move(e)
  })

  function finish(id, cancel) {
    if (!down.has(id)) return
    clearTimeout(down.get(id).timer)
    down.delete(id)
    instrument.release(id, cancel)
    canvas.style.cursor = ''
    redraw()
  }
  canvas.addEventListener('pointerup', e => {
    move(e)
    finish(e.pointerId, false)
  })
  canvas.addEventListener('lostpointercapture', e => finish(e.pointerId, true))
  canvas.addEventListener('pointercancel', e => finish(e.pointerId, true))
  return () => {
    for (const id of down.keys()) finish(id, true)
  }
}
