import { mock } from "node:test";
import assert from "node:assert/strict";
import { createHash, verify, constants, createPublicKey } from "node:crypto";
import { makeTestCertificate } from "./test-certificate.mts";

/**
 * Runs the Xbox link end to end for `tests/unit/integrations/xbox/xbox-link.test.mts`,
 * with Microsoft and Xbox answered by a fake `fetch` and nothing real behind
 * it: no credential, no network. A child process because the module mocks
 * must be in place before the routes are imported, and the integrations are
 * `server-only` (resolved under the react-server condition).
 *
 * Only the edges are replaced: the session, the database calls and the
 * Redis claim. The routes, the certificate assertion, the sealing, the
 * Microsoft and Xbox clients and the cookies are the real ones. Prints one
 * JSON line: each check's name and whether it held.
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
let signedIn = A;

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let answer: (call: Call) => Response | Promise<Response> = () =>
  new Response(null, { status: 599 });
globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const call = { url: String(input), init };
  calls.push(call);
  return answer(call);
}) as typeof fetch;

const connected: Array<{ owner: string; player: unknown; token: unknown }> = [];
let connectError: { code: string | null; message: string } | null = null;
const claimed = new Set<string>();
type Claim = {
  outcome: "claimed" | "busy" | "missing";
  xuid: string | null;
  sealed_token: string | null;
  token_key: string | null;
};
const NO_CLAIM: Claim = {
  outcome: "missing",
  xuid: null,
  sealed_token: null,
  token_key: null,
};
let claim: Claim = NO_CLAIM;
const recorded: unknown[] = [];
const reconnected: string[] = [];

mock.module("@/server/auth/session", {
  namedExports: {
    getAuthSession: async () => ({ user: { id: signedIn }, session: {} }),
  },
});
mock.module("@/features/auth/mfa-challenge", {
  namedExports: { mfaChallengeRequired: () => false },
});
mock.module("@/features/connections/server/xbox-state", {
  namedExports: {
    claimXboxState: async (nonce: string) => {
      if (claimed.has(nonce)) return false;
      claimed.add(nonce);
      return true;
    },
  },
});
mock.module("@/features/connections/server/xbox-connection", {
  namedExports: {
    connectXbox: async (
      owner: { id: string },
      player: unknown,
      token: unknown,
    ) => {
      connected.push({ owner: owner.id, player, token });
      return { data: connectError ? null : {}, error: connectError };
    },
    claimXboxSync: async () => claim,
    recordXboxSync: async (
      _owner: unknown,
      player: unknown,
      token: unknown,
    ) => {
      recorded.push({ player, token });
    },
    markXboxReconnect: async (
      owner: { id: string },
      failedToken: string | null,
    ) => {
      reconnected.push(`${owner.id}:${failedToken}`);
    },
  },
});

const current = makeTestCertificate();
const previous = makeTestCertificate();
const tokenKey = Buffer.alloc(32, 7).toString("base64");
const oldKey = Buffer.alloc(32, 9).toString("base64");
process.env.BETTER_AUTH_URL = "https://uloggd.com";
process.env.NEXT_PUBLIC_SITE_URL = "https://uloggd.com";
process.env.XBOX_CLIENT_ID = "11111111-2222-3333-4444-555555555555";
process.env.XBOX_CERTIFICATE = current.certificatePem;
// One-line form, as a .env file holds it.
process.env.XBOX_PRIVATE_KEY = current.privateKeyPem.replace(/\n/g, "\\n");
process.env.XBOX_TOKEN_KEYS = `k2:${tokenKey},k1:${oldKey}`;

const { NextRequest } = await import("next/server");
const assertion = await import("@/integrations/xbox/client-assertion");
const seal = await import("@/integrations/xbox/token-seal");
const config = await import("@/integrations/xbox/xbox-config");
const oauth = await import("@/integrations/xbox/microsoft-oauth");
const services = await import("@/integrations/xbox/xbox-services");
const sync = await import("@/features/connections/server/xbox-sync");
const connectRoute = await import("@/app/api/xbox/connect/route");
const callbackRoute = await import("@/app/api/xbox/callback/route");

const results: Array<{ name: string; ok: boolean; error?: string }> = [];
async function check(name: string, run: () => unknown) {
  calls = [];
  try {
    await run();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({
      name,
      ok: false,
      error: String((error as Error)?.message ?? error).slice(0, 600),
    });
  }
}

const b64json = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const future = new Date(Date.now() + 3_600_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();
const XUID = "2533274791381930";

/** Microsoft and Xbox, answering the happy path unless told otherwise. */
function world(
  over: Partial<
    Record<"token" | "user" | "xsts" | "profile", (call: Call) => Response>
  > = {},
) {
  return (call: Call) => {
    if (call.url === oauth.MICROSOFT_TOKEN)
      return (
        over.token ??
        (() =>
          json({
            token_type: "Bearer",
            scope: "XboxLive.signin XboxLive.offline_access",
            expires_in: 3600,
            access_token: "ms-access",
            refresh_token: "ms-refresh-2",
          }))
      )(call);
    if (call.url === services.XBOX_USER_AUTHENTICATE)
      return (
        over.user ??
        (() =>
          json({
            IssueInstant: new Date().toISOString(),
            NotAfter: future,
            Token: "user-token",
            DisplayClaims: { xui: [{ uhs: "1234" }] },
          }))
      )(call);
    if (call.url === services.XBOX_XSTS_AUTHORIZE)
      return (
        over.xsts ??
        (() =>
          json({
            IssueInstant: new Date().toISOString(),
            NotAfter: future,
            Token: "xsts-token",
            DisplayClaims: {
              xui: [{ uhs: "1234", xid: XUID, gtg: "Old Tag" }],
            },
          }))
      )(call);
    if (call.url === services.XBOX_PROFILE_SETTINGS)
      return (
        over.profile ??
        (() =>
          json({
            profileUsers: [
              {
                id: XUID,
                settings: [
                  { id: "Gamertag", value: "Major Nelson" },
                  {
                    id: "GameDisplayPicRaw",
                    value:
                      "http://images-eds.xboxlive.com/image?url=abc&format=png",
                  },
                ],
              },
            ],
          }))
      )(call);
    return new Response(null, { status: 404 });
  };
}
const formOf = (call: Call) => new URLSearchParams(String(call.init.body));
const headerOf = (call: Call, name: string) =>
  new Headers(call.init.headers).get(name);

