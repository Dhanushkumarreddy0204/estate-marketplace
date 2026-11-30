# Estate Property Marketplace

Estate connects buyers and sellers through a single account. Sellers manage listings and ownership evidence. Buyers browse listings, compare up to three properties, save favourites, arrange visits, and negotiate offers directly with sellers. Administrators moderate listings and reports, manage account access, and review transaction records.

## Run locally

Use Node.js 22.13 or later and npm.

```powershell
npm ci
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173/`. Both `npm run dev` and `npx vite` start the API automatically. If port 5173 is occupied, Vite prints the next available URL. Use these commands to serve the built application and API from the same origin.

```powershell
npm run build
npm start
```

The built site listens at `http://127.0.0.1:3001` by default. `npm run preview` starts the same built site and API. Set `ESTATE_DATA` to override the default `./data` directory, and set `HOST` and `PORT` for the built server as needed.

## Set up an administrator

Use an email that has not yet been registered. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12–128 characters), and optionally `ADMIN_NAME` in the terminal environment, then run `npm run admin:create`. Remove the password from the shell environment afterward. Sign in at `/signin` to access `/admin`. Create a second administrator if the first administrator also needs to submit their own listings or transactions for review.

## Marketplace workflow

1. Create a member account and save a listing draft. Upload at least one JPG, PNG or WebP photo and one ownership PDF. MP4 walkthroughs are optional.
2. Request verification. The administrator downloads the ownership evidence from the property page and independently reviews it before publishing. Sellers receive the decision in Notifications. Edits return a listing to draft and require another review before publication.
3. Sign in with a different account to save, report or enquire about the property. An enquiry opens a private conversation where either participant can propose a visit. The buyer can send an offer. The receiving participant can accept, decline or counter.
4. Accepting an offer creates one reservation and closes competing offers. Both parties record their confirmations after external closing. An administrator reviews the confirmations and the external closing reference before recording the property as sold. Parties can also request cancellation for administrator review.
5. Use the dashboard to follow listings, favourites, enquiries and transactions. The Contact page sends general enquiries to the administrator’s Support queue.

The catalog shows published listings as sellers submit and administrators review them. The first uploaded photo supplies the listing cover.

## Local demo accounts

The Vite development server adds a demo on the first launch against the default local database. It includes four published Hyderabad listings with illustrative photos, two sellers, and a buyer with two favourites, enquiries, and visits. Use the inbox on either side to try replying and managing a visit. All sample records are fictional.

| Account | Sign-in email |
| --- | --- |
| Buyer | `buyer@estate.example` |
| Seller | `priya@estate.example` |
| Seller | `arjun@estate.example` |

All three start with the password `EstateDemo2026!`. Restarting does not recreate demo records or reset changes. Set `ESTATE_DEMO=0` before the first dev launch to skip demo creation, or set `ESTATE_DEMO=1` to seed a directory selected with `ESTATE_DATA`. For production use a separate database that has never been seeded with demo accounts.

## Security, persistence, and deployment

- The backend uses Node’s built-in SQLite driver and prepared statements. SQLite and media files live on the same persistent volume. Sessions use expiring `HttpOnly` cookies. Signed-in password changes revoke other sessions.
- Ownership PDFs are administrator- and seller-only, encrypted with AES-256-GCM, and downloaded as attachments. Staff downloads are logged. Keep development data separate from real documents.
- For a production-mode instance, set `NODE_ENV=production`, `APP_ORIGIN` to the full HTTPS origin without a trailing slash, and `ESTATE_DOCUMENT_KEY` to a randomly generated 32-byte key encoded as 64 hexadecimal characters. Keep the key in a secret manager. If promoting existing local data, keep its original key or re-encrypt its documents before switching keys. Preserve the key separately from the backup of the database and uploads.
- Terminate HTTPS at a reverse proxy and disable event-stream buffering. Optionally set `ESTATE_TRUST_PROXY_IP` to the single trusted proxy address as seen by Node. Configure that proxy to overwrite `X-Real-IP` and prevent direct public access to the Node listener.
- Use one application instance for this implementation. Notifications use a persistent database and server-sent events from that instance. Horizontal scaling requires shared database and object storage, shared rate limits, and a publish/subscribe service for live events.
- Before accepting real customer data, add a verified email and account-recovery service, staff MFA, upload scanning, operational monitoring and restore drills. Define and implement document retention and deletion for your launch market. Test on your target mobile devices and with production-like load.
- Estate coordinates offers, reservations, and recording an external closing. Payment, escrow, e-signatures, identity and title checks against external registries, and legal transfer are integration work for the chosen market and providers.

## Verification commands

```powershell
npm run lint
npm test
npm run build
```

The integration tests use isolated temporary SQLite databases and HTTP clients. They exercise publication, access controls, private document encryption, media range responses, offers and counters, visits, moderation, reservation, cancellation, closing, notifications, and persistence across restart.
