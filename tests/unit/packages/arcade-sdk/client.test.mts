import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
// Imported before any window exists: the client must be safe under server rendering.
import { ArcadeSDKError, createArcadeSDK } from "@arcade-sdk/client.ts";
import {
  checkArgs,
  createArcadeHost,
  type ReadyContext,
} from "@arcade-sdk/host.ts";
import { ArcadeSDKMock } from "@arcade-sdk/mock.ts";
import { SDK_VERSION } from "@arcade-sdk/version.ts";
import {
  endpoint,
  FakeEventTarget,
  FakeFrameWindow,
  settle,
} from "./fakes.mts";

/**
 * The game's side of the protocol, against Discord's guest code: every
 * command times out, every rejection is an ArcadeSDKError, a reply that
 * fails to parse rejects its own nonce, CLOSE and destroy() reject
 * everything pending, outgoing arguments are checked before they leave, and
 * subscriptions are reference-counted.
 */

const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const FRAME = "AbCdEfGhIjKlMnOpQrStUv";
const HOST = "https://uloggd.com";
const READY = {
  protocol: 1,
  commands: [
    "subscribe",
    "unsubscribe",
    "authorize",
    "getPlayer",
    "getIdentityToken",
    "getGame",
  ],
  context: {
    appId: APP,
    instanceId: "0b8f2c1e-6f3a-4d2b-9c8e-7a6b5c4d3e2f",
    mode: "live",
    locale: "pt-BR",
    platform: "mobile",
    layout: {
      width: 375,
      height: 600,
      fullscreen: false,
      safeArea: { top: 0, right: 0, bottom: 34, left: 0 },
    },
    game: { appId: APP, slug: "estrela", name: "Estrela" },
  },
};

type WindowOptions = {
  search?: string;
  hostname?: string;
  ancestor?: string;
  standalone?: boolean;
};

/** A game page: its window, its parent (uloggd's player) and its root style. */
function installWindow(t: TestContext, options: WindowOptions = {}) {
  const parent = new FakeFrameWindow();
  const style = new Map<string, string>();
  const win = Object.assign(new FakeEventTarget(), {
    location: {
      search:
        options.search ??
        `?frame_id=${FRAME}&instance_id=x&platform=mobile&locale=pt-BR&mode=live&protocol=1`,
      hostname: options.hostname ?? "game.example.com",
      ancestorOrigins: options.ancestor ? [options.ancestor] : undefined,
    },
    parent: parent as unknown,
  });
  if (options.standalone) win.parent = win;
  const scope = globalThis as Record<string, unknown>;
  scope.window = win;
  scope.document = {
    documentElement: {
      style: {
        setProperty: (name: string, value: string) => style.set(name, value),
      },
    },
  };
  t.after(() => {
    delete scope.window;
    delete scope.document;
  });
  return { win, parent, style };
}

type Body = { cmd: string; nonce: string; args: Record<string, unknown> };
type Handler = (args: Record<string, unknown>, body: Body) => unknown;
const SILENT = Symbol("no reply");
const FAIL = Symbol("error reply");
/** A handler result that makes the fake host answer with an ERROR. */
const fail = (code: string, message: string) => ({ [FAIL]: { code, message } });

/** uloggd's side of the port: answers subscriptions, and whatever `handlers` say. */
function fakeHost(port: MessagePort, handlers: Record<string, Handler> = {}) {
  const host = endpoint(port);
  port.onmessage = (event: MessageEvent) => {
    host.inbox.push(event.data);
    const [opcode, body] = event.data as [number, Body];
    if (opcode !== 1) return;
    const handler =
      handlers[body.cmd] ??
      (body.cmd === "subscribe" || body.cmd === "unsubscribe"
        ? () => ({ evt: body.args.evt })
        : undefined);
    if (!handler) return;
    const result = handler(body.args, body) as
      Record<symbol, unknown> | unknown[] | symbol;
    if (result === SILENT) return;
    if (Array.isArray(result)) port.postMessage(result);
    else if (result && typeof result === "object" && FAIL in result)
      port.postMessage([
        1,
        { cmd: body.cmd, nonce: body.nonce, evt: "ERROR", data: result[FAIL] },
      ]);
    else
      port.postMessage([1, { cmd: body.cmd, nonce: body.nonce, data: result }]);
  };
  return host;
}