// ---------------------------------------------------------------- assertion
await check(
  "assertion: PS256 with x5t#S256 and Microsoft's claims, verifiable with the certificate",
  () => {
    const credential = config.xboxConfig()!.credentials[0];
    const now = Date.UTC(2026, 11, 5, 12);
    const jwt = assertion.clientAssertion(
      credential,
      "client-id",
      oauth.MICROSOFT_TOKEN,
      now,
    );
    const [h, p, s] = jwt.split(".");
    const header = b64json(h);
    const payload = b64json(p);
    assert.deepEqual(header, {
      alg: "PS256",
      typ: "JWT",
      "x5t#S256": createHash("sha256").update(current.der).digest("base64url"),
    });
    assert.equal(payload.aud, oauth.MICROSOFT_TOKEN);
    assert.equal(payload.iss, "client-id");
    assert.equal(payload.sub, "client-id");
    assert.match(payload.jti, /^[0-9a-f-]{36}$/);
    assert.equal(payload.nbf, now / 1000);
    assert.equal(payload.iat, now / 1000);
    assert.equal(payload.exp - payload.nbf, 300);
    const valid = verify(
      "sha256",
      Buffer.from(`${h}.${p}`),
      {
        key: createPublicKey(current.certificatePem),
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: 32,
      },
      Buffer.from(s, "base64url"),
    );
    assert.equal(valid, true, "the signature does not verify");
    const again = assertion.clientAssertion(
      credential,
      "client-id",
      oauth.MICROSOFT_TOKEN,
      now,
    );
    assert.notEqual(
      b64json(again.split(".")[1]).jti,
      payload.jti,
      "jti repeats",
    );
  },
);

