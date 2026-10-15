import type { Tx } from "./harness.mts";
import { makeProfile } from "./harness.mts";

/**
 * The accounts, apps and checks the Arcade database tests share
 * (db/migrations/0127_arcade.sql). Everything is made inside the test's
 * rolled-back transaction. The staff side (approvals, claims, personas) is
 * 0128's; until then its rows are written here directly, as the superuser,
 * and only where a 0127 path reads them.
 */

export const TERMS = "2026-10-13";
export const CONSENT = "2026-10-13";
export const SHA = "a".repeat(64);
export const OTHER_SHA = "b".repeat(64);

type Identity = { mfa?: boolean; passkey?: boolean };

/** Acts as a request role, with the identity the server would set. */
export async function act(
  tx: Tx,
  role: "anon" | "authenticated" | "backend",
  profileId: string | null = null,
  { mfa = true, passkey = false }: Identity = {},
) {
  await tx.query("reset role");
  await tx.query(`set local role uloggd_${role}`);
  await tx.query(
    `select set_config('uloggd.profile_id', $1, true),
            set_config('uloggd.mfa_verified', $2, true),
            set_config('uloggd.passkey_verified', $3, true)`,
    [profileId ?? "", mfa ? "true" : "false", passkey ? "true" : "false"],
  );
}

/** Back to the test's own superuser connection, with no identity. */
export async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query(
    `select set_config('uloggd.profile_id', '', true),
            set_config('uloggd.mfa_verified', 'false', true),
            set_config('uloggd.passkey_verified', 'false', true)`,
  );
}

let savepoints = 0;
/**
 * Runs a statement expected to be refused, and answers "<SQLSTATE> <message>"
 * (the reason code is the message), or null when it went through.
 */
export async function refusal(tx: Tx, sql: string, values?: unknown[]) {
  const name = `arcade_${savepoints++}`;
  await tx.query(`savepoint ${name}`);
  try {
    await tx.query(sql, values);
    await tx.query(`release savepoint ${name}`);
    return null;
  } catch (error) {
    await tx.query(`rollback to savepoint ${name}`);
    const failure = error as { code?: string; message?: string };
    return `${failure.code} ${failure.message}`;
  }
}

/**
 * As refusal(), with the DETAIL that names the field the route passes on:
 * "<SQLSTATE> <message> <detail>", or null when it went through.
 */
export async function refusalDetail(tx: Tx, sql: string, values?: unknown[]) {
  const name = `arcade_${savepoints++}`;
  await tx.query(`savepoint ${name}`);
  try {
    await tx.query(sql, values);
    await tx.query(`release savepoint ${name}`);
    return null;
  } catch (error) {
    await tx.query(`rollback to savepoint ${name}`);
    const failure = error as {
      code?: string;
      message?: string;
      detail?: string;
    };
    return `${failure.code} ${failure.message} ${failure.detail ?? ""}`.trim();
  }
}

/**
 * As refusalDetail(), with the HINT too: "<SQLSTATE> <message> <detail>
 * <hint>", or null when it went through. Since 0130 a `url_denied` with
 * DETAIL `idn` names the input in HINT, and a rate limit the seconds to wait.
 */
export async function refusalHint(tx: Tx, sql: string, values?: unknown[]) {
  const name = `arcade_${savepoints++}`;
  await tx.query(`savepoint ${name}`);
  try {
    await tx.query(sql, values);
    await tx.query(`release savepoint ${name}`);
    return null;
  } catch (error) {
    await tx.query(`rollback to savepoint ${name}`);
    const failure = error as {
      code?: string;
      message?: string;
      detail?: string;
      hint?: string;
    };
    return `${failure.code} ${failure.message} ${failure.detail ?? ""} ${failure.hint ?? ""}`
      .replace(/ +/g, " ")
      .trim();
  }
}

/**
 * Sets Arcade settings directly, as the superuser, inside the test's
 * transaction: a switch a test needs on, or a value only a migration sets
 * (`open_publishing_min_terms`, `terms_version`), without the passkey and
 * readiness rules set_arcade_settings applies. The caller is left as the
 * superuser.
 */
