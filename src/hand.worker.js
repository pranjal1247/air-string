// Adapted from the MediaPipe Authors' hand-landmarker.worker.ts and
// base-worker.ts, Copyright 2026 The MediaPipe Authors, Apache-2.0.
// One caller, one outstanding frame, local fileset and VIDEO only.
import { createDetector, detect } from './landmarker.js'

let detector
// MediaPipe uses self.import for module workers. Restore the factory even
// on cached imports, as in Google's module worker example.
self.import = async url => {
  const module = await import(/* @vite-ignore */ url)
  self.ModuleFactory ??= module.default
  return module
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      detector = await createDetector(data.base, true)
      self.postMessage({ type: 'ready' })
    } else {
      const start = performance.now()
      const result = detect(detector, data.bitmap, data.time)
      const inferenceMs = performance.now() - start
      self.postMessage({ type: 'result', time: data.time, inferenceMs, ...result })
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message })
  } finally {
    data.bitmap?.close()
  }
}