/** Creates the SDK inside the fake player and completes the handshake. */
async function connected(
  t: TestContext,
  handlers: Record<string, Handler> = {},
  options: WindowOptions = {},
) {
  const env = installWindow(t, options);
  const sdk = createArcadeSDK({ appId: APP });
  t.after(() => sdk.destroy());
  const channel = new MessageChannel();
  env.win.dispatch("message", {
    source: env.parent,
    origin: HOST,
    data: [0, { v: 1, frameId: FRAME }],
    ports: [channel.port2],
  });
  const host = fakeHost(channel.port1, handlers);
  t.after(() => channel.port1.close());
  host.send([1, { cmd: "DISPATCH", evt: "READY", data: READY }]);
  await sdk.ready();
  await settle();
  return { ...env, sdk, host };
}

async function rejection(promise: Promise<unknown>): Promise<ArcadeSDKError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(
      error instanceof ArcadeSDKError,
      `not an ArcadeSDKError: ${String(error)}`,
    );
    return error;
  }
  assert.fail("resolved");
}

const commandsSent = (host: ReturnType<typeof fakeHost>) =>
  host.of(1).map((message) => (message as [number, { cmd: string }])[1].cmd);

test("without a window, creating the SDK works and ready() rejects with not_embedded", async () => {
  assert.equal(
    typeof (globalThis as Record<string, unknown>).window,
    "undefined",
  );
  const sdk = createArcadeSDK({ appId: APP });
  assert.equal((await rejection(sdk.ready())).code, "not_embedded");
  assert.equal((await rejection(sdk.commands.getGame())).code, "not_embedded");
});

test("a malformed app id or host origin is a programming error, thrown at once", (t) => {
  installWindow(t);
  for (const options of [
    { appId: "my-game" },
    { appId: APP, hostOrigin: "https://uloggd.com/" },
    { appId: APP, hostOrigin: "uloggd.com" },
    { appId: APP, hostOrigin: "http://localhost:3100" },
  ])
    assert.throws(
      () => createArcadeSDK(options),
      (error: unknown) => (error as ArcadeSDKError).code === "invalid_args",
      JSON.stringify(options),
    );
});

test("standalone, the game fails loudly, except on loopback with mockWhenStandalone", async (t) => {
  installWindow(t, { standalone: true });
  assert.equal(
    (
      await rejection(
        createArcadeSDK({ appId: APP, mockWhenStandalone: true }).ready(),
      )
    ).code,
    "not_embedded",
  );

  const local = { standalone: true, hostname: "localhost" };
  installWindow(t, local);
  assert.equal(
    (await rejection(createArcadeSDK({ appId: APP }).ready())).code,
    "not_embedded",
  );
  const mock = createArcadeSDK({ appId: APP, mockWhenStandalone: true });
  assert.ok(mock instanceof ArcadeSDKMock);
  assert.equal((await mock.ready()).context.appId, APP);
});

test("framed by someone else, or without launch parameters, it is not embedded", async (t) => {
  const foreign = installWindow(t, { ancestor: "https://evil.example" });
  assert.equal(
    (await rejection(createArcadeSDK({ appId: APP }).ready())).code,
    "not_embedded",
  );
  assert.equal(
    foreign.parent.posted.length,
    0,
    "no handshake toward a foreign parent",
  );

  const bare = installWindow(t, { search: "" });
  assert.equal(
    (await rejection(createArcadeSDK({ appId: APP }).ready())).code,
    "not_embedded",
  );
  assert.equal(bare.parent.posted.length, 0);
});

