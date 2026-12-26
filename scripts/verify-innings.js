// No login, score changes or fan messages. Compare the answer at its own cursor.
import assert from 'node:assert/strict'

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:3000')
async function json(path, question) {
  const response = await fetch(new URL('/api/matches/demo/' + path, origin), {
    signal: AbortSignal.timeout(90000),
    ...(question && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    }),
  })
  assert.equal(response.status, 200, path)
  return response.json()
}

const snapshot = await json('snapshot')
assert.ok(snapshot.balls.length > 0)
const start = snapshot.balls[0].seq
const result = await json('ask', 'Who is the top scorer?')
const { balls } = await json('balls?since=' + (start - 1))
assert.ok(result.seq >= start && result.seq <= balls.at(-1).seq)
for (const [index, ball] of balls.entries()) {
  assert.equal(ball.seq, start + index, 'Gap or duplicate in replay')
}

// The scorer may have crossed an innings boundary since the initial snapshot.
const last = balls[result.seq - start]
const innings = balls.filter(
  (b) => b.seq <= result.seq && b.fixture === last.fixture && b.innings === last.innings,
)
let runs = 0,
  wickets = 0,
  legal = 0
const batting = new Map()
for (const b of innings) {
  runs += b.batRuns + b.extras
  wickets += Number(b.outcome === 'W')
  legal += Number(!['Wd', 'Nb'].includes(b.outcome))
  batting.set(b.batter, (batting.get(b.batter) ?? 0) + b.batRuns)
  assert.equal(b.score.runs, runs)
  assert.equal(b.score.wickets, wickets)
  assert.equal(b.score.overs, Math.floor(legal / 6) + '.' + (legal % 6))
  assert.equal(b.score.runRate, legal ? Number(((6 * runs) / legal).toFixed(2)) : 0)
  assert.ok(b.commentary.trim())
}
const [leader, total] = [...batting].sort((a, b) => b[1] - a[1])[0]
const line = leader + ' leads this innings with ' + total + (total === 1 ? ' run.' : ' runs.')
assert.ok(result.answer.startsWith(line), 'Top scorer disagrees with the replay')
assert.equal((await json('ask', 'Who will win tomorrow?')).source, 'guard')
console.log({
  sequence: last.seq,
  deliveries: innings.length,
  runs,
  wickets,
  legal,
  leader,
  total,
  source: result.source,
})
