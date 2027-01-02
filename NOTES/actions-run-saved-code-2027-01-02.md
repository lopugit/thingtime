# Actions that run saved code: evidence, 2 January 2027

This note holds the owner's request, what the code does today, and two pieces of evidence: the real route solver measured as saved code in five runtimes, and the providers' current limits and prices. The design is in [the plan](../PLAN/app-permissions-and-outside-requests.md), section L. Nothing here is built.

## The owner's words

Verbatim, 2 January 2027, after he was told why the route solver was not a saved Action:

> The solver needs to be able to run as a saved action, it should be able to run as much as it want but just use one or a few set limits, like compute time, resource usage, it shouldn't be limited on number of steps or complexity of steps, just so it doesn't run for 24 hours or something. And cloud actions run on Cloudflare now right?
>
> Nothing like this specific function should run via a hardcoded logic module, it should all use generic and simply limited by permissions via builder systems please

Read as:

1. Actions can run code that an author saved, not only a fixed list of steps and functions.
2. A run is limited by time and resources only. There is no limit on the number or complexity of steps.
3. No module for one purpose in the server code. The route solver is the first to go.
4. Access stays behind permissions, as in the plan he approved the same day.

His question "cloud actions run on Cloudflare now right?": not today. Actions run in the Node server on Vercel. Cloudflare serves the domain, the due-work scheduler and the live link.

## What the code does today

Read at `838f37f365`. Paths are under `remix/app/`.

- **No step runs saved code.** `compute` resolves a value from a closed catalogue of functions (`schemas/actionExpressions.ts:4`, `:42`); any other name is refused (`:454`). The only loop is `each` (`schemas/registry.ts`, above `ACTION_STEP_OPS`, `:1630`).
- **Counts limit a run.** `maxOperations` counts every step that runs (`api/utils/actions/execute.ts:541-547`, set at `:1289`). Expressions have a node budget of their own (`:1305`, spent in `actionExpressions.ts:343`). `maxChildActions` and `maxDepth` count child runs and call depth (`registry.ts:1685-1692`). Each is optional: the author or the subscription tier sets it, and with neither a run has no such limit.
- **Time and memory limit a run too.** A run ends at 285 seconds at the latest (`HOST_RUN_MS`, `utils/workGuard.ts:18`), and large allocations are checked against free memory (`workGuard.ts:51`).
- **The route solver is server code.** `api/utils/maps/routeOrder.ts` (425 lines), `routeDays.ts` (1,351), `routeCalculation.ts` (49), run through `routePlanner.ts` and a worker thread (`routeWorker.ts`), and reached only through the `optimize` operation of `/api/v1/maps`.
- **Other modules for one purpose.** `api/utils/actions/packs/astro` and `packs/pokeworld`, bound into Actions by `bindPacks` (`execute.ts:64`). The Mapbox calls in `api/utils/maps/mapbox.ts`. `lookup` with its one provider (`schemas/actionLookups.ts`).
- **Why the solver cannot be written with today's steps.** It repeats "try a move, keep it if it is better" until nothing helps, on arrays that it changes in place. The catalogue has `map`, `filter` and `sum`, but no loop with a condition and no changeable variable. One plan does 15 to 34 million units of work, so one step per move is out of reach with or without a count.

## The solver as saved code, measured

The three solver files were bundled, unchanged, into one JavaScript module with no imports and no Node APIs: 76 KB (33 KB minified, 15 KB with gzip). Its answers equal those of the server's own `planRoute()` on every input.

Inputs are made up, with a fixed seed: 30, 120 and 300 stops on a 30 by 30 km plane. "Plain" is one round trip. "Heavy" is the real use: listed free days with hours and a break, 10 to 25 minutes of work per stop, arrival windows, priorities and one must-come-first rule (2, 7 and 16 days).

Machine: Apple M3 Max, macOS 27. It was 40 to 60 percent busy during the runs, so differences of 10 to 30 percent between the fast runtimes are noise. Median of 3 runs; Deno 1 run. Time is inside the solve, in milliseconds, with the same amount of work in every runtime.

| Input | Node 24, worker thread (today) | workerd, code loaded from a string | QuickJS as WebAssembly inside Node | Deno, no permissions |
| --- | --- | --- | --- | --- |
| plain, 30 stops | 254 | 127 | 7,259 | 228 |
| heavy, 30 stops | 865 | 737 | 21,587 | 758 |
| plain, 120 stops | 502 | 404 | 22,211 | 304 |
| heavy, 120 stops | 1,157 | 964 | 26,291 | 835 |
| plain, 300 stops | 654 | 552 | 25,498 | 472 |
| heavy, 300 stops | 1,441 | 1,287 | 31,403 | 1,293 |

