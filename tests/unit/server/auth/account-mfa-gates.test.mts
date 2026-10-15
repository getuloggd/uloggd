import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The account routes that hand over or erase everything at once turn away a
 * session that still owes its second factor before they touch the database.
 * The proxy sends only pages to the code step, never /api, so a password
 * alone (or a provider account without the authenticator) would otherwise
 * reach them. The export used to answer such a session with the whole
 * account, development URLs included.
 */
const ROUTES = [
  ["src/app/api/v1/account/export/route.ts", "export_account_data"],
  ["src/app/api/v1/account/data/route.ts", "erase_account_data"],
] as const;

for (const [file, call] of ROUTES)
  test(`${file} asks for the second factor before ${call}`, async () => {
    const source = await readFile(path.join(process.cwd(), file), "utf8");
    const gate = source.indexOf("mfaChallengeRequired(");
    const query = source.indexOf(call);
    assert.ok(gate > 0, "no second-factor check");
    assert.ok(query > gate, "the database is reached before the check");
    assert.match(source.slice(gate, query), /reason: "mfa_required"/);
  });
