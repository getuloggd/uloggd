# Arcade contracts

The interfaces each layer of Arcade builds against, so the database, the routes, the platform modules, the SDK and the interface can be written in parallel. The design and its reasons are in [`arcade.md`](arcade.md). A change to anything here is announced to every layer that uses it and made in this file in the same change.

## 1. Refusal vocabulary (database to route to UI)

Definer functions raise with `MESSAGE` equal to one reason code and an `ERRCODE` for the class. Routes map it through `src/features/arcade/server/refusals.ts` to `{error: {code, message, reason}}`; the UI localizes `reason`.

- 42501 (403): `not_owner`, `not_allowlisted`, `two_factor_required`, `mfa_required`, `email_unverified`, `account_too_new`, `adult_required`, `terms_required`, `banned`, `not_playable`, `age_restricted`, `birth_date_required`, `account_suspended`, `grant_required`, `scope_not_declared`, `play_inactive`, `passkey_required`, `own_app`, `not_reviewer`, `claim_required`, `play_time_required`, `admin_required`, `remove_from_arcade_first`, `same_reviewer` (0129: the approver of the live release claiming its re-review while another named reviewer could)
- P0002 (404): `app_not_found`, `release_not_found`, `listing_not_found`, `play_not_found`, `check_not_found`, `override_not_found` (0129: the app has no development URL)
- 22023 (400): `slug_invalid`, `slug_reserved`, `url_invalid`, `url_denied`, `data_events_url_required`, `nickname_invalid`, `nonce_invalid`, `fields_invalid`, `media_invalid`
- 55006 (409): `slug_taken`, `origin_in_use`, `release_locked`, `listing_locked`, `release_not_approved`, `check_required`, `check_failed`, `check_stale`, `approval_too_old`, `provider_changed`, `rollback_too_far`, `review_claimed`, `already_enabled`, `lease_lost` (the worker's lease is wrong, expired or settled), `override_expired` (0129: the development URL's 24 hours ran out; saving it again renews it)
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

0129 (`db/migrations/0129_arcade_phase_1_5.sql`), schema

- `public.arcade_dev_overrides`: `app_id uuid PRIMARY KEY` (cascades from `arcade_apps`), `profile_id` (cascades from `profiles`), `release_id` (the base release, cascades from `arcade_releases`), `entry_url`, `origin` (CHECK `private.arcade_override_origin_valid`), `entry_path` (CHECK `private.arcade_path_valid`), `set_at`, `expires_at`; CHECKs `entry_url = origin || entry_path` within 512 characters, and `set_at < expires_at <= set_at + 24 h`; indexes on `profile_id`, `release_id` and `expires_at`. RLS: one SELECT policy for `uloggd_authenticated`, the caller's own rows on an MFA-verified session; no other grant, every write through the definers below.
- `private.arcade_override_origin_valid(origin text) RETURNS boolean` (IMMUTABLE): http or https on `localhost`, `127.0.0.1` or a name under `.localhost`, any port 1 to 65535 or none, nothing naming uloggd; or https on a host `arcade_host_valid` accepts whose last label is not a number (decimal or `0x` hexadecimal, which a browser reads as IPv4), any port. Never the scheme's own port (`:80` on http, `:443` on https), which the canonical origin omits. Everything else is false.
- `private.arcade_override_host_denied(host text) RETURNS boolean`: `arcade_host_denied` over every denylist entry except the six ephemeral tunnels 0127 seeded (`*.trycloudflare.com`, `*.ngrok.io`, `*.ngrok.app`, `*.ngrok-free.app`, `*.loca.lt`, `*.serveo.net`) as it seeded them (`added_by` null, reason `ephemeral tunnel`). An entry staff add, or a seed lifted and added again, applies to both. A condition, not a column: altering the denylist would lock it against every heartbeat while 0129 applies.
- `public.arcade_plays.via_override boolean NOT NULL DEFAULT false`, with CHECK `arcade_plays_override_owner` (`NOT via_override OR (role = 'owner' AND mode = 'test')`), added `NOT VALID`: every row written before 0129 is false, and the check holds every row written after it.
- `private.arcade_settings.rereview_sample_size smallint NOT NULL DEFAULT 3`, CHECK 0 to 10.
- `private.arcade_rereview_weeks`: `week_start date PRIMARY KEY` (CHECK a Monday), `ran_at`, `sample_size`, `eligible`, `quarterly`, `sampled`, `picks jsonb`. RLS on, no grant to any role; never pruned.
- `private.arcade_data_events.first_attempted_at timestamptz` (null until the first lease).
- Index `arcade_releases_approved_check_idx` on `arcade_releases (approved_check_id)` where not null.

