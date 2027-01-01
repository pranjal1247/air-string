import { H, clamp, dist, mix, note, pitch } from './geometry.js'
import { drawAmbient } from './ambient.js'

const tau = Math.PI * 2
const lights = ['#ffba52', '#ff658e', '#bd83ff', '#5de7ff', '#fff7ed']

function dot(c, x, y, r, color) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fill()
}

function glow(c, x, y, size, color, amount = 1) {
  const g = c.createRadialGradient(x, y, 0, x, y, size)
  g.addColorStop(0, color)
  g.addColorStop(.18, color + 'a0')
  g.addColorStop(.45, color + '36')
  g.addColorStop(1, color + '00')
  const alpha = c.globalAlpha
  c.globalAlpha *= amount
  c.fillStyle = g
  c.fillRect(x - size, y - size, 2 * size, 2 * size)
  c.globalAlpha = alpha
}

function bead(c, point, color, size, held) {
  const { x, y } = point
  glow(c, x, y, size * 6.5, color, .66)
  glow(c, x, y, size * 2.7, color)
  dot(c, x, y, size * 1.24, color)
  dot(c, x, y, size * .89, '#ffffff')
  if (held) {
    c.lineWidth = 1
    c.strokeStyle = color + 'b0'
    c.beginPath()
    c.arc(x, y, size * 1.95, 0, tau)
    c.stroke()
  }
}

// Modal response to a localized impulse. Every mode vanishes at both ends.
function modes(hits, length, now) {
  const amplitudes = new Float32Array(9)
  for (const hit of hits) {
    const age = Math.max(0, now - hit.start) / 1000
    const base = clamp(8 + (pitch(hit.string) - 60) * .18, 5.6, 13)
    const magnitude = hit.direction * Math.min(length * .115, 15) * hit.strength
    for (let k = 1; k < amplitudes.length; k++) {
      amplitudes[k] += magnitude * Math.sin(Math.PI * k * hit.u)
        * Math.cos(tau * age * base * k) * Math.exp(-age * (4.4 + k * 1.45)) / k
    }
  }
  return amplitudes
}

function thread(c, a, b, color, weight, hits, now) {
  const length = dist(a, b) || 1
  const nx = (a.y - b.y) / length
  const ny = (b.x - a.x) / length
  c.beginPath()
  c.moveTo(a.x, a.y)
  if (hits.length) {
    const coefficients = modes(hits, length, now)
    const steps = Math.max(35, Math.ceil(length / 4))
    for (let j = 1; j < steps; j++) {
      const u = j / steps
      let d = 0
      for (let k = 1; k < coefficients.length; k++) d += coefficients[k] * Math.sin(k * u * Math.PI)
      c.lineTo(a.x + (b.x - a.x) * u + nx * d, a.y + (b.y - a.y) * u + ny * d)
    }
  }
  c.lineTo(b.x, b.y)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.shadowColor = color
  c.shadowBlur = weight * 11
  c.lineWidth = weight * 4.2
  c.strokeStyle = color + '2b'
  c.stroke()
  c.lineWidth = weight * 2.2
  c.shadowBlur = 5 * weight
  c.strokeStyle = color
  c.stroke()
  c.shadowBlur = 0
  c.lineWidth = weight * 1.15
  c.strokeStyle = '#ffffffeb'
  c.stroke()
}

function burst(c, hit, a, b, now, scale) {
  const age = Math.max(0, now - hit.start) / 1000
  const { x, y } = mix(a, b, hit.u)
  const color = hit.string.color
  const size = (.48 + .52 * hit.strength) * scale
  c.globalAlpha = Math.max(0, 1 - age * 3.3) ** 2
  glow(c, x, y, 42 * size, color)
  glow(c, x, y, 13 * size, '#ffffff')
  c.lineWidth = 1.2 * size
  c.strokeStyle = color
  c.beginPath()
  c.arc(x, y, (3 + 132 * age) * size, 0, tau)
  c.stroke()
  for (const p of hit.particles) {
    if (age >= p.life) continue
    c.globalAlpha = 1 - age / p.life
    const sx = x + p.vx * size * age
    const sy = y + (p.vy + 100 * age) * size * age
    glow(c, sx, sy, 4.8 * size, color)
    dot(c, sx, sy, p.r * size, '#ffffff')
  }
  c.globalAlpha = 1
}

export class View {
  hits = []
  trails = new Map()
  dirty = true

  constructor(canvas, bg, tips, instrument) {
    this.canvas = canvas
    this.bg = bg
    this.c = canvas.getContext('2d')
    this.tips = tips.getContext('2d')
    this.instrument = instrument
    this.resize()
  }

  resize() {
    this.width = this.canvas.clientWidth
    this.height = this.canvas.clientHeight
    const dpr = Math.min(devicePixelRatio, 2)
    this.canvas.width = Math.round(this.width * dpr)
    this.canvas.height = Math.round(this.height * dpr)
    this.c.scale(dpr, dpr)
    this.tips.canvas.width = this.canvas.width
    this.tips.canvas.height = this.canvas.height
    this.tips.scale(dpr, dpr)
    this.tips.lineCap = 'round'
    this.scale = clamp(Math.min(this.width / 1220, this.height / 690), .8, 1.45)
    drawAmbient(this.bg, this.width, this.height, dpr)
    this.trails.clear()
    this.resting = null
    this.dirty = true
  }

  point(p) {
    return { x: p.x * this.width, y: p.y * this.height / H }
  }

  strike(event) {
    this.hits.push({
      ...event, start: performance.now(),
      particles: Array.from({ length: 5 + Math.floor(event.strength * 5) }, () => ({
        vx: (Math.random() - .5) * 220,
        vy: (Math.random() - .5) * 250 - 22,
        r: Math.random() + .7,
        life: .16 + Math.random() * .23,
      })),
    })
    if (this.hits.length > 48) this.hits.shift()
    this.dirty = true
  }

