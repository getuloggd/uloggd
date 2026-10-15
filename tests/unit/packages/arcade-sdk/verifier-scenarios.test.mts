import assert from "node:assert/strict";
import {
  createHmac,
  generateKeyPairSync,
  randomUUID,
  sign,
  type KeyObject,
} from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  ArcadeTokenError,
  verifyEventToken,
  verifyIdentityToken,
  type FetchLike,
} from "@arcade-sdk/server/index.ts";
import {
  DATA_EVENTS,
  describeFailure,
  EVENT_TYP,
  ID_TYP,
  ISSUER,
  KIDS,
  NOW,
  runScenario,
  SCENARIOS,
  TOKEN_ERROR_CODES,
  type JwksControl,
  type JwksResponse,
  type KeyName,
  type RunnerReply,
  type RunnerRequest,
  type RunnerTarget,
  type ScenarioSigner,
  type UloggdKey,
} from "../../../../scripts/testing/arcade-verifier-scenarios.mts";

/**
 * The Node verifier against the scenarios the Python, Go and C# examples are
 * held to (scripts/testing/arcade-verifier-scenarios.mts). Node is the
 * reference: whatever it answers here, with these JWKS request counts, is
 * what `npm run arcade-sdk:examples` requires of every other language. A
 * scenario that fails here is a wrong expectation, never a reason to change
 * the examples.
 *
 * Tokens are signed as identity-keys.ts signs them (header alg, typ, kid;
 * payload {...claims, iss, iat, exp, jti}; ES256 in ieee-p1363), with its
 * guards, so a case that uloggd's signer would refuse to make fails here too.
 * The JWKS is a fake fetch with per-scenario states, and time is the mock
 * clock.
 */

const b64 = (value: Uint8Array | string) =>
  Buffer.from(value).toString("base64url");

const LIFETIME: Record<string, number> = {
  [ID_TYP]: 300,
  [EVENT_TYP]: 604_800,
};

