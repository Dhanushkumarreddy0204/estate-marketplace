import { useState } from 'react'
import { api, currencies, dateTime, fields, money, refresh, types, useAction, useResource } from '../market'
import { Empty, Field, Icon, ListingGrid, Load, Notice, PageTitle, PropertyCard, Status } from './MarketUI'

export function SignIn() {
  const params = new URLSearchParams(location.search)
  const [register, setRegister] = useState(params.get('mode') === 'register')
  const action = useAction()
  const next = params.get('next')
  const destination =
    next && /^\/(?:[a-z0-9/-]*)(?:\?[a-z0-9&=%_-]*)?$/i.test(next) && !next.startsWith('//')
      ? next
      : '/dashboard'
  function submit(event) {
    event.preventDefault()
    const data = fields(event)
    action.perform(async () => {
      await api(register ? '/register' : '/login', 'POST', data)
      location.assign(destination)
    })
  }
  return (
    <main className="container section">
      <div className="auth panel">
        <PageTitle title={register ? 'Create your account' : 'Welcome back'}>
          {register
            ? 'Buy and sell properties with one account.'
            : 'Sign in to manage your properties and conversations.'}
        </PageTitle>
        <form className="stack" onSubmit={submit}>
          <Notice {...action} />
          {register && (
            <Field label="Full name" name="name" autoComplete="name" required minLength={2} maxLength={80} />
          )}
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            required
            minLength={12}
            maxLength={128}
          />
          {register && <p className="text-muted">Use at least 12 characters.</p>}
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
          </button>
          <button
            className="button plain"
            type="button"
            onClick={() => setRegister(!register)}
            disabled={action.busy}
          >
            {register ? 'Already have an account? Sign in' : 'New to Estate? Create an account'}
          </button>
        </form>
      </div>
    </main>
  )
}