await check(
  "assertion: refuses a short key, a key that is not the certificate's, an expired certificate",
  () => {
    const short = makeTestCertificate({ bits: 1024 });
    assert.throws(
      () =>
        assertion.loadAssertionCredential(
          short.certificatePem,
          short.privateKeyPem,
        ),
      /2048/,
    );
    assert.throws(
      () =>
        assertion.loadAssertionCredential(
          current.certificatePem,
          previous.privateKeyPem,
        ),
      /does not belong/,
    );
    const expired = makeTestCertificate({
      notBefore: new Date(Date.now() - 2 * 86_400_000),
      notAfter: new Date(Date.now() - 86_400_000),
    });
    assert.throws(
      () =>
        assertion.loadAssertionCredential(
          expired.certificatePem,
          expired.privateKeyPem,
        ),
      /expired/,
    );
  },
);

await check(
  "config: reads PEM, one-line PEM and base64 PEM; missing pieces leave Xbox off",
  () => {
    assert.ok(config.xboxConfig(), "configured env is not read");
    assert.equal(
      assertion.readPem(Buffer.from(current.certificatePem).toString("base64")),
      current.certificatePem,
    );
    assert.equal(assertion.readPem("not a pem"), null);
    const env = { ...process.env };
    assert.equal(config.xboxConfig({ ...env, XBOX_TOKEN_KEYS: "" }), null);
    assert.equal(
      config.xboxConfig({ ...env, XBOX_PRIVATE_KEY: previous.privateKeyPem }),
      null,
    );
    assert.equal(config.xboxConfig({ ...env, XBOX_CLIENT_ID: "" }), null);
    assert.equal(
      config.xboxConfig({ ...env, XBOX_TOKEN_KEYS: "k:short" }),
      null,
    );
  },
);

// ------------------------------------------------------------------ sealing
await check(
  "seal: opens for its account only, refuses tampering and unknown keys, survives a key rotation",
  () => {
    const ring = seal.readTokenKeys(`k2:${tokenKey},k1:${oldKey}`)!;
    const oldRing = seal.readTokenKeys(`k1:${oldKey}`)!;
    const sealed = seal.sealToken(ring, "refresh-secret", A);
    assert.equal(sealed.keyId, "k2");
    assert.ok(!sealed.sealed.includes("refresh-secret"));
    assert.equal(seal.openToken(ring, sealed.sealed, A), "refresh-secret");
    assert.equal(
      seal.openToken(ring, sealed.sealed, B),
      null,
      "opens for another account",
    );
    const parts = sealed.sealed.split(".");
    parts[4] = Buffer.from("tampered").toString("base64url");
    assert.equal(
      seal.openToken(ring, parts.join("."), A),
      null,
      "tampered token opens",
    );
    assert.equal(
      seal.openToken(oldRing, sealed.sealed, A),
      null,
      "opens without its key",
    );
    const legacy = seal.sealToken(oldRing, "older", A);
    assert.equal(
      seal.openToken(ring, legacy.sealed, A),
      "older",
      "the retired key no longer opens",
    );
    assert.equal(seal.readTokenKeys("k1:abc"), null);
    assert.equal(seal.readTokenKeys(`a:${tokenKey},a:${oldKey}`), null);
  },
);

