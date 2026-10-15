import "server-only";
import type { PoolClient } from "pg";
import { apiPool } from "@/server/db/pool";
import type {
  ArcadeMedia,
  ArcadeMediaKind,
  ConsentResponse,
  DevOverride,
  Eligibility,
  Grant,
  LaunchKind,
  LaunchRecord,
  ListingDraftInput,
  Locale,
  Platform,
  ReleaseDraftInput,
} from "@/features/arcade/contracts";
import type { PlayState } from "./readers";

/**
 * Arcade's writes, each one definer function (`arcade-contract.md` section
 * 2). The caller's own connection runs every one of them except the few at
 * the end, which only the backend role may call and which only ever act on
 * a pending check or a lease a caller's function created first.
 */

async function value<T>(
  client: PoolClient,
  sql: string,
  values: unknown[] = [],
): Promise<T> {
  const { rows } = await client.query<{ value: T }>(sql, values);
  return rows[0]?.value as T;
}

/** The row a function returned, as JSON: only its id is read here. */
async function rowId(client: PoolClient, sql: string, values: unknown[]) {
  const { rows } = await client.query<{ id: string }>(sql, values);
  return rows[0]?.id ?? null;
}

// --- Owner ----------------------------------------------------------------

export function enableArcadeApp(
  client: PoolClient,
  appId: string,
  slug: string,
  terms: { version: string; sha256: string },
) {
  return rowId(
    client,
    `select id from public.enable_arcade_app(target_app => $1::uuid,
       wanted_slug => $2::text, terms_version => $3::text,
       terms_sha256 => $4::text)`,
    [appId, slug, terms.version, terms.sha256],
  );
}

/**
 * Accepts the current developer terms again (0130), when they changed after
 * the account enabled its games. The version is the one the developer read;
 * the hash is of the text this build shows, as on enabling. Ten a day.
 */
export function acceptArcadeTerms(
  client: PoolClient,
  terms: { version: string; sha256: string },
) {
  return value<Eligibility["terms"]>(
    client,
    `select public.accept_arcade_terms(terms_version => $1::text,
       terms_sha256 => $2::text) as value`,
    [terms.version, terms.sha256],
  );
}

export function saveListing(
  client: PoolClient,
  appId: string,
  fields: ListingDraftInput,
) {
  return rowId(
    client,
    `select id from public.save_arcade_listing(target_app => $1::uuid,
       fields => $2::jsonb)`,
    [appId, JSON.stringify(fields)],
  );
}

export function setListingMedia(
  client: PoolClient,
  appId: string,
  kind: ArcadeMediaKind,
  position: number,
  imageUrl: string | null,
) {
  return value<
    ArcadeMedia | { kind: string; position: number; image_url: null }
  >(
    client,
    `select public.set_arcade_listing_media(target_app => $1::uuid,
       media_kind => $2::text, media_position => $3::smallint,
       image_url => $4::text) as value`,
    [appId, kind, position, imageUrl],
  );
}

export function submitListing(client: PoolClient, appId: string) {
  return rowId(
    client,
    "select id from public.submit_arcade_listing(target_app => $1::uuid)",
    [appId],
  );
}

export function saveRelease(
  client: PoolClient,
  appId: string,
  releaseId: string | null,
  fields: ReleaseDraftInput,
) {
  return rowId(
    client,
    `select id from public.save_arcade_release(target_app => $1::uuid,
       target_release => $2::uuid, fields => $3::jsonb)`,
    [appId, releaseId, JSON.stringify(fields)],
  );
}

export type CheckTarget = {
  check_id: string;
  check_token: string;
  url: string;
  origin: string;
  data_events_url: string | null;
};

export type OwnerCheckKind = "manual" | "submit" | "make_live";

/** Opens a pending check and says what to fetch: the URL comes from the release. */
export async function beginUrlCheck(
  client: PoolClient,
  appId: string,
  releaseId: string,
  kind: OwnerCheckKind,
) {
  const { rows } = await client.query<CheckTarget>(
    `select check_id, check_token, url, origin, data_events_url
       from public.begin_arcade_url_check(target_app => $1::uuid,
         target_release => $2::uuid, check_kind => $3::text)`,
    [appId, releaseId, kind],
  );
  return rows[0] ?? null;
}

export function submitRelease(
  client: PoolClient,
  appId: string,
  releaseId: string,
  checkId: string,
) {
  return rowId(
    client,
    `select id from public.submit_arcade_release(target_app => $1::uuid,
       target_release => $2::uuid, passing_check => $3::uuid)`,
    [appId, releaseId, checkId],
  );
}

export function withdrawRelease(
  client: PoolClient,
  appId: string,
  releaseId: string,
) {
  return rowId(
    client,
    `select id from public.withdraw_arcade_release(target_app => $1::uuid,
       target_release => $2::uuid)`,
    [appId, releaseId],
  );
}

