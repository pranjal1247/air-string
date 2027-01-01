import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

export async function createDetector(base, moduleWorker) {
  const vision = await FilesetResolver.forVisionTasks(base + 'wasm', moduleWorker)
  const response = await fetch(base + 'hand_landmarker.task')
  if (!response.ok) throw new Error('Hand model unavailable')
  const modelAssetBuffer = new Uint8Array(await response.arrayBuffer())
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetBuffer, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: .53,
    minHandPresenceConfidence: .5,
    minTrackingConfidence: .5,
  })
}

export function detect(detector, frame, time) {
  const { landmarks, handedness } = detector.detectForVideo(frame, time)
  return { landmarks, labels: handedness.map(categories => categories[0]?.categoryName) }
}
