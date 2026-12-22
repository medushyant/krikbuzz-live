import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const origin = process.argv[2] ?? 'http://127.0.0.1:3000'
const json = async (url) => (await fetch(origin + url)).json()
const initial = (await json('/api/matches')).matches[0].seq
const alarm = setTimeout(() => {
  console.error('Missing delivery or connection timed out')
  process.exit(1)
}, 30000)
const observers = []
async function connect(seq) {
  const ws = new WebSocket(origin.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + seq)
  const received = new Map()
  const observer = { ws, received, seq }
  ws.on('message', (raw) => {
    const ball = JSON.parse(raw)
    if (ball.type !== 'ball') return
    assert.equal(ball.seq, ++observer.seq, 'Expected exactly one copy of each ball in order')
    received.set(ball.seq, Date.now() - ball.ts)
    observer.notify?.()
  })
  await once(ws, 'open')
  return observer
}
function through(client, seq) {
  return new Promise((resolve) => {
    client.notify = () => {
      if (client.seq >= seq) resolve()
    }
    client.notify()
  })
}
observers.push(...(await Promise.all(Array.from({ length: 50 }, () => connect(initial)))))
const start = (await json('/api/matches')).matches[0].seq
await Promise.all(observers.map((client) => through(client, start + 4)))
const samples = observers
  .flatMap(({ received }) => Array.from({ length: 4 }, (_, i) => received.get(start + i + 1)))
  .sort((a, b) => a - b)
console.log({
  clients: observers.length,
  deliveries: samples.length,
  p95ms: samples[189],
  maxMs: samples.at(-1),
})
assert.ok(samples[0] >= -50 && samples.at(-1) < 1000, 'Check fan-out and client/server clock sync')
const dropped = observers.pop()
dropped.ws.close()
await through(observers[0], start + 6)
const resumed = await connect(dropped.seq)
await through(resumed, start + 7)
assert.ok(resumed.received.size >= 3)
console.log('Replay and return to live passed.')
for (const client of [...observers, resumed]) client.ws.close()
clearTimeout(alarm)
