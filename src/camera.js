export const capture = {
  fps: 30, inferenceWidth: 768, staleMs: 180,
}

function release(stream) {
  stream?.getTracks().forEach(track => track.stop())
}

export class Camera {
  stopped = false
  busy = false
  lastTime = -Infinity
  lastFrame = -1
  latest = -Infinity
  inputWidth = capture.inferenceWidth
  slowFrames = 0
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
    console.warn('Using main-thread hand detection', reason)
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
    this.schedule()
  }

  schedule() {
    const v = this.video
    this.frameId = v.requestVideoFrameCallback
      ? v.requestVideoFrameCallback(this.tick)
      : requestAnimationFrame(this.tick)
  }

  cancelFrame() {
    if (this.frameId === undefined) return
    if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.frameId)
    else cancelAnimationFrame(this.frameId)
    this.frameId = undefined
  }

  tick = (now, metadata) => {
    if (this.stopped) return
    this.schedule()
    const video = this.video
    const frame = metadata?.mediaTime ?? video.currentTime
    if (frame === this.lastFrame || video.readyState < 2) return
    this.lastFrame = frame
    this.latest = now
    this.pump()
  }

  pump() {
    // Remember only the timestamp of the newest frame. If a frame arrived
    // during inference, sample the current video immediately on completion.
    const now = this.latest
    if (this.stopped || this.busy || document.hidden || now - this.lastTime < 1000 / capture.fps - 5
      || performance.now() - now > 80) return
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

  async send(time) {
    const worker = this.worker
    const video = this.video
    let bitmap
    try {
      const width = Math.min(this.inputWidth, video.videoWidth)
      bitmap = await createImageBitmap(video, {
        resizeWidth: width, resizeHeight: Math.round(width * video.videoHeight / video.videoWidth),
        resizeQuality: 'low',
      })
      if (this.stopped || this.worker !== worker || performance.now() - time > capture.staleMs) {
        this.busy = false
        bitmap.close()
        return
      }
      worker.postMessage({ type: 'frame', time, bitmap }, [bitmap])
      this.timer = setTimeout(() => this.useFallback(new Error('Frame timed out')), 3000)
    } catch (e) {
      bitmap?.close()
      this.useFallback(e)
    }
  }

  finish(result) {
    this.busy = false
    // Allow for startup compilation and occasional spikes. Reduce upload cost
    // only if the detector is consistently missing its frame budget.
    this.slowFrames = result.inferenceMs > 1000 / capture.fps ? this.slowFrames + 1 : 0
    if (this.slowFrames === 8) this.inputWidth = Math.min(544, this.inputWidth)
    if (!this.stopped && performance.now() - result.time <= capture.staleMs) this.onFrame(result)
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