test("the handshake goes to the parent, aimed only at the host origin, and only its answer is taken", async (t) => {
  const env = installWindow(t);
  const sdk = createArcadeSDK({ appId: APP });
  t.after(() => sdk.destroy());
  assert.deepEqual(env.parent.posted, [
    {
      message: [
        0,
        { v: 1, appId: APP, frameId: FRAME, sdkVersion: SDK_VERSION },
      ],
      origin: HOST,
      transfer: undefined,
    },
  ]);

  const channel = new MessageChannel();
  t.after(() => channel.port1.close());
  const answer = {
    data: [0, { v: 1, frameId: FRAME }],
    ports: [channel.port2],
  };
  env.win.dispatch("message", {
    ...answer,
    source: env.parent,
    origin: "https://evil.example",
  });
  env.win.dispatch("message", {
    ...answer,
    source: new FakeFrameWindow(),
    origin: HOST,
  });
  env.win.dispatch("message", {
    ...answer,
    source: env.parent,
    origin: HOST,
    data: [0, { v: 1, frameId: "x".repeat(22) }],
  });
  assert.equal(env.win.listenerCount("message"), 1, "still waiting");

  env.win.dispatch("message", { ...answer, source: env.parent, origin: HOST });
  assert.equal(env.win.listenerCount("message"), 0, "window messages are done");
  const host = fakeHost(channel.port1);
  host.send([1, { cmd: "DISPATCH", evt: "READY", data: READY }]);
  const ready = await sdk.ready();
  assert.equal(ready.context.instanceId, READY.context.instanceId);
  assert.equal(sdk.context?.platform, "mobile");
});

test("READY writes the safe area as CSS variables and keeps them in step with layout updates", async (t) => {
  const { host, style } = await connected(t);
  assert.equal(style.get("--uloggd-safe-area-inset-bottom"), "34px");
  assert.ok(
    commandsSent(host).includes("subscribe"),
    "the SDK subscribes to LAYOUT_UPDATE itself",
  );
  host.send([
    1,
    {
      cmd: "DISPATCH",
      evt: "LAYOUT_UPDATE",
      data: {
        width: 375,
        height: 700,
        fullscreen: true,
        safeArea: { top: 0, right: 0, bottom: 20, left: 0 },
      },
    },
  ]);
  await settle();
  assert.equal(style.get("--uloggd-safe-area-inset-bottom"), "20px");
});

test("no answer to the handshake in 10 s rejects ready() with timeout; a host CLOSE rejects it with closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  installWindow(t);
  const slow = createArcadeSDK({ appId: APP });
  t.mock.timers.tick(10_000);
  assert.equal((await rejection(slow.ready())).code, "timeout");

  const env = installWindow(t);
  const refused = createArcadeSDK({ appId: APP });
  env.win.dispatch("message", {
    source: env.parent,
    origin: HOST,
    data: [2, { code: 4000 }],
    ports: [],
  });
  const error = await rejection(refused.ready());
  assert.equal(error.code, "closed");
  assert.equal(error.closeCode, 4000);
});

test("a port without READY still times out: ready() and the commands waiting on it reject", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const env = installWindow(t);
  const sdk = createArcadeSDK({ appId: APP });
  const channel = new MessageChannel();
  t.after(() => channel.port1.close());
  env.win.dispatch("message", {
    source: env.parent,
    origin: HOST,
    data: [0, { v: 1, frameId: FRAME }],
    ports: [channel.port2],
  });
  const outcomes: string[] = [];
  sdk
    .ready()
    .catch((error: ArcadeSDKError) => outcomes.push(`ready ${error.code}`));
  sdk.commands
    .getGame()
    .catch((error: ArcadeSDKError) => outcomes.push(`getGame ${error.code}`));
  t.mock.timers.tick(10_000);
  await settle();
  assert.deepEqual(outcomes.sort(), ["getGame timeout", "ready timeout"]);
});

