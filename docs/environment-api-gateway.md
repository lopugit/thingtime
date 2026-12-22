# Environment API gateways and index lifecycle

The environment gateway is an HTTP API proxy, not a MongoDB wire-protocol
proxy. Each deployment selects a server-only MongoDB connection mode:
`proxy` forwards database-backed HTTP operations to the configured canonical
environment alias, while `dedicated` runs its own HTTP handlers against that
deployment's configured MongoDB connection and owns its MongoDB pools. No raw
database RPC is exposed.
Existing request handlers still enforce authentication, revocation, Character,
ACL, quota and selected custom-data-endpoint boundaries.

## Configuration and environment partitioning

Set these **server-only** values separately for each intended environment:

```sh
THINGTIME_GATEWAY_ENVIRONMENT="preview"
THINGTIME_GATEWAY_ORIGIN="https://preview.example.test"
THINGTIME_GATEWAY_SECRET="<separate-random-secret-at-least-32-characters>"
# Vercel supplies VERCEL_DEPLOYMENT_ID / VERCEL_URL. Other runtimes must supply:
THINGTIME_GATEWAY_DEPLOYMENT_ID="<unique-runtime-deployment-id>"
# Additional exact frontend origins, comma separated; never wildcard domains:
THINGTIME_GATEWAY_SOURCE_ORIGINS="https://branch.example.test"
```

Do not infer the data plane from `NODE_ENV`: deployed previews use production
mode too. Preserve existing `THINGTIME_DATA_ENV`, federation and
database/authentication assignments; moving a deployment to another gateway is
a data-authority decision, not a new database or an implicit database
migration. A custom Vercel target or a preview of a development branch may need
a different assignment from a main-target preview. Never reuse a production
relay secret to give a development backend production authority. The gateway
owner retains its normal MongoDB, signing, encryption, email, cron and
integration configuration. Proxy followers do not need MongoDB or
authentication-signing credentials for forwarded HTTP work.

### Select the connection mode

The server-only `THINGTIME_MONGODB_CONNECTION_MODE` runtime setting overrides
the bundled branch policy when it is set. Use `dedicated` to run this
deployment's own handlers and MongoDB pools, or `proxy` to route database-backed
HTTP operations through its canonical environment alias:

```sh
THINGTIME_MONGODB_CONNECTION_MODE=dedicated
# Or:
THINGTIME_MONGODB_CONNECTION_MODE=proxy
```

Without the runtime override, the build-bundled
`mongoConnectionPolicy` in `remix/app/api/utils/deployment/mongoConnectionPolicy.ts`
sets the mode. To make dedicated mode the branch default, change its exported
constant before building:

```ts
export const mongoConnectionPolicy: 'proxy' | 'dedicated' = 'dedicated';
```

The choice is captured in the Nitro bundle; changing it requires a redeploy.
Restore the constant to `proxy` before promoting that branch as the environment
gateway owner. Neither setting can be selected by a request or browser flag.

Both `proxy` and `dedicated` Vercel deployments require complete canonical
gateway settings: environment, HTTPS alias, and secret, plus a deployment
identity (Vercel supplies one). Missing or partial settings, unknown runtime
modes, invalid aliases, and environment mismatches fail closed. In configured
dedicated mode, the deployment validates its canonical alias/environment but
does not relay requests; its advertised `gateway: null` makes a proxy worker
pointed at it fail closed. Dedicated deployments can still use the same
configured environment database, so separate connection pools do not establish
database isolation.
Local and self-hosted runtimes with no gateway settings retain direct-connection
behavior unless proxy mode is explicitly requested. Desktop endpoint selection
stays separate, and gateway settings are rejected in the desktop shell. HTTPS is
mandatory; HTTP loopback is permitted only in the explicit Node test fixture.

