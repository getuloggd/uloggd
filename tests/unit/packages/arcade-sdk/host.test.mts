import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  ArcadeSDKError,
  checkArgs,
  createArcadeHost,
  HOST_LIMITS,
  serializedBytes,
  type ArcadeHostOptions,
  type ReadyContext,
} from "@arcade-sdk/host.ts";
import {
  endpoint,
  FakeEventTarget,
  FakeFrameWindow,
  settle,
} from "./fakes.mts";

/**
 * The host's end of the Arcade protocol: what a framed game can make
 * uloggd's player do.
 *
 * The frame holds a live third-party site, so everything it sends is
 * hostile until proved otherwise. These pin the rules of `arcade.md` 4.4:
 * who may start a session (the frame's own window, from the pinned origin,
 * with the right ids and protocol), how much it may send before and after,
 * that window messages stop counting once the port exists, and that every
 * way out drops the frame before anyone is told why.
 */

const ORIGIN = "https://game.example.com";
const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const FRAME = "AbCdEfGhIjKlMnOpQrStUv";
const CONTEXT: ReadyContext = {
  appId: APP,
  instanceId: "0b8f2c1e-6f3a-4d2b-9c8e-7a6b5c4d3e2f",
  mode: "live",
  locale: "pt-BR",
  platform: "desktop",
  layout: {
    width: 800,
    height: 600,
    fullscreen: false,
    safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
  },
  game: { appId: APP, slug: "estrela", name: "Estrela" },
};

function setup(t: TestContext, overrides: Partial<ArcadeHostOptions> = {}) {
  const win = new FakeEventTarget();
  const frame = new FakeFrameWindow();
  const log = {
    stages: [] as string[],
    violations: [] as string[],
    guestCloses: [] as number[],
    guestMessages: [] as (string | undefined)[],
    ends: 0,
    handled: [] as string[],
  };
  const host = createArcadeHost({
    window: win,
    frame: () => frame,
    origin: ORIGIN,
    appId: APP,
    frameId: FRAME,
    context: () => CONTEXT,
    validate: (cmd, args) => {
      const problem = checkArgs(cmd, args);
      if (problem) throw new Error(problem);
      return args;
    },
    handle: async (cmd) => {
      log.handled.push(cmd);
      return { appId: APP, slug: "estrela", name: "Estrela" };
    },
    onStage: (stage) => log.stages.push(stage),
    onGuestClose: (code, message) => {
      log.guestCloses.push(code);
      log.guestMessages.push(message);
    },
    onViolation: (kind) => log.violations.push(kind),
    onEnd: () => log.ends++,
    ...overrides,
  });
  t.after(() => host.destroy());
  const post = (
    data: unknown,
    from: { source?: unknown; origin?: string } = {},
  ) =>
    win.dispatch("message", {
      source: from.source ?? frame,
      origin: from.origin ?? ORIGIN,
      data,
    });
  return { win, frame, host, log, post };
}

const handshake = (overrides: Record<string, unknown> = {}) => [
  0,
  { v: 1, appId: APP, frameId: FRAME, sdkVersion: "0.1.0", ...overrides },
];

async function connect(env: ReturnType<typeof setup>) {
  // As in a browser, the frame's handshake arrives on a later turn.
  await settle();
  env.post(handshake());
  const reply = env.frame.posted.at(-1)!;
  const guest = endpoint(reply.transfer![0] as MessagePort);
  await settle();
  return guest;
}

test("only the frame's own window is heard before the handshake, and the port goes to the pinned origin", async (t) => {
  const env = setup(t);
  const stranger = new FakeFrameWindow();
  for (let i = 0; i < 10; i++) env.post(handshake(), { source: stranger });
  assert.equal(
    env.frame.posted.length,
    0,
    "another window's handshake is not answered",
  );
  assert.equal(env.log.ends, 0, "nor counted");

  const guest = await connect(env);
  const reply = env.frame.posted[0];
  assert.deepEqual(reply.message, [0, { v: 1, frameId: FRAME }]);
  assert.equal(reply.origin, ORIGIN);
  assert.ok(reply.transfer![0] instanceof MessagePort);
  assert.deepEqual(guest.inbox[0], [
    1,
    {
      cmd: "DISPATCH",
      evt: "READY",
      data: {
        protocol: 1,
        commands: [
          "subscribe",
          "unsubscribe",
          "authorize",
          "getPlayer",
          "getIdentityToken",
          "getGame",
          "requestFullscreen",
          "exitFullscreen",
          "close",
        ],
        context: CONTEXT,
      },
    },
  ]);
  assert.deepEqual(env.log.stages, ["connecting", "ready"]);
});

