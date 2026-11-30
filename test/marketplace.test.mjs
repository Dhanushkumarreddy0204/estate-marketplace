import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createMarketplace } from '../server/index.mjs'

const password = 'independent test password 123'
const listingFields = {
  title: 'Garden apartment',
  description: 'A bright apartment with a balcony overlooking a private garden.',
  type: 'Apartment',
  city: 'Hyderabad',
  region: 'Telangana',
  locality: 'Kondapur',
  price: 8_000_000,
  currency: 'INR',
  beds: 2,
  baths: 2,
  area: 1300,
  amenities: 'Parking, Garden',
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRdwAAAAASUVORK5CYII=',
  'base64',
)

async function start(directory) {
  const app = createMarketplace({ directory })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const origin = `http://127.0.0.1:${app.server.address().port}`
  function client() {
    let cookie
    return async function call(path, method = 'GET', data, status = 200, extra = {}) {
      const headers = { ...(cookie && { Cookie: cookie }), ...extra }
      if (data !== undefined && !Buffer.isBuffer(data)) headers['Content-Type'] = 'application/json'
      const response = await fetch(`${origin}/api${path}`, {
        method,
        headers,
        body: data === undefined || Buffer.isBuffer(data) ? data : JSON.stringify(data),
      })
      const nextCookie = response.headers.get('set-cookie')
      if (nextCookie) cookie = nextCookie.split(';')[0]
      if (path === '/events' && status === 200) return response
      const content = response.headers.get('content-type')
      const body = content?.includes('application/json')
        ? await response.json()
        : Buffer.from(await response.arrayBuffer())
      assert.equal(response.status, status, `${method} ${path} → ${JSON.stringify(body)}`)
      return body
    }
  }
  return {
    ...app,
    client,
    async close() {
      app.disconnectAll()
      app.server.closeAllConnections()
      await new Promise((resolve) => app.server.close(resolve))
    },
  }
}

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'estate-test-'))
  let app = await start(directory)
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  const address = (name) => `${name}@example.test`
  await app.createAdmin({ name: 'Admin', email: address('admin'), password })
  const admin = app.client()
  await admin('/login', 'POST', { email: address('admin'), password })
  async function register(name) {
    const client = app.client()
    await client('/register', 'POST', { name, email: address(name), password })
    return client
  }
  async function publish(seller, options = {}) {
    const { id } = await seller('/listings', 'POST', { ...listingFields, ...options })
    const photo = await seller(`/listings/${id}/files?name=photo.png`, 'POST', png, 200, {
      'Content-Type': 'image/png',
    })
    const doc = await seller(
      `/listings/${id}/files?name=ownership.pdf`,
      'POST',
      Buffer.from('%PDF-1.7\nfixture'),
      200,
      { 'Content-Type': 'application/pdf' },
    )
    await seller(`/listings/${id}/submit`, 'POST')
    await admin(`/admin/listings/${id}`, 'PATCH', { decision: 'verified' })
    return { id, photo, doc }
  }
  return {
    directory,
    app,
    admin,
    register,
    publish,
    async reopen() {
      await app.close()
      app = await start(directory)
      return app
    },
  }
}

