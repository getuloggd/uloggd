import { z } from "zod";

/**
 * The shapes every Arcade layer speaks, as zod schemas and the types inferred
 * from them.
 *
 * `docs/architecture/arcade-contract.md` section 4 is the source; this file
 * is that section in code, so the routes validate what they receive with the
 * same schema the interface builds its requests from. JSON is snake_case, as
 * everywhere in the API.
 *
 * Two rules the contract leaves to the API's conventions:
 *
 * - Every `/api/v1` answer is the contract's body under `data`, because the
 *   browser's client (`src/shared/api/api-client.ts`) refuses an answer
 *   without it. The bodies that already had `data` (`GET /releases`, the
 *   grants list, the directory and the store page) are unchanged; the others
 *   are wrapped whole: `GET /arcade` answers `{data: {eligibility, app}}`.
 *   The contract's 204s on v1 (`DELETE /media`, `DELETE /grants/{appId}`)
 *   answer 200 with `data` for the same reason. `V1` below names the wrapper.
 * - The host-internal routes under `/api/arcade` are not v1 and are read
 *   with a plain `fetch`: their bodies are exactly the contract's, and their
 *   204s are real 204s.
 *
 * Bodies are strict (an unknown field is refused, so a typo is never
 * silently dropped); query strings are not, so a cache-buster or a tracking
 * parameter never turns a read into a refusal.
 *
 * Nothing here imports server code: client components import it too.
 */

export type V1<T> = { data: T };

const UUID_TEXT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = z.string().regex(UUID_TEXT);
const timestamp = z.string();

/** At most this many characters in any URL a developer types. */
export const ARCADE_URL_MAX = 512;
const httpsUrl = z
  .string()
  .trim()
  .max(ARCADE_URL_MAX)
  .regex(/^https:\/\/[^\s]+$/i, "an https URL");

/**
 * Release URLs also take the shape of the E2E fixture origins (http on a
 * `*.localhost` name with a port). Admitting the shape here opens nothing:
 * the server runs `parseArcadeUrl`, which refuses them unless ULOGGD_E2E=1,
 * and the database CHECK admits plain http only for loopback hosts.
 */
const releaseUrl = z
  .string()
  .trim()
  .max(ARCADE_URL_MAX)
  .regex(
    /^(?:https:\/\/[^\s]+|http:\/\/[a-z0-9-]+\.localhost:\d{1,5}(?:\/[^\s]*)?)$/i,
    "an https URL",
  );

// --- Shared vocabulary --------------------------------------------------

export const PLATFORMS = ["desktop", "mobile"] as const;
export const platformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof platformSchema>;

export const ARCADE_LOCALES = ["pt-BR", "en", "es"] as const;
export const localeSchema = z.enum(ARCADE_LOCALES);
export type Locale = z.infer<typeof localeSchema>;
export type ArcadeLocale = Locale;

/**
 * `override` is the owner's development URL: its target is the app id, and
 * its launch answers `mode: "test"` and `role: "owner"`, as a test launch
 * does, from the override's origin instead of a release's.
 */
export const LAUNCH_KINDS = ["live", "review", "test", "override"] as const;
export const launchKindSchema = z.enum(LAUNCH_KINDS);
export type LaunchKind = z.infer<typeof launchKindSchema>;

export const ORIENTATIONS = ["any", "landscape", "portrait"] as const;
export const orientationSchema = z.enum(ORIENTATIONS);
export type Orientation = z.infer<typeof orientationSchema>;

export const CAPABILITIES = ["pointer-lock", "background-audio"] as const;
export const capabilitySchema = z.enum(CAPABILITIES);
export type Capability = z.infer<typeof capabilitySchema>;

/** Phase 1 has one scope; `profile` arrives in phase 2. */
export const ARCADE_SCOPES = ["identify"] as const;
export const arcadeScopeSchema = z.enum(ARCADE_SCOPES);
export type ArcadeScope = z.infer<typeof arcadeScopeSchema>;

export const AGE_RATINGS = ["L", "10", "12", "14", "16"] as const;
export const ageRatingSchema = z.enum(AGE_RATINGS);
export type AgeRating = z.infer<typeof ageRatingSchema>;

export const APP_STATUSES = [
  "draft",
  "listed",
  "hidden",
  "suspended",
  "removed",
] as const;
export type ArcadeAppStatus = (typeof APP_STATUSES)[number];

export const MEDIA_KINDS = ["icon", "tile", "cover", "screenshot"] as const;
export const mediaKindSchema = z.enum(MEDIA_KINDS);
export type ArcadeMediaKind = z.infer<typeof mediaKindSchema>;

/** How many of each a listing holds (`arcade.md` 9.2). */
export const MEDIA_SLOTS: Record<ArcadeMediaKind, number> = {
  icon: 1,
  tile: 1,
  cover: 1,
  screenshot: 6,
};

/** The host's close codes (`arcade.md` 6.2). */
export const HOST_CLOSE_CODES = [4000, 4001, 4002, 4003, 4004, 4010] as const;

