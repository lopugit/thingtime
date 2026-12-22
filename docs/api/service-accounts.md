# Service Account Provisioning API

Apps and backend services can create Thingtime service accounts and receive a
bearer token for API access. A new token lasts 90 days.

## Endpoint

```http
POST /api/v1/auth/service-account
```

## Email verification

This endpoint is self-service and does not require a provisioning secret. It
does require a unique, valid email address.

Thingtime sends an email-verification link when the service account is created.
The account must verify that email within seven days. While the account is
unverified, the bearer is accepted only during that grace window. After
`verificationRequiredBy`, authenticated requests are rejected until the email
is verified.

## Lifetime and rotation

`expiresAt` is an ISO timestamp 90 days after minting, and the JWT carries a
matching `exp` claim. The session is still revocable in Mongo before that.

A leaked token cannot extend itself. Rotation needs the account password,
which is not inside the token:

```http
POST /api/v1/auth/service-account/rotate
Authorization: Bearer <current accessToken>
Content-Type: application/json

{ "username": "codextime", "password": "the-password-you-set" }
```

After the password checks out, the bearer on that request is revoked and the
response is a new 90-day token. Omit the bearer to recover after expiry; that
adds a session and does not revoke others.

Pass `password` when you provision the account if you want this path. A
generated password is not returned, so it cannot be used to rotate. Without a
password you kept, create a replacement account when the token expires and
revoke the old session.

Tokens minted before this bound have `expiresAt: null`. They keep working
until revoked. The same rotate call moves one onto a 90-day token when you
still have the password.

## Request

```json
{
  "serviceName": "CodexTime",
  "username": "codextime",
  "email": "codextime-service@example.com",
  "displayName": "CodexTime",
  "password": "store-this-if-you-need-to-rotate",
  "meta": {
    "source": "codextime"
  }
}
```

Fields:

| Field | Required | Notes |
| --- | --- | --- |
| `serviceName` | No | Used as the display/service label. Required when `username` is omitted. |
| `username` | No | Lowercased and slugged. Required when `serviceName` is omitted. |
| `email` | Yes | Must be unique and syntactically valid. |
| `displayName` | No | Defaults to `serviceName`, then `username`. |
| `password` | No | Optional interactive password. Required later if you want to rotate. If omitted, Thingtime generates one and does not return it. |
| `meta` | No | Extra service metadata stored on the user record. |

## Response

```json
{
  "ok": true,
  "user": {
    "id": "6688f0f00000000000000000",
    "ttid": "codextime",
    "username": "codextime",
    "email": "codextime-service@example.com",
    "displayName": "CodexTime",
    "emailVerified": false,
    "createdAt": "2026-07-04T00:00:00.000Z",
    "accountKind": "service",
    "emailVerificationRequiredBy": "2026-07-11T00:00:00.000Z",
    "storageAllowanceBytes": 5368709120,
    "storageUsedBytes": 0
  },
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresAt": "2026-10-02T00:00:00.000Z",
  "verificationRequiredBy": "2026-07-11T00:00:00.000Z",
  "storageAllowanceBytes": 5368709120
}
```

Local and Vercel preview responses may include `verificationLink` for developer
testing. Production sends the link by email only.

The access token is a normal Thingtime bearer token:

```http
Authorization: Bearer <accessToken>
```

Thingtime checks the token `jti` against the `sessions` collection on each
authenticated request, and rejects it after `expiresAt`. Revoke a token early
by revoking or deleting its backing session document.

The self-service storage allowance stays `5368709120` (5 GiB). Cutting it
would change the public contract without a named replacement.

## Frontend and client usage

Browser frontends can call the provisioning endpoint for account setup, but the
returned `accessToken` is powerful backend access and should not be stored in
browser local storage or exposed to users. Prefer creating the service account
from your app backend, storing the returned `accessToken` in that backend's
secret store, and having the backend call Thingtime APIs with:

```http
Authorization: Bearer <accessToken>
```

If a frontend needs to browse data through Thingtime, expose only your own app's
normal user-safe views or use future Thingtime data endpoints that enforce the
service account token server-side.