  observe(hands) {
    const now = performance.now()
    const seen = new Set()
    for (const hand of hands) {
      if (!hand.visible) continue
      hand.tips.forEach((p, i) => {
        const id = hand.id + ':' + i
        seen.add(id)
        if (hand.fresh || !this.trails.has(id)) this.trails.set(id, { color: lights[i], points: [] })
        const trail = this.trails.get(id)
        trail.live = true
        trail.points.push({ ...this.point(p), now })
      })
    }
    for (const [id, trail] of this.trails) {
      if (!seen.has(id)) trail.live = false
    }
    // Only editing hands change the string layer.
    this.dirty ||= !!this.instrument.holds.size || this.wasHeld
    this.wasHeld = !!this.instrument.holds.size
  }

  drawTips(now) {
    const c = this.tips
    for (const [id, trail] of this.trails) {
      const { color, points } = trail
        // Retain a live fingertip between slow frames, even after its trail fades.
        while (points.length > (trail.live ? 1 : 0) && now - points[0].now > 190) points.shift()
      if (!points.length) {
        this.trails.delete(id)
        continue
      }
      const tip = points.at(-1)
      const speed = dist(points[0], tip) / Math.max(tip.now - points[0].now, 1)
      const opacity = clamp(speed * 1.9, .04, .95)
      for (let i = 1; speed > .025 && i < points.length; i++) {
        const a = points[i - 1], b = points[i]
        const strength = Math.max(0, 1 - (now - b.now) / 190)
        c.globalAlpha = opacity * strength ** 1.3
        c.strokeStyle = color
        c.lineWidth = (.5 + strength * 2.2) * this.scale
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(b.x, b.y)
        c.stroke()
        c.globalAlpha *= .22
        c.lineWidth += 3
        c.stroke()
      }
      c.globalAlpha = trail.live ? 1 : Math.max(0, 1 - (now - tip.now) / 115)
      glow(c, tip.x, tip.y, 14 * this.scale, color)
      dot(c, tip.x, tip.y, 2.85 * this.scale, color)
      dot(c, tip.x, tip.y, 1.62 * this.scale, '#ffffff')
      c.globalAlpha = 1
    }
  }

  string(c, s, now) {
    const { color } = s
    const a = this.point(s.a), b = this.point(s.b)
    const ah = this.instrument.held(s, 'a'), bh = this.instrument.held(s, 'b')
    const active = ah || bh || s === this.instrument.draft
    const hits = this.hits.filter(hit => hit.string === s)
    const size = this.scale
    const bright = hits.some(h => now - h.start < 145)
    c.globalCompositeOperation = 'lighter'
    thread(c, a, b, color, size * (active || bright ? 1.24 : 1), hits, now)
    bead(c, a, color, (ah ? 6.9 : 4.1) * size, ah)
    bead(c, b, color, (bh ? 6.9 : 4.1) * size, bh)
    for (const hit of hits) burst(c, hit, a, b, now, size)
    c.globalCompositeOperation = 'source-over'
    const [start, end] = a.x < b.x ? [a, b] : [b, a]
    const label = active ? mix(a, b, .5) : { ...start }
    if (!active && end.y < start.y) {
      label.y = Math.max(end.y, start.y - (start.y - end.y) * 32 / Math.max(32, end.x - start.x))
    }
    const fontSize = active ? Math.max(20, size * 23) : clamp(13 * size, 11, 17)
    c.font = '500 ' + fontSize + 'px "IBM Plex Mono", monospace'
    c.textAlign = active ? 'center' : 'left'
    c.fillStyle = active || bright ? '#fff' : color
    c.shadowColor = '#040414'
    c.shadowBlur = 5
    const text = note(pitch(s))
    const offset = (active ? 19 : 13) * size
    const steep = Math.abs(a.y - b.y) > Math.abs(a.x - b.x) * .7
    const side = label.x > this.width - 82 ? -1 : 1
    const dx = active && steep ? side * (fontSize + 17) : active ? 0 : 5
    const x = clamp(label.x + dx, active ? 23 : 5, this.width - 36)
    const y = active && steep ? clamp(label.y + .35 * fontSize, fontSize, this.height - 4)
      : label.y > fontSize + offset ? label.y - offset : label.y + offset + fontSize
    c.fillText(text, x, y)
    c.shadowBlur = 0
  }

  draw(now) {
    if (!this.dirty && !this.hits.length && !this.trails.size && !this.overlay) return
    const { holds, strings, draft } = this.instrument
    if (this.dirty || this.hits.length) {
      this.hits = this.hits.filter(hit => now - hit.start < 845)
      const active = new Set(this.hits.map(h => h.string))
      for (const hold of holds.values()) active.add(hold.string)
      const resting = strings.filter(s => !active.has(s))
      // Rasterize static halos and labels only when membership changes.
      if (this.resting?.length !== resting.length || resting.some((s, i) =>
        s.id !== this.resting[i].id || s.a !== this.resting[i].a || s.b !== this.resting[i].b)) {
        this.c.clearRect(0, 0, this.width, this.height)
        for (const string of resting) this.string(this.c, string, now)
        this.resting = resting.map(({ id, a, b }) => ({ id, a, b }))
      }
      this.active = strings.filter(s => active.has(s))
      this.dirty = false
    }
    this.tips.clearRect(0, 0, this.width, this.height)
    for (const string of this.active) this.string(this.tips, string, now)
    if (draft) this.string(this.tips, draft, now)
    this.drawTips(now)
    this.overlay = this.trails.size || this.active.length || draft
  }
}