/** A slug as the database's CHECK has it, so a typo is refused before a round trip. */
export const ARCADE_SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
/** The launch's frame id: 22 base64url characters. */
export const FRAME_ID = /^[A-Za-z0-9_-]{22}$/;
/** What a game's server sends as the identity token's nonce. */
export const IDENTITY_NONCE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * A nickname: 2 to 32 characters, with no whitespace at either end, and
 * none of them a control, bidi or zero-width character, which would let one
 * name pass for another, nor one that draws nothing or a blank, which would
 * read as no name in the game and in Settings. The database holds the same
 * rule (`private.arcade_nickname_valid`, 0127); this is so the dialog can
 * say so before sending.
 */
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 32;
// Control characters (C0, DEL, C1), the soft hyphen, the combining grapheme
// joiner, the Arabic letter mark, the Hangul fillers (choseong, jungseong,
// the compatibility one and the halfwidth one), the Khmer inherent vowels,
// the Mongolian variation selectors and vowel separator, zero-width
// characters and the left-to-right and right-to-left marks, bidi embeddings
// and overrides, the word joiner, invisible operators and isolates, the
// BOM, the interlinear annotation marks and the tag characters.
const NICKNAME_FORBIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}]/u;
export function nicknameAllowed(value: string) {
  const length = [...value].length;
  return (
    length >= NICKNAME_MIN &&
    length <= NICKNAME_MAX &&
    value.trim() === value &&
    !NICKNAME_FORBIDDEN.test(value)
  );
}
export const nicknameSchema = z
  .string()
  .refine(nicknameAllowed, "nickname_invalid");

// --- Refusals -----------------------------------------------------------

/**
 * Every reason an Arcade refusal can carry (`arcade-contract.md` section 1),
 * by the HTTP class it answers with. The interface localizes `reason`; the
 * server maps a definer's refusal through `server/refusals.ts`.
 */
export const ARCADE_REFUSALS = {
  forbidden: [
    "not_owner",
    "not_allowlisted",
    "two_factor_required",
    "mfa_required",
    "email_unverified",
    "account_too_new",
    "adult_required",
    "terms_required",
    "banned",
    "not_playable",
    "age_restricted",
    "birth_date_required",
    "account_suspended",
    "grant_required",
    "scope_not_declared",
    "play_inactive",
    "passkey_required",
    "own_app",
    "not_reviewer",
    "claim_required",
    "play_time_required",
    "admin_required",
    "remove_from_arcade_first",
    "reauthentication_required",
    "same_reviewer",
  ],
  not_found: [
    "app_not_found",
    "release_not_found",
    "listing_not_found",
    "play_not_found",
    "check_not_found",
    "override_not_found",
  ],
  invalid_request: [
    "slug_invalid",
    "slug_reserved",
    "url_invalid",
    "url_denied",
    "data_events_url_required",
    "nickname_invalid",
    "nonce_invalid",
    "fields_invalid",
    "media_invalid",
  ],
  conflict: [
    "slug_taken",
    "origin_in_use",
    "release_locked",
    "listing_locked",
    "release_not_approved",
    "check_required",
    "check_failed",
    "check_stale",
    "approval_too_old",
    "provider_changed",
    "rollback_too_far",
    "review_claimed",
    "already_enabled",
    "lease_lost",
    "override_expired",
  ],
  rate_limited: ["rate_limited"],
  unavailable: ["identity_unavailable"],
} as const;

export type ArcadeRefusalReason =
  (typeof ARCADE_REFUSALS)[keyof typeof ARCADE_REFUSALS][number];

/**
 * Every error body: `reason` is present on every Arcade refusal. `field`
 * names the one input a refusal is about, when it is about one: the
 * database's DETAIL (`name`, `entry_url`, `tags.2`, `name_reserved`) or the
 * first segment of the first path the schema refused. Always one, never a
 * list, so a reader looks in one place.
 */
export type ArcadeErrorBody = {
  error: {
    code: string;
    message: string;
    reason?: ArcadeRefusalReason;
    retry_after?: number;
    field?: string;
  };
};

// --- Checks and signals -------------------------------------------------

/**
 * One same-origin script the checker fetched: what it answered and the hash
 * of the bytes it read, so the staff diff shows a changed game bundle behind
 * an unchanged entry page. `sha256` is null when the script did not answer
 * 200; `truncated` says the read stopped at the checker's allowance, so the
 * hash covers only the start.
 */
export const scriptHashSchema = z.object({
  url: z.string(),
  status: z.number().nullable(),
  sha256: z.string().nullable(),
  bytes: z.number(),
  truncated: z.boolean(),
});
export type ScriptHash = z.infer<typeof scriptHashSchema>;

export const signalsSchema = z.object({
  script_origins: z.array(z.string()),
  frame_origins: z.array(z.string()),
  form_actions: z.array(z.string()),
  connect_hints: z.array(z.string()),
  meta_refresh: z.array(z.string()),
  password_fields: z.number(),
  payment_fields: z.number(),
  clickfix: z.array(z.string()),
  tracker_origins: z.array(z.string()),
  undeclared_origins: z.array(z.string()),
  uloggd_lookalike: z.boolean(),
  sdk_version: z.string().nullable(),
  scripts_scanned: z.number(),
  // Optional because checks recorded before the checker hashed scripts lack
  // it, and the diff must read them as "not recorded", never as "no scripts".
  script_hashes: z.array(scriptHashSchema).optional(),
});
export type Signals = z.infer<typeof signalsSchema>;

export const urlCheckSchema = z.object({
  id: z.string(),
  kind: z.string(),
  checked_at: timestamp,
  passed: z.boolean(),
  proof_ok: z.boolean(),
  redirect_ok: z.boolean(),
  framing_ok: z.boolean(),
  status_code: z.number().nullable(),
  location: z.string().nullable(),
  content_type: z.string().nullable(),
  entry_sha256: z.string().nullable(),
  changed_since_approval: z.boolean(),
  provider: z.string().nullable(),
  network: z.object({
    addresses: z.array(z.string()),
    cname_chain: z.array(z.string()),
    tls_issuer: z.string().nullable(),
    tls_spki_sha256: z.string().nullable(),
    hsts: z.string().nullable(),
  }),
  signals: signalsSchema,
  error: z.string().nullable(),
});
export type UrlCheck = z.infer<typeof urlCheckSchema>;