export function Dashboard({ user }) {
  const latest = useResource('/dashboard', true)
  const [tab, setTab] = useState('Listings')
  const action = useAction()
  return (
    <main className="container section">
      <PageTitle
        eyebrow="My workspace"
        title={`Welcome, ${user.name}`}
        action={
          <a href="/sell" className="button primary">
            <Icon name="plus" /> New listing
          </a>
        }
      >
        Manage your buying and selling activity in one place.
      </PageTitle>
      <Load resource={latest}>
        {(data) => (
          <>
            <nav aria-label="Dashboard sections" className="tabs">
              {Object.entries({
                Listings: data.listings.length,
                Favourites: data.favourites.length,
                Enquiries: data.threads.length,
                Transactions: data.deals.length,
              }).map(([name, total]) => (
                <button key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>
                  {name} <span>{total}</span>
                </button>
              ))}
            </nav>
            <Notice {...action} />
            {tab === 'Listings' &&
              (data.listings.length ? (
                <ListingGrid>
                  {data.listings.map((item) => (
                    <PropertyCard item={item} key={item.id}>
                      <Status value={item.review} />
                      <a className="button plain small" href={`/sell/${item.id}`}>
                        Manage
                      </a>
                    </PropertyCard>
                  ))}
                </ListingGrid>
              ) : (
                <Empty title="You haven’t listed a property yet">
                  <a href="/sell" className="button primary">
                    Create a listing
                  </a>
                </Empty>
              ))}
            {tab === 'Favourites' &&
              (data.favourites.length ? (
                <ListingGrid>
                  {data.favourites.map((item) => (
                    <PropertyCard item={item} key={item.id}>
                      <button
                        className="button plain small"
                        disabled={action.busy}
                        onClick={() =>
                          action.perform(
                            () => api(`/listings/${item.id}/favourite`, 'DELETE'),
                            'Removed from favourites.',
                          )
                        }
                      >
                        Remove from favourites
                      </button>
                    </PropertyCard>
                  ))}
                </ListingGrid>
              ) : (
                <Empty title="No saved properties">
                  <a className="button primary" href="/explore">
                    Explore properties
                  </a>
                </Empty>
              ))}
            {tab === 'Enquiries' &&
              (data.threads.length ? (
                <div className="stack">
                  {data.threads.map((thread) => (
                    <a className="panel row" href={`/inbox/${thread.id}`} key={thread.id}>
                      <div>
                        <h2>{thread.title}</h2>
                        <p className="text-muted">
                          {thread.buyer_id === user.id
                            ? `Seller: ${thread.seller}`
                            : `Buyer: ${thread.buyer}`}
                          {thread.latest ? ` · ${thread.latest}` : ''}
                        </p>
                      </div>
                      <Icon name="arrow" />
                    </a>
                  ))}
                </div>
              ) : (
                <Empty title="No enquiries yet">
                  <p>Contact a seller or publish a listing to start receiving enquiries.</p>
                </Empty>
              ))}
            {tab === 'Transactions' &&
              (data.deals.length ? (
                <div className="stack">
                  {data.deals.map((deal) => {
                    const confirmed = deal.buyer_id === user.id ? deal.buyer_confirmed : deal.seller_confirmed
                    return (
                      <article className="panel stack" key={deal.id}>
                        <div className="row">
                          <div>
                            <h2>{deal.title}</h2>
                            <p>
                              {money(deal.amount, deal.currency)} ·{' '}
                              {deal.buyer_id === user.id ? 'Buying' : 'Selling'}
                            </p>
                          </div>
                          <Status value={deal.status} />
                        </div>
                        <p className="text-muted">
                          Buyer confirmation: {deal.buyer_confirmed ? 'received' : 'pending'} · Seller
                          confirmation: {deal.seller_confirmed ? 'received' : 'pending'}
                        </p>
                        {deal.reference && (
                          <p className="preserve">
                            {deal.status === 'sold' ? 'Closing reference' : 'Cancellation reason'}:{' '}
                            {deal.reference}
                          </p>
                        )}
                        {deal.status === 'reserved' && (
                          <>
                            <p>
                              Complete payment and ownership transfer outside Estate. Confirm here after your
                              external closing is complete.
                            </p>
                            <div className="inline">
                              <button
                                className="button primary"
                                disabled={action.busy || Boolean(confirmed) || Boolean(deal.cancellation)}
                                onClick={() => {
                                  if (
                                    window.confirm('Confirm that your external closing has been completed?')
                                  )
                                    action.perform(
                                      () => api(`/deals/${deal.id}/confirm`, 'PATCH'),
                                      'Closing confirmation recorded.',
                                    )
                                }}
                              >
                                {confirmed ? 'Closing confirmed' : 'Confirm external closing'}
                              </button>
                              <a className="button outline" href={`/inbox/${deal.thread_id}`}>
                                Open conversation
                              </a>
                            </div>
                            {deal.cancellation ? (
                              <p className="notice">Cancellation requested: {deal.cancellation}</p>
                            ) : (
                              <details>
                                <summary>Request cancellation</summary>
                                <form
                                  className="stack"
                                  onSubmit={(event) => {
                                    event.preventDefault()
                                    const data = fields(event)
                                    action.perform(
                                      () => api(`/deals/${deal.id}/cancel`, 'POST', data),
                                      'Cancellation request submitted.',
                                    )
                                  }}
                                >
                                  <Field
                                    label="Cancellation reason"
                                    name="reason"
                                    required
                                    minLength={5}
                                    maxLength={500}
                                  />
                                  <button className="button outline" disabled={action.busy}>
                                    Submit cancellation request
                                  </button>
                                </form>
                              </details>
                            )}
                          </>
                        )}
                      </article>
                    )
                  })}
                </div>
              ) : (
                <Empty title="No transactions yet">
                  <p>An accepted offer will appear here as a reservation.</p>
                </Empty>
              ))}
          </>
        )}
      </Load>
    </main>
  )
}

