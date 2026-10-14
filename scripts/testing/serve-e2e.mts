import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import net from "node:net";
import {
  arcadeE2EEnvironment,
  forgetArcadeE2EShare,
  loadTestEnvironment,
} from "./load-test-environment";

/**
 * Serves the last production build on port 3100 in browser-test mode, so
 * Playwright specs run against compiled pages without rebuilding for every
 * invocation (`npm run test:e2e:built` builds each time it starts).
 *
 *   npm run build            # once, after a source change
 *   npm run e2e:serve        # leave running
 *   npx playwright test tests/e2e/<spec>.spec.ts --project=desktop-chromium
 *
 * Playwright's non-built mode reuses a server already on 3100, which is this
 * one. Three things a hand-started server used to get wrong, done here:
 * the test environment goes through the production guard first (so the
 * server can only reach the local test databases), `ULOGGD_E2E=1` turns on
 * the deterministic catalogue fixtures, and the standalone tree gets the
 * static assets and `public/` that `next build` leaves outside it.
 *
 * A built server rather than `next dev`: a dev server compiles each route on
 * its first request, which turns a browser test's timings into compile times.
 */
try {
  loadTestEnvironment({ requireFlag: true });
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

if (!existsSync(".next/standalone/server.js")) {
  console.error("No build to serve: run `npm run build` first.");
  process.exit(1);
}

// "localhost" may be served on IPv4 or IPv6 (Next binds ::1 on Windows), so
// a listener on either one counts.
function listening(host: string) {
  return new Promise<boolean>((resolve) => {
    const socket = net.connect({ host, port: 3100 });
    socket.setTimeout(500, () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}
const busy = (await Promise.all(["127.0.0.1", "::1"].map(listening))).some(
  Boolean,
);
if (busy) {
  console.error(
    "Port 3100 is already in use. Reuse that server, or stop it first (local-test-stack skill, step 2).",
  );
  process.exit(1);
}

cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
cpSync("public", ".next/standalone/public", { recursive: true });

// Throwaway Arcade signing key and dispatch secret for this server only, plus
// the fixture origins and the short heartbeat. The secret is left in the
// system's temporary directory for a Playwright run in another terminal, and
// removed when this server stops; the key stays in this process tree.
Object.assign(
  process.env,
  arcadeE2EEnvironment(process.env, { share: "write" }),
);
process.on("exit", () => forgetArcadeE2EShare());

const child = spawn(process.execPath, [".next/standalone/server.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    ULOGGD_E2E: "1",
    PORT: "3100",
    HOSTNAME: "localhost",
    BETTER_AUTH_URL: "http://localhost:3100",
  },
});
const stop = () => child.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
