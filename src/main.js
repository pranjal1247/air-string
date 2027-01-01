import './style.css'
import { Camera, capture } from './camera.js'
import { H, cameraMap } from './geometry.js'
import { Hands, gesture } from './hands.js'
import { Instrument } from './instrument.js'
import { Piano } from './piano.js'
import { pointerInput } from './pointer.js'
import { View } from './view.js'

const el = id => document.getElementById(id)
const canvas = el('stage')
const video = el('webcam')
const help = el('help')
const classes = document.body.classList
const piano = new Piano()
const hands = new Hands()
let camera, phase = 'off', idleTimer, noticeTimer
let clearAt, lastHand, gapMs = gesture.lostMs, searching = false
const instrument = new Instrument({
  strike(event) {
    piano.strike(event)
    view.strike(event)
  },
  bend: (id, pitch) => piano.bend(id, pitch),
  silence() {
    piano.silence()
    view.hits = []
  },
  changed: refresh,
})
const view = new View(canvas, el('ambient'), el('tips'), instrument)
const redraw = () => { view.dirty = true }

function notice(message, duration = 5200) {
  clearTimeout(noticeTimer)
  el('notice').textContent = message
  el('notice').hidden = !message
  noticeTimer = setTimeout(() => { el('notice').hidden = true }, duration)
}

function refresh() {
  redraw()
  el('undo').disabled = !instrument.undoStack.length && !instrument.draft
  el('clear').disabled = !instrument.strings.length && !instrument.draft
  const empty = instrument.strings.length === 0
  el('compatibility').hidden = !searching || phase !== 'live'
  el('hint').textContent = searching ? 'Show an open hand and wrist in good light' : {
    off: empty ? 'Drag to draw a string' : 'Drag across the strings to play',
    request: 'Allow camera access to play with your hands',
    loading: 'Loading hand tracking…',
    live: empty ? 'Pinch with both hands to make a string' : 'Sweep a fingertip across a string',
    fallback: empty ? 'Pinch with both hands to make a string' : 'Sweep a fingertip across a string',
  }[phase]
  const count = instrument.strings.length
  el('status').textContent = count + (count === 1 ? ' string. ' : ' strings. ') + el('hint').textContent
}

function wake() {
  classes.remove('idle')
  clearTimeout(idleTimer)
  if (!searching && classes.contains('tracking')) idleTimer = setTimeout(() => classes.add('idle'), 2800)
}

function setPhase(state) {
  phase = state
  const running = state === 'live' || state === 'fallback'
  searching = false
  lastHand = running ? performance.now() : undefined
  classes.toggle('tracking', running)
  el('camera').setAttribute('aria-pressed', state !== 'off')
  el('camera').querySelector('span').textContent = state === 'off' ? 'Start camera' : running ? 'Stop camera' : 'Cancel'
  if (state === 'fallback') notice('Using compatibility mode for hand tracking.', 3200)
  wake()
  refresh()
}

function forgetHands() {
  hands.tracks = []
  instrument.stopHands()
  view.trails.clear()
  clearAt = undefined
  gapMs = gesture.lostMs
  redraw()
}

function stopCamera() {
  camera?.stop()
  camera = null
  forgetHands()
  piano.silence()
  setPhase('off')
}

function processFrame({ time, landmarks, labels }) {
  if (help.open || document.hidden) return
  const { width, height } = view
  const project = cameraMap(video.videoWidth, video.videoHeight, width, height)
  const tracks = hands.read(landmarks, labels, time, project, height / (width * H), gapMs)
  instrument.hands(tracks, time, gapMs)
  view.observe(tracks)
  const now = performance.now()
  // The next capture must wait for this inference to finish. Allow that
  // measured delay without treating a missing hand as a continuous stroke.
  gapMs = Math.min(capture.staleMs, Math.max(gesture.lostMs, now - time + 65))
  clearAt = now + Math.max(250, gapMs)
  if (tracks.some(hand => hand.visible)) lastHand = now
}

