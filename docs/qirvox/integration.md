# Reaching Qirvox from uloggd: Node-API, a service, or both

uloggd is Next.js on Node; Qirvox is Rust. Three ways to connect them were
built and measured, over the same `qirvox-core` engine, which knows neither:

```
qirvox-core (Rust)
  ├── qirvox/node    Node-API adapter (napi-rs)       option A
  └── qirvox/server  HTTP adapter (loopback)          option B
                     both, chosen per deployment      option C
```

## What was measured

`npm run qirvox:benchmark:integration`, the 52 corpus queries, 100 rounds.
The full table is in [benchmarks.md](benchmarks.md#integration-reaching-qirvox-from-node);
in the final run, on a machine under load (see the conditions there):

- A, Node-API sync: p50 0.93 ms, p99 6.15 ms;
  the index added 84 MB to the Node process.
- A', Node-API on the thread pool: p50 1.31 ms,
  2,524 q/s with 16 in flight.
- B, HTTP keep-alive to a separate process: p50 1.45 ms,
  2,003 q/s with 16 in flight, 138 MB for the
  server process.

In a quieter earlier run the same three measured 0.57, 0.63 and 0.72 ms p50,
with 4,800 and 8,259 q/s for A' and B. The latency order (A, then A', then
B) held in both runs; the throughput order flipped (B ahead in the quiet
run, A' in the loaded one), so throughput does not separate the two here.
The absolute numbers moved with the machine's load.

Both adapters returned the same ids for every query.

One trap found on the way: Node's `fetch` (undici) took about 15 ms per
call against the same loopback server on Windows, the scheduler's tick,
while `node:http` with keep-alive and Nagle off took about 1 ms. A client
for option B must use a pooled `http.Agent` with `setNoDelay`, not `fetch`.

## Reading it

- **Cost of a call.** Node-API adds tenths of a millisecond over the core
  (argument conversion and the result objects). HTTP on loopback adds about
  the same again. Neither is large next to the search itself, so latency
  does not decide between them.
- **Event loop.** A synchronous call holds the event loop for the whole
  search: well under a millisecond typically, a few milliseconds at worst.
  `searchAsync` moves it to libuv's pool (four threads by default) at a
  small latency cost and multiplies throughput.
- **Memory.** In process, every Node process that searches holds its own
  index. uloggd runs a Node cluster of 3 workers (`square-deploy/server.js`,
  `WEB_CONCURRENCY`), so option A costs three copies; option B costs one,
  in its own process.
- **Updates.** In process, an update must reach each worker's copy (each
  subscribes, or reloads the snapshot). A service is the single writer.
- **Safety.** The core has no `unsafe` code. In napi-rs, turning a Rust panic
  into a JavaScript exception is opt-in (`#[napi(catch_unwind)]`); without it
  a panic aborts the process. Every export of `qirvox/node` opts in, and the
  thread-pool search catches its own. Memory corruption or an abort would
  still take a worker down (the cluster primary restarts it); a separate
  process fails alone.
- **Next.js.** The module must be listed in `serverExternalPackages` and its
  `.node` file traced into the standalone output
  (`outputFileTracingIncludes`), exactly as `@node-rs/argon2` (also napi-rs)
  already is. Node runtime only, not Edge.
- **Square Cloud.** The deploy is built on GitHub Actions `ubuntu-latest` and
  runs `node server.js`. Option A needs the linux-x64-gnu build of the
  module in the deploy tree: a CI step with the Rust toolchain (which that
  runner already has) before `package:square`. Option B additionally needs
  `server.js` to start, supervise and health-check the binary.

## Choice for phase one: A, Node-API, synchronous search (in production: see production.md)

For games alone, A is the least to operate: no new process, port or
supervision, a deployment path the app already uses for argon2, and the
lowest latency. The cost is memory (one index per worker) and updates per
worker, both acceptable for a catalogue that changes in batches from the
IGDB sync: each worker opens the latest snapshot and reopens it when a new
one is published.

## When to move to C (one Qirvox process, workers over loopback)

- when user-generated documents (users, lists, reviews) arrive and need
  frequent incremental updates from one writer; or
- when the index outgrows one copy per worker in the memory plan.

The server adapter is already there and measured; the core does not change.