test('marketplace journey: review, media, search, notifications, visit, negotiation, reservation and closing', async (t) => {
  const { directory, app, admin, register, publish, reopen } = await fixture(t)
  const [seller, buyer, rival] = await Promise.all(['Seller', 'Buyer', 'Rival'].map(register))
  const visitor = app.client()
  const { id, photo, doc } = await publish(seller)
  const { id: secondListing } = await buyer('/listings', 'POST', {
    ...listingFields,
    title: 'Buyer can also sell',
  })
  await buyer(`/listings/${secondListing}/submit`, 'POST', undefined, 400)
  await visitor(`/listings/${secondListing}`, 'GET', undefined, 404)
  await rival(`/listings/${id}`, 'PATCH', listingFields, 404)
  await visitor(`/files/${doc.id}`, 'GET', undefined, 404)
  await buyer(`/files/${doc.id}`, 'GET', undefined, 404)
  assert.ok((await admin(`/files/${doc.id}`)).toString().startsWith('%PDF-'))
  assert.equal((await readFile(join(directory, 'uploads', doc.id))).includes('%PDF-'), false)
  assert.deepEqual(
    await visitor(`/files/${photo.id}`, 'GET', undefined, 206, { Range: 'bytes=0-7' }),
    png.subarray(0, 8),
  )
  const catalog = await visitor(
    '/listings?q=hyderabad&type=Apartment&beds=2&min=1000000&currency=INR&status=available',
  )
  assert.equal(catalog.total, 1)
  assert.equal(catalog.items[0].id, id)
  assert.equal(catalog.items[0].review_note, undefined)
  assert.equal((await visitor(`/listings/${id}`)).files.length, 1)
  await buyer(`/listings/${id}/favourite`, 'PUT')
  assert.equal((await buyer('/dashboard')).favourites[0].id, id)
  await buyer('/admin', 'GET', undefined, 403)
  await seller(`/listings/${id}/thread`, 'POST', undefined, 400)
  const [{ id: thread }, { id: competingThread }] = await Promise.all([
    buyer(`/listings/${id}/thread`, 'POST'),
    rival(`/listings/${id}/thread`, 'POST'),
  ])
  const eventStream = (await seller('/events')).body.getReader()
  assert.match(Buffer.from((await eventStream.read()).value).toString(), /event: update/)
  await buyer(`/threads/${thread}/messages`, 'POST', { body: 'Can we see the apartment?' })
  assert.match(Buffer.from((await eventStream.read()).value).toString(), /event: update/)
  await eventStream.cancel()
  assert.equal((await seller(`/threads/${thread}`)).messages[0].body, 'Can we see the apartment?')
  assert.ok((await seller('/notifications')).unread > 0)
  await seller('/notifications/read', 'POST')
  assert.equal((await seller('/notifications')).unread, 0)
  await rival(`/threads/${thread}`, 'GET', undefined, 404)
  await visitor(`/threads/${thread}`, 'GET', undefined, 401)
  const appointment = Math.floor(Date.now() / 1000) + 86400
  await buyer(`/threads/${thread}/visits`, 'POST', { scheduled_at: appointment, note: 'Meet at reception' })
  const visit = (await buyer(`/threads/${thread}`)).visits[0]
  await buyer(`/visits/${visit.id}`, 'PATCH', { status: 'confirmed' }, 409)
  await seller(`/visits/${visit.id}`, 'PATCH', { status: 'confirmed' })
  await rival(`/threads/${competingThread}/visits`, 'POST', { scheduled_at: appointment, note: '' })
  const competingVisit = (await rival(`/threads/${competingThread}`)).visits[0]
  await seller(`/visits/${competingVisit.id}`, 'PATCH', { status: 'confirmed' }, 409)
  await buyer(`/threads/${thread}/offers`, 'POST', { amount: 7_300_000 })
  const first = (await seller(`/threads/${thread}`)).offers[0]
  await seller(`/threads/${thread}/offers`, 'POST', {
    amount: 7_650_000,
    parent_id: first.id,
    note: 'Includes parking',
  })
  const [counter, initial] = (await buyer(`/threads/${thread}`)).offers
  assert.equal(initial.status, 'countered')
  await seller(`/offers/${counter.id}`, 'PATCH', { status: 'accepted' }, 409)
  await rival(`/threads/${competingThread}/offers`, 'POST', { amount: 7_800_000 })
  const rivalOffer = (await rival(`/threads/${competingThread}`)).offers[0]
  const { dealId } = await buyer(`/offers/${counter.id}`, 'PATCH', { status: 'accepted' })
  assert.equal((await visitor(`/listings/${id}`)).status, 'reserved')
  await seller(`/offers/${rivalOffer.id}`, 'PATCH', { status: 'accepted' }, 409)
  assert.equal((await rival(`/threads/${competingThread}`)).offers[0].status, 'closed')
  assert.equal((await rival(`/threads/${competingThread}`)).visits[0].status, 'cancelled')
  await seller(`/listings/${id}`, 'DELETE', undefined, 409)
  await rival(`/deals/${dealId}/confirm`, 'PATCH', undefined, 404)
  await admin(
    `/admin/deals/${dealId}`,
    'PATCH',
    { status: 'sold', reference: 'External closing record 2026-01' },
    409,
  )
  await buyer(`/deals/${dealId}/confirm`, 'PATCH')
  await seller(`/deals/${dealId}/confirm`, 'PATCH')
  await admin(`/admin/deals/${dealId}`, 'PATCH', {
    status: 'sold',
    reference: 'External closing record 2026-01',
  })
  assert.equal((await visitor(`/listings/${id}`)).status, 'sold')
  assert.equal((await seller('/dashboard')).deals[0].reference, 'External closing record 2026-01')
  assert.ok((await admin('/admin?section=activity')).items.some((item) => item.action === 'Transaction sold'))
  const restarted = await reopen()
  assert.equal((await restarted.client()(`/listings/${id}`)).status, 'sold')
})

