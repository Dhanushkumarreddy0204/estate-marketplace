import { useEffect } from 'react'
import { AccountSettings, Dashboard, Notifications, Seller, SignIn, Support } from './components/Account'
import { Compare, Explore, Home, Property } from './components/Discovery'
import { Admin, Forbidden, Inbox } from './components/Operations'
import { Brand, Empty, Icon, Notice } from './components/MarketUI'
import { api, refresh, useAction, useResource } from './market'

function Header({ user }) {
  const notices = useResource(user ? '/notifications' : null, true)
  const action = useAction()
  const unread = notices.data?.unread ?? 0
  return (
    <>
      <header className="main-header">
        <div className="container header-inner">
          <Brand />
          <nav aria-label="Main navigation" className="main-nav">
            <a href="/explore">Explore</a>
            <a href="/compare">Compare</a>
            {user && (
              <>
                <a href="/dashboard">Dashboard</a>
                <a href="/inbox">Inbox</a>
                {user.role === 'admin' && <a href="/admin">Admin</a>}
              </>
            )}
          </nav>
          <div className="header-actions">
            {user ? (
              <>
                <a
                  className="icon-button bell"
                  href="/notifications"
                  aria-label={`Notifications, ${unread} unread`}
                >
                  <Icon name="bell" />
                  {unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
                </a>
                <details className="account-menu">
                  <summary aria-label="Account menu">{user.name.charAt(0).toUpperCase()}</summary>
                  <div className="menu-panel">
                    <a href="/account">Account settings</a>
                    <button
                      className="button plain small"
                      disabled={action.busy}
                      onClick={() =>
                        action.perform(async () => {
                          await api('/logout', 'POST')
                          location.assign('/')
                        })
                      }
                    >
                      Sign out
                    </button>
                  </div>
                </details>
              </>
            ) : (
              <a href="/signin" className="sign-in">
                Sign in
              </a>
            )}
            <a href="/sell" className="button primary small header-sell">
              <Icon name="plus" size={17} /> List property
            </a>
          </div>
        </div>
      </header>
      <Notice error={action.error} />
    </>
  )
}

export default function App() {
  const session = useResource('/session', true)
  const user = session.data?.user
  const pathname = location.pathname.replace(/\/+$/, '') || '/'
  useEffect(() => {
    if (!user?.id) return
    const connection = new EventSource('/api/events')
    connection.addEventListener('update', refresh)
    connection.onerror = refresh
    return () => connection.close()
  }, [user?.id])
  const [, page, key] = pathname.split('/')
  const id = key && /^\d{1,15}$/.test(key) ? Number(key) : null
  const exact = !key
  const oneId = Boolean(id) && pathname.split('/').length === 3
  const needsMember = ['sell', 'dashboard', 'inbox', 'notifications', 'admin', 'account'].includes(page)
  let content
  if (needsMember && !session.data)
    content = session.error ? (
      <Notice error={session.error} />
    ) : (
      <p className="container loading" role="status">
        Opening your workspace…
      </p>
    )
  else if (needsMember && !user)
    content = (
      <main className="container section">
        <Empty title="Sign in to continue">
          <a className="button primary" href={`/signin?next=${encodeURIComponent(pathname)}`}>
            Sign in or create an account
          </a>
        </Empty>
      </main>
    )
  else if (pathname === '/')
    content = (
      <main>
        <Home />
      </main>
    )
  else if (page === 'explore' && exact) content = <Explore user={user} />
  else if (page === 'compare' && exact) content = <Compare />
  else if (page === 'property' && oneId) content = <Property id={id} user={user} />
  else if (page === 'signin' && exact)
    content = user ? (
      <main className="container section">
        <Empty title="You’re signed in">
          <a className="button primary" href="/dashboard">
            My dashboard
          </a>
        </Empty>
      </main>
    ) : (
      <SignIn />
    )
  else if (page === 'dashboard' && exact) content = <Dashboard user={user} />
  else if (page === 'sell' && (exact || oneId)) content = <Seller id={id} user={user} />
  else if (page === 'inbox' && (exact || oneId)) content = <Inbox id={id} user={user} />
  else if (page === 'notifications' && exact) content = <Notifications />
  else if (page === 'admin' && exact) content = user.role === 'admin' ? <Admin user={user} /> : <Forbidden />
  else if (page === 'account' && exact) content = <AccountSettings user={user} />
  else if (page === 'support' && exact) content = <Support user={user} />
  else
    content = (
      <main className="container section">
        <Empty title="Page not found">
          <a className="button primary" href="/">
            Return home
          </a>
        </Empty>
      </main>
    )
  return (
    <div className="app-shell">
      <a className="skip" href="#content">
        Skip to content
      </a>
      <Header user={user} />
      <div id="content" className="app-content" tabIndex={-1}>
        {content}
      </div>
      <footer className="footer">
        <div className="container row">
          <Brand />
          <nav aria-label="Footer navigation">
            <a href="/explore">Explore</a>
            <a href="/sell">Sell</a>
            <a href="/support">Contact</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