// --- Listings -----------------------------------------------------------

export const LISTING_LIMITS = {
  name: [2, 40],
  tagline: 80,
  description: 2000,
  tags: 5,
  controller_name: [2, 120],
  privacy_contact: 254,
} as const;

// Must match `private.arcade_tags()` in order (`tests/unit/features/arcade/tags.test.mts`).
export const ARCADE_TAGS = [
  "action",
  "adventure",
  "arcade",
  "board",
  "card",
  "casual",
  "educational",
  "fighting",
  "horror",
  "idle",
  "music",
  "platformer",
  "puzzle",
  "racing",
  "retro",
  "rhythm",
  "roguelike",
  "rpg",
  "sandbox",
  "shooter",
  "simulation",
  "sports",
  "strategy",
  "tower-defense",
  "trivia",
  "visual-novel",
  "word",
] as const;
export const arcadeTagSchema = z.enum(ARCADE_TAGS);
export type ArcadeTag = z.infer<typeof arcadeTagSchema>;

/** Per-locale description text; `default_locale` says which one leads. */
export const listingDescriptionSchema = z
  .object({
    default_locale: localeSchema,
    "pt-BR": z.string().max(LISTING_LIMITS.description).optional(),
    en: z.string().max(LISTING_LIMITS.description).optional(),
    es: z.string().max(LISTING_LIMITS.description).optional(),
  })
  .strict()
  .refine(
    (value) => (value[value.default_locale]?.trim().length ?? 0) > 0,
    "the default locale needs a description",
  );

/**
 * The privacy contact is an email address or an https page. Kept loose on
 * purpose: the database decides, and this only refuses what is plainly
 * neither.
 */
const privacyContact = z
  .string()
  .trim()
  .min(3)
  .max(LISTING_LIMITS.privacy_contact)
  .refine(
    (value) =>
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ||
      /^https:\/\/[^\s]+$/i.test(value),
    "an email address or an https URL",
  );

export const listingDraftInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(LISTING_LIMITS.name[0])
      .max(LISTING_LIMITS.name[1]),
    tagline: z.string().trim().max(LISTING_LIMITS.tagline),
    description: listingDescriptionSchema,
    tags: z.array(arcadeTagSchema).max(LISTING_LIMITS.tags),
    age_rating: ageRatingSchema,
    orientation: orientationSchema,
    platforms: z.array(platformSchema).min(1).max(2),
    privacy_url: httpsUrl,
    terms_url: httpsUrl.nullable(),
    support_url: httpsUrl,
    controller_name: z
      .string()
      .trim()
      .min(LISTING_LIMITS.controller_name[0])
      .max(LISTING_LIMITS.controller_name[1]),
    controller_country: z.string().regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2"),
    privacy_contact: privacyContact,
  })
  .strict();
export type ListingDraftInput = z.infer<typeof listingDraftInputSchema>;

const reviewSummarySchema = z.object({
  decision: z.string(),
  reasons: z.array(z.string()),
  note_to_developer: z.string().nullable(),
});
export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

export const mediaRefSchema = z.object({
  kind: mediaKindSchema,
  position: z.number(),
  image_url: z.string(),
});
export type ArcadeMedia = z.infer<typeof mediaRefSchema>;

export const listingSchema = z.object({
  name: z.string(),
  tagline: z.string(),
  description: z.object({
    default_locale: localeSchema,
    "pt-BR": z.string().optional(),
    en: z.string().optional(),
    es: z.string().optional(),
  }),
  tags: z.array(z.string()),
  age_rating: ageRatingSchema,
  orientation: orientationSchema,
  platforms: z.array(platformSchema),
  privacy_url: z.string(),
  terms_url: z.string().nullable(),
  support_url: z.string(),
  controller_name: z.string(),
  controller_country: z.string(),
  privacy_contact: z.string(),
  id: z.string(),
  number: z.number(),
  status: z.string(),
  media: z.array(mediaRefSchema),
  submitted_at: timestamp.nullable(),
  decided_at: timestamp.nullable(),
  review: reviewSummarySchema.nullable(),
});
/**
 * A listing as the readers answer it. Its tags stay plain text: the reader
 * returns what the database holds, and a tag this build does not know yet
 * (a newer list during a deploy) is still a tag.
 */
export type Listing = Omit<ListingDraftInput, "tags"> & {
  tags: string[];
  id: string;
  number: number;
  status: string;
  media: ArcadeMedia[];
  submitted_at: string | null;
  decided_at: string | null;
  review: ReviewSummary | null;
};

// --- Releases -----------------------------------------------------------

export const RELEASE_LIMITS = {
  third_parties: 20,
  purpose: 200,
  notes: 2000,
} as const;

export const releaseDraftInputSchema = z
  .object({
    entry_url: releaseUrl,
    capabilities: z.array(capabilitySchema).max(CAPABILITIES.length),
    scopes: z.array(arcadeScopeSchema).max(ARCADE_SCOPES.length),
    orientation: orientationSchema,
    platforms: z.array(platformSchema).min(1).max(2),
    third_parties: z
      .array(
        z
          .object({
            origin: releaseUrl,
            purpose: z.string().trim().min(1).max(RELEASE_LIMITS.purpose),
          })
          .strict(),
      )
      .max(RELEASE_LIMITS.third_parties),
    data_events_url: releaseUrl.nullable(),
    notes: z.string().max(RELEASE_LIMITS.notes),
  })
  .strict();
export type ReleaseDraftInput = z.infer<typeof releaseDraftInputSchema>;

