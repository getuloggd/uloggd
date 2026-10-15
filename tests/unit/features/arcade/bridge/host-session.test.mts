import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { ArcadeSDKError } from "@arcade-sdk/errors.ts";
import {
  ArcadeMountError,
  mountArcadeFrame,
  type ArcadeFrameCallbacks,
  type ArcadeFrameOptions,
  type FrameLaunch,
} from "@/features/arcade/bridge/host-session.ts";
import {
  ALLOW_DENIALS,
  LOOPBACK_GRANTS,
  frameAllow,
} from "@/features/arcade/bridge/frame-rules.ts";
import {
  endpoint,
  FakeEventTarget,
  FakeFrameWindow,
  settle,
} from "../../../packages/arcade-sdk/fakes.mts";

/**
 * uloggd's player around a game frame (`arcade.md` 4.3 to 4.5).
 *
 * The launch answer comes from uloggd's own API, but it is still not trusted
 * for what the frame may do: the sandbox and `allow` are intersected with
 * constants, and the address must land on exactly the origin the proxy
 * pinned in the page's CSP. After that, the frame's document is watched for
 * any sign it changed, and every command the game sends is parsed again.
 */

const APP = "5f0c2a8e-3b1d-4c7a-9e2f-1a2b3c4d5e6f";
const FRAME = "AbCdEfGhIjKlMnOpQrStUv";
const INSTANCE = "0b8f2c1e-6f3a-4d2b-9c8e-7a6b5c4d3e2f";
const GAME = "https://estrela.example.com";
const SITE = "http://localhost:3100";

const LAUNCH: FrameLaunch = {
  instance_id: INSTANCE,
  frame_id: FRAME,
  app_id: APP,
  mode: "live",
  entry_url: `${GAME}/play/index.html`,
  origin: GAME,
  sandbox: ["allow-scripts", "allow-same-origin", "allow-forms"],
  allow: ["autoplay", "gamepad"],
  capabilities: [],
  scopes: ["identify"],
  grant: null,
  game: {
    slug: "estrela",
    name: "Estrela",
    icon_url: null,
    host: "estrela.example.com",
  },
};

class FakeElement extends FakeEventTarget {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  contentWindow: FakeFrameWindow | null = null;
  attributesWhenConnected: Map<string, string> | null = null;
  clientWidth = 800;
  clientHeight = 600;

  constructor(
    readonly tagName: string,
    readonly ownerDocument: FakeDocument,
  ) {
    super();
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }

  appendChild(child: FakeElement) {
    child.parent = this;
    child.attributesWhenConnected = new Map(child.attributes);
    this.children.push(child);
    if (child.tagName === "iframe") child.contentWindow = new FakeFrameWindow();
    return child;
  }

  remove() {
    if (this.parent)
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
    this.contentWindow = null;
  }
}

class FakeDocument extends FakeEventTarget {
  readonly documentElement = { lang: "pt-BR" };
  readonly fullscreenElement = null;
  readonly created: FakeElement[] = [];
  readonly defaultView = Object.assign(new FakeEventTarget(), {
    location: { origin: SITE },
    matchMedia: () => ({ matches: false }),
  });

  createElement(tagName: string) {
    const element = new FakeElement(tagName, this);
    this.created.push(element);
    return element;
  }
}

function recorder(overrides: Partial<ArcadeFrameCallbacks> = {}) {
  const log = {
    stages: [] as string[],
    violations: [] as string[],
    guestCloses: [] as number[],
    guestMessages: [] as (string | undefined)[],
    authorize: [] as string[][],
    fullscreen: [] as boolean[],
  };
  const callbacks: ArcadeFrameCallbacks = {
    onStage: (stage) => log.stages.push(stage),
    onGuestClose: (code, message) => {
      log.guestCloses.push(code);
      log.guestMessages.push(message);
    },
    onViolation: (kind) => log.violations.push(kind),
    authorize: async (scopes) => {
      log.authorize.push(scopes);
      return { scopes };
    },
    getPlayer: async () => ({
      id: "9d4c2b1a-0000-4000-8000-00000000abcd",
      nickname: "Brisa Veloz 42",
    }),
    getIdentityToken: async (nonce) => ({
      token: `token-for-${nonce}`,
      expiresAt: "2026-10-13T12:05:00.000Z",
    }),
    setFullscreen: async (on) => {
      log.fullscreen.push(on);
      return on;
    },
    ...overrides,
  };
  return { log, callbacks };
}

