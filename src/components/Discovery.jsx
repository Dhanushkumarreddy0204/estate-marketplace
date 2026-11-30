import { useEffect, useState } from 'react'
import {
  api,
  currencies,
  fields,
  money,
  readCompare,
  statuses,
  types,
  useAction,
  useResource,
} from '../market'
import {
  Empty,
  Field,
  Icon,
  ListingGrid,
  Load,
  Notice,
  PageTitle,
  Pager,
  PropertyCard,
  PropertyImage,
  Status,
} from './MarketUI'

const qOptions = (values) =>
  values.map((value) => (
    <option key={value} value={value}>
      {value[0].toUpperCase() + value.slice(1)}
    </option>
  ))

export function Home() {
  const latest = useResource('/listings?status=available')
  return (
    <>
      <section className="hero">
        <div className="hero-inner">
          <h1>
            Find a place
            <br />
            to call your own.
          </h1>
          <p>Explore homes, talk directly with sellers, and take the next step when you’re ready.</p>
          <form className="hero-search" action="/explore">
            <label className="search-input">
              <Icon name="search" />
              <input
                type="search"
                name="q"
                aria-label="City, neighbourhood or property"
                placeholder="City, neighbourhood or property"
                maxLength={100}
              />
            </label>
            <button className="button primary">
              Search properties <Icon name="arrow" size={18} />
            </button>
          </form>
        </div>
      </section>
      <section className="container section">
        <PageTitle
          eyebrow="Marketplace"
          title="Discover properties"
          action={
            <a className="button outline" href="/explore">
              Browse all <Icon name="arrow" size={18} />
            </a>
          }
        >
          Browse recently added homes and properties.
        </PageTitle>
        <Load resource={latest}>
          {({ items }) =>
            items.length ? (
              <ListingGrid>
                {items.slice(0, 3).map((item) => (
                  <PropertyCard key={item.id} item={item} />
                ))}
              </ListingGrid>
            ) : (
              <Empty title="No available properties yet">
                <p>Verified listings will appear here as soon as they’re published.</p>
                <a className="button primary" href="/sell">
                  List a property
                </a>
              </Empty>
            )
          }
        </Load>
      </section>
      <section className="container seller-banner">
        <div>
          <h2>Have a property to sell?</h2>
          <p>Showcase your property, manage enquiries, and negotiate with buyers from your dashboard.</p>
        </div>
        <a className="button primary" href="/sell">
          Create a listing <Icon name="arrow" size={18} />
        </a>
      </section>
    </>
  )
}

export function Explore({ user }) {
  const [query, setQuery] = useState(() => new URLSearchParams(location.search))
  const [selected, setSelected] = useState(readCompare)
  const favourites = useResource(user ? '/dashboard' : null, true)
  const action = useAction()
  const result = useResource(`/listings?${query}`)
  const page = Number(query.get('page') || 1)
  function update(next) {
    history.replaceState(null, '', `/explore${next.size ? `?${next}` : ''}`)
    setQuery(next)
  }
  function filter(event) {
    event.preventDefault()
    update(new URLSearchParams(Object.entries(fields(event)).filter(([, value]) => value !== '')))
  }
  function changePage(nextPage) {
    const next = new URLSearchParams(query)
    next.set('page', nextPage)
    update(next)
    document.querySelector('#results')?.scrollIntoView({ block: 'start' })
  }
  function compare(id) {
    const next = selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]
    if (next.length <= 3) {
      localStorage.setItem('estate-compare', JSON.stringify(next))
      setSelected(next)
    }
  }
  return (
    <main className="container section">
      <PageTitle
        eyebrow="Marketplace"
        title="Explore properties"
        action={
          <a className="button outline" href="/compare">
            Compare{selected.length ? ` (${selected.length})` : ''}
          </a>
        }
      >
        Search verified listings by location, price and property type.
      </PageTitle>
      <form
        className="panel filters"
        onSubmit={filter}
        key={Array.from(query)
          .filter(([k]) => k !== 'page')
          .toString()}
      >
        <Field
          label="Search"
          name="q"
          type="search"
          defaultValue={query.get('q') ?? ''}
          maxLength={100}
          placeholder="City, area or keyword"
        />
        <Field label="Property type">
          <select name="type" defaultValue={query.get('type') || ''}>
            <option value="">All types</option>
            {qOptions(types)}
          </select>
        </Field>
        <Field label="Availability">
          <select name="status" defaultValue={query.get('status') || ''}>
            <option value="">All statuses</option>
            {qOptions(statuses)}
          </select>
        </Field>
        <Field label="Currency">
          <select name="currency" defaultValue={query.get('currency') || ''}>
            <option value="">All currencies</option>
            {qOptions(currencies)}
          </select>
        </Field>
        <Field label="Minimum price" name="min" type="number" min="1" defaultValue={query.get('min') ?? ''} />
        <Field label="Maximum price" name="max" type="number" min="1" defaultValue={query.get('max') ?? ''} />
        <Field
          label="Minimum bedrooms"
          name="beds"
          type="number"
          min="0"
          max="100"
          defaultValue={query.get('beds') ?? ''}
        />
        <Field label="Sort by">
          <select name="sort" defaultValue={query.get('sort') || 'newest'}>
            <option value="newest">Newest</option>
            <option value="priceUp">Price low to high</option>
            <option value="priceDown">Price high to low</option>
          </select>
        </Field>
        <div className="inline">
          <button className="button primary">
            <Icon name="search" size={18} /> Apply filters
          </button>
          <a className="button plain" href="/explore">
            Reset
          </a>
        </div>
      </form>
      <Notice {...action} />
      <div id="results">
        <Load resource={result}>
          {({ items, total }) => (
            <>
              <p className="results-count">
                {total} {total === 1 ? 'property' : 'properties'}
              </p>
              {items.length ? (
                <ListingGrid>
                  {items.map((item) => {
                    const saved = favourites.data?.favourites.some((favourite) => favourite.id === item.id)
                    const checked = selected.includes(item.id)
                    return (
                      <PropertyCard item={item} key={item.id}>
                        <button
                          className="button plain small"
                          aria-pressed={checked}
                          disabled={!checked && selected.length >= 3}
                          onClick={() => compare(item.id)}
                        >
                          {checked ? 'Added to compare' : 'Compare'}
                        </button>
                        {user && (
                          <button
                            className="button plain small"
                            aria-pressed={Boolean(saved)}
                            disabled={action.busy || !favourites.data}
                            onClick={() =>
                              action.perform(() =>
                                api(`/listings/${item.id}/favourite`, saved ? 'DELETE' : 'PUT'),
                              )
                            }
                          >
                            <Icon name="heart" size={16} /> {saved ? 'Saved' : 'Save'}
                          </button>
                        )}
                      </PropertyCard>
                    )
                  })}
                </ListingGrid>
              ) : (
                <Empty title="No matching properties">
                  <p>Try changing your search or filters.</p>
                </Empty>
              )}
              <Pager page={page} hasNext={page * 12 < total} onChange={changePage} />
            </>
          )}
        </Load>
      </div>
    </main>
  )
}