// ---------------------------------------------------------------- Microsoft
const conf = () => config.xboxConfig()!;
await check(
  "microsoft: the code is redeemed with the verifier and a certificate assertion, no secret",
  async () => {
    answer = world();
    const result = await oauth.redeemMicrosoftGrant(conf(), {
      kind: "code",
      code: "the-code",
      verifier: "the-verifier",
      redirectUri: "https://uloggd.com/api/xbox/callback",
    });
    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    const form = formOf(calls[0]);
    assert.equal(form.get("grant_type"), "authorization_code");
    assert.equal(form.get("code"), "the-code");
    assert.equal(form.get("code_verifier"), "the-verifier");
    assert.equal(
      form.get("redirect_uri"),
      "https://uloggd.com/api/xbox/callback",
    );
    assert.equal(form.get("scope"), "XboxLive.signin XboxLive.offline_access");
    assert.equal(form.get("client_id"), process.env.XBOX_CLIENT_ID);
    assert.equal(
      form.get("client_assertion_type"),
      "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    );
    assert.equal(
      b64json(form.get("client_assertion")!.split(".")[0]).alg,
      "PS256",
    );
    assert.equal(form.has("client_secret"), false);
    assert.ok(calls[0].init.signal, "no timeout signal");
    if (result.ok) assert.equal(result.value.refreshToken, "ms-refresh-2");
  },
);

await check(
  "microsoft: an expired or revoked refresh token is 'expired', a 5xx or timeout 'unavailable'",
  async () => {
    answer = world({
      token: () => json({ error: "invalid_grant", error_codes: [70008] }, 400),
    });
    assert.deepEqual(
      await oauth.redeemMicrosoftGrant(conf(), {
        kind: "refresh",
        refreshToken: "r",
      }),
      { ok: false, failure: "expired" },
    );
    assert.equal(formOf(calls[0]).get("grant_type"), "refresh_token");
    answer = world({
      token: () => json({ error: "temporarily_unavailable" }, 503),
    });
    assert.deepEqual(
      await oauth.redeemMicrosoftGrant(conf(), {
        kind: "refresh",
        refreshToken: "r",
      }),
      { ok: false, failure: "unavailable" },
    );
    answer = () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };
    assert.deepEqual(
      await oauth.redeemMicrosoftGrant(conf(), {
        kind: "refresh",
        refreshToken: "r",
      }),
      { ok: false, failure: "unavailable" },
    );
    answer = world({
      token: () =>
        json({
          token_type: "Bearer",
          scope: "openid",
          expires_in: 3600,
          access_token: "x",
        }),
    });
    assert.deepEqual(
      await oauth.redeemMicrosoftGrant(conf(), {
        kind: "refresh",
        refreshToken: "r",
      }),
      { ok: false, failure: "invalid" },
    );
  },
);

await check(
  "microsoft: mid-rotation, an unregistered certificate falls back to the previous one",
  async () => {
    const env = {
      ...process.env,
      XBOX_PREVIOUS_CERTIFICATE: previous.certificatePem,
      XBOX_PREVIOUS_PRIVATE_KEY: previous.privateKeyPem,
    };
    const rotating = config.xboxConfig(env)!;
    assert.equal(rotating.credentials.length, 2);
    const seen: string[] = [];
    answer = (call) => {
      const thumb = b64json(
        formOf(call).get("client_assertion")!.split(".")[0],
      )["x5t#S256"];
      seen.push(thumb);
      return seen.length === 1
        ? json({ error: "invalid_client", error_codes: [700027] }, 401)
        : world()(call);
    };
    const result = await oauth.redeemMicrosoftGrant(rotating, {
      kind: "refresh",
      refreshToken: "r",
    });
    assert.equal(result.ok, true);
    assert.deepEqual(seen, [
      rotating.credentials[0].thumbprint,
      rotating.credentials[1].thumbprint,
    ]);
    config.xboxConfig();
  },
);

// --------------------------------------------------------------------- Xbox
await check(
  "xbox: user token, XSTS for http://xboxlive.com, then the profile, as documented",
  async () => {
    answer = world();
    const result = await services.identifyXboxPlayer("ms-access");
    assert.deepEqual(result, {
      ok: true,
      value: {
        xuid: XUID,
        gamertag: "Major Nelson",
        gamerpicUrl: "https://images-eds.xboxlive.com/image?url=abc&format=png",
      },
    });
    const [user, xsts, profile] = calls;
    assert.equal(headerOf(user, "x-xbl-contract-version"), "1");
    assert.deepEqual(JSON.parse(String(user.init.body)), {
      RelyingParty: "http://auth.xboxlive.com",
      TokenType: "JWT",
      Properties: {
        AuthMethod: "RPS",
        SiteName: "user.auth.xboxlive.com",
        RpsTicket: "d=ms-access",
      },
    });
    assert.deepEqual(JSON.parse(String(xsts.init.body)), {
      RelyingParty: "http://xboxlive.com",
      TokenType: "JWT",
      Properties: { SandboxId: "RETAIL", UserTokens: ["user-token"] },
    });
    assert.equal(
      headerOf(profile, "authorization"),
      "XBL3.0 x=1234;xsts-token",
    );
    assert.equal(headerOf(profile, "x-xbl-contract-version"), "2");
    assert.deepEqual(JSON.parse(String(profile.init.body)).userIds, [XUID]);
  },
);

