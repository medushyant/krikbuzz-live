import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { WebSocket } from 'ws'
import { createMatch } from '../src/server.js'

async function setup(t, options = {}) {
  const service = await createMatch({ interval: 0, ...options })
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  t.after(() => service.close())
  const root = 'http://127.0.0.1:' + service.server.address().port
  async function api(path, body, token, status = 200) {
    const res = await fetch(root + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = await res.json()
    assert.equal(res.status, status, path + ' ' + (json.error ?? ''))
    return json
  }
  const subscribe = (since) =>
    new WebSocket(root.replace('http', 'ws') + '/ws?matchId=demo&since=' + since)
  return { ...service, api, subscribe }
}
const base = 'matches/demo/'
const fan = { email: 'fan@example.org', password: randomUUID(), name: 'Avi', role: 'admin' }
test('health, signup, login, private token and server-side role checks', async (t) => {
  const password = randomUUID()
  const { api } = await setup(t, { adminPassword: password })
  assert.deepEqual(await api('health'), { status: 'ok' })
  const { user, token } = await api('auth/signup', fan)
  assert.equal(user.role, 'fan')
  assert.equal(user.hash, undefined)
  await api('auth/signup', fan, null, 409)
  await api('auth/login', { ...fan, password: randomUUID() }, null, 401)
  assert.equal((await api('auth/login', fan)).user.name, 'Avi')
  await api(base + 'simulate', {}, null, 401)
  await api(base + 'simulate', {}, token, 403)
  const admin = await api('auth/login', { email: 'admin@krikbuzz.invalid', password })
  assert.equal((await api(base + 'simulate', {}, admin.token)).ball.seq, 2)
  await api('logout', {}, token)
  await api('me', null, token, 401)
})
test('a pick is unique, locks on a wide, pays after six legal balls and survives a restart', async (t) => {
  const dir = mkdtempSync(tmpdir() + '/krik-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = dir + '/test.db'
  const { api, tick, store } = await setup(t, { file })
  const { token } = await api('auth/signup', fan)
  const pick = { innings: 1, over: 2, bucket: '6-10' }
  await api(base + 'predictions', pick, token)
  await api(base + 'predictions', pick, token, 409)
  await api(base + 'predictions', { ...pick, bucket: '42' }, token, 400)
  while (!store.last().overDone) tick(0)
  tick('Wd')
  await api(base + 'predictions', pick, token, 409)
  for (let i = 0; i < 5; i++) tick(1)
  assert.equal((await api(base + 'leaderboard')).leaderboard[0].played, 0)
  tick(1)
  assert.equal((await api(base + 'leaderboard')).leaderboard[0].points, 10)
  const expected = store.last().seq + 1
  const second = await setup(t, { file })
  assert.equal((await second.api('me', null, token)).picks[0].points, 10)
  assert.equal(second.tick(1).seq, expected)
})
test('chat fanout, moderation and the rolling message cap', async (t) => {
  const { api, subscribe, store } = await setup(t)
  const { token } = await api('auth/signup', fan)
  const ws = subscribe(store.last().seq)
  await once(ws, 'open')
  await api(base + 'chat', { text: 'you idiot' }, token, 422)
  const first = once(ws, 'message')
  for (let i = 0; i < 5; i++) await api(base + 'chat', { text: 'Nice over ' + i }, token)
  assert.equal(JSON.parse((await first)[0]).text, 'Nice over 0')
  await api(base + 'chat', { text: 'One more' }, token, 429)
  assert.equal((await api(base + 'chat')).messages.length, 5)
})
test(
  'HTTP history and multi-page reconnect deliver a contiguous sequence before live balls',
  { timeout: 5000 },
  async (t) => {
    const { api, subscribe, tick } = await setup(t)
    const match = (await api('matches')).matches[0]
    for (let i = 0; i < 260; i++) tick(1)
    const { balls } = await api(base + 'balls?since=1')
    assert.equal(balls.length, 260)
    assert.equal(balls[0].seq, 2)
    await api(base + 'balls?since=-1', null, null, 400)
    await api('matches/fake/balls', null, null, 404)
    const seq = []
    const ws = subscribe(match.seq)
    const done = new Promise((resolve) =>
      ws.on('message', (msg) => {
        const event = JSON.parse(msg)
        if (event.type === 'ball') seq.push(event.seq)
        if (seq.length === 261) resolve()
      }),
    )
    await once(ws, 'open')
    tick(1)
    await done
    assert.deepEqual(
      seq,
      Array.from({ length: 261 }, (_, i) => i + 2),
    )
  },
)
test(
  'replay rejects ambiguous or out-of-range cursors on both transports',
  { timeout: 5000 },
  async (t) => {
    const { api, subscribe } = await setup(t)
    assert.deepEqual((await api(base + 'balls?since=1')).balls, [])
    for (const value of ['0&since=1', '2', '', '-1', '1.5', '1e0', '9007199254740992']) {
      await api(base + 'balls?since=' + value, null, null, 400)
      const ws = subscribe(value)
      await assert.rejects(once(ws, 'open'), /Unexpected server response: 400/)
    }
  },
)

test(
  'a full page of missed balls survives restart and hands off to live extras',
  { timeout: 5000 },
  async (t) => {
    const dir = mkdtempSync(tmpdir() + '/krik-')
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = dir + '/match.db'
    const first = await createMatch({ file, interval: 0 })
    const checkpoint = first.store.last().seq
    try {
      for (let i = 0; i < 128; i++) first.tick(i % 13 === 0 ? 'Wd' : 1)
    } finally {
      await first.close()
    }
    const { api, subscribe, tick } = await setup(t, { file })
    const { balls } = await api(base + 'balls?since=' + checkpoint)
    assert.equal(balls.length, 128)
    assert.equal(balls.at(-1).seq, checkpoint + 128)
    const ws = subscribe(checkpoint)
    const received = []
    const caughtUp = new Promise((resolve, reject) => {
      ws.on('error', reject)
      ws.on('message', (raw) => {
        const event = JSON.parse(raw)
        if (event.type !== 'ball') return
        received.push(event)
        if (event.seq === checkpoint + 130) resolve()
      })
    })
    await once(ws, 'open')
    const extra = tick('Nb')
    const next = tick(4)
    await caughtUp
    assert.deepEqual(received, [...balls, extra, next])
  },
)

test('the score stream does not wait for the model, and unsupported questions are refused', async (t) => {
  const { api, tick, store } = await setup(t)
  tick(6)
  const { answer } = await api(base + 'ask', { question: 'Who is the top scorer?' })
  assert.match(answer, /runs/)
  assert.match(
    (await api(base + 'ask', { question: 'Who will win tomorrow?' })).answer,
    /can’t answer/,
  )
  assert.equal(store.last().seq, 2)
  const slow = await setup(t, {
    ai: { commentary: () => new Promise(() => {}), recap: async () => ({}) },
  })
  assert.equal(slow.tick(6).seq, 2)
})

test('readiness detects a stale scorer and recovers on the next real delivery', async (t) => {
  const { api, store, tick } = await setup(t)
  const first = await api('ready')
  assert.equal(first.status, 'ready')
  assert.equal(first.seq, 1)
  const last = store.last()
  store.run(
    'UPDATE balls SET payload=? WHERE seq=?',
    JSON.stringify({ ...last, ts: Date.now() - 60000 }),
    last.seq,
  )
  assert.equal((await api('ready', null, null, 503)).status, 'waiting')
  assert.equal((await api('health')).status, 'ok')
  tick(1)
  assert.equal((await api('ready')).seq, 2)
})
