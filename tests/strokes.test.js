import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraMap, demo, H, pitch, note } from '../src/geometry.js'
import { Strokes, intensity } from '../src/strokes.js'

function trace(string = { id: 1, a: { x: .1, y: .25 }, b: { x: .6, y: .25 } }) {
  const detector = new Strokes()
  return (time, x, y, id = 'finger') => detector.sample(id, { x, y }, time, [string])
}

test('a fast oblique crossing hits the interpolated point along the finite segment', () => {
  const frame = trace()
  frame(0, .2, .20)
  const [hit] = frame(30, .5, .35)
  assert.ok(Math.abs(hit.u - .4) < 1e-6)
  assert.ok(Math.abs(hit.speed - 5) < 1e-6)
  assert.ok(Math.abs(hit.time - 10) < 1e-6)
  assert.equal(hit.direction, 1)
})

test('finite vertical string rejects swipes beyond the ends and along the line', () => {
  const frame = trace({ a: { x: .5, y: .1 }, b: { x: .5, y: .3 } })
  frame(0, .45, .34)
  assert.equal(frame(32, .65, .34).length, 0)
  assert.equal(frame(65, .65, .05).length, 0)
  assert.equal(frame(97, .38, .05).length, 0)
  frame(124, .38, .2)
  assert.equal(frame(155, .53, .2).length, 1)
})

test('hover, contact without crossing, slow drift and resting jitter stay quiet', () => {
  const frame = trace()
  frame(0, .24, .18)
  for (const [i, y] of [.249, .25, .248, .252, .249, .248, .252, .248, .24].entries()) {
    assert.deepEqual(frame((i + 1) * 19, .25, y), [])
  }
  const slow = trace()
  slow(0, .25, .24)
  assert.equal(slow(100, .25, .247).length, 0)
  assert.equal(slow(200, .3, .253).length, 0)
  assert.equal(slow(300, .3, .265).length, 0)
})

test('crossing the quiet band in multiple frames, rearm, reverse and independent fingers', () => {
  const f = trace()
  f(0, .3, .22)
  f(0, .32, .21, 'b')
  assert.equal(f(20, .3, .251).length, 0)
  assert.equal(f(40, .3, .258).length, 1)
  assert.equal(f(42, .32, .29, 'b').length, 1)
  assert.equal(f(60, .31, .245).length, 0)
  f(80, .31, .28)
  assert.equal(f(105, .31, .205)[0].direction, -1)
})

test('teleports after long gaps cannot hit and motion of the string alone is rejected', () => {
  const s = { a: { x: .1, y: .2 }, b: { x: .7, y: .2 } }
  const f = trace(s)
  f(0, .3, .25)
  s.a.y = s.b.y = .28
  assert.deepEqual(f(32, .3, .25), [])
  assert.deepEqual(f(300, .3, .37), [])
  assert.equal(f(330, .3, .11).length, 1)
})

test('one observation gap can strum four strings in either spatial order', () => {
  const engine = new Strokes()
  const strings = demo.map((s, id) => ({ ...s, id }))
  const play = (t, y) => engine.sample(1, { x: .29, y }, t, strings).map(e => e.string.id)
  play(0, .04)
  assert.deepEqual(play(33, .47), [0, 1, 2, 3])
  assert.deepEqual(play(95, .04), [3, 2, 1, 0])
})

test('pitch is a continuous function of length and speed response compresses gently', () => {
  assert.equal(note(60), 'C4')
  const length = x => pitch({ a: { x: 0, y: 0 }, b: { x, y: 0 } })
  assert.ok(length(.15) > length(.3))
  assert.ok(length(.15) - length(.151) < .15)
  assert.deepEqual(demo.map(s => note(pitch(s))), ['B5', 'G5', 'D5', 'B4', 'E4', 'D4', 'C4', 'G4'])
  assert.ok(length(.001) <= 93)
  assert.ok(intensity(.13) < intensity(.7))
  assert.ok(intensity(.7) < intensity(2))
  assert.ok(intensity(1) - intensity(.5) > intensity(2) - intensity(1.5))
})

test('matching cover crop, mirror and aspect for wider and taller sources', () => {
  const wide = cameraMap(1920, 1080, 1000, 1000)
  assert.ok(Math.abs(wide({ x: .21875, y: .5 }).x - 1) < 1e-8)
  const tall = cameraMap(640, 480, 1600, 900)
  assert.deepEqual(tall({ x: .2, y: .125 }), { x: .8, y: 0 })
  assert.equal(tall({ x: .5, y: .875 }).y, H)
  assert.equal(tall({ x: .5, y: .5 }).y, H / 2)
})
