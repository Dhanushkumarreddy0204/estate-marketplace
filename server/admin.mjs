import { check, choice, json, number, text } from './core.mjs'

export function administration(app) {
  const { route, all, get, run, atomic, notify, audit } = app
  const queues = {
    listings: `SELECT l.*,u.name seller FROM listings l JOIN users u ON u.id=l.seller_id WHERE l.deleted=0 ORDER BY (l.review='pending') DESC,l.id DESC`,
    users: 'SELECT id,name,email,role,suspended,created_at FROM users ORDER BY id DESC',
    reports: `SELECT r.*,l.title,u.name reporter FROM reports r JOIN listings l ON l.id=r.listing_id JOIN users u ON u.id=r.reporter_id ORDER BY (r.status='open') DESC,r.id DESC`,
    deals: `SELECT d.*,l.title,b.name buyer,s.name seller,c.reason cancellation FROM deals d JOIN listings l ON l.id=d.listing_id JOIN users b ON b.id=d.buyer_id JOIN users s ON s.id=d.seller_id LEFT JOIN cancellations c ON c.deal_id=d.id ORDER BY (d.status='reserved') DESC,d.id DESC`,
    activity:
      'SELECT a.*,u.name actor FROM activity a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC',
    support: 'SELECT * FROM support ORDER BY resolved,id DESC',
  }
  route('GET', '/api/admin', 'admin', ({ url }) => {
    const section = choice(
      url.searchParams.get('section') || 'listings',
      Object.keys(queues),
      'admin section',
    )
    const page = number(url.searchParams.get('page') || 1, 'Page', 1, 10000)
    const rows = all(`${queues[section]} LIMIT 26 OFFSET ?`, (page - 1) * 25)
    return {
      items: rows.slice(0, 25),
      hasNext: rows.length > 25,
      page,
      stats: get(`SELECT
      (SELECT count(*) FROM listings WHERE review='pending' AND deleted=0) verification,
      (SELECT count(*) FROM reports WHERE status='open') reports,
      (SELECT count(*) FROM deals WHERE status='reserved') deals,
      (SELECT count(*) FROM users) accounts`),
    }
  })
  route('PATCH', '/api/admin/support/:id', 'admin', ({ id, user }) => {
    atomic(() => {
      check(
        run('UPDATE support SET resolved=1 WHERE id=? AND resolved=0', id).changes,
        404,
        'Open enquiry not found.',
      )
      audit(user.id, 'Resolved support enquiry', id)
    })
    return { ok: true }
  })
  route('PATCH', '/api/admin/listings/:id', 'admin', async ({ id, user, req }) => {
    const body = await json(req)
    const decision = choice(body.decision, ['verified', 'rejected', 'removed', 'draft'], 'review decision')
    const note = text(
      body.note ?? '',
      'Review note',
      1000,
      ['rejected', 'removed'].includes(decision) ? 5 : 0,
    )
    const listing = get('SELECT * FROM listings WHERE id=? AND deleted=0', id)
    check(listing, 404, 'Listing not found.')
    check(listing.seller_id !== user.id, 403, 'Another administrator must moderate your listing.')
    check(listing.status !== 'reserved', 409, 'Resolve the active transaction before changing this listing.')
    const allowed = {
      verified: ['pending'],
      rejected: ['pending'],
      removed: ['pending', 'verified', 'rejected', 'draft'],
      draft: ['removed'],
    }
    check(allowed[decision].includes(listing.review), 409, 'That review action is unavailable.')
    check(listing.status !== 'sold' || decision === 'removed', 409, 'Sold listings can only be removed.')
    atomic(() => {
      run('UPDATE listings SET review=?,review_note=?,updated_at=unixepoch() WHERE id=?', decision, note, id)
      if (decision === 'removed') {
        run(
          "UPDATE offers SET status='closed' WHERE status='pending' AND thread_id IN (SELECT id FROM threads WHERE listing_id=?)",
          id,
        )
        run(
          "UPDATE visits SET status='cancelled' WHERE status IN ('pending','confirmed') AND scheduled_at>unixepoch() AND thread_id IN (SELECT id FROM threads WHERE listing_id=?)",
          id,
        )
      }
      audit(user.id, `Listing review: ${decision}`, id)
      notify(
        listing.seller_id,
        `Listing ${decision === 'draft' ? 'restored to draft' : decision}: ${listing.title}`,
        `/property/${id}`,
      )
    })
    return { ok: true }
  })
  route('PATCH', '/api/admin/users/:id', 'admin', async ({ id, user, req }) => {
    const { suspended } = await json(req)
    check(typeof suspended === 'boolean', 400, 'Choose whether to suspend the member.')
    check(get("SELECT id FROM users WHERE id=? AND role='member'", id), 404, 'Member not found.')
    atomic(() => {
      run('UPDATE users SET suspended=? WHERE id=?', Number(suspended), id)
      if (suspended) run('DELETE FROM sessions WHERE user_id=?', id)
      audit(user.id, suspended ? 'Suspended member' : 'Reinstated member', id)
    })
    if (suspended) app.disconnect(Number(id))
    return { ok: true }
  })
  route('PATCH', '/api/admin/reports/:id', 'admin', async ({ id, user, req }) => {
    const body = await json(req)
    const status = choice(body.status, ['resolved', 'dismissed'], 'report decision')
    const note = text(body.note, 'Moderator note', 1000, 5)
    const report = get("SELECT * FROM reports WHERE id=? AND status='open'", id)
    check(report, 404, 'Open report not found.')
    check(
      report.reporter_id !== user.id &&
        get('SELECT seller_id FROM listings WHERE id=?', report.listing_id).seller_id !== user.id,
      403,
      'Another administrator must handle this report.',
    )
    atomic(() => {
      run('UPDATE reports SET status=?,moderator_note=? WHERE id=?', status, note, id)
      audit(user.id, `Report ${status}`, id)
      notify(report.reporter_id, `Your property report was ${status}.`, '/notifications')
    })
    return { ok: true }
  })
  route('PATCH', '/api/admin/deals/:id', 'admin', async ({ id, user, req }) => {
    const body = await json(req)
    const status = choice(body.status, ['sold', 'cancelled'], 'transaction decision')
    const reference = text(
      body.reference,
      status === 'sold' ? 'Closing reference' : 'Cancellation reason',
      500,
      5,
    )
    const deal = get(
      `SELECT d.*,l.title,l.review,b.suspended buyer_suspended,s.suspended seller_suspended FROM deals d
      JOIN listings l ON l.id=d.listing_id JOIN users b ON b.id=d.buyer_id JOIN users s ON s.id=d.seller_id WHERE d.id=?`,
      id,
    )
    check(deal?.status === 'reserved', 409, 'This transaction is no longer reserved.')
    check(
      ![deal.buyer_id, deal.seller_id].includes(user.id),
      403,
      'Another administrator must review your transaction.',
    )
    if (status === 'sold') {
      check(
        !get('SELECT deal_id FROM cancellations WHERE deal_id=?', id),
        409,
        'Review the open cancellation request before closing.',
      )
      check(
        deal.buyer_confirmed &&
          deal.seller_confirmed &&
          deal.review === 'verified' &&
          !deal.buyer_suspended &&
          !deal.seller_suspended,
        409,
        'Closing requires both confirmations and active, verified participants and listing.',
      )
    }
    atomic(() => {
      run('UPDATE deals SET status=?,reference=?,closed_at=unixepoch() WHERE id=?', status, reference, id)
      run(
        'UPDATE listings SET status=?,updated_at=unixepoch() WHERE id=?',
        status === 'sold' ? 'sold' : 'available',
        deal.listing_id,
      )
      if (status === 'sold')
        run(
          "UPDATE visits SET status='cancelled' WHERE thread_id=? AND status IN ('pending','confirmed') AND scheduled_at>unixepoch()",
          deal.thread_id,
        )
      audit(user.id, `Transaction ${status}`, id)
      for (const recipient of [deal.buyer_id, deal.seller_id])
        notify(recipient, `Transaction ${status} for ${deal.title}`, '/dashboard')
      for (const { user_id } of all(
        'SELECT user_id FROM favourites WHERE listing_id=? AND user_id NOT IN (?,?)',
        deal.listing_id,
        deal.buyer_id,
        deal.seller_id,
      )) {
        notify(
          user_id,
          `Saved property ${status === 'sold' ? 'sold' : 'available again'}: ${deal.title}`,
          `/property/${deal.listing_id}`,
        )
      }
    })
    return { ok: true }
  })
  route('PATCH', '/api/admin/deals/:id/dismiss-cancellation', 'admin', ({ id, user }) => {
    const deal = get('SELECT d.*,l.title FROM deals d JOIN listings l ON l.id=d.listing_id WHERE d.id=?', id)
    check(deal?.status === 'reserved', 409, 'This transaction is no longer reserved.')
    check(
      ![deal.buyer_id, deal.seller_id].includes(user.id),
      403,
      'Another administrator must review your transaction.',
    )
    atomic(() => {
      check(
        run('DELETE FROM cancellations WHERE deal_id=?', id).changes,
        404,
        'Cancellation request not found.',
      )
      audit(user.id, 'Dismissed cancellation request', id)
      for (const member of [deal.buyer_id, deal.seller_id])
        notify(member, `The reservation for ${deal.title} remains active.`, '/dashboard')
    })
    return { ok: true }
  })
}
