import { defineConfig, devices } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
import {
  arcadeE2EEnvironment,
  loadTestEnvironment,
} from "./scripts/testing/load-test-environment";

/**
 * Serve the site the way it is served in production rather than from the
 * development server. Always on in CI; locally it is `npm run test:e2e:built`.
 */
const built = Boolean(process.env.CI || process.env.ULOGGD_E2E_BUILT);
// The test runner needs the same environment as its server. Otherwise signed-in
// specs silently skip even though Next loaded the credentials from .env.local.
// The guard loads `.env.test.local` and `.env.local` first and refuses any
// connection that could be production, before a fixture connects or the
// server below starts with this environment (and ULOGGD_E2E=1).
loadTestEnvironment();
// Arcade's throwaway signing key and dispatch secret, the fixture origins and
// the short heartbeat (arcade.md 9.7), set here so the server below and every
// worker share them. A server started by `npm run e2e:serve` left its
// dispatch secret where this reads it. The workers need the secret because
// no E2E server runs the Arcade worker: a spec that waits for a data event
// delivers it itself (`deliverDataEvents` in tests/e2e/fixtures/arcade.ts).
Object.assign(
  process.env,
  arcadeE2EEnvironment(process.env, { share: "read" }),
);
loadEnvConfig(process.cwd(), !built);

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results/playwright",
  // Only the visual review (tests/e2e/visual-regression.spec.ts) takes
  // screenshots to compare; they stay on the machine that took them.
  snapshotPathTemplate: "{testDir}/../../.visual/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  /*
   * Which server the suite is talking to, which is the only thing the numbers
   * below depend on.
   *
   * A built server answers from a compiled bundle. A `next dev` server
   * compiles each route the first time somebody asks for it, which costs
   * fifteen to twenty seconds on a cold cache, and every `npm run build`
   * empties that cache again. So against dev, the first test to touch a route
   * spent most of its budget on the compiler and failed on whatever it was
   * actually checking, then passed on a second run: a suite that is only
   * honest when it is warm.
   *
   * CI always builds. Locally `npm run test:e2e:built` does the same, and is
   * the way to get an answer worth trusting from one run.
   */
  timeout: built ? 30_000 : 90_000,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    // localhost, not 127.0.0.1, though they are the same machine. `next dev`
    // treats the two as different origins and refuses to serve /_next/* to the
    // one it was not started on, so the client chunks never arrived and nothing
    // on the page hydrated: every test that clicked something failed, and the
    // ones that only read the server's HTML passed, which made it look like a
    // handful of unrelated components were broken.
    baseURL: "http://localhost:3100",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 5"] },
    },
  ],
  webServer: [
    {
      command: built
        ? "npm run build -- --webpack && npm run start -- -p 3100"
        : "npm run dev -- --webpack -p 3100",
      url: "http://localhost:3100/pt-BR/search",
      /*
       * A built run never reuses a server it did not start. A dev server left
       * over from a previous run would answer, and it would answer from source
       * that may no longer be what is on disk, which is the one thing a built
       * run exists to rule out.
       */
      reuseExistingServer: !built,
      timeout: 420_000,
      env: {
        ...process.env,
        ULOGGD_E2E: "1",
        BETTER_AUTH_URL: "http://localhost:3100",
      },
    },
    {
      // The Arcade specs' outside origins: the developer's game on 3201, the
      // attacker on 3202 and the development URL's game on 3203
      // (scripts/testing/arcade-fixture-server.ts). Small and loopback only,
      // and every spec sets the state it reads, so a running one is reused;
      // one started before 3203 existed must be stopped first, since only
      // 3201 is probed here.
      command: "node --import tsx scripts/testing/arcade-fixture-server.ts",
      url: "http://127.0.0.1:3201/__health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
