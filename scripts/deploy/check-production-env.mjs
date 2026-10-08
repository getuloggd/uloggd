/**
 * npm run check:production-env
 *
 * The build-time half of the production configuration
 * (production-env.mjs), checked in the environment that runs `next build`:
 * the NEXT_PUBLIC_* values are inlined into the one artifact every replica
 * receives, so they must be right here. Prints names and verdicts, never
 * values. The runtime half lives in each replica's Square Cloud environment
 * and is checked by `node scripts/deploy/replicas.mjs env-check`.
 */
import { PRODUCTION_ENV } from "./production-env.mjs";

const problems = [];
for (const spec of PRODUCTION_ENV.filter((v) => v.phase === "build")) {
  const value = process.env[spec.name];
  if (!value?.trim()) {
    if (spec.required)
      problems.push(`${spec.name}: missing (required at build)`);
    else console.log(`${spec.name} = not set (optional)`);
    continue;
  }
  if (spec.format && !spec.format(value)) {
    problems.push(`${spec.name}: not in the expected format`);
    continue;
  }
  console.log(`${spec.name} = configured`);
}
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
if (/localhost|127\.0\.0\.1|\.vercel\.app/.test(site))
  problems.push("NEXT_PUBLIC_SITE_URL: points at a development origin");
if (process.env.ULOGGD_E2E)
  problems.push("ULOGGD_E2E is set: the test harness must never ship");
if (problems.length) {
  for (const problem of problems) console.error(`::error::${problem}`);
  process.exit(1);
}
console.log("build configuration complete");