export async function arcadeSettings(
  tx: Tx,
  columns: Record<string, string | number | boolean | null>,
) {
  await asSuperuser(tx);
  const names = Object.keys(columns);
  await tx.query(
    `update private.arcade_settings set ${names
      .map((column, index) => `"${column}" = $${index + 1}`)
      .join(", ")} where id`,
    names.map((column) => columns[column]),
  );
}

/**
 * An account of `years` years of age, its birth date on file. Made as the
 * superuser; the caller acts as whoever it needs next.
 */
export async function person(tx: Tx, years: number | null = 25) {
  await asSuperuser(tx);
  const id = await makeProfile(tx);
  if (years !== null)
    await tx.query(
      `update public.profiles
          set birth_date = (current_date - make_interval(years => $2::int) - interval '1 day')::date,
              age_assurance_method = 'self_declared', age_assured_at = now()
        where id = $1`,
      [id, years],
    );
  return id;
}

/**
 * An account that may enable Arcade: allowlisted, two-factor on, a verified
 * email, 60 days old, 30 years of age. Each fact can be taken away.
 */
export async function developer(
  tx: Tx,
  {
    allowlisted = true,
    twoFactor = true,
    emailVerified = true,
    ageDays = 60,
    years = 30 as number | null,
  } = {},
) {
  await asSuperuser(tx);
  const id = await person(tx, years);
  await tx.query(
    `update uloggd_auth."user" set two_factor_enabled = $2, email_verified = $3 where id = $1`,
    [id, twoFactor, emailVerified],
  );
  await tx.query(
    `update public.profiles set created_at = now() - make_interval(days => $2::int) where id = $1`,
    [id, ageDays],
  );
  if (allowlisted)
    await tx.query(
      "insert into private.arcade_publishers (profile_id) values ($1)",
      [id],
    );
  return id;
}

/** A developer app (0114) of the account. */
export async function developerApp(tx: Tx, owner: string, name = "Game app") {
  await asSuperuser(tx);
  const [app] = await tx.query<{ id: string }>(
    "insert into public.developer_apps (profile_id, name) values ($1, $2) returning id",
    [owner, name],
  );
  return app.id;
}

let slugs = 0;
export function freshSlug(base = "game") {
  return `${base}-${Date.now().toString(36)}-${slugs++}`;
}

/** A developer with an enabled Arcade app; the caller acts as the owner. */
export async function arcadeApp(tx: Tx, slug = freshSlug()) {
  const owner = await developer(tx);
  const app = await developerApp(tx, owner);
  await act(tx, "authenticated", owner);
  await tx.query("select * from public.enable_arcade_app($1, $2, $3, $4)", [
    app,
    slug,
    TERMS,
    SHA,
  ]);
  return { owner, app, slug };
}

export function listingFields(over: Record<string, unknown> = {}) {
  return {
    name: "Pixel Quest",
    tagline: "A small puzzle game",
    description: {
      default_locale: "pt-BR",
      "pt-BR": "Um jogo de quebra-cabeça.\nCom linhas.",
    },
    tags: ["puzzle", "casual"],
    age_rating: "L",
    orientation: "any",
    platforms: ["desktop", "mobile"],
    privacy_url: "https://studio.example.com/privacy",
    terms_url: null,
    support_url: "https://studio.example.com/support",
    controller_name: "Studio Exemplo Ltda",
    controller_country: "BR",
    privacy_contact: "privacy@studio.example.com",
    ...over,
  };
}

export function releaseFields(over: Record<string, unknown> = {}) {
  return {
    entry_url: "https://pixel-quest.example.com/play/",
    capabilities: [],
    scopes: ["identify"],
    orientation: "any",
    platforms: ["desktop"],
    third_parties: [],
    data_events_url: "https://api.studio.example.com/uloggd/events",
    notes: "",
    ...over,
  };
}