test('cancellation, fraud reports, edits and administrative moderation', async (t) => {
  const { app, admin, register, publish } = await fixture(t)
  const seller = await register('seller')
  const buyer = await register('buyer')
  const outsider = app.client()
  const { id } = await publish(seller)
  const { id: thread } = await buyer(`/listings/${id}/thread`, 'POST')
  await buyer(`/threads/${thread}/offers`, 'POST', { amount: 8_000_000 })
  const offer = (await buyer(`/threads/${thread}`)).offers[0]
  const { dealId } = await seller(`/offers/${offer.id}`, 'PATCH', { status: 'accepted' })
  await buyer(`/deals/${dealId}/cancel`, 'POST', { reason: 'External agreement cancelled' })
  await seller(`/deals/${dealId}/cancel`, 'POST', { reason: 'Duplicate request' }, 409)
  await admin(`/admin/deals/${dealId}/dismiss-cancellation`, 'PATCH')
  await buyer(`/deals/${dealId}/cancel`, 'POST', { reason: 'Agreement withdrawn' })
  await admin(`/admin/deals/${dealId}`, 'PATCH', {
    status: 'cancelled',
    reference: 'Parties agreed to cancel',
  })
  assert.equal((await outsider(`/listings/${id}`)).status, 'available')
  await buyer(`/listings/${id}/report`, 'POST', {
    reason: 'Incorrect information',
    details: 'The property information needs checking.',
  })
  await buyer(`/listings/${id}/report`, 'POST', { reason: 'Incorrect information' }, 409)
  const report = (await admin('/admin?section=reports')).items[0]
  await admin(`/admin/reports/${report.id}`, 'PATCH', {
    status: 'resolved',
    note: 'Checked listing and contacted seller.',
  })
  await seller(`/listings/${id}`, 'PATCH', { ...listingFields, price: 8_200_000 })
  await buyer(`/listings/${id}`, 'GET', undefined, 404)
  await seller(`/listings/${id}/submit`, 'POST')
  await admin(`/admin/listings/${id}`, 'PATCH', {
    decision: 'rejected',
    note: 'Please check advertised price.',
  })
  assert.equal((await seller(`/listings/${id}`)).review, 'rejected')
  await seller(`/listings/${id}`, 'DELETE')
  assert.equal((await seller('/dashboard')).listings.length, 0)
})

test('account controls, invalid upload rejection, cross-origin policy and support intake', async (t) => {
  const { app, admin, register } = await fixture(t)
  const user = await register('Member')
  const secondClient = app.client()
  const { user: account } = await secondClient('/login', 'POST', { email: 'member@example.test', password })
  await user('/listings', 'POST', listingFields, 403, { Origin: 'https://unrelated.example' })
  const { id } = await user('/listings', 'POST', listingFields)
  await user(`/listings/${id}/files?name=not-an-image.png`, 'POST', Buffer.from('not a png'), 415, {
    'Content-Type': 'image/png',
  })
  const video = Buffer.from('0000ftypisomtesting')
  const uploaded = await user(`/listings/${id}/files?name=tour.mp4`, 'POST', video, 200, {
    'Content-Type': 'video/mp4',
  })
  assert.equal((await user(`/listings/${id}`)).files[0].kind, 'video')
  await user(`/files/${uploaded.id}`, 'DELETE')
  await user(`/files/${uploaded.id}`, 'GET', undefined, 404)
  const replacement = 'new password just for the fixture'
  await user('/account/password', 'PATCH', { current: password, next: replacement })
  await secondClient('/dashboard', 'GET', undefined, 401)
  await secondClient('/login', 'POST', { email: account.email, password }, 401)
  await secondClient('/login', 'POST', { email: account.email, password: replacement })
  await admin(`/admin/users/${account.id}`, 'PATCH', { suspended: true })
  await user('/dashboard', 'GET', undefined, 401)
  await secondClient('/login', 'POST', { email: account.email, password: replacement }, 401)
  await admin(`/admin/users/${account.id}`, 'PATCH', { suspended: false })
  await secondClient('/login', 'POST', { email: account.email, password: replacement })
  const outsider = app.client()
  await outsider('/support', 'POST', {
    name: 'Support visitor',
    email: 'support@example.test',
    message: 'Can you check my pending listing?',
  })
  const enquiry = (await admin('/admin?section=support')).items[0]
  assert.equal(enquiry.message, 'Can you check my pending listing?')
  await admin(`/admin/support/${enquiry.id}`, 'PATCH')
  assert.equal((await admin('/admin?section=support')).items[0].resolved, 1)
})

test('simultaneous acceptances cannot create two reservations for the same listing', async (t) => {
  const { app, register, publish } = await fixture(t)
  const [seller, buyer, rival] = await Promise.all(['Seller', 'Buyer', 'Rival'].map(register))
  const { id } = await publish(seller)
  const threads = await Promise.all([
    buyer(`/listings/${id}/thread`, 'POST'),
    rival(`/listings/${id}/thread`, 'POST'),
  ])
  await Promise.all(
    threads.map(async (thread, index) => {
      const client = [buyer, rival][index]
      await client(`/threads/${thread.id}/offers`, 'POST', { amount: 7_000_000 })
    }),
  )
  const offers = await Promise.all(
    threads.map(async (thread) => (await seller(`/threads/${thread.id}`)).offers[0]),
  )
  const results = await Promise.allSettled(
    offers.map((offer) => seller(`/offers/${offer.id}`, 'PATCH', { status: 'accepted' })),
  )
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(results.find((result) => result.status === 'rejected').reason.actual, 409)
  assert.equal((await seller('/dashboard')).deals.length, 1)
  assert.equal((await app.client()(`/listings/${id}`)).status, 'reserved')
})