`/.well-known/thingtime-capabilities.json` publishes `api.environment-gateway`
1.3.1 and an optional `gateway` descriptor containing only environment, stable
origin and deployment identity. Browsers and any proxy in front of Vercel
(Cloudflare fronts `thingtime.com`) receive `private, no-store`, so none of
them can pin the previous alias owner. Discovery itself neither authenticates
an agent nor grants access to private Things.

Vercel's own CDN may keep a successful GET for one hour through
`Vercel-CDN-Cache-Control: max-age=3600`, which Vercel consumes and never
forwards. Vercel keys every cached response by the unique deployment URL (as
well as method, scheme, host and path), and a manifest never changes during a
deployment's life: feature versions are built in and gateway settings are fixed
deployment configuration. After an alias moves, requests to the alias reach the
new owner's cache and return the new owner's identity; a rollback reaches the
earlier deployment's own cache, which names that deployment. Only a GET whose
computed origin is exactly the routed HTTPS host is stored, so a forged
forwarded host or scheme cannot place another origin's manifest under the
alias's cache key; parallel pilot builds are never stored. A storable
conditional GET returns the full body so the edge can keep it. Without this,
each ownership check, and every client capability check, invoked a function on
the alias: under light traffic, nearly one extra invocation per API call
(about 630 an hour on 26 November 2026).

## Requests, promotion and rollback

Each worker resolves its configured alias with a bounded, redirect-refusing
manifest request. A configured server-only platform protection header is sent
only to that verified origin; it does not replace signed gateway authentication.
Only the matching deployment identity may
open its MongoDB client. Ownership caches for at most five seconds; errors,
missing capabilities, different environments and changed origins fail closed.
There is no stale-on-error database fallback. Requests also negotiate the
specific semantic feature version and advertised path/method before forwarding.

Shared connection and index initialization leaves only its initiating HTTP
request's cancellation budget. It retains an independent gateway work lease
until initialization settles, even if its last waiter disconnects. Demotion
then closes clients and evicts readiness before rollback can admit new work.
A branch with a newer or incompatible API must wait for its environment gateway
to support that API; a preview therefore runs its own frontend against the
canonical environment backend, not its branch-specific backend implementation.

Relays preserve method, query, body stream, authentication/cookie, Character,
selected-data-plane and expected-actor headers. A short-lived, environment-bound
HMAC authenticates one hop, original URL and relevant credential/origin headers.
TLS protects the streamed body without buffering large uploads. The receiver
reconstructs the original URL and forwarded origin before authentication or
OAuth/CSRF checks, retaining srvx runtime/waitUntil transport hooks. Cookie
security attributes, host-only semantics and redirect Location are preserved;
no redirect is followed with credentials. Cookie-authenticated browser mutations
from a cross-site Origin are refused. A relay signature never substitutes for
a normal user/service credential. Mutations are never retried after ambiguous
transport failure; the caller must reconcile its ordinary operation receipt.

The ingress covers API/root data, public cards, sitemap and other registered
dynamic discovery routes. Configured gateways skip eager startup warmup entirely: a manifest request must
never spawn another cold-start discovery chain. Static assets and each branch's SPA shell stay local;
follower shells use generic social metadata, while public card and API reads
use the gateway. Custom Mongo endpoints are resolved and validated by the
existing gateway handler, retaining their separate data/control planes.

Promotion changes the stable alias. New requests move after the bounded
ownership cache expires. Previously admitted requests, streams, notifications
and Lopu waitUntil work may finish on the previous deployment. Its pools drain
only after those lifetimes end; new owner work waits for close and cache eviction
before reopening a pool if a rollback promotes it again. Multiple warm gateway
instances still have separate pools and monitoring sockets. This selects one
deployment, **not one process or socket**, and does not change the Atlas tier.