export function setLiveRelease(
  client: PoolClient,
  appId: string,
  releaseId: string,
  checkId: string,
) {
  return rowId(
    client,
    `select id from public.set_arcade_live_release(target_app => $1::uuid,
       target_release => $2::uuid, passing_check => $3::uuid)`,
    [appId, releaseId, checkId],
  );
}

export function removeArcadeApp(client: PoolClient, appId: string) {
  return rowId(
    client,
    "select id from public.remove_arcade_app(target_app => $1::uuid)",
    [appId],
  );
}

/**
 * Saves the app's development URL for 24 hours (0129), borrowing what the
 * game may ask for from `releaseId`. The URL is the canonical one the route
 * made of the request, after its own rules and the address check; the
 * database checks the owner, the grammar, the denylist and the origin's
 * holder again, and counts the save against the day's 20.
 */
export function setDevOverride(
  client: PoolClient,
  appId: string,
  releaseId: string,
  url: string,
) {
  return value<DevOverride>(
    client,
    `select public.set_arcade_dev_override(target_app => $1::uuid,
       target_release => $2::uuid, wanted_url => $3::text) as value`,
    [appId, releaseId, url],
  );
}

/**
 * Claims one lookup of a development URL's host (0130): 60 an hour per
 * account, claimed before the replica resolves the name, so a lookup counts
 * whether or not the save that follows is kept. It refuses first what the
 * save would (not the owner, banned, the second factor owed, blocked).
 */
export async function claimOverrideLookup(client: PoolClient, appId: string) {
  await client.query(
    "select public.claim_arcade_override_lookup(target_app => $1::uuid)",
    [appId],
  );
}

/** Clears it: a play running on it closes at its next heartbeat. */
export async function clearDevOverride(client: PoolClient, appId: string) {
  await client.query(
    "select public.clear_arcade_dev_override(target_app => $1::uuid)",
    [appId],
  );
}

// --- Player ---------------------------------------------------------------

export function launchArcadeApp(
  client: PoolClient,
  asked: {
    kind: LaunchKind;
    target: string;
    platform: Platform;
    locale: Locale;
  },
) {
  return value<LaunchRecord>(
    client,
    `select public.launch_arcade_app(launch_kind => $1::text, target => $2::text,
       launch_platform => $3::text, launch_locale => $4::text) as value`,
    [asked.kind, asked.target, asked.platform, asked.locale],
  );
}

export function touchPlay(
  client: PoolClient,
  instanceId: string,
  frameId: string,
  activeSeconds: number,
) {
  return value<PlayState>(
    client,
    `select public.touch_arcade_play(instance => $1::uuid, frame => $2::text,
       active_seconds => $3::integer) as value`,
    [instanceId, frameId, activeSeconds],
  );
}

export async function endPlay(
  client: PoolClient,
  instanceId: string,
  frameId: string,
  activeSeconds: number,
) {
  await client.query(
    `select public.end_arcade_play(instance => $1::uuid, frame => $2::text,
       active_seconds => $3::integer)`,
    [instanceId, frameId, activeSeconds],
  );
}

export async function acceptNotice(client: PoolClient, instanceId: string) {
  await client.query(
    "select public.accept_arcade_notice(instance => $1::uuid)",
    [instanceId],
  );
}

export function grantScopes(
  client: PoolClient,
  instanceId: string,
  asked: {
    scopes: string[];
    nickname: string;
    version: string;
    sha256: string;
  },
) {
  return value<ConsentResponse>(
    client,
    `select public.grant_arcade_scopes(instance => $1::uuid,
       wanted_scopes => $2::text[], wanted_nickname => $3::text,
       consent_version => $4::text, consent_sha256 => $5::text) as value`,
    [instanceId, asked.scopes, asked.nickname, asked.version, asked.sha256],
  );
}

export type IdentityClaims = {
  aud: string;
  sub: string;
  nickname: string;
  scope: string;
  iid: string;
  mode: "live" | "test";
};

export function identityClaims(
  client: PoolClient,
  instanceId: string,
  nonce: string,
) {
  return value<IdentityClaims>(
    client,
    `select public.arcade_identity_claims(instance => $1::uuid,
       token_nonce => $2::text) as value`,
    [instanceId, nonce],
  );
}

export function setNickname(
  client: PoolClient,
  appId: string,
  nickname: string,
) {
  return value<Grant>(
    client,
    `select public.set_arcade_nickname(target_app => $1::uuid,
       wanted_nickname => $2::text) as value`,
    [appId, nickname],
  );
}

export async function revokeGrant(client: PoolClient, appId: string) {
  await client.query(
    "select public.revoke_arcade_grant(target_app => $1::uuid)",
    [appId],
  );
}