await check("xbox: XSTS refusing the account is 'refused'", async () => {
  answer = world({
    xsts: () =>
      json({ Identity: "0", XErr: 2148916233, Message: "", Redirect: "" }, 401),
  });
  assert.deepEqual(await services.identifyXboxPlayer("ms-access"), {
    ok: false,
    failure: "refused",
  });
  assert.equal(calls.length, 2, "went on after the refusal");
});

await check(
  "xbox: answers that do not hold together are refused, outages are 'unavailable'",
  async () => {
    answer = world({
      xsts: () =>
        json({
          NotAfter: future,
          Token: "x",
          DisplayClaims: { xui: [{ uhs: "1234" }] },
        }),
    });
    assert.deepEqual(
      await services.identifyXboxPlayer("t"),
      { ok: false, failure: "invalid" },
      "no XUID",
    );
    answer = world({
      profile: () =>
        json({
          profileUsers: [
            { id: "999", settings: [{ id: "Gamertag", value: "Someone" }] },
          ],
        }),
    });
    assert.deepEqual(
      await services.identifyXboxPlayer("t"),
      { ok: false, failure: "invalid" },
      "profile of another XUID",
    );
    answer = world({
      user: () =>
        json({
          NotAfter: past,
          Token: "u",
          DisplayClaims: { xui: [{ uhs: "1" }] },
        }),
    });
    assert.deepEqual(
      await services.identifyXboxPlayer("t"),
      { ok: false, failure: "invalid" },
      "lapsed user token",
    );
    answer = world({
      profile: () => json({ profileUsers: [{ id: XUID, settings: [] }] }),
    });
    assert.deepEqual(
      await services.identifyXboxPlayer("t"),
      { ok: false, failure: "invalid" },
      "no Gamertag",
    );
    answer = world({ user: () => new Response("busy", { status: 503 }) });
    assert.deepEqual(await services.identifyXboxPlayer("t"), {
      ok: false,
      failure: "unavailable",
    });
    answer = world({ xsts: () => new Response("<html>", { status: 200 }) });
    assert.deepEqual(
      await services.identifyXboxPlayer("t"),
      { ok: false, failure: "invalid" },
      "not JSON",
    );
  },
);

// ------------------------------------------------------------------- routes
const SITE = "https://uloggd.com";
type Answer = { location: string; cookies: string[] };
async function ask(
  handler: (r: InstanceType<typeof NextRequest>) => Promise<Response>,
  path: string,
  cookie?: string,
): Promise<Answer> {
  const response = await handler(
    new NextRequest(`${SITE}${path}`, { headers: cookie ? { cookie } : {} }),
  );
  return {
    location: response.headers.get("location") ?? "",
    cookies: response.headers.getSetCookie(),
  };
}
const pairOf = (lines: string[], name: string) =>
  lines.find((line) => line.startsWith(`${name}=`))?.split(";")[0] ?? "";
const statusOf = (a: Answer) => new URL(a.location).searchParams.get("xbox");
async function start() {
  signedIn = A;
  const begun = await ask(connectRoute.GET, "/api/xbox/connect?lang=en");
  const url = new URL(begun.location);
  const cookie = [
    pairOf(begun.cookies, config.XBOX_STATE_COOKIE),
    pairOf(begun.cookies, config.XBOX_VERIFIER_COOKIE),
  ].join("; ");
  return { begun, url, cookie, state: url.searchParams.get("state")! };
}

