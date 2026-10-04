import test from "node:test";
import assert from "node:assert/strict";
import { maintenanceBlocked } from "@/server/runtime/maintenance";
test("candidate maintenance fails closed without an exact operations secret", () => {
  const secret = "fixture-operations-secret-" + "x".repeat(40);
  const env = { ULOGGD_MAINTENANCE: "1", ULOGGD_MAINTENANCE_SECRET: secret };
  assert.equal(maintenanceBlocked(new Headers(), {}), false);
  assert.equal(maintenanceBlocked(new Headers(), env), true);
  assert.equal(
    maintenanceBlocked(
      new Headers({ "x-uloggd-maintenance": secret + "x" }),
      env,
    ),
    true,
  );
  assert.equal(
    maintenanceBlocked(new Headers({ "x-uloggd-maintenance": "wrong" }), env),
    true,
  );
  assert.equal(
    maintenanceBlocked(new Headers({ "x-uloggd-maintenance": secret }), env),
    false,
  );
  assert.equal(
    maintenanceBlocked(new Headers({ "x-uloggd-maintenance": secret }), {
      ...env,
      ULOGGD_MAINTENANCE_SECRET: "",
    }),
    true,
  );
});