- **Memory.** Peak for the whole process: 15 to 34 MB in workerd, 31 to 68 MB in Node, 46 to 55 MB for QuickJS inside Node. The heavy 300-stop plan also finished in a Node thread limited to 8 MB of heap.
- **QuickJS is 22 to 39 times slower** at 300 stops (16 to 31 times by CPU time). With the solver's own clock left on, it stops early and its heavy plans need 13 to 27 percent more driving.
- **workerd** (Cloudflare's runtime, run locally, version 2026-08-01) refuses `eval`, `new Function` and compiling WebAssembly from bytes. It runs code from a string through the Worker Loader binding, in a new isolate. With `globalOutbound: null`, `fetch` inside that code is refused. Starting the isolate, sending 1.3 MB in and reading the answer took 10 to 27 ms more than the solve.
- **QuickJS limits work.** A memory limit and a time limit each ended the run cleanly, and the Node process went on.
- **Deno without permissions** refused files, environment variables, the network and starting a process. It adds 30 to 210 ms to start.
- **How the search ends.** By a count of work and by itself when nothing improves. The clock is only a backstop, and the random numbers have a fixed seed, so a runtime that is fast enough gives the same answer every time.
- **Pause and continue.** Not possible today: all search state is in local variables. The main loops run in rounds, so the solver could return its state (a few KB at 300 stops) and go on from it. At native speed there is no need: a plan takes under 2 seconds.
- **Input size.** A full travel-time table for 300 stops is 1.3 MB of JSON.

Not measured: any provider's real limits, a machine at rest, more than 300 stops, several runs at once, and whether any sandbox holds against hostile code. Local workerd accepted `limits: { cpuMs: 10 }` and did not enforce it, so these runs show speed only.

The scripts, the bundle and the raw results are kept with the chat that measured them, not in this repository.

## Providers' limits and prices

Read in the providers' own documentation on 2 January 2027. Prices are list prices in US dollars.

| Place | Isolation | CPU | Memory | Runs code held as data | Needs | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Cloudflare Dynamic Workers (Worker Loader) | A V8 isolate for each loaded Worker, plus a process sandbox | 30 s by default, 5 minutes at most; lower for one run with `cpuMs` | 128 MB per isolate | Yes, from a string | Workers Paid ($5 a month) and one deployed Worker. Open beta since 24 March 2026; no later status found | [limits](https://developers.cloudflare.com/workers/platform/limits/), [API](https://developers.cloudflare.com/dynamic-workers/api-reference/), [pricing](https://developers.cloudflare.com/dynamic-workers/pricing/) |
| Cloudflare Workers for Platforms | The same isolates, one uploaded script for each saved program | The same | 128 MB | Only after an upload for each saved version | $25 a month | [pricing](https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/reference/pricing/) |
| A plain Cloudflare Worker | | | | No: `eval` and `new Function` are blocked | | [web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/) |
| Vercel Sandbox | A microVM with its own kernel | No CPU cap found; a session lasts 5 minutes by default, 45 minutes at most on Hobby, 24 hours on Pro | 2 GB for each vCPU | Yes | An SDK call from a Function. Generally available since 30 January 2026. Its network is open unless `deny-all` is set | [overview](https://vercel.com/docs/sandbox), [pricing](https://vercel.com/docs/sandbox/pricing) |
| QuickJS as WebAssembly inside a Vercel Function | WebAssembly memory inside the server process | Set by the host, up to the Function limit (300 s on Hobby) | Set by the host | Yes | An npm package. `quickjs-emscripten` 0.32.0 says it "has not been audited" | [repository](https://github.com/justjake/quickjs-emscripten) |
| `isolated-vm` inside a Vercel Function | A V8 isolate inside the server process | A timeout per call | Set in MB | Yes | A native addon and a Node start flag; not confirmed on Vercel. In maintenance mode | [repository](https://github.com/laverdet/isolated-vm) |
| `node:vm`, a worker thread | None | | | | Node's documentation: "The node:vm module is not a security mechanism" | [node:vm](https://nodejs.org/docs/latest-v24.x/api/vm.html) |
| The browser | A sandboxed frame with an opaque origin, and a Worker inside it | None built in; the page ends the Worker with `terminate()` | No cap for one Worker | Yes | A small page of its own with a policy that allows no connection | [iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe), [terminate](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate) |

Facts that shape the design:

- **A deployed Worker's clock stands still while it calculates.** `Date.now()` moves only after input or output ([performance](https://developers.cloudflare.com/workers/runtime-apis/performance/)). Saved code cannot time itself there; the platform ends it at its CPU limit.
- **No host can stop a running loop and continue it later at the same instruction.** Code that needs longer than one call must hand back its state.
- **A loaded Worker inherits its parent's network unless `globalOutbound: null` is set.** The safe setting must be written and tested.
- **Cost does not decide.** 60 seconds of CPU cost $0.0012 on Workers, about $0.0025 in a Vercel Function and about $0.0028 in Vercel Sandbox (calculated from list prices, Washington region, after included amounts). One heavy 300-stop plan is about 1.5 CPU-seconds.
- **A Vercel Function accepts a 4.5 MB request body.** A Worker accepts 100 MB or more.

Not confirmed: whether Dynamic Workers are generally available; whether each loaded Worker has its own 128 MB; a measured start time for Vercel Sandbox; whether worker threads and native addons are officially supported on Vercel Functions.

## Questions the design must settle

1. Where saved code runs on the server, and in the browser.
2. How it is kept away from the server's memory, environment and network.
3. How it reaches data, outside addresses and keys, if at all.
4. Which limits a run has, and what happens to today's counts.
5. How a run that needs longer than one host call goes on.
6. How an author edits the code and sees its errors.
7. What leaves the server code once Routes runs on a saved solver.
