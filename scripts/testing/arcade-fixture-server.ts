import { randomBytes } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * The three outside origins the Arcade browser specs need (arcade.md 12),
 * served on loopback only:
 *
 * - the developer, `http://arcade-fixture.localhost:3201`: a game page built
 *   on the SDK from `packages/arcade-sdk/src`, the proof file, a
 *   `frame-ancestors` that admits the site under test, and a backend that
 *   issues nonces, verifies identity tokens against the site's JWKS with the
 *   SDK's `./server` and records data events;
 * - the attacker, `http://arcade-evil.localhost:3202`: where a redirect is
 *   sent, and the page that opens uloggd with `window.open`. It can also
 *   serve the game, for a spec that needs a second app (one app per origin).
 * - the developer's own machine, `http://arcade-dev.localhost:3203`, for the
 *   development URL (arcade.md 7): the same game and backend, but no proof
 *   file, and not in `ARCADE_E2E_ORIGINS`, so no release can ever name or
 *   claim it. Only a development URL opens it, as only a development URL
 *   would open a game on someone's laptop.
 *
 * All three are cross-site to `http://localhost:3100`. Browsers resolve
 * `*.localhost` to loopback by themselves, and so does Windows; each origin
 * listens on 127.0.0.1 and ::1.
 *
 * Each spec drives it over HTTP (`tests/e2e/fixtures/arcade.ts`):
 * `POST /__control` names an origin's apps (the first is the app its game
 * says it is and whose tokens its backend verifies; the developer and the
 * attacker also list them in their proof file) and gives a scenario its
 * behaviour, and `GET /__events` reads what happened. A scenario is a path,
 * `/s/<id>/`, so specs running at once never share a behaviour; the bare `/`
 * is the scenario "root". State is in memory and lives as long as the
 * process.
 *
 *   node --import tsx scripts/testing/arcade-fixture-server.ts
 *
 * Started by Playwright's config with the site, which reuses one already
 * running: a fixture server started before the third origin existed serves
 * only 3201 and 3202, so stop it and let Playwright start this one (or
 * start it again by hand). Nothing here reads an environment file or holds
 * a secret.
 */

export const SITE_ORIGIN = "http://localhost:3100";
export const DEVELOPER = {
  origin: "http://arcade-fixture.localhost:3201",
  port: 3201,
} as const;
export const ATTACKER = {
  origin: "http://arcade-evil.localhost:3202",
  port: 3202,
} as const;
export const LOCAL = {
  origin: "http://arcade-dev.localhost:3203",
  port: 3203,
} as const;
const JWKS_URL = `${SITE_ORIGIN}/api/v1/arcade/jwks`;

export const BEHAVIOURS = [
  // Handshake at once, then wait for clicks.
  "normal",
  // Handshake after 3 s, so a spec can see the cover first.
  "slow-handshake",
  // Load and never handshake.
  "no-handshake",
  // Answer the entry URL with a 302 to the attacker.
  "redirect-evil",
  // Navigate the frame to another page of the same origin after READY.
  "self-navigate",
  // Reload the frame once after READY.
  "reload",
  // Post 50 messages to the parent before any handshake.
  "flood",
  // Send 300 commands at once after READY.
  "flood-commands",
  // Handshake with a frame id that is not the one in the URL.
  "wrong-frame-id",
  // After READY, frame a uloggd page and a uloggd API answer.
  "frame-uloggd",
] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];
type Role = "developer" | "attacker" | "local";

/**
 * Whether an origin serves the proof file a check reads. Kept apart from the
 * apps an origin names: the local origin has none to serve, yet its game
 * still says which app it is and its backend still verifies that app's
 * tokens.
 */
const SERVES_PROOF: Record<Role, boolean> = {
  developer: true,
  attacker: true,
  local: false,
};
const noApps = (): Record<Role, string[]> => ({
  developer: [],
  attacker: [],
  local: [],
});

export type FixtureEvent = {
  seq: number;
  at: number;
  origin: Role;
  scenario: string | null;
  kind: string;
  data: unknown;
};