await check(
  "connect: sends the person to Microsoft with S256 PKCE, both cookies httpOnly on /api/xbox",
  async () => {
    const { begun, url } = await start();
    assert.equal(`${url.origin}${url.pathname}`, oauth.MICROSOFT_AUTHORIZE);
    assert.equal(url.searchParams.get("client_id"), process.env.XBOX_CLIENT_ID);
    assert.equal(
      url.searchParams.get("redirect_uri"),
      "https://uloggd.com/api/xbox/callback",
    );
    assert.equal(
      url.searchParams.get("scope"),
      "XboxLive.signin XboxLive.offline_access",
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("response_type"), "code");
    const verifier = pairOf(begun.cookies, config.XBOX_VERIFIER_COOKIE).split(
      "=",
    )[1];
    assert.equal(
      url.searchParams.get("code_challenge"),
      createHash("sha256").update(verifier).digest("base64url"),
    );
    for (const name of [
      config.XBOX_STATE_COOKIE,
      config.XBOX_VERIFIER_COOKIE,
    ]) {
      const line = begun.cookies.find((l) => l.startsWith(`${name}=`))!;
      assert.match(line, /HttpOnly/i);
      assert.match(line, /Path=\/api\/xbox/);
      assert.match(line, /Max-Age=600/);
    }
    assert.equal(
      calls.length,
      0,
      "Microsoft was called before the person came back",
    );
  },
);

await check(
  "callback: links the player, keeps only the sealed refresh token, clears both cookies",
  async () => {
    connected.length = 0;
    connectError = null;
    const { cookie, state } = await start();
    answer = world();
    const back = await ask(
      callbackRoute.GET,
      `/api/xbox/callback?code=the-code&state=${state}`,
      cookie,
    );
    assert.equal(statusOf(back), "connected");
    assert.equal(new URL(back.location).pathname, "/en/settings");
    assert.equal(connected.length, 1);
    assert.equal(connected[0].owner, A);
    assert.deepEqual(connected[0].player, {
      xuid: XUID,
      gamertag: "Major Nelson",
      gamerpicUrl: "https://images-eds.xboxlive.com/image?url=abc&format=png",
    });
    const token = connected[0].token as { sealed: string; keyId: string };
    assert.equal(token.keyId, "k2");
    assert.equal(
      seal.openToken(conf().tokenKeys, token.sealed, A),
      "ms-refresh-2",
    );
    assert.ok(
      !JSON.stringify(connected).includes("ms-access"),
      "the access token was passed on",
    );
    assert.equal(formOf(calls[0]).get("code_verifier")?.length, 43);
    for (const name of [config.XBOX_STATE_COOKIE, config.XBOX_VERIFIER_COOKIE])
      assert.match(
        back.cookies.find((l) => l.startsWith(`${name}=`)) ?? "",
        /Max-Age=0|Expires=Thu, 01 Jan 1970/i,
      );
  },
);

await check(
  "callback: a forged or missing state is refused before Microsoft is asked",
  async () => {
    const { cookie } = await start();
    answer = world();
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          "/api/xbox/callback?code=c&state=forged",
          cookie,
        ),
      ),
      "failed",
    );
    assert.equal(
      statusOf(
        await ask(callbackRoute.GET, "/api/xbox/callback?code=c&state=x"),
      ),
      "failed",
    );
    assert.equal(calls.length, 0);
  },
);

await check(
  "callback: a replayed callback is refused, and its code never reaches Microsoft",
  async () => {
    connected.length = 0;
    const { cookie, state } = await start();
    answer = world();
    const path = `/api/xbox/callback?code=the-code&state=${state}`;
    assert.equal(
      statusOf(await ask(callbackRoute.GET, path, cookie)),
      "connected",
    );
    calls = [];
    assert.equal(
      statusOf(await ask(callbackRoute.GET, path, cookie)),
      "failed",
    );
    assert.equal(calls.length, 0);
    assert.equal(connected.length, 1);
  },
);

await check(
  "callback: another account signed in meanwhile gets 'account_changed'",
  async () => {
    connected.length = 0;
    const { cookie, state } = await start();
    signedIn = B;
    answer = world();
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          `/api/xbox/callback?code=c&state=${state}`,
          cookie,
        ),
      ),
      "account_changed",
    );
    assert.equal(calls.length, 0);
    assert.equal(connected.length, 0);
  },
);

