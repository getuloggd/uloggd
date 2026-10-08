/**
 * node scripts/qirvox/compare-binaries.mjs <before> <after> [rounds=4]
 *
 * Two builds of the qirvox CLI measured against each other on the same
 * index and queries, alternating before/after in every round so that drift
 * in the machine's load hits both the same. Each round runs `qirvox latency`
 * (200 runs per query); the report keeps, per query, the median of the
 * rounds' p50s, and overall the median of each round's p50/p95/p99.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const [before, after, roundsArg] = process.argv.slice(2);
if (!before || !after)
  throw new Error("usage: compare-binaries.mjs <before> <after> [rounds]");
const rounds = Number(roundsArg ?? 4);
const INDEX = ".qirvox/games.qvx";
const QUERIES = ".migration-artifacts/qirvox/queries.json";

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const run = (binary) =>
  JSON.parse(
    execFileSync(binary, ["latency", INDEX, QUERIES, "--runs", "200"], {
      maxBuffer: 1 << 26,
    }).toString(),
  );

const results = { before: [], after: [] };
for (let round = 0; round < rounds; round++) {
  const order = round % 2 ? ["after", "before"] : ["before", "after"];
  for (const which of order) {
    results[which].push(run(which === "before" ? before : after));
    process.stderr.write(`round ${round + 1} ${which}\n`);
  }
}

const summary = (runs) => ({
  p50_ms: median(runs.map((r) => r.p50_ms)),
  p95_ms: median(runs.map((r) => r.p95_ms)),
  p99_ms: median(runs.map((r) => r.p99_ms)),
  throughput_qps: median(runs.map((r) => r.throughput_qps)),
});
const perQuery = results.before[0].per_query.map((q, i) => {
  const pick = (which, key) =>
    median(results[which].map((r) => r.per_query[i][key]));
  return {
    query: q.query,
    before_p50_ms: pick("before", "p50_ms"),
    after_p50_ms: pick("after", "p50_ms"),
    before_candidates: results.before[0].per_query[i].candidates,
    after_candidates: results.after[0].per_query[i].candidates,
    before_scored: results.before[0].per_query[i].scored,
    after_scored: results.after[0].per_query[i].scored,
    before_retrieval_ms: pick("before", "retrieval_p50_ms"),
    after_retrieval_ms: pick("after", "retrieval_p50_ms"),
    before_ranking_ms: pick("before", "ranking_p50_ms"),
    after_ranking_ms: pick("after", "ranking_p50_ms"),
  };
});
const report = {
  rounds,
  before: summary(results.before),
  after: summary(results.after),
  per_query: perQuery,
};
const out = `.migration-artifacts/qirvox/compare-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    { rounds, before: report.before, after: report.after, out },
    null,
    2,
  ),
);
