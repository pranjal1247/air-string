import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

const fixture = readFileSync('.cache/right_hands.jpg').toString('base64')

// Test instrumentation only. Exercise native audio graphs, the real WASM model
// and a browser MediaStream while never opening a physical capture device.
async function open(page, mode = 'video') {
  const errors = []
  const site = new URL('./', test.info().project.use.baseURL).href
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => {
    if (r.url().startsWith('http') && !r.url().startsWith(site)) errors.push('External request ' + r.url())
  })
  await page.addInitScript(({ image, mode }) => {
    const stats = window.stats = {
      sources: [], samples: [], tracks: [], constraints: [], times: [], results: [],
      maxPending: 0, pending: 0, workers: 0, stopped: 0, peak: 0, contexts: [], send: [], raf: [],
    }
    const decode = BaseAudioContext.prototype.decodeAudioData
    BaseAudioContext.prototype.decodeAudioData = async function (data) {
      const buffer = await decode.call(this, data)
      stats.samples.push(buffer.duration)
      return buffer
    }
    window.AudioContext = class extends AudioContext {
      constructor(options) {
        super(options)
        stats.contexts.push(this)
      }
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      stats.sources.push({ node: this, rate: this.playbackRate.value, offset: args[1] })
      return start.apply(this, args)
    }
    const connect = GainNode.prototype.connect
    GainNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        const analyser = this.context.createAnalyser()
        const values = new Float32Array(analyser.fftSize)
        connect.call(this, analyser)
        const poll = () => {
          analyser.getFloatTimeDomainData(values)
          stats.peak = Math.max(stats.peak, ...values)
          requestAnimationFrame(poll)
        }
        poll()
      }
      return connect.call(this, target, ...rest)
    }
    if (mode === 'stalled') {
      // The video still plays when a browser stops issuing frame notifications.
      HTMLVideoElement.prototype.requestVideoFrameCallback = () => 0
    }
    if (mode === 'blank') {
      // Simulate a browser successfully transferring empty video bitmaps.
      const nativeBitmap = window.createImageBitmap
      window.createImageBitmap = (source, ...args) => nativeBitmap(
        source instanceof HTMLVideoElement ? document.createElement('canvas') : source, ...args)
    }
    window.Worker = class extends Worker {
      constructor(...args) {
        if (mode === 'fallback') throw new Error('Worker unavailable for test')
        super(...args)
        stats.workers++
        this.addEventListener('message', ({ data }) => {
          if (data.type === 'result') {
            stats.pending--
            stats.results.push({ points: data.landmarks, time: data.time, elapsed: performance.now() - data.time, inference: data.inferenceMs })
          }
        })
      }
      set onmessage(listener) {
        super.onmessage = event => {
          if (mode === 'slow' && event.data.type === 'result') setTimeout(() => listener(event), 195)
          else listener(event)
        }
      }
      postMessage(data, ...args) {
        if (data.type === 'frame') {
          stats.times.push(data.time)
          stats.send.push(performance.now() - data.time)
          stats.maxPending = Math.max(stats.maxPending, ++stats.pending)
        }
        super.postMessage(data, ...args)
      }
      terminate() {
        stats.stopped++
        stats.pending = 0
        super.terminate()
      }
    }
    navigator.mediaDevices.getUserMedia = async constraints => {
      stats.constraints.push({ ...constraints, audioFirst: stats.contexts.length === 1 })
      if (mode === 'denied') throw new DOMException('Blocked', 'NotAllowedError')
      const img = new Image()
      img.src = 'data:image/jpeg;base64,' + image
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 540
      const c = canvas.getContext('2d')
      const stream = canvas.captureStream(30)
      const [track] = stream.getVideoTracks()
      stats.tracks.push(track)
      if (mode === 'late') {
        await new Promise(resolve => { stats.allow = resolve })
      }
      let nextFrame = 0
      const draw = (now = performance.now()) => {
        if (track.readyState === 'ended') return
        stats.raf.push(now)
        requestAnimationFrame(draw)
        if (now < nextFrame) return
        nextFrame = Math.max(now, nextFrame + 1000 / 30)
        c.fillStyle = '#888'
        c.fillRect(0, 0, 960, 540)
        if (mode === 'empty' && !stats.showHand) return
        if (mode === 'small') {
          // A single, more distant hand at about a quarter of frame height.
          c.drawImage(img, 0, 0, img.width / 2, img.height, 315, 185, 140, 150)
          return
        }
        const h = 440
        const w = h * img.width / img.height
        c.drawImage(img, (960 - w) / 2, 50 + (stats.shift ?? 0), w, h)
      }
      draw()
      return stream
    }
  }, { image: fixture, mode })
  await page.goto(site)
  await expect.poll(() => page.evaluate(() => stats.samples.length)).toBe(20)
  expect(await page.evaluate(() => stats.samples.every(d => d > .4))).toBe(true)
  return errors
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const shots = page => page.evaluate(() => stats.sources.length)
const litFingers = page => page.evaluate(() => {
  const frame = stats.results.at(-1)
  const canvas = document.querySelector('#tips')
  const c = canvas.getContext('2d')
  const scale = Math.max(canvas.width / 960, canvas.height / 540)
  return (frame?.points ?? []).map(hand => hand.filter((_, i) => [4, 8, 12, 16, 20].includes(i)).filter(p => {
    const x = canvas.width * .5 + (.5 - p.x) * 960 * scale
    const y = canvas.height * .5 + (p.y - .5) * 540 * scale
    const patch = c.getImageData(x - 6, y - 6, 12, 12)
    return patch.data.some((v, i) => i % 4 === 3 && v > 225)
  }).length)
})
const hasLights = page => page.evaluate(() => {
  const c = document.getElementById('tips').getContext('2d')
  return c.getImageData(0, 0, 1280, 720).data.some((n, i) => i % 4 === 3 && n > 240)
})
async function drag(page, x, a, y, b, steps = 3) {
  await page.mouse.move(x, a)
  await page.mouse.down()
  await page.mouse.move(y, b, { steps })
  await page.mouse.up()
}

