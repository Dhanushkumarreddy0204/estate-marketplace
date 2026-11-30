import { check, choice, json, now, number, text } from './core.mjs'

export function workflows(app) {
  const { route, all, get, run, atomic, notify, audit } = app
  const threadSql = `SELECT t.*,l.title,l.status,l.review,l.deleted,l.currency,b.name buyer,s.name seller,b.suspended buyer_suspended,s.suspended seller_suspended
    FROM threads t JOIN listings l ON l.id=t.listing_id JOIN users b ON b.id=t.buyer_id JOIN users s ON s.id=t.seller_id`
  function threadFor(id, user) {
    const thread = get(`${threadSql} WHERE t.id=? AND (t.buyer_id=? OR t.seller_id=?)`, id, user.id, user.id)
    check(thread, 404, 'Conversation not found.')
    return thread
  }
  function active(thread, availableOnly = false) {
    check(
      !thread.deleted && thread.review === 'verified' && !thread.buyer_suspended && !thread.seller_suspended,
      409,
      'This conversation is read-only.',
    )
    if (availableOnly) check(thread.status === 'available', 409, 'This property is no longer available.')
  }
  const other = (thread, user) => (thread.buyer_id === user.id ? thread.seller_id : thread.buyer_id)
  const threadLink = (id) => `/inbox/${id}`
  route('POST', '/api/listings/:id/thread', 'member', ({ id, user }) => {
    const listing = get(
      `SELECT l.* FROM listings l JOIN users s ON s.id=l.seller_id WHERE l.id=? AND l.deleted=0 AND l.review='verified' AND s.suspended=0`,
      id,
    )
    check(listing, 404, 'Listing not found.')
    check(listing.seller_id !== user.id, 400, 'This is your listing.')
    const existing = get('SELECT id FROM threads WHERE listing_id=? AND buyer_id=?', id, user.id)
    if (existing) return existing
    check(listing.status === 'available', 409, 'This property is no longer available.')
    return {
      id: Number(
        run(
          'INSERT INTO threads(listing_id,buyer_id,seller_id) VALUES (?,?,?)',
          id,
          user.id,
          listing.seller_id,
        ).lastInsertRowid,
      ),
    }
  })
  route('GET', '/api/threads/:id', 'member', ({ id, user, url }) => {
    const thread = threadFor(id, user)
    const before = number(
      url.searchParams.get('before') || Number.MAX_SAFE_INTEGER,
      'Message cursor',
      1,
      Number.MAX_SAFE_INTEGER,
    )
    const messages = all(
      'SELECT * FROM messages WHERE thread_id=? AND id<? ORDER BY id DESC LIMIT 51',
      id,
      before,
    )
    const hasOlder = messages.length > 50
    return {
      thread,
      messages: messages.slice(0, 50).reverse(),
      hasOlder,
      offers: all('SELECT * FROM offers WHERE thread_id=? ORDER BY id DESC LIMIT 100', id),
      visits: all('SELECT * FROM visits WHERE thread_id=? ORDER BY id DESC LIMIT 100', id),
    }
  })
  route('POST', '/api/threads/:id/messages', 'member', async ({ id, user, req }) => {
    const body = text((await json(req)).body, 'Message', 2500)
    const thread = threadFor(id, user)
    active(thread)
    atomic(() => {
      run('INSERT INTO messages(thread_id,author_id,body) VALUES (?,?,?)', id, user.id, body)
      notify(other(thread, user), `New message about ${thread.title}`, threadLink(id))
    })
    return { ok: true }
  })
  route('POST', '/api/threads/:id/visits', 'member', async ({ id, user, req }) => {
    const data = await json(req)
    const scheduled = number(data.scheduled_at, 'Visit time', now() + 600, now() + 180 * 86400)
    const note = text(data.note ?? '', 'Visit note', 500, 0)
    const thread = threadFor(id, user)
    active(thread, true)
    check(
      !get(
        "SELECT id FROM visits WHERE thread_id=? AND status IN ('pending','confirmed') AND scheduled_at>?",
        id,
        now(),
      ),
      409,
      'This conversation already has an upcoming visit.',
    )
    atomic(() => {
      run(
        'INSERT INTO visits(thread_id,proposed_by,scheduled_at,note) VALUES (?,?,?,?)',
        id,
        user.id,
        scheduled,
        note,
      )
      notify(other(thread, user), `Visit requested for ${thread.title}`, threadLink(id))
    })
    return { ok: true }
  })
  route('PATCH', '/api/visits/:id', 'member', async ({ id, user, req }) => {
    const status = choice(
      (await json(req)).status,
      ['confirmed', 'declined', 'cancelled', 'completed'],
      'visit action',
    )
    const visit = get('SELECT * FROM visits WHERE id=?', id)
    check(visit, 404, 'Visit not found.')
    const thread = threadFor(visit.thread_id, user)
    if (status !== 'cancelled') active(thread, status === 'confirmed')
    const pending = visit.status === 'pending'
    const confirmed = visit.status === 'confirmed'
    const future = visit.scheduled_at > now()
    const allowed = {
      confirmed: pending && future && visit.proposed_by !== user.id,
      declined: pending && future && visit.proposed_by !== user.id,
      cancelled: (pending && visit.proposed_by === user.id) || (confirmed && future),
      completed: confirmed && !future && thread.seller_id === user.id,
    }
    check(allowed[status], 409, 'That visit action is unavailable.')
    if (status === 'confirmed') {
      check(
        !get(
          `SELECT v.id FROM visits v JOIN threads t ON t.id=v.thread_id WHERE v.status='confirmed' AND
        (t.seller_id IN (?,?) OR t.buyer_id IN (?,?)) AND abs(v.scheduled_at-?)<3600`,
          thread.buyer_id,
          thread.seller_id,
          thread.buyer_id,
          thread.seller_id,
          visit.scheduled_at,
        ),
        409,
        'One of the participants already has a visit within this time window.',
      )
    }
    atomic(() => {
      run('UPDATE visits SET status=? WHERE id=?', status, id)
      notify(other(thread, user), `Visit ${status} for ${thread.title}`, threadLink(thread.id))
    })
    return { ok: true }
  })
  route('POST', '/api/threads/:id/offers', 'member', async ({ id, user, req }) => {
    const data = await json(req)
    const amount = number(data.amount, 'Offer amount')
    const note = text(data.note ?? '', 'Offer note', 1000, 0)
    const thread = threadFor(id, user)
    active(thread, true)
    const pending = get("SELECT * FROM offers WHERE thread_id=? AND status='pending'", id)
    if (data.parent_id != null) {
      check(
        pending && pending.id === number(data.parent_id, 'Offer ID') && pending.author_id !== user.id,
        409,
        'This offer is no longer eligible for a counteroffer.',
      )
    } else {
      check(
        !pending && thread.buyer_id === user.id,
        409,
        'The buyer can start a new offer after the current offer is resolved.',
      )
    }
    atomic(() => {
      if (pending) run("UPDATE offers SET status='countered' WHERE id=?", pending.id)
      run(
        'INSERT INTO offers(thread_id,author_id,parent_id,amount,currency,note) VALUES (?,?,?,?,?,?)',
        id,
        user.id,
        pending?.id ?? null,
        amount,
        thread.currency,
        note,
      )
      notify(
        other(thread, user),
        `${pending ? 'Counteroffer' : 'New offer'} for ${thread.title}`,
        threadLink(id),
      )
    })
    return { ok: true }
  })
  route('PATCH', '/api/offers/:id', 'member', async ({ id, user, req }) => {
    const status = choice((await json(req)).status, ['accepted', 'declined', 'withdrawn'], 'offer action')
    const offer = get('SELECT * FROM offers WHERE id=?', id)
    check(offer, 404, 'Offer not found.')
    const thread = threadFor(offer.thread_id, user)
    active(thread, status === 'accepted')
    check(
      offer.status === 'pending' &&
        (status === 'withdrawn' ? offer.author_id === user.id : offer.author_id !== user.id),
      409,
      'That offer action is unavailable.',
    )
    return atomic(() => {
      run('UPDATE offers SET status=? WHERE id=?', status, id)
      notify(other(thread, user), `Offer ${status} for ${thread.title}`, threadLink(thread.id))
      if (status !== 'accepted') return { ok: true }
      const dealId = Number(
        run(
          'INSERT INTO deals(listing_id,thread_id,offer_id,buyer_id,seller_id,amount,currency) VALUES (?,?,?,?,?,?,?)',
          thread.listing_id,
          thread.id,
          id,
          thread.buyer_id,
          thread.seller_id,
          offer.amount,
          offer.currency,
        ).lastInsertRowid,
      )
      run("UPDATE listings SET status='reserved',updated_at=unixepoch() WHERE id=?", thread.listing_id)
      const competing = all(
        `SELECT DISTINCT t.buyer_id FROM threads t LEFT JOIN offers o ON o.thread_id=t.id AND o.status='pending'
        LEFT JOIN visits v ON v.thread_id=t.id AND v.status IN ('pending','confirmed') AND v.scheduled_at>unixepoch()
        WHERE t.listing_id=? AND t.id<>? AND (o.id IS NOT NULL OR v.id IS NOT NULL)`,
        thread.listing_id,
        thread.id,
      )
      run(
        "UPDATE offers SET status='closed' WHERE status='pending' AND thread_id IN (SELECT id FROM threads WHERE listing_id=?)",
        thread.listing_id,
      )
      run(
        "UPDATE visits SET status='cancelled' WHERE status IN ('pending','confirmed') AND scheduled_at>unixepoch() AND thread_id IN (SELECT id FROM threads WHERE listing_id=? AND id<>?)",
        thread.listing_id,
        thread.id,
      )
      const informed = new Set(competing.map(({ buyer_id }) => buyer_id))
      for (const buyerId of informed)
        notify(buyerId, `Property reserved: ${thread.title}`, `/property/${thread.listing_id}`)
      for (const { user_id } of all(
        'SELECT user_id FROM favourites WHERE listing_id=? AND user_id NOT IN (?,?)',
        thread.listing_id,
        thread.buyer_id,
        thread.seller_id,
      )) {
        if (!informed.has(user_id))
          notify(user_id, `Saved property reserved: ${thread.title}`, `/property/${thread.listing_id}`)
      }
      audit(user.id, 'Reserved property through accepted offer', dealId)
      return { ok: true, dealId }
    })
  })
  route('PATCH', '/api/deals/:id/confirm', 'member', ({ id, user }) => {
    const deal = get(
      'SELECT d.*,l.title,l.review FROM deals d JOIN listings l ON l.id=d.listing_id WHERE d.id=? AND (d.buyer_id=? OR d.seller_id=?)',
      id,
      user.id,
      user.id,
    )
    check(deal, 404, 'Transaction not found.')
    check(
      deal.status === 'reserved' && deal.review === 'verified',
      409,
      'This transaction cannot be confirmed.',
    )
    check(!get('SELECT deal_id FROM cancellations WHERE deal_id=?', id), 409, 'Cancellation is under review.')
    const buyer = user.id === deal.buyer_id
    if (buyer ? deal.buyer_confirmed : deal.seller_confirmed) return { ok: true }
    atomic(() => {
      run(`UPDATE deals SET ${buyer ? 'buyer_confirmed' : 'seller_confirmed'}=1 WHERE id=?`, id)
      notify(
        buyer ? deal.seller_id : deal.buyer_id,
        `Closing confirmation recorded for ${deal.title}`,
        '/dashboard',
      )
      audit(user.id, 'Confirmed external closing', id)
      if (buyer ? deal.seller_confirmed : deal.buyer_confirmed) {
        for (const admin of all("SELECT id FROM users WHERE role='admin' AND suspended=0"))
          notify(admin.id, `Closing ready for review: ${deal.title}`, '/admin')
      }
    })
    return { ok: true }
  })
  route('POST', '/api/deals/:id/cancel', 'member', async ({ id, user, req }) => {
    const reason = text((await json(req)).reason, 'Cancellation reason', 500, 5)
    const deal = get(
      'SELECT d.*,l.title FROM deals d JOIN listings l ON l.id=d.listing_id WHERE d.id=? AND (d.buyer_id=? OR d.seller_id=?)',
      id,
      user.id,
      user.id,
    )
    check(deal, 404, 'Transaction not found.')
    check(
      deal.status === 'reserved' && !get('SELECT deal_id FROM cancellations WHERE deal_id=?', id),
      409,
      'Cancellation is already pending or the transaction has closed.',
    )
    atomic(() => {
      run('INSERT INTO cancellations(deal_id,author_id,reason) VALUES (?,?,?)', id, user.id, reason)
      audit(user.id, 'Requested reservation cancellation', id)
      const peer = deal.buyer_id === user.id ? deal.seller_id : deal.buyer_id
      notify(peer, `Cancellation requested for ${deal.title}`, '/dashboard')
      for (const admin of all("SELECT id FROM users WHERE role='admin' AND suspended=0 AND id<>?", peer))
        notify(admin.id, `Cancellation requested for ${deal.title}`, '/admin')
    })
    return { ok: true }
  })
}
