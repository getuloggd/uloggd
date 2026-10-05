import { loadTestEnvironment } from "./load-test-environment";

/**
 * Preloaded by `npm run test:db` (`--import`) so the check runs in every test
 * process before a test file loads, and a new test file cannot forget it.
 * A refusal ends the process before a single connection is opened.
 */
try {
  loadTestEnvironment({ requireFlag: true });
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