test('play, bend the same voice, mute, undo, draw and keep pitch through resize', async ({ page }) => {
  const errors = await open(page)
  await drag(page, 872, 97, 872, 171)
  await expect.poll(() => shots(page)).toBe(1)
  await expect.poll(() => page.evaluate(() => stats.peak)).toBeGreaterThan(.003)
  await page.keyboard.press('2')
  const initial = await page.evaluate(() => stats.sources.map(s => s.rate))
  expect(initial).toHaveLength(2)
  await drag(page, 1087, 143, 1194, 147)
  await expect.poll(() => page.evaluate(() => stats.sources[0].node.playbackRate.value)).toBeLessThan(initial[0] * .9)
  expect(await page.evaluate(() => stats.sources[1].node.playbackRate.value)).toBeCloseTo(initial[1], 4)
  expect(await shots(page)).toBe(2)
  await button(page, 'Undo').click()
  await button(page, 'Mute').click()
  await page.keyboard.press('1')
  expect(await shots(page)).toBe(2)
  await button(page, 'Unmute').click()
  await drag(page, 370, 100, 370, 526, 1)
  expect(await shots(page)).toBe(6)
  await page.setViewportSize({ width: 900, height: 658 })
  await expect.poll(() => page.evaluate(() => {
    const c = document.getElementById('stage').getContext('2d')
    return c.getImageData(485, 125, 6, 6).data.some((v, i) => i % 4 === 3 && v > 240)
  })).toBe(true)
  await drag(page, 625, 88, 625, 163)
  expect(await shots(page)).toBe(7)
  expect(await page.evaluate(() => stats.sources.at(-1).rate)).toBeCloseTo(initial[0], 4)
  await button(page, 'Clear').click()
  await expect(page.locator('#status')).toHaveText(/^0 strings/)
  await drag(page, 212, 296, 562, 302)
  await expect(page.locator('#status')).toHaveText(/^1 string/)
  await drag(page, 400, 200, 400, 355)
  expect(await shots(page)).toBe(8)
  await button(page, 'Demo layout').click()
  await expect(page.locator('#status')).toHaveText(/^8 strings/)
  await button(page, 'Undo').click()
  await expect(page.locator('#status')).toHaveText(/^1 string/)
  expect(errors).toEqual([])
})

