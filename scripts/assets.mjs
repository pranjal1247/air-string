import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { roots } from '../src/samples.js'

const piano = 'https://raw.githubusercontent.com/Tonejs/audio/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander/'
const downloads = [
  ['public/vision/hand_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'],
  ...roots.map(({ file }) => ['public/piano/' + file, piano + file]),
]
if (process.argv.includes('--test')) {
  downloads.push(['.cache/right_hands.jpg', 'https://storage.googleapis.com/mediapipe-assets/right_hands.jpg'])
}

const hashes = JSON.parse(await readFile('scripts/checksums.json', 'utf8'))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function ensureFile([path, url]) {
  if (existsSync(path) && digest(await readFile(path)) === hashes[path]) return
  await mkdir(dirname(path), { recursive: true })
  console.log('Fetching', path)
  for (let i = 0; i < 3; ++i) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(45000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer())
      const hash = digest(bytes)
      if (hash !== hashes[path]) throw new Error('Unexpected file contents')
      await writeFile(path, bytes)
      return
    } catch (e) {
      if (i === 2) throw new Error('Could not provision ' + url + '. Check connectivity and rerun npm run assets.', { cause: e })
      await new Promise(resolve => setTimeout(resolve, 500 * (i + 1)))
    }
  }
}

const runtime = 'node_modules/@mediapipe/tasks-vision/wasm'
await mkdir('public/vision/wasm', { recursive: true })
for (const file of await readdir(runtime)) {
  const from = runtime + '/' + file
  const to = 'public/vision/wasm/' + file
  if (!existsSync(to) || !(await readFile(from)).equals(await readFile(to))) await copyFile(from, to)
}
for (let i = 0; i < downloads.length; i += 5) {
  await Promise.all(downloads.slice(i, i + 5).map(ensureFile))
}
console.log('Local assets verified.')
