import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

/**
 * The shared client's commands for bytes: a share image is a JPEG, and read
 * as a string it would come back damaged by UTF-8. Also the lease (SET NX
 * PX) and scripts, on the same connection and deadlines as the rest.
 */
test("bytes, leases and scripts reach Redis and come back unchanged", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/unit/fixtures/shared-redis-bytes-probe.mts",
    ],
    { encoding: "utf8", timeout: 30_000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout.trim().split("\n").at(-1)!);
  // Every byte value, invalid UTF-8 included, survives the round trip.
  assert.equal(seen.roundTrip, true);
  assert.equal(seen.backIsBuffer, true);
  assert.equal(seen.missing, null);
  // The connection's string replies are untouched by the byte mapping.
  assert.equal(seen.text, "olá");
  // Expiry in whole seconds, rounded up.
  assert.deepEqual(seen.setBytes, ["EX", "60"]);
  // The lease: created once, refused while held, in milliseconds.
  assert.deepEqual(seen.lease, { first: true, second: false, held: "token-a" });
  assert.ok(seen.leaseArgs.includes("NX"), seen.leaseArgs.join(" "));
  const px = seen.leaseArgs.indexOf("PX");
  assert.equal(seen.leaseArgs[px + 1], "1501");
  // A script gets its keys and its arguments, bytes included.
  assert.equal(seen.answer, 7);
  assert.deepEqual(seen.evalKeys, ["2", "k1", "k2"]);
  assert.equal(seen.evalBytes, true);
});