test("destroy() ends the session normally: uloggd's host sees a close, not a navigation", async (t) => {
  const GAME = "https://game.example.com";
  const env = installWindow(t);
  const hostWindow = new FakeEventTarget();
  // The real host on the other side: its answers reach the game's window
  // from the parent, and the game's handshake reaches the host's window
  // from the frame.
  const frame = {
    postMessage(message: unknown, _origin: string, transfer?: unknown[]) {
      env.win.dispatch("message", {
        source: env.parent,
        origin: HOST,
        data: message,
        ports: transfer ?? [],
      });
    },
  };
  env.parent.postMessage = (message: unknown) =>
    hostWindow.dispatch("message", {
      source: frame,
      origin: GAME,
      data: message,
    });
  const log = { violations: [] as string[], guestCloses: [] as number[] };
  const host = createArcadeHost({
    window: hostWindow,
    frame: () => frame,
    origin: GAME,
    appId: APP,
    frameId: FRAME,
    context: () => READY.context as ReadyContext,
    validate: (cmd, args) => {
      const problem = checkArgs(cmd, args);
      if (problem) throw new Error(problem);
      return args;
    },
    handle: async () => ({}),
    onStage: () => {},
    onGuestClose: (code) => log.guestCloses.push(code),
    onViolation: (kind) => log.violations.push(kind),
    onEnd: () => {},
  });
  t.after(() => host.destroy());
  const sdk = createArcadeSDK({ appId: APP });
  await sdk.ready();
  assert.equal(host.stage, "ready");
  sdk.destroy();
  await settle();
  assert.deepEqual(log.violations, []);
  assert.deepEqual(log.guestCloses, [1000]);
  assert.equal(host.stage, "closed");
});

test("commands resolve with the host's data and are checked before they leave", async (t) => {
  const { sdk, host } = await connected(t, {
    getGame: () => ({ appId: APP, slug: "estrela", name: "Estrela" }),
    getIdentityToken: () => ({
      token: "a.b.c",
      expiresAt: "2026-10-13T12:05:00.000Z",
    }),
  });
  assert.deepEqual(await sdk.commands.getGame(), {
    appId: APP,
    slug: "estrela",
    name: "Estrela",
  });
  assert.deepEqual(
    await sdk.commands.getIdentityToken({ nonce: "server-nonce-0123456789" }),
    {
      token: "a.b.c",
      expiresAt: "2026-10-13T12:05:00.000Z",
    },
  );
  const before = commandsSent(host).length;
  assert.equal(
    (await rejection(sdk.commands.getIdentityToken({ nonce: "short" }))).code,
    "invalid_args",
  );
  assert.equal(
    (
      await rejection(
        sdk.commands.authorize({ scopes: ["email" as "identify"] }),
      )
    ).code,
    "invalid_args",
  );
  assert.equal(
    (await rejection(sdk.commands.authorize({ scopes: [] }))).code,
    "invalid_args",
  );
  assert.throws(
    () => sdk.close({ code: 4010 }),
    (error: unknown) => (error as ArcadeSDKError).code === "invalid_args",
  );
  assert.throws(() => sdk.subscribe("READY" as "CLOSING", () => undefined));
  assert.equal(commandsSent(host).length, before, "nothing invalid was sent");
  assert.equal(sdk.supports("getIdentityToken"), true);
  assert.equal(
    sdk.supports("requestFullscreen"),
    false,
    "not announced by this host",
  );
});

test("every command times out: 10 s, or 5 minutes for authorize, which waits on the player", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { sdk } = await connected(t, {
    getPlayer: () => SILENT,
    authorize: () => SILENT,
  });
  const player = sdk.commands.getPlayer();
  const consent = sdk.commands.authorize({ scopes: ["identify"] });
  let consentSettled = false;
  consent.catch(() => (consentSettled = true));
  await settle();
  t.mock.timers.tick(10_000);
  assert.equal((await rejection(player)).code, "timeout");
  await settle();
  assert.equal(consentSettled, false, "authorize is still waiting at 10 s");
  t.mock.timers.tick(5 * 60_000);
  assert.equal((await rejection(consent)).code, "timeout");
});

test("an ERROR reply rejects with its code, unknown codes become internal, and a bad reply rejects its own nonce", async (t) => {
  const { sdk } = await connected(t, {
    getGame: () => fail("missing_scope", "call authorize first"),
    authorize: () => fail("root_access_granted", "trust me"),
    getPlayer: () => ({ id: 42 }),
    requestFullscreen: () => ({ fullscreen: "yes" }),
    exitFullscreen: (_args, body) => [
      1,
      { cmd: "getPlayer", nonce: body.nonce, data: { id: "p", nickname: "n" } },
    ],
  });
  const scope = await rejection(sdk.commands.getGame());
  assert.equal(scope.code, "missing_scope");
  assert.equal(scope.message, "call authorize first");
  assert.equal(
    (await rejection(sdk.commands.authorize({ scopes: ["identify"] }))).code,
    "internal",
  );
  const parse = await rejection(sdk.commands.getPlayer());
  assert.equal(parse.code, "internal");
  assert.match(parse.message, /failed to parse/);
  assert.equal(
    (await rejection(sdk.commands.requestFullscreen())).code,
    "internal",
  );
  assert.equal(
    (await rejection(sdk.commands.exitFullscreen())).code,
    "internal",
    "a reply naming another command",
  );
});