function mount(
  t: TestContext,
  launch: Partial<FrameLaunch> = {},
  options: {
    pinned?: string;
    callbacks?: Partial<ArcadeFrameCallbacks>;
    doc?: FakeDocument;
    frame?: ArcadeFrameOptions;
  } = {},
) {
  const doc = options.doc ?? new FakeDocument();
  const container = doc.createElement("div");
  const { log, callbacks } = recorder(options.callbacks);
  const session = mountArcadeFrame(
    container as unknown as HTMLElement,
    { ...LAUNCH, ...launch },
    options.pinned ?? launch.origin ?? GAME,
    callbacks,
    options.frame,
  );
  t.after(() => session.destroy());
  const iframe = session.iframe as unknown as FakeElement;
  return { doc, container, log, session, iframe };
}

async function handshake(env: ReturnType<typeof mount>, origin = GAME) {
  await settle();
  const frameWindow = env.iframe.contentWindow!;
  env.doc.defaultView.dispatch("message", {
    source: frameWindow,
    origin,
    data: [0, { v: 1, appId: APP, frameId: FRAME, sdkVersion: "0.1.0" }],
  });
  const guest = endpoint(
    frameWindow.posted.at(-1)!.transfer![0] as MessagePort,
  );
  await settle();
  return guest;
}

let nonces = 0;
async function call(
  guest: ReturnType<typeof endpoint>,
  cmd: string,
  args: unknown = {},
) {
  const nonce = `n${++nonces}`;
  guest.send([1, { cmd, nonce, args }]);
  await settle();
  const reply = guest
    .of(1)
    .map(
      (message) =>
        (
          message as [
            number,
            { nonce?: string; evt?: string; data: Record<string, unknown> },
          ]
        )[1],
    )
    .find((body) => body.nonce === nonce);
  assert.ok(reply, `no reply to ${cmd}`);
  return reply.evt === "ERROR" ? { error: reply.data.code } : reply.data;
}

test("the sandbox and allow list are ours, whatever the launch asks for", (t) => {
  const greedy = mount(t, {
    sandbox: [
      "allow-scripts",
      "allow-same-origin",
      "allow-forms",
      "allow-popups",
      "allow-popups-to-escape-sandbox",
      "allow-top-navigation",
      "allow-top-navigation-by-user-activation",
      "allow-modals",
      "allow-downloads",
      "allow-storage-access-by-user-activation",
      "allow-orientation-lock",
      "allow-presentation",
      "allow-pointer-lock",
    ],
    allow: [
      "autoplay",
      "camera",
      "fullscreen",
      "gamepad *",
      "clipboard-read",
      "storage-access",
    ],
  });
  assert.equal(
    greedy.iframe.attributes.get("sandbox"),
    "allow-scripts allow-same-origin allow-forms",
  );
  assert.equal(
    greedy.iframe.attributes.get("allow"),
    ["autoplay", ...ALLOW_DENIALS].join("; "),
  );

  const pointer = mount(t, {
    sandbox: [
      "allow-scripts",
      "allow-same-origin",
      "allow-forms",
      "allow-pointer-lock",
    ],
    capabilities: ["pointer-lock"],
  });
  assert.equal(
    pointer.iframe.attributes.get("sandbox"),
    "allow-scripts allow-same-origin allow-forms allow-pointer-lock",
  );

  const narrow = mount(t, { sandbox: ["allow-scripts"], allow: [] });
  assert.equal(
    narrow.iframe.attributes.get("sandbox"),
    "allow-scripts",
    "never widened either",
  );
  assert.equal(narrow.iframe.attributes.get("allow"), ALLOW_DENIALS.join("; "));
});

