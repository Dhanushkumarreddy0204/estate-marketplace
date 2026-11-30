import { randomUUID } from 'node:crypto'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { availability, bytes, check, choice, currencies, json, number, propertyTypes, text } from './core.mjs'

const terms = (data) => [
  text(data.title, 'Title', 100, 5),
  text(data.description, 'Description', 5000, 20),
  choice(data.type, propertyTypes, 'property type'),
  text(data.city, 'City', 80),
  text(data.region, 'State or region', 80),
  text(data.locality, 'Neighbourhood', 120),
  number(data.price, 'Asking price'),
  choice(data.currency, currencies, 'currency'),
  number(data.beds, 'Bedrooms', 0, 100),
  number(data.baths, 'Bathrooms', 0, 100),
  number(data.area, 'Area', 1, 100000000),
  JSON.stringify(
    text(data.amenities ?? '', 'Amenities', 800, 0)
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
  ),
]

const formats = {
  'image/jpeg': ['image', 8, (b) => b.subarray(0, 3).equals(Buffer.from([255, 216, 255]))],
  'image/png': ['image', 8, (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
  'image/webp': [
    'image',
    8,
    (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  ],
  'video/mp4': ['video', 32, (b) => b.toString('ascii', 4, 8) === 'ftyp'],
  'application/pdf': ['document', 10, (b) => b.toString('ascii', 0, 5) === '%PDF-'],
}

export function listings(app) {
  const { route, all, get, run, atomic, notify, audit, serveFile, uploads, documents } = app
  const base = `SELECT l.*,u.name seller, (SELECT id FROM files WHERE listing_id=l.id AND kind='image' ORDER BY rowid LIMIT 1) cover_id FROM listings l JOIN users u ON u.id=l.seller_id`
  const publicWhere = `l.deleted=0 AND l.review='verified' AND u.suspended=0`
  const publicRow = (row) => {
    const fields = { ...row }
    delete fields.review_note
    delete fields.deleted
    return fields
  }
  const dataFor = (row, includeDocuments) => ({
    ...row,
    amenities: JSON.parse(row.amenities),
    files: all(
      `SELECT id,kind,filename FROM files WHERE listing_id=? ${includeDocuments ? '' : "AND kind<>'document'"} ORDER BY rowid`,
      row.id,
    ),
  })
  function editListing(id, user) {
    const listing = get('SELECT * FROM listings WHERE id=? AND seller_id=? AND deleted=0', id, user.id)
    check(listing, 404, 'Listing not found.')
    check(
      listing.status === 'available' && listing.review !== 'removed',
      409,
      'This listing is currently locked.',
    )
    return listing
  }
  function reopenReview(listing) {
    if (['verified', 'pending'].includes(listing.review)) {
      const affected = all(
        `SELECT DISTINCT t.buyer_id FROM threads t
        LEFT JOIN offers o ON o.thread_id=t.id AND o.status='pending'
        LEFT JOIN visits v ON v.thread_id=t.id AND v.status IN ('pending','confirmed') AND v.scheduled_at>unixepoch()
        WHERE t.listing_id=? AND (o.id IS NOT NULL OR v.id IS NOT NULL)`,
        listing.id,
      )
      run("UPDATE listings SET review='draft', review_note='', updated_at=unixepoch() WHERE id=?", listing.id)
      run(
        "UPDATE offers SET status='closed' WHERE status='pending' AND thread_id IN (SELECT id FROM threads WHERE listing_id=?)",
        listing.id,
      )
      run(
        "UPDATE visits SET status='cancelled' WHERE status IN ('pending','confirmed') AND scheduled_at>unixepoch() AND thread_id IN (SELECT id FROM threads WHERE listing_id=?)",
        listing.id,
      )
      for (const { buyer_id } of affected)
        notify(buyer_id, `Offer or visit closed while ${listing.title} is off market`, '/inbox')
    }
  }
  route('GET', '/api/listings', 'public', ({ url }) => {
    const params = url.searchParams
    const filters = [publicWhere]
    const argumentsForSql = []
    const add = (filter, ...values) => {
      filters.push(filter)
      argumentsForSql.push(...values)
    }
    const keyword = params.get('q')?.trim()
    if (keyword) {
      const term = text(keyword, 'Search', 100).toLowerCase()
      add(
        "instr(lower(l.title || ' ' || l.city || ' ' || l.region || ' ' || l.locality || ' ' || l.amenities), ?) > 0",
        term,
      )
    }
    if (params.get('type')) add('l.type=?', choice(params.get('type'), propertyTypes, 'property type'))
    if (params.get('status')) add('l.status=?', choice(params.get('status'), availability, 'availability'))
    const currency = params.get('currency')
    if (currency) add('l.currency=?', choice(currency, currencies, 'currency'))
    const minimum = params.get('min') ? number(params.get('min'), 'Minimum price') : null
    const maximum = params.get('max') ? number(params.get('max'), 'Maximum price') : null
    check(!(minimum || maximum) || currency, 400, 'Choose a currency to filter by price.')
    check(
      !minimum || !maximum || minimum <= maximum,
      400,
      'Maximum price must be at least the minimum price.',
    )
    if (minimum) add('l.price>=?', minimum)
    if (maximum) add('l.price<=?', maximum)
    if (params.get('beds')) add('l.beds>=?', number(params.get('beds'), 'Bedrooms', 0, 100))
    const sort = params.get('sort') || 'newest'
    const order = {
      newest: 'l.id DESC',
      priceUp: 'l.currency, l.price, l.id DESC',
      priceDown: 'l.currency, l.price DESC, l.id DESC',
    }
    choice(sort, Object.keys(order), 'sort order')
    const page = number(params.get('page') || 1, 'Page', 1, 10000)
    const where = filters.join(' AND ')
    const total = get(
      `SELECT count(*) total FROM listings l JOIN users u ON u.id=l.seller_id WHERE ${where}`,
      ...argumentsForSql,
    ).total
    const items = all(
      `${base} WHERE ${where} ORDER BY ${order[sort]} LIMIT 12 OFFSET ?`,
      ...argumentsForSql,
      (page - 1) * 12,
    ).map(publicRow)
    return { items, page, total }
  })
  route('GET', '/api/listings/:id', 'public', ({ id, user }) => {
    const row = get(
      `${base} WHERE l.id=? AND l.deleted=0 AND ((${publicWhere}) OR l.seller_id=? OR ?=1)`,
      id,
      user?.id ?? 0,
      Number(user?.role === 'admin'),
    )
    check(row, 404, 'Listing not found.')
    const canReview = user?.id === row.seller_id || user?.role === 'admin'
    return dataFor(canReview ? row : publicRow(row), canReview)
  })
  route('POST', '/api/listings', 'member', async ({ req, user }) => {
    const values = terms(await json(req))
    check(
      get('SELECT count(*) total FROM listings WHERE seller_id=? AND deleted=0', user.id).total < 100,
      409,
      'This account has reached its listing limit.',
    )
    const id = Number(
      run(
        `INSERT INTO listings(seller_id,title,description,type,city,region,locality,price,currency,beds,baths,area,amenities)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        user.id,
        ...values,
      ).lastInsertRowid,
    )
    return { id }
  })
  route('PATCH', '/api/listings/:id', 'member', async ({ id, user, req }) => {
    const values = terms(await json(req))
    const listing = editListing(id, user)
    atomic(() => {
      reopenReview(listing)
      run(
        `UPDATE listings SET title=?,description=?,type=?,city=?,region=?,locality=?,price=?,currency=?,beds=?,baths=?,area=?,amenities=?,updated_at=unixepoch() WHERE id=?`,
        ...values,
        id,
      )
    })
    return { id }
  })
  route('DELETE', '/api/listings/:id', 'member', ({ id, user }) => {
    const listing = editListing(id, user)
    atomic(() => {
      reopenReview(listing)
      run('UPDATE listings SET deleted=1 WHERE id=?', id)
      audit(user.id, 'Archived listing', id)
    })
    return { ok: true }
  })
  route('POST', '/api/listings/:id/submit', 'member', ({ id, user }) => {
    const listing = editListing(id, user)
    check(['draft', 'rejected'].includes(listing.review), 409, 'This listing is already submitted.')
    const uploadKinds = all('SELECT DISTINCT kind FROM files WHERE listing_id=?', id).map((row) => row.kind)
    check(
      uploadKinds.includes('image') && uploadKinds.includes('document'),
      400,
      'Add a property photo and an ownership PDF before requesting review.',
    )
    atomic(() => {
      run("UPDATE listings SET review='pending',review_note='',updated_at=unixepoch() WHERE id=?", id)
      audit(user.id, 'Requested verification', id)
      for (const admin of all("SELECT id FROM users WHERE role='admin' AND suspended=0"))
        notify(admin.id, `Listing ready for review: ${listing.title}`, '/admin')
    })
    return { ok: true }
  })
  route('PUT', '/api/listings/:id/favourite', 'member', ({ id, user }) => {
    check(get(`${base} WHERE l.id=? AND ${publicWhere}`, id), 404, 'Listing not found.')
    run('INSERT OR IGNORE INTO favourites VALUES (?,?)', user.id, id)
    return { ok: true }
  })
  route('DELETE', '/api/listings/:id/favourite', 'member', ({ id, user }) => {
    run('DELETE FROM favourites WHERE user_id=? AND listing_id=?', user.id, id)
    return { ok: true }
  })
  route('POST', '/api/listings/:id/report', 'member', async ({ id, user, req }) => {
    const body = await json(req)
    const row = get(`${base} WHERE l.id=? AND ${publicWhere}`, id)
    check(row && row.seller_id !== user.id, 404, 'Listing not found.')
    const reason = choice(
      body.reason,
      ['Suspected fraud', 'Incorrect information', 'Duplicate listing', 'Other'],
      'report reason',
    )
    const details = text(body.details ?? '', 'Details', 1000, 0)
    check(
      !get("SELECT id FROM reports WHERE reporter_id=? AND listing_id=? AND status='open'", user.id, id),
      409,
      'You already reported this listing.',
    )
    atomic(() => {
      run(
        'INSERT INTO reports(reporter_id,listing_id,reason,details) VALUES (?,?,?,?)',
        user.id,
        id,
        reason,
        details,
      )
      for (const admin of all("SELECT id FROM users WHERE role='admin' AND suspended=0"))
        notify(admin.id, `Listing reported: ${row.title}`, '/admin')
    })
    return { ok: true }
  })
  route('POST', '/api/listings/:id/files', 'member', async ({ id, req, user, url }) => {
    editListing(id, user)
    const mime = req.headers['content-type']
    check(Object.hasOwn(formats, mime), 415, 'Use a JPG, PNG, WEBP, MP4 or PDF file.')
    const [kind, limit, matches] = formats[mime]
    const data = await bytes(req, limit * 1024 * 1024)
    check(matches(data), 415, 'The contents do not match the selected file type.')
    const filename = text(url.searchParams.get('name'), 'Filename', 180).replace(/[^\w.() -]/g, '_')
    const fileId = randomUUID()
    const path = join(uploads, fileId)
    await writeFile(path, kind === 'document' ? documents.protect(data, fileId) : data, {
      flag: 'wx',
      mode: 0o600,
    })
    try {
      const listing = editListing(id, user)
      check(
        get('SELECT count(*) total FROM files WHERE listing_id=? AND kind=?', id, kind).total <
          { image: 12, video: 2, document: 6 }[kind],
        409,
        `The listing has reached its ${kind} limit.`,
      )
      atomic(() => {
        reopenReview(listing)
        run(
          'INSERT INTO files(id,owner_id,listing_id,kind,mime,filename) VALUES (?,?,?,?,?,?)',
          fileId,
          user.id,
          id,
          kind,
          mime,
          filename,
        )
      })
    } catch (error) {
      await unlink(path).catch(() => {})
      throw error
    }
    return { id: fileId }
  })
  route('DELETE', '/api/files/:id', 'member', async ({ id, user }) => {
    const file = get('SELECT * FROM files WHERE id=? AND owner_id=?', id, user.id)
    check(file, 404, 'File not found.')
    const listing = editListing(file.listing_id, user)
    atomic(() => {
      reopenReview(listing)
      run('DELETE FROM files WHERE id=?', id)
    })
    await unlink(join(uploads, id)).catch((error) => {
      if (error.code !== 'ENOENT') console.error(error)
    })
    return { ok: true }
  })
  route('GET', '/api/files/:id', 'public', async ({ id, user, req, res }) => {
    const file = get(
      `SELECT f.*,l.review,l.deleted,u.suspended FROM files f JOIN listings l ON l.id=f.listing_id JOIN users u ON u.id=l.seller_id WHERE f.id=?`,
      id,
    )
    const canAccess =
      file &&
      (user?.role === 'admin' ||
        user?.id === file.owner_id ||
        (file.kind !== 'document' && file.review === 'verified' && !file.deleted && !file.suspended))
    check(canAccess, 404, 'File not found.')
    if (file.kind === 'document') {
      const encrypted = await readFile(join(uploads, id)).catch((error) => {
        if (error.code === 'ENOENT') check(false, 404, 'File not found.')
        throw error
      })
      const content = documents.recover(encrypted, id)
      if (user.role === 'admin' && user.id !== file.owner_id)
        audit(user.id, 'Downloaded ownership document', file.listing_id)
      res.writeHead(200, {
        'Content-Type': file.mime,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Content-Length': content.length,
      })
      return res.end(req.method === 'HEAD' ? undefined : content)
    }
    return serveFile(req, res, join(uploads, id), file.mime)
  })
  route('GET', '/api/dashboard', 'member', ({ user }) => ({
    listings: all(`${base} WHERE l.seller_id=? AND l.deleted=0 ORDER BY l.id DESC`, user.id),
    favourites: all(
      `${base} JOIN favourites f ON f.listing_id=l.id WHERE f.user_id=? AND ${publicWhere} ORDER BY l.id DESC`,
      user.id,
    ).map(publicRow),
    threads: all(
      `SELECT t.*,l.title,l.status,l.review,l.currency,b.name buyer,s.name seller,
      (SELECT body FROM messages WHERE thread_id=t.id ORDER BY id DESC LIMIT 1) latest
      FROM threads t JOIN listings l ON l.id=t.listing_id JOIN users b ON b.id=t.buyer_id JOIN users s ON s.id=t.seller_id
      WHERE t.buyer_id=? OR t.seller_id=? ORDER BY COALESCE((SELECT max(id) FROM messages WHERE thread_id=t.id),0) DESC,t.id DESC LIMIT 100`,
      user.id,
      user.id,
    ),
    deals: all(
      'SELECT d.*,l.title,c.reason cancellation FROM deals d JOIN listings l ON l.id=d.listing_id LEFT JOIN cancellations c ON c.deal_id=d.id WHERE d.buyer_id=? OR d.seller_id=? ORDER BY d.id DESC LIMIT 100',
      user.id,
      user.id,
    ),
  }))
}
