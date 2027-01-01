export const capture = {
  fps: 30, inferenceWidth: 768, staleMs: 400,
}

function release(stream) {
  stream?.getTracks().forEach(track => track.stop())
}

export class Camera {
  stopped = false
  busy = false
  lastTime = -Infinity
  pending = false
  inputWidth = capture.inferenceWidth
  slowFrames = 0
  misses = 0
  tallInput = false
  fallback = false

  constructor(video, onFrame, status, failure) {
    this.video = video
    this.onFrame = onFrame
    this.status = status
    this.failure = failure
    this.base = new URL('vision/', document.baseURI).href
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      return this.failure('Camera needs localhost or HTTPS. You can still drag across the strings.')
    }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 },
          frameRate: { ideal: capture.fps } },
        audio: false,
      })
    } catch (e) {
      if (!this.stopped) {
        const message = e.name === 'NotAllowedError'
          ? 'Camera access denied. Allow camera access in your browser and try again.'
          : 'Camera unavailable. Check that it’s connected and free, then try again.'
        this.failure(message)
      }
      return
    }
    if (this.stopped) return release(stream)
    this.stream = stream
    stream.getVideoTracks()[0].onended = () => {
      if (!this.stopped) this.failure('Camera disconnected. Reconnect it and start again.')
    }
    this.status('loading')
    this.video.srcObject = stream
    try {
      await this.video.play()
      if (this.stopped) return
      await this.loadWorker()
      if (!this.stopped) this.ready()
    } catch (e) {
      if (!this.stopped) {
        if (this.video.paused) this.failure('Could not play the camera feed. Please try again.')
        else this.useFallback(e)
      }
    }
  }

  loadWorker() {
    if (!globalThis.createImageBitmap || !globalThis.OffscreenCanvas) {
      throw new Error('No worker video support')
    }
    return new Promise((resolve, reject) => {
      const worker = this.worker = new Worker(new URL('./hand.worker.js', import.meta.url), { type: 'module' })
      this.cancelLoad = reject
      this.timer = setTimeout(() => reject(new Error('Tracker initialization timeout')), 30000)
      const fail = error => {
        if (this.cancelLoad) reject(error)
        else this.useFallback(error)
      }
      worker.onerror = event => {
        event.preventDefault()
        fail(new Error(event.message))
      }
      worker.onmessageerror = () => fail(new Error('Frame transfer failed'))
      worker.onmessage = ({ data }) => {
        if (this.stopped || this.worker !== worker) return
        clearTimeout(this.timer)
        if (data.type === 'ready') {
          this.cancelLoad = null
          resolve()
        } else if (data.type === 'result') {
          this.finish(data)
        } else {
          fail(new Error(data.message))
        }
      }
      worker.postMessage({ type: 'init', base: this.base })
    })
  }

  async useFallback(reason) {
    if (this.stopped || this.fallback) return
    this.fallback = true
    this.worker?.terminate()
    this.worker = null
    clearTimeout(this.timer)
    this.cancelFrame()
    this.busy = true
    this.status('loading')
    if (reason) console.warn('Using main-thread hand detection', reason)
    try {
      const { createDetector, detect } = await import('./landmarker.js')
      if (this.stopped) return
      const detector = await createDetector(this.base, false)
      if (this.stopped) return detector.close()
      this.detector = detector
      this.detect = detect
      this.busy = false
      this.ready()
    } catch (error) {
      this.modelError(error)
    }
  }

  modelError(error) {
    if (this.stopped) return
    console.error(error)
    this.failure('Hand tracking failed. Check your connection and try again, or drag across the strings to play.')
  }

  ready() {
    this.status(this.fallback ? 'fallback' : 'live')
    this.lastCallback = -Infinity
    this.lastFrame = -1
    this.videoId = this.video.requestVideoFrameCallback?.(this.tick)
    this.pollId = requestAnimationFrame(this.poll)
  }

  cancelFrame() {
    if (this.videoId !== undefined) this.video.cancelVideoFrameCallback?.(this.videoId)
    cancelAnimationFrame(this.pollId)
    this.pending = false
  }

  tick = () => {
    if (this.stopped) return
    this.videoId = this.video.requestVideoFrameCallback(this.tick)
    this.lastCallback = performance.now()
    this.queueFrame()
  }

  // Some browsers keep playing a MediaStream without delivering frame
  // callbacks. Follow the playback clock until notifications resume.
  poll = () => {
    if (this.stopped) return
    this.pollId = requestAnimationFrame(this.poll)
    if (performance.now() - this.lastCallback > 200 && this.video.currentTime !== this.lastFrame) {
      this.queueFrame()
    }
  }

  queueFrame() {
    const video = this.video
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight || document.hidden) return
    this.lastFrame = video.currentTime
    this.pending = true
    this.pump()
  }

  pump() {
    // Sample the current video once the detector is free. A callback's
    // timestamp can be much older than the pixels we actually read.
    const now = performance.now()
    if (this.stopped || this.busy || !this.pending || document.hidden
      || now - this.lastTime < 1000 / capture.fps - 5) return
    this.pending = false
    this.busy = true
    this.lastTime = now
    if (this.worker) this.send(now)
    else {
      try {
        this.finish({ time: now, ...this.detect(this.detector, this.video, now) })
      } catch (e) {
        this.modelError(e)
      }
    }
  }

  snapshot() {
    const video = this.video
    const width = Math.min(this.inputWidth, video.videoWidth)
    const aspect = video.videoHeight / video.videoWidth
    if (!this.surface) {
      return createImageBitmap(video, {
        resizeWidth: width, resizeHeight: Math.round(width * aspect), resizeQuality: 'low',
      })
    }
    // Also try a 4:3 input for small hands in a wide feed. Preserve both
    // edges and map the normalized results back onto the original video.
    const height = Math.round(width * (this.tallInput ? Math.max(aspect, .75) : aspect))
    const { canvas } = this.surface
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    this.surface.drawImage(video, 0, 0, width, height)
    return createImageBitmap(canvas)
  }

  async send(time) {
    const worker = this.worker
    let bitmap
    try {
      this.timer = setTimeout(() => this.useFallback(new Error('Frame timed out')), 3000)
      bitmap = await this.snapshot()
      if (this.stopped || this.worker !== worker) {
        bitmap.close()
        return
      }
      worker.postMessage({ type: 'frame', time, bitmap }, [bitmap])
    } catch (e) {
      bitmap?.close()
      this.useFallback(e)
    }
  }

  finish(result) {
    this.busy = false
    if (this.stopped || document.hidden) return
    const elapsed = performance.now() - result.time
    // Allow for startup compilation and occasional spikes. Reduce upload cost
    // only if the detector is consistently missing its frame budget.
    this.slowFrames = elapsed > 1000 / capture.fps ? this.slowFrames + 1 : 0
    if (this.slowFrames === 5) this.inputWidth = Math.min(544, this.inputWidth)
    this.misses = result.landmarks.length ? 0 : this.misses + 1
    if (this.worker && this.misses >= 6) {
      // Some browsers transfer blank video bitmaps without an error.
      // Retry through a 2D canvas without interrupting the visible feed.
      this.surface ??= document.createElement('canvas').getContext('2d', { alpha: false })
      this.tallInput = !this.tallInput
      this.misses = 0
    }
    if (elapsed <= capture.staleMs) this.onFrame(result)
    if (this.worker) this.pump()
  }

  stop() {
    this.stopped = true
    this.cancelFrame()
    clearTimeout(this.timer)
    this.cancelLoad?.(new Error('Stopped'))
    this.worker?.terminate()
    release(this.stream)
    this.video.pause()
    this.video.srcObject = null
    this.detector?.close()
  }
}
