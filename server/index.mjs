import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { createReadStream, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { check, email, fail, hash, json, now, password, sessionCookie, text } from './core.mjs'
import { listings } from './listings.mjs'
import { workflows } from './workflows.mjs'
import { administration } from './admin.mjs'
import { documentStore } from './documents.mjs'
import { seedDemo } from './demo.mjs'

const DAY = 86400
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
const badPassword = `${'0'.repeat(32)}:${'0'.repeat(128)}`

function serveFile(req, res, path, type) {
  let size
  try {
    const stat = statSync(path)
    check(stat.isFile(), 404, 'File not found.')
    size = stat.size
  } catch {
    fail(404, 'File not found.')
  }
  res.setHeader('Content-Type', type)
  res.setHeader('Accept-Ranges', 'bytes')
  let start = 0
  let end = size - 1
  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
      end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end
    }
    if (
      !match ||
      (!match[1] && !match[2]) ||
      start > end ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end)
    ) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` })
      return res.end()
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }
  res.writeHead(range ? 206 : 200, { 'Content-Length': Math.max(0, end - start + 1) })
  if (req.method === 'HEAD' || size === 0) return res.end()
  const stream = createReadStream(path, { start, end })
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  return stream.pipe(res)
}

export function createMarketplace({
  directory = process.env.ESTATE_DATA || './data',
  secure = process.env.NODE_ENV === 'production',
  origin = process.env.APP_ORIGIN,
  dist = resolve('dist'),
} = {}) {
  check(
    !secure || (origin && new URL(origin).protocol === 'https:' && new URL(origin).origin === origin),
    500,
    'Production requires an HTTPS APP_ORIGIN without a trailing slash.',
  )
  const uploads = join(directory, 'uploads')
  mkdirSync(uploads, { recursive: true, mode: 0o700 })
  const documents = documentStore(directory, secure)
  const db = new DatabaseSync(join(directory, 'estate.sqlite'))
  db.exec(schema)
  if (secure && db.prepare('SELECT id FROM demo_seed WHERE id=1').get()) {
    db.close()
    fail(500, 'Use a separate ESTATE_DATA directory without demo accounts for production.')
  }
  const statements = new Map()
  function statement(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  const get = (sql, ...args) => statement(sql).get(...args)
  const all = (sql, ...args) => statement(sql).all(...args)
  const run = (sql, ...args) => statement(sql).run(...args)
  const routes = []
  const clients = new Map()
  const limits = new Map()
  const proxyIp = process.env.ESTATE_TRUST_PROXY_IP
  function clientIp(req) {
    const peer = req.socket.remoteAddress
    const source = req.headers['x-real-ip']
    return proxyIp === peer && typeof source === 'string' && isIP(source) ? source : peer
  }
  let pendingNotifications = null
  function broadcast(id) {
    for (const peer of clients.get(id) ?? []) {
      if (!peer.res.write('event: update\ndata: {}\n\n')) peer.res.destroy()
    }
  }
  function disconnect(id, token) {
    for (const peer of clients.get(id) ?? []) if (!token || peer.token === token) peer.res.end()
  }
  function atomic(callback) {
    db.exec('BEGIN IMMEDIATE')
    pendingNotifications = new Set()
    let result
    let committed = false
    try {
      result = callback()
      db.exec('COMMIT')
      committed = true
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    } finally {
      const ids = pendingNotifications
      pendingNotifications = null
      if (committed) for (const id of ids) broadcast(id)
    }
    return result
  }
  const notify = (id, body, link) => {
    run('INSERT INTO notifications(user_id,body,link) VALUES (?,?,?)', id, body, link)
    if (pendingNotifications) pendingNotifications.add(id)
    else broadcast(id)
  }
  const audit = (id, action, target) =>
    run('INSERT INTO activity(actor_id,action,target) VALUES (?,?,?)', id, action, String(target))
  const userFor = (token) =>
    token &&
    get(
      `SELECT u.id,u.name,u.email,u.role,s.expires FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.suspended=0`,
      token,
      now(),
    )
  const route = (method, path, access, handler) =>
    routes.push({ method, access, handler, pattern: new RegExp(`^${path.replace(':id', '([0-9a-f-]+)')}$`) })
  function rate(key, max, seconds) {
    const existing = limits.get(key)
    const limit = existing && existing.until > now() ? existing : { count: 0, until: now() + seconds }
    check(
      limit.count < max && (existing || limits.size < 20000),
      429,
      'Too many requests. Try again shortly.',
    )
    limit.count++
    limits.set(key, limit)
  }
  async function createUser(data, role) {
    const name = text(data.name, 'Name', 80, 2)
    const address = email(data.email)
    const encoded = await password(data.password)
    check(
      !get('SELECT id FROM users WHERE email=?', address),
      409,
      'This email address is already registered.',
    )
    const id = Number(
      run('INSERT INTO users(name,email,password,role) VALUES (?,?,?,?)', name, address, encoded, role)
        .lastInsertRowid,
    )
    return { id, name, email: address, role }
  }
  function startSession(user, res) {
    run('DELETE FROM sessions WHERE expires<=?', now())
    const token = randomBytes(32).toString('hex')
    run('INSERT INTO sessions(token,user_id,expires) VALUES (?,?,?)', hash(token), user.id, now() + 7 * DAY)
    res.setHeader('Set-Cookie', cookie(token, 7 * DAY))
    return { user }
  }
  const cookie = (token, age) =>
    `estate_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`
  route('GET', '/api/session', 'public', ({ user }) => ({ user: user || null }))
  route('POST', '/api/register', 'public', async ({ req, res }) => {
    rate(`registration:${clientIp(req)}`, 12, 3600)
    return startSession(await createUser(await json(req), 'member'), res)
  })
  route('POST', '/api/login', 'public', async ({ req, res }) => {
    rate(`login:${clientIp(req)}`, 40, 900)
    const data = await json(req)
    const address = email(data.email)
    rate(`login-email:${hash(address)}`, 12, 900)
    const row = get('SELECT * FROM users WHERE email=?', address)
    const matched = await password(data.password, row?.password || badPassword)
    check(
      matched && row && !get('SELECT suspended FROM users WHERE id=?', row.id).suspended,
      401,
      'Email or password is incorrect, or this account is unavailable.',
    )
    return startSession({ id: row.id, name: row.name, email: row.email, role: row.role }, res)
  })
  route('POST', '/api/logout', 'public', ({ res, token, user }) => {
    if (token) run('DELETE FROM sessions WHERE token=?', token)
    if (user) disconnect(user.id, token)
    res.setHeader('Set-Cookie', cookie('', 0))
    return { ok: true }
  })
  route('PATCH', '/api/account/password', 'member', async ({ user, token, req }) => {
    rate(`password:${user.id}`, 8, 3600)
    const data = await json(req)
    const account = get('SELECT password FROM users WHERE id=?', user.id)
    check(await password(data.current, account.password), 400, 'Your current password is incorrect.')
    check(data.current !== data.next, 400, 'Choose a different new password.')
    const replacement = await password(data.next)
    check(userFor(token), 401, 'Sign in to continue.')
    atomic(() => {
      check(
        run('UPDATE users SET password=? WHERE id=? AND password=?', replacement, user.id, account.password)
          .changes,
        409,
        'The password changed. Sign in again.',
      )
      run('DELETE FROM sessions WHERE user_id=? AND token<>?', user.id, token)
      audit(user.id, 'Changed password', user.id)
    })
    for (const peer of clients.get(user.id) ?? []) if (peer.token !== token) peer.res.end()
    return { ok: true }
  })
  route('POST', '/api/support', 'public', async ({ user, req }) => {
    rate(`support:${user?.id ?? clientIp(req)}`, 8, 3600)
    const data = await json(req)
    const name = user?.name || text(data.name, 'Name', 80, 2)
    const address = user?.email || email(data.email)
    const message = text(data.message, 'Message', 2500, 10)
    atomic(() => {
      run(
        'INSERT INTO support(name,email,message,user_id) VALUES (?,?,?,?)',
        name,
        address,
        message,
        user?.id ?? null,
      )
      for (const admin of all("SELECT id FROM users WHERE role='admin' AND suspended=0"))
        notify(admin.id, 'New support enquiry', '/admin')
    })
    return { ok: true }
  })
  route('GET', '/api/notifications', 'member', ({ user, url }) => {
    const before = url.searchParams.get('before')
    check(!before || /^\d{1,15}$/.test(before), 400, 'Invalid notification cursor.')
    const items = all(
      'SELECT * FROM notifications WHERE user_id=? AND id<? ORDER BY id DESC LIMIT 51',
      user.id,
      Number(before || Number.MAX_SAFE_INTEGER),
    )
    return {
      items: items.slice(0, 50),
      hasOlder: items.length > 50,
      unread: get('SELECT count(*) count FROM notifications WHERE user_id=? AND read_at IS NULL', user.id)
        .count,
    }
  })
  route('POST', '/api/notifications/read', 'member', ({ user }) => {
    run('UPDATE notifications SET read_at=unixepoch() WHERE user_id=? AND read_at IS NULL', user.id)
    broadcast(user.id)
    return { ok: true }
  })
  route('GET', '/api/events', 'member', ({ res, token, user }) => {
    const peers = clients.get(user.id) ?? new Set()
    check(peers.size < 6, 429, 'Close another marketplace tab to receive live updates.')
    const peer = { res, token }
    peers.add(peer)
    clients.set(user.id, peers)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
    res.write('retry: 4000\nevent: update\ndata: {}\n\n')
    const heartbeat = setInterval(() => {
      if (!userFor(token)) res.end()
      else if (!res.write(': heartbeat\n\n')) res.destroy()
    }, 25000)
    res.on('close', () => {
      clearInterval(heartbeat)
      peers.delete(peer)
      if (!peers.size) clients.delete(user.id)
    })
  })
  const app = { route, all, get, run, atomic, notify, audit, serveFile, uploads, disconnect, documents }
  listings(app)
  workflows(app)
  administration(app)

  let activeUploads = 0
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    function send(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname.startsWith('/api/')) {
        const method = req.method === 'HEAD' ? 'GET' : req.method
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          const source = req.headers.origin
          if (source) {
            let same = source === origin
            if (!origin && !secure) {
              try {
                same = new URL(source).host === req.headers.host
              } catch {
                same = false
              }
            }
            check(same, 403, 'Cross-origin writes are blocked.')
          }
          check(req.headers['sec-fetch-site'] !== 'cross-site', 403, 'Cross-origin writes are blocked.')
        }
        for (const entry of routes) {
          if (entry.method !== method) continue
          const match = entry.pattern.exec(url.pathname)
          if (!match) continue
          const token = sessionCookie(req)
          const hashed = token && hash(token)
          const user = userFor(hashed)
          if (entry.access !== 'public') check(user, 401, 'Sign in to continue.')
          if (entry.access === 'admin') check(user.role === 'admin', 403, 'Administrator access is required.')
          if (user && !['GET', 'HEAD'].includes(req.method)) rate(`user:${user.id}`, 120, 60)
          const upload = method === 'POST' && /^\/api\/listings\/\d+\/files$/.test(url.pathname)
          if (upload) {
            check(activeUploads < 4, 503, 'The upload service is busy. Try again shortly.')
            rate(`upload:${user.id}`, 35, 3600)
            activeUploads++
          }
          try {
            const result = await entry.handler({
              req,
              res,
              url,
              user,
              token: hashed,
              id: /^\d{1,15}$/.test(match[1]) ? Number(match[1]) : match[1],
            })
            if (!res.headersSent) send(200, result)
          } finally {
            if (upload) activeUploads--
          }
          return
        }
        fail(404, 'Endpoint not found.')
      }
      check(['GET', 'HEAD'].includes(req.method), 405, 'Method not allowed.')
      const pathname = decodeURIComponent(url.pathname)
      const path = resolve(dist, `.${pathname}`)
      check(path === dist || path.startsWith(`${dist}${sep}`), 404, 'File not found.')
      const extension = extname(path)
      if (extension && Object.hasOwn(mime, extension)) {
        if (pathname.startsWith('/assets/'))
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        return serveFile(req, res, path, mime[extension])
      }
      check(!extension, 404, 'File not found.')
      return serveFile(req, res, join(dist, 'index.html'), mime['.html'])
    } catch (error) {
      if (!error.status) console.error(error)
      if (!res.headersSent) {
        res.setHeader('Cache-Control', 'no-store')
        send(error.status || 500, {
          error: error.status ? error.message : 'Something went wrong. Please try again.',
        })
      } else res.destroy()
    }
  })
  server.requestTimeout = 60_000
  const cleanup = setInterval(() => {
    for (const [key, limit] of limits) if (limit.until <= now()) limits.delete(key)
    run('DELETE FROM sessions WHERE expires<=?', now())
  }, 60000)
  cleanup.unref()
  server.on('close', () => {
    clearInterval(cleanup)
    db.close()
  })
  return {
    server,
    createAdmin: (data) => createUser(data, 'admin'),
    seedDemo: () => {
      check(!secure, 403, 'Demo data is available only in local development.')
      return seedDemo(app)
    },
    disconnectAll: () => {
      for (const id of clients.keys()) disconnect(id)
    },
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { server, createAdmin, disconnectAll } = createMarketplace()
  if (process.argv[2] === 'create-admin') {
    try {
      const admin = await createAdmin({
        name: process.env.ADMIN_NAME || 'Marketplace administrator',
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      })
      console.log(`Created administrator ${admin.email}`)
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    } finally {
      server.close()
    }
  } else {
    const port = Number(process.env.PORT || 3001)
    server.listen(port, process.env.HOST || '127.0.0.1', () =>
      console.log(`Marketplace listening on port ${port}`),
    )
    const stop = () => {
      disconnectAll()
      server.close()
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  }
}