await check(
  "callback: Cancel is 'cancelled'; an XUID on another account is 'taken'; Xbox refusing is 'refused'",
  async () => {
    let run = await start();
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          `/api/xbox/callback?error=access_denied&state=${run.state}`,
          run.cookie,
        ),
      ),
      "cancelled",
    );
    run = await start();
    connectError = { code: "23505", message: "xbox account already linked" };
    answer = world();
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          `/api/xbox/callback?code=c&state=${run.state}`,
          run.cookie,
        ),
      ),
      "taken",
    );
    connectError = null;
    run = await start();
    answer = world({ xsts: () => json({ XErr: 2148916238 }, 401) });
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          `/api/xbox/callback?code=c&state=${run.state}`,
          run.cookie,
        ),
      ),
      "refused",
    );
    run = await start();
    answer = world({ token: () => json({ error: "invalid_grant" }, 400) });
    assert.equal(
      statusOf(
        await ask(
          callbackRoute.GET,
          `/api/xbox/callback?code=c&state=${run.state}`,
          run.cookie,
        ),
      ),
      "failed",
    );
  },
);

// --------------------------------------------------------------------- sync
const owner = { id: A, mfaVerified: false };
await check(
  "sync: redeems the stored grant, reads the player again, seals the new refresh token",
  async () => {
    recorded.length = 0;
    reconnected.length = 0;
    claim = {
      outcome: "claimed",
      xuid: XUID,
      ...(({ sealed, keyId }) => ({ sealed_token: sealed, token_key: keyId }))(
        seal.sealToken(seal.readTokenKeys(`k1:${oldKey}`)!, "ms-refresh-1", A),
      ),
    };
    answer = world();
    assert.equal(await sync.syncXbox(owner), "synced");
    assert.equal(formOf(calls[0]).get("refresh_token"), "ms-refresh-1");
    const entry = recorded[0] as {
      player: { gamertag: string };
      token: { sealed: string; keyId: string };
    };
    assert.equal(entry.player.gamertag, "Major Nelson");
    assert.equal(
      entry.token.keyId,
      "k2",
      "not sealed again with the current key",
    );
    assert.equal(
      seal.openToken(conf().tokenKeys, entry.token.sealed, A),
      "ms-refresh-2",
    );
    assert.equal(reconnected.length, 0);
  },
);

await check(
  "sync: an expired grant marks the link 'reconnect'; an outage changes nothing",
  async () => {
    recorded.length = 0;
    reconnected.length = 0;
    claim = {
      outcome: "claimed",
      xuid: XUID,
      ...(({ sealed, keyId }) => ({ sealed_token: sealed, token_key: keyId }))(
        seal.sealToken(conf().tokenKeys, "r", A),
      ),
    };
    answer = world({
      token: () => json({ error: "invalid_grant", error_codes: [700082] }, 400),
    });
    assert.equal(await sync.syncXbox(owner), "reconnect");
    assert.deepEqual(
      reconnected,
      [`${A}:${claim.sealed_token}`],
      "not the refused grant that was dropped",
    );
    reconnected.length = 0;
    answer = world({ token: () => new Response("", { status: 502 }) });
    assert.equal(await sync.syncXbox(owner), "unavailable");
    assert.equal(reconnected.length, 0);
    assert.equal(recorded.length, 0);
  },
);

await check(
  "sync: a sealed token no key opens, or none at all, asks for a reconnect without calling Microsoft",
  async () => {
    reconnected.length = 0;
    claim = {
      outcome: "claimed",
      xuid: XUID,
      sealed_token: "v1.gone.aaaa.bbbb.cccc",
      token_key: "gone",
    };
    answer = world();
    assert.equal(await sync.syncXbox(owner), "reconnect");
    claim = NO_CLAIM;
    assert.equal(await sync.syncXbox(owner), "reconnect");
    assert.equal(calls.length, 0);
    assert.deepEqual(reconnected, [`${A}:v1.gone.aaaa.bbbb.cccc`, `${A}:null`]);
  },
);

await check(
  "sync: another replica holding the grant answers 'recent' without calling Microsoft",
  async () => {
    reconnected.length = 0;
    claim = { ...NO_CLAIM, outcome: "busy" };
    answer = world();
    assert.equal(await sync.syncXbox(owner), "recent");
    assert.equal(calls.length, 0);
    assert.equal(reconnected.length, 0);
  },
);

console.log(JSON.stringify(results));
