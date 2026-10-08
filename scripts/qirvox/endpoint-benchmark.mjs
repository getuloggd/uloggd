/**
 * node scripts/qirvox/endpoint-benchmark.mjs <label> [base=http://localhost:3100]
 *
 * The whole request, as a browser makes it, for every corpus query once:
 * /api/igdb/search (the global search) and /api/v1/games (a catalogue page).
 * Each query is asked once per endpoint, so the application's 60-second
 * result cache is never hit and every number is the uncached path. Run it
 * against a server started with SEARCH_ENGINE=qirvox and then =postgres.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Agent, get } from "node:http";

const [label, base = "http://localhost:3100"] = process.argv.slice(2);
if (!label) throw new Error("usage: endpoint-benchmark.mjs <label> [base]");
const queries = JSON.parse(
  readFileSync(".migration-artifacts/qirvox/queries.json", "utf8"),
);
const agent = new Agent({ keepAlive: true, maxSockets: 1 });

const fetchTime = (path) =>
  new Promise((resolve, reject) => {
    const started = performance.now();
    const request = get(`${base}${path}`, { agent }, (response) => {
      response.resume();
      response.on("end", () =>
        resolve({
          ms: performance.now() - started,
          status: response.statusCode,
        }),
      );
    });
    request.setNoDelay(true);
    request.on("error", reject);
  });

const summary = (times) => {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (p) =>
    +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(
      1,
    );
  return {
    samples: sorted.length,
    p50_ms: at(0.5),
    p95_ms: at(0.95),
    p99_ms: at(0.99),
  };
};

// A different query warms the server's code paths without warming the cache.
await fetchTime("/api/igdb/search?q=warm%20up%20query");
await fetchTime("/api/v1/games?q=warm%20up%20query");
const result = { label };
for (const [name, path] of [
  ["search", (q) => `/api/igdb/search?q=${encodeURIComponent(q)}`],
  ["catalogue page", (q) => `/api/v1/games?q=${encodeURIComponent(q)}`],
]) {
  const times = [];
  const failed = [];
  for (const q of queries) {
    const { ms, status } = await fetchTime(path(q));
    if (status === 200) times.push(ms);
    else failed.push(`${q}: HTTP ${status}`);
  }
  result[name] = { ...summary(times), failed };
}
console.log(JSON.stringify(result));
writeFileSync(
  `.migration-artifacts/qirvox/endpoint-${label}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  JSON.stringify(result, null, 2),
);
agent.destroy();