test("one new iframe per launch, fully configured before it is connected", (t) => {
  const doc = new FakeDocument();
  const first = mount(t, {}, { doc });
  const second = mount(
    t,
    {
      platform: "mobile",
      locale: "es",
      entry_url: `${GAME}/play/index.html?ref=x#start`,
    },
    { doc },
  );
  assert.notEqual(first.iframe, second.iframe);
  const attributes = first.iframe.attributesWhenConnected!;
  assert.equal(
    attributes.get("src"),
    `${GAME}/play/index.html?frame_id=${FRAME}&instance_id=${INSTANCE}&platform=desktop&locale=pt-BR&mode=live&protocol=1`,
  );
  assert.equal(attributes.get("referrerpolicy"), "strict-origin");
  assert.equal(attributes.get("loading"), "eager");
  assert.equal(attributes.get("title"), "Estrela");
  assert.ok(attributes.has("sandbox") && attributes.has("allow"));
  assert.deepEqual(
    [...attributes.keys()].filter(
      (name) =>
        ![
          "sandbox",
          "allow",
          "referrerpolicy",
          "loading",
          "title",
          "src",
        ].includes(name),
    ),
    [],
    "nothing else: no inline document, no fullscreen delegation",
  );
  assert.equal(
    second.iframe.attributes.get("src"),
    `${GAME}/play/index.html?frame_id=${FRAME}&instance_id=${INSTANCE}&platform=mobile&locale=es&mode=live&protocol=1`,
    "the launch's own query and fragment are replaced",
  );
  first.session.destroy();
  assert.equal(first.iframe.parent, null);
  assert.equal(second.iframe.parent?.tagName, "div");
});

test("the frame's origin must be exactly the pinned one and the launch's, or nothing is created", (t) => {
  const refuse = (
    launch: Partial<FrameLaunch>,
    pinned: string,
    reason: string,
  ) => {
    const doc = new FakeDocument();
    assert.throws(
      () => mount(t, launch, { pinned, doc }),
      (error: unknown) =>
        error instanceof ArcadeMountError && error.reason === reason,
      `${JSON.stringify(launch)} pinned ${pinned}`,
    );
    assert.deepEqual(
      doc.created.map((element) => element.tagName),
      ["div"],
      "no iframe was made",
    );
  };
  refuse({}, "https://other.example.com", "origin_mismatch");
  refuse({ origin: "https://other.example.com" }, GAME, "origin_mismatch");
  refuse({ entry_url: "https://other.example.com/" }, GAME, "origin_mismatch");
  refuse(
    {
      entry_url: "http://estrela.example.com/",
      origin: "http://estrela.example.com",
    },
    "http://estrela.example.com",
    "origin_refused",
  );
  refuse(
    {
      entry_url: "https://estrela.example.com:8443/",
      origin: "https://estrela.example.com:8443",
    },
    "https://estrela.example.com:8443",
    "origin_refused",
  );
  refuse({ entry_url: `${SITE}/pt-BR`, origin: SITE }, SITE, "origin_refused");
  refuse(
    { entry_url: "https://uloggd.com/x", origin: "https://uloggd.com" },
    "https://uloggd.com",
    "origin_refused",
  );
  refuse(
    {
      entry_url: "https://media.uloggd.com/x",
      origin: "https://media.uloggd.com",
    },
    "https://media.uloggd.com",
    "origin_refused",
  );
  refuse(
    { entry_url: "https://user:pass@estrela.example.com/" },
    GAME,
    "url_invalid",
  );
  refuse({ entry_url: "not a url" }, GAME, "url_invalid");
  // Its origin is the pinned one, but the frame would not load over https.
  refuse({ entry_url: `blob:${GAME}/0b8f2c1e` }, GAME, "url_invalid");
  refuse({ frame_id: "short" }, GAME, "launch_invalid");
  refuse({ instance_id: "../../x" }, GAME, "launch_invalid");

  const e2e = "http://arcade-fixture.localhost:3201";
  const fixture = mount(t, { entry_url: `${e2e}/game`, origin: e2e });
  assert.match(
    fixture.iframe.attributes.get("src")!,
    /^http:\/\/arcade-fixture\.localhost:3201\/game\?/,
  );
});

test("a second load means the document changed: the frame goes first, then the interface hears why", async (t) => {
  let parentWhenTold: unknown = "unset";
  const env = mount(
    t,
    {},
    { callbacks: { onViolation: () => (parentWhenTold = env.iframe.parent) } },
  );
  env.iframe.dispatch("load", {});
  assert.equal(env.iframe.parent?.tagName, "div", "the first load is the game");
  env.iframe.dispatch("load", {});
  assert.equal(env.iframe.parent, null);
  assert.equal(parentWhenTold, null, "already removed when onViolation ran");
  await settle();
  assert.equal(env.log.stages.at(-1), "navigated");
});

