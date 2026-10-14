import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ArcadeSDK } from "@arcade-sdk/client.ts";
import { ArcadeSDKError } from "@arcade-sdk/errors.ts";
import { ArcadeSDKMock } from "@arcade-sdk/mock.ts";
import {
  ArcadeTokenError,
  verifyIdentityToken,
} from "@arcade-sdk/server/index.ts";

/**
 * The mock developers build against offline (`npm run dev` in the template).
 * It must behave like the player where a game can tell the difference
 * (scopes, argument checks, closing), or games that work in development
 * break on uloggd. Its tokens verify only where a server opted in.
 */

// The type test: the mock is the client's interface, command for command.
// `npm run typecheck` fails here if either side changes alone.
const asClient = (mock: ArcadeSDKMock): ArcadeSDK => mock;
type Keys<T> = keyof T & string;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameCommands: Same<
  Keys<ArcadeSDKMock["commands"]>,
  Keys<ArcadeSDK["commands"]>
> = true;
void asClient;
void sameCommands;

const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const NONCE = "server-nonce-0123456789";

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ArcadeSDKError || error instanceof ArcadeTokenError)
      return error.code;
    throw error;
  }
  assert.fail("resolved");
}

function withLocation(t: TestContext, search: string) {
  const scope = globalThis as Record<string, unknown>;
  scope.location = { search };
  t.after(() => delete scope.location);
}

test("ready() gives a context for the app, and every phase 1 command is supported", async () => {
  const mock = new ArcadeSDKMock({ appId: APP, locale: "es" });
  const ready = await mock.ready();
  assert.equal(ready.protocol, 1);
  assert.equal(ready.context.appId, APP);
  assert.equal(ready.context.locale, "es");
  assert.equal(mock.context, ready.context);
  for (const command of [
    "authorize",
    "getPlayer",
    "getIdentityToken",
    "getGame",
    "requestFullscreen",
  ])
    assert.equal(mock.supports(command), true, command);
});

test("like the player, the player's identity needs authorize first", async () => {
  const mock = new ArcadeSDKMock({ appId: APP });
  const grants: string[][] = [];
  mock.subscribe("GRANT_UPDATE", (data) => grants.push(data.scopes));
  assert.equal(await rejection(mock.commands.getPlayer()), "missing_scope");
  assert.equal(
    await rejection(mock.commands.getIdentityToken({ nonce: NONCE })),
    "missing_scope",
  );
  assert.deepEqual(await mock.commands.authorize({ scopes: ["identify"] }), {
    scopes: ["identify"],
  });
  assert.deepEqual(grants, [["identify"]]);
  const player = await mock.commands.getPlayer();
  assert.equal(player.nickname, "Mock Player 1");
  assert.equal(
    await rejection(mock.commands.getIdentityToken({ nonce: "short" })),
    "invalid_args",
  );
});

test("mock tokens verify only with allowMock, and are bound to the nonce", async () => {
  const mock = new ArcadeSDKMock({ appId: APP, scopes: ["identify"] });
  const { token, expiresAt } = await mock.commands.getIdentityToken({
    nonce: NONCE,
  });
  assert.ok(Date.parse(expiresAt) > Date.now());
  assert.equal(
    await rejection(verifyIdentityToken(token, { appId: APP, nonce: NONCE })),
    "mock_refused",
  );
  const verified = await verifyIdentityToken(token, {
    appId: APP,
    nonce: NONCE,
    allowMock: true,
  });
  const player = await mock.commands.getPlayer();
  assert.equal(verified.subject, player.id);
  assert.equal(verified.nickname, player.nickname);
  assert.deepEqual(verified.scopes, ["identify"]);
  assert.equal(
    await rejection(
      verifyIdentityToken(token, {
        appId: APP,
        nonce: "another-nonce-0123456789",
        allowMock: true,
      }),
    ),
    "nonce_mismatch",
  );
  const [header, payload, signature] = token.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  const forged = `${header}.${Buffer.from(JSON.stringify({ ...claims, sub: "someone-else" })).toString("base64url")}.${signature}`;
  assert.equal(
    await rejection(
      verifyIdentityToken(forged, {
        appId: APP,
        nonce: NONCE,
        allowMock: true,
      }),
    ),
    "bad_signature",
  );
});

test("?mock_player=2 gives a second player, for several tabs", async (t) => {
  withLocation(t, "?mock_player=2");
  const second = new ArcadeSDKMock({ appId: APP, scopes: ["identify"] });
  const first = new ArcadeSDKMock({
    appId: APP,
    scopes: ["identify"],
    player: { id: "00000000-0000-4000-8000-000000000001" },
  });
  const [a, b] = [
    await second.commands.getPlayer(),
    await first.commands.getPlayer(),
  ];
  assert.equal(a.nickname, "Mock Player 2");
  assert.notEqual(a.id, b.id);
});

test("overrideCommand, setPlayer and emit simulate the host", async () => {
  const mock = new ArcadeSDKMock({ appId: APP, scopes: ["identify"] });
  mock.overrideCommand("requestFullscreen", () => {
    throw new ArcadeSDKError("requires_gesture", "tap first");
  });
  assert.equal(
    await rejection(mock.commands.requestFullscreen()),
    "requires_gesture",
  );
  mock.overrideCommand("getGame", () => ({
    appId: APP,
    slug: null,
    name: "Untitled",
  }));
  assert.deepEqual(await mock.commands.getGame(), {
    appId: APP,
    slug: null,
    name: "Untitled",
  });

  mock.setPlayer({ nickname: "Renamed" });
  assert.equal((await mock.commands.getPlayer()).nickname, "Renamed");

  const closing: unknown[] = [];
  const off = mock.subscribe("CLOSING", (data) => closing.push(data));
  mock.emit("CLOSING", { reason: "hidden", deadlineMs: 1000 });
  off();
  mock.emit("CLOSING", { reason: "user", deadlineMs: 1000 });
  assert.deepEqual(closing, [{ reason: "hidden", deadlineMs: 1000 }]);

  const errors: string[] = [];
  mock.overrideCommand("subscribe", () => {
    throw new ArcadeSDKError("invalid_args", "refused");
  });
  mock.subscribe(
    "LOCALE_UPDATE",
    () => undefined,
    (error) => errors.push(error.code),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(errors, ["invalid_args"]);
});

test("closing takes only the game's codes, and ends every command", async () => {
  const mock = new ArcadeSDKMock({ appId: APP });
  assert.throws(() => mock.close({ code: 4010 }));
  mock.close({ code: 1000 });
  assert.equal(await rejection(mock.commands.getGame()), "closed");
  assert.equal(await rejection(mock.ready()), "closed");
});