Drain accounting covers only admitted database work and its explicitly leased
background jobs. Static responses and follower relays cannot keep a retired
owner's pools open. An ended request's async context no longer grants database
admission; a detached job must acquire its own lease before its parent ends.
Demotion fences concurrent admission, and rollback waits for pool closure and
cache eviction. Clients with a positive `maxIdleTimeMS` attach to Vercel's
supported pool helper so Fluid can keep the invocation alive through the idle
timeout. This retires idle application sockets; it does not claim to close all
monitoring sockets or turn a frozen legacy deployment into a cooperative peer.
The helper extends the invocation by the idle timeout + 100 ms after every
connection checkout, and Fluid bills the instance's full memory for that time,
so the home pool keeps it at 5 s (`HOME_POOL_MAX_IDLE_MS`). At 60 s, traffic
more often than once a minute kept a 2 GB instance billed all day.

## Rollout and environment mapping

The intended mapping separates the logical gateway environment from Vercel's
credential target:

| Deployment | Source | Vercel credential target | Gateway environment and origin | Database |
| --- | --- | --- | --- | --- |
| Production owner | Current `main` | Production | `production` / `https://thingtime.com` | Production |
| Preview master owner | Current `main`, separately built for preview | Standard preview | `preview` / `https://master.previews.thingtime.com` | Development |
| Ordinary PR preview | Exact PR head | Existing custom develop target | `preview` / `https://master.previews.thingtime.com` | Development |
| Develop owner | Current `develop` | Custom develop | `develop` / `https://dev.thingtime.com` | Development |

Ordinary PR deployments retain their existing Vercel credential scope. The
protected publisher overrides only their gateway environment, origin and relay
secret, using the exact preview-scoped secret. It does not copy all standard
preview settings onto PR code: the two targets contain different sensitive
settings. The historical `pr-N.previews.dev.thingtime.com` alias naming does not
select the backend; the explicit gateway configuration does. Dedicated PRs
retain that same credential target and run their own handlers against its
configured development database.

The configuration audit confirmed that custom develop and previews use the
same development cluster, separate from production. On 11 November 2026,
credential-free manifests on all three stable origins returned their matching
environment and gateway identity. Vercel metadata independently matched the
production and preview-master deployments to source `1f5c09c08` on `main`.
This confirms gateway configuration and deployment identity, not an exact Atlas
connection total or proof that every historical deployment has drained.
Preserve existing data/authentication assignments unless an explicit data
migration is authorized.

Deploy the selected gateway implementation before enabling proxy followers.
Configure exact additional source origins as needed and verify the public
manifest and real API paths on each intended alias. Promotion moves new
requests after the bounded ownership cache expires. Already admitted requests,
streams, notifications and Lopu waitUntil work can finish on the previous
deployment; its pools drain after that work ends. Old preview deployments can
age out naturally. Do not claim that an alias move instantly closes every pool,
fences the whole fleet, or proves fleet-wide MongoDB enforcement. No mandatory
old-preview credential retirement is part of this rollout checklist.

## Index readiness

MongoDB matching `createIndex` commands are already idempotent and do not rebuild
unchanged physical indexes. The lifecycle avoids repeated command fanout: it
fingerprints the physical plan, uses a durable ready record and a fenced shared
lease in the versioned settings collection, and limits DDL to two concurrent
commands, serially within a collection. A ready marker is written only after
all required commands succeed. Failures and expired leases remain retryable.
Read-only authentication does not wait for DDL. Each mutating request validates
the durable readiness receipt once, shared by its admitted descendants.
Unique/security-constrained writes wait for readiness; authentication reads and
the narrowly authenticated admin repair flow remain available when a plan fails.
Explicit index rebuilds use the same coordination boundary. A foreign custom
database gets awaited, bounded, process-local data-index setup without new home
control-plane settings documents.

Manual DDL, partial database restores or external index changes require explicit
invalidation/revalidation; a readiness receipt is not continuous index auditing.
Never remove unique/security constraints to make startup appear healthy. Review
the lifecycle tests and admin migration recovery checks before changing the plan.

## Verification

