import { clamp, demo, dist, inside, limit, pitch } from './geometry.js'
import { Strokes } from './strokes.js'

const minLength = .038
const colors = [0, 4, 1, 5, 2, 6, 3, 7]
const finger = (hand, i) => hand + ':' + i

export class Instrument {
  strings = []
  undoStack = []
  holds = new Map()
  pinches = new Set()
  consumed = new Set()
  strokes = new Strokes()
  draft = null
  next = 1

  constructor({ strike, bend, changed, silence } = {}) {
    this.strike = strike
    this.bend = bend
    this.changed = changed
    this.silence = silence
    this.strings = this.copy(demo)
  }

  copy(strings) {
    return strings.map(({ a, b, color }) => ({ id: this.next++, a, b, color }))
  }

  save() {
    // Point values are replaced on drag, never mutated.
    this.undoStack.push(this.strings.map(({ a, b, color }) => ({ a, b, color })))
    if (this.undoStack.length > 64) this.undoStack.shift()
    this.changed?.()
  }

  restore(layout) {
    this.discard()
    this.holds.clear()
    this.strokes.reset()
    this.silence?.()
    this.strings = this.copy(layout)
    this.changed?.()
  }

  layout(preset) {
    this.save()
    this.restore(preset ? demo : [])
  }

  undo() {
    if (this.draft) {
      this.discard()
    } else if (this.undoStack.length) {
      this.restore(this.undoStack.pop())
    }
  }

  held(string, key) {
    for (const h of this.holds.values()) {
      if (h.string === string && h.key === key) return true
    }
    return false
  }

  endpoint(p, radius) {
    let nearest = null
    for (const s of this.strings) {
      for (const key of ['a', 'b']) {
        const d = dist(p, s[key])
        if (d <= radius && !this.held(s, key)) {
          nearest = { string: s, key, moved: false }
          radius = d
        }
      }
    }
    return nearest
  }

  grab(id, point, radius) {
    const handle = this.endpoint(point, radius)
    if (!handle) return false
    this.holds.set(id, handle)
    this.strokes.reset(id)
    return true
  }

  begin(id, a, b = a, otherId = null) {
    if (this.draft) return false
    const color = demo[colors[this.strings.length % colors.length]].color
    const string = { a: limit(a), b: limit(b), color, id: this.next++ }
    this.draft = string
    if (otherId !== null) this.holds.set(otherId, { string, key: 'a', moved: true })
    this.holds.set(id, { string, key: 'b', moved: true })
    this.changed?.()
    return true
  }

  move(id, point) {
    const h = this.holds.get(id)
    if (!h) return
    const { string, key } = h
    const p = limit(point)
    if (string !== this.draft) {
      const other = string[key === 'a' ? 'b' : 'a']
      if (dist(other, p) < minLength) return
      if (dist(string[key], p) < .00045) return
      if (!h.moved) {
        this.save()
        h.moved = true
      }
    }
    string[key] = p
    if (string !== this.draft) this.bend?.(string.id, pitch(string))
  }

  discard() {
    for (const [id, h] of this.holds) {
      if (h.string === this.draft) this.holds.delete(id)
    }
    this.draft = null
    this.changed?.()
  }

  release(id, cancel = false) {
    this.strokes.reset(id)
    const h = this.holds.get(id)
    this.holds.delete(id)
    if (h && h.string === this.draft) {
      const { a, b } = this.draft
      if (cancel || dist(a, b) < minLength) return this.discard()
      this.save()
      this.strings.push(this.draft)
      this.draft = null
      this.changed?.()
    }
  }

  sweep(id, p, time, gapMs) {
    if (!inside(p) || this.holds.has(id)) return this.strokes.reset(id)
    const events = this.strokes.sample(id, p, time, this.strings, gapMs)
    for (const e of events) this.strike?.(e)
  }

  play(index) {
    const string = this.strings[index]
    if (string) this.strike?.({ string, u: .5, direction: 1, strength: .7 })
  }

  hands(tracks, time, gapMs) {
    const closed = tracks.filter(t => t.closed)
    for (const id of this.pinches) {
      if (!closed.some(t => t.id === id)) {
        this.release(id)
        this.pinches.delete(id)
        this.consumed.delete(id)
      }
    }
    // All endpoint grabs are resolved before considering a new pair.
    for (const { id, pinch, palm, visible } of closed) {
      if (!visible) continue
      if (!this.pinches.has(id)) {
        this.pinches.add(id)
        if (this.grab(id, pinch, clamp(palm * .38, .022, .049))) this.consumed.add(id)
      }
      this.move(id, pinch)
    }
    const free = closed.filter(t => t.visible && !this.holds.has(t.id))
    if (!this.draft && free.length === 2 && free.every(t => inside(t.pinch))
      && !free.some(t => this.consumed.has(t.id)) && dist(free[0].pinch, free[1].pinch) >= minLength) {
      const [left, right] = free.sort((a, b) => a.pinch.x - b.pinch.x)
      this.begin(right.id, left.pinch, right.pinch, left.id)
      this.consumed.add(left.id)
      this.consumed.add(right.id)
    }
    const active = new Set()
    for (const hand of tracks) {
      if (!hand.visible || hand.editing) continue
      hand.tips.forEach((p, i) => {
        const id = finger(hand.id, i)
        active.add(id)
        if (hand.fresh) this.strokes.reset(id)
        this.sweep(id, p, time, gapMs)
      })
    }
    for (const key of this.strokes.fingers.keys()) {
      if (String(key).startsWith('hand') && !active.has(key)) this.strokes.reset(key)
    }
  }

  stopHands() {
    for (const id of this.pinches) this.release(id, true)
    this.pinches.clear()
    this.consumed.clear()
    this.strokes.reset()
  }
}