function makeSigner(): ScenarioSigner {
  const p256 = () => generateKeyPairSync("ec", { namedCurve: "P-256" });
  const keys: Record<KeyName, { privateKey: KeyObject; publicKey: KeyObject }> =
    { a: p256(), b: p256(), x: p256(), m: p256() };
  const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" });
  let signing: UloggdKey = "a";
  return {
    issue(typ, claims) {
      const lifetime = LIFETIME[typ];
      if (claims.iss !== undefined && claims.iss !== ISSUER)
        throw new Error("An Arcade token's iss is always the site's own.");
      const iat =
        claims.iat === undefined ? Math.floor(Date.now() / 1000) : claims.iat;
      if (!Number.isSafeInteger(iat))
        throw new Error("An Arcade token's iat must be whole seconds.");
      const exp =
        claims.exp === undefined ? (iat as number) + lifetime : claims.exp;
      if (
        !Number.isSafeInteger(exp) ||
        (exp as number) <= (iat as number) ||
        (exp as number) > (iat as number) + lifetime
      )
        throw new Error(`exp must fall within ${lifetime} s of iat.`);
      const payload = {
        ...claims,
        iss: ISSUER,
        iat,
        exp,
        jti: claims.jti === undefined ? randomUUID() : claims.jti,
      };
      const header = { alg: "ES256", typ, kid: KIDS[signing] };
      const input = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(payload))}`;
      const signature = sign("sha256", Buffer.from(input), {
        key: keys[signing].privateKey,
        dsaEncoding: "ieee-p1363",
      });
      return `${input}.${b64(signature)}`;
    },
    useKeys(sign) {
      signing = sign;
    },
    es256(key, input, encoding = "ieee-p1363") {
      return sign("sha256", Buffer.from(input), {
        key: keys[key].privateKey,
        dsaEncoding: encoding,
      });
    },
    es384(input) {
      return sign("sha384", Buffer.from(input), {
        key: p384.privateKey,
        dsaEncoding: "ieee-p1363",
      });
    },
    hs256(secret, input) {
      return createHmac("sha256", secret).update(input).digest();
    },
    publicKey(key) {
      const jwk = keys[key].publicKey.export({ format: "jwk" });
      const pem = keys[key].publicKey
        .export({ format: "pem", type: "spki" })
        .toString();
      return { x: jwk.x!, y: jwk.y!, pem };
    },
    p384PublicKey() {
      const jwk = p384.publicKey.export({ format: "jwk" });
      return { x: jwk.x!, y: jwk.y! };
    },
  };
}

const ORIGIN = "http://127.0.0.1:9";

/** The JWKS of every scenario, behind one fake fetch. */
function fakeJwks() {
  const routes = new Map<
    string,
    { response: JwksResponse; requests: number; strays: number }
  >();
  const misuses: string[] = [];
  const control: JwksControl = {
    locate: (scenario) => ({
      jwksUrl: `${ORIGIN}/node/${scenario}/api/v1/arcade/jwks`,
      origin: ORIGIN,
    }),
    serve(scenario, response) {
      const route = routes.get(scenario);
      if (route) route.response = response;
      else routes.set(scenario, { response, requests: 0, strays: 0 });
    },
    requests: (scenario) => routes.get(scenario)?.requests ?? 0,
    strays: (scenario) => routes.get(scenario)?.strays ?? 0,
  };
  const fetch: FetchLike = async (url, init) => {
    const match = /^http:\/\/127\.0\.0\.1:9\/node\/([a-z0-9-]+)\/(.*)$/.exec(
      url,
    );
    const route = match ? routes.get(match[1]) : undefined;
    if (!match || !route) throw new TypeError(`nothing is served at ${url}`);
    if (match[2] !== "api/v1/arcade/jwks") {
      route.strays++;
      throw new TypeError(`nothing is served at ${url}`);
    }
    route.requests++;
    if (init.headers.accept !== "application/json" || init.redirect !== "error")
      misuses.push(`${url}: ${JSON.stringify(init)}`);
    const { status, cacheControl, body, redirect } = route.response;
    // What fetch does with redirect: "error" when the answer is a 3xx.
    if (redirect) throw new TypeError("fetch failed: unexpected redirect");
    return {
      status,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "cache-control" && cacheControl.length > 0
            ? cacheControl.join(", ")
            : null,
      },
      text: async () => body,
    };
  };
  return { control, fetch, misuses };
}

/** A token that passes every check before the configuration is read. */
const PROBE = `${b64(JSON.stringify({ alg: "ES256", typ: ID_TYP, kid: "probe" }))}.${b64("{}")}.${b64(new Uint8Array(64))}`;

/**
 * Whether Node refuses this configuration. The other languages refuse it
 * when the verifier is made; Node, which has no constructor, refuses the
 * same URLs (jwks_unavailable) and skews (RangeError) on each call, after
 * the header checks, so a probe that reaches that point tells. An empty app
 * id is the exception: Node lets it fail every token as wrong_audience.
 */
async function nodeRefuses(
  request: Extract<RunnerRequest, { op: "new" }>,
): Promise<boolean> {
  if (request.appId === "") return true;
  try {
    await verifyIdentityToken(PROBE, {
      appId: request.appId,
      nonce: "probe",
      jwksUrl: request.jwksUrl ?? undefined,
      issuer: request.issuer ?? undefined,
      clockSkewSeconds: request.clockSkewSeconds ?? undefined,
      fetch: async () => {
        throw new Error("the probe never fetches");
      },
    });
  } catch (error) {
    if (error instanceof RangeError) return true;
    if (error instanceof ArcadeTokenError && error.code === "jwks_unavailable")
      return true;
    if (error instanceof ArcadeTokenError && error.code === "wrong_issuer")
      return false;
    throw error;
  }
  throw new Error("the probe token was accepted");
}

/** Node's verifier, spoken to as a conformance runner is. */
class NodeVerifier implements RunnerTarget {
  private config: Extract<RunnerRequest, { op: "new" }> | null = null;

  constructor(
    private readonly t: TestContext,
    private readonly fetch: FetchLike,
  ) {}

  async send(request: RunnerRequest): Promise<RunnerReply> {
    try {
      if (request.op === "new") {
        this.t.mock.timers.setTime(request.now * 1000);
        if (await nodeRefuses(request)) return { error: "config" };
        this.config = request;
        return { ok: true };
      }
      if (request.op === "advance") {
        this.t.mock.timers.tick(request.seconds * 1000);
        return { ok: true };
      }
      const config = this.config;
      if (!config) return { crash: "no verifier yet" };
      const common = {
        appId: config.appId,
        jwksUrl: config.jwksUrl ?? undefined,
        issuer: config.issuer ?? undefined,
        fetch: this.fetch,
      };
      if (request.op === "identity") {
        const verified = await verifyIdentityToken(request.token, {
          ...common,
          nonce: request.nonce,
          allowMock: config.allowMock,
          allowTestMode: config.allowTestMode,
          clockSkewSeconds: config.clockSkewSeconds ?? undefined,
        });
        return {
          ok: {
            subject: verified.subject,
            nickname: verified.nickname,
            scopes: verified.scopes,
            instanceId: verified.instanceId,
            mode: verified.mode,
            id: verified.id,
            issuedAt: verified.issuedAt.getTime() / 1000,
            expiresAt: verified.expiresAt.getTime() / 1000,
          },
        };
      }
      const verified = await verifyEventToken(request.token, common);
      return {
        ok: {
          subject: verified.subject,
          event: verified.event,
          ...(verified.nickname === undefined
            ? {}
            : { nickname: verified.nickname }),
          id: verified.id,
          issuedAt: verified.issuedAt.getTime() / 1000,
        },
      };
    } catch (error) {
      if (error instanceof ArcadeTokenError) return { error: error.code };
      return { crash: String(error) };
    }
  }
}

const signer = makeSigner();
const jwks = fakeJwks();
const produced = new Set<string>();

test("the scenarios have distinct names that fit in a URL path", () => {
  const names = SCENARIOS.map((scenario) => scenario.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

for (const scenario of SCENARIOS)
  test(`Node's verifier answers "${scenario.name}" as the scenario says`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: NOW * 1000 });
    const result = await runScenario(
      scenario,
      new NodeVerifier(t, jwks.fetch),
      signer,
      jwks.control,
    );
    if (!result.passed) assert.fail(describeFailure(scenario, result));
    for (const code of result.codes) produced.add(code);
    assert.deepEqual(
      jwks.misuses,
      [],
      "every JWKS request is a plain GET for JSON",
    );
  });