```sh
npm --prefix remix run test:environment-gateway
npm --prefix remix run test:collections
npm --prefix remix run test:api-capabilities
npm --prefix remix run build:client
npm --prefix remix run sync:nitro-template
NITRO_PRESET=node-server npm --prefix remix run build:server
node remix/scripts/environment-gateway-acceptance.mjs
```

The built transport runner requires macOS sandbox-exec and local mongod. It
creates disposable API identities and a temporary replica set on 19771–19776,
proves direct-IP outbound denial, uses separate synthetic signing credentials
on the follower, verifies cookie-authenticated writes and promotion/rollback,
and counts any forbidden follower MongoDB dial. It fails on occupied ports and
removes its own processes and temporary data. It does not use production data
or credentials and does not expose a public dev server.

## Promotion procedure

Use the intended mapping and observed activation status above. Do not select an
arbitrary PR deployment as the shared preview backend or treat staging/wildcard
aliases as acceptance evidence. Build the gateway from the intended integration
branch, run contract and real API acceptance, then promote that immutable
deployment to its stable environment alias. Keep its previous immutable
identity for rollback. Dedicated deployments can still use a shared environment
database; independent gateway identities do not create database isolation.

The protected prebuilt publisher lives on the canonical `github-actions`
controller branch. A fork using this workflow must allow that exact protected
branch in the `vercel-prebuilt-control` GitHub environment's deployment branch
policies, alongside the existing intended callers. Preserve its reviewers,
protection mode and other restrictions; do not allow arbitrary branch patterns
to make a dispatch pass. A `build_only` dispatch creates separate artifacts for
production and the preview master without publishing either. Verify the
controller commit, source commit, target and artifact digest before bootstrap.
The publisher forces canonical owners to `proxy`; keep the connection mode
unset at project scope so each ordinary branch can use its bundled opt-in.

For new deployments, scope Mongo credentials according to the selected
connection mode and environment. Changing credentials on existing previews is
an optional, separately assessed rollout choice; it is not required to finish
this code change. Immutable deployments built before the gateway implementation
do not learn its behavior from new environment variables. A deployment may
continue using its already configured connection until its work and pools end;
record observed status rather than claiming all old code is fenced. Strong
enforcement across arbitrary code requires platform-level credential/network
separation, potentially a dedicated backend project.

For a first gateway activation, an audited legacy deployment can retain its
in-flight work. Verify its immutable source has no active gateway settings,
that Workflow steps invoke the original deployment's local handlers, and that
the selected database, public origin and task scope stay unchanged. Preserve
that deployment, its credentials, executor acknowledgments and shared
conversation locks. In this case moving the alias does not fence or cancel the
legacy callbacks. Public task counts cannot prove zero reservations, and old
deployments can still hold direct MongoDB connections. Record the old deployment
and source identities and this acceptance boundary before activation. Stop if
the old owner has gateway settings or any of those assumptions cannot be verified.

Before promoting a replacement for an already configured gateway owner,
negotiate `api.lopu-background-tasks` 1.3.2 and inspect
authenticated `GET /api/v1/lopu/tasks` for running server-managed roots and
reservations. This is account/data-scope bounded, not a global fleet census.
Drain those continuations or stop them through the normal owned-task control
and wait for worker acknowledgments. Do not proxy private Workflow callback
paths across builds. Newly admitted roots record their gateway deployment; after
promotion, deployment-pinned callbacks refuse DB access. An authenticated task
read at the current gateway reconciles expired prior-deployment roots through
the existing finalizer into needs-attention, retaining locks for unacknowledged
executors and preserving saved output. It never automatically replays uncertain
provider/tool actions. Pre-feature roots have no deployment tag and require
explicit preflight/reconciliation; do not silently strand accepted workflows.

## Supervised long index maintenance

Normal DDL commands allow 15 seconds, use a five-minute renewable lease and a
two-minute bounded contender wait. For a legitimately long build, an operator
can run the canonical API utility with a longer bounded policy from `remix/`:

