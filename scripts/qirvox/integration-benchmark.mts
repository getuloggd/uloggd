/**
 * npm run qirvox:benchmark:integration
 *
 * What it costs Node to reach Qirvox, three ways, on the corpus queries:
 *
 *   A  in process, Node-API, synchronous (qirvox/node)
 *   A' in process, Node-API, on libuv's thread pool (searchAsync)
 *   B  a separate process over HTTP on loopback, keep-alive (qirvox-server,
 *      node:http client)
 *
 * Per-call p50/p95/p99 run sequentially, then throughput with 16 calls in
 * flight, and the memory each way costs. Needs .qirvox/games.qvx and the
 * native build (`npm run qirvox:build`). Writes to .migration-artifacts/qirvox/.
 */
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { Agent, get } from "node:http";

// A native module cannot be imported; createRequire loads it from ESM.
const loadNative = createRequire(import.meta.url);
const INDEX = ".qirvox/games.qvx";
const RUNS = Number(
  process.argv.find((v) => v.startsWith("--runs="))?.split("=")[1] ?? 100,
);
const queries: string[] = JSON.parse(
  await readFile(".migration-artifacts/qirvox/queries.json", "utf8"),
);

const mb = (bytes: number) => +(bytes / 1048576).toFixed(1);
const pct = (sorted: number[], p: number) =>
  +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(
    4,
  );
function summary(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  return {
    p50_ms: pct(sorted, 0.5),
    p95_ms: pct(sorted, 0.95),
    p99_ms: pct(sorted, 0.99),
    max_ms: +sorted.at(-1)!.toFixed(3),
  };
}

async function sequential(call: (q: string) => unknown | Promise<unknown>) {
  for (const q of queries) await call(q); // warm
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++)
    for (const q of queries) {
      const started = performance.now();
      await call(q);
      times.push(performance.now() - started);
    }
  return summary(times);
}

async function concurrent(
  call: (q: string) => Promise<unknown>,
  inFlight = 16,
  total = 20_000,
) {
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: inFlight }, async () => {
      while (next < total) {
        const q = queries[next++ % queries.length];
        await call(q);
      }
    }),
  );
  return +(total / ((performance.now() - started) / 1000)).toFixed(0);
}

function processRssMb(pid: number) {
  if (process.platform === "win32") {
    const out = execFileSync("powershell", [
      "-NoProfile",
      "-Command",
      `(Get-Process -Id ${pid}).WorkingSet64`,
    ]).toString();
    return mb(Number(out.trim()));
  }
  const status = execFileSync("cat", [`/proc/${pid}/status`]).toString();
  return +(Number(/VmRSS:\s+(\d+)/.exec(status)![1]) / 1024).toFixed(1);
}

global.gc?.();
const rssBefore = process.memoryUsage().rss;
const { Engine } = loadNative("../../qirvox/node");
const started = performance.now();
const engine = Engine.open(INDEX);
const openMs = +(performance.now() - started).toFixed(0);
const rssAfter = process.memoryUsage().rss;

// A: synchronous; the event loop waits for the whole call.
const nativeSync = await sequential((q) => engine.search(q, { limit: 12 }));
const nativeSyncThroughput = await concurrent(
  async (q) => engine.search(q, { limit: 12 }),
  1,
);

// A': thread pool.
const nativeAsync = await sequential((q) =>
  engine.searchAsync(q, { limit: 12 }),
);
const nativeAsyncThroughput = await concurrent((q) =>
  engine.searchAsync(q, { limit: 12 }),
);

// B: a separate process over HTTP.
const server = spawn(
  "qirvox/target/release/qirvox-server",
  [INDEX, "--port", "7711"],
  {
    stdio: ["ignore", "ignore", "pipe"],
  },
);
await new Promise<void>((resolve, reject) => {
  server.stderr.on(
    "data",
    (chunk) => String(chunk).includes("documents on") && resolve(),
  );
  server.on("exit", (code) => reject(new Error(`server exited ${code}`)));
});
// node:http with keep-alive and Nagle off. Not fetch: undici's fetch took
// ~15 ms per call on Windows loopback against the same server (the timer
// tick), which measures the client, not a separate process.
const agent = new Agent({ keepAlive: true, maxSockets: 16 });
const http = (q: string) =>
  new Promise<{ hits: { id: string }[] }>((resolve, reject) => {
    const request = get(
      {
        host: "127.0.0.1",
        port: 7711,
        path: `/search?q=${encodeURIComponent(q)}&limit=12`,
        agent,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (body += chunk));
        response.on("end", () => resolve(JSON.parse(body)));
      },
    );
    request.setNoDelay(true);
    request.on("error", reject);
  });
const httpSeq = await sequential(http);
const httpThroughput = await concurrent(http);
const serverRss = processRssMb(server.pid!);
// Spot check: both adapters answer the same.
const mismatch: string[] = [];
for (const q of queries) {
  const a = engine
    .search(q, { limit: 12 })
    .hits.map((h: { id: string }) => h.id)
    .join(",");
  const b = (await http(q)).hits.map((h: { id: string }) => h.id).join(",");
  if (a !== b) mismatch.push(q);
}
server.kill();
agent.destroy();

const report = {
  at: new Date().toISOString(),
  platform: `${process.platform}-${process.arch} node ${process.version}`,
  queries: queries.length,
  runs: RUNS,
  index_open_ms: openMs,
  node_rss_before_mb: mb(rssBefore),
  node_rss_after_open_mb: mb(rssAfter),
  node_rss_added_by_index_mb: mb(rssAfter - rssBefore),
  native_sync: { ...nativeSync, throughput_qps: nativeSyncThroughput },
  native_async: {
    ...nativeAsync,
    throughput_qps_16_in_flight: nativeAsyncThroughput,
  },
  http_keepalive: {
    ...httpSeq,
    throughput_qps_16_in_flight: httpThroughput,
    server_rss_mb: serverRss,
  },
  adapters_agree: mismatch.length === 0,
  mismatches: mismatch,
};
console.log(JSON.stringify(report, null, 2));
await writeFile(
  `.migration-artifacts/qirvox/integration-${report.at.replace(/[:.]/g, "-")}.json`,
  JSON.stringify(report, null, 2),
);
