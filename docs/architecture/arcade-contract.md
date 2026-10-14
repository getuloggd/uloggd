# Arcade contracts

The interfaces each layer of Arcade builds against, so the database, the routes, the platform modules, the SDK and the interface can be written in parallel. The design and its reasons are in [`arcade.md`](arcade.md). A change to anything here is announced to every layer that uses it and made in this file in the same change.

## 1. Refusal vocabulary (database to route to UI)

Definer functions raise with `MESSAGE` equal to one reason code and an `ERRCODE` for the class. Routes map it through `src/features/arcade/server/refusals.ts` to `{error: {code, message, reason}}`; the UI localizes `reason`.

- 42501 (403): `not_owner`, `not_allowlisted`, `two_factor_required`, `mfa_required`, `email_unverified`, `account_too_new`, `adult_required`, `terms_required`, `banned`, `not_playable`, `age_restricted`, `birth_date_required`, `account_suspended`, `grant_required`, `scope_not_declared`, `play_inactive`, `passkey_required`, `own_app`, `not_reviewer`, `claim_required`, `play_time_required`, `admin_required`, `remove_from_arcade_first`
- P0002 (404): `app_not_found`, `release_not_found`, `listing_not_found`, `play_not_found`, `check_not_found`
- 22023 (400): `slug_invalid`, `slug_reserved`, `url_invalid`, `url_denied`, `data_events_url_required`, `nickname_invalid`, `nonce_invalid`, `fields_invalid`, `media_invalid`
- 55006 (409): `slug_taken`, `origin_in_use`, `release_locked`, `listing_locked`, `release_not_approved`, `check_required`, `check_failed`, `check_stale`, `approval_too_old`, `provider_changed`, `rollback_too_far`, `review_claimed`, `already_enabled`, `lease_lost` (the worker's lease is wrong, expired or settled)
- 53400 (429): rate limits as today (HINT = retry seconds)
- Route-only: `reauthentication_required` (403), `identity_unavailable` (503)

## 2. SQL contract (data-guardian to api-steward and platform-engineer)

All public functions are `SECURITY DEFINER SET search_path TO ''`, `GRANT EXECUTE` to `uloggd_authenticated` unless noted; `private.*` functions are granted to `uloggd_backend` only.

0126

- `private.current_passkey_verified() RETURNS boolean` (granted to anon, authenticated, backend)

0127, owner

- `public.arcade_eligibility() RETURNS jsonb` = `{eligible, allowlisted, two_factor, mfa_session, email_verified, account_age_days, adult, terms: {current, accepted}, banned}`
- `public.enable_arcade_app(target_app uuid, wanted_slug text, terms_version text, terms_sha256 text) RETURNS public.arcade_apps`
- `public.arcade_owner_view(target_app uuid) RETURNS jsonb` = ArcadeOwnerView (section 4), or null when the developer app has no Arcade app; `not_owner` for another account's
- `public.save_arcade_listing(target_app uuid, fields jsonb) RETURNS public.arcade_listings` (creates or updates the single draft; `fields` = ListingDraftInput)
- `public.set_arcade_listing_media(target_app uuid, media_kind text, media_position smallint, image_url text) RETURNS jsonb` (null `image_url` removes; returns `{kind, position, image_url}`)
- `public.submit_arcade_listing(target_app uuid) RETURNS public.arcade_listings`
- `public.save_arcade_release(target_app uuid, target_release uuid, fields jsonb) RETURNS public.arcade_releases` (null `target_release` creates a draft; `fields` = ReleaseDraftInput)
- `public.begin_arcade_url_check(target_app uuid, target_release uuid, check_kind text) RETURNS TABLE(check_id uuid, check_token uuid, url text, origin text, data_events_url text, third_party_origins text[])` (`check_kind` in `manual`, `submit`, `make_live`; rate-limited)
- `public.submit_arcade_release(target_app uuid, target_release uuid, passing_check uuid) RETURNS public.arcade_releases` (check: kind `submit`, this release, passed, completed within 10 minutes; origin claimed by this app)
- `public.withdraw_arcade_release(target_app uuid, target_release uuid) RETURNS public.arcade_releases`
- `public.set_arcade_live_release(target_app uuid, target_release uuid, passing_check uuid) RETURNS public.arcade_apps` (kind `make_live`, within 10 minutes; approval within 90 days; provider equal to approval; rollback only to `previous_live_release_id`)
- `public.remove_arcade_app(target_app uuid) RETURNS public.arcade_apps`

0127, player

- `public.arcade_frame_policy(policy_kind text, target text) RETURNS TABLE(origin text, app_id uuid, release_id uuid)` (`live` target = slug; `review` and `test` target = release id; zero rows when not allowed)
- `public.launch_arcade_app(launch_kind text, target text, launch_platform text, launch_locale text) RETURNS jsonb` = LaunchRecord: every `LaunchResponse` field (section 4) except `sandbox`, `allow` and `heartbeat_seconds`, which the route adds after re-validating `entry_url`. The play row records the listing the launch answered with (`arcade_plays.listing_id`), and the consent context reads that one
- `public.arcade_play_state(instance uuid, frame text) RETURNS jsonb` = `{state: "ok"|"closed", close_code: 4003|4010|null, scopes: text[], app_id, slug}` (read only)
- `public.touch_arcade_play(instance uuid, frame text, active_seconds integer) RETURNS jsonb` (same shape; caps credited seconds at server wall-clock elapsed)
- `public.end_arcade_play(instance uuid, frame text, active_seconds integer) RETURNS void`
- `public.accept_arcade_notice(instance uuid) RETURNS void` (app and origin taken from the play row)
- `public.grant_arcade_scopes(instance uuid, wanted_scopes text[], wanted_nickname text, consent_version text, consent_sha256 text) RETURNS jsonb` = `{scopes, nickname}` (reviewer plays store the persona grant on the play, never in `arcade_grants`)
- `public.read_arcade_player(instance uuid) RETURNS jsonb` = `{id, nickname}`
- `public.arcade_identity_claims(instance uuid, token_nonce text) RETURNS jsonb` = `{aud, sub, nickname, scope, iid, mode}`
- `public.arcade_grants() RETURNS jsonb` = `{data: Grant[]}`
- `public.set_arcade_nickname(target_app uuid, wanted_nickname text) RETURNS jsonb` = Grant
- `public.revoke_arcade_grant(target_app uuid) RETURNS void`
- `public.forget_arcade_grant(target_app uuid) RETURNS void`

- `public.arcade_consent_context(instance uuid) RETURNS jsonb` = `{game_name, controller_name, controller_country, mode}` (the caller's own open play; the listing the launch showed)

0127, readers (anon and authenticated)

- `public.arcade_directory(search text, after_cursor text, page_size integer) RETURNS jsonb` = `{data: DirectoryItem[], next: text|null}`
- `public.arcade_app_page(target_slug text) RETURNS jsonb` = AppPage (with `app_id`) or null

0127, backend only

- `private.claim_arcade_rechecks(max_jobs integer) RETURNS TABLE(check_id uuid, check_token uuid)`
- `private.arcade_check_target(target_check uuid, check_token uuid) RETURNS TABLE(app_id uuid, release_id uuid, url text, origin text, data_events_url text, third_party_origins text[])`
- `private.complete_arcade_url_check(target_check uuid, check_token uuid, result jsonb) RETURNS jsonb` = `{passed, app_id, slug, status_before, status_after, hidden_reason, restored_notified, origin_claimed}` (`restored_notified`: the developer was sent `arcade_app_restored`, so the route mails only then) (`result` = ArcadeUrlCheckResult; once, within `pending_until`; applies claims, auto-hide, relist, provider-change hide)
- `private.claim_arcade_data_events(max_jobs integer) RETURNS TABLE(event_id uuid, lease_token uuid)`
- `private.arcade_data_event_payload(target_event uuid, lease_token uuid) RETURNS jsonb` = `{app_id, url, subject, event, nickname, created_at}` or null
- `private.complete_arcade_data_event(target_event uuid, lease_token uuid, delivered boolean, error_code text) RETURNS jsonb` = `{state: "delivered"|"retry"|"failed", app_id, first_failure_today: boolean}`
- `private.arcade_owner_contact(target_app uuid) RETURNS TABLE(email text, locale text, name text)` (`name`: the approved listing name, else the slug)
- `private.arcade_app_keys(target_app uuid, target_profile uuid) RETURNS TABLE(app_id uuid, slug text)` (by id or by owner, either may be null; for cache invalidation)
- `private.prune_arcade() RETURNS void`

0127, behaviour the routes and the interface rely on

- A refusal's `DETAIL` names the field where useful (`fields_invalid`, `url_invalid`, `url_denied`).
- Every owner write needs an MFA-verified session (`mfa_required`) and no site ban (`banned`); a removed app answers `app_not_found` (DETAIL `removed`).
- Store tags come from the fixed list in `private.arcade_tags()`, mirrored by `ARCADE_TAGS` in `contracts.ts`.
- Third-party origins are https origins without a path; store links are https with an ASCII host. An https entry origin carries no port; plain http is admitted only for loopback hosts with a port (E2E).
- A test launch needs a saved listing (`listing_not_found`), because the bar and the consent read the newest revision; a release without a passing check in 24 h is `check_required`.
- A global flag stops every launch kind; an app flag stops live and test, not review.
- The heartbeat never answers 4003: a revoked grant reads `scopes: []` with `state: "ok"`; 4010 covers an unplayable app, a suspended player, an ended play and a reviewer's lapsed claim.
- `complete_arcade_url_check`: a wrong id or token is `check_not_found`; completed already or past `pending_until` is `check_stale`.
- Data events of one transaction are delivered in order.

0128, staff (each checks `private.is_moderator()`; passkey where `arcade.md` 10.2 says)

- `public.arcade_review_queue(queue_kind text, after_cursor text, page_size integer) RETURNS jsonb` (`pending`, `mine`, `rereview`)
- `public.arcade_review_item(item_kind text, target uuid) RETURNS jsonb` (release, listing or rereview detail with checks, previous approved listing, declared and detected origins, timeline, and on a release `data_events_check: {checked, ok, error, checked_at} | null`; null for an unknown target)
- `public.claim_arcade_review(item_kind text, target uuid) RETURNS jsonb` = `{claimed_until, persona: {subject, nickname}|null, played_seconds}`
- `public.release_arcade_review(item_kind text, target uuid) RETURNS void`
- `public.begin_arcade_staff_check(target_app uuid, target_release uuid, check_kind text) RETURNS TABLE(check_id uuid, check_token uuid, url text, origin text, data_events_url text, third_party_origins text[])` (`approval` or `staff`; a re-review that passes certifies the reviewer's own `staff` or `approval` check run since the claim, so the console runs one first; the release's approved check, hash and fingerprint move only when the pass answers a provider change)
- `public.decide_arcade_release(target_release uuid, decision text, reasons text[], note_to_developer text, staff_note text, checklist jsonb, passing_check uuid) RETURNS public.arcade_reviews`
- `public.decide_arcade_listing(target_listing uuid, decision text, reasons text[], note_to_developer text, staff_note text) RETURNS public.arcade_reviews`
- `public.decide_arcade_rereview(target_app uuid, decision text, reasons text[], note_to_developer text, staff_note text, checklist jsonb) RETURNS public.arcade_reviews` (`passed` or `suspended`)
- `public.moderate_arcade_app(target_app uuid, app_action text, reason text, note text, report_ids uuid[]) RETURNS public.arcade_apps` (`suspend`, `restore`, `schedule_rereview`)
- `public.set_arcade_flag(flag_level text, target_app uuid, active boolean, reason text) RETURNS void` (`global` ADMIN only; an app flag notifies the developer, a global one nobody)
- `public.arcade_published(search text, after_cursor text, page_size integer) RETURNS jsonb`
- `public.arcade_access_overview() RETURNS jsonb` = `ArcadeAccessOverview` (ADMIN)
- `public.arcade_app_moderation_state(target_app uuid) RETURNS jsonb` = `{status, flagged}` (staff; the route reads it before and after an action, under a per-game advisory lock, and mails only on a real change)
- `public.set_arcade_access(access_kind text, target_profile uuid, allowed boolean, note text) RETURNS void` (`publisher` or `reviewer`; ADMIN)
- `public.set_arcade_host_denylist(host_pattern text, active boolean, reason text) RETURNS void` (adding: any staff; lifting: ADMIN on a passkey session)
- `public.set_arcade_settings(changes jsonb) RETURNS jsonb` (ADMIN; only `require_staff_passkey` and `min_player_age`)
- `public.report_arcade_app(target_app uuid, report_reason text, report_details text, instance uuid) RETURNS uuid`
- Passkey: approvals (release, listing, re-review passed) need one; rejections and a re-review that suspends do not, but the claim did. A caller who is not staff gets `not_reviewer`.
- Also replaced with the same signatures in 0128: `private.moderation_content_ref`, `public.moderation_account_content`, and `private.complete_arcade_url_check` (auto-hide now notifies `arcade_app_hidden`). The report play context lives in `private.arcade_report_context`; `notifications_system_actor_check` allows a null actor only for `arcade_*` and `moderation_*` kinds; `SCAM` weighs 90.
- Replaced with the same signatures: `private.moderation_report_target(text, uuid, uuid)`, `private.moderation_case_target(text, uuid, uuid)`, `public.moderation_cases(text, text, text, text, text, integer, integer, text[])`, `public.moderation_case(text)`, `private.moderation_reason_weight(text)`, `public.notification_preference_enabled(uuid, text)`
- Triggers: `developer_apps` BEFORE DELETE, `arcade_grants` AFTER UPDATE/DELETE, `arcade_releases` and `arcade_listings` BEFORE UPDATE (0127); `profile_moderation_state` AFTER INSERT/UPDATE (0128)
- Schema changes: `notifications.actor_id` nullable and `IS DISTINCT FROM` check; kinds and `moderation_actions` CHECK extended; one-open `ARCADE_APP` report index; `media_is_referenced` branch; `export_account_data` (0127)

## 3. Platform module contracts (platform-engineer to api-steward and interface-engineer)

```ts
// src/features/arcade/url-rules.ts (pure)
type UrlVerdict = { ok: true; href: string; origin: string; host: string; path: string } | { ok: false; reason: "url_invalid" | "url_denied" };
parseArcadeUrl(input: string, use: "entry" | "data_events" | "third_party", options?: { e2eOrigins?: readonly string[] }): UrlVerdict;
uloggdSkeleton(host: string): string;
arcadeE2eOrigins(env): readonly string[]; // the one parser of ARCADE_E2E_ORIGINS: loopback origins, only under ULOGGD_E2E=1

// src/server/net/public-fetch.ts
publicFetch(url: string, options: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; maxBytes: number; timeoutMs: number;
  e2eOrigins?: readonly string[]; resolve?: Resolver }):
  Promise<{ status: number; headers: Record<string, string[]>; body: Buffer; truncated: boolean; address: string; resolved: string[];
            tls: { issuer: string; spkiSha256: string; validTo: string } | null }>;
class PublicFetchError extends Error { code: "invalid_url" | "dns_failed" | "address_refused" | "timeout" | "tls_failed" | "too_large" | "connection_failed" }
resolveCnameChain(host: string, resolver?): Promise<string[]>;
// also exported: isPublicAddress, resolvePublicAddresses, guardedLookup, tlsDetails

// src/features/arcade/server/url-check.ts
runArcadeUrlCheck(input: { appId: string; url: string; dataEventsUrl: string | null; siteOrigin: string; declaredOrigins?: readonly string[] },
  deps?: { resolve?; resolveCname? }): Promise<ArcadeUrlCheckResult>;
arcadeUrlCheckJson(result: ArcadeUrlCheckResult): object; // the snake_case jsonb complete_arcade_url_check reads
type ArcadeUrlCheckResult = {
  proof: { ok: boolean; status: number | null; error: string | null }; // error: proof_status, proof_invalid, proof_too_large, proof_app_missing, or a PublicFetchError code
  entry: { ok: boolean /* 200 and text/html: redirect_ok */; status: number | null; contentType: string | null; location: string | null; sha256: string | null; bytes: number };
  framing: { ok: boolean; xFrameOptions: string | null; frameAncestors: string | null };
  network: { addresses: string[]; cnameChain: string[]; tlsIssuer: string | null; tlsSpkiSha256: string | null; hsts: string | null; provider: string | null };
  signals: Signals; // as in section 4, arrays capped at 50 items, strings at 300 characters
  dataEvents: { checked: boolean; ok: boolean | null; error: string | null }; // DNS and address rules only, no request sent
  error: string | null;
}; // serialised as snake_case jsonb for complete_arcade_url_check

// src/features/arcade/server/identity-keys.ts
arcadeSigningAvailable(): boolean;
signArcadeToken(typ: "uloggd-arcade-id+jwt" | "uloggd-arcade-event+jwt", claims: Record<string, unknown>): string; // adds iss, iat, jti and exp (the type lifetime) when absent; refuses a longer exp or a foreign iss
arcadeJwks(): { keys: { kty: "EC"; crv: "P-256"; x: string; y: string; kid: string; alg: "ES256"; use: "sig" }[] }; // { keys: [] } when unset or malformed
// also exported: ArcadeKeysError, arcadeIssuer()

// src/features/arcade/server/arcade-cache.ts
cachedLivePolicy(slug: string, load: () => Promise<FramePolicy | null>): Promise<FramePolicy | null>;
cachedAppState(appId: string, load: () => Promise<"playable" | "closed">): Promise<"playable" | "closed">;
type ArcadePlay = { profileId: string; appId: string; frameId: string; lastWriteMs: number; scopes?: string[]; pendingSeconds?: number;
  role?: "player" | "reviewer" | "owner"; slug?: string | null };
forgetPlay(instanceId: string): Promise<void>; // /api/arcade/end and a revoke forget the play
rememberPlay(instanceId: string, play: ArcadePlay): Promise<void>; // optional fields kept exactly as given
readPlay(instanceId: string): Promise<ArcadePlay | null>; // a malformed optional field is dropped on read
invalidateArcadeApp(target: { appId: string; slug: string | null }): Promise<void>;
invalidateArcadeDeveloper(profileId: string, slugs: { appId: string; slug: string | null }[]): Promise<void>;

// src/shared/security/content-security-policy.ts
SITE_FRAME_SOURCES: readonly string[];
siteContentSecurityPolicy(mediaOrigin: string): string;
playerContentSecurityPolicy(mediaOrigin: string, frameOrigin: string | null, options: { e2eOrigins?: readonly string[] }): string; // frame-src exact origin or 'none'; frame-ancestors 'none'
playerPermissionsPolicy(): string;
OPENER_POLICY: "same-origin";
PLAYER_PATH_PATTERNS: { live: RegExp; review: RegExp; test: RegExp };
PINNED_ORIGIN_HEADER: "x-uloggd-frame-origin";

// src/features/arcade/bridge/host-session.ts (interface mounts it)
// launch: FrameLaunch, the subset of LaunchResponse the bridge reads (a LaunchResponse fits). Throws ArcadeMountError
// (launch_invalid, url_invalid, origin_mismatch, origin_refused) before creating anything. The iframe is already removed
// before a callback reports why a session ended; authorize is skipped when the scopes are already granted; a cancel
// sticks until relaunch; a callback picks the error code by rejecting with an ArcadeSDKError. Sandbox, allow and src
// rules live in bridge/frame-rules.ts; the transport limits live in the package host.ts, shared with the phase 2 emulator.
mountArcadeFrame(container: HTMLElement, launch: FrameLaunch, pinnedOrigin: string, callbacks: {
  onStage(stage: "connecting" | "ready" | "silent" | "navigated" | "closed" | "failed"): void;
  onGuestClose(code: number, message?: string): void; // the message reaches the console in test mode only
  onViolation(kind: "frame-src" | "navigation" | "flood" | "handshake"): void;
  authorize(scopes: string[]): Promise<{ scopes: string[] }>;   // UI shows notice and consent
  getPlayer(): Promise<{ id: string; nickname: string }>;
  getIdentityToken(nonce: string): Promise<{ token: string; expiresAt: string }>;
  setFullscreen(on: boolean): Promise<boolean>;
}): { dispatch(evt: EventName, data: unknown): void; close(code: 4000 | 4001 | 4002 | 4003 | 4004 | 4010): void; destroy(): void; readonly iframe: HTMLIFrameElement };
```

Proxy to API: `GET /api/arcade/frame-policy?kind=live|review|test&target=<slug|uuid>` with the request's cookies through `reachApi`; anything but a 200 with a pinnable origin becomes `frame-src 'none'`.

Worker to routes: `POST {internal origin}/api/arcade/recheck` (`src/server/runtime/internal-origin.js`: `ULOGGD_INTERNAL_ORIGIN`, then `http://{HOSTNAME}:{port}` unless `HOSTNAME` is a wildcard, then `127.0.0.1`, then `[::1]`; the next is tried only when nothing was sent) and `/api/arcade/deliver-event`, header `x-arcade-secret: {ARCADE_DISPATCH_SECRET}`, body `{"id": uuid, "token": uuid}` (check id and check token, or event id and lease token). Answers: 204 done, 202 retry scheduled, 400 bad body, 401 bad secret, 409 lease lost, 413 too large, 503 unconfigured or unavailable. The worker's own pool runs `set role uloggd_backend` and calls `private.claim_*` and `private.prune_arcade`.

## 4. Route contract (api-steward to interface-engineer and platform-engineer)

All JSON, snake_case. Every v1 body below sits under `data`, as the rest of v1 does: `{check}` is sent as `{data: {check}}`. Errors: `{error: {code, message, reason?}}`. Host-internal routes require the session and `sameOrigin()`, answer `Cache-Control: no-store`, and are outside v1 like `/api/moderation`. Every v1 route below is `sessionOnly: true` except the public ones.

Shared types

```ts
type Platform = "desktop" | "mobile";
type Locale = "pt-BR" | "en" | "es";
type LaunchKind = "live" | "review" | "test";
type LaunchResponse = {
  instance_id: string;
  frame_id: string;
  app_id: string;
  release_id: string;
  kind: LaunchKind;
  mode: "live" | "test";
  role: "player" | "reviewer" | "owner";
  entry_url: string;
  origin: string;
  sandbox: string[];
  allow: string[];
  capabilities: ("pointer-lock" | "background-audio")[];
  scopes: "identify"[];
  orientation: "any" | "landscape" | "portrait";
  platforms: Platform[];
  game: {
    slug: string | null;
    name: string;
    icon_url: string | null;
    host: string;
  };
  controller: {
    name: string;
    country: string;
    privacy_url: string;
    privacy_contact: string;
  };
  notice_required: boolean;
  grant: { scopes: string[]; nickname: string } | null;
  suggested_nickname: string;
  heartbeat_seconds: number;
  platform: Platform;
  locale: Locale; // echoed from the launch request, for the launch URL (arcade.md 3.5)
};
type Signals = {
  script_origins: string[];
  frame_origins: string[];
  form_actions: string[];
  connect_hints: string[];
  meta_refresh: string[];
  password_fields: number;
  payment_fields: number;
  clickfix: string[];
  tracker_origins: string[];
  undeclared_origins: string[];
  uloggd_lookalike: boolean;
  sdk_version: string | null;
  scripts_scanned: number;
};
type UrlCheck = {
  id: string;
  kind: string;
  checked_at: string;
  passed: boolean;
  proof_ok: boolean;
  redirect_ok: boolean;
  framing_ok: boolean;
  status_code: number | null;
  location: string | null;
  content_type: string | null;
  entry_sha256: string | null;
  changed_since_approval: boolean;
  provider: string | null;
  network: {
    addresses: string[];
    cname_chain: string[];
    tls_issuer: string | null;
    tls_spki_sha256: string | null;
    hsts: string | null;
  };
  signals: Signals;
  error: string | null;
};
type ListingDraftInput = {
  name: string;
  tagline: string;
  description: {
    default_locale: Locale;
    "pt-BR"?: string;
    en?: string;
    es?: string;
  };
  tags: ArcadeTag[] /* ARCADE_TAGS, at most 5; Listing.tags reads back as string[] */;
  age_rating: "L" | "10" | "12" | "14" | "16";
  orientation: "any" | "landscape" | "portrait";
  platforms: Platform[];
  privacy_url: string;
  terms_url: string | null;
  support_url: string;
  controller_name: string;
  controller_country: string;
  privacy_contact: string;
};
type Listing = ListingDraftInput & {
  id: string;
  number: number;
  status: string;
  media: {
    kind: "icon" | "tile" | "cover" | "screenshot";
    position: number;
    image_url: string;
  }[];
  submitted_at: string | null;
  decided_at: string | null;
  review: {
    decision: string;
    reasons: string[];
    note_to_developer: string | null;
  } | null;
};
type ReleaseDraftInput = {
  entry_url: string;
  capabilities: ("pointer-lock" | "background-audio")[];
  scopes: "identify"[];
  orientation: "any" | "landscape" | "portrait";
  platforms: Platform[];
  third_parties: { origin: string; purpose: string }[];
  data_events_url: string | null;
  notes: string;
};
type Release = ReleaseDraftInput & {
  id: string;
  number: number;
  status: string;
  entry_origin: string;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  approved_at: string | null;
  review: {
    decision: string;
    reasons: string[];
    note_to_developer: string | null;
  } | null;
  last_check: UrlCheck | null;
  live: boolean;
  previous_live: boolean;
  can_make_live: boolean;
  can_test: boolean;
};
type ArcadeOwnerView = {
  id: string;
  slug: string;
  status: "draft" | "listed" | "hidden" | "suspended" | "removed";
  hidden_reason: string | null;
  created_at: string;
  listed_at: string | null;
  removed_at: string | null;
  live_release_id: string | null;
  previous_live_release_id: string | null;
  listing: {
    approved: Listing | null;
    pending: Listing | null;
    draft: Listing | null;
    rejected: Listing | null;
  };
  releases: Release[];
  notice: {
    kind: "suspended" | "flagged" | "hidden";
    reason: string | null;
    at: string;
  } | null; // what the developer must see now
  data_events: {
    pending: number;
    failed: number;
    oldest_pending_at: string | null;
  };
  events: { kind: string; at: string; release_id: string | null }[];
};
type Eligibility = {
  eligible: boolean;
  allowlisted: boolean;
  two_factor: boolean;
  mfa_session: boolean;
  email_verified: boolean;
  account_age_days: number;
  adult: boolean;
  terms: { current: string; accepted: string | null };
  banned: boolean;
};
type DirectoryItem = {
  slug: string;
  name: string;
  tagline: string;
  icon_url: string | null;
  tile_url: string | null;
  tags: string[];
  age_rating: string;
  controller_name: string;
  platforms: Platform[];
};
type AppPage = DirectoryItem & {
  description: Record<string, string> & { default_locale: Locale };
  cover_url: string | null;
  screenshots: string[];
  orientation: string;
  privacy_url: string;
  terms_url: string | null;
  support_url: string;
  controller_country: string;
  privacy_contact: string;
  host: string;
  scopes: string[];
  capabilities: string[];
  reviewed_at: string;
};
type Grant = {
  app_id: string;
  slug: string;
  name: string;
  icon_url: string | null;
  scopes: string[];
  nickname: string;
  granted_at: string;
  revoked_at: string | null;
};
```

Host-internal

- `GET /api/arcade/frame-policy?kind&target` returns `{origin: string|null, app_id: string|null, release_id: string|null}`.
- `POST /api/arcade/launch` body `{kind: LaunchKind, target: string, platform: Platform, locale: Locale}` returns `LaunchResponse`. The route re-runs `parseArcadeUrl` on `entry_url` and remembers the play in Redis.
- `POST /api/arcade/heartbeat` body `{instance_id, frame_id, active_seconds: 0..120}` returns `{state: "ok"|"closed", close_code: 4003|4010|null, scopes: string[]}`. On a cache hit it writes `touch_arcade_play` at most every 2 minutes, carrying the unwritten seconds in `pendingSeconds`; on a miss it calls `touch_arcade_play` (never only `arcade_play_state`), so a Redis outage cannot let `last_seen_at` go stale for identity.
- `POST /api/arcade/end` (sendBeacon) same body, returns 204.
- `POST /api/arcade/notice` body `{instance_id}` returns 204.
- `POST /api/arcade/consent` body `{instance_id, scopes: ["identify"], nickname, consent_version, locale}` returns `{scopes, nickname}`. The route renders the consent text server-side from the dictionary template and the listing fields and stores its sha256.
- `GET /api/arcade/player?instance_id` returns `{id, nickname}`.
- `POST /api/arcade/identity` body `{instance_id, nonce}` returns `{token, expires_at}` or 503 `identity_unavailable`.
- `POST /api/arcade/violation` body `{instance_id, kind: "frame-src"|"navigation"|"flood"|"handshake", detail?: string (at most 200)}` returns 204. Phase 1 only logs it, once per account, instance and kind on each replica.
- `POST /api/arcade/recheck`, `POST /api/arcade/deliver-event`: worker only (section 3).

Developer, `/api/v1/account/apps/{id}/arcade` (writes `bucket: "write"`, reads `"read"`; R = `recentSignIn`)

- `GET` returns `{eligibility: Eligibility, app: ArcadeOwnerView | null}`
- `POST` body `{slug, terms_version}` returns 201 `{app: ArcadeOwnerView}`
- `PUT /listing` body `ListingDraftInput` returns `{listing: Listing}`
- `POST /listing/submit` (R) returns `{listing: Listing}`
- `POST /media` multipart `kind`, `position`, `file` returns 201 `{kind, position, image_url}`; `DELETE /media?kind&position` returns 204. Icon and tile through the avatar preset, cover and screenshots through the layout preset (static), existing NSFW screening.
- `GET /releases` returns `{data: Release[]}`; `POST /releases` body `ReleaseDraftInput` returns 201 `{release: Release}`
- `PUT /releases/{rid}` body `ReleaseDraftInput` returns `{release: Release}`
- `POST /releases/{rid}/check` returns `{check: UrlCheck}` (begin, run, complete through a backend connection)
- `POST /releases/{rid}/submit` (R) returns `{release: Release, check: UrlCheck}` and emails the developer
- `POST /releases/{rid}/withdraw` returns `{release: Release}`
- `POST /releases/{rid}/live` (R) returns `{app: ArcadeOwnerView, check: UrlCheck}`, invalidates caches, emails
- `POST /remove` (R) returns `{app: ArcadeOwnerView}`, invalidates caches, emails
- `DELETE /api/v1/account/apps/{id}` maps `remove_from_arcade_first` to 409 with that reason.

Player

- `GET /api/v1/account/arcade/grants` returns `{data: Grant[]}`
- `PATCH /api/v1/account/arcade/grants/{appId}` body `{nickname}` returns `{grant: Grant}`
- `DELETE /api/v1/account/arcade/grants/{appId}` returns 204 (revoke); `?forget=true` returns 204 (forget)

Public

- `GET /api/v1/arcade/apps?q&cursor&limit` (public, `bucket: "read"`) returns `{data: DirectoryItem[], next: string|null}`
- `GET /api/v1/arcade/apps/{slug}` returns `{data: AppPage}` or 404
- `GET /api/v1/arcade/jwks` returns the JWKS with `Cache-Control: public, max-age=300, stale-while-revalidate=60` (plain handler, not `apiRoute` caching)

Reports: `POST /api/v1/reports` body `{on: "ARCADE_APP", id: app_id, reason, details?, instance_id?}`; `username` not required for this kind; `SCAM` accepted only here; calls `report_arcade_app`.

Notifications: `GET /api/v1/notifications` returns `actor: null` for every system kind.

Errors may carry `field`; a refused submit or make-live carries `check`. Where this section says 204 for a v1 route, the answer is 200 with `{data: ...}`.

Staff, `POST /api/moderation` actions (zod, strict, discriminated by `do: "arcade_*"`; the read shapes and `ArcadeAccessOverview` are in `contracts.ts`): `arcade_claim {item_kind, target}`, `arcade_release_claim {item_kind, target}`, `arcade_check {app_id, release_id, kind: "approval"|"staff"}`, `arcade_decide_release {release_id, decision, reasons, note_to_developer, staff_note, checklist, check_id}`, `arcade_decide_listing {listing_id, decision, reasons, note_to_developer, staff_note}`, `arcade_decide_rereview {app_id, decision, reasons, note_to_developer, staff_note, checklist}`, `arcade_app {app_id, action, reason, note, report_ids}`, `arcade_flag {level, app_id, active, reason}`, `arcade_access {kind, profile_id, allowed, note}`, `arcade_denylist {pattern, active, reason}`, `arcade_settings {changes}`. Reads: `GET /api/moderation?arcade=queue|item|published|access` with the definer readers' JSON. Every playability change invalidates caches; a ban action calls `invalidateArcadeDeveloper`.

## 5. SDK contract (platform-engineer to every layer)

Exactly `arcade.md` 6.2 to 6.4. In code: `packages/arcade-sdk/src/protocol.ts` exports `PROTOCOL_VERSION = 1`, the opcode constants, `Commands` (args and results per command), `Events` (data per event), `ErrorCode`, `HostCloseCode` (4000, 4001, 4002, 4003, 4004, 4010), `GuestCloseCode` (1000 and 4500 to 4599), and the message tuple types. `src/features/arcade/bridge/schemas.ts` declares one zod schema per command `satisfies z.ZodType<CommandArgs[K]>`; a unit test proves the key sets are equal.

Token contracts:

- Identity: header `{alg: "ES256", typ: "uloggd-arcade-id+jwt", kid}`; payload `{iss, aud, sub, nickname, scope: "identify", iid, mode, nonce, iat, exp: iat + 300, jti}`.
- Event: header `{alg: "ES256", typ: "uloggd-arcade-event+jwt", kid}`; payload `{iss, aud, sub, event: "grant_revoked"|"grant_forgotten"|"nickname_changed"|"account_deleted", nickname?, iat, exp: iat + 604800, jti}`; delivered as `POST {data_events_url}` with body `{"event_token": "<jwt>"}`.
- `ARCADE_ID_KEYS`: `[{"kid": "arc-YYYY-MM", "d": "...", "x": "...", "y": "...", "state": "sign"|"verify"}]`, exactly one `sign`.

## 6. Phase 1 acceptance

1. An allowlisted developer, using only the docs and the template, deploys to an HTTPS host, passes Verificar URL, tests, submits and reaches a live listing.
2. A reviewer with a passkey session claims, plays 3 minutes as the persona and approves; a TOTP-only staff session is refused; approving one's own app is refused.
3. A player at 375 px and on desktop accepts the notice, consents with a generated nickname, and the fixture backend verifies the identity token; Revogar and Esquecer produce verified data events at the fixture.
4. Every refusal in `arcade.md` 12 holds in `tests/db`, unit tests and Playwright.
5. A kill (global and per app) lands within 60 s for a responsive frame; launch and identity are refused immediately.
6. An off-origin redirect, a self-navigation and a frame without handshake are never visible.
7. The player document always carries exactly one CSP header; a dotted path or a render without the pinned header never mounts a frame.
8. JWKS reachable through uloggd.com from an external server.
9. Typecheck, lint, unit, db, architecture and build green, run one at a time on the workstation.