```sh
node --env-file-if-exists=.env --import tsx app/api/utils/mongodb/indexMaintenance.mts --command-timeout-ms 180000 --lease-ms 600000
```

It retains gateway ownership, canonical home configuration, the shared lease
and required constraints while forcing readiness revalidation. MongoDB processes
`maxTimeMS` termination at interrupt points; timeout/transport failure is not
proof that an already submitted server operation stopped instantaneously.
Fencing and bounded commands reduce overlap risk but are not an absolute
distributed cancellation guarantee. Preserve failed/unknown readiness and
reconcile server state before retrying.

## Parallel Hobby frontend with database-backed enrollment

A protected GitHub build may set `THINGTIME_PILOT_PROFILE_ID` and
`THINGTIME_PILOT_ORIGIN`. These two **nonsecret build inputs** compile the
profile identifier and exact HTTPS `.vercel.app` test alias into the server.
Keep both unset for ordinary builds. The pilot needs zero user-configured
Vercel project or deployment environment variables. Its application handlers
and configuration remain on the preview data authority. Its local server
cannot open a MongoDB connection. It has no cron schedules.

Use a dedicated Vercel project whose production deployments only the approved
publisher can create. Disable Git source builds. Verify the project’s immutable
team and project IDs, enrolled alias, OIDC team issuer, and deploy permissions
before enabling its parallel profile. An OIDC identity authenticates a
**project and environment**. It does not attest an individual Git commit or
deployment ID. Restricted publisher access and the controller’s independent
source/deployment verification remain necessary.

On the preview gateway, enable the same profile in its own database. The
gateway requires its fixed preview origin, current gateway ownership, a
development data environment with the development authority and a
nonproduction federation ID. Independently verify its actual database and
credentials are distinct from production. A profile saved in a separate
production database cannot grant access on this gateway.

