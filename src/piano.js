import { roots } from './samples.js'
import { pitch } from './geometry.js'

const rate = semitones => 2 ** (semitones / 12)
const maxVoices = 32

// Skip encoder padding and near-silence, preserving 2 ms before the attack.
function onset(buffer) {
  const samples = buffer.getChannelData(0)
  const stop = Math.min(samples.length, buffer.sampleRate * .15)
  for (let i = 0; i < stop; ++i) {
    if (Math.abs(samples[i]) > .0015) return Math.max(0, i / buffer.sampleRate - .002)
  }
  return 0
}

export class Piano {
  samples = []
  voices = new Set()
  muted = false

  async prepare(url) {
    const decoder = new OfflineAudioContext(2, 1, 44100)
    const results = await Promise.allSettled(roots.map(async ({ midi, file }) => {
      const response = await fetch(new URL(file, url))
      if (!response.ok) throw new Error('Missing ' + file)
      const buffer = await decoder.decodeAudioData(await response.arrayBuffer())
      this.samples.push({ midi, buffer, offset: onset(buffer) })
    }))
    if (!this.samples.length) throw new Error('Piano samples unavailable. Check your connection and reload the page.')
    return results.filter(r => r.status === 'rejected').length
  }

  async start() {
    // Called synchronously from a user gesture, before any permission prompt.
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' })
      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -13
      compressor.knee.value = 10
      compressor.ratio.value = 8
      compressor.attack.value = .002
      compressor.release.value = .17
      this.master = ctx.createGain()
      this.master.gain.value = this.muted ? 0 : .78
      this.input = compressor
      compressor.connect(this.master).connect(ctx.destination)
    }
    if (this.ctx.state !== 'running') await this.ctx.resume()
  }

  mute(muted) {
    this.muted = muted
    if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : .78, this.ctx.currentTime, .006)
    if (muted) this.silence()
  }

  strike({ string, strength }) {
    if (!this.ctx || this.muted || !this.samples.length) return
    const raw = pitch(string)
    const target = Math.round(raw)
    const root = this.samples.reduce((best, sample) =>
      Math.abs(sample.midi - target) < Math.abs(best.midi - target) ? sample : best)
    if (this.voices.size >= maxVoices) this.fade(this.voices.values().next().value)
    const now = this.ctx.currentTime
    const source = this.ctx.createBufferSource()
    const amp = this.ctx.createGain()
    source.buffer = root.buffer
    source.playbackRate.value = rate(target - root.midi)
    const peak = .58 * strength
    amp.gain.setValueAtTime(0, now)
    amp.gain.linearRampToValueAtTime(peak, now + .0015)
    amp.gain.setTargetAtTime(0, now + 2.2, .8)
    source.connect(amp).connect(this.input)
    const voice = { id: string.id, source, amp, bias: target - raw - root.midi }
    this.voices.add(voice)
    source.onended = () => {
      this.voices.delete(voice)
      source.disconnect()
      amp.disconnect()
    }
    source.start(now, root.offset)
    source.stop(now + 7)
  }

  bend(id, raw) {
    for (const v of this.voices) {
      if (v.id === id) {
        v.source.playbackRate.setTargetAtTime(rate(raw + v.bias), this.ctx.currentTime, .017)
      }
    }
  }

  fade(voice) {
    const now = this.ctx.currentTime
    const gain = voice.amp.gain
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(0, now, .009)
    voice.source.stop(now + .055)
    this.voices.delete(voice)
  }

  silence() {
    for (const voice of this.voices) this.fade(voice)
  }
}