export async function forgetGrant(client: PoolClient, appId: string) {
  await client.query(
    "select public.forget_arcade_grant(target_app => $1::uuid)",
    [appId],
  );
}

export function reportArcadeApp(
  client: PoolClient,
  asked: {
    appId: string;
    reason: string;
    details: string | null;
    instanceId: string | null;
  },
) {
  return value<string>(
    client,
    `select public.report_arcade_app(target_app => $1::uuid,
       report_reason => $2::text, report_details => $3::text,
       instance => $4::uuid) as value`,
    [asked.appId, asked.reason, asked.details, asked.instanceId],
  );
}

// --- Backend only ---------------------------------------------------------
//
// The API pool's connections run as `uloggd_backend` (server/db/pool.ts), the
// role these functions are granted to, as `/api/push/dispatch` uses it. Each
// acts only on what a token names, and the token came from a function a
// caller ran under their own identity first.

export type CheckOutcome = {
  passed: boolean;
  app_id: string;
  slug: string | null;
  status_before: string;
  status_after: string;
  origin_claimed: boolean;
  /** Why a check hid the game (`invariant`, `provider_change`), else null. */
  hidden_reason?: string | null;
  /** Whether 0128 told the developer the game is back (`arcade_app_restored`). */
  restored_notified?: boolean;
};

export async function completeUrlCheck(
  checkId: string,
  token: string,
  result: Record<string, unknown>,
) {
  const { rows } = await apiPool().query<{ value: CheckOutcome }>(
    `select private.complete_arcade_url_check(target_check => $1::uuid,
       check_token => $2::uuid, result => $3::jsonb) as value`,
    [checkId, token, JSON.stringify(result)],
  );
  return rows[0]?.value ?? null;
}

export type ScheduledCheckTarget = {
  app_id: string;
  release_id: string;
  url: string;
  origin: string;
  data_events_url: string | null;
  /** What the release declared, for the check's undeclared-origins signal. */
  third_party_origins: string[] | null;
};

/** What a claimed re-check fetches, or null when the claim is gone. */
export async function scheduledCheckTarget(checkId: string, token: string) {
  const { rows } = await apiPool().query<ScheduledCheckTarget>(
    `select app_id, release_id, url, origin, data_events_url, third_party_origins
       from private.arcade_check_target(target_check => $1::uuid,
         check_token => $2::uuid)`,
    [checkId, token],
  );
  return rows[0] ?? null;
}

export type DataEventPayload = {
  app_id: string;
  url: string;
  subject: string;
  event:
    | "grant_revoked"
    | "grant_forgotten"
    | "nickname_changed"
    | "account_deleted";
  nickname: string | null;
  created_at: string;
};

export async function dataEventPayload(eventId: string, token: string) {
  const { rows } = await apiPool().query<{ value: DataEventPayload | null }>(
    `select private.arcade_data_event_payload(target_event => $1::uuid,
       lease_token => $2::uuid) as value`,
    [eventId, token],
  );
  return rows[0]?.value ?? null;
}

export type DataEventOutcome = {
  state: "delivered" | "retry" | "failed";
  app_id: string;
  first_failure_today: boolean;
};

export async function completeDataEvent(
  eventId: string,
  token: string,
  delivered: boolean,
  errorCode: string | null,
) {
  const { rows } = await apiPool().query<{ value: DataEventOutcome | null }>(
    `select private.complete_arcade_data_event(target_event => $1::uuid,
       lease_token => $2::uuid, delivered => $3::boolean,
       error_code => $4::text) as value`,
    [eventId, token, delivered, errorCode],
  );
  return rows[0]?.value ?? null;
}

export async function ownerContact(appId: string) {
  // `*`: the game's name may join the address and language (asked of 0127),
  // and the mail names the game by it when it does.
  const { rows } = await apiPool().query<{
    email: string | null;
    locale: string | null;
    name?: string | null;
  }>("select * from private.arcade_owner_contact(target_app => $1::uuid)", [
    appId,
  ]);
  return rows[0] ?? null;
}

/**
 * The ids and slugs whose cached state a change touched: one app, or every
 * app of a developer. Some of the changes run where no staff session is at
 * hand (a check's outcome, a ban), and only the cache keys are wanted, so
 * the backend asks.
 */
export async function arcadeAppKeys(target: {
  appId?: string | null;
  profileId?: string | null;
}) {
  const { rows } = await apiPool().query<{
    app_id: string;
    slug: string | null;
  }>(
    `select app_id, slug from private.arcade_app_keys(target_app => $1::uuid,
       target_profile => $2::uuid)`,
    [target.appId ?? null, target.profileId ?? null],
  );
  return rows.map((row) => ({ appId: row.app_id, slug: row.slug }));
}
