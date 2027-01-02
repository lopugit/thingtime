# Your domain

An account whose plan includes DNS records owns `<username>.u.thingtime.com` and
every name below it, such as `api.ada.u.thingtime.com`. The person edits the
records in Settings → Account → Your domain. Each record points a name at a
server they run. Thingtime does not host that server.

## How it works

- Cloudflare holds the records. Thingtime keeps one protected `user-domain`
  Thing per account, made when the first record is saved. It keeps the name with
  the account when the username changes.
- `app/api/utils/domains/dnsRecords.ts` has the rules for names, types and
  values. `domains.ts` reads and writes the zone. The route is
  `/api/v1/domains` (`api.domains`).
- The plan quota `dnsRecords` sets how many records an account may keep: Free 0,
  Plus 10, Pro 50, Pay as you go unlimited. Change it for one account in Admin →
  Subscriptions, or for a tier in Admin → Tiers. An account that loses the quota
  keeps its records live and can still delete them.
- Types are A, AAAA, CNAME, TXT, MX, SRV and CAA. NS is left out: it would hand
  the whole name to another DNS provider, outside these rules.
- Every record is "DNS only". Cloudflare does not proxy it, so the traffic goes
  straight to the person's server.

## Set it up

1. In Cloudflare, create an API token with one permission, **Zone → DNS → Edit**,
   limited to the one zone. Do not reuse a broader token.
2. On production, open Admin → Platform → Encrypted secrets. Under **Import
   provider credentials** choose **Provider text token**, enter the vault label
   `domains-cloudflare-dns`, choose **Paste a value instead**, and paste the
   token alone. Do not save it under AI platform credentials: CI can fetch any
   entry of that list.
3. Give an account a plan, or an override, with `dnsRecords` above 0.

Without the credential the screen says domains are not set up, and a save
answers 503. A fork changes `USER_DOMAIN` in `remix/app/utils/thingtimeHosts.ts`
to a name in its own zone, the host list beside it to its own hosts, and
`DNS_ZONE_ID` in `remix/app/api/utils/domains/domains.ts` to that zone.

There is no online payment yet. An admin assigns the plan.

## Point a name at a game server

1. Save an A record: name `api`, value the server's IPv4 address.
2. On the server, run a web server that gets its own certificate. With Caddy the
   whole configuration is:

   ```
   api.ada.u.thingtime.com {
     reverse_proxy localhost:3000
   }
   ```

3. Add `https://api.ada.u.thingtime.com` to the app's allowed origins to use
   "Login with Thingtime" there.

## Which hosts are Thingtime

People run their own code on these names, so a name that ends in
`.thingtime.com` proves nothing.

- `remix/app/utils/thingtimeHosts.ts` lists the real hosts. Everything that
  trusts a host asks `isThingtimeHost`: passkeys, sign-in between deployments,
  account suggestions, emailed links and the status panel. Peer discovery
  refuses the other names with `isForeignSubdomain`. A new deployment host must
  be added to that list. Pull request previews match by number.
- `thingtimeHosts.test.ts` fails when another file tests for the suffix.
- No cookie is set for all of `thingtime.com`. Sign-in cookies belong to one
  host, so a browser never sends them to a person's server. The old `tt_hints`
  cookie, which was shared, is removed when a browser next loads Thingtime.
- A request to the API from a page on a name that is not listed runs without the
  visitor's cookies (`app/api/utils/http/siblingSiteRequests.ts`).
- An app's allowed origins cannot be `https://*.u.thingtime.com`, because each
  name there is another person's server.
- In the Vercel project the only wildcard domains are `*.previews.thingtime.com`
  and `*.previews.dev.thingtime.com`. Never add `*.thingtime.com` to Vercel, to
  Cloudflare DNS or to a Worker route: a person's name could then reach
  Thingtime's own servers. The S3 upload rules use the same two preview
  wildcards, which no person can own a name under.

## Before strangers can buy this

Code cannot fix these, because browsers and certificate authorities treat all of
`thingtime.com` as one site:

- A page on a person's name can set a cookie for `.thingtime.com` that
  Thingtime then receives.
- Password managers may offer a saved `thingtime.com` password on a person's
  page.
- Let's Encrypt limits new certificates per registered domain and week. All
  names share that limit with `thingtime.com`.

Use a separate registered domain for people's names, or get `u.thingtime.com`
onto the [Public Suffix List](https://publicsuffix.org/submit/). Until then give
domains to people you know.

When `_dmarc.thingtime.com` moves from `p=none` to an enforced policy, set
`adkim=s; aspf=s`. Otherwise mail from a person's name can pass as
`thingtime.com`.