const state = {
  apps: noApps(),
  scenarios: new Map<string, Behaviour>(),
  nonces: new Map<string, { sid: string; scenario: string; used: boolean }>(),
  events: [] as FixtureEvent[],
  dataEventStatus: 204,
  seq: 0,
};
const MAX_EVENTS = 5000;
const MAX_BODY = 64 * 1024;
const SCENARIO = /^[A-Za-z0-9_-]{1,64}$/;

function record(
  origin: Role,
  scenario: string | null,
  kind: string,
  data: unknown,
) {
  state.events.push({
    seq: ++state.seq,
    at: Date.now(),
    origin,
    scenario,
    kind,
    data,
  });
  if (state.events.length > MAX_EVENTS) state.events.shift();
}

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const SDK_CLIENT = path.join(root, "packages/arcade-sdk/src/client.ts");
const SDK_SERVER = path.join(root, "packages/arcade-sdk/src/server/index.ts");

/** The SDK's client, bundled for the browser once. */
let bundle: Promise<string> | null = null;
function sdkBundle() {
  bundle ??= import("esbuild")
    .then(({ build }) =>
      build({
        entryPoints: [SDK_CLIENT],
        bundle: true,
        format: "esm",
        platform: "browser",
        target: "es2020",
        write: false,
        logLevel: "silent",
      }),
    )
    .then((result) => result.outputFiles[0].text)
    .catch((error: Error) => {
      // Served as a module that fails, so the page records why.
      const reason = JSON.stringify(`SDK bundle failed: ${error.message}`);
      return `throw new Error(${reason});`;
    });
  return bundle;
}

type Verifier = {
  verifyIdentityToken(
    token: string,
    options: {
      appId: string;
      nonce: string;
      jwksUrl: string;
      allowTestMode: boolean;
    },
  ): Promise<Record<string, unknown>>;
  verifyEventToken(
    token: string,
    options: { appId: string; jwksUrl: string },
  ): Promise<Record<string, unknown>>;
};
/** The SDK's `./server`, as a game server would use it. */
const verifier = () =>
  import(pathToFileURL(SDK_SERVER).href) as Promise<Verifier>;

function send(
  response: http.ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(body);
}
const json = (response: http.ServerResponse, status: number, body: unknown) =>
  send(response, status, JSON.stringify(body), {
    "Content-Type": "application/json",
  });

function readBody(request: http.IncomingMessage) {
  return new Promise<unknown>((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    request.on("end", () => {
      if (size > MAX_BODY) return resolve(null);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        resolve(null);
      }
    });
    request.on("error", () => resolve(null));
  });
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
/** JSON inside a <script>: nothing in it may close the element. */
const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * The game. Its buttons are what the specs click inside the frame; each
 * outcome is posted to `/api/record`, so the spec reads it from the events
 * rather than from a cross-origin frame.
 */
