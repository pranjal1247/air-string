import { clamp, dist, mix } from './geometry.js'

export const gesture = {
  close: .40, open: .57, lostMs: 145, smoothingMs: 55, quietMs: 90,
}

const tips = [4, 8, 12, 16, 20]
function center(points) {
  let x = 0, y = 0
  for (const p of points) {
    x += p.x
    y += p.y
  }
  return { x: x / points.length, y: y / points.length }
}

function measure(points, label, aspect) {
  const metric = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * aspect)
  const palm = Math.max(metric(points[0], points[9]), metric(points[5], points[17]), .01)
  const [a, b, c] = [points[4], points[8], points[12]]
  return {
    label, palm,
    center: center([0, 5, 9, 13, 17].map(i => points[i])),
    spread: Math.max(metric(a, b), metric(b, c), metric(a, c)) / palm,
    tips: tips.map(i => points[i]),
  }
}

// A moving palm predicts its next center. Handedness is only a tie-breaker
// as the model can change its mind when some fingers are hidden.
function cost(track, detection, time) {
  const predict = Math.min(65, time - track.time)
  const target = {
    x: track.center.x + track.vx * predict,
    y: track.center.y + track.vy * predict,
  }
  const displacement = dist(target, detection.center)
  if (displacement > Math.max(.22, track.palm * 2.8)) return Infinity
  const mismatch = detection.label && track.label && detection.label !== track.label
  return displacement + (mismatch ? .075 : 0) + Math.abs(detection.palm - track.palm) * .35
}

function assign(tracks, detections, time) {
  // At most two hands. Try all valid one-to-one matches including a new hand.
  let best = Infinity, matches = []
  function search(picked, score) {
    if (score >= best) return
    if (picked.length === detections.length) {
      best = score
      matches = picked
      return
    }
    for (const track of tracks) {
      if (!picked.includes(track)) {
        search([...picked, track], score + cost(track, detections[picked.length], time))
      }
    }
    search([...picked, null], score + .28)
  }
  search([], 0)
  return matches
}

function update(track, detection, time) {
  const dt = time - track.time
  track.fresh = !track.visible || dt <= 0
  const velocity = axis => track.fresh ? 0 : clamp(
    (detection.center[axis] - track.center[axis]) / dt, -.002, .002)
  track.vx = velocity('x')
  track.vy = velocity('y')
  track.center = detection.center
  track.label = detection.label
  track.palm = detection.palm
  track.visible = true
  track.time = time
  track.tips = detection.tips.map((p, i) => {
    if (track.fresh) return p
    const old = track.tips[i]
    const speed = dist(p, old) * 1000 / dt
    const tau = gesture.smoothingMs / (1 + 15 * speed)
    return mix(old, p, 1 - Math.exp(-dt / tau))
  })

  const ratio = detection.spread
  if (!track.closed && ratio <= gesture.close) {
    track.closed = true
    track.openFrames = 0
  }
  if (track.closed) {
    // Freeze the last good anchor during a possible release. This prevents
    // the opening fan of fingers from tugging a tuned note out of place.
    track.openFrames = ratio > gesture.open ? track.openFrames + 1 : 0
    if (track.openFrames >= 2) {
      track.closed = false
      track.quietUntil = time + gesture.quietMs
    }
    if (!track.openFrames) track.pinch = center(track.tips.slice(0, 3))
  }
  track.editing = track.closed || time < track.quietUntil || ratio < gesture.close + .09
  return track
}

export class Hands {
  tracks = []
  next = 0

  read(landmarks, labels, time, project = p => p, aspect = 1, gapMs = gesture.lostMs) {
    const detections = []
    landmarks.slice(0, 2).forEach((points, i) => {
      if ([0, 5, 9, 13, 17, ...tips].every(k =>
        Number.isFinite(points[k]?.x) && Number.isFinite(points[k]?.y))) {
        detections.push(measure(points.map(p => p && project(p)), labels[i], aspect))
      }
    })
    const recent = this.tracks.filter(h => time - h.time <= (h.visible ? gapMs : gesture.lostMs))
    const matches = assign(recent, detections, time)
    const active = detections.map((d, i) => update(matches[i] || {
      id: 'hand' + this.next++, closed: false, quietUntil: 0,
    }, d, time))
    for (const h of recent) {
      if (active.length === 2) break
      if (!matches.includes(h)) {
        h.visible = false
        active.push(h)
      }
    }
    this.tracks = active
    return this.tracks
  }
}
