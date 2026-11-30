PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS demo_seed (
  id INTEGER PRIMARY KEY CHECK(id=1)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','admin')),
  suspended INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY, seller_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, description TEXT NOT NULL, type TEXT NOT NULL, city TEXT NOT NULL,
  region TEXT NOT NULL, locality TEXT NOT NULL, price INTEGER NOT NULL, currency TEXT NOT NULL,
  beds INTEGER NOT NULL, baths INTEGER NOT NULL, area INTEGER NOT NULL, amenities TEXT NOT NULL,
  review TEXT NOT NULL DEFAULT 'draft' CHECK(review IN ('draft','pending','verified','rejected','removed')),
  status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','reserved','sold')),
  review_note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS listings_catalog ON listings(review, deleted, status, id DESC);
CREATE INDEX IF NOT EXISTS listings_price ON listings(review, deleted, currency, price, id);
CREATE INDEX IF NOT EXISTS listings_seller ON listings(seller_id, deleted, id);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
  listing_id INTEGER NOT NULL REFERENCES listings(id), kind TEXT NOT NULL CHECK(kind IN ('image','video','document')),
  mime TEXT NOT NULL, filename TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS files_listing ON files(listing_id, kind);
CREATE TABLE IF NOT EXISTS favourites (
  user_id INTEGER NOT NULL REFERENCES users(id), listing_id INTEGER NOT NULL REFERENCES listings(id),
  PRIMARY KEY(user_id, listing_id)
);
CREATE TABLE IF NOT EXISTS threads (
  id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id),
  buyer_id INTEGER NOT NULL REFERENCES users(id), seller_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), UNIQUE(listing_id, buyer_id)
);
CREATE INDEX IF NOT EXISTS threads_seller ON threads(seller_id, id);
CREATE INDEX IF NOT EXISTS threads_buyer ON threads(buyer_id, id);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id),
  author_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, id DESC);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id),
  proposed_by INTEGER NOT NULL REFERENCES users(id), scheduled_at INTEGER NOT NULL, note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','declined','cancelled','completed'))
);
CREATE INDEX IF NOT EXISTS visits_thread ON visits(thread_id, id DESC);
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id),
  author_id INTEGER NOT NULL REFERENCES users(id), parent_id INTEGER REFERENCES offers(id),
  amount INTEGER NOT NULL, currency TEXT NOT NULL, note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','countered','withdrawn','closed')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS offers_thread ON offers(thread_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_offer ON offers(thread_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id),
  thread_id INTEGER NOT NULL REFERENCES threads(id), offer_id INTEGER NOT NULL UNIQUE REFERENCES offers(id),
  buyer_id INTEGER NOT NULL REFERENCES users(id), seller_id INTEGER NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','sold','cancelled')),
  buyer_confirmed INTEGER NOT NULL DEFAULT 0, seller_confirmed INTEGER NOT NULL DEFAULT 0,
  reference TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT (unixepoch()), closed_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_deal ON deals(listing_id) WHERE status IN ('reserved','sold');
CREATE INDEX IF NOT EXISTS deals_buyer ON deals(buyer_id, id);
CREATE INDEX IF NOT EXISTS deals_seller ON deals(seller_id, id);
CREATE TABLE IF NOT EXISTS cancellations (
  deal_id INTEGER PRIMARY KEY REFERENCES deals(id), author_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL,
  link TEXT NOT NULL, read_at INTEGER, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id DESC);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, reporter_id INTEGER NOT NULL REFERENCES users(id),
  listing_id INTEGER NOT NULL REFERENCES listings(id), reason TEXT NOT NULL, details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
  moderator_note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_report ON reports(reporter_id, listing_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id), action TEXT NOT NULL,
  target TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS support (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id), resolved INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