test("a frame-src violation on the page unmounts the frame; other violations do not", async (t) => {
  const env = mount(t);
  env.doc.dispatch("securitypolicyviolation", {
    effectiveDirective: "script-src-elem",
    violatedDirective: "script-src-elem",
  });
  assert.equal(env.iframe.parent?.tagName, "div");
  env.doc.dispatch("securitypolicyviolation", {
    effectiveDirective: "frame-src",
    violatedDirective: "frame-src",
  });
  assert.equal(env.iframe.parent, null);
  await settle();
  assert.deepEqual(env.log.violations, ["frame-src"]);
  assert.equal(env.log.stages.at(-1), "navigated");
  assert.equal(env.doc.listenerCount("securitypolicyviolation"), 0);
});

test("the handshake runs through the SDK's host, then window messages are ignored", async (t) => {
  const env = mount(t);
  const guest = await handshake(env);
  const ready = (
    guest.inbox[0] as [
      number,
      { evt: string; data: { context: Record<string, unknown> } },
    ]
  )[1];
  assert.equal(ready.evt, "READY");
  assert.deepEqual(ready.data.context, {
    appId: APP,
    instanceId: INSTANCE,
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
  });
  assert.equal(env.doc.defaultView.listenerCount("message"), 0);
  assert.deepEqual(env.log.stages, ["connecting", "ready"]);
});

test("a handshake from any origin but the pinned one closes the frame", async (t) => {
  const env = mount(t);
  await settle();
  const frameWindow = env.iframe.contentWindow!;
  env.doc.defaultView.dispatch("message", {
    source: frameWindow,
    origin: "http://arcade-evil.localhost:3202",
    data: [0, { v: 1, appId: APP, frameId: FRAME, sdkVersion: "0.1.0" }],
  });
  assert.deepEqual(frameWindow.posted, [
    { message: [2, { code: 4001 }], origin: GAME, transfer: undefined },
  ]);
  assert.equal(env.iframe.parent, null);
  assert.deepEqual(env.log.violations, ["handshake"]);
});

test("commands are parsed again, answered from the launch, and the player's identity needs its scope", async (t) => {
  const env = mount(t);
  const guest = await handshake(env);
  assert.deepEqual(await call(guest, "getGame"), {
    appId: APP,
    slug: "estrela",
    name: "Estrela",
  });
  assert.deepEqual(await call(guest, "getPlayer"), { error: "missing_scope" });
  assert.deepEqual(
    await call(guest, "getIdentityToken", { nonce: "server-nonce-0123456789" }),
    { error: "missing_scope" },
  );
  assert.deepEqual(await call(guest, "getGame", { slug: "other" }), {
    error: "invalid_args",
  });
  assert.deepEqual(
    await call(guest, "authorize", { scopes: ["identify"], extra: 1 }),
    { error: "invalid_args" },
  );
  assert.deepEqual(await call(guest, "authorize", { scopes: ["identify"] }), {
    scopes: ["identify"],
  });
  assert.deepEqual(env.log.authorize, [["identify"]]);
  assert.deepEqual(await call(guest, "getPlayer"), {
    id: "9d4c2b1a-0000-4000-8000-00000000abcd",
    nickname: "Brisa Veloz 42",
  });
  assert.deepEqual(
    await call(guest, "getIdentityToken", { nonce: "server-nonce-0123456789" }),
    {
      token: "token-for-server-nonce-0123456789",
      expiresAt: "2026-10-13T12:05:00.000Z",
    },
  );
});

test("a scope the release did not declare is refused without asking the player", async (t) => {
  const env = mount(t, { scopes: [] });
  const guest = await handshake(env);
  assert.deepEqual(await call(guest, "authorize", { scopes: ["identify"] }), {
    error: "invalid_args",
  });
  assert.deepEqual(env.log.authorize, []);
});

test("an existing grant skips the dialog, and a cancel sticks until relaunch", async (t) => {
  const granted = mount(t, {
    grant: { scopes: ["identify"], nickname: "Brisa Veloz 42" },
  });
  const returning = await handshake(granted);
  assert.deepEqual(
    await call(returning, "authorize", { scopes: ["identify"] }),
    { scopes: ["identify"] },
  );
  assert.deepEqual(granted.log.authorize, []);

  const cancelling = mount(
    t,
    {},
    {
      callbacks: {
        authorize: async () => {
          throw new ArcadeSDKError("user_cancelled", "Cancelar");
        },
      },
    },
  );
  const guest = await handshake(cancelling);
  assert.deepEqual(await call(guest, "authorize", { scopes: ["identify"] }), {
    error: "user_cancelled",
  });
  assert.deepEqual(await call(guest, "authorize", { scopes: ["identify"] }), {
    error: "user_cancelled",
  });
});

