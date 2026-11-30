import { money } from '../market'

const icons = {
  listing: (
    <>
      <path d="M3 11 12 4l9 7v9H3z" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 5 5" />
    </>
  ),
  heart: (
    <path d="M20.8 8.6c0 4.1-8.8 9.5-8.8 9.5S3.2 12.7 3.2 8.6A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 8.8 1.2z" />
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 7h18s-3-1-3-7" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </>
  ),
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  pin: (
    <>
      <path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  grid: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <rect x="14" y="14" width="6" height="6" rx="1" />
    </>
  ),
}

export function Icon({ name, size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}
export function Brand() {
  return (
    <a href="/" className="brand">
      <span className="brand-mark">
        <Icon name="listing" size={22} />
      </span>{' '}
      Estate
    </a>
  )
}
export function PageTitle({ eyebrow, title, children, action }) {
  return (
    <header className="page-title">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {children && <p className="text-muted">{children}</p>}
      </div>
      {action}
    </header>
  )
}
export function Status({ value }) {
  return <span className={`badge ${value}`}>{value?.replaceAll('_', ' ')}</span>
}
export function Notice({ error, success }) {
  return error ? (
    <p className="notice error" role="alert">
      {error}
    </p>
  ) : success ? (
    <p className="notice success" role="status">
      {success}
    </p>
  ) : null
}
export function Load({ resource, children }) {
  if (resource.error) return <Notice error={resource.error} />
  if (!resource.data)
    return (
      <p role="status" className="loading">
        Loading…
      </p>
    )
  return children(resource.data)
}
export function Empty({ title, children }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name="listing" size={25} />
      </span>
      <h2>{title}</h2>
      {children}
    </div>
  )
}
export function Field({ label, name, children, ...input }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children || <input name={name} {...input} />}
    </label>
  )
}
export function PropertyImage({ item }) {
  return item.cover_id ? (
    <img loading="lazy" src={`/api/files/${item.cover_id}`} alt={item.title} />
  ) : (
    <div className="property-placeholder">
      <Icon name="listing" size={38} />
    </div>
  )
}
export function PropertyCard({ item, children }) {
  return (
    <article className="property-card">
      <a className="property-photo" href={`/property/${item.id}`} aria-label={`View ${item.title}`}>
        <PropertyImage item={item} />
        <div className="photo-badges">
          <Status value={item.status} />
        </div>
      </a>
      <div className="property-body">
        <p className="property-type">{item.type}</p>
        <h3>
          <a href={`/property/${item.id}`}>{item.title}</a>
        </h3>
        <p className="location">
          <Icon name="pin" size={16} />
          {item.locality}, {item.city}
        </p>
        <p className="property-meta">
          {item.beds ? `${item.beds} beds · ` : ''}
          {item.baths ? `${item.baths} baths · ` : ''}
          {item.area.toLocaleString()} sq ft
        </p>
        <div className="property-footer">
          <strong>{money(item.price, item.currency)}</strong>
          <a className="icon-button" href={`/property/${item.id}`} aria-label={`View ${item.title}`}>
            <Icon name="arrow" size={18} />
          </a>
        </div>
        {children && <div className="card-actions">{children}</div>}
      </div>
    </article>
  )
}
export function ListingGrid({ children }) {
  return <div className="property-grid">{children}</div>
}
export function Pager({ page, hasNext, onChange }) {
  if (page === 1 && !hasNext) return null
  return (
    <nav className="pager" aria-label="Pagination">
      <button className="button outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span>Page {page}</span>
      <button className="button outline" disabled={!hasNext} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  )
}
