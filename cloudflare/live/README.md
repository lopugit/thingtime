# thingtime.com live link Worker

Lets devices and open pages hear about changes without polling Vercel. Each
connected Mac and each visible device page holds one WebSocket here. The
socket carries cues only ("a command is waiting", "a page is open", "this
device changed"), never content; the receiver then makes one ordinary API call.

- One hibernating Durable Object (`LiveHub`) per account, so an idle socket
  uses no compute time.
- `POST /api/v1/live/ticket` returns a one-minute ticket. The Worker verifies
  it with the public keys at `/api/v1/auth/jwks`, so it needs **no secret**.
- A socket whose client stops answering pings for 150 seconds, such as a sleeping
  computer's, is closed and shown as offline.
- A Mac reports status every 60 seconds only while a device page is open.
- The automation switch **Live link (low cost)** (`mac.live`, default off)
  controls it. It is used on the Mac while **Commands and status**
  (`mac.node`) is off.

## Deploy (owner)

Needs a Cloudflare API token that may edit Workers and the zone's routes.

1. `cd cloudflare/live && npm install && npm test`
2. `env -u CF_API_KEY -u CF_API_EMAIL CLOUDFLARE_API_TOKEN=<token> npx wrangler@4.45.0 deploy`
3. Open `https://thingtime.com/__live/health`; `configured` must be `true`.
4. Turn on **Live link (low cost)** at `/admin/automation`.

A fork changes `account_id`, `routes` and `ORIGIN` in `wrangler.toml`. Its
production server also needs `THINGTIME_DATA_ENV=production` and
`THINGTIME_DATA_AUTHORITY_ORIGIN=<its own origin>`, because only the production
data authority issues tickets.

## Local acceptance

1. Run Thingtime with a disposable replica-set database, `JWT_PRIVATE_KEY`
   (a throwaway P-256 key) and `THINGTIME_LIVE_ORIGIN=http://127.0.0.1:18787`.
2. `npx wrangler dev --port 18787 --ip 127.0.0.1 --var ORIGIN:<local origin>`
3. From `remix`: `node --import tsx scripts/live-link.integration.mts <fixture>`.
   The mode-0600 JSON fixture holds `base`, `username` and `password` of a
   disposable local administrator.