test("only one consent dialog at a time", async (t) => {
  let release: (value: { scopes: string[] }) => void = () => undefined;
  const env = mount(
    t,
    {},
    {
      callbacks: {
        authorize: () => new Promise((resolve) => (release = resolve)),
      },
    },
  );
  const guest = await handshake(env);
  guest.send([
    1,
    { cmd: "authorize", nonce: "first", args: { scopes: ["identify"] } },
  ]);
  await settle();
  assert.deepEqual(await call(guest, "authorize", { scopes: ["identify"] }), {
    error: "rate_limited",
  });
  release({ scopes: ["identify"] });
  await settle();
});

test("GRANT_UPDATE changes what the game may call, and reaches it only when subscribed", async (t) => {
  const env = mount(t, { grant: { scopes: ["identify"], nickname: "Brisa" } });
  const guest = await handshake(env);
  assert.equal(
    ((await call(guest, "getPlayer")) as { nickname: string }).nickname,
    "Brisa Veloz 42",
  );
  await call(guest, "subscribe", { evt: "GRANT_UPDATE" });
  env.session.dispatch("GRANT_UPDATE", { scopes: [] });
  await settle();
  assert.deepEqual(await call(guest, "getPlayer"), { error: "missing_scope" });
  assert.ok(
    guest
      .of(1)
      .some(
        (message) =>
          JSON.stringify(message) ===
          JSON.stringify([
            1,
            { cmd: "DISPATCH", evt: "GRANT_UPDATE", data: { scopes: [] } },
          ]),
      ),
  );
});

test("fullscreen goes through the interface, and its errors keep only their protocol code", async (t) => {
  const env = mount(t);
  const guest = await handshake(env);
  assert.deepEqual(await call(guest, "requestFullscreen"), {
    fullscreen: true,
  });
  assert.deepEqual(await call(guest, "exitFullscreen"), { fullscreen: false });
  assert.deepEqual(env.log.fullscreen, [true, false]);

  const refusing = mount(
    t,
    {},
    {
      callbacks: {
        setFullscreen: async (on) => {
          if (on) throw new ArcadeSDKError("requires_gesture", "tap first");
          throw new Error("document.exitFullscreen exploded at /srv/app.js:12");
        },
      },
    },
  );
  const other = await handshake(refusing);
  assert.deepEqual(await call(other, "requestFullscreen"), {
    error: "requires_gesture",
  });
  assert.deepEqual(await call(other, "exitFullscreen"), { error: "internal" });
  assert.ok(!JSON.stringify(other.inbox).includes("/srv/app.js"));
});

test("close sends the host's code and removes the frame; destroy removes it silently", async (t) => {
  const env = mount(t);
  const guest = await handshake(env);
  assert.throws(() => env.session.close(1000 as 4000), RangeError);
  env.session.close(4010);
  await settle();
  assert.deepEqual(guest.of(2), [[2, { code: 4010 }]]);
  assert.equal(env.iframe.parent, null);
  assert.equal(env.log.stages.at(-1), "closed");

  const quiet = mount(t);
  await handshake(quiet);
  quiet.session.destroy();
  assert.equal(quiet.iframe.parent, null);
  assert.deepEqual(quiet.log.stages, ["connecting", "ready"]);
  assert.equal(quiet.doc.defaultView.listenerCount("message"), 0);
});

test("the game's CLOSE reaches onGuestClose, after the frame is gone", async (t) => {
  const env = mount(t);
  const guest = await handshake(env);
  guest.send([2, { code: 4512, message: "save failed: quota" }]);
  await settle();
  assert.deepEqual(env.log.guestCloses, [4512]);
  assert.deepEqual(env.log.guestMessages, ["save failed: quota"]);
  assert.equal(env.iframe.parent, null);
  assert.equal(env.log.stages.at(-1), "closed");
});

test("without platform and locale in the launch, the page's language and pointer decide", async (t) => {
  const doc = new FakeDocument();
  doc.documentElement.lang = "es";
  Object.assign(doc.defaultView, { matchMedia: () => ({ matches: true }) });
  const env = mount(t, {}, { doc });
  assert.match(
    env.iframe.attributes.get("src")!,
    /&platform=mobile&locale=es&/,
  );
});

