/**
 * The production configuration, as a specification: every variable the
 * application reads, when it is read, and how secret it is. Never values.
 *
 *   phase    build    read by `next build` (NEXT_PUBLIC_* are inlined into
 *                     the bundle): must be right in the deploy workflow,
 *                     the same for every replica because the artifact is
 *                     built once.
 *            runtime  read by the running server: must exist in every
 *                     replica's Square Cloud environment.
 *            instance per-replica metadata, written by the deploy itself
 *                     (scripts/deploy/replicas.mjs); never compared across
 *                     replicas, never read by product code.
 *   secret   whether the value is a credential. Secrets are never printed;
 *            drift is detected by comparing hashes.
 *   required whether a replica is incomplete without it.
 *   format   a check of the value's shape, never echoed.
 *
 * Used by `npm run check:production-env` and the deploy's drift check.
 */

// Values may be stored quoted (DATABASE_URL is, on the first replica), which
// the application tolerates, so the check does too.
const unquote = (value) => value.trim().replace(/^(["'])(.*)\1$/s, "$2");
const url =
  (...schemes) =>
  (value) => {
    try {
      return schemes.includes(
        new URL(unquote(value)).protocol.replace(":", ""),
      );
    } catch {
      return false;
    }
  };
const nonEmpty = (value) => value.trim().length > 0;
const pem = (value) => /-----BEGIN [A-Z ]+-----/.test(value);
const oneOf =
  (...values) =>
  (value) =>
    values.includes(value.trim());
const number = (value) => Number.isFinite(Number(value));
// The rules identity-keys.ts loads them by, short of the curve itself: a
// JSON array of at most 8 {kid, d, x, y, state} with unique kids and exactly
// one "sign", the JWK fields the key script writes allowed at their only
// values, and nothing else. One layer of quotes comes off first, as there:
// Square Cloud keeps this value quoted ('[...]', since it holds double
// quotes) and its API returns it so. A value quoted twice is refused.
const ARCADE_KEY_FIXED = { kty: "EC", crv: "P-256", alg: "ES256", use: "sig" };
const ARCADE_KEY_FIELDS = ["kid", "d", "x", "y", "state"];
const arcadeKeyText = (value) => {
  const raw = value.trim();
  if (raw.length > 1 && raw.startsWith("'") && raw.endsWith("'"))
    return raw.slice(1, -1).trim();
  if (raw.length > 1 && raw.startsWith('"') && raw.endsWith('"')) {
    const inner = JSON.parse(raw);
    if (typeof inner === "string") return inner.trim();
  }
  return raw;
};
const arcadeKeys = (value) => {
  try {
    const keys = JSON.parse(arcadeKeyText(value));
    return (
      Array.isArray(keys) &&
      keys.length > 0 &&
      keys.length <= 8 &&
      keys.every(
        (key) =>
          key !== null &&
          typeof key === "object" &&
          !Array.isArray(key) &&
          Object.keys(key).every(
            (name) =>
              ARCADE_KEY_FIELDS.includes(name) ||
              Object.hasOwn(ARCADE_KEY_FIXED, name),
          ) &&
          Object.entries(ARCADE_KEY_FIXED).every(
            ([name, fixed]) => !(name in key) || key[name] === fixed,
          ) &&
          // typeof first: RegExp.test turns ["arc-2026-10"] into its text.
          typeof key.kid === "string" &&
          /^arc-[0-9]{4}-(0[1-9]|1[0-2])(-[a-z0-9]{1,16})?$/.test(key.kid) &&
          ["d", "x", "y"].every(
            (part) =>
              typeof key[part] === "string" &&
              /^[A-Za-z0-9_-]{43}$/.test(key[part]),
          ) &&
          (key.state === "sign" || key.state === "verify"),
      ) &&
      new Set(keys.map((key) => key.kid)).size === keys.length &&
      keys.filter((key) => key.state === "sign").length === 1
    );
  } catch {
    return false;
  }
};

/** @type {{ name: string, phase: "build"|"runtime"|"instance", secret: boolean, required: boolean, format?: (value: string) => boolean, note?: string }[]} */
export const PRODUCTION_ENV = [
  // Built into the bundle.
  {
    name: "NEXT_PUBLIC_SITE_URL",
    phase: "build",
    secret: false,
    required: true,
    format: url("https"),
  },
  {
    name: "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
    phase: "build",
    secret: false,
    required: true,
    format: nonEmpty,
  },
  {
    name: "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    phase: "build",
    secret: false,
    required: true,
    format: nonEmpty,
  },
  {
    name: "NEXT_PUBLIC_MEDIA_BASE_URL",
    phase: "build",
    secret: false,
    required: false,
    format: url("https"),
  },
  // KLIPY's app key for the GIFs in comments. Public by KLIPY's design: the
  // reader's browser calls KLIPY with it, as KLIPY's terms require. Without
  // it the comment forms show no GIF button; comments with a GIF still draw.
  {
    name: "NEXT_PUBLIC_KLIPY_APP_KEY",
    phase: "build",
    secret: false,
    required: false,
    format: nonEmpty,
  },

  // The product database, the catalogue, Redis.
  {
    name: "DATABASE_URL",
    phase: "runtime",
    secret: true,
    required: true,
    format: url("postgres", "postgresql"),
  },
  {
    name: "DIRECT_URL",
    phase: "runtime",
    secret: true,
    required: false,
    format: url("postgres", "postgresql"),
  },
  {
    name: "DATABASE_CA_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "DATABASE_CLIENT_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "DATABASE_CLIENT_KEY",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "CATALOG_DATABASE_URL",
    phase: "runtime",
    secret: true,
    required: true,
    format: url("postgres", "postgresql"),
  },
  {
    name: "CATALOG_DATABASE_CA_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "CATALOG_DATABASE_CLIENT_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "CATALOG_DATABASE_CLIENT_KEY",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },
  {
    name: "REDIS_URL",
    phase: "runtime",
    secret: true,
    required: true,
    format: url("redis", "rediss"),
  },
  {
    name: "REDIS_CA_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    format: pem,
  },

  // Authentication.
  {
    name: "BETTER_AUTH_SECRET",
    phase: "runtime",
    secret: true,
    required: true,
    format: (v) => v.length >= 32,
  },
  {
    name: "BETTER_AUTH_URL",
    phase: "runtime",
    secret: false,
    required: true,
    format: url("https"),
  },
  {
    name: "AUTH_FROM_EMAIL",
    phase: "runtime",
    secret: false,
    required: true,
    format: (v) => v.includes("@"),
  },
  {
    name: "RESEND_API_KEY",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },
  {
    name: "TURNSTILE_SECRET_KEY",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },
  {
    name: "GOOGLE_CLIENT_ID",
    phase: "runtime",
    secret: false,
    required: false,
    format: nonEmpty,
  },
  {
    name: "GOOGLE_CLIENT_SECRET",
    phase: "runtime",
    secret: true,
    required: false,
    format: nonEmpty,
  },
  {
    name: "DISCORD_CLIENT_ID",
    phase: "runtime",
    secret: false,
    required: false,
    format: nonEmpty,
  },
  {
    name: "DISCORD_CLIENT_SECRET",
    phase: "runtime",
    secret: true,
    required: false,
    format: nonEmpty,
  },

  // IGDB and Steam.
  {
    name: "TWITCH_CLIENT_ID",
    phase: "runtime",
    secret: false,
    required: true,
    format: nonEmpty,
    note: "also a build variable in the deploy workflow",
  },
  {
    name: "TWITCH_CLIENT_SECRET",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
    note: "also a build variable in the deploy workflow",
  },
  {
    name: "IGDB_WEBHOOK_SECRET",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },
  {
    name: "STEAM_API_KEY",
    phase: "runtime",
    secret: true,
    required: false,
    format: nonEmpty,
  },

  // Media.
  {
    name: "SQUARE_BLOB_ENDPOINT",
    phase: "runtime",
    secret: false,
    required: true,
    format: url("https"),
  },
  {
    name: "SQUARE_BLOB_REGION",
    phase: "runtime",
    secret: false,
    required: true,
    format: nonEmpty,
  },
  {
    name: "SQUARE_BLOB_BUCKET",
    phase: "runtime",
    secret: false,
    required: true,
    format: nonEmpty,
  },
  {
    name: "SQUARE_BLOB_ACCESS_KEY_ID",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },
  {
    name: "SQUARE_BLOB_SECRET_ACCESS_KEY",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },

  // Web Push.
  {
    name: "VAPID_PUBLIC_KEY",
    phase: "runtime",
    secret: false,
    required: true,
    format: nonEmpty,
  },
  {
    name: "VAPID_PRIVATE_KEY",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
  },
  {
    name: "VAPID_SUBJECT",
    phase: "runtime",
    secret: false,
    required: false,
    format: (v) => /^(mailto:|https:)/.test(v),
  },
  {
    name: "PUSH_DISPATCH_SECRET",
    phase: "runtime",
    secret: true,
    required: true,
    format: nonEmpty,
    note: "guards /api/push/dispatch; 32+ random characters recommended",
  },

  // Arcade (docs/architecture/arcade.md 5.3 and 9.7). Optional: without the
  // keys identity tokens and data events are off, and without the secret the
  // Arcade worker does not start.
  {
    name: "ARCADE_ID_KEYS",
    phase: "runtime",
    secret: true,
    required: false,
    format: arcadeKeys,
    note: "signs Arcade identity and data event tokens; made with scripts/arcade/generate-identity-key.mjs",
  },
  {
    name: "ARCADE_DISPATCH_SECRET",
    phase: "runtime",
    secret: true,
    required: false,
    format: (v) => v.trim().length >= 32,
    note: "guards /api/arcade/recheck and /api/arcade/deliver-event; 32+ random characters",
  },

  // Behaviour, the same on every replica.
  {
    name: "SEARCH_ENGINE",
    phase: "runtime",
    secret: false,
    required: false,
    format: oneOf("qirvox", "postgres"),
  },
  {
    name: "SEARCH_SHADOW_SAMPLE",
    phase: "runtime",
    secret: false,
    required: false,
    format: (v) => number(v) && Number(v) >= 0 && Number(v) <= 1,
  },
  {
    name: "QIRVOX_DIR",
    phase: "runtime",
    secret: false,
    required: false,
    format: nonEmpty,
  },
  {
    name: "IGDB_REQUESTS_PER_SECOND",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "IGDB_DEGRADED_INTERVAL_MS",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "CATALOG_SYNC_DISABLED",
    phase: "runtime",
    secret: false,
    required: false,
    format: oneOf("0", "1"),
  },
  {
    name: "WEB_CONCURRENCY",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "MEMORY_LIMIT_MB",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "WORKER_HEAP_MB",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "WORKER_RSS_LIMIT_MB",
    phase: "runtime",
    secret: false,
    required: false,
    format: number,
  },
  {
    name: "ULOGGD_MAINTENANCE",
    phase: "runtime",
    secret: false,
    required: false,
    format: oneOf("0", "1"),
  },

  {
    name: "CLOUDFLARE_API_TOKEN",
    phase: "runtime",
    secret: true,
    required: false,
    note: "not read by the application",
  },
  // Present on the first replica, read by nothing at run time any more:
  // kept so the drift check knows them, flagged so they can be removed.
  {
    name: "IMGCHEST_API_KEY",
    phase: "runtime",
    secret: true,
    required: false,
    note: "legacy: media moved to Square Blob",
  },
  {
    name: "SUPABASE_SECRET_KEY",
    phase: "runtime",
    secret: true,
    required: false,
    note: "legacy: no Supabase at run time",
  },
  {
    name: "NEXT_PUBLIC_SUPABASE_URL",
    phase: "runtime",
    secret: false,
    required: false,
    note: "legacy: no Supabase at run time",
  },
  {
    name: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    phase: "runtime",
    secret: false,
    required: false,
    note: "legacy: no Supabase at run time",
  },
  {
    name: "SOURCE_DATABASE_URL",
    phase: "runtime",
    secret: true,
    required: false,
    note: "migration tooling only; the app does not need it",
  },
  {
    name: "SOURCE_DATABASE_CA_CERT",
    phase: "runtime",
    secret: true,
    required: false,
    note: "migration tooling only; the app does not need it",
  },

  // Per replica, written by the deploy. Metadata only.
  {
    name: "ULOGGD_INSTANCE_ID",
    phase: "instance",
    secret: false,
    required: false,
    format: (v) => /^[\w.-]{1,64}$/.test(v),
  },
  {
    name: "ULOGGD_SQUARE_CLUSTER",
    phase: "instance",
    secret: false,
    required: false,
    format: (v) => /^[\w.-]{1,64}$/.test(v),
  },
];

export const INSTANCE_VARIABLES = PRODUCTION_ENV.filter(
  (v) => v.phase === "instance",
).map((v) => v.name);
