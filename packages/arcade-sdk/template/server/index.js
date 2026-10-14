// The game's own server: it turns uloggd identity tokens into its own
// sessions, receives uloggd's data events, and serves the built game with
// the recommended headers. Node 20.19+, no dependencies besides the SDK.
//
//   npm run dev:server   with the mock's tokens accepted (--dev)
//   npm run build && npm start
//
// State lives in memory to keep the example short. Run more than one
// instance, or restart often, and it belongs in your database instead.
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ArcadeTokenError,
  verifyEventToken,
  verifyIdentityToken,
} from "@uloggd/arcade-sdk/server";

try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: the environment must carry the variables.
}

const DEV = process.argv.includes("--dev");
const APP_ID = process.env.ULOGGD_APP_ID ?? process.env.VITE_ULOGGD_APP_ID;
const PORT = Number(process.env.PORT) || 8787;
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const MAX_BODY_BYTES = 16 * 1024;
const LOGIN_WINDOW_MS = 5 * 60_000;
/** Logins in progress at once. Anyone can start one, so there is a ceiling. */
const MAX_LOGINS = 10_000;
const SESSION_MS = 24 * 60 * 60_000;

if (!APP_ID) {
  console.error(
    "Set VITE_ULOGGD_APP_ID (or ULOGGD_APP_ID) to your app's id from the developer portal.",
  );
  process.exit(1);
}

const HEADERS = {
  // Only uloggd.com, and the game itself, may frame it.
  "content-security-policy": "frame-ancestors https://uloggd.com 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  ...(DEV
    ? {}
    : { "strict-transport-security": "max-age=31536000; includeSubDomains" }),
};

/** Logins in progress: ticket -> the nonce issued for it. Each is used once. */
const logins = new Map();
/** Token ids already accepted, until they expire. Never deduplicate by the token string. */
const seenTokens = new Map();
/** Your sessions: bearer token -> the player. At most 24 h; verify a new token after. */
const sessions = new Map();
/** What the game keeps per player, by uloggd's pairwise id. */
const players = new Map();
/** Data events already applied (uloggd retries until it gets a 2xx). */
const seenEvents = new Set();

const randomToken = (bytes) => randomBytes(bytes).toString("base64url");

function forget(map, now = Date.now()) {
  for (const [key, value] of map)
    if ((value.expiresAt ?? value) < now) map.delete(key);
}