export function Compare() {
  const [selected, setSelected] = useState(readCompare)
  const [rows, setRows] = useState({ key: '', items: [] })
  const key = selected.join(',')
  useEffect(() => {
    const controller = new AbortController()
    Promise.allSettled(
      selected.map((id) => api(`/listings/${id}`, 'GET', undefined, controller.signal)),
    ).then((results) => {
      if (!controller.signal.aborted)
        setRows({
          key,
          items: results.map((item, i) => (item.status === 'fulfilled' ? item.value : { id: selected[i] })),
        })
    })
    return () => controller.abort()
  }, [key, selected])
  function remove(id) {
    const next = selected.filter((value) => value !== id)
    localStorage.setItem('estate-compare', JSON.stringify(next))
    setSelected(next)
  }
  const attributes = {
    Price: (p) => money(p.price, p.currency),
    Location: (p) => `${p.locality}, ${p.city}, ${p.region}`,
    Type: (p) => p.type,
    Bedrooms: (p) => p.beds,
    Bathrooms: (p) => p.baths,
    Area: (p) => `${p.area.toLocaleString()} sq ft`,
    Availability: (p) => <Status value={p.status} />,
    Amenities: (p) => p.amenities.join(', ') || '—',
  }
  return (
    <main className="container section">
      <PageTitle
        title="Compare properties"
        action={
          <a className="button outline" href="/explore">
            Explore properties
          </a>
        }
      >
        Compare up to three properties side by side.
      </PageTitle>
      {!selected.length ? (
        <Empty title="Your comparison is empty">
          <p>Add properties from the Explore page.</p>
        </Empty>
      ) : rows.key !== key ? (
        <p role="status">Loading…</p>
      ) : (
        <div className="table-wrap panel">
          <table>
            <thead>
              <tr>
                <th scope="col">Property</th>
                {rows.items.map((item) => (
                  <th scope="col" key={item.id}>
                    {item.title ? <a href={`/property/${item.id}`}>{item.title}</a> : 'Unavailable listing'}
                    <button className="button plain small" onClick={() => remove(item.id)}>
                      Remove
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(attributes).map(([label, display]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {rows.items.map((item) => (
                    <td key={item.id}>{item.title ? display(item) : '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  )
}

export function Property({ id, user }) {
  const resource = useResource(`/listings/${id}`, true)
  const dashboard = useResource(user ? '/dashboard' : null, true)
  const action = useAction()
  const [photo, setPhoto] = useState(null)
  const signIn = `/signin?next=${encodeURIComponent(`/property/${id}`)}`
  return (
    <main className="container section">
      <a href="/explore" className="return-link">
        ← Explore properties
      </a>
      <Load resource={resource}>
        {(item) => {
          const owner = user?.id === item.seller_id
          const visible = item.review === 'verified'
          const images = item.files.filter((file) => file.kind === 'image')
          const selected = images.find((file) => file.id === photo) ?? images[0]
          const saved = dashboard.data?.favourites.some((row) => row.id === item.id)
          const showDocuments = owner || user?.role === 'admin'
          const conversation = dashboard.data?.threads.find((row) => row.listing_id === item.id)
          return (
            <>
              <PageTitle eyebrow={item.type} title={item.title}>
                <span className="location">
                  <Icon name="pin" size={17} />
                  {item.locality}, {item.city}, {item.region}
                </span>
              </PageTitle>
              <div className="detail-layout">
                <div className="stack">
                  <div className="detail-photo">
                    <PropertyImage item={{ ...item, cover_id: selected?.id }} />
                    <div className="photo-badges">
                      <Status value={item.status} />
                      <Status value={item.review} />
                    </div>
                  </div>
                  {images.length > 1 && (
                    <div className="thumbnails" aria-label="Property photos">
                      {images.map((file, i) => (
                        <button
                          key={file.id}
                          type="button"
                          onClick={() => setPhoto(file.id)}
                          aria-pressed={selected.id === file.id}
                          aria-label={`Show property photo ${i + 1}`}
                        >
                          <img src={`/api/files/${file.id}`} alt="" loading="lazy" />
                        </button>
                      ))}
                    </div>
                  )}
                  {item.files
                    .filter((file) => file.kind === 'video')
                    .map((file) => (
                      <video
                        className="property-video"
                        controls
                        preload="metadata"
                        key={file.id}
                        src={`/api/files/${file.id}`}
                        aria-label={`Property video ${file.filename}`}
                      />
                    ))}
                  <section className="panel">
                    <h2>About this property</h2>
                    <div className="specs">
                      <span>{item.beds} bedrooms</span>
                      <span>{item.baths} bathrooms</span>
                      <span>{item.area.toLocaleString()} sq ft</span>
                    </div>
                    <p className="preserve">{item.description}</p>
                    {item.amenities.length > 0 && (
                      <>
                        <h3>Amenities</h3>
                        <ul className="chips">
                          {item.amenities.map((amenity, i) => (
                            <li key={`${amenity}-${i}`}>{amenity}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>
                  {showDocuments && (
                    <section className="panel">
                      <h2>Ownership documents</h2>
                      {item.files
                        .filter((file) => file.kind === 'document')
                        .map((file) => (
                          <p key={file.id}>
                            <a className="text-link" href={`/api/files/${file.id}`} download>
                              {file.filename}
                            </a>
                          </p>
                        ))}
                      {item.review_note && <p className="notice">{item.review_note}</p>}
                    </section>
                  )}
                </div>
                <aside className="panel detail-aside stack">
                  <div>
                    <p className="eyebrow">Asking price</p>
                    <h2>{money(item.price, item.currency)}</h2>
                    <p className="text-muted">Listed by {item.seller}</p>
                  </div>
                  <Notice {...action} />
                  {owner ? (
                    <a className="button primary" href={`/sell/${id}`}>
                      Manage listing
                    </a>
                  ) : (
                    visible && (
                      <>
                        {conversation ? (
                          <a className="button primary" href={`/inbox/${conversation.id}`}>
                            Open conversation
                          </a>
                        ) : (
                          item.status === 'available' &&
                          (user ? (
                            <button
                              className="button primary"
                              disabled={action.busy}
                              onClick={() =>
                                action.perform(async () => {
                                  const thread = await api(`/listings/${id}/thread`, 'POST')
                                  location.assign(`/inbox/${thread.id}`)
                                })
                              }
                            >
                              Contact seller or make an offer
                            </button>
                          ) : (
                            <a className="button primary" href={signIn}>
                              Sign in to contact seller
                            </a>
                          ))
                        )}
                        {user ? (
                          <button
                            className="button outline"
                            disabled={action.busy || !dashboard.data}
                            onClick={() =>
                              action.perform(
                                () => api(`/listings/${id}/favourite`, saved ? 'DELETE' : 'PUT'),
                                saved ? 'Removed from favourites.' : 'Added to favourites.',
                              )
                            }
                          >
                            <Icon name="heart" size={18} />
                            {saved ? 'Remove from favourites' : 'Save to favourites'}
                          </button>
                        ) : (
                          <a className="button outline" href={signIn}>
                            Sign in to save
                          </a>
                        )}
                        {user && (
                          <details>
                            <summary>Report this listing</summary>
                            <form
                              className="stack"
                              onSubmit={(event) => {
                                event.preventDefault()
                                const data = fields(event)
                                const form = event.currentTarget
                                action.perform(async () => {
                                  await api(`/listings/${id}/report`, 'POST', data)
                                  form.reset()
                                }, 'Report submitted for review.')
                              }}
                            >
                              <Field label="Reason">
                                <select name="reason">
                                  {qOptions([
                                    'Suspected fraud',
                                    'Incorrect information',
                                    'Duplicate listing',
                                    'Other',
                                  ])}
                                </select>
                              </Field>
                              <Field label="Details">
                                <textarea name="details" maxLength={1000} />
                              </Field>
                              <button className="button outline" disabled={action.busy}>
                                Submit report
                              </button>
                            </form>
                          </details>
                        )}
                      </>
                    )
                  )}
                </aside>
              </div>
            </>
          )
        }}
      </Load>
    </main>
  )
}