test("a handshake from another origin gets CLOSE 4001, aimed only at the pinned origin, and the frame is dropped", async (t) => {
  const env = setup(t);
  env.post(handshake(), { origin: "https://evil.example" });
  assert.deepEqual(env.frame.posted, [
    { message: [2, { code: 4001 }], origin: ORIGIN, transfer: undefined },
  ]);
  assert.equal(env.log.ends, 1);
  assert.deepEqual(env.log.violations, ["handshake"]);
  assert.equal(env.host.stage, "failed");
});

test("a wrong frame id or app id gets CLOSE 4000, another protocol 4004", async (t) => {
  for (const [overrides, code] of [
    [{ frameId: "ZZZZZZZZZZZZZZZZZZZZZZ" }, 4000],
    [{ appId: "00000000-0000-4000-8000-000000000000" }, 4000],
    [{ sdkVersion: "x".repeat(40) }, 4000],
    [{ v: 2 }, 4004],
  ] as const) {
    const env = setup(t);
    env.post(handshake(overrides));
    assert.deepEqual(
      env.frame.posted[0].message,
      [2, { code }],
      JSON.stringify(overrides),
    );
    assert.equal(env.log.ends, 1);
    assert.deepEqual(env.log.violations, ["handshake"]);
  }
});

test("the frame may send at most 5 messages before the handshake", async (t) => {
  const counted = setup(t);
  for (let i = 0; i < 4; i++) counted.post({ hello: i });
  await connect(counted);
  assert.equal(
    counted.host.stage,
    "ready",
    "4 stray messages and the handshake are within the cap",
  );

  const flooded = setup(t);
  for (let i = 0; i < 5; i++) flooded.post({ hello: i });
  flooded.post(handshake());
  assert.equal(flooded.host.stage, "failed");
  assert.deepEqual(flooded.log.violations, ["flood"]);
  assert.equal(flooded.log.ends, 1);
});

test("after the handshake every window message is ignored, from any source", async (t) => {
  const env = setup(t);
  await connect(env);
  assert.equal(env.win.listenerCount("message"), 0);
  env.post(handshake());
  env.post(handshake(), { origin: "https://evil.example" });
  assert.equal(env.frame.posted.length, 1, "no second port, no CLOSE");
  assert.equal(env.log.ends, 0);
});

test("commands: unknown names, invalid arguments and bad nonces", async (t) => {
  const env = setup(t);
  const guest = await connect(env);
  guest.send([1, { cmd: "openWindow", nonce: "1", args: {} }]);
  guest.send([1, { cmd: "getGame", nonce: "2", args: { extra: true } }]);
  guest.send([1, { cmd: "getGame", nonce: "x".repeat(65), args: {} }]);
  guest.send([1, { cmd: "getGame", nonce: "", args: {} }]);
  guest.send([1, { cmd: "getGame", nonce: "3", args: {} }]);
  await settle();
  const replies = guest.of(1).slice(1);
  assert.deepEqual(replies, [
    [
      1,
      {
        cmd: "openWindow",
        nonce: "1",
        evt: "ERROR",
        data: { code: "unknown_command", message: "unknown_command" },
      },
    ],
    [
      1,
      {
        cmd: "getGame",
        nonce: "2",
        evt: "ERROR",
        data: { code: "invalid_args", message: "invalid_args" },
      },
    ],
    [
      1,
      {
        cmd: "getGame",
        nonce: "3",
        data: { appId: APP, slug: "estrela", name: "Estrela" },
      },
    ],
  ]);
  assert.deepEqual(env.log.handled, ["getGame"]);
});

test("a message over 64 KiB, counted in UTF-8, or not plain data, is refused", async (t) => {
  assert.equal(serializedBytes([1, { a: "x" }]), 13, '[1,{"a":"x"}]');
  assert.equal(serializedBytes([1, { a: "é" }]), 14, "é is two bytes");
  assert.equal(
    serializedBytes([1, { a: "é".repeat(40_000) }]),
    Infinity,
    "40 000 characters, 80 000 bytes",
  );
  assert.equal(serializedBytes([1, { a: new Map() }]), Infinity);

  const env = setup(t);
  const guest = await connect(env);
  guest.send([
    1,
    { cmd: "getGame", nonce: "big", args: { pad: "x".repeat(70_000) } },
  ]);
  guest.send([
    1,
    { cmd: "getGame", nonce: "map", args: { pad: new Map([[1, 2]]) } },
  ]);
  guest.send([1, ["not", "an", "object"]]);
  await settle();
  assert.deepEqual(
    guest
      .of(1)
      .slice(1)
      .map(
        (message) =>
          (message as [number, { nonce: string; data: { code: string } }])[1],
      ),
    [
      {
        cmd: "getGame",
        nonce: "big",
        evt: "ERROR",
        data: { code: "invalid_args", message: "message larger than 64 KiB" },
      },
      {
        cmd: "getGame",
        nonce: "map",
        evt: "ERROR",
        data: { code: "invalid_args", message: "message larger than 64 KiB" },
      },
    ],
  );
  assert.deepEqual(env.log.handled, []);
});

