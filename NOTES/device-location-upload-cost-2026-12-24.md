# Low-cost location uploads

Date: 2026-12-24. Starting main: `7dcd472d59`. Plan:
[device location history](../PLAN/device-location-history.md).

The owner asked to bring back location history "in a way that uses much less
data and billing cost, probably via Cloudflare or even if we could set up some
kind of UPnP peer-to-peer connection system or direct mongodb endpoint storage".

## Why location stopped

All repeating work was switched off on 25 November 2026 to cut the Vercel bill
([notes](vercel-cost-reduction-2026-11-25.md)). That included `iphone.location`,
and `mac.node`, which also carried the Mac's location. The last saved fixes are
from that day. The devices kept their settings and permissions.

## What one fix cost

Read from the code and measured on production:

| Step | Requests for each fix |
| --- | --- |
| Download the capability manifest (118,601 bytes, 11,030 compressed) | 1 |
| Read the collection policy | 1 |
| Save one fix, in its own transaction | 1 |

The iPhone aims for a fix every five minutes, moving or not. That is up to 288
fixes and 864 requests a day. The Mac read the manifest three times and the
policy twice for each fix.

At the Vercel rates in the cost notes, a request that holds a 2 GB function for
0.6 seconds costs about $0.0000075. So 864 requests are about $0.007 a day for
each phone. Location alone did not cause the high bills; the second-by-second
Mac loops did. It was still wasteful, and it grows with every device.

## Options compared

| Option | Result |
| --- | --- |
| **Queue on the device, send many fixes in one request** | Chosen. About 25 requests on a day at rest, plus 12 for each hour of movement. History is denser while moving. No new service. |
| Cloudflare Worker for uploads | Not needed for this. After batching, the Vercel cost is below $0.001 a day for each phone. The Cloudflare API path was also slower in the test of 24 December (120 to 900 ms, against 85 ms). The live link stays the way to tell open pages about changes. |
| Devices write to MongoDB directly | Rejected. MongoDB ended its Data API, HTTPS endpoints and Device Sync on 30 September 2025 ([MongoDB](https://www.mongodb.com/docs/atlas/app-services/deprecation/)). What is left is a database login on each phone. Atlas allows 100 database users in a project ([limits](https://www.mongodb.com/docs/atlas/reference/atlas-limits/)), so there can be no login for each user, and a shared login could read every account. It would also skip permission checks, storage accounting and revocation. |
| UPnP or peer to peer | Rejected for location. Phones on mobile data are usually behind the carrier's shared address, where UPnP on a home router does not help. iOS does not keep a listening socket open for an app in the background. The other device must be awake at that moment, or the fix is lost. Opening router ports is also a security risk. It may suit file sync on a home network later. |

## What changed

- A moving phone records a fix each minute after at least 50 metres. A phone at
  rest records about one an hour, when iOS gives the app time.
- Fixes wait in the protected outbox on the phone. They go up together in the
  background, at most every five minutes, or at once while the app is open.
  Nobody has to open the app.
- The manifest is read once a day. The policy is not read first, because the
  server already refuses a changed or stopped collection.
- One batch is one transaction: one session check, one storage accounting write
  and one device update. Each fix stays its own `device-observation` Thing.
- **Request location now** on a phone's page sends one silent push. The phone
  takes a fresh fix and uploads everything it has saved. The page asks by itself
  once, when it opens and the last fix is more than 10 minutes old. It then
  reads the history again at 8 and 25 seconds and stops.
- A Mac sends its location when it starts, wakes or reconnects, at most every
  five minutes. It no longer needs the `mac.node` loop.
- The **Location history** switch now covers iPhones and Macs.

## Limits

- iOS decides when a background app runs. After a trip, the last few fixes can
  wait until the next background refresh, a request or the next movement.
- Apple treats a silent push as low priority. It can delay or drop one, and it
  does not wake an app that the user force-quit
  ([Apple](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)).
- A Mac has no push registration, so it cannot be asked. With the live link on,
  an open device page makes it report.
- A force-quit app records nothing until iOS relaunches it for movement or
  someone opens it.
- The GPS accuracy setting is unchanged, so battery use was not improved.
- The costs above are estimates from the rates in the notes, not a bill.
