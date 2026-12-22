import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { bowl, buckets, points, upcoming } from './cricket.js'

export function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}

export function storage(file) {
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout=2000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('fan','admin'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS balls (
      seq INTEGER PRIMARY KEY, fixture INTEGER NOT NULL, innings INTEGER NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fixture_balls ON balls(fixture, innings, seq);
    CREATE TABLE IF NOT EXISTS picks (
      uid INTEGER REFERENCES users, fixture INTEGER, innings INTEGER, over INTEGER, bucket TEXT NOT NULL,
      points INTEGER, PRIMARY KEY(uid,fixture,innings,over)
    );
    CREATE INDEX IF NOT EXISTS unsettled ON picks(fixture,innings,over) WHERE points IS NULL;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, uid INTEGER REFERENCES users, text TEXT NOT NULL, ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recent ON messages(uid,ts);
    CREATE TABLE IF NOT EXISTS summaries (
      fixture INTEGER, innings INTEGER, payload TEXT NOT NULL, PRIMARY KEY(fixture,innings)
    );
  `)
  const get = (q, ...args) => db.prepare(q).get(...args)
  const all = (q, ...args) => db.prepare(q).all(...args)
  const run = (q, ...args) => db.prepare(q).run(...args)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  const last = () =>
    JSON.parse(get('SELECT payload FROM balls ORDER BY seq DESC LIMIT 1')?.payload ?? 'null')
  const page = (seq, limit = 128) =>
    all('SELECT payload FROM balls WHERE seq>? ORDER BY seq LIMIT ?', seq, limit).map(
      (r) => r.payload,
    )
  const inning = (fixture, innings) =>
    all(
      'SELECT payload FROM balls WHERE fixture=? AND innings=? ORDER BY seq',
      fixture,
      innings,
    ).map((r) => JSON.parse(r.payload))
  function advance(describe, outcome) {
    return transaction(() => {
      const b = bowl(last(), outcome)
      b.commentary = describe(b)
      b.source = 'scorebook'
      b.nextPrediction = upcoming(b)
      run('INSERT INTO balls VALUES (?,?,?,?)', b.seq, b.fixture, b.innings, JSON.stringify(b))
      if (b.overDone || b.finished) {
        for (const bucket of buckets)
          run(
            'UPDATE picks SET points=? WHERE fixture=? AND innings=? AND over=? AND bucket=? AND points IS NULL',
            points(bucket, b.overRuns),
            b.fixture,
            b.innings,
            b.over,
            bucket,
          )
      }
      if (b.finished)
        run(
          'DELETE FROM picks WHERE fixture=? AND innings=? AND over>? AND points IS NULL',
          b.fixture,
          b.innings,
          b.over,
        )
      return b
    })
  }
  function predict(uid, { fixture, innings, over, bucket }) {
    if (!buckets.includes(bucket) || !Number.isInteger(innings) || !Number.isInteger(over))
      reject(400, 'Choose a valid over and run bucket.')
    return transaction(() => {
      const window = upcoming(last())
      if (
        !window ||
        innings !== window.innings ||
        over !== window.over ||
        (fixture !== undefined && fixture !== window.fixture)
      )
        reject(409, 'This over is closed. Try the next one.')
      const inserted = run(
        'INSERT OR IGNORE INTO picks(uid,fixture,innings,over,bucket) VALUES(?,?,?,?,?)',
        uid,
        window.fixture,
        innings,
        over,
        bucket,
      )
      if (!inserted.changes) reject(409, 'You already picked this over.')
      return { ...window, bucket }
    })
  }
  const leaderboard = () =>
    all(`SELECT uid AS id, name, COALESCE(SUM(points),0) AS points,
     COUNT(points) AS played, SUM(CASE WHEN points=10 THEN 1 ELSE 0 END) AS exact
     FROM picks JOIN users ON users.id=picks.uid GROUP BY uid ORDER BY points DESC, exact DESC, uid LIMIT 100`)
  const chat = () =>
    all(
      'SELECT messages.id, name, text, ts FROM messages JOIN users ON users.id=messages.uid ORDER BY messages.id DESC LIMIT 50',
    ).reverse()
  function checkLimit(uid) {
    if (
      get('SELECT COUNT(*) AS n FROM messages WHERE uid=? AND ts>?', uid, Date.now() - 10000).n >= 5
    )
      reject(429, 'Five messages in ten seconds. Take a breather.')
  }
  function addMessage(user, text) {
    return transaction(() => {
      checkLimit(user.id)
      const ts = Date.now()
      const { lastInsertRowid: id } = run(
        'INSERT INTO messages(uid,text,ts) VALUES (?,?,?)',
        user.id,
        text,
        ts,
      )
      return { type: 'chat', id, name: user.name, text, ts }
    })
  }
  return {
    get,
    all,
    run,
    last,
    page,
    inning,
    advance,
    predict,
    leaderboard,
    chat,
    checkLimit,
    addMessage,
    close: () => db.close(),
  }
}
