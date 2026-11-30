import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

async function withDev(directory, args, verify) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, ESTATE_DATA: directory, ESTATE_DEMO: '1', APP_ORIGIN: 'https://estate.example' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stderr.on('data', (chunk) => { output += chunk })
  const closed = once(child, 'close')
  const timer = setTimeout(() => child.kill(), 15_000)

  try {
    const origin = await Promise.race([
      new Promise((resolve) => {
        let stdout = ''
        child.stdout.on('data', (chunk) => {
          stdout += chunk
          const match = stdout.match(/http:\/\/localhost:\d+/)
          if (match) resolve(match[0])
        })
      }),
      closed.then(([code]) => { throw new Error(`Dev server exited (${code}): ${output}`) }),
    ])
    const client = () => {
      let cookie
      return async (path, { body, source = origin, status = 200, raw = false } = {}) => {
        const response = await fetch(`${origin}/api${path}`, {
          method: body ? 'POST' : 'GET',
          signal: AbortSignal.timeout(5000),
          headers: {
            Origin: source,
            'Sec-Fetch-Site': source === origin ? 'same-origin' : 'cross-site',
            ...(body && { 'Content-Type': 'application/json' }),
            ...(cookie && { Cookie: cookie }),
          },
          body: body && JSON.stringify(body),
        })
        const content = raw ? await response.arrayBuffer() : await response.json()
        assert.equal(response.status, status, `${path}: ${JSON.stringify(content)}`)
        const next = response.headers.get('set-cookie')
        if (next) cookie = next.split(';')[0]
        return content
      }
    }
    await verify(client)
  } finally {
    clearTimeout(timer)
    child.kill()
    await closed
  }
}

test('Vite supports browser auth, blocks cross-origin writes and serves persistent demo data', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'estate-dev-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  await withDev(directory, ['node_modules/vite/bin/vite.js'], async (client) => {
    const account = client()
    const details = { name: 'Test Member', email: 'member@estate.example', password: 'TestPassword123!' }
    await account('/register', { body: details, source: 'https://unrelated.example', status: 403 })
    await account('/register', { body: details })
    assert.equal((await account('/session')).user.email, details.email)
    await account('/logout', { body: {} })
    assert.equal((await account('/session')).user, null)
    assert.equal((await account('/login', { body: details })).user.email, details.email)

    const visitor = client()
    const { items, total } = await visitor('/listings')
    assert.equal(total, 4)
    assert.equal(new Set(items.map((listing) => listing.seller)).size, 2)
    for (const item of items) {
      const image = await visitor(`/files/${item.cover_id}`, { raw: true })
      assert.deepEqual([...new Uint8Array(image, 0, 3)], [255, 216, 255])
    }

    const buyer = client()
    const demoPassword = 'EstateDemo2026!'
    await buyer('/login', { body: { email: 'buyer@estate.example', password: demoPassword } })
    const dashboard = await buyer('/dashboard')
    assert.equal(dashboard.favourites.length, 2)
    assert.equal(dashboard.threads.length, 2)
    for (const thread of dashboard.threads) {
      const enquiry = await buyer(`/threads/${thread.id}`)
      assert.equal(enquiry.messages.length, 2)
      assert.equal(enquiry.visits.length, 1)
    }
    for (const name of ['priya', 'arjun']) {
      const seller = client()
      await seller('/login', { body: { email: `${name}@estate.example`, password: demoPassword } })
      assert.equal((await seller('/dashboard')).listings.length, 2)
    }
  })

  await withDev(directory, ['server/dev.mjs'], async (client) => {
    assert.equal((await client()('/listings')).total, 4)
  })
})