export type Release = ReleaseDraftInput & {
  id: string;
  number: number;
  status: string;
  entry_origin: string;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  approved_at: string | null;
  review: ReviewSummary | null;
  last_check: UrlCheck | null;
  live: boolean;
  previous_live: boolean;
  can_make_live: boolean;
  can_test: boolean;
};

// --- The developer's view -----------------------------------------------

export type ArcadeOwnerView = {
  id: string;
  slug: string;
  status: ArcadeAppStatus;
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
    /**
     * The newest refused revision, when it is newer than the approved one,
     * with the reviewer's reasons and note in `review`; else null. A draft
     * starts from it while it is the newest, so a refusal is fixed rather
     * than retyped.
     */
    rejected: Listing | null;
  };
  releases: Release[];
  data_events: {
    pending: number;
    /**
     * How many of `pending` wait for an events URL (0129): the app has no
     * approved or live release that names one, so they are not attempted and
     * never mailed as failing. `pending` keeps its v1 meaning and counts them
     * too. They go out once such a release is approved, or are dropped after
     * 30 days.
     * Optional because it was added to an existing answer: one from a
     * database before 0129 lacks it, and a reader takes that as 0.
     */
    held?: number;
    failed: number;
    oldest_pending_at: string | null;
  };
  events: { kind: string; at: string; release_id: string | null }[];
  /**
   * What the developer has to know now, or null. A suspension and an app
   * flag carry the reason staff wrote for the developer (null when none was
   * given); a hidden game carries why: `invariant` (two failed checks) or
   * `provider_change`. A flagged game keeps `status: "listed"` but is not
   * playable, so this, not the status, says whether it is on the air.
   */
  notice: ArcadeOwnerNotice | null;
};

export type ArcadeOwnerNotice = {
  kind: "suspended" | "flagged" | "hidden";
  reason: string | null;
  at: string;
};

/**
 * One app's Arcade state in a line, for the portal's apps list
 * (`public.arcade_owner_summary`, 0129): the `arcade` member of the
 * session-only apps routes, null for an app without Arcade and for anyone
 * but its owner. It names states and counts only, never a notice's reason,
 * a staff note, a check's kind or a re-review date: it is read on every row
 * of a list, and the Arcade pages read the rest from the owner view.
 */
export type ArcadeOwnerSummary = {
  slug: string;
  status: ArcadeAppStatus;
  hidden_reason: string | null;
  notice: ArcadeOwnerNotice["kind"] | null;
  live_release_number: number | null;
  listing: {
    approved: boolean;
    pending: "submitted" | "in_review" | null;
    draft: boolean;
    rejected: boolean;
  };
  releases: {
    draft: number;
    /** Submitted plus in review. */
    pending: number;
    /** Approved and newer than the live release (any approved one when none is live). */
    ready: number;
    /** The newest release was refused. */
    rejected_latest: boolean;
  };
  /** Counted as the owner view counts them; `held` is the part of `pending` waiting for an events URL. */
  data_events: { pending: number; held: number; failed: number };
};