export function Seller({ id, user }) {
  const resource = useResource(id ? `/listings/${id}` : null, true)
  const action = useAction()
  function form(item) {
    if (item && item.seller_id !== user.id) return <Notice error="You can manage only your own listings." />
    const locked = item && (item.status !== 'available' || item.review === 'removed')
    function save(event) {
      event.preventDefault()
      const data = fields(event)
      action.perform(async () => {
        const saved = await api(id ? `/listings/${id}` : '/listings', id ? 'PATCH' : 'POST', data)
        if (!id) location.replace(`/sell/${saved.id}`)
      }, 'Details saved.')
    }
    function upload(event) {
      event.preventDefault()
      const target = event.currentTarget
      const selected = Array.from(target.elements.namedItem('files').files)
      action.perform(async () => {
        for (const [index, file] of selected.entries()) {
          try {
            await api(`/listings/${id}/files?name=${encodeURIComponent(file.name)}`, 'POST', file)
          } catch (error) {
            if (index) {
              target.reset()
              refresh()
            }
            throw new Error(`${index ? `${index} uploaded. ` : ''}${file.name}: ${error.message}`)
          }
        }
        target.reset()
      }, 'Files uploaded.')
    }
    return (
      <>
        <Notice {...action} />
        <div className="detail-layout">
          <section className="panel">
            <h2>Property details</h2>
            {locked && (
              <p className="notice">
                This listing is locked while its status is{' '}
                {item.status === 'available' ? item.review : item.status}.
              </p>
            )}
            <form onSubmit={save} className="stack">
              <fieldset disabled={locked || action.busy} className="form-grid">
                <Field
                  label="Listing title"
                  name="title"
                  defaultValue={item?.title}
                  minLength={5}
                  maxLength={100}
                  required
                />
                <Field label="Property type">
                  <select name="type" defaultValue={item?.type || types[0]}>
                    {types.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                </Field>
                <Field label="City" name="city" defaultValue={item?.city} maxLength={80} required />
                <Field
                  label="State or region"
                  name="region"
                  defaultValue={item?.region}
                  maxLength={80}
                  required
                />
                <Field
                  label="Neighbourhood"
                  name="locality"
                  defaultValue={item?.locality}
                  maxLength={120}
                  required
                />
                <Field label="Currency">
                  <select name="currency" defaultValue={item?.currency || 'INR'}>
                    {currencies.map((currency) => (
                      <option key={currency}>{currency}</option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Asking price"
                  name="price"
                  type="number"
                  min="1"
                  max="1000000000000"
                  defaultValue={item?.price}
                  required
                />
                <Field
                  label="Area (sq ft)"
                  name="area"
                  type="number"
                  min="1"
                  max="100000000"
                  defaultValue={item?.area}
                  required
                />
                <Field
                  label="Bedrooms"
                  name="beds"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue={item?.beds ?? 0}
                  required
                />
                <Field
                  label="Bathrooms"
                  name="baths"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue={item?.baths ?? 0}
                  required
                />
                <div className="span-full">
                  <Field
                    label="Amenities, separated by commas"
                    name="amenities"
                    defaultValue={item?.amenities.join(', ')}
                    maxLength={800}
                    placeholder="Parking, garden, security"
                  />
                </div>
                <div className="span-full">
                  <Field label="Description">
                    <textarea
                      name="description"
                      minLength={20}
                      maxLength={5000}
                      defaultValue={item?.description}
                      required
                    />
                  </Field>
                </div>
                <div className="span-full">
                  <button className="button primary">{id ? 'Save details' : 'Create draft'}</button>
                </div>
              </fieldset>
              {item && ['verified', 'pending'].includes(item.review) && !locked && (
                <p className="text-muted">
                  Changing your details or files returns the listing to draft for another review.
                </p>
              )}
            </form>
          </section>
          <aside className="panel stack detail-aside">
            <h2>Media and verification</h2>
            {item ? (
              <>
                <div className="inline">
                  <Status value={item.status} />
                  <Status value={item.review} />
                </div>
                {item.review_note && <p className="notice">{item.review_note}</p>}
                <p className="text-muted">
                  Add a photo and one ownership PDF to request verification. JPG, PNG and WEBP up to 8 MB, MP4
                  up to 32 MB, PDF up to 10 MB. Ownership files are visible to you and administrators.
                </p>
                {!locked && (
                  <form className="stack" onSubmit={upload}>
                    <Field label="Upload files">
                      <input
                        name="files"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf"
                        multiple
                        required
                      />
                    </Field>
                    <button className="button outline" disabled={action.busy}>
                      Upload selected files
                    </button>
                  </form>
                )}
                {item.files.map((file) => (
                  <div className="file-row" key={file.id}>
                    <a
                      className="text-link"
                      href={`/api/files/${file.id}`}
                      download={file.kind === 'document'}
                    >
                      {file.filename}
                    </a>
                    {!locked && (
                      <button
                        className="button plain small"
                        disabled={action.busy}
                        onClick={() =>
                          action.perform(() => api(`/files/${file.id}`, 'DELETE'), 'File removed.')
                        }
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
                {['draft', 'rejected'].includes(item.review) && !locked && (
                  <button
                    className="button primary"
                    disabled={action.busy}
                    onClick={() =>
                      action.perform(
                        () => api(`/listings/${id}/submit`, 'POST'),
                        'Submitted for verification.',
                      )
                    }
                  >
                    Request verification
                  </button>
                )}
                {!locked && (
                  <button
                    className="button danger"
                    disabled={action.busy}
                    onClick={() => {
                      if (window.confirm('Delete this listing from the marketplace?'))
                        action.perform(async () => {
                          await api(`/listings/${id}`, 'DELETE')
                          location.assign('/dashboard')
                        })
                    }}
                  >
                    Delete listing
                  </button>
                )}
              </>
            ) : (
              <p>Create a draft to upload your photos, video and ownership documents.</p>
            )}
          </aside>
        </div>
      </>
    )
  }
  return (
    <main className="container section">
      <PageTitle
        title={id ? 'Manage listing' : 'List a property'}
        action={
          <a className="button outline" href="/dashboard">
            My dashboard
          </a>
        }
      />
      {id ? <Load resource={resource}>{form}</Load> : form(null)}
    </main>
  )
}

export function Notifications() {
  const [before, setBefore] = useState('')
  const resource = useResource(`/notifications${before ? `?before=${before}` : ''}`, true)
  const action = useAction()
  return (
    <main className="container section">
      <PageTitle
        title="Notifications"
        action={
          <button
            className="button outline"
            disabled={action.busy || !resource.data?.unread}
            onClick={() => action.perform(() => api('/notifications/read', 'POST'))}
          >
            Mark all as read
          </button>
        }
      />
      <Notice {...action} />
      <Load resource={resource}>
        {({ items, hasOlder }) =>
          items.length ? (
            <div className="stack">
              {items.map((item) => (
                <a key={item.id} className={`panel row ${item.read_at ? '' : 'unread'}`} href={item.link}>
                  <div>
                    <p>{item.body}</p>
                    <time className="text-muted">{dateTime(item.created_at)}</time>
                  </div>
                  <Icon name="arrow" />
                </a>
              ))}
              <div className="inline">
                {before && (
                  <button className="button outline" onClick={() => setBefore('')}>
                    Newest
                  </button>
                )}
                {hasOlder && (
                  <button className="button outline" onClick={() => setBefore(items.at(-1).id)}>
                    Older notifications
                  </button>
                )}
              </div>
            </div>
          ) : (
            <Empty title="You’re all caught up" />
          )
        }
      </Load>
    </main>
  )
}

export function AccountSettings({ user }) {
  const action = useAction()
  return (
    <main className="container section">
      <PageTitle title="Account settings">{user.email}</PageTitle>
      <section className="panel narrow stack">
        <h2>Change password</h2>
        <Notice {...action} />
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = fields(event)
            action.perform(async () => {
              await api('/account/password', 'PATCH', data)
              form.reset()
            }, 'Password updated. Other sessions were signed out.')
          }}
        >
          <Field
            label="Current password"
            name="current"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="current-password"
          />
          <Field
            label="New password"
            name="next"
            type="password"
            required
            minLength={12}
            maxLength={128}
            autoComplete="new-password"
          />
          <button className="button primary" disabled={action.busy}>
            Save password
          </button>
        </form>
      </section>
    </main>
  )
}

export function Support({ user }) {
  const action = useAction()
  return (
    <main className="container section">
      <PageTitle title="Contact Estate">Send a question to the marketplace team.</PageTitle>
      <form
        className="panel narrow stack"
        onSubmit={(event) => {
          event.preventDefault()
          const form = event.currentTarget
          const data = fields(event)
          action.perform(async () => {
            await api('/support', 'POST', data)
            form.reset()
          }, 'Your message was sent to the marketplace team.')
        }}
      >
        <Notice {...action} />
        {!user && (
          <>
            <Field label="Name" name="name" required minLength={2} maxLength={80} autoComplete="name" />
            <Field label="Email" name="email" type="email" required maxLength={254} autoComplete="email" />
          </>
        )}
        <Field label="Message">
          <textarea name="message" minLength={10} maxLength={2500} required />
        </Field>
        <button className="button primary" disabled={action.busy}>
          Send message
        </button>
      </form>
    </main>
  )
}