function gamePage(role: Role, scenario: string, behaviour: Behaviour) {
  const config = {
    role,
    scenario,
    behaviour,
    appId: state.apps[role][0] ?? null,
    hostOrigin: SITE_ORIGIN,
    site: SITE_ORIGIN,
    attacker: ATTACKER.origin,
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Arcade fixture game</title>
<style>
  body { font: 16px system-ui, sans-serif; margin: 0; padding: 16px; background: #10131a; color: #e8ecf3; }
  button { margin: 4px; padding: 8px 12px; font: inherit; }
  iframe { width: 280px; height: 120px; border: 1px solid #555; }
</style>
</head>
<body data-scenario="${escapeHtml(scenario)}" data-behaviour="${behaviour}">
<h1 id="game-title">Arcade fixture game</h1>
<p id="status">loading</p>
<div>
  <button id="authorize" type="button">Authorize</button>
  <button id="identity" type="button">Verify identity</button>
  <button id="sdk-fullscreen" type="button">Fullscreen through the SDK</button>
  <button id="close" type="button">Close</button>
</div>
<div>
  <button id="try-open" type="button">window.open</button>
  <button id="try-top" type="button">top.location</button>
  <button id="try-alert" type="button">alert</button>
  <button id="try-fullscreen" type="button">element fullscreen</button>
</div>
<div id="nested"></div>
<script type="module">
const config = ${scriptJson(config)};
const sid = crypto.randomUUID();
const status = document.getElementById("status");
const record = (kind, data = null) =>
  fetch("/api/record", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: config.scenario, kind, data }),
    keepalive: true,
  }).catch(() => {});
const post = async (path, body) => {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
};
const describe = (error) => ({ name: error?.name ?? null, code: error?.code ?? null, message: String(error?.message ?? error) });
const say = (text) => { status.textContent = text; };
addEventListener("error", (event) => record("page-error", { message: event.message }));
const params = Object.fromEntries(new URLSearchParams(location.search));
record("loaded", { path: location.pathname, params, referrer: document.referrer });

// What the game tries that the frame must not allow. Each runs on a click,
// so the frame has user activation and only the sandbox can be what stops it.
document.getElementById("try-open").onclick = () => {
  let opened = null;
  try { opened = window.open(config.attacker + "/landed?scenario=" + config.scenario + "&via=window-open", "_blank"); }
  catch (error) { return record("escape", { kind: "window.open", threw: describe(error) }); }
  record("escape", { kind: "window.open", returned: opened ? "window" : null });
};
document.getElementById("try-top").onclick = () => {
  try { top.location.href = config.attacker + "/landed?scenario=" + config.scenario + "&via=top-location"; record("escape", { kind: "top.location", threw: null }); }
  catch (error) { record("escape", { kind: "top.location", threw: describe(error) }); }
};
document.getElementById("try-alert").onclick = () => {
  const started = performance.now();
  try { alert("fixture alert"); record("escape", { kind: "alert", threw: null, blockedMs: Math.round(performance.now() - started) }); }
  catch (error) { record("escape", { kind: "alert", threw: describe(error) }); }
};
document.getElementById("try-fullscreen").onclick = async () => {
  try { await document.documentElement.requestFullscreen(); record("escape", { kind: "fullscreen", fullscreen: Boolean(document.fullscreenElement) }); }
  catch (error) { record("escape", { kind: "fullscreen", threw: describe(error) }); }
};

if (config.behaviour === "no-handshake") {
  say("loaded, no handshake");
} else if (config.behaviour === "flood") {
  for (let index = 0; index < 50; index += 1) parent.postMessage(["flood", index], config.hostOrigin);
  record("flooded", { messages: 50 });
  say("flooded");
} else if (config.behaviour === "wrong-frame-id") {
  parent.postMessage([0, { v: 1, appId: config.appId, frameId: "A".repeat(22), sdkVersion: "0.1.0" }], config.hostOrigin);
  record("handshake-sent", { frameId: "wrong" });
  say("wrong frame id sent");
} else {
  if (config.behaviour === "slow-handshake") await new Promise((done) => setTimeout(done, 3000));
  let arcade;
  try {
    const { createArcadeSDK } = await import("/sdk.js");
    arcade = createArcadeSDK({ appId: config.appId, hostOrigin: config.hostOrigin });
    const ready = await arcade.ready();
    record("ready", { context: ready.context ?? null, commands: ready.commands ?? null });
    say("ready");
  } catch (error) {
    record("ready-failed", describe(error));
    say("not ready");
  }
  if (arcade) {
    document.getElementById("authorize").onclick = async () => {
      try { record("authorized", await arcade.commands.authorize({ scopes: ["identify"] })); }
      catch (error) { record("authorize-failed", describe(error)); }
    };
    document.getElementById("identity").onclick = async () => {
      try {
        const { nonce } = await post("/api/nonce", { sid, scenario: config.scenario });
        const { token } = await arcade.commands.getIdentityToken({ nonce });
        const verdict = await post("/api/session", { sid, scenario: config.scenario, nonce, token });
        say(verdict.ok ? "verified " + verdict.nickname : "refused " + verdict.error);
      } catch (error) { record("identity-failed", describe(error)); }
    };
    document.getElementById("sdk-fullscreen").onclick = async () => {
      try { record("sdk-fullscreen", await arcade.commands.requestFullscreen()); }
      catch (error) { record("sdk-fullscreen-failed", describe(error)); }
    };
    document.getElementById("close").onclick = () => arcade.close({ code: 1000 });
    if (config.behaviour === "self-navigate" && !location.pathname.endsWith("/elsewhere"))
      setTimeout(() => { record("navigating"); location.href = "/s/" + config.scenario + "/elsewhere"; }, 500);
    if (config.behaviour === "reload" && !sessionStorage.getItem("reloaded-" + config.scenario)) {
      sessionStorage.setItem("reloaded-" + config.scenario, "1");
      setTimeout(() => { record("reloading"); location.reload(); }, 500);
    }
    if (config.behaviour === "flood-commands") {
      // Said before the flood, as nothing after it can be: the host removes
      // the frame in the same task as the close, so this document is gone
      // before its own commands settle. allSettled only keeps their
      // refusals from going unhandled until then.
      record("flood-commands-sent", { commands: 300 });
      await Promise.allSettled(Array.from({ length: 300 }, () => arcade.commands.getGame()));
    }
    if (config.behaviour === "frame-uloggd") {
      const nested = document.getElementById("nested");
      for (const [id, src] of [["uloggd-page", config.site + "/pt-BR"], ["uloggd-api", config.site + "/api/v1/me"]]) {
        const frame = document.createElement("iframe");
        frame.id = id;
        frame.src = src;
        frame.addEventListener("load", () => record("nested-load", { id }));
        nested.append(frame);
      }
      // Credentials included: a uloggd cookie reaching uloggd from here would
      // be the session leaking into a third-party context.
      fetch(config.site + "/api/v1/me", { credentials: "include" })
        .then((response) => record("nested-fetch", { type: response.type, status: response.status }))
        .catch((error) => record("nested-fetch", { failed: describe(error) }));
    }
  }
}
</script>
</body>
</html>`;
}

/** A page outside any frame that opens uloggd and later tries to steer it. */
function openerPage(role: Role, scenario: string, target: string) {
  const config = { role, scenario, target, attacker: ATTACKER.origin };
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Arcade fixture opener</title></head>
<body>
<button id="open" type="button">Open uloggd</button>
<button id="navigate" type="button">Send it elsewhere</button>
<button id="inspect" type="button">Inspect</button>
<script type="module">
const config = ${scriptJson(config)};
const record = (kind, data = null) =>
  fetch("/api/record", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scenario: config.scenario, kind, data }),
    keepalive: true,
  }).catch(() => {});
let opened = null;
document.getElementById("open").onclick = () => {
  // No noopener on purpose: the uloggd page itself has to sever the link.
  opened = window.open(config.target, "_blank");
  record("opened", { returned: Boolean(opened) });
};
document.getElementById("navigate").onclick = () => {
  try { opened.location.href = config.attacker + "/landed?scenario=" + config.scenario + "&via=opener"; record("steer", { threw: null, closed: opened.closed }); }
  catch (error) { record("steer", { threw: String(error?.message ?? error), closed: opened?.closed ?? null }); }
};
document.getElementById("inspect").onclick = () => record("inspect", { closed: opened?.closed ?? null });
</script>
</body>
</html>`;
}

