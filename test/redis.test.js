import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { createMatch } from '../src/server.js'

test(
  'two hubs relay a committed ball and chat through Redis',
  { skip: !process.env.TEST_REDIS_URL, timeout: 8000 },
  async (t) => {
    const folder = mkdtempSync(tmpdir() + '/kbl-')
    t.after(() => rmSync(folder, { recursive: true, force: true }))
    const settings = {
      file: folder + '/shared.sqlite',
      interval: 0,
      redisUrl: process.env.TEST_REDIS_URL,
    }
    const primary = await createMatch(settings)
    t.after(() => primary.close())
    const replica = await createMatch({ ...settings, replica: true })
    t.after(() => replica.close())
    replica.server.listen(0, '127.0.0.1')
    await once(replica.server, 'listening')
    const socket = new WebSocket(
      'ws://127.0.0.1:' + replica.server.address().port + '/ws?matchId=demo&since=1',
    )
    await once(socket, 'open')
    const event = once(socket, 'message')
    primary.tick(4)
    assert.equal(JSON.parse((await event)[0]).seq, 2)
    primary.server.listen(0, '127.0.0.1')
    await once(primary.server, 'listening')
    const post = async (path, body, token) =>
      fetch('http://127.0.0.1:' + primary.server.address().port + '/api/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
      }).then((r) => r.json())
    const { token } = await post('auth/signup', {
      email: 'relay@example.org',
      password: crypto.randomUUID(),
      name: 'Relay',
    })
    const msg = once(socket, 'message')
    await post('matches/demo/chat', { text: 'Great shot' }, token)
    assert.equal(JSON.parse((await msg)[0]).text, 'Great shot')
  },
)
