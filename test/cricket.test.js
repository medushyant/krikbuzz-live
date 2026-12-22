import test from 'node:test'
import assert from 'node:assert/strict'
import { bowl, batting, points, upcoming } from '../src/cricket.js'

test('extras lock the over without moving its legal ball count', () => {
  const wide = bowl(null, 'Wd'),
    noBall = bowl(wide, 'Nb')
  assert.deepEqual(upcoming(null), { fixture: 1, innings: 1, over: 1 })
  assert.equal(upcoming(wide).over, 2)
  assert.equal(noBall.score.overs, '0.0')
  assert.equal(noBall.score.freeHit, true)
  const first = bowl(noBall, 4)
  assert.equal(first.score.runs, 6)
  assert.equal(first.score.runRate, 36)
  assert.equal(batting([wide, noBall, first])[0].runs, 4)
})
test('strike switches on a single and flips back on the sixth ball', () => {
  let b = bowl(null, 0)
  for (let i = 0; i < 4; i++) b = bowl(b, 0)
  b = bowl(b, 1)
  assert.equal(b.overDone, true)
  assert.equal(b.score.overs, '1.0')
  assert.equal(bowl(b, 4).batter, b.batter)
  assert.equal(bowl(b, 4).overRuns, 4)
})
test('a chase can finish on a wide and the next fixture keeps its cursor', () => {
  let b = null
  for (let i = 0; i < 60; i++) b = bowl(b, 0)
  assert.equal(b.finished, true)
  assert.deepEqual(upcoming(b), { fixture: 1, innings: 2, over: 1 })
  b = bowl(b, 'Wd')
  assert.equal(b.finished, true)
  assert.equal(b.score.target, 1)
  assert.deepEqual(b.score.firstInnings, { runs: 0, wickets: 0, overs: '10.0' })
  assert.equal(bowl(b, 1).seq, 62)
  assert.equal(bowl(b, 1).fixture, 2)
})
test('all out completes an innings early', () => {
  let b = null
  for (let i = 0; i < 10; i++) b = bowl(b, 'W')
  assert.equal(b.finished, true)
  assert.equal(bowl(b, 1).innings, 2)
})
test('run bucket boundaries and adjacent points', () => {
  assert.deepEqual(
    [5, 6, 10, 11].map((r) => points('0-5', r)),
    [10, 3, 3, 0],
  )
  assert.deepEqual(
    [5, 6, 10, 11].map((r) => points('11+', r)),
    [0, 3, 3, 10],
  )
})
