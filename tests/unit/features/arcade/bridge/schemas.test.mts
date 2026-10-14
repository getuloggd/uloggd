import assert from "node:assert/strict";
import test from "node:test";
import { checkArgs, COMMAND_NAMES } from "@arcade-sdk/protocol.ts";
import {
  commandSchemas,
  parseCommandArgs,
} from "@/features/arcade/bridge/schemas.ts";

/**
 * The host parses every command again with zod, against the SDK's own types
 * (`satisfies z.ZodType<CommandArgs[K]>`). These prove the two sides list
 * the same commands and agree on what each accepts, so a command added to
 * the SDK without a host schema, or the reverse, fails here.
 */

test("the host has a schema for exactly the SDK's commands", () => {
  assert.deepEqual(
    Object.keys(commandSchemas).sort(),
    [...COMMAND_NAMES].sort(),
  );
});

test("the host's schemas and the SDK's own checks agree, argument by argument", () => {
  const samples: Record<string, unknown[]> = {
    subscribe: [
      { evt: "LAYOUT_UPDATE" },
      { evt: "READY" },
      { evt: "CLOSING", more: 1 },
      {},
    ],
    unsubscribe: [{ evt: "GRANT_UPDATE" }, { evt: "NOPE" }],
    authorize: [
      { scopes: ["identify"] },
      { scopes: [] },
      { scopes: ["identify", "identify"] },
      { scopes: ["profile"] },
      { scopes: "identify" },
    ],
    getPlayer: [{}, { id: "x" }],
    getIdentityToken: [
      { nonce: "A".repeat(16) },
      { nonce: "A".repeat(15) },
      { nonce: "A".repeat(128) },
      { nonce: "A".repeat(129) },
      { nonce: "with spaces in it ok" },
      {},
    ],
    getGame: [{}, { slug: "x" }],
    requestFullscreen: [{}, { element: "#game" }],
    exitFullscreen: [{}, { now: true }],
    close: [
      { code: 1000 },
      { code: 4500 },
      { code: 4599, message: "bye" },
      { code: 4003 },
      { code: 4600 },
      { code: 4500.5 },
      { code: 1000, message: "x".repeat(201) },
      { code: 1000, extra: true },
    ],
  };
  for (const cmd of COMMAND_NAMES) {
    assert.ok(samples[cmd], `samples for ${cmd}`);
    for (const args of [...samples[cmd], null, [], "{}"]) {
      const sdk = checkArgs(cmd, args) === null;
      const host = commandSchemas[cmd].safeParse(args).success;
      assert.equal(
        host,
        sdk,
        `${cmd} ${JSON.stringify(args)}: host ${host}, SDK ${sdk}`,
      );
    }
  }
});

test("parseCommandArgs returns the parsed arguments and throws on anything else", () => {
  assert.deepEqual(parseCommandArgs("authorize", { scopes: ["identify"] }), {
    scopes: ["identify"],
  });
  assert.throws(() =>
    parseCommandArgs("authorize", { scopes: ["identify"], extra: 1 }),
  );
});
