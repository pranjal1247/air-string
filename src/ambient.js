// A stationary field of fine threads and light flecks, drawn only at resize.
// This canvas is hidden entirely while the camera is on.
export function drawAmbient(canvas, width, height, dpr) {
  const c = canvas.getContext('2d')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  c.scale(dpr, dpr)
  let seed = 631
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const tau = 2 * Math.PI
  const light = (x, y, radius, color) => {
    const g = c.createRadialGradient(x, y, 0, x, y, radius)
    g.addColorStop(0, color)
    g.addColorStop(1, 'transparent')
    c.fillStyle = g
    c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
  }

  c.globalCompositeOperation = 'lighter'
  for (let i = 0; i < width * height / 2450; i++) {
    const x = random() * width, y = random() * height
    const k = random() ** 3
    c.fillStyle = 'rgba(190,212,255,' + (.07 + .44 * k) + ')'
    c.beginPath()
    c.arc(x, y, .38 + .6 * k, 0, tau)
    c.fill()
    if (k > .87) light(x, y, 6, '#879cff27')
  }

  const veil = c.createLinearGradient(0, 0, width, 0)
  for (const [p, color] of [[0,'#33dfff'], [.15,'#439cff'], [.29,'#665dff99'],
    [.45,'#8282ff18'], [.56,'#9887ff24'], [.72,'#8f6fffbb'], [.9,'#ae66ff'], [1,'#fe82ce']]) {
    veil.addColorStop(p, color)
  }
  function thread(x, t, layer) {
    const wave = Math.cos((x + .03) * tau * 1.24 + t * 1.8 + layer * 1.6)
    const fold = Math.sin((x - .05) * tau * 2.35 - t * 1.25 + layer * 2)
    return height * (.926 - .09 * wave + .052 * fold + t * .089 + layer * .025)
  }
  for (let layer = 0; layer < 2; layer++) {
    c.strokeStyle = veil
    for (let i = 0; i <= 54; i++) {
      const t = i / 54 - .5
      c.globalAlpha = (.03 + .087 * Math.pow(Math.cos(Math.PI * t), 2)) / (layer + 1)
      c.lineWidth = .48 + random() * .35
      c.beginPath()
      for (let x = 0; x <= width + 3; x += 3) {
        c.lineTo(x, thread(x / width, t, layer))
      }
      c.stroke()
    }
  }
  for (let i = 0; i < width * 2.2; i++) {
    const x = random()
    const y = thread(x, random() - .5, 0) + (random() - .5) * height * random() * .26
    const r = random() ** 5
    c.globalAlpha = random() * .66
    c.fillStyle = veil
    c.beginPath()
    c.arc(x * width, y, .33 + .8 * r, 0, tau)
    c.fill()
    if (r > .8) light(x * width, y, 6, x < .5 ? '#4ec5ff66' : '#ae8cff66')
  }
  c.globalAlpha = 1
  c.globalCompositeOperation = 'source-over'
}