/**
 * The owner's development URL (arcade.md 7), mounted by its own player page
 * with `{ developmentUrl: true }`. Its origin may be loopback or carry a
 * port, so the one rule that keeps it off the site is the hostname: never the
 * page's, whatever the port.
 */
const PUBLIC_SITE = "https://uloggd.com";
const LOCAL = "http://localhost:5173";
const DEV: ArcadeFrameOptions = { developmentUrl: true };

function docAt(origin: string) {
  const doc = new FakeDocument();
  Object.assign(doc.defaultView, { location: { origin } });
  return doc;
}

test("a development URL may be loopback or https with a port, never the page's origin or hostname", (t) => {
  for (const [origin, site] of [
    [LOCAL, PUBLIC_SITE],
    ["https://localhost:8443", PUBLIC_SITE],
    ["http://127.0.0.1:8080", PUBLIC_SITE],
    ["http://my-game.localhost:3000", PUBLIC_SITE],
    // Another loopback name than the page's is another site.
    ["http://my-game.localhost:3000", SITE],
    ["https://dev.studio.io:8443", PUBLIC_SITE],
    ["https://dev.studio.io", SITE],
  ]) {
    const env = mount(
      t,
      { entry_url: `${origin}/game/index.html`, origin, mode: "test" },
      { doc: docAt(site), frame: DEV },
    );
    assert.ok(
      env.iframe.attributes
        .get("src")!
        .startsWith(`${origin}/game/index.html?frame_id=${FRAME}&`),
      `${origin} under ${site}`,
    );
  }

  const refuse = (
    origin: string,
    site: string,
    reason = "origin_refused",
    pinned = origin,
  ) => {
    const doc = docAt(site);
    assert.throws(
      () =>
        mount(
          t,
          { entry_url: `${origin}/`, origin },
          { pinned, doc, frame: DEV },
        ),
      (error: unknown) =>
        error instanceof ArcadeMountError && error.reason === reason,
      `${origin} under ${site}`,
    );
    assert.deepEqual(
      doc.created.map((element) => element.tagName),
      ["div"],
      "no iframe was made",
    );
  };
  // The page's own origin, and its hostname on another port or scheme.
  refuse(SITE, SITE);
  refuse(LOCAL, SITE);
  refuse("https://localhost:5173", SITE);
  refuse("http://127.0.0.1:5173", "http://127.0.0.1:3100");
  refuse("https://dev.studio.io:8443", "https://dev.studio.io");
  // Addresses, cleartext on a public host, uloggd and its look-alikes.
  refuse("http://[::1]:5173", PUBLIC_SITE);
  refuse("http://10.0.0.5:3000", PUBLIC_SITE);
  refuse("http://dev.studio.io:8080", PUBLIC_SITE);
  refuse("https://uloggd.com:8443", PUBLIC_SITE);
  refuse("https://media.uloggd.com", PUBLIC_SITE);
  refuse("http://uloggd.localhost:3000", PUBLIC_SITE);
  // The origins must still agree with the pinned one.
  refuse(LOCAL, PUBLIC_SITE, "origin_mismatch", "http://localhost:5174");
  // A page whose own origin cannot be read mounts nothing.
  refuse(LOCAL, "null");
});

test("without the development URL option nothing changes", (t) => {
  for (const frame of [undefined, {}, { developmentUrl: false }]) {
    for (const origin of [
      LOCAL,
      "http://127.0.0.1:8080",
      "https://dev.studio.io:8443",
    ]) {
      const doc = docAt(PUBLIC_SITE);
      assert.throws(
        () => mount(t, { entry_url: `${origin}/`, origin }, { doc, frame }),
        (error: unknown) =>
          error instanceof ArcadeMountError &&
          error.reason === "origin_refused",
        `${origin} with ${JSON.stringify(frame)}`,
      );
    }
    // The E2E fixture still mounts, and a launch asking for local network
    // access gets the usual list.
    const e2e = "http://arcade-fixture.localhost:3201";
    const fixture = mount(
      t,
      {
        entry_url: `${e2e}/game`,
        origin: e2e,
        allow: [
          "autoplay",
          "gamepad",
          `local-network-access ${e2e}`,
          "loopback-network *",
          "local-network-access",
        ],
      },
      { frame },
    );
    assert.equal(
      fixture.iframe.attributes.get("allow"),
      ["autoplay", "gamepad", ...ALLOW_DENIALS].join("; "),
    );
  }
});