For Vercel-protected preview ingress, configure a Trusted Sources external
service restricted to the exact Hobby team issuer, audience, project subject,
immutable owner/project IDs and intended preview target. See
[Vercel Trusted Sources](https://vercel.com/changelog/trusted-sources-for-deployment-protection)
and [OIDC claims](https://vercel.com/docs/oidc/reference). The frontend sends
the short-lived provider identity only to the fixed preview gateway over TLS.
The server verifies the signature, claims and the enabled database record
before normal user authorization. The pilot cannot select another MongoDB URL.

Verify the exact public test alias manifest reports its own origin and a null
gateway. An anonymous GET of `/api/v1/health/mongodb` must report a connected
non-custom database whose identity matches the independently checked preview
authority. Disable the profile and verify that same probe is refused. Compare
only redacted outcomes. Platform SSO redirects on the preflight indicate the
edge does not accept the configured caller.

This setup depends on an independently running preview owner. Retiring the
old project also requires an independently bootstrapped replacement for each
data authority, including its database authentication and vault key. A pilot
deployment alone cannot take ownership of production.

### Explicit parallel build lanes

Thingtime’s Hobby project is a free-plan deployment check built from `main`.
The target design has one gateway per MongoDB environment **per Vercel
account**. The Hobby production gateway owns only the Hobby test alias and
connects directly to the production MongoDB environment. The Pro gateway
owns `thingtime.com` and the Pro production aliases. Keep the gateways'
origin, ownership checks and relay credentials scoped to their respective
Vercel accounts, even when they use the same database.

The existing Hobby deployment uses the preview authority until the owner
prepares the Hobby production bootstrap and runs **Publish independent
Hobby gateway** from `main`. Set the following in the Hobby project’s
production environment through the approved credential workflow:

- `MONGODB_CONNECTION_STRING` for the production database, with `MONGO_PASS`
  only if the URI uses the password placeholder.
- `THINGTIME_ADMIN_VAULT_KEY` compatible with the vault records in that
  database, plus the required application authentication bootstrap.
- `THINGTIME_DATA_ENV=production`, `THINGTIME_GATEWAY_ENVIRONMENT=production`
  and `THINGTIME_MONGODB_CONNECTION_MODE=proxy`.
- `THINGTIME_GATEWAY_ORIGIN` and `THINGTIME_DATA_AUTHORITY_ORIGIN` set to the
  exact Hobby alias origin. Set `THINGTIME_FEDERATION_ID=hobby-production`
  to keep peer discovery scoped to Hobby. Set a separate
  `THINGTIME_GATEWAY_SECRET` for this gateway.

Keep provider credentials and application settings in the Thingtime vault.
Confirm the Hobby project has only its base test domain and Git auto-build
is disabled. Disable the old parallel Hobby publisher profile and let any
running instance finish before enabling the independent publisher. Preserve
the current Hobby deployment as the rollback target and keep Pro's gateway,
profile and domains in place. In GitHub, restrict
`vercel-deployment-vercel-hobby` to `main`, verify its project-scoped token,
then set the repository variable `THINGTIME_HOBBY_GATEWAY_ENABLED=true`.

The independent workflow uploads a cron-free candidate with automatic
domain assignment disabled. It checks the account, project, source revision
and alias, then verifies that Hobby owns its gateway and uses the same
MongoDB host, database and replica set as Pro. If acceptance fails, it
restores the prior Hobby deployment when the alias still points to its
candidate. It reads Pro health for comparison. The publish credential is
used only for Hobby Vercel operations.

The older production pilot lane relays to `thingtime.com` and requires
enrollment there. Leave Hobby out of that lane.

The controller also supports explicit lanes for separately enrolled projects.
`production` relays to the production API, while `development` and PR
`preview` relay to the preview API. Development and PR aliases append
`-dev` and `-pr-<number>` to the base tag. For long base tags, the build and
ingress truncate the tag and include an eight-character SHA-256 digest.

The nonsecret build inputs are `THINGTIME_PILOT_PROFILE_ID`,
`THINGTIME_PILOT_ALIAS` (the base alias), `THINGTIME_PILOT_ORIGIN` (the selected
lane alias), and `THINGTIME_PILOT_LANE`. PR builds also set
`THINGTIME_PILOT_PR_NUMBER`. A mismatched alias, PR number, Vercel target
environment or partial configuration fails the build. Omitting the lane and
alias preserves the original preview-only pilot. The frontend still has no
database credentials or direct MongoDB connection.

Each data authority has its own administrator-saved deployment profile in its
own settings collection. Its optional `pilotLanes` array is an explicit
per-profile enrollment. An absent array grants no new lane. The Hobby owner-mode rollout uses its own gateway rather than these relay
enrollments. Existing preview-data deployments remain on their current
authority until that rollout.
The gateway verifies its own data environment, current
gateway ownership, enrolled lane and source alias before restoring the
original request; normal user authentication and cross-site write checks still
apply. A profile record on one authority cannot enroll a lane on another.

Production deployments must carry the project's `environment:production`
Vercel OIDC identity; development and PR deployments must carry
`environment:preview`. The provider identity proves project and Vercel
environment, not Git commit or deployment ID. The controller must verify
immutable source and deployment metadata before aliasing, and only authorized
publishers may create production deployments in this dedicated project.
Trusted Sources on the protected preview gateway must permit the intended
preview-environment project identity as well as any retained legacy pilot
identity. Never infer data access from an alias assignment alone.

The lane changes which **frontend source** is published. The current pilot
relays documented API requests to the selected shared authority: a PR or
development lane executes that authority's API handlers, not the branch's
server handlers, and shares its preview database. The explicit production
lane uses production API handlers and data only for projects separately
enrolled on that authority. The existing Hobby deployment uses preview data pending the separate
gateway rollout.
This does not provide a per-PR database or branch-specific backend execution.