export type Eligibility = {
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

// --- Public reads -------------------------------------------------------

export type DirectoryItem = {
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

export type AppPage = DirectoryItem & {
  /** The report dialog on the store page names the app by id. */
  app_id: string;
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

export type Grant = {
  app_id: string;
  slug: string;
  name: string;
  icon_url: string | null;
  scopes: string[];
  nickname: string;
  granted_at: string;
  revoked_at: string | null;
};

// --- Host-internal routes (/api/arcade, plain fetch) --------------------

export const framePolicyQuerySchema = z.object({
  kind: launchKindSchema,
  target: z.string().min(1).max(64),
});
export type FramePolicyQuery = z.infer<typeof framePolicyQuerySchema>;
export type FramePolicy = {
  origin: string | null;
  app_id: string | null;
  release_id: string | null;
};

export const launchRequestSchema = z
  .object({
    kind: launchKindSchema,
    target: z.string().min(1).max(64),
    platform: platformSchema,
    locale: localeSchema,
  })
  .strict();
export type LaunchRequest = z.infer<typeof launchRequestSchema>;

export type LaunchResponse = {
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
  capabilities: Capability[];
  scopes: ArcadeScope[];
  orientation: Orientation;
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
  /** Echoed from the launch request, for the launch URL (`arcade.md` 3.5). */
  platform: Platform;
  locale: Locale;
};
/**
 * What `launch_arcade_app` returns: the launch before the route adds the
 * frame's ceiling, the heartbeat interval and the request's own platform and
 * locale.
 */
export type LaunchRecord = Omit<
  LaunchResponse,
  "sandbox" | "allow" | "heartbeat_seconds" | "platform" | "locale"
>;

/** The longest gap a heartbeat may credit, in seconds. */
export const ACTIVE_SECONDS_MAX = 120;

export const heartbeatRequestSchema = z
  .object({
    instance_id: uuid,
    frame_id: z.string().regex(FRAME_ID),
    active_seconds: z.number().int().min(0).max(ACTIVE_SECONDS_MAX),
  })
  .strict();
export type HeartbeatRequest = z.infer<typeof heartbeatRequestSchema>;
export type HeartbeatResponse = {
  state: "ok" | "closed";
  close_code: 4003 | 4010 | null;
  scopes: string[];
};

/** `sendBeacon` sends the heartbeat's body to `/api/arcade/end`. */
export const endRequestSchema = heartbeatRequestSchema;
export type EndRequest = HeartbeatRequest;

export const noticeRequestSchema = z.object({ instance_id: uuid }).strict();
export type NoticeRequest = z.infer<typeof noticeRequestSchema>;

export const consentRequestSchema = z
  .object({
    instance_id: uuid,
    scopes: z.array(arcadeScopeSchema).min(1).max(ARCADE_SCOPES.length),
    nickname: nicknameSchema,
    consent_version: z.string().min(1).max(32),
    locale: localeSchema,
  })
  .strict();
export type ConsentRequest = z.infer<typeof consentRequestSchema>;
export type ConsentResponse = { scopes: string[]; nickname: string };

export const playerQuerySchema = z.object({ instance_id: uuid });
export type PlayerQuery = z.infer<typeof playerQuerySchema>;
export type PlayerResponse = { id: string; nickname: string };

export const identityRequestSchema = z
  .object({
    instance_id: uuid,
    nonce: z.string().regex(IDENTITY_NONCE),
  })
  .strict();
export type IdentityRequest = z.infer<typeof identityRequestSchema>;
export type IdentityResponse = { token: string; expires_at: string };

export const VIOLATION_KINDS = [
  "frame-src",
  "navigation",
  "flood",
  "handshake",
] as const;
export const violationRequestSchema = z
  .object({
    instance_id: uuid,
    kind: z.enum(VIOLATION_KINDS),
    detail: z.string().max(200).optional(),
  })
  .strict();
export type ViolationRequest = z.infer<typeof violationRequestSchema>;

/** The worker's body to `/api/arcade/recheck` and `/api/arcade/deliver-event`. */
export const workerRequestSchema = z.object({ id: uuid, token: uuid }).strict();
export type WorkerRequest = z.infer<typeof workerRequestSchema>;

// --- Developer routes, /api/v1/account/apps/{id}/arcade -----------------

export const enableArcadeRequestSchema = z
  .object({
    slug: z.string().regex(ARCADE_SLUG, "slug_invalid"),
    terms_version: z.string().min(1).max(32),
  })
  .strict();
export type EnableArcadeRequest = z.infer<typeof enableArcadeRequestSchema>;

/** `GET /arcade`. */
export type ArcadeOwnerState = {
  eligibility: Eligibility;
  app: ArcadeOwnerView | null;
};
export type ArcadeOwnerStateResponse = V1<ArcadeOwnerState>;
/** `POST /arcade` (201) and `POST /remove`. */
export type ArcadeAppResponse = V1<{ app: ArcadeOwnerView }>;
/** `PUT /listing` and `POST /listing/submit`. */
export type ListingResponse = V1<{ listing: Listing }>;

/** The multipart fields of `POST /media`, beside `file`. */
export const mediaUploadFieldsSchema = z
  .object({
    kind: mediaKindSchema,
    position: z.coerce
      .number()
      .int()
      .min(0)
      .max(MEDIA_SLOTS.screenshot - 1),
  })
  .strict();
export type MediaUploadFields = z.infer<typeof mediaUploadFieldsSchema>;
export const mediaDeleteQuerySchema = z.object({
  kind: mediaKindSchema,
  position: z.coerce
    .number()
    .int()
    .min(0)
    .max(MEDIA_SLOTS.screenshot - 1),
});
export type MediaDeleteQuery = MediaUploadFields;
/** `POST /media` (201) answers the stored image; `DELETE /media` the same with `image_url: null`. */
export type MediaResponse = V1<ArcadeMedia>;
export type MediaDeleteResponse = V1<{
  kind: ArcadeMediaKind;
  position: number;
  image_url: null;
}>;

export type ReleasesResponse = V1<Release[]>;
/** `POST /releases` (201), `PUT /releases/{rid}`, `POST /releases/{rid}/withdraw`. */
export type ReleaseResponse = V1<{ release: Release }>;
export type CheckResponse = V1<{ check: UrlCheck }>;
export type SubmitReleaseResponse = V1<{ release: Release; check: UrlCheck }>;
export type MakeLiveResponse = V1<{ app: ArcadeOwnerView; check: UrlCheck }>;

/**
 * The owner's development URL (`/arcade/override`, 0129): one per app, for
 * 24 hours, opened only by the owner in the player, with the capabilities,
 * scopes, orientation and platforms of a base release of the same app.
 * `ready` is what the portal waits for before it offers to open it: not
 * expired and nothing blocking it. `blocked_reason` names what blocks it
 * otherwise, in the refusal vocabulary, so the portal says it in the same
 * words a launch would.
 */
export type DevOverride = {
  url: string;
  origin: string;
  /** The origin without its scheme, the port kept: what the player's bar names. */
  host: string;
  loopback: boolean;
  release_id: string;
  release_number: number;
  set_at: string;
  expires_at: string;
  expired: boolean;
  ready: boolean;
  blocked_reason: ArcadeRefusalReason | null;
  /** Saves left in the last day for this app (20 a day; clearing is free). */
  changes_left: number;
};

/**
 * `PUT /arcade/override`. The URL is only bounded here: its grammar differs
 * from a release's (plain http on loopback at any port), and the route runs
 * `parseOverrideUrl` and the address check on it before the database does.
 */
export const devOverrideInputSchema = z
  .object({
    url: z.string().min(1).max(ARCADE_URL_MAX),
    release_id: uuid,
  })
  .strict();
export type DevOverrideInput = z.infer<typeof devOverrideInputSchema>;
/** `GET`, `PUT` and `DELETE /arcade/override`; `DELETE` answers `override: null`. */
export type DevOverrideResponse = V1<{ override: DevOverride | null }>;

// --- Player routes, /api/v1/account/arcade ------------------------------

export type GrantsResponse = V1<Grant[]>;
export const grantPatchSchema = z.object({ nickname: nicknameSchema }).strict();
export type GrantPatchRequest = z.infer<typeof grantPatchSchema>;
export type GrantResponse = V1<{ grant: Grant }>;
/** `DELETE /grants/{appId}[?forget=true]`. */
export type GrantDeleteResponse = V1<null>;

// --- Public routes, /api/v1/arcade --------------------------------------

export const DIRECTORY_PAGE_MAX = 60;
export const directoryQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(DIRECTORY_PAGE_MAX).optional(),
});
export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;
export type DirectoryResponse = { data: DirectoryItem[]; next: string | null };
export type AppPageResponse = V1<AppPage>;

export type Jwks = {
  keys: {
    kty: "EC";
    crv: "P-256";
    x: string;
    y: string;
    kid: string;
    alg: "ES256";
    use: "sig";
  }[];
};

// --- Reports ------------------------------------------------------------

export const arcadeReportSchema = z
  .object({
    on: z.literal("ARCADE_APP"),
    id: uuid,
    reason: z.string(),
    details: z.string().max(1000).nullable().optional(),
    instance_id: uuid.nullable().optional(),
  })
  .strict();
export type ArcadeReportRequest = z.infer<typeof arcadeReportSchema>;

// --- Moderation: POST /api/moderation actions ---------------------------

export const ARCADE_ITEM_KINDS = ["release", "listing", "rereview"] as const;
export type ArcadeItemKind = (typeof ARCADE_ITEM_KINDS)[number];

/**
 * Why a re-review is waiting: the weekly draw (`sample`), the quarterly
 * floor (`quarterly`), staff by hand (`staff`), or a hosting provider that
 * changed (`provider_change`). Staff only: the developer is never told a
 * re-review was drawn.
 */
export const ARCADE_REREVIEW_SOURCES = [
  "sample",
  "quarterly",
  "staff",
  "provider_change",
] as const;
export type ArcadeRereviewSource = (typeof ARCADE_REREVIEW_SOURCES)[number];

/** How many games the weekly draw samples, beside those the floor makes due. */
export const REREVIEW_SAMPLE_MAX = 10;

/** The canned refusal reasons of the review console (`arcade.md` 10.2). */
export const ARCADE_REVIEW_REASONS = [
  "credential_or_payment_form",
  "clickfix_or_install",
  "loot_box_or_paid_random",
  "ads_tracking_or_fingerprinting",
  "user_chat_or_ugc",
  "undeclared_third_party",
  "rating_mismatch",
  "sexual_content",
  "child_safety",
  "impersonation_or_uloggd_lookalike",
  "unlicensed_ip",
  "broken_or_not_as_described",
  "privacy_policy_or_controller_missing",
  "scope_or_capability_unjustified",
  "other",
] as const;
export type ArcadeReviewReason = (typeof ARCADE_REVIEW_REASONS)[number];

/**
 * The review checklist (`arcade.md` 10.2), one key per line, stored on
 * `arcade_reviews.checklist` as `{key: boolean}`.
 */
export const ARCADE_CHECKLIST = [
  "plays_as_described",
  "no_credential_forms",
  "no_clickfix",
  "no_monetization_or_tracking",
  "no_user_communication",
  "justified_permissions",
  "privacy_and_controller_work",
  "no_deception_or_unlicensed_ip",
] as const;
export type ArcadeChecklistKey = (typeof ARCADE_CHECKLIST)[number];
const checklistSchema = z.record(z.enum(ARCADE_CHECKLIST), z.boolean());

const reviewNote = z.string().trim().max(2000).nullable();
const reviewReasons = z
  .array(z.enum(ARCADE_REVIEW_REASONS))
  .max(ARCADE_REVIEW_REASONS.length);

export const arcadeModerationActionSchemas = [
  z
    .object({
      do: z.literal("arcade_claim"),
      item_kind: z.enum(ARCADE_ITEM_KINDS),
      target: uuid,
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_release_claim"),
      item_kind: z.enum(ARCADE_ITEM_KINDS),
      target: uuid,
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_check"),
      app_id: uuid,
      release_id: uuid,
      kind: z.enum(["approval", "staff"]),
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_decide_release"),
      release_id: uuid,
      decision: z.enum(["approved", "rejected"]),
      reasons: reviewReasons,
      note_to_developer: reviewNote,
      staff_note: reviewNote,
      checklist: checklistSchema,
      check_id: uuid.nullable(),
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_decide_listing"),
      listing_id: uuid,
      decision: z.enum(["approved", "rejected"]),
      reasons: reviewReasons,
      note_to_developer: reviewNote,
      staff_note: reviewNote,
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_decide_rereview"),
      app_id: uuid,
      decision: z.enum(["passed", "suspended"]),
      reasons: reviewReasons,
      note_to_developer: reviewNote,
      staff_note: reviewNote,
      checklist: checklistSchema,
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_app"),
      app_id: uuid,
      action: z.enum(["suspend", "restore", "schedule_rereview"]),
      reason: z.string().trim().max(1000).nullable(),
      note: z.string().trim().max(2000).nullable(),
      report_ids: z.array(uuid).max(100),
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_flag"),
      level: z.enum(["global", "app"]),
      app_id: uuid.nullable(),
      active: z.boolean(),
      reason: z.string().trim().max(1000).nullable(),
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_access"),
      kind: z.enum(["publisher", "reviewer"]),
      profile_id: uuid,
      allowed: z.boolean(),
      note: z.string().trim().max(1000).nullable(),
    })
    .strict(),
  z
    .object({
      do: z.literal("arcade_denylist"),
      pattern: z
        .string()
        .trim()
        .regex(/^(\*\.)?[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/),
      active: z.boolean(),
      reason: z.string().trim().max(1000).nullable(),
    })
    .strict(),
  // The terms and consent versions are not settings: each names a text this
  // build renders, so a version changes with its text, in a build and a
  // migration together, never from the console.
  z
    .object({
      do: z.literal("arcade_settings"),
      changes: z
        .object({
          require_staff_passkey: z.boolean().optional(),
          min_player_age: z.number().int().min(12).max(18).optional(),
          rereview_sample_size: z
            .number()
            .int()
            .min(0)
            .max(REREVIEW_SAMPLE_MAX)
            .optional(),
        })
        .strict(),
    })
    .strict(),
] as const;
export const arcadeModerationActionSchema = z.discriminatedUnion(
  "do",
  arcadeModerationActionSchemas,
);
export type ArcadeModerationAction = z.infer<
  typeof arcadeModerationActionSchema
>;

/** What each action answers under the moderation route's `data`. */
export type ArcadeClaimResult = {
  claimed_until: string;
  persona: { subject: string; nickname: string } | null;
  /** The persona's play counted so far, which the approval needs 180 of. */
  played_seconds: number;
};
export type ArcadeStaffCheckResult = { check: UrlCheck | null };
export type ArcadeDecisionResult = {
  id: string;
  kind: ArcadeItemKind;
  decision: string;
  decided_at: string;
};

// --- Moderation: GET /api/moderation?arcade=... -------------------------

export const ARCADE_QUEUE_KINDS = ["pending", "mine", "rereview"] as const;
export type ArcadeQueueKind = (typeof ARCADE_QUEUE_KINDS)[number];

export const arcadeModerationReadSchema = z.discriminatedUnion("arcade", [
  z.object({
    arcade: z.literal("queue"),
    queue: z.enum(ARCADE_QUEUE_KINDS).default("pending"),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
  z.object({
    arcade: z.literal("item"),
    item_kind: z.enum(ARCADE_ITEM_KINDS),
    target: uuid,
  }),
  z.object({
    arcade: z.literal("published"),
    q: z.string().trim().max(80).optional(),
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  }),
  z.object({ arcade: z.literal("access") }),
  z.object({ arcade: z.literal("coverage") }),
  // Two checks of a release compared; without `base` or `head` the reader
  // picks the pair a reviewer most often wants (`ArcadeCheckDiff`).
  z.object({
    arcade: z.literal("diff"),
    release: uuid,
    base: uuid.optional(),
    head: uuid.optional(),
  }),
]);
export type ArcadeModerationRead = z.infer<typeof arcadeModerationReadSchema>;

/**
 * The staff readers' JSON (0128). The definer functions own these shapes;
 * they are written down here so the console and the functions agree on them.
 */
export type ArcadeQueueItem = {
  item_kind: ArcadeItemKind;
  /** The release id, the listing id, or the app id for a re-review. */
  id: string;
  app_id: string;
  slug: string;
  name: string;
  icon_url: string | null;
  number: number | null;
  entry_url: string | null;
  submitted_at: string;
  claimed_until: string | null;
  claimed_by_me: boolean;
  last_check: { passed: boolean; checked_at: string } | null;
  /** Why a re-review is waiting; null for a release or a listing. */
  rereview_source: ArcadeRereviewSource | null;
  /** The viewer approved the live release this re-review is about. */
  approved_by_me: boolean;
};
export type ArcadeQueuePage = {
  data: ArcadeQueueItem[];
  next: string | null;
};

export type ArcadeTimelineEntry = {
  kind: string;
  at: string;
  release_id: string | null;
  actor: string | null;
  metadata: Record<string, unknown> | null;
};

/**
 * The data events URL as the newest check of the release found it: DNS and
 * the address rules only (no request is ever sent to it before approval),
 * null when no check has completed. `checked` is false when the release
 * names no URL; `ok` is null until a check could judge it.
 */
export type ArcadeDataEventsCheck = {
  checked: boolean;
  ok: boolean | null;
  error: string | null;
  checked_at: string;
};

/** A release as the reviewer reads it: the developer's, plus what only staff see. */
export type ArcadeReviewRelease = Release & {
  data_events_check: ArcadeDataEventsCheck | null;
};

export type ArcadeReviewItem = {
  item_kind: ArcadeItemKind;
  id: string;
  app_id: string;
  slug: string;
  status: ArcadeAppStatus;
  developer: { profile_id: string | null; username: string | null };
  release: ArcadeReviewRelease | null;
  listing: Listing | null;
  /** The approved listing a revision would replace, for the side-by-side view. */
  previous_listing: Listing | null;
  /** Newest first. Comparing two of them is the diff reader's (`ArcadeCheckDiff`). */
  checks: UrlCheck[];
  declared_origins: string[];
  detected_origins: string[];
  claim: {
    claimed_until: string;
    mine: boolean;
    persona: { subject: string; nickname: string } | null;
    played_seconds: number;
    /**
     * The claim is held by whoever approved the live release (the
     * one-reviewer exception). The item reader always says it; a claim the
     * console shows from the claim action's own answer lacks it until the
     * item is read again.
     */
    same_reviewer?: boolean;
  } | null;
  timeline: ArcadeTimelineEntry[];
  /** Why and since when a re-review waits; null for a release or a listing. */
  rereview: ArcadeRereviewInfo | null;
  /** The viewer approved the live release (false for a release or a listing). */
  approved_by_me: boolean;
  /**
   * The different-reviewer rule as it applies to the viewer: `same_reviewer`
   * when they approved the live release and someone else could take the
   * re-review (their claim is refused), `same_reviewer_exception` when they
   * approved it and nobody else can (their claim is allowed and recorded).
   */
  claim_rule: "same_reviewer" | "same_reviewer_exception" | null;
};

/**
 * A re-review as staff read it. Every key is always there. The factors are
 * the weekly draw's, recorded when it scheduled the game, and null for one
 * scheduled another way (by hand, or by a provider change). `source` and
 * `requested_at` are null when none waits any more, as when the item is
 * read after the re-review was decided.
 */
export type ArcadeRereviewInfo = {
  source: ArcadeRereviewSource | null;
  requested_at: string | null;
  /** The ISO week (its Monday) of the draw that scheduled it. */
  week: string | null;
  players_28d: number | null;
  hash_changes: number | null;
  days_since_review: number | null;
  weight: number | null;
  /** When a person last vouched for the live release. */
  last_reviewed_at: string | null;
};

export type ArcadePublishedItem = {
  app_id: string;
  slug: string;
  name: string;
  icon_url: string | null;
  status: ArcadeAppStatus;
  hidden_reason: string | null;
  live_release_id: string | null;
  entry_url: string | null;
  last_check: UrlCheck | null;
  changed_since_approval: boolean;
  data_events: { pending: number; failed: number };
  flagged: boolean;
  open_reports: number;
  listed_at: string | null;
  timeline: ArcadeTimelineEntry[];
  /** When the live release was last approved or passed a re-review; null without one. */
  last_reviewed_at: string | null;
  /** A re-review waiting, and why; null when none is. */
  rereview: { source: ArcadeRereviewSource; requested_at: string } | null;
};
export type ArcadePublishedPage = {
  data: ArcadePublishedItem[];
  next: string | null;
};

export type ArcadeAccessOverview = {
  publishers: {
    profile_id: string;
    username: string | null;
    note: string | null;
    added_at: string;
  }[];
  reviewers: {
    profile_id: string;
    username: string | null;
    note: string | null;
    added_at: string;
  }[];
  denylist: {
    pattern: string;
    reason: string | null;
    active: boolean;
    added_at: string;
  }[];
  settings: {
    require_staff_passkey: boolean;
    min_player_age: number;
    terms_version: string;
    consent_version: string;
    /** Games the weekly draw samples, 0 to `REREVIEW_SAMPLE_MAX`. */
    rereview_sample_size: number;
  };
  global_kill: boolean;
};

/**
 * `GET /api/moderation?arcade=coverage`: how much of the published catalogue
 * a review has covered in the last quarter (`public.arcade_rereview_coverage`,
 * 0129). `covered` was reviewed within `quarter_days`, `coming_due` between
 * `floor_days` and `quarter_days` ago, `overdue` longer ago; `apps` lists at
 * most 20 of the last two, oldest review first, and `weeks` the 8 newest
 * weekly draws.
 */
export type ArcadeRereviewCoverage = {
  quarter_days: number;
  floor_days: number;
  sample_size: number;
  eligible: number;
  covered: number;
  coming_due: number;
  overdue: number;
  waiting: number;
  apps: {
    app_id: string;
    slug: string;
    name: string;
    icon_url: string | null;
    last_reviewed_at: string | null;
    days_since_review: number | null;
    waiting_since: string | null;
  }[];
  weeks: {
    /** The ISO week's Monday. */
    week: string;
    ran_at: string;
    sample_size: number;
    eligible: number;
    quarterly: number;
    sampled: number;
  }[];
};

/**
 * What a check is to the release under review: its approval's check
 * (`approved`), the live release's approval check when the release is
 * another one (`live_approved`), the check its submission passed
 * (`submitted`), or its newest (`latest`). Null for any other check.
 */
export type ArcadeCheckAnchor =
  "approved" | "live_approved" | "submitted" | "latest" | null;

/** One side of a check diff: the check, its release, and why it was picked. */
export type ArcadeCheckSide = UrlCheck & {
  anchor: ArcadeCheckAnchor;
  release_id: string;
  release_number: number;
  url: string;
  origin: string;
  x_frame_options: string | null;
  frame_ancestors: string | null;
  /** What the check found of the data events URL; null when it did not judge one. */
  data_events: {
    checked: boolean;
    ok: boolean | null;
    error: string | null;
  } | null;
  /** The third-party origins the side's release declared. */
  declared_origins: string[];
  /** This is the check the side's release was approved on. */
  is_approval: boolean;
};

/** A check the reviewer may pick for either side, without its findings. */
export type ArcadeCheckRef = {
  id: string;
  /** The raw kind (`submit`, `scheduled`, ...); the console words it. */
  kind: string;
  checked_at: string;
  passed: boolean;
  release_id: string;
  release_number: number;
  entry_sha256: string | null;
  provider: string | null;
  anchor: ArcadeCheckAnchor;
};

/**
 * `GET /api/moderation?arcade=diff&release=...[&base=...][&head=...]`
 * (`public.arcade_check_diff`, 0129). Without a pair, `head` is the newest
 * check and `base` the approval's, else the live release's approval check
 * on the same origin, else the submission's, else the one before; either
 * side is null when there is nothing to put there. `history` is what either
 * side may be set to, newest first: the release's newest 30 checks plus the
 * approval checks a side may anchor on (at most 32). The console computes
 * the difference itself.
 */
export type ArcadeCheckDiff = {
  release: {
    id: string;
    app_id: string;
    number: number;
    status: string;
    entry_origin: string;
    approved_at: string | null;
    approved_check_id: string | null;
    live: boolean;
  };
  /** Null for a release never approved; `check_kept` is false once its check was pruned. */
  approval: {
    approved_at: string;
    check_kept: boolean;
    entry_sha256: string | null;
    fingerprint: Record<string, unknown> | null;
  } | null;
  base: ArcadeCheckSide | null;
  head: ArcadeCheckSide | null;
  history: ArcadeCheckRef[];
};