test("at most 32 commands wait at once, and a pending nonce cannot be reused", async (t) => {
  const env = setup(t, { handle: () => new Promise(() => undefined) });
  const guest = await connect(env);
  for (let i = 0; i < HOST_LIMITS.maxPending; i++)
    guest.send([1, { cmd: "getPlayer", nonce: `n${i}`, args: {} }]);
  guest.send([1, { cmd: "getPlayer", nonce: "n0", args: {} }]);
  guest.send([1, { cmd: "getPlayer", nonce: "one-too-many", args: {} }]);
  await settle();
  assert.deepEqual(
    guest
      .of(1)
      .slice(1)
      .map(
        (message) =>
          (message as [number, { nonce: string; data: { code: string } }])[1]
            .data.code,
      ),
    ["invalid_args", "rate_limited"],
  );
  assert.equal(env.host.stage, "ready");
});

test("past a burst of 50 messages the host sends CLOSE 4002 and drops the frame", async (t) => {
  const env = setup(t);
  const guest = await connect(env);
  for (let i = 0; i < 70; i++) guest.send([3, { n: i }]);
  await settle();
  assert.deepEqual(guest.of(2), [[2, { code: 4002 }]]);
  assert.deepEqual(env.log.violations, ["flood"]);
  assert.equal(env.log.ends, 1);
  assert.equal(env.host.stage, "closed");
});

test("events reach the game only while it is subscribed, and READY only from the host itself", async (t) => {
  const env = setup(t);
  const guest = await connect(env);
  env.host.dispatch("VISIBILITY_UPDATE", { visible: false });
  guest.send([
    1,
    { cmd: "subscribe", nonce: "s", args: { evt: "VISIBILITY_UPDATE" } },
  ]);
  await settle();
  env.host.dispatch("VISIBILITY_UPDATE", { visible: true });
  env.host.dispatch("READY", { forged: true });
  guest.send([
    1,
    { cmd: "unsubscribe", nonce: "u", args: { evt: "VISIBILITY_UPDATE" } },
  ]);
  await settle();
  env.host.dispatch("VISIBILITY_UPDATE", { visible: false });
  await settle();
  assert.deepEqual(guest.of(1).slice(1), [
    [1, { cmd: "subscribe", nonce: "s", data: { evt: "VISIBILITY_UPDATE" } }],
    [1, { cmd: "DISPATCH", evt: "VISIBILITY_UPDATE", data: { visible: true } }],
    [1, { cmd: "unsubscribe", nonce: "u", data: { evt: "VISIBILITY_UPDATE" } }],
  ]);
});

test("a ping every second; 2 s of silence covers the frame and the next pong uncovers it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  const env = setup(t);
  const guest = await connect(env);
  t.mock.timers.tick(1_000);
  t.mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(guest.of(3), [
    [3, { n: 1 }],
    [3, { n: 2 }],
  ]);
  assert.equal(env.host.stage, "ready");
  t.mock.timers.tick(1_000);
  assert.equal(env.host.stage, "silent");
  guest.send([3, { n: 3 }]);
  await settle();
  assert.equal(env.host.stage, "ready");
  assert.deepEqual(env.log.stages, ["connecting", "ready", "silent", "ready"]);
});

test("without a handshake in 30 s the session fails", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  const env = setup(t);
  t.mock.timers.tick(29_999);
  assert.equal(env.log.ends, 0);
  t.mock.timers.tick(1);
  assert.equal(env.log.ends, 1);
  assert.equal(env.host.stage, "failed");
  assert.deepEqual(env.log.violations, []);
});