test('help sliders and shortcuts work at small and large viewport sizes', async ({ page }) => {
  const errors = await open(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'How to play').click()
  await page.locator('#sensitivity').press('ArrowRight')
  await page.locator('#smoothing').press('ArrowLeft')
  await expect(page.locator('output').first()).toHaveText('41%')
  await expect(page.locator('output').last()).toHaveText('50 ms')
  await page.keyboard.press('Escape')
  await page.keyboard.press('c')
  await expect(page.locator('#status')).toHaveText(/^0 strings/)
  await page.keyboard.press('d')
  await expect(page.locator('#status')).toHaveText(/^8 strings/)
  await page.setViewportSize({ width: 1440, height: 800 })
  await button(page, 'Fullscreen').click()
  await expect(button(page, 'Exit fullscreen')).toBeVisible()
  await page.keyboard.press('f')
  await expect(button(page, 'Fullscreen')).toBeVisible()
  expect(errors).toEqual([])
})

test('camera denial leaves the pointer and piano usable', async ({ page }) => {
  const errors = await open(page, 'denied')
  await button(page, 'Start camera').click()
  await expect(page.locator('#notice')).toContainText('Camera access denied')
  await expect(button(page, 'Start camera')).toBeEnabled()
  await drag(page, 370, 100, 370, 526)
  expect(await shots(page)).toBe(4)
  expect(await page.evaluate(() => stats.constraints[0])).toMatchObject({ audioFirst: true, audio: false })
  expect(errors).toEqual([])
})

test('worker loads the local model and tracks two hands with one frame in flight, then stops and restarts', async ({ page }, testInfo) => {
  const errors = await open(page)
  const files = []
  page.on('response', r => {
    if (r.ok()) files.push(r.url())
  })
  for (let count = 1; count <= 2; count++) {
    const n = await page.evaluate(() => stats.results.length)
    await button(page, 'Start camera').click()
    await expect(button(page, 'Stop camera')).toBeVisible()
    await expect.poll(() => page.evaluate(from =>
      stats.results.slice(from).filter(r => r.points.length === 2 && r.elapsed < 180).length, n)).toBeGreaterThanOrEqual(5)
    expect(await page.evaluate(() => stats.workers)).toBe(count)
    expect(await page.evaluate(() => stats.maxPending)).toEqual(1)
    expect(await page.evaluate(() => stats.times.every((t, i, a) => !i || t > a[i - 1]))).toBe(true)
    await expect.poll(() => litFingers(page)).toEqual([5, 5])
    if (count === 1) {
      await expect.poll(() => page.evaluate(() => stats.results.length)).toBeGreaterThan(30)
      const metrics = await page.evaluate(() => {
        const timed = stats.results.slice(-30)
        const latency = timed.map(r => r.elapsed).sort((a,b) => a - b)
        return { fps: Math.round(29000 / (timed[29].time - timed[0].time)),
          display: Math.round(1000 * stats.raf.filter(t => t >= timed[0].time).length / (performance.now() - timed[0].time)),
          sending: Math.round(stats.send.slice(-30).sort((a,b) => a-b)[15]),
          inference: Math.round(timed.map(r => r.inference).sort((a,b) => a - b)[15]),
          median: Math.round(latency[15]), p90: Math.round(latency[26]) }
      })
      console.log('Synthetic two-hand feed', metrics)
      await page.screenshot({ path: testInfo.outputPath('tracking.png') })
      const before = await page.evaluate(() => stats.results.length)
      await expect.poll(() => page.evaluate(() => stats.results.length)).toBeGreaterThan(before + 3)
      const silent = await shots(page)
      await page.evaluate(() => { stats.shift = 74 })
      await expect.poll(() => shots(page)).toBeGreaterThan(silent)
    } else {
      await page.setViewportSize({ width: 1100, height: 720 })
      await expect.poll(() => litFingers(page)).toEqual([5, 5])
    }
    await page.mouse.move(50, 100)
    await button(page, 'Stop camera').click()
    expect(await page.evaluate(() => stats.tracks.every(t => t.readyState === 'ended'))).toBe(true)
    expect(await page.evaluate(() => document.querySelector('video').srcObject)).toBe(null)
    expect(await page.evaluate(() => stats.stopped)).toBe(count)
    expect(await page.evaluate(() => stats.constraints.at(-1))).toMatchObject({ audio: false, audioFirst: true })
  }
  expect(files.some(u => u.endsWith('/vision/hand_landmarker.task'))).toBe(true)
  expect(files.some(u => u.endsWith('.wasm'))).toBe(true)
  expect(errors).toEqual([])
})