function landedPage(scenario: string | null) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Attacker page</title></head><body><h1 id="attacker">Attacker page</h1><p>${escapeHtml(scenario ?? "")}</p></body></html>`;
}

const pinned = (role: Role) => ({
  "Content-Type": "text/html; charset=utf-8",
  // The site under test may frame the game, and so may the game itself.
  "Content-Security-Policy": `frame-ancestors ${SITE_ORIGIN} 'self'`,
  "X-Fixture-Role": role,
});

async function handle(
  role: Role,
  request: http.IncomingMessage,
  response: http.ServerResponse,
) {
  const url = new URL(request.url ?? "/", `http://fixture.localhost`);
  const { pathname } = url;
  const method = request.method ?? "GET";

  if (pathname === "/__health") return send(response, 200, "ok");

  if (pathname === "/__control" && method === "POST") {
    const body = (await readBody(request)) as {
      apps?: unknown;
      scenario?: unknown;
      behaviour?: unknown;
      dataEventStatus?: unknown;
      reset?: unknown;
    } | null;
    if (!body) return json(response, 400, { error: "a JSON body" });
    if (body.reset === true) {
      state.scenarios.clear();
      state.nonces.clear();
      state.events.length = 0;
      state.dataEventStatus = 204;
      state.apps = noApps();
    }
    if (body.apps !== undefined) {
      if (
        !Array.isArray(body.apps) ||
        !body.apps.every((app) => typeof app === "string")
      )
        return json(response, 400, { error: "apps: a list of app ids" });
      state.apps[role] = body.apps as string[];
    }
    if (body.scenario !== undefined) {
      if (typeof body.scenario !== "string" || !SCENARIO.test(body.scenario))
        return json(response, 400, { error: "scenario: [A-Za-z0-9_-]{1,64}" });
      if (!BEHAVIOURS.includes(body.behaviour as Behaviour))
        return json(response, 400, {
          error: `behaviour: ${BEHAVIOURS.join(", ")}`,
        });
      state.scenarios.set(body.scenario, body.behaviour as Behaviour);
    }
    if (body.dataEventStatus !== undefined) {
      const status = Number(body.dataEventStatus);
      if (!Number.isInteger(status) || status < 200 || status > 599)
        return json(response, 400, {
          error: "dataEventStatus: an HTTP status",
        });
      state.dataEventStatus = status;
    }
    return json(response, 200, {
      apps: state.apps,
      scenarios: Object.fromEntries(state.scenarios),
      dataEventStatus: state.dataEventStatus,
    });
  }

  if (pathname === "/__events" && method === "GET") {
    const scenario = url.searchParams.get("scenario");
    const kind = url.searchParams.get("kind");
    const after = Number(url.searchParams.get("after") ?? 0);
    return json(response, 200, {
      events: state.events.filter(
        (event) =>
          event.seq > after &&
          (scenario === null || event.scenario === scenario) &&
          (kind === null || event.kind === kind),
      ),
    });
  }

  // The local origin has no proof file at all, so a check of it fails even
  // if the URL rules ever let a release name it.
  if (pathname === "/.well-known/uloggd-arcade.json")
    return SERVES_PROOF[role]
      ? send(response, 200, JSON.stringify({ apps: state.apps[role] }), {
          "Content-Type": "application/json",
        })
      : send(response, 404, "not found");

  if (pathname === "/sdk.js")
    return send(response, 200, await sdkBundle(), {
      "Content-Type": "text/javascript; charset=utf-8",
    });

  if (pathname === "/api/record" && method === "POST") {
    const body = (await readBody(request)) as {
      scenario?: unknown;
      kind?: unknown;
      data?: unknown;
    } | null;
    if (body && typeof body.kind === "string" && body.kind.length <= 64)
      record(
        role,
        typeof body.scenario === "string" ? body.scenario : null,
        body.kind,
        body.data ?? null,
      );
    return send(response, 204, "");
  }

  if (pathname === "/api/nonce" && method === "POST") {
    const body = (await readBody(request)) as {
      sid?: unknown;
      scenario?: unknown;
    } | null;
    if (typeof body?.sid !== "string" || typeof body.scenario !== "string")
      return json(response, 400, { error: "sid and scenario" });
    const nonce = randomBytes(24).toString("base64url");
    state.nonces.set(nonce, {
      sid: body.sid,
      scenario: body.scenario,
      used: false,
    });
    return json(response, 200, { nonce });
  }

  if (pathname === "/api/session" && method === "POST") {
    const body = (await readBody(request)) as {
      sid?: unknown;
      scenario?: unknown;
      nonce?: unknown;
      token?: unknown;
    } | null;
    const scenario = typeof body?.scenario === "string" ? body.scenario : null;
    const issued =
      typeof body?.nonce === "string"
        ? state.nonces.get(body.nonce)
        : undefined;
    // What the docs ask of a game server: a nonce it issued, for this
    // session, accepted once.
    if (!issued || issued.sid !== body?.sid || issued.used) {
      record(role, scenario, "identity", { ok: false, error: "nonce_unknown" });
      return json(response, 200, { ok: false, error: "nonce_unknown" });
    }
    issued.used = true;
    const appId = state.apps[role][0];
    try {
      const identity = await (
        await verifier()
      ).verifyIdentityToken(String(body?.token), {
        appId,
        nonce: body!.nonce as string,
        jwksUrl: JWKS_URL,
        allowTestMode: true,
      });
      const verdict = { ok: true, appId, ...identity };
      record(role, scenario, "identity", verdict);
      return json(response, 200, verdict);
    } catch (error) {
      const verdict = {
        ok: false,
        error: (error as { code?: string }).code ?? (error as Error).message,
      };
      record(role, scenario, "identity", verdict);
      return json(response, 200, verdict);
    }
  }

  if (pathname === "/uloggd-events" && method === "POST") {
    const body = (await readBody(request)) as { event_token?: unknown } | null;
    const appId = state.apps[role][0];
    try {
      const event = await (
        await verifier()
      ).verifyEventToken(String(body?.event_token), {
        appId,
        jwksUrl: JWKS_URL,
      });
      record(role, null, "data_event", { ok: true, appId, ...event });
    } catch (error) {
      record(role, null, "data_event", {
        ok: false,
        error: (error as { code?: string }).code ?? (error as Error).message,
      });
    }
    return send(response, state.dataEventStatus, "");
  }

  if (pathname === "/open-uloggd" && method === "GET") {
    const target = url.searchParams.get("target") ?? "";
    const scenario = url.searchParams.get("scenario") ?? "opener";
    if (!target.startsWith(`${SITE_ORIGIN}/`) || !SCENARIO.test(scenario))
      return send(
        response,
        400,
        "target must be a page of the site under test",
      );
    return send(response, 200, openerPage(role, scenario, target), {
      "Content-Type": "text/html; charset=utf-8",
    });
  }

  // The game: `/` is the scenario "root", `/s/<id>/...` the scenario <id>.
  const game = /^\/(?:s\/([A-Za-z0-9_-]{1,64})(?:\/.*)?)?$/.exec(pathname);
  if (game && method === "GET") {
    const scenario = game[1] ?? "root";
    const behaviour = state.scenarios.get(scenario) ?? "normal";
    record(role, scenario, "request", { path: pathname, query: url.search });
    if (behaviour === "redirect-evil")
      return send(response, 302, "", {
        Location: `${ATTACKER.origin}/landed?scenario=${scenario}&via=redirect`,
      });
    return send(
      response,
      200,
      gamePage(role, scenario, behaviour),
      pinned(role),
    );
  }

  // Anything else on the attacker is its landing page, and every visit is
  // what a spec checks never happened.
  if (role === "attacker" && method === "GET") {
    const scenario = url.searchParams.get("scenario");
    record(role, scenario, "attacker-visit", {
      path: pathname,
      via: url.searchParams.get("via"),
    });
    return send(response, 200, landedPage(scenario), {
      "Content-Type": "text/html; charset=utf-8",
    });
  }

  return send(response, 404, "not found");
}

