import { useState } from 'react'
import { api, dateTime, fields, money, useAction, useResource } from '../market'
import { Empty, Field, Icon, Load, Notice, PageTitle, Pager, Status } from './MarketUI'

export function Inbox({ user, id }) {
  const resource = useResource('/dashboard', true)
  return (
    <main className="container section">
      <PageTitle title="Inbox">Enquiries, property visits, and offers.</PageTitle>
      <Load resource={resource}>
        {({ threads }) =>
          threads.length ? (
            <div className="inbox-layout">
              <nav className="panel chat-list" aria-label="Conversations">
                {threads.map((thread) => (
                  <a
                    className={thread.id === id ? 'selected' : ''}
                    aria-current={thread.id === id ? 'page' : undefined}
                    href={`/inbox/${thread.id}`}
                    key={thread.id}
                  >
                    <strong>{thread.title}</strong>
                    <span>{thread.buyer_id === user.id ? thread.seller : thread.buyer}</span>
                  </a>
                ))}
              </nav>
              {id ? <Conversation user={user} id={id} /> : <Empty title="Choose a conversation" />}
            </div>
          ) : (
            <Empty title="No conversations yet">
              <a className="button primary" href="/explore">
                Explore properties
              </a>
            </Empty>
          )
        }
      </Load>
    </main>
  )
}

