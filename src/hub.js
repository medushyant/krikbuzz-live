import { WebSocketServer, WebSocket } from 'ws'
import { randomUUID } from 'node:crypto'

export function cursor(raw, high) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
  const seq = Number(raw)
  return Number.isSafeInteger(seq) && seq <= high ? seq : null
}

export async function createHub(server, store, redisUrl) {
  const hub = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const node = randomUUID()
  let publisher, subscriber
  // A lagging socket owns a cursor, never an unbounded per-client queue.
  function pump(socket) {
    if (socket.pumping) return
    socket.pumping = true
    function step() {
      if (socket.readyState !== WebSocket.OPEN) return
      if (socket.bufferedAmount > 512 * 1024) return setTimeout(step, 20)
      const batch = store.page(socket.seq)
      for (const raw of batch) {
        socket.send(raw)
        socket.seq = JSON.parse(raw).seq
      }
      if (batch.length === 128) return setImmediate(step)
      socket.pumping = false
    }
    step()
  }

  function fanout(event) {
    const raw = JSON.stringify(event)
    for (const socket of hub.clients) {
      if (socket.readyState !== WebSocket.OPEN || socket.pumping) continue
      if (socket.bufferedAmount > 512 * 1024) {
        if (event.type === 'ball') pump(socket)
        continue
      }
      if (event.type === 'ball') {
        if (event.seq <= socket.seq) continue
        if (event.seq !== socket.seq + 1) {
          pump(socket)
          continue
        }
        socket.seq = event.seq
      }
      socket.send(raw)
    }
  }
  if (redisUrl) {
    const { createClient } = await import('redis')
    publisher = createClient({ url: redisUrl, disableOfflineQueue: true })
    subscriber = publisher.duplicate()
    for (const client of [publisher, subscriber])
      client.on('error', () => console.warn('Redis unavailable. Reconnecting.'))
    await Promise.all([publisher.connect(), subscriber.connect()])
    await subscriber.subscribe('krikbuzz:demo', (data) => {
      const packet = JSON.parse(data)
      if (packet.node !== node) fanout(packet.event)
    })
  }
  function emit(event) {
    fanout(event)
    if (publisher?.isReady)
      publisher
        .publish('krikbuzz:demo', JSON.stringify({ node, event }))
        .catch(() => console.warn('Redis event delayed'))
  }
  server.on('upgrade', (req, socket, head) => {
    if (!URL.canParse(req.url, 'http://localhost')) return socket.destroy()
    const url = new URL(req.url, 'http://localhost')
    const high = store.last()?.seq ?? 0
    const values = url.searchParams.getAll('since')
    const since = cursor(values[0] ?? String(high), high)
    if (
      url.pathname !== '/ws' ||
      url.searchParams.get('matchId') !== 'demo' ||
      values.length > 1 ||
      since === null
    ) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    hub.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      ws.alive = true
      ws.on('pong', () => {
        ws.alive = true
      })
      ws.seq = since
      pump(ws)
    })
  })
  const ping = setInterval(() => {
    for (const ws of hub.clients) {
      if (!ws.alive) ws.terminate()
      else {
        ws.alive = false
        ws.ping()
      }
    }
  }, 20000)
  // Repair lost pub/sub notifications from durable storage.
  const repair =
    redisUrl &&
    setInterval(() => {
      if (!hub.clients.size) return
      const high = store.last()?.seq ?? 0
      for (const ws of hub.clients) if (ws.seq < high) pump(ws)
    }, 400)
  return {
    emit,
    close() {
      clearInterval(ping)
      clearInterval(repair)
      for (const ws of hub.clients) ws.terminate()
      hub.close()
      subscriber?.destroy()
      publisher?.destroy()
    },
  }
}