/** What the checker saw, as ArcadeUrlCheckResult in snake_case. */
export function checkResult(
  over: {
    proof?: boolean;
    /** The checker's verdict on the entry: 200 with text/html. */
    entry?: boolean;
    status?: number;
    contentType?: string;
    framing?: boolean;
    provider?: string | null;
    spki?: string | null;
    sha?: string;
  } = {},
) {
  return {
    proof: { ok: over.proof ?? true, status: 200, error: null },
    entry: {
      ok: over.entry ?? true,
      status: over.status ?? 200,
      content_type: over.contentType ?? "text/html; charset=utf-8",
      location: null,
      sha256: over.sha ?? SHA,
      bytes: 1200,
    },
    framing: {
      ok: over.framing ?? true,
      x_frame_options: null,
      frame_ancestors: "https://uloggd.com",
    },
    network: {
      addresses: ["203.0.113.7", "not an address"],
      cname_chain: ["pixel-quest.pages.dev"],
      tls_issuer: "Let's Encrypt",
      tls_spki_sha256: over.spki === undefined ? "spki-one" : over.spki,
      hsts: "max-age=31536000",
      provider: over.provider === undefined ? "pages.dev" : over.provider,
    },
    signals: {
      script_origins: ["https://pixel-quest.example.com"],
      password_fields: 0,
      sdk_version: "0.1.0",
    },
    data_events: { checked: true, ok: true, error: null },
    error: null,
  };
}

/** A draft release of the owner's app; answers its id. */
export async function draftRelease(
  tx: Tx,
  owner: string,
  app: string,
  over: Record<string, unknown> = {},
) {
  await act(tx, "authenticated", owner);
  const [release] = await tx.query<{ id: string }>(
    "select id from public.save_arcade_release($1, null, $2::jsonb)",
    [app, JSON.stringify(releaseFields(over))],
  );
  return release.id;
}

/**
 * A check of a release, begun by its owner and completed by the backend with
 * `result`. Answers the check's id and what completing it answered.
 */
export async function check(
  tx: Tx,
  owner: string,
  app: string,
  release: string,
  kind: "manual" | "submit" | "make_live",
  result = checkResult(),
) {
  await act(tx, "authenticated", owner);
  const [begun] = await tx.query<{ check_id: string; check_token: string }>(
    "select * from public.begin_arcade_url_check($1, $2, $3)",
    [app, release, kind],
  );
  await act(tx, "backend");
  const [done] = await tx.query<{ answer: Record<string, unknown> }>(
    "select private.complete_arcade_url_check($1, $2, $3::jsonb) as answer",
    [begun.check_id, begun.check_token, JSON.stringify(result)],
  );
  await act(tx, "authenticated", owner);
  return { id: begun.check_id, answer: done.answer };
}

/** Submits a release on a fresh passing check. */
export async function submitted(
  tx: Tx,
  owner: string,
  app: string,
  release: string,
) {
  const passing = await check(tx, owner, app, release, "submit");
  await tx.query("select * from public.submit_arcade_release($1, $2, $3)", [
    app,
    release,
    passing.id,
  ]);
  return passing.id;
}

/** Approves a submitted release as 0128 will, seeding the decision. */
export async function approve(
  tx: Tx,
  release: string,
  {
    provider = "pages.dev",
    spki = "spki-one",
    daysAgo = 0,
  }: { provider?: string; spki?: string; daysAgo?: number } = {},
) {
  await asSuperuser(tx);
  await tx.query(
    `update public.arcade_releases
        set status = 'approved', decided_at = now() - make_interval(days => $2::int),
            approved_at = now() - make_interval(days => $2::int),
            approved_entry_sha256 = $3,
            approved_fingerprint = jsonb_build_object('provider', $4::text, 'tls_spki_sha256', $5::text)
      where id = $1`,
    [release, daysAgo, SHA, provider, spki],
  );
}

/** Saves and submits a listing, and approves it as 0128 will. */
export async function approvedListing(
  tx: Tx,
  owner: string,
  app: string,
  over: Record<string, unknown> = {},
) {
  await act(tx, "authenticated", owner);
  await tx.query("select id from public.save_arcade_listing($1, $2::jsonb)", [
    app,
    JSON.stringify(listingFields(over)),
  ]);
  const [listing] = await tx.query<{ id: string }>(
    "select id from public.submit_arcade_listing($1)",
    [app],
  );
  await asSuperuser(tx);
  await tx.query(
    "update public.arcade_listings set status = 'approved', decided_at = now() where id = $1",
    [listing.id],
  );
  await tx.query(
    "update public.arcade_apps set approved_listing_id = $2 where id = $1",
    [app, listing.id],
  );
  return listing.id;
}

/** Makes an approved release live on a fresh passing make_live check. */
export async function makeLive(
  tx: Tx,
  owner: string,
  app: string,
  release: string,
) {
  const passing = await check(tx, owner, app, release, "make_live");
  await tx.query("select * from public.set_arcade_live_release($1, $2, $3)", [
    app,
    release,
    passing.id,
  ]);
  return passing.id;
}