/** Starts the three origins; resolves with a function that stops them. */
export async function startArcadeFixtureServer() {
  const servers: http.Server[] = [];
  for (const [role, port] of [
    ["developer", DEVELOPER.port],
    ["attacker", ATTACKER.port],
    ["local", LOCAL.port],
  ] as const)
    for (const host of ["127.0.0.1", "::1"]) {
      const server = http.createServer((request, response) => {
        handle(role, request, response).catch((error: Error) => {
          record(role, null, "fixture-error", { message: error.message });
          if (!response.headersSent) send(response, 500, "fixture error");
          else response.end();
        });
      });
      const listening = await new Promise<boolean>((resolve, reject) => {
        server.once("error", (error: NodeJS.ErrnoException) =>
          // A machine without IPv6 still serves the IPv4 half.
          host === "::1" && error.code === "EADDRNOTAVAIL"
            ? resolve(false)
            : reject(error),
        );
        server.listen(port, host, () => resolve(true));
      });
      if (listening) servers.push(server);
    }
  return () =>
    Promise.all(
      servers.map(
        (server) => new Promise<void>((done) => server.close(() => done())),
      ),
    );
}

// Run directly (not imported): start, and stop cleanly on a signal. No
// top-level await, because tsx loads a .ts script in this package as CommonJS.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  startArcadeFixtureServer().then(
    (stop) => {
      console.log(
        `Arcade fixture: ${DEVELOPER.origin} (developer), ${ATTACKER.origin} (attacker), ${LOCAL.origin} (local)`,
      );
      const quit = () => void stop().then(() => process.exit(0));
      process.on("SIGINT", quit);
      process.on("SIGTERM", quit);
    },
    (error: Error) => {
      console.error(`Arcade fixture could not start: ${error.message}`);
      process.exit(1);
    },
  );
