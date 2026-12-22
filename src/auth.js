import { promisify } from 'node:util'
import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import { reject } from './store.js'
const derive = promisify(scrypt)
const digest = (token) => createHash('sha256').update(token).digest('hex')
const key = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
async function hash(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await key(password, salt)).toString('hex')
}
export const safeString = (text, max, min = 1) =>
  typeof text === 'string' && text.trim().length >= min && text.length <= max
export function authorize(store) {
  return (req, res, next) => {
    const token = req.get('Authorization')?.match(/^Bearer ([\w-]+)$/i)?.[1]
    req.user =
      token &&
      store.get(
        'SELECT id,name,email,role FROM sessions JOIN users ON uid=id WHERE digest=? AND expires>?',
        digest(token),
        Date.now(),
      )
    if (!req.user) reject(401, 'Please sign in to continue.')
    next()
  }
}

export async function accounts(app, store, adminPassword) {
  if (adminPassword) {
    if (adminPassword.length < 14) throw Error('Use at least 14 characters for the admin password')
    store.run(
      `INSERT INTO users(email,name,hash,role) VALUES('admin@krikbuzz.invalid','Scorer',?,'admin')
      ON CONFLICT(email) DO UPDATE SET hash=excluded.hash WHERE role='admin'`,
      await hash(adminPassword),
    )
    store.run("DELETE FROM sessions WHERE uid IN (SELECT id FROM users WHERE role='admin')")
  }
  const limit = rateLimit({
    windowMs: 60000,
    limit: 30,
    message: { error: 'Too many sign-in attempts. Try in a minute.' },
  })
  function issue(res, email) {
    const user = store.get('SELECT id,name,email,role FROM users WHERE email=?', email)
    const token = randomBytes(32).toString('base64url')
    store.run('DELETE FROM sessions WHERE expires<=?', Date.now())
    store.run(
      'INSERT INTO sessions VALUES (?,?,?)',
      digest(token),
      user.id,
      Date.now() + 7 * 86400000,
    )
    res.json({ token, user })
  }
  app.use('/api/auth', limit, (req, res, next) => {
    const { email, password } = req.body ?? {}
    if (
      !safeString(email, 254) ||
      !/^\S+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ||
      !safeString(password, 128, 8)
    )
      reject(400, 'Use a valid email and at least eight password characters.')
    req.body.email = email.trim().toLowerCase()
    next()
  })
  app.post('/api/auth/signup', async (req, res) => {
    const { name, email, password } = req.body
    if (!safeString(name, 32) || /[<>\p{C}]/u.test(name))
      reject(400, 'Enter a display name up to 32 characters.')
    if (email === 'admin@krikbuzz.invalid') reject(409, 'Email unavailable.')
    const result = store.run(
      "INSERT OR IGNORE INTO users(email,name,hash,role) VALUES (?,?,?,'fan')",
      email,
      name.trim(),
      await hash(password),
    )
    if (!result.changes) reject(409, 'Email already registered. Try signing in.')
    issue(res, email)
  })
  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body
    const row = store.get('SELECT hash,role FROM users WHERE email=?', email)
    const [salt, expected] = row?.hash.split(':') ?? ['missing', '']
    const actual = await key(password, salt)
    if (
      !row ||
      !timingSafeEqual(actual, Buffer.from(expected, 'hex')) ||
      (row.role === 'admin' && !adminPassword)
    )
      reject(401, 'Incorrect email or password.')
    issue(res, email)
  })
  app.post('/api/logout', authorize(store), (req, res) => {
    store.run('DELETE FROM sessions WHERE digest=?', digest(req.get('Authorization').slice(7)))
    res.json({ ok: true })
  })
  app.get('/api/me', authorize(store), (req, res) =>
    res.json({
      user: req.user,
      picks: store.all(
        'SELECT fixture,innings,over,bucket,points FROM picks WHERE uid=? ORDER BY fixture DESC,innings DESC,over DESC LIMIT 8',
        req.user.id,
      ),
    }),
  )
}