0129, owner (`uloggd_authenticated`)

- `public.arcade_dev_override(target_app uuid) RETURNS jsonb` = DevOverride (section 4) or null when none was saved. `not_owner` for another account, `app_not_found` for no Arcade app, then `mfa_required`: ownership is checked first, so a stranger still reads `not_owner`.
- `public.set_arcade_dev_override(target_app uuid, target_release uuid, wanted_url text) RETURNS jsonb` = DevOverride. In order: the owner's app for writing (`not_owner`, `app_not_found` with DETAIL `removed`, `banned`, `mfa_required`); `not_playable` unless the app is playable for tests; `release_not_found` unless the base release is this app's and `draft`, `submitted`, `in_review` or `approved`; `url_invalid` (DETAIL `url`) for the origin grammar, the path rules or more than 512 characters; `url_denied` (DETAIL `url`) for a host on the denylist entries that apply to overrides; `origin_in_use` for an origin another account's game claimed; then `claim_rate_limit('arcade_override:' || app, 20, '1 day')` (53400); then an upsert with `expires_at = now() + 24 h`. Saving again renews and counts. It never claims the origin and writes no timeline line.
- `public.clear_arcade_dev_override(target_app uuid) RETURNS void` (the owner's app for writing; never limited; nothing to clear is not an error).
- `public.arcade_owner_summary(target_app uuid) RETURNS jsonb` = ArcadeOwnerSummary (section 4), or null for anyone but the owner (staff included), for a request with no account and for an app without Arcade. It never raises: any error answers null, so one row never fails the apps list. No second factor: it reads less than the owner view.
- `public.arcade_owner_view` (through the replaced `private.arcade_owner_json`): `data_events` gains `held`, how many of the `pending` events wait for an events URL; `pending`, `failed` and `oldest_pending_at` keep 0127's meaning, held events included (`private.arcade_data_event_counts`). What is being delivered is `pending - held`.

0129, player (replaced with the same signatures; live, review and test answer exactly as before)

- `public.arcade_frame_policy(policy_kind, target)`: kind `override`, target = the app id. One row (the development URL's origin, the app id, the base release id) for the owner on an MFA session while the URL is usable; zero rows otherwise, whatever the reason.
- `public.launch_arcade_app(launch_kind, target, launch_platform, launch_locale)`: kind `override`, target = the app id. A non-uuid target, someone else's app or someone else's override is `app_not_found`; then `mfa_required`; no saved URL is `override_not_found`; then the first blocking reason of `private.arcade_override_blocked`: `override_expired` (55006), `not_playable` (42501), `release_not_found` or `listing_not_found` (P0002), `origin_in_use` (55006), `url_denied` (22023). The play is role `owner`, mode `test`, `via_override` true, on the override's origin and URL, with the base release's capabilities, scopes, orientation and platforms, the age rule and store page a test launch has, and the shared 60 launches an hour. `game.host` keeps the port.
- `private.arcade_play_state_json(arcade_plays)` and `private.arcade_live_play(uuid)`: a `via_override` play is closed (4010) and refused consent and identity (`not_playable`) once `private.arcade_override_play_open` is false (the URL cleared, moved to another origin, expired or blocked), and reads the denylist as overrides do.
- `public.export_account_data()`: `arcade_dev_overrides`, the account's rows. The whole export is refused with `mfa_required` (42501) on a session that has not passed the second factor of an account that has one (`two_factor_enabled` or `legacy_mfa_reenrollment`), as 0101 and 0108 refuse account changes: a play's origin and a notice carry a development URL too.

0129, staff (`uloggd_authenticated`, each through `private.arcade_staff_caller`)

- `public.arcade_rereview_coverage() RETURNS jsonb` = `ArcadeRereviewCoverage` (`contracts.ts`). Any MODERATOR or ADMIN, no passkey.
- `public.arcade_check_diff(target_release uuid, base_check uuid, head_check uuid) RETURNS jsonb` = `ArcadeCheckDiff` (`contracts.ts`), or null for an unknown release. Any MODERATOR or ADMIN, no claim, no passkey; it writes and audits nothing. Defaults: `head` is the release's newest completed check; `base` is the first that applies of the release's approved check, the live release's approved check when the release is unapproved and on the live release's origin, the passing `submit` check its submission named, and the check before `head`. A named check that is not a completed check of the same game is `check_not_found` (P0002); the same check on both sides is `fields_invalid` (22023, DETAIL `base_check`). `history` holds the release's 30 newest completed checks plus the anchors, at most 32, newest first.
- Replaced with the same signatures: `public.claim_arcade_review` (a re-review claim by the approver of the live release is `same_reviewer` while `private.arcade_other_reviewer` finds a named reviewer who is still staff, not banned and not the developer; `own_app` and `passkey_required` come first, and a claim already held is kept and extended); `public.decide_arcade_rereview` (`same_reviewer` in the event and audit metadata); `private.arcade_queue_item` (`rereview_source`, `approved_by_me`); `public.arcade_review_item` (`rereview`, `approved_by_me`, `claim_rule`, `claim.same_reviewer`); `private.arcade_published_item` (`last_reviewed_at`, `rereview`); `private.arcade_settings_json` and `public.set_arcade_settings` (`rereview_sample_size`, 0 to 10, ADMIN on a passkey session).

0129, backend only (`uloggd_backend`)

- `private.sample_arcade_rereviews() RETURNS jsonb` = `{week, sample_size, eligible, quarterly, sampled}`, or null when another session holds the draw (`pg_try_advisory_xact_lock`) or this ISO week's row already exists. It inserts the week's row first (`ON CONFLICT DO NOTHING`), schedules covertly (`rereview_requested_at` and a `rereview_scheduled` event with no actor and the draw's factors; no notification, audit line, `updated_at` or `next_check_at`), then fills the row. Granted to `uloggd_backend` alone; the draw (`private.arcade_rereview_draw`) and its helpers to nobody.
- `private.claim_arcade_data_events(integer)`: never leases an event of an app with no events URL (`private.arcade_events_url` null); the first lease stamps `first_attempted_at`: now, or `created_at` for an event the previous build already attempted (`attempts > 0`), so its week is not started over.
- `private.complete_arcade_data_event(uuid, uuid, boolean, text)`: the 7 days of retries run from `first_attempted_at` (from `created_at` for an event leased before 0129).
- `private.prune_arcade()`, one merged prune: plays after 90 days; checks after 180 days, except the approved check of a live or previous live release of an app that is not removed; settled data events after 30 days, and unsettled events of an app with no events URL 30 days after their first attempt, or after they were written when never attempted; development URLs 30 days after they expired; removed apps after 180 days.

0129, behaviour the routes and the interface rely on

- `private.arcade_override_blocked` is read at every launch, frame policy, heartbeat and identity request, in this order: `override_expired`, `not_playable` (the app is not playable for tests, or the owner is banned), `release_not_found` (the base release left the four open statuses), `listing_not_found` (no listing saved), `origin_in_use`, `url_denied`. DevOverride's `ready` and `blocked_reason` are this function's answer.
- An origin another game of the same owner claimed may be used as a development URL; one held by another account, or by a deleted one, may not.
- Nothing about a development URL reaches `arcade_app_events`, a notification or an email.
- `rereview_source` comes from the `rereview_scheduled` event at the moment the re-review was asked for (`sample`, `quarterly`, or `staff` by hand), else `provider_change` when a re-check that saw the provider move asked for it, else `staff`. No `arcade_apps` column records it.

## 3. Platform module contracts (platform-engineer to api-steward and interface-engineer)

```ts
// src/features/arcade/url-rules.ts (pure)
type UrlVerdict = { ok: true; href: string; origin: string; host: string; path: string } | { ok: false; reason: "url_invalid" | "url_denied" };
parseArcadeUrl(input: string, use: "entry" | "data_events" | "third_party", options?: { e2eOrigins?: readonly string[] }): UrlVerdict;
uloggdSkeleton(host: string): string;
arcadeE2eOrigins(env): readonly string[]; // the one parser of ARCADE_E2E_ORIGINS: loopback origins, only under ULOGGD_E2E=1
// 0129, the development URL (arcade.md 7). Pure and total: any input gets a verdict, nothing throws.
type OverrideUrlVerdict = { ok: true; href: string; origin: string; host: string /* with the port */; path: string; loopback: boolean } | { ok: false; reason: "url_invalid" | "url_denied" };
parseOverrideUrl(input: unknown, options: { siteHost: string | readonly string[] }): OverrideUrlVerdict;
// The release's shape rules (no credentials, query, fragment, backslash, %00; a stable parse; a clean path; 512 characters), with
// these hosts: http or https on localhost, *.localhost or 127.0.0.1 written exactly so (loopback: true), or https on a public LDH host,
// any port. url_denied: [::1] and every other address, http on a public host, uloggd and its look-alikes, the Square hosts, and any
// hostname in siteHost (the hostnames the request came in on; none at all refuses everything). ARCADE_E2E_ORIGINS plays no part.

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
// Since 0129 signals.script_hashes is always present on a check this build makes: [] when the entry document was never read
// (a redirect, a non-HTML answer, a refused URL), else one ScriptHash per same-origin script the checker attempted, at most 8
// (SCRIPT_HASHES in html-signals.ts), sorted by url in code-unit order. sha256 only for a 200; truncated when the read stopped at
// the per-script allowance (1 MiB, less when the 4 MiB total is nearly spent), and the hash then covers that start. The allowance
// is what the scripts before it in the page left, not what answered first, so an unchanged site lists the same. A script the
// total left nothing for is listed, never requested: {status: null, sha256: null, bytes: 0, truncated: true}. The diff
// (check-diff-rules.ts) reads a null sha256 or truncated on either side as "unread", never "same" or "changed".
// A check from an older build has no script_hashes key: "not recorded".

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
playerPermissionsPolicy(): string; // the 32-entry ceiling
OPENER_POLICY: "same-origin";
PLAYER_PATH_PATTERNS: { live: RegExp; review: RegExp; test: RegExp; override: RegExp }; // override: /{lang}/developers/applications/{app uuid}/arcade/override/play
PINNED_ORIGIN_HEADER: "x-uloggd-frame-origin";
// 0129
sitePermissionsPolicy(): string; // "local-network-access=(), local-network=(), loopback-network=()", sent by next.config on every locale page but the player documents
type SiteHost = string | readonly string[];
requestSiteHosts(headers: { get(name: string): string | null }, parsedHostname: string): string[]; // Host, each X-Forwarded-Host, Next's hostname
pinnableOverrideOrigin(origin: string | null | undefined, siteHost: SiteHost | null | undefined): string | null; // the override grammar, never a site hostname; no siteHost pins nothing
isLoopbackOverrideOrigin(origin: string | null | undefined): boolean;
overrideContentSecurityPolicy(mediaOrigin: string, frameOrigin: string | null, siteHost: SiteHost): string; // frame-src exactly that origin or 'none'; never 'self'
overridePermissionsPolicy(frameOrigin: string | null | undefined): string; // the ceiling; for a loopback origin local-network-access and loopback-network = ("<origin>"), not self; local-network stays ()

// src/features/arcade/server/launch-policy.ts
frameAllowFor(origin: string, options: { developmentUrl: boolean }): string[]; // FRAME_ALLOW, or for a development URL on loopback
// "local-network-access <origin>" and "loopback-network <origin>" after autoplay and gamepad, the local-network-access denial dropped.
// The launch route passes developmentUrl: kind === "override". It takes the mode, not the kind, so it does not depend on LaunchKind.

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
}, options?: { developmentUrl?: boolean }): { dispatch(evt: EventName, data: unknown): void; close(code: 4000 | 4001 | 4002 | 4003 | 4004 | 4010): void; destroy(): void; readonly iframe: HTMLIFrameElement };
// options, 0129: only the development URL's page passes { developmentUrl: true }. The origin is then held to pinnableOverrideOrigin
// (loopback on http or https, or https on a public host, with a port, never the page's hostname), and on loopback frameAllow
// (bridge/frame-rules.ts) delegates LOOPBACK_GRANTS ("local-network-access", "loopback-network") to the pinned origin by name.
// The host decides it from its own mode and pinned origin, whatever the launch's allow says; every other page mounts as before.
```

Proxy to API: `GET /api/arcade/frame-policy?kind=live|review|test|override&target=<slug|uuid>` with the request's cookies through `reachApi`; anything but a 200 with a pinnable origin becomes `frame-src 'none'`. For `override` the target is the app id, the origin must pass `pinnableOverrideOrigin` against `requestSiteHosts` of the browser's request, and the answer's `app_id` must equal the app in the path (its `release_id` is the base release, which the path does not carry). Only the response that renders the override document gets `overrideContentSecurityPolicy` and `overridePermissionsPolicy`; its 404, login and second-factor answers keep the ceiling and frame nothing.

Site-wide (0129): `next.config.ts` sends `sitePermissionsPolicy()` on every locale page the static CSP covers, as defence in depth whose effect depends on Chrome's version. A Local Network Access grant the owner gives uloggd.com at Chrome's prompt is kept from those pages by their CSP (no loopback origin in `connect-src` or `frame-src`), not by this header. On the override document, Chromium lets the header and the frame's `allow` delegate nothing the document's own origin does not hold, so whether the frame reaches the owner's machine is decided by the manual Chrome check in `docs/operations/arcade.md` (arcade.md 4.2).

Worker to routes: `POST {internal origin}/api/arcade/recheck` (`src/server/runtime/internal-origin.js`: `ULOGGD_INTERNAL_ORIGIN`, then `http://{HOSTNAME}:{port}` unless `HOSTNAME` is a wildcard, then `127.0.0.1`, then `[::1]`; the next is tried only when nothing was sent) and `/api/arcade/deliver-event`, header `x-arcade-secret: {ARCADE_DISPATCH_SECRET}`, body `{"id": uuid, "token": uuid}` (check id and check token, or event id and lease token). Answers: 204 done, 202 retry scheduled, 400 bad body, 401 bad secret, 409 lease lost, 413 too large, 503 unconfigured or unavailable. The worker's own pool runs `set role uloggd_backend` and calls `private.claim_*` and `private.prune_arcade`.

## 4. Route contract (api-steward to interface-engineer and platform-engineer)

All JSON, snake_case. Every v1 body below sits under `data`, as the rest of v1 does: `{check}` is sent as `{data: {check}}`. Errors: `{error: {code, message, reason?}}`. Host-internal routes require the session and `sameOrigin()`, answer `Cache-Control: no-store`, and are outside v1 like `/api/moderation`. Every v1 route below is `sessionOnly: true` except the public ones.

Shared types

```ts
type Platform = "desktop" | "mobile";
type Locale = "pt-BR" | "en" | "es";
type LaunchKind = "live" | "review" | "test" | "override"; // override (0129): target = app id; answers mode "test", role "owner"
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
  script_hashes?: ScriptHash[]; // 0129; absent on a check an older build made ("not recorded", never "no scripts")
};
type ScriptHash = {
  url: string; // at most 300 characters
  status: number | null; // null when the fetch threw
  sha256: string | null; // lowercase hex, only for a 200
  bytes: number;
  truncated: boolean;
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
    held?: number; // 0129: how many of pending wait for an events URL (pending and oldest_pending_at include them); absent before 0129, read as 0
    failed: number;
    oldest_pending_at: string | null;
  };
  events: { kind: string; at: string; release_id: string | null }[];
};
type ArcadeOwnerSummary = {
  // 0129, the `arcade` member of the account apps routes: states and counts only
  slug: string;
  status: "draft" | "listed" | "hidden" | "suspended" | "removed";
  hidden_reason: string | null;
  notice: "suspended" | "flagged" | "hidden" | null;
  live_release_number: number | null;
  listing: {
    approved: boolean;
    pending: "submitted" | "in_review" | null;
    draft: boolean;
    rejected: boolean;
  };
  releases: {
    draft: number;
    pending: number;
    ready: number;
    rejected_latest: boolean;
  }; // pending: submitted plus in review; ready: approved and newer than the live one
  data_events: { pending: number; held: number; failed: number };
};
type DevOverride = {
  // 0129, the owner's development URL
  url: string;
  origin: string;
  host: string; // the origin without its scheme, the port kept: what the player's bar names
  loopback: boolean;
  release_id: string; // the base release
  release_number: number;
  set_at: string;
  expires_at: string;
  expired: boolean;
  ready: boolean; // not expired and nothing blocks it
  blocked_reason: ArcadeRefusalReason | null; // override_expired, not_playable, release_not_found, listing_not_found, origin_in_use or url_denied
  changes_left: number; // what remains of the 20 saves of the last day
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

- `GET /api/arcade/frame-policy?kind&target` returns `{origin: string|null, app_id: string|null, release_id: string|null}`. Kind `override` (0129) takes the app id and is never cached; the proxy alone compares the origin with the hostnames the browser asked for, since this request is the proxy's own.
- `POST /api/arcade/launch` body `{kind: LaunchKind, target: string, platform: Platform, locale: Locale}` returns `LaunchResponse`. The route re-runs `parseArcadeUrl` on `entry_url` (for `override`, `parseOverrideUrl` against `requestSiteHosts`, with no E2E origins), builds `allow` with `frameAllowFor(origin, {developmentUrl: kind === "override"})`, and remembers the play in Redis.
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
- `GET /override` returns `{override: DevOverride | null}` (0129). Refusals: `not_owner`, `app_not_found`, `mfa_required`.
- `PUT /override` body `{url, release_id}` (strict; `url` 1 to 512 characters) returns `{override: DevOverride}` (0129). The route reads the override first (so only the owner gets further), refuses a session without its second factor (`mfa_required`) before any lookup, runs `parseOverrideUrl`, and for a public host resolves the name: an address refused is `url_denied`, any other lookup failure `url_invalid`, both with `field: "url"`. Loopback is never looked up and the URL is never fetched or logged. The database then checks everything again and counts the save.
- `DELETE /override` returns `{override: null}` (0129), also when there was nothing to clear; never limited.
- The three override routes are `sessionOnly`, `noStore`, `bucket` `read` (GET) or `write`, and need no `recentSignIn`.
- `DELETE /api/v1/account/apps/{id}` maps `remove_from_arcade_first` to 409 with that reason.
- `GET /api/v1/account/apps` and `GET /api/v1/account/apps/{id}` carry `arcade: ArcadeOwnerSummary | null` on each app (0129, additive; `public.arcade_owner_summary`, null for an app without Arcade). A replica built before it leaves the member out, so readers treat it as optional.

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

Staff, `POST /api/moderation` actions (zod, strict, discriminated by `do: "arcade_*"`; the read shapes and `ArcadeAccessOverview` are in `contracts.ts`): `arcade_claim {item_kind, target}`, `arcade_release_claim {item_kind, target}`, `arcade_check {app_id, release_id, kind: "approval"|"staff"}`, `arcade_decide_release {release_id, decision, reasons, note_to_developer, staff_note, checklist, check_id}`, `arcade_decide_listing {listing_id, decision, reasons, note_to_developer, staff_note}`, `arcade_decide_rereview {app_id, decision, reasons, note_to_developer, staff_note, checklist}`, `arcade_app {app_id, action, reason, note, report_ids}`, `arcade_flag {level, app_id, active, reason}`, `arcade_access {kind, profile_id, allowed, note}`, `arcade_denylist {pattern, active, reason}`, `arcade_settings {changes}`. Reads: `GET /api/moderation?arcade=queue|item|published|access|coverage|diff` with the definer readers' JSON, without a `data` envelope. `coverage` (0129) is `ArcadeRereviewCoverage`; `diff` (0129) takes `release`, and optionally `base` and `head` (uuids), and answers `ArcadeCheckDiff`, or 404 `release_not_found` for an unknown release. Since 0129 `arcade_settings {changes}` also takes `rereview_sample_size` (an integer, 0 to `REREVIEW_SAMPLE_MAX` = 10); the access view's `settings` carries it; a queue row adds `rereview_source` (`sample`, `quarterly`, `staff`, `provider_change` or null) and `approved_by_me`; an item adds `rereview` (`ArcadeRereviewInfo`), `approved_by_me`, `claim_rule` (`same_reviewer`, `same_reviewer_exception` or null) and `claim.same_reviewer`; a published game adds `last_reviewed_at` and `rereview: {source, requested_at} | null`. The shapes are in `contracts.ts`. Every playability change invalidates caches; a ban action calls `invalidateArcadeDeveloper`.

## 5. SDK contract (platform-engineer to every layer)

Exactly `arcade.md` 6.2 to 6.4. Version 0.2.0 (phase 1.5) adds a CommonJS build of the four entry points and the script-tag IIFE `dist/uloggd-arcade.min.js` (`window.UloggdArcade`); it changes no API and no part of the protocol, so `PROTOCOL_VERSION` stays 1 and a game on 0.1.0 keeps working. In code: `packages/arcade-sdk/src/protocol.ts` exports `PROTOCOL_VERSION = 1`, the opcode constants, `Commands` (args and results per command), `Events` (data per event), `ErrorCode`, `HostCloseCode` (4000, 4001, 4002, 4003, 4004, 4010), `GuestCloseCode` (1000 and 4500 to 4599), and the message tuple types. `src/features/arcade/bridge/schemas.ts` declares one zod schema per command `satisfies z.ZodType<CommandArgs[K]>`; a unit test proves the key sets are equal.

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

## 7. Phase 1.5 acceptance

1. **Migration.** 0129 applies twice to the local test database, and `npm run test:db` is green with every Arcade suite of phase 1 unchanged, except pinned shapes extended on purpose.
2. **Development URL, opening and isolation.** An owner on an MFA session saves `http://localhost:5173/` with a draft base release, opens Abrir no uloggd, and the game hands over a token under the striped bar. The document carries exactly one CSP header, with `frame-src` exactly the development URL's origin and `frame-ancestors 'none'`. For a loopback origin its Permissions-Policy differs from the 32-entry ceiling only in `local-network-access` and `loopback-network`, each `("<origin>")`; for an https origin it equals the ceiling. Anyone else (a player, staff, an ADMIN) gets a 404 with `frame-src 'none'`. Live, test and review pages of the same app still pin their releases' origins.
3. **Development URL, refusals and limits.** Refused: `[::1]`, private and other IP addresses, http on a public host, uloggd look-alikes, a public host that resolves to a private address, an origin another account's game holds (`origin_in_use`), and in E2E `http://localhost:<port>`, the site's own hostname (`url_denied`). The 21st save of a day answers 429. Clearing it, letting it expire or moving it to another origin closes a running play at its next heartbeat. Override plays are `owner`, `test` and `via_override`, and their identity tokens carry `mode` `test`.
4. **Sampling and rotation.** The sampler is backend only, runs at most once per ISO week, and is covert: no notification, no change to the export or the owner view, no `updated_at`. Every game at 77 days or more is scheduled, even at sample size 0; exactly min(size, candidates) more are drawn. An approver's re-review claim answers `same_reviewer` while another reviewer exists; alone, the claim goes through and the decision records `same_reviewer: true`. The console shows the source, the coverage and the Acesso setting in three locales.
5. **Check diff.** The staff diff answers with the default pair. Developer strings render as escaped, capped text. The approved check of a live game survives the prune at 200 days. New checks carry `script_hashes`; old ones read "Não registrado nesta verificação".
6. **SDK.** The build writes 32 files, both minified clients within 6144 gzip bytes and carrying the 0.2.0 marker; `npm pack --dry-run` lists 36 files; CJS and ESM resolution, the TypeScript resolution matrix and the IIFE checks in a vm pass; two builds are byte-identical.
7. **Verifiers.** Every scenario matches the Node verifier in the unit test; `npm run arcade-sdk:examples` passes for each installed toolchain and skips the others cleanly; only languages proven on a real toolchain appear on the docs page.
8. **Developer pages.** The footer shows Arcade, its docs and the Arcade Developer Terms in three locales without overflow at 390 px. `/developers` renders both products in three locales, with a localized title and an `og:image`. The portal's home and grid show each app's Arcade status and next step; the delete refusal links to the Arcade page; a failed apps read shows LoadError. Every portal docs link and anchor resolves in all three locales, and no docs page says "planned" for something shipped or "no key published".
9. **Checks before the commit**, run one at a time: `npm run typecheck`, `lint`, `check:architecture`, `test:unit`, `test:db`, `arcade-sdk:examples` and `build`; Playwright spec by spec on desktop-chromium and mobile-chromium; responsive-overflow "no page scrolls sideways"; and no U+2014 in `git diff`.