/**
 * A listed, playable game: an approved listing and a live release that asks
 * for `identify`. The caller is left as the superuser.
 */
export async function liveGame(
  tx: Tx,
  {
    slug = freshSlug(),
    rating = "L",
    url = "https://pixel-quest.example.com/play/",
  } = {},
) {
  const { owner, app } = await arcadeApp(tx, slug);
  const listing = await approvedListing(tx, owner, app, { age_rating: rating });
  const release = await draftRelease(tx, owner, app, { entry_url: url });
  await submitted(tx, owner, app, release);
  await approve(tx, release);
  await makeLive(tx, owner, app, release);
  await asSuperuser(tx);
  return { owner, app, slug, listing, release };
}

/**
 * Launches as a player; answers the LaunchRecord. `override` (0129) opens
 * the app's development URL, by app id, for its owner.
 */
export async function launch(
  tx: Tx,
  player: string,
  kind: "live" | "review" | "test" | "override",
  target: string,
  identity: Identity = {},
) {
  await act(tx, "authenticated", player, identity);
  const [row] = await tx.query<{
    record: Record<string, unknown> & { instance_id: string; frame_id: string };
  }>("select public.launch_arcade_app($1, $2, 'desktop', 'pt-BR') as record", [
    kind,
    target,
  ]);
  return row.record;
}

/** Consents to `identify` with a nickname, for a launched play. */
export async function consent(
  tx: Tx,
  instance: string,
  nickname = "Lontra Veloz",
) {
  const [row] = await tx.query<{
    answer: { scopes: string[]; nickname: string };
  }>(
    "select public.grant_arcade_scopes($1, array['identify'], $2, $3, $4) as answer",
    [instance, nickname, CONSENT, SHA],
  );
  return row.answer;
}

/** The data events written for an app, oldest first. */
export async function dataEvents(tx: Tx, app: string) {
  await asSuperuser(tx);
  return tx.query<{ subject: string; event: string; nickname: string | null }>(
    "select subject::text, event, nickname from private.arcade_data_events where app_id = $1 order by created_at, id",
    [app],
  );
}

/**
 * A game its owner can test and nobody can play yet: an Arcade app with a
 * saved store page (never submitted) and a draft release, asking for
 * `identify` unless told otherwise. Its URL is on a host of its own, so
 * several in one test never contend for an origin. The caller is left as
 * the superuser.
 */
export async function draftGame(tx: Tx, over: Record<string, unknown> = {}) {
  const { owner, app, slug } = await arcadeApp(tx);
  await act(tx, "authenticated", owner);
  await tx.query("select id from public.save_arcade_listing($1, $2::jsonb)", [
    app,
    JSON.stringify(listingFields()),
  ]);
  const release = await draftRelease(tx, owner, app, {
    entry_url: `https://${freshSlug("draft")}.example.com/play/`,
    ...over,
  });
  await asSuperuser(tx);
  return { owner, app, slug, release };
}

/** DevOverride (0129), as set_arcade_dev_override and arcade_dev_override answer it. */
export type DevOverride = {
  url: string;
  origin: string;
  host: string;
  loopback: boolean;
  release_id: string;
  release_number: number;
  set_at: string;
  expires_at: string;
  expired: boolean;
  ready: boolean;
  blocked_reason: string | null;
  changes_left: number;
};

/**
 * Sets the app's development URL as its owner, on an MFA session, borrowing
 * from `release`. Answers DevOverride; the caller is left as the owner.
 */
export async function setOverride(
  tx: Tx,
  owner: string,
  app: string,
  release: string,
  url: string,
) {
  await act(tx, "authenticated", owner);
  const [row] = await tx.query<{ override: DevOverride }>(
    "select public.set_arcade_dev_override($1, $2, $3) as override",
    [app, release, url],
  );
  return row.override;
}

/** Deletes an account as the server does: the backend role, as that account. */
export async function deleteAccount(tx: Tx, id: string) {
  await act(tx, "backend", id, { mfa: true });
  await tx.query(`delete from uloggd_auth."user" where id = $1`, [id]);
  await asSuperuser(tx);
}
