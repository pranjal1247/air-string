// One stage unit is the full width. A fixed landscape metric keeps pitch
// independent of the window, device pixel ratio and camera resolution.
export const H = 9 / 16
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
export const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const inside = p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= H
export const limit = p => ({ x: clamp(p.x, .009, .991), y: clamp(p.y, .009, H - .009) })

// Equivalent to object-fit: cover, object-position: center, scaleX(-1).
export function cameraMap(vw, vh, width, height) {
  const scale = Math.max(width / vw, height / vh)
  const dx = vw * scale / width
  const dy = vh * scale / height
  return ({ x, y }) => ({
    x: .5 + (.5 - x) * dx,
    y: H * (.5 + (y - .5) * dy),
  })
}

export const demo = [
  [.244, .221, .332, .204, '#54ecff'],
  [.214, .345, .338, .334, '#70deff'],
  [.181, .495, .348, .477, '#91c4ff'],
  [.169, .677, .380, .648, '#b7a3ff'],
  [.541, .193, .849, .199, '#ba95ff'],
  [.546, .324, .878, .330, '#d89bff'],
  [.549, .455, .906, .466, '#ff91d8'],
  [.531, .637, .786, .637, '#839fff'],
].map(([x, y, u, v, color]) => ({ a: { x, y: y * H }, b: { x: u, y: v * H }, color }))

export function pitch({ a, b }) {
  // A constant length offset makes short strings easier to tune. This
  // continuous curve gives the preset a G major triad and C add9 voicing.
  return clamp(64 + 22 * Math.log2(.476 / (dist(a, b) + .175)), 36, 93)
}

export function note(midi) {
  const n = Math.round(midi)
  return ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][n % 12] + (Math.floor(n / 12) - 1)
}