test("every refusal code in errors.ts is produced by at least one scenario", async () => {
  const source = await readFile("packages/arcade-sdk/src/errors.ts", "utf8");
  const union = /export type TokenErrorCode =([^;]+);/.exec(source)?.[1];
  assert.ok(union, "TokenErrorCode not found in errors.ts");
  const codes = [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  assert.equal(codes.length, 14);
  assert.deepEqual([...TOKEN_ERROR_CODES].sort(), [...codes].sort());
  assert.deepEqual([...produced].sort(), [...codes].sort());
});

// The examples themselves, which no toolchain is needed to read.

const EXAMPLES = "packages/arcade-sdk/examples";
const VERIFIERS = [
  "python/uloggd_arcade.py",
  "go/arcade/arcade.go",
  "dotnet/UloggdArcade.cs",
];

async function filesUnder(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory())
        return ["bin", "obj", "__pycache__", ".venv"].includes(entry.name)
          ? []
          : filesUnder(file);
      return [file];
    }),
  );
  return nested.flat().sort();
}

test("every example file is MIT, has no em dash and no private key member", async () => {
  const files = await filesUnder(EXAMPLES);
  assert.ok(files.length >= 14, files.join(", "));
  for (const file of files) {
    const text = await readFile(file, "utf8");
    assert.ok(text.includes("SPDX-License-Identifier: MIT"), file);
    assert.ok(
      !text.includes(String.fromCharCode(0x2014)),
      `${file} has an em dash`,
    );
    assert.ok(
      !/["']d["']\s*:/.test(text),
      `${file} names a private key member`,
    );
  }
});

test("each verifier names every refusal code, both token types, the four events and the default JWKS URL", async () => {
  for (const verifier of VERIFIERS) {
    const text = await readFile(path.posix.join(EXAMPLES, verifier), "utf8");
    for (const name of [
      ...TOKEN_ERROR_CODES,
      ID_TYP,
      EVENT_TYP,
      ...DATA_EVENTS,
      "https://uloggd.com/api/v1/arcade/jwks",
    ])
      assert.ok(text.includes(`"${name}"`), `${verifier} lacks "${name}"`);
  }
});

test("the usage files mark the regions the docs include", async () => {
  const markers: Record<string, string[]> = {
    "python/app.py": [
      "# region session",
      "# endregion session",
      "# region events",
      "# endregion events",
    ],
    "go/cmd/server/main.go": [
      "// region session",
      "// endregion session",
      "// region events",
      "// endregion events",
    ],
    "dotnet/Server/Program.cs": [
      "#region session",
      "#endregion session",
      "#region events",
      "#endregion events",
    ],
  };
  for (const [file, expected] of Object.entries(markers)) {
    const lines = (await readFile(path.posix.join(EXAMPLES, file), "utf8"))
      .split("\n")
      .map((line) => line.trim());
    for (const marker of expected)
      assert.equal(
        lines.filter((line) => line === marker).length,
        1,
        `${file}: ${marker}`,
      );
  }
});

test("the examples are never published with the package", async () => {
  const manifest = JSON.parse(
    await readFile("packages/arcade-sdk/package.json", "utf8"),
  ) as { files: string[] };
  assert.ok(
    manifest.files.every((entry) => !entry.startsWith("examples")),
    JSON.stringify(manifest.files),
  );
});
