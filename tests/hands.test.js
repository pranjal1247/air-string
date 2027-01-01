import test from 'node:test'
import assert from 'node:assert/strict'
import { Hands } from '../src/hands.js'
import { Instrument } from '../src/instrument.js'
import { dist, pitch } from '../src/geometry.js'

// All 21 landmarks in the same stage coordinates used by the instrument.
function hand(x, y, ratio = .22, size = .1) {
  const pts = Array.from({ length: 21 }, () => ({ x, y: y + .05 }))
  pts[0] = { x, y: y + .05 + size }
  pts[5].x -= .45 * size
  pts[17].x += .45 * size
  for (const [i, k] of [4, 8, 12, 16, 20].entries()) {
    pts[k] = { x: x + (i - 1) * ratio * size / 2, y }
  }
  return pts
}

function setup() {
  const hands = new Hands(), hits = [], bends = []
  const instrument = new Instrument({ strike: e => hits.push(e), bend: (...a) => bends.push(a) })
  instrument.layout(false)
  let t = 0
  function frame(...detections) {
    const tracks = hands.read(detections, [], t += 33)
    instrument.hands(tracks, t)
    return tracks
  }
  return { frame, hands, instrument, hits, bends }
}

test('two pinches preview once, survive reordering, noisy release and a missing tip, then commit once', () => {
  const { instrument: i, frame, hits } = setup()
  const tracks = frame(hand(.25, .18), hand(.66, .2))
  assert.equal(i.strings.length, 0)
  assert.ok(i.draft)
  const first = tracks[0].id
  const swapped = frame(hand(.67, .2), hand(.24, .18, .47))
  assert.equal(swapped[1].id, first)
  assert.ok(i.draft.a.x < i.draft.b.x)
  frame(hand(.24, .18, .9), hand(.67, .2))
  frame(hand(.24, .18, .23), hand(.67, .2))
  const incomplete = hand(.24, .18)
  incomplete[12] = undefined
  frame(incomplete, hand(.67, .2))
  assert.ok(i.draft)
  frame(hand(.24, .18, .92), hand(.67, .2))
  frame(hand(.24, .18, .94), hand(.67, .2))
  assert.equal(i.draft, null)
  assert.equal(i.strings.length, 1)
  assert.equal(i.holds.size, 1)
  const a = i.strings[0].a
  frame(hand(.18, .24), hand(.77, .21))
  assert.equal(i.draft, null)
  assert.equal(i.strings[0].a, a)
  assert.ok(i.strings[0].b.x > .75)
  frame(hand(.18, .24, 1), hand(.77, .21, 1))
  frame(hand(.18, .24, 1), hand(.77, .21, 1))
  assert.equal(i.holds.size, 0)
  assert.equal(i.strings.length, 1)
  assert.equal(hits.length, 0)
  frame(hand(.36, .31), hand(.69, .31))
  assert.ok(i.draft)
})

test('pinch requires all three tips and scales with palm size', () => {
  const { frame, instrument } = setup()
  const two = hand(.28, .15)
  two[12].x += .09
  assert.equal(frame(two, hand(.72, .15, .35, .055))[0].closed, false)
  assert.equal(instrument.draft, null)
  frame(hand(.28, .15, .35, .16), hand(.72, .15, .35, .055))
  assert.ok(instrument.draft)
})

test('disappearance and return reset motion history immediately and eventually release holds', () => {
  const { frame, hits, instrument: i } = setup()
  i.restore([{ a: { x: .1, y: .24 }, b: { x: .7, y: .24 } }])
  frame(hand(.3, .18, .9))
  frame()
  frame(hand(.3, .30, .9))
  assert.equal(hits.length, 0)
  frame(hand(.3, .17, .9))
  assert.equal(hits.length, 5)
  frame(hand(.1, .24))
  assert.equal(i.holds.size, 1)
  frame()
  assert.equal(i.holds.size, 1)
  for (let k = 0; k < 5; k++) frame()
  assert.equal(i.holds.size, 0)
  frame(hand(.34, .31, .9))
  assert.equal(hits.length, 5)
})

test('slow consecutive detections can pluck, but a dropped hand or a stall breaks the stroke', () => {
  const { hands, hits, instrument } = setup()
  instrument.restore([{ a: { x: .1, y: .24 }, b: { x: .7, y: .24 } }])
  function sample(time, y) {
    const gapMs = 320
    const points = y ? [hand(.3, y, .9)] : []
    const tracks = hands.read(points, [], time, undefined, 1, gapMs)
    instrument.hands(tracks, time, gapMs)
  }
  sample(0, .18)
  sample(255, .31)
  assert.equal(hits.length, 5)
  sample(510)
  sample(765, .18)
  sample(1400, .31)
  assert.equal(hits.length, 5)
})

test('endpoint takes priority. Held string can still ring and bend from an independent hand', () => {
  const { frame, hits, bends, instrument: i } = setup()
  i.restore([{ a: { x: .18, y: .2 }, b: { x: .7, y: .2 } }])
  const s = i.strings[0]
  const fixed = s.a, before = pitch(s)
  frame(hand(.703, .2), hand(.43, .13))
  assert.equal(i.draft, null)
  assert.equal(i.holds.size, 1)
  for (let j = 0; j < 6; j++) frame(hand(.7, .2), hand(.41, .14, 1))
  frame(hand(.41, .26, 1), hand(.7, .2))
  assert.ok(hits.length)
  assert.ok(hits.every(e => e.string.id === s.id))
  const count = hits.length
  frame(hand(.41, .26, 1), hand(.82, .2))
  assert.equal(bends.at(-1)[0], s.id)
  assert.ok(bends.at(-1)[1] < before)
  assert.equal(s.a, fixed)
  assert.equal(hits.length, count)
  assert.ok(dist(s.b, { x: .82, y: .2 }) < .01)
  i.undo()
  assert.equal(i.strings[0].b.x, .7)
})

test('undo cancels a preview and closing on the same frames cannot duplicate it', () => {
  const { instrument: i, frame } = setup()
  frame(hand(.23, .2), hand(.76, .2))
  i.undo()
  frame(hand(.22, .2), hand(.77, .2))
  assert.equal(i.draft, null)
  assert.equal(i.strings.length, 0)
})