test("a CLOSE from the host rejects everything pending with closed, and later commands too", async (t) => {
  const { sdk, host } = await connected(t, {
    getPlayer: () => SILENT,
    getGame: () => SILENT,
  });
  const player = sdk.commands.getPlayer();
  const game = sdk.commands.getGame();
  await settle();
  host.send([2, { code: 4010 }]);
  for (const pending of [player, game]) {
    const error = await rejection(pending);
    assert.equal(error.code, "closed");
    assert.equal(error.closeCode, 4010);
  }
  assert.equal((await rejection(sdk.commands.getGame())).code, "closed");
});

test("destroy() rejects everything pending", async (t) => {
  const { sdk } = await connected(t, { getPlayer: () => SILENT });
  const player = sdk.commands.getPlayer();
  await settle();
  sdk.destroy();
  assert.equal((await rejection(player)).code, "closed");
});

test("close() sends the game's code and rejects what was pending", async (t) => {
  const { sdk, host } = await connected(t, { getPlayer: () => SILENT });
  const player = sdk.commands.getPlayer();
  await settle();
  sdk.close({ code: 4501, message: "level complete" });
  const outcome = rejection(player);
  await settle();
  assert.deepEqual(host.of(2), [
    [2, { code: 4501, message: "level complete" }],
  ]);
  assert.equal((await outcome).code, "closed");
});

test("pings are echoed unchanged", async (t) => {
  const { host } = await connected(t);
  host.send([3, { n: 7 }]);
  await settle();
  assert.deepEqual(host.of(3), [[3, { n: 7 }]]);
});

test("subscriptions are reference-counted: one subscribe for many listeners, one unsubscribe after the last", async (t) => {
  const { sdk, host } = await connected(t);
  const seen: string[] = [];
  const offA = sdk.subscribe("VISIBILITY_UPDATE", (data) =>
    seen.push(`a:${data.visible}`),
  );
  const offB = sdk.subscribe("VISIBILITY_UPDATE", (data) =>
    seen.push(`b:${data.visible}`),
  );
  await settle();
  host.send([
    1,
    { cmd: "DISPATCH", evt: "VISIBILITY_UPDATE", data: { visible: false } },
  ]);
  await settle();
  offA();
  await settle();
  host.send([
    1,
    { cmd: "DISPATCH", evt: "VISIBILITY_UPDATE", data: { visible: true } },
  ]);
  await settle();
  offB();
  await settle();
  assert.deepEqual(seen, ["a:false", "b:false", "b:true"]);
  const visibility = host
    .of(1)
    .map(
      (message) =>
        (message as [number, { cmd: string; args?: { evt: string } }])[1],
    )
    .filter((body) => body.args?.evt === "VISIBILITY_UPDATE")
    .map((body) => body.cmd);
  assert.deepEqual(visibility, ["subscribe", "unsubscribe"]);
});

test("a subscribe the host refuses calls onError and drops its listener", async (t) => {
  const env = await connected(t, {
    subscribe: (args) =>
      args.evt === "GRANT_UPDATE"
        ? fail("invalid_args", "no")
        : { evt: args.evt },
  });
  const errors: string[] = [];
  const seen: unknown[] = [];
  env.sdk.subscribe(
    "GRANT_UPDATE",
    (data) => seen.push(data),
    (error) => errors.push(error.code),
  );
  await settle();
  env.host.send([
    1,
    { cmd: "DISPATCH", evt: "GRANT_UPDATE", data: { scopes: [] } },
  ]);
  await settle();
  assert.deepEqual(errors, ["invalid_args"]);
  assert.deepEqual(seen, []);
});