function unlock() {
  piano.start().catch(() => notice('Audio is blocked. Allow sound in this browser and try again.'))
}

el('camera').onclick = e => {
  if (camera) return stopCamera()
  unlock()
  if (e.detail) el('camera').blur()
  notice('')
  setPhase('request')
  camera = new Camera(video, processFrame, setPhase, message => {
    stopCamera()
    notice(message, 8000)
  })
  camera.start()
}

el('compatibility').onclick = () => {
  forgetHands()
  camera?.useFallback()
}

const cancelPointers = pointerInput(canvas, instrument, unlock, redraw)
function edit(fn) {
  cancelPointers()
  fn()
}
el('demo').onclick = () => edit(() => instrument.layout(true))
el('clear').onclick = () => edit(() => instrument.layout(false))
el('undo').onclick = () => {
  if (instrument.draft) {
    cancelPointers()
    instrument.discard()
  } else edit(() => instrument.undo())
}
function toggleLabel(id, on, offTitle, onTitle, key) {
  const label = on ? onTitle : offTitle
  el(id).setAttribute('aria-pressed', on)
  el(id).setAttribute('aria-label', label)
  el(id).title = label + ' (' + key + ')'
}
el('sound').onclick = () => {
  unlock()
  piano.mute(!piano.muted)
  toggleLabel('sound', piano.muted, 'Mute', 'Unmute', 'M')
}
el('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    notice('Fullscreen is unavailable in this browser.')
  }
}
document.onfullscreenchange = () => toggleLabel('fullscreen', !!document.fullscreenElement, 'Fullscreen', 'Exit fullscreen', 'F')

el('guide').onclick = () => {
  cancelPointers()
  forgetHands()
  help.showModal()
}
el('close').onclick = () => help.close()
help.onclick = e => {
  if (e.target === help) {
    const r = help.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) help.close()
  }
}
help.onclose = wake

for (const id of ['sensitivity', 'smoothing']) {
  const input = el(id)
  try { input.value = localStorage.getItem('air.' + id) ?? input.value } catch { /* storage disabled */ }
  const update = () => {
    const n = Number(input.value)
    if (id === 'sensitivity') {
      gesture.close = n / 100
      gesture.open = gesture.close + .17
    } else gesture.smoothingMs = n
    input.parentElement.querySelector('output').value = n + (id === 'sensitivity' ? '%' : ' ms')
  }
  input.oninput = update
  input.onchange = () => {
    try { localStorage.setItem('air.' + id, input.value) } catch { /* session only */ }
  }
  update()
}

window.addEventListener('keydown', e => {
  wake()
  if (help.open || e.repeat || e.altKey) return
  const key = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && key !== 'z') return
  const action = { m: 'sound', f: 'fullscreen', z: 'undo', c: 'clear', d: 'demo', '?': 'guide' }[key]
  if (action) {
    e.preventDefault()
    el(action).click()
  } else if (/^[1-8]$/.test(key)) {
    unlock()
    instrument.play(Number(key) - 1)
  } else if (key === 'escape') cancelPointers()
})
window.addEventListener('pointermove', wake)
window.addEventListener('pointerdown', wake)
window.addEventListener('pagehide', stopCamera)
window.addEventListener('blur', cancelPointers)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    forgetHands()
    piano.silence()
  }
})
window.addEventListener('resize', () => {
  cancelPointers()
  forgetHands()
  view.resize()
})
function animate(now) {
  if (clearAt && now > clearAt) forgetHands()
  const waiting = lastHand !== undefined && now - lastHand > 2200 && !help.open
  if (searching !== waiting) {
    searching = waiting
    wake()
    refresh()
  }
  view.draw(now)
  requestAnimationFrame(animate)
}
refresh()
requestAnimationFrame(animate)
document.fonts.load('500 14px "IBM Plex Mono"').then(() => {
  view.resting = null
  redraw()
})
piano.prepare(new URL('piano/', document.baseURI)).then(missing => {
  if (missing) notice('Some piano samples are missing. Using the nearest available notes.')
}).catch(error => notice(error.message, 10000))
