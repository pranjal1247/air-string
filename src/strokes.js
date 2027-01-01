import { dist, mix } from './geometry.js'

export const stroke = {
  dead: .0034, clear: .0075, minSpeed: .095, debounceMs: 48, maxGapMs: 140,
}

export function intensity(speed) {
  return .08 + .92 * (1 - Math.exp(-1.35 * Math.max(0, speed)))
}

// Maintain a separate Schmitt trigger for every fingertip/string pair.
// A crossing inside the quiet band is pending until we exit on the far side.
function observe(state, string, point, time, maxGapMs) {
  const { a, b } = string
  const length = dist(a, b)
  if (length < .0001) return
  const dx = (b.x - a.x) / length
  const dy = (b.y - a.y) / length
  const distance = p => (p.y - a.y) * dx - (p.x - a.x) * dy
  const d = distance(point)
  const side = Math.sign(d)
  const dt = time - state.time
  if (!state.p || dt > maxGapMs || dt <= 0) {
    state.side = 0
    state.candidate = null
  } else if (state.side && side !== state.side) {
    const prev = distance(state.p)
    // The finger must cross both in relative motion and with the current
    // string frozen. Dragging a string past a still finger produces no note.
    if (state.d * state.side >= 0 && prev * state.side >= 0 && prev !== d) {
      const speed = Math.abs(d - prev) * 1000 / dt
      const fraction = prev / (prev - d)
      const hit = mix(state.p, point, fraction)
      const u = ((hit.x - a.x) * dx + (hit.y - a.y) * dy) / length
      if (speed >= stroke.minSpeed && u > 0 && u < 1) {
        state.candidate = {
          string, u, speed, strength: intensity(speed), direction: -state.side,
          time: state.time + fraction * dt,
        }
      }
    }
  }
  state.p = point
  state.d = d
  state.time = time
  let event
  if (state.side === side) state.candidate = null
  if (state.side && state.side !== side && Math.abs(d) >= stroke.dead) {
    if (state.candidate && time - state.candidate.time <= maxGapMs && time - state.last >= stroke.debounceMs) {
      event = state.candidate
      state.last = time
    }
    state.candidate = null
    state.side = 0
  }
  if (Math.abs(d) >= stroke.clear) state.side = side
  return event
}

export class Strokes {
  fingers = new Map()

  reset(id) {
    if (id === undefined) this.fingers.clear()
    else this.fingers.delete(id)
  }

  sample(id, point, time, strings, maxGapMs = stroke.maxGapMs) {
    if (!this.fingers.has(id)) this.fingers.set(id, new Map())
    const states = this.fingers.get(id)
    const events = []
    for (const string of strings) {
      if (!states.has(string.id)) states.set(string.id, { last: -Infinity })
      const event = observe(states.get(string.id), string, point, time, maxGapMs)
      if (event) events.push(event)
    }
    return events.sort((a, b) => a.time - b.time)
  }
}