test("a context that cannot be built keeps the port: the handshake times out as failed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  const env = setup(t, {
    context: () => {
      throw new Error("no layout yet");
    },
  });
  assert.throws(() => env.post(handshake()), /no layout yet/);
  // No port went out, so the game is not left holding a silent session.
  assert.equal(env.frame.posted.length, 0);
  assert.equal(env.host.stage, "connecting");
  t.mock.timers.tick(30_000);
  assert.equal(env.host.stage, "failed");
  assert.equal(env.log.ends, 1);
});

test("a game may close with 1000 or its own 4500 to 4599, never with a host code", async (t) => {
  const borrowed = setup(t);
  const sly = await connect(borrowed);
  sly.send([2, { code: 4010 }]);
  sly.send([1, { cmd: "close", nonce: "c", args: { code: 4003 } }]);
  await settle();
  assert.equal(
    borrowed.log.ends,
    0,
    "ignored: the page must not say the game was suspended",
  );

  const env = setup(t);
  const guest = await connect(env);
  guest.send([2, { code: 4501, message: "level complete" }]);
  await settle();
  assert.deepEqual(env.log.guestCloses, [4501]);
  // The message reaches the page, which writes it to the console in test mode.
  assert.deepEqual(env.log.guestMessages, ["level complete"]);
  assert.equal(env.log.ends, 1);
  assert.equal(env.host.stage, "closed");

  const framed = setup(t);
  const other = await connect(framed);
  other.send([1, { cmd: "close", nonce: "c", args: { code: 1000 } }]);
  await settle();
  assert.deepEqual(framed.log.guestCloses, [1000]);
  assert.deepEqual(framed.log.guestMessages, [undefined]);
});

test("the port closing means the game's document went away", async (t) => {
  const env = setup(t);
  const guest = await connect(env);
  guest.close();
  await settle();
  assert.equal(env.host.stage, "navigated");
  assert.deepEqual(env.log.violations, ["navigation"]);
  assert.equal(env.log.ends, 1);
});

test("the host's own close sends its code; destroy says nothing", async (t) => {
  const env = setup(t);
  const guest = await connect(env);
  env.host.close(4010);
  await settle();
  assert.deepEqual(guest.of(2), [[2, { code: 4010 }]]);
  assert.equal(env.host.stage, "closed");
  assert.equal(env.log.ends, 1);

  const quiet = setup(t);
  await connect(quiet);
  quiet.host.destroy();
  assert.equal(quiet.log.ends, 0);
  assert.deepEqual(quiet.log.stages, ["connecting", "ready"]);
});

test("a handler's error reaches the game as a protocol code, with its words only when they are the host's", async (t) => {
  const errors: unknown[] = [
    new Error("connection to 10.0.0.5 refused"),
    new ArcadeSDKError("requires_gesture", "tap the game first"),
    { code: "user_cancelled" },
  ];
  const env = setup(t, {
    handle: async () => {
      throw errors.shift();
    },
  });
  const guest = await connect(env);
  for (const nonce of ["a", "b", "c"])
    guest.send([1, { cmd: "getPlayer", nonce, args: {} }]);
  await settle();
  assert.deepEqual(
    guest
      .of(1)
      .slice(1)
      .map((message) => (message as [number, { data: unknown }])[1].data),
    [
      { code: "internal", message: "internal" },
      { code: "requires_gesture", message: "tap the game first" },
      { code: "user_cancelled", message: "user_cancelled" },
    ],
  );
});

test("a command the host never answers times out after 10 s, authorize after 5 minutes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 0 });
  const env = setup(t, { handle: () => new Promise(() => undefined) });
  const guest = await connect(env);
  guest.send([1, { cmd: "getPlayer", nonce: "p", args: {} }]);
  guest.send([
    1,
    { cmd: "authorize", nonce: "a", args: { scopes: ["identify"] } },
  ]);
  await settle();
  // Pongs keep the session alive while the clock runs.
  for (let second = 0; second < 10; second++) {
    t.mock.timers.tick(1_000);
    guest.send([3, { n: second }]);
    await settle(2);
  }
  await settle();
  const timeouts = () =>
    guest
      .of(1)
      .filter(
        (message) => (message as [number, { evt?: string }])[1].evt === "ERROR",
      );
  assert.deepEqual(
    timeouts().map(
      (message) =>
        (message as [number, { nonce: string; data: { code: string } }])[1],
    ),
    [
      {
        cmd: "getPlayer",
        nonce: "p",
        evt: "ERROR",
        data: { code: "timeout", message: "getPlayer timed out" },
      },
    ],
  );
  t.mock.timers.tick(5 * 60_000);
  await settle();
  assert.equal(timeouts().length, 2);
});
