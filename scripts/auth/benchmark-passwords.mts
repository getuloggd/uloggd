import {
  ARGON2_POLICY,
  hashPassword,
  verifyPassword,
} from "../../src/integrations/better-auth/password.ts";
import { mkdir, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
const iterations = Number(process.env.PASSWORD_BENCHMARK_ITERATIONS) || 12;
const times: number[] = [];
const verification: number[] = [];
for (let index = 0; index < iterations; index++) {
  const started = performance.now();
  const value = await hashPassword("BenchmarkOnly123!" + index);
  times.push(performance.now() - started);
  const checking = performance.now();
  if (
    !(await verifyPassword({
      hash: value,
      password: "BenchmarkOnly123!" + index,
    }))
  )
    throw new Error("Password benchmark verification failed");
  verification.push(performance.now() - checking);
}
const stats = (rows: number[]) => {
  const sorted = rows.toSorted((a, b) => a - b);
  return {
    p50: Math.round(sorted[Math.floor(sorted.length * 0.5)]),
    p95: Math.round(
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    ),
  };
};
const result = {
  runtime: process.version,
  platform: process.platform,
  cores: availableParallelism(),
  policy: ARGON2_POLICY,
  iterations,
  hashMs: stats(times),
  verifyMs: stats(verification),
  peakRssBytes: process.resourceUsage().maxRSS * 1024,
};
await mkdir(".migration-artifacts/infrastructure-media", { recursive: true });
await writeFile(
  ".migration-artifacts/infrastructure-media/password-benchmark.json",
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result));
