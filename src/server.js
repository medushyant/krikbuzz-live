import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { storage, reject } from './store.js'
import { accounts, authorize, safeString } from './auth.js'
import { createHub, cursor } from './hub.js'
import { assistant, scoreLine } from './ai.js'
import { teams, oversPerInnings } from './cricket.js'

export async function createMatch({
  file = ':memory:',
  interval = 2500,
  redisUrl,
  replica = false,
  adminPassword,
  ai = assistant(),
  proxyHops = 0,
} = {}) {
  const app = express()
  const server = createServer(app)
  const store = storage(file)
  if (replica && !redisUrl) throw Error('Replica needs Redis and the primary database')
  if (proxyHops) app.set('trust proxy', proxyHops)
  app.use(
    helmet({
      strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          'upgrade-insecure-requests': process.env.NODE_ENV === 'production' ? [] : null,
          'connect-src': ["'self'", 'ws:', 'wss:'],
        },
      },
    }),
  )
  app.use(express.json({ limit: '8kb' }))
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  await accounts(app, store, adminPassword)
  const hub = await createHub(server, store, redisUrl)
  let closed = false
  async function enrich(ball) {
    if (ball.finished) {
      const recap = await ai.recap(store.inning(ball.fixture, ball.innings))
      if (closed) return
      const event = { type: 'summary', fixture: ball.fixture, innings: ball.innings, ...recap }
      store.run(
        'INSERT OR REPLACE INTO summaries VALUES (?,?,?)',
        ball.fixture,
        ball.innings,
        JSON.stringify(event),
      )
      hub.emit(event)
    }
    const line = await ai.commentary(ball)
    if (!line || closed) return
    const updated = { ...ball, commentary: line, source: 'model' }
    store.run('UPDATE balls SET payload=? WHERE seq=?', JSON.stringify(updated), ball.seq)
    hub.emit({ type: 'commentary', seq: ball.seq, commentary: line, source: 'model' })
  }
  function tick(outcome) {
    const ball = store.advance(scoreLine, outcome)
    hub.emit(ball)
    if (ball.overDone || ball.finished)
      hub.emit({ type: 'leaderboard', leaderboard: store.leaderboard() })
    enrich(ball).catch(() => console.warn('Commentary unavailable for delivery', ball.seq))
    return ball
  }
  if (!store.last() && !replica) tick()
  const timer = interval && !replica && setInterval(() => tick(), interval)
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }))
  // Process liveness alone cannot detect a stuck scorer or an empty replica.
  app.get('/api/ready', (req, res) => {
    const last = store.last()
    const ageMs = last ? Math.max(0, Date.now() - last.ts) : null
    const ready = last && ageMs <= Math.max(15000, interval * 4)
    res.status(ready ? 200 : 503).json({
      status: ready ? 'ready' : 'waiting',
      seq: last?.seq ?? 0,
      ageMs,
      replica,
      modelConfigured: Boolean(ai.configured),
      engine: ai.engine,
    })
  })
  app.get('/api/matches', (req, res) => {
    const last = store.last()
    if (!last) reject(503, 'Waiting for scorer.')
    res.json({
      matches: [
        {
          id: 'demo',
          teams,
          oversPerInnings,
          status: 'live',
          seq: last.seq,
          score: last.score,
          innings: last.innings,
          over: last.over,
          nextPrediction: last.nextPrediction,
          ai: ai.configured,
        },
      ],
    })
  })
  app.use('/api/matches/:id', (req, res, next) => {
    if (req.params.id !== 'demo') reject(404, 'Match unavailable.')
    next()
  })
  const base = '/api/matches/:id'
  app.get(base + '/snapshot', (req, res) => {
    const last = store.last()
    if (!last) reject(503, 'Waiting for scorer.')
    const balls = store.inning(last.fixture, last.innings).filter((b) => b.seq <= last.seq)
    const summary = store.get(
      'SELECT payload FROM summaries ORDER BY fixture DESC,innings DESC LIMIT 1',
    )
    res.json({
      balls,
      teams,
      oversPerInnings,
      leaderboard: store.leaderboard(),
      messages: store.chat(),
      summary: summary ? JSON.parse(summary.payload) : null,
      ai: ai.configured,
    })
  })
  app.get(base + '/balls', async (req, res) => {
    const high = store.last()?.seq ?? 0
    let seq = cursor(req.query.since ?? '0', high)
    if (seq === null)
      reject(
        400,
        'Use one sequence number between 0 and ' +
          high +
          '. Refresh the snapshot if the match reset.',
      )
    res.type('json').write('{"balls":[')
    let first = true
    while (seq < high && !res.destroyed) {
      const batch = store.page(seq, Math.min(128, high - seq))
      if (!batch.length) break
      const ready = res.write((first ? '' : ',') + batch.join(','))
      first = false
      seq += batch.length
      if (!ready) {
        const stop = new AbortController()
        const close = () => stop.abort()
        res.once('close', close)
        await once(res, 'drain', { signal: stop.signal }).catch(() => {})
        res.off('close', close)
      } else await new Promise((resolve) => setImmediate(resolve))
    }
    res.end(']}')
  })
  app.get(base + '/leaderboard', (req, res) => res.json({ leaderboard: store.leaderboard() }))
  app.get(base + '/chat', (req, res) => res.json({ messages: store.chat() }))
  const auth = authorize(store)
  app.post(base + '/predictions', auth, (req, res) => {
    const prediction = store.predict(req.user.id, req.body ?? {})
    res.json({ prediction })
    hub.emit({ type: 'leaderboard', leaderboard: store.leaderboard() })
  })
  app.post(base + '/chat', auth, async (req, res) => {
    const text = req.body?.text
    if (!safeString(text, 280)) reject(400, 'Write a message of up to 280 characters.')
    store.checkLimit(req.user.id)
    const safe = await ai.moderate(text.trim())
    if (safe === null) reject(503, 'Moderation is unavailable. Try again shortly.')
    if (!safe) reject(422, 'Please keep the conversation respectful.')
    const event = store.addMessage(req.user, text.trim())
    hub.emit(event)
    res.json(event)
  })
  app.post(
    base + '/ask',
    rateLimit({
      limit: 30,
      windowMs: 60000,
      message: { error: 'Too many questions. Pause for a minute.' },
    }),
    async (req, res) => {
      const question = req.body?.question
      if (!safeString(question, 250)) reject(400, 'Ask a question of up to 250 characters.')
      const last = store.last()
      res.json(await ai.answer(question.trim(), store.inning(last.fixture, last.innings)))
    },
  )
  app.post(base + '/simulate', auth, (req, res) => {
    if (req.user.role !== 'admin') reject(403, 'Scorer access required.')
    if (replica) reject(409, 'Only the primary can advance the match.')
    res.json({ ball: tick() })
  })
  for (const [name, path] of Object.entries({
    inter: '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
    score: '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff2',
  }))
    app.get('/fonts/' + name + '.woff2', (req, res) =>
      res.sendFile(fileURLToPath(new URL('../node_modules/' + path, import.meta.url))),
    )
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))))
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }))
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    const status = err.status ?? 500
    if (status === 500) console.error('Request failed', err.code ?? err.name)
    res.status(status).json({
      error:
        status === 500
          ? 'Unexpected server error.'
          : err.type
            ? 'Invalid request body.'
            : err.message,
    })
  })
  return {
    server,
    tick,
    store,
    async close() {
      closed = true
      clearInterval(timer)
      hub.close()
      await new Promise((resolve) => server.close(resolve))
      store.close()
    },
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env
  let embedded
  if (env.EMBEDDED_LLM === '1' && !(env.LLM_URL && env.LLM_MODEL)) {
    try {
      const { loadEmbedded } = await import('../inference/index.js')
      embedded = await loadEmbedded()
      console.log('Loaded SmolLM2 on CPU')
    } catch (e) {
      console.warn('Starting in scorebook mode. Embedded inference unavailable:', e.message)
    }
  }
  const service = await createMatch({
    file: env.DB_FILE || 'data/demo.sqlite',
    adminPassword: env.ADMIN_PASSWORD,
    ai: assistant({ url: env.LLM_URL, key: env.LLM_API_KEY, model: env.LLM_MODEL, embedded }),
    proxyHops: Number(env.PROXY_HOPS || (env.RENDER_EXTERNAL_HOSTNAME ? 1 : 0)),
    redisUrl: env.REDIS_URL,
    replica: env.REPLICA === 'true',
  })
  const port = Number(env.PORT || 3000)
  service.server.listen(port, env.HOST || '127.0.0.1', () =>
    console.log('Krikbuzz listening on port ' + port),
  )
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, async () => {
      await service.close()
      await embedded?.close()
    })
}