test("the frame is delegated loopback access only as a development URL on loopback, and only for its origin", (t) => {
  const greedy = [
    "autoplay",
    "gamepad",
    "local-network-access *",
    "loopback-network *",
    "local-network *",
  ];
  const otherDenials = ALLOW_DENIALS.filter(
    (entry) => entry !== "local-network-access 'none'",
  );
  for (const origin of [
    LOCAL,
    "https://127.0.0.1:8443",
    "http://my-game.localhost:3000",
  ]) {
    const env = mount(
      t,
      { entry_url: `${origin}/`, origin, allow: greedy },
      { doc: docAt(PUBLIC_SITE), frame: DEV },
    );
    const allow = env.iframe.attributesWhenConnected!.get("allow")!;
    assert.equal(
      allow,
      [
        "autoplay",
        "gamepad",
        ...LOOPBACK_GRANTS.map((feature) => `${feature} ${origin}`),
        ...otherDenials,
      ].join("; "),
    );
    // Never the LAN, never a wildcard.
    assert.doesNotMatch(allow, /(^|; )local-network /);
    assert.doesNotMatch(allow, /\*/);
  }
  // Asked for or not, the grant is the host's decision.
  const quiet = mount(
    t,
    { entry_url: `${LOCAL}/`, origin: LOCAL, allow: [] },
    { doc: docAt(PUBLIC_SITE), frame: DEV },
  );
  assert.equal(
    quiet.iframe.attributes.get("allow"),
    [
      ...LOOPBACK_GRANTS.map((feature) => `${feature} ${LOCAL}`),
      ...otherDenials,
    ].join("; "),
  );
  // A development URL on a public host gets what any player frame gets.
  const tunnel = mount(
    t,
    {
      entry_url: "https://dev.studio.io:8443/",
      origin: "https://dev.studio.io:8443",
      allow: greedy,
    },
    { doc: docAt(PUBLIC_SITE), frame: DEV },
  );
  assert.equal(
    tunnel.iframe.attributes.get("allow"),
    ["autoplay", "gamepad", ...ALLOW_DENIALS].join("; "),
  );
});

test("the launch answer's allow list is the one the host builds", async () => {
  // The server's list (`frameAllowFor`) is server-only, so it is read in a
  // child under the react-server condition, like the route probes do.
  // origin, development URL mode, whether loopback access is delegated
  const cases: [string, boolean, boolean][] = [
    [LOCAL, true, true],
    ["https://127.0.0.1:8443", true, true],
    ["http://my-game.localhost:3000", true, true],
    ["https://dev.studio.io:8443", true, false],
    [LOCAL, false, false],
    [GAME, false, false],
    [GAME, true, false],
    ["http://[::1]:5173", true, false],
    ["http://localhost:5173/", true, false],
  ];
  const policy = pathToFileURL(
    path.join(process.cwd(), "src/features/arcade/server/launch-policy.ts"),
  ).href;
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "-e",
      `const { FRAME_ALLOW, frameAllowFor } = await import(process.env.POLICY);
       const cases = JSON.parse(process.env.CASES);
       process.stdout.write(JSON.stringify({
         base: [...FRAME_ALLOW],
         answers: cases.map(([origin, developmentUrl]) => frameAllowFor(origin, { developmentUrl })),
       }));`,
    ],
    {
      env: { ...process.env, POLICY: policy, CASES: JSON.stringify(cases) },
      timeout: 60_000,
    },
  );
  const { base, answers } = JSON.parse(stdout) as {
    base: string[];
    answers: string[][];
  };
  assert.equal(
    base.join("; "),
    ["autoplay", "gamepad", ...ALLOW_DENIALS].join("; "),
  );
  cases.forEach(([origin, developmentUrl, widened], at) => {
    const answer = answers[at];
    const name = `${origin} as a development URL: ${developmentUrl}`;
    assert.equal(
      answer.join("; "),
      frameAllow({ allow: answer }, { developmentUrl, pinnedOrigin: origin }),
      name,
    );
    if (widened)
      assert.deepEqual(
        answer.filter((entry) => !base.includes(entry)),
        LOOPBACK_GRANTS.map((feature) => `${feature} ${origin}`),
        name,
      );
    else assert.deepEqual(answer, base, name);
  });
});