function Conversation({ user, id }) {
  const resource = useResource(`/threads/${id}`, true)
  const action = useAction()
  const historyAction = useAction()
  const [older, setOlder] = useState({ messages: [], hasOlder: true })
  const [counter, setCounter] = useState(null)
  function submit(event, path, transform = (data) => data, after) {
    event.preventDefault()
    const form = event.currentTarget
    const data = transform(fields(event))
    action.perform(async () => {
      await api(path, 'POST', data)
      form.reset()
      after?.()
    })
  }
  function change(path, status) {
    action.perform(() => api(path, 'PATCH', { status }))
  }
  return (
    <Load resource={resource}>
      {({ thread, messages, offers, visits, hasOlder }) => {
        const active =
          !thread.deleted &&
          thread.review === 'verified' &&
          !thread.buyer_suspended &&
          !thread.seller_suspended
        const available = active && thread.status === 'available'
        const pending = offers.find((offer) => offer.status === 'pending')
        const canCounter = pending && pending.author_id !== user.id
        const canOffer =
          available && ((!pending && user.id === thread.buyer_id) || (canCounter && counter === pending.id))
        const combined = [...older.messages, ...messages].filter(
          (message, index, array) => array.findIndex((item) => item.id === message.id) === index,
        )
        return (
          <div className="stack">
            <section className="panel stack">
              <div className="row">
                <div>
                  <h2>{thread.title}</h2>
                  <p className="text-muted">{thread.buyer_id === user.id ? thread.seller : thread.buyer}</p>
                </div>
                <Status value={thread.status} />
              </div>
              <Notice {...action} />
              <Notice error={historyAction.error} />
              {hasOlder && older.hasOlder && (
                <button
                  className="button outline small"
                  disabled={historyAction.busy}
                  onClick={() =>
                    historyAction.perform(async () => {
                      const archive = await api(`/threads/${id}?before=${combined[0].id}`)
                      setOlder((previous) => ({
                        messages: [...archive.messages, ...previous.messages],
                        hasOlder: archive.hasOlder,
                      }))
                    })
                  }
                >
                  Load older messages
                </button>
              )}
              <div className="messages" aria-label="Conversation messages">
                {combined.length ? (
                  combined.map((message) => (
                    <div
                      className={`message ${message.author_id === user.id ? 'mine' : ''}`}
                      key={message.id}
                    >
                      <p className="preserve">{message.body}</p>
                      <time>{dateTime(message.created_at)}</time>
                    </div>
                  ))
                ) : (
                  <p className="text-muted">Start by sending a message.</p>
                )}
              </div>
              {active ? (
                <form className="message-form" onSubmit={(event) => submit(event, `/threads/${id}/messages`)}>
                  <Field
                    label="Message"
                    name="body"
                    required
                    maxLength={2500}
                    placeholder="Write to the other participant"
                  />
                  <button className="button primary" disabled={action.busy}>
                    Send
                  </button>
                </form>
              ) : (
                <p className="notice">This conversation is read-only.</p>
              )}
            </section>
            <section className="panel stack">
              <h2>Property visits</h2>
              {visits.length ? (
                visits.map((visit) => {
                  const mine = visit.proposed_by === user.id
                  const future = visit.scheduled_at * 1000 > Date.now()
                  return (
                    <div className="entry stack" key={visit.id}>
                      <div className="row">
                        <strong>{dateTime(visit.scheduled_at)}</strong>
                        <Status value={visit.status} />
                      </div>
                      {visit.note && <p className="preserve">{visit.note}</p>}
                      <div className="inline">
                        {visit.status === 'pending' && future && !mine && active && (
                          <>
                            {available && (
                              <button
                                className="button primary small"
                                disabled={action.busy}
                                onClick={() => change(`/visits/${visit.id}`, 'confirmed')}
                              >
                                Confirm
                              </button>
                            )}
                            <button
                              className="button outline small"
                              disabled={action.busy}
                              onClick={() => change(`/visits/${visit.id}`, 'declined')}
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {((visit.status === 'pending' && mine) ||
                          (visit.status === 'confirmed' && future)) && (
                          <button
                            className="button outline small"
                            disabled={action.busy}
                            onClick={() => change(`/visits/${visit.id}`, 'cancelled')}
                          >
                            Cancel visit
                          </button>
                        )}
                        {active &&
                          visit.status === 'confirmed' &&
                          !future &&
                          thread.seller_id === user.id && (
                            <button
                              className="button outline small"
                              disabled={action.busy}
                              onClick={() => change(`/visits/${visit.id}`, 'completed')}
                            >
                              Mark completed
                            </button>
                          )}
                      </div>
                    </div>
                  )
                })
              ) : (
                <p className="text-muted">No visits scheduled.</p>
              )}
              {available &&
                !visits.some(
                  (visit) =>
                    ['pending', 'confirmed'].includes(visit.status) && visit.scheduled_at * 1000 > Date.now(),
                ) && (
                  <form
                    className="stack"
                    onSubmit={(event) =>
                      submit(event, `/threads/${id}/visits`, (data) => ({
                        ...data,
                        scheduled_at: Math.floor(new Date(data.time).getTime() / 1000),
                      }))
                    }
                  >
                    <Field label="Proposed local date and time" name="time" type="datetime-local" required />
                    <Field
                      label="Visit note"
                      name="note"
                      maxLength={500}
                      placeholder="Optional meeting details"
                    />
                    <button className="button outline" disabled={action.busy}>
                      Request visit
                    </button>
                  </form>
                )}
            </section>
            <section className="panel stack">
              <h2>Offers</h2>
              {offers.length ? (
                offers.map((offer) => (
                  <div className="entry stack" key={offer.id}>
                    <div className="row">
                      <div>
                        <strong>{money(offer.amount, offer.currency)}</strong>
                        <p className="text-muted">
                          {offer.author_id === user.id
                            ? 'Your offer'
                            : offer.author_id === thread.buyer_id
                              ? 'Buyer’s offer'
                              : 'Seller’s offer'}{' '}
                          · {dateTime(offer.created_at)}
                        </p>
                      </div>
                      <Status value={offer.status} />
                    </div>
                    {offer.note && <p className="preserve">{offer.note}</p>}
                    {offer.status === 'pending' && active && (
                      <div className="inline">
                        {offer.author_id === user.id ? (
                          <button
                            className="button outline small"
                            disabled={action.busy}
                            onClick={() => change(`/offers/${offer.id}`, 'withdrawn')}
                          >
                            Withdraw
                          </button>
                        ) : (
                          <>
                            {available && (
                              <>
                                <button
                                  className="button primary small"
                                  disabled={action.busy}
                                  onClick={() => {
                                    if (window.confirm('Accept this offer and reserve the property?'))
                                      change(`/offers/${offer.id}`, 'accepted')
                                  }}
                                >
                                  Accept and reserve
                                </button>
                                <button
                                  className="button outline small"
                                  disabled={action.busy}
                                  onClick={() => setCounter(offer.id)}
                                >
                                  Counteroffer
                                </button>
                              </>
                            )}
                            <button
                              className="button outline small"
                              disabled={action.busy}
                              onClick={() => change(`/offers/${offer.id}`, 'declined')}
                            >
                              Decline
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-muted">No offers yet.</p>
              )}
              {canOffer && (
                <form
                  className="stack"
                  onSubmit={(event) =>
                    submit(
                      event,
                      `/threads/${id}/offers`,
                      (data) => ({ ...data, parent_id: canCounter ? pending.id : null }),
                      () => setCounter(null),
                    )
                  }
                >
                  <Field
                    label={`Offer amount (${thread.currency})`}
                    name="amount"
                    type="number"
                    min="1"
                    max="1000000000000"
                    required
                  />
                  <Field label="Offer terms">
                    <textarea name="note" maxLength={1000} placeholder="Optional terms or conditions" />
                  </Field>
                  <button className="button primary" disabled={action.busy}>
                    {canCounter ? 'Send counteroffer' : 'Make an offer'}
                  </button>
                </form>
              )}
            </section>
          </div>
        )
      }}
    </Load>
  )
}

const adminSections = {
  listings: 'Properties',
  users: 'Users',
  reports: 'Reports',
  deals: 'Transactions',
  support: 'Support',
  activity: 'Activity log',
}

export function Admin({ user }) {
  const [tab, setTab] = useState('listings')
  const [page, setPage] = useState(1)
  const data = useResource(`/admin?section=${tab}&page=${page}`, true)
  const action = useAction()
  function decision(event, section, id) {
    event.preventDefault()
    const form = event.currentTarget
    const body = { ...fields(event), [event.nativeEvent.submitter.name]: event.nativeEvent.submitter.value }
    action.perform(async () => {
      await api(`/admin/${section}/${id}`, 'PATCH', body)
      form.reset()
    }, 'Decision recorded.')
  }
  return (
    <main className="container section">
      <PageTitle title="Administration">
        Review properties, investigate reports, and oversee transactions.
      </PageTitle>
      <Notice {...action} />
      <nav className="tabs" aria-label="Administration sections">
        {Object.entries(adminSections).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id)
              setPage(1)
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <Load resource={data}>
        {({ items, stats, hasNext }) => (
          <>
            <div className="metrics">
              {Object.entries({
                'Pending verification': stats.verification,
                'Open reports': stats.reports,
                'Reserved transactions': stats.deals,
                Accounts: stats.accounts,
              }).map(([label, count]) => (
                <div className="panel" key={label}>
                  <strong>{count}</strong>
                  <p>{label}</p>
                </div>
              ))}
            </div>
            {items.length ? (
              <div className="stack">
                {items.map((item) => (
                  <article className="panel stack" key={item.id}>
                    {tab === 'listings' && (
                      <>
                        <div className="row">
                          <div>
                            <h2>
                              <a className="text-link" href={`/property/${item.id}`}>
                                {item.title}
                              </a>
                            </h2>
                            <p className="text-muted">
                              {item.seller} · {item.city} · {money(item.price, item.currency)}
                            </p>
                          </div>
                          <div className="inline">
                            <Status value={item.review} />
                            <Status value={item.status} />
                          </div>
                        </div>
                        {item.seller_id !== user.id && item.status !== 'reserved' && (
                          <form className="stack" onSubmit={(event) => decision(event, tab, item.id)}>
                            <Field
                              label="Review note"
                              name="note"
                              maxLength={1000}
                              placeholder="Required for rejection or removal"
                            />
                            <div className="inline">
                              {item.review === 'pending' && (
                                <>
                                  <button
                                    className="button primary small"
                                    name="decision"
                                    value="verified"
                                    disabled={action.busy}
                                  >
                                    Verify and publish
                                  </button>
                                  <button
                                    className="button outline small"
                                    name="decision"
                                    value="rejected"
                                    disabled={action.busy}
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {item.review !== 'removed' && (
                                <button
                                  className="button danger small"
                                  name="decision"
                                  value="removed"
                                  disabled={action.busy}
                                >
                                  Remove listing
                                </button>
                              )}
                              {item.review === 'removed' && item.status === 'available' && (
                                <button
                                  className="button outline small"
                                  name="decision"
                                  value="draft"
                                  disabled={action.busy}
                                >
                                  Restore to draft
                                </button>
                              )}
                            </div>
                          </form>
                        )}
                      </>
                    )}
                    {tab === 'users' && (
                      <div className="row">
                        <div>
                          <h2>{item.name}</h2>
                          <p className="text-muted">
                            {item.email} · {item.role} · {item.suspended ? 'Suspended' : 'Active'}
                          </p>
                        </div>
                        {item.role === 'member' && (
                          <button
                            className="button outline small"
                            disabled={action.busy}
                            onClick={() => {
                              if (
                                item.suspended ||
                                window.confirm(`Suspend ${item.name} and revoke active sessions?`)
                              )
                                action.perform(
                                  () =>
                                    api(`/admin/users/${item.id}`, 'PATCH', { suspended: !item.suspended }),
                                  'Member updated.',
                                )
                            }}
                          >
                            {item.suspended ? 'Reinstate' : 'Suspend'}
                          </button>
                        )}
                      </div>
                    )}
                    {tab === 'reports' && (
                      <>
                        <div className="row">
                          <div>
                            <h2>{item.reason}</h2>
                            <p>
                              <a className="text-link" href={`/property/${item.listing_id}`}>
                                {item.title}
                              </a>{' '}
                              · Reported by {item.reporter}
                            </p>
                          </div>
                          <Status value={item.status} />
                        </div>
                        {item.details && <p className="preserve">{item.details}</p>}
                        {item.moderator_note && <p className="preserve">{item.moderator_note}</p>}
                        {item.status === 'open' && (
                          <form className="stack" onSubmit={(event) => decision(event, tab, item.id)}>
                            <Field
                              label="Moderator note"
                              name="note"
                              minLength={5}
                              maxLength={1000}
                              required
                            />
                            <div className="inline">
                              <button
                                className="button primary small"
                                name="status"
                                value="resolved"
                                disabled={action.busy}
                              >
                                Resolve
                              </button>
                              <button
                                className="button outline small"
                                name="status"
                                value="dismissed"
                                disabled={action.busy}
                              >
                                Dismiss
                              </button>
                            </div>
                          </form>
                        )}
                      </>
                    )}
                    {tab === 'deals' && (
                      <>
                        <div className="row">
                          <div>
                            <h2>{item.title}</h2>
                            <p>
                              {money(item.amount, item.currency)} · {item.buyer} and {item.seller}
                            </p>
                          </div>
                          <Status value={item.status} />
                        </div>
                        <p className="text-muted">
                          Buyer confirmed: {item.buyer_confirmed ? 'yes' : 'no'} · Seller confirmed:{' '}
                          {item.seller_confirmed ? 'yes' : 'no'}
                        </p>
                        {item.reference && <p className="preserve">{item.reference}</p>}
                        {item.status === 'reserved' && (
                          <form className="stack" onSubmit={(event) => decision(event, tab, item.id)}>
                            <Field
                              label="External closing reference or cancellation reason"
                              name="reference"
                              minLength={5}
                              maxLength={500}
                              required
                            />
                            <div className="inline">
                              <button
                                className="button primary small"
                                name="status"
                                value="sold"
                                disabled={action.busy || !item.buyer_confirmed || !item.seller_confirmed}
                              >
                                Record verified closing
                              </button>
                              <button
                                className="button danger small"
                                name="status"
                                value="cancelled"
                                disabled={action.busy}
                              >
                                Cancel reservation
                              </button>
                            </div>
                          </form>
                        )}
                      </>
                    )}
                    {tab === 'deals' && item.status === 'reserved' && item.cancellation && (
                      <div className="row">
                        <p className="notice">Cancellation requested: {item.cancellation}</p>
                        <button
                          className="button outline small"
                          disabled={action.busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                'Dismiss the cancellation request and keep this reservation active?',
                              )
                            )
                              action.perform(
                                () => api(`/admin/deals/${item.id}/dismiss-cancellation`, 'PATCH'),
                                'Cancellation request dismissed.',
                              )
                          }}
                        >
                          Dismiss request
                        </button>
                      </div>
                    )}
                    {tab === 'support' && (
                      <>
                        <div className="row">
                          <div>
                            <h2>{item.name}</h2>
                            <a
                              className="text-link"
                              href={`mailto:${encodeURIComponent(item.email).replace('%40', '@')}`}
                            >
                              {item.email}
                            </a>
                          </div>
                          <Status value={item.resolved ? 'resolved' : 'open'} />
                        </div>
                        <p className="preserve">{item.message}</p>
                        {!item.resolved && (
                          <button
                            className="button outline small"
                            disabled={action.busy}
                            onClick={() =>
                              action.perform(
                                () => api(`/admin/support/${item.id}`, 'PATCH'),
                                'Enquiry resolved.',
                              )
                            }
                          >
                            Mark resolved
                          </button>
                        )}
                      </>
                    )}
                    {tab === 'activity' && (
                      <div className="row">
                        <div>
                          <h2>{item.action}</h2>
                          <p>
                            {item.actor || 'System'} · Record {item.target}
                          </p>
                        </div>
                        <time className="text-muted">{dateTime(item.created_at)}</time>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <Empty title={`No ${adminSections[tab].toLowerCase()} to show`} />
            )}
            <Pager page={page} hasNext={hasNext} onChange={setPage} />
          </>
        )}
      </Load>
    </main>
  )
}

export function Forbidden() {
  return (
    <main className="container section">
      <Empty title="Administrator access required">
        <a className="button outline" href="/dashboard">
          My dashboard <Icon name="arrow" size={16} />
        </a>
      </Empty>
    </main>
  )
}