test('cancelling a pending request releases any late arriving video track', async ({ page }) => {
  const errors = await open(page, 'late')
  await button(page, 'Start camera').click()
  await expect.poll(() => page.evaluate(() => !!stats.allow)).toBe(true)
  await button(page, 'Cancel').click()
  await page.evaluate(() => stats.allow())
  await expect.poll(() => page.evaluate(() => stats.tracks[0].readyState)).toBe('ended')
  expect(await page.evaluate(() => stats.workers)).toBe(0)
  expect(errors).toEqual([])
})

test('missing model fails visibly and releases the camera', async ({ page }) => {
  await page.route('**/hand_landmarker.task', route => route.fulfill({ status: 404, body: '' }))
  const errors = await open(page)
  await button(page, 'Start camera').click()
  await expect(page.locator('#notice')).toContainText('Hand tracking failed')
  await expect(button(page, 'Start camera')).toBeEnabled()
  expect(await page.evaluate(() => stats.tracks[0].readyState)).toBe('ended')
  expect(errors).toEqual([])
})

for (const mode of ['stalled', 'blank', 'small', 'slow']) {
  test('fingers stay playable with ' + mode + ' camera input', async ({ page }) => {
    const errors = await open(page, mode)
    await button(page, 'Start camera').click()
    await expect(button(page, 'Stop camera')).toBeVisible()
    await expect.poll(() => litFingers(page)).toEqual(mode === 'small' ? [5] : [5, 5])
    if (mode !== 'small') {
      const before = await shots(page)
      await page.evaluate(() => { stats.shift = 74 })
      await expect.poll(() => shots(page)).toBeGreaterThan(before)
    }
    expect(await page.evaluate(() => stats.maxPending)).toBe(1)
    expect(errors).toEqual([])
  })
}

test('an empty feed offers compatibility mode without reopening the camera', async ({ page }, testInfo) => {
  const errors = await open(page, 'empty')
  await button(page, 'Start camera').click()
  const retry = button(page, 'Try compatibility mode')
  await expect(retry).toBeVisible()
  await expect(page.locator('#hint')).toContainText('open hand')
  expect(await hasLights(page)).toBe(false)
  await page.screenshot({ path: testInfo.outputPath('looking.png') })
  await retry.click()
  await expect(page.locator('#notice')).toContainText('compatibility mode')
  await page.evaluate(() => { stats.showHand = true })
  await expect.poll(() => hasLights(page)).toBe(true)
  await expect(retry).toBeHidden()
  expect(await page.evaluate(() => stats.constraints.length)).toBe(1)
  expect(await page.evaluate(() => stats.stopped)).toBe(1)
  await page.mouse.move(40, 100)
  await button(page, 'Stop camera').click()
  expect(await page.evaluate(() => stats.tracks[0].readyState)).toBe('ended')
  expect(errors).toEqual([])
})

test('worker failure invokes a functioning main-thread detector', async ({ page }) => {
  const errors = await open(page, 'fallback')
  await button(page, 'Clear').click()
  await button(page, 'Start camera').click()
  await expect(button(page, 'Stop camera')).toBeVisible()
  await expect(page.locator('#notice')).toContainText('compatibility mode')
  // The cleared canvas can only be lit by detected fingertips.
  await expect.poll(() => hasLights(page)).toBe(true)
  await page.mouse.move(40, 100)
  await button(page, 'Stop camera').click()
  expect(await page.evaluate(() => stats.tracks[0].readyState)).toBe('ended')
  expect(errors).toEqual([])
})