function send(response, status, body) {
  response.writeHead(status, {
    ...HEADERS,
    "cache-control": "no-store",
    ...(body === undefined ? {} : { "content-type": "application/json" }),
  });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readJson(request) {
  if (!(request.headers["content-type"] ?? "").startsWith("application/json"))
    return null;
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

/**
 * POST /session, in two steps.
 *   {}               -> {ticket, nonce}: a login starts; the game asks uloggd for a token with this nonce.
 *   {ticket, token}  -> {session, player, expiresAt}: the token is verified against that nonce, once.
 * The ticket binds the nonce to the client that asked for it, so a token
 * stolen in between is useless to anyone else.
 *
 * Anyone may start a login, and each holds a ticket for 5 minutes, so the
 * example refuses new ones past MAX_LOGINS. A real server also rate-limits
 * this endpoint per client.
 */
async function session(request, response) {
  const body = await readJson(request);
  if (!body) return send(response, 400, { error: "invalid_body" });
  forget(logins);
  if (body.ticket === undefined && body.token === undefined) {
    if (logins.size >= MAX_LOGINS)
      return send(response, 503, { error: "busy" });
    const ticket = randomToken(32);
    const nonce = randomToken(24);
    logins.set(ticket, { nonce, expiresAt: Date.now() + LOGIN_WINDOW_MS });
    return send(response, 200, { ticket, nonce });
  }
  const login =
    typeof body.ticket === "string" ? logins.get(body.ticket) : undefined;
  if (!login || typeof body.token !== "string")
    return send(response, 401, { error: "login_expired" });
  logins.delete(body.ticket);
  try {
    const identity = await verifyIdentityToken(body.token, {
      appId: APP_ID,
      nonce: login.nonce,
      // The mock's tokens prove nothing: accept them only while developing.
      allowMock: DEV,
    });
    forget(seenTokens);
    if (seenTokens.has(identity.id))
      return send(response, 401, { error: "token_reused" });
    // The verifier accepts a token until 60 s (its clock skew) past its
    // expiry, so its id is remembered at least that long.
    seenTokens.set(identity.id, identity.expiresAt.getTime() + 60_000);
    const player = players.get(identity.subject) ?? { progress: 0 };
    player.nickname = identity.nickname;
    players.set(identity.subject, player);
    const token = randomToken(32);
    const expiresAt = Date.now() + SESSION_MS;
    forget(sessions);
    sessions.set(token, { subject: identity.subject, expiresAt });
    return send(response, 200, {
      session: token,
      player: { id: identity.subject, nickname: identity.nickname },
      expiresAt: new Date(expiresAt).toISOString(),
    });
  } catch (error) {
    if (error instanceof ArcadeTokenError) {
      console.warn(`identity token refused: ${error.code}`);
      return send(response, error.code === "jwks_unavailable" ? 503 : 401, {
        error: error.code,
      });
    }
    throw error;
  }
}

/**
 * POST /uloggd-events, your release's data events URL. uloggd tells you when
 * a player revokes, forgets the game, renames or deletes the account; repeat
 * the change in your data within 15 days. Answer 2xx within 5 s, or uloggd
 * retries.
 */
async function dataEvent(request, response) {
  const body = await readJson(request);
  if (!body || typeof body.event_token !== "string")
    return send(response, 400, { error: "invalid_body" });
  try {
    const event = await verifyEventToken(body.event_token, { appId: APP_ID });
    if (!seenEvents.has(event.id)) {
      seenEvents.add(event.id);
      if (event.event === "nickname_changed") {
        const player = players.get(event.subject);
        if (player) player.nickname = event.nickname;
      } else {
        // grant_revoked, grant_forgotten, account_deleted: delete what you
        // hold about this player, and end their sessions.
        players.delete(event.subject);
        for (const [token, open] of sessions)
          if (open.subject === event.subject) sessions.delete(token);
      }
      console.log(`data event ${event.event} applied`);
    }
    return send(response, 204);
  } catch (error) {
    if (error instanceof ArcadeTokenError) {
      console.warn(`event token refused: ${error.code}`);
      return send(response, error.code === "jwks_unavailable" ? 503 : 400, {
        error: error.code,
      });
    }
    throw error;
  }
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".wasm": "application/wasm",
  ".ico": "image/x-icon",
};

async function staticFile(request, response) {
  let path;
  try {
    path = decodeURIComponent(
      new URL(request.url, "http://localhost").pathname,
    );
  } catch {
    return send(response, 400, { error: "invalid_path" });
  }
  const file = normalize(join(DIST, path === "/" ? "index.html" : path));
  if (!file.startsWith(DIST.endsWith(sep) ? DIST : DIST + sep))
    return send(response, 404, { error: "not_found" });
  try {
    const content = await readFile(file);
    response.writeHead(200, {
      ...HEADERS,
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    });
    response.end(content);
  } catch {
    send(response, 404, { error: "not_found" });
  }
}

createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  const handler =
    request.method === "POST" && path === "/session"
      ? session
      : request.method === "POST" && path === "/uloggd-events"
        ? dataEvent
        : request.method === "GET" || request.method === "HEAD"
          ? staticFile
          : null;
  if (!handler) return send(response, 405, { error: "method_not_allowed" });
  handler(request, response).catch((error) => {
    console.error(error);
    if (!response.headersSent) send(response, 500, { error: "internal" });
  });
}).listen(PORT, () => {
  console.log(
    `listening on http://localhost:${PORT}${DEV ? " (dev: mock tokens accepted)" : ""}`,
  );
});
