import "server-only";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withRequestDatabase } from "@/server/db/request-context";
import type { AuthUser } from "@/server/auth/session";
import { registrableDomain } from "@/server/net/registrable-domain";
import { resolveMediaValues } from "@/features/media/media-url";
import {
  ARCADE_REVIEW_REASONS,
  arcadeModerationReadSchema,
  type ArcadeClaimResult,
  type ArcadeDecisionResult,
  type ArcadeModerationAction,
  type ArcadeModerationRead,
  type ArcadeReviewItem,
  type ArcadeStaffCheckResult,
} from "@/features/arcade/contracts";
import type { CheckTarget } from "./arcade-calls";
import { runOpenedCheck } from "./owner-checks";
import {
  forgetArcadeApp,
  forgetArcadeAppById,
  forgetArcadeGlobal,
} from "./playability";
import { sendArcadeMail, type ArcadeMailEvent } from "./arcade-mail";
import { arcadeRefusal, refusalResponse } from "./refusals";

/**
 * The console's Arcade work (`arcade.md` 10), on the staff member's own
 * session: the definer functions check `private.is_moderator()`, the named
 * reviewers, the claim, the persona play time, ADMIN where it applies, and
 * a passkey sign-in where 10.2 asks for one, which is why the passkey flag
 * travels with every call here. Nothing in this file decides who may do
 * what; it names the call, forgets the caches a decision changed, and tells
 * the developer, never naming who decided.
 */

function asStaff<T>(owner: AuthUser, run: (client: PoolClient) => Promise<T>) {
  return withRequestDatabase(
    {
      profileId: owner.id,
      mfaVerified: owner.mfaVerified,
      passkeyVerified: owner.passkeyVerified === true,
    },
    run,
  );
}

async function value<T>(
  client: PoolClient,
  sql: string,
  values: unknown[] = [],
): Promise<T> {
  const { rows } = await client.query<{ value: T }>(sql, values);
  return rows[0]?.value as T;
}

/** A refusal raised here, shaped as the database's own, DETAIL included. */
function refused(code: string, reason: string, detail?: string) {
  return Object.assign(new Error(reason), { code, detail });
}

type ReviewRow = {
  id: string;
  kind: ArcadeDecisionResult["kind"];
  app_id: string;
  release_id: string | null;
  listing_id: string | null;
  decision: string;
  reasons: string[] | null;
  note_to_developer: string | null;
  decided_at: string;
};

function decided(row: ReviewRow): ArcadeDecisionResult {
  return {
    id: row.id,
    kind: row.kind,
    decision: row.decision,
    decided_at: row.decided_at,
  };
}

/** Only the canned reasons reach the developer; a staff note never does. */
function canned(reasons: readonly string[] | null | undefined) {
  return (reasons ?? []).filter((reason) =>
    (ARCADE_REVIEW_REASONS as readonly string[]).includes(reason),
  );
}

/** After a decision: the caches it changed, and the developer's email. */
async function afterDecision(appId: string, mail: ArcadeMailEvent | null) {
  await forgetArcadeAppById(appId);
  if (mail) void sendArcadeMail(appId, null, mail);
}

/** Where moderation has a game: its status, and whether its app flag is set. */
type ModerationState = { status: string; flagged: boolean };

function moderationState(client: PoolClient, appId: string) {
  return value<ModerationState | null>(
    client,
    "select public.arcade_app_moderation_state(target_app => $1::uuid) as value",
    [appId],
  );
}

/**
 * Where the game stands before a staff action on it. Two actions on one
 * game at once (two moderators, a double click) take turns from here to
 * their commit, so the second reads what the first left and mails nothing
 * when it then changes nothing. The functions' own row lock is no help: it
 * is taken after this read, so both would read the old state.
 */
async function stateBefore(client: PoolClient, appId: string) {
  await client.query(
    "select pg_advisory_xact_lock(hashtextextended('arcade_staff_app:' || $1::text, 0))",
    [appId],
  );
  return moderationState(client, appId);
}

/** Stopped by moderation: suspended, or under an app flag. */
function stopped(state: ModerationState) {
  return state.status === "suspended" || state.flagged === true;
}

/**
 * The email a suspension, a restore or an app flag owes the developer,
 * read from where the game was before and after the action, which ran in
 * the same transaction: suspended when it was not stopped and now is, back
 * on Arcade only when it was stopped and players can open it again (listed,
 * not suspended, not flagged), nothing when the action changed nothing.
 * The reason staff wrote is for the developer, as the dialogs say; a canned
 * code is worded, any other text goes as written.
 */
function stateMail(
  before: ModerationState | null | undefined,
  after: ModerationState | null | undefined,
  reason: string | null,
  releasedHold = false,
): ArcadeMailEvent | null {
  if (!before || !after) return null;
  const text = reason?.trim() || null;
  const reasons = text ? canned([text]) : [];
  const note = reasons.length ? null : text;
  if (!stopped(before) && stopped(after))
    return { kind: "app_suspended", reasons, note };
  // A report hold (0132) hides a game without suspending it, so releasing
  // one is a game coming back from `hidden`: said as a restore, once it is
  // listed and no flag still keeps it off, as 0132 sends its notice.
  const held = releasedHold && before.status === "hidden";
  if ((stopped(before) || held) && !stopped(after) && after.status === "listed")
    return { kind: "app_restored", note };
  return null;
}

/**
 * Every game a global flag changes: those with a live release, the only
 * ones whose state or frame policy Redis may hold. Staff read every app.
 */
async function liveApps(client: PoolClient) {
  const { rows } = await client.query<{ id: string; slug: string | null }>(
    `select id, slug from public.arcade_apps
      where live_release_id is not null and status <> 'removed'`,
  );
  return rows.map((row) => ({ appId: row.id, slug: row.slug }));
}

/**
 * The pattern a host denylist entry is kept under. Without a scope it is the
 * pattern as typed; with `domain` (0131) it is every host under the typed
 * host's registrable domain, `*.` and that domain, read from the vendored
 * Public Suffix List, so a ban never widens to a whole public suffix
 * (`*.github.io`). A host that has none (a public suffix itself) is refused
 * as the pattern, rather than denied whole or as typed.
 */
function denylistPattern(asked: {
  pattern: string;
  scope?: "host" | "domain";
}) {
  if (asked.scope !== "domain") return asked.pattern;
  const domain = registrableDomain(asked.pattern);
  if (!domain) throw refused("22023", "fields_invalid", "pattern");
  return `*.${domain}`;
}

/**
 * The games whose live release a host denylist pattern covers: an entry
 * added or lifted makes them unplayable or playable again at their next
 * launch (`arcade_live_ready` reads the list), so their cached state goes
 * with it. Staff read every app and release.
 */
async function appsUnder(client: PoolClient, pattern: string) {
  const whole = pattern.startsWith("*.");
  const { rows } = await client.query<{ id: string; slug: string | null }>(
    `select a.id, a.slug
       from public.arcade_apps a
       join public.arcade_releases r
         on r.id = a.live_release_id and r.app_id = a.id
      cross join lateral (
        select split_part(split_part(r.entry_origin, '://', 2), ':', 1) as host
      ) h
      where a.status <> 'removed'
        and (h.host = $1 or ($2::boolean and h.host like '%.' || $1))`,
    [whole ? pattern.slice(2) : pattern, whole],
  );
  return rows.map((row) => ({ appId: row.id, slug: row.slug }));
}

export async function runArcadeAction(
  owner: AuthUser,
  asked: ArcadeModerationAction,
): Promise<unknown> {
  switch (asked.do) {
    case "arcade_claim":
      return asStaff(owner, (client) =>
        value<ArcadeClaimResult>(
          client,
          `select public.claim_arcade_review(item_kind => $1::text,
             target => $2::uuid) as value`,
          [asked.item_kind, asked.target],
        ),
      );

    case "arcade_release_claim":
      await asStaff(owner, (client) =>
        client.query(
          `select public.release_arcade_review(item_kind => $1::text,
             target => $2::uuid)`,
          [asked.item_kind, asked.target],
        ),
      );
      return null;

    // Verificar agora, and the fresh check an approval needs: opened by the
    // staff function (which names the URL from the release), run here,
    // recorded by the backend role, and read back through the item.
    case "arcade_check": {
      const target = await asStaff(owner, async (client) => {
        const { rows } = await client.query<CheckTarget>(
          `select check_id, check_token, url, origin, data_events_url
             from public.begin_arcade_staff_check(target_app => $1::uuid,
               target_release => $2::uuid, check_kind => $3::text)`,
          [asked.app_id, asked.release_id, asked.kind],
        );
        return rows[0] ?? null;
      });
      if (!target) throw refused("P0002", "release_not_found");
      // The item is read on its own: it only adds the declared third parties
      // to the signals and the check to the answer, and a refusal to read it
      // must not take the check down with it.
      const readItem = () =>
        asStaff(owner, (client) =>
          value<ArcadeReviewItem | null>(
            client,
            `select public.arcade_review_item(item_kind => 'release',
               target => $1::uuid) as value`,
            [asked.release_id],
          ),
        ).catch(() => null);
      const before = await readItem();
      await runOpenedCheck(
        asked.app_id,
        target,
        before?.release?.third_parties.map((party) => party.origin) ?? [],
      );
      const after = await readItem();
      const answer: ArcadeStaffCheckResult = {
        check:
          after?.checks.find((one) => one.id === target.check_id) ??
          after?.checks[0] ??
          null,
      };
      return answer;
    }

    case "arcade_decide_release": {
      // With the release's number, which the email names: a developer with
      // two releases waiting has to know which one was decided.
      const row = await asStaff(owner, (client) =>
        value<ReviewRow & { number: number | null }>(
          client,
          `select to_jsonb(review) || jsonb_build_object('number',
               (select r.number from public.arcade_releases r
                 where r.id = review.release_id)) as value
             from public.decide_arcade_release(target_release => $1::uuid,
               decision => $2::text, reasons => $3::text[],
               note_to_developer => $4::text, staff_note => $5::text,
               checklist => $6::jsonb, passing_check => $7::uuid) review`,
          [
            asked.release_id,
            asked.decision,
            asked.reasons,
            asked.note_to_developer,
            asked.staff_note,
            JSON.stringify(asked.checklist),
            asked.check_id,
          ],
        ),
      );
      await afterDecision(row.app_id, {
        kind: "release_decided",
        release: row.number ?? null,
        decision: row.decision,
        reasons: canned(row.reasons ?? asked.reasons),
        note: asked.note_to_developer,
      });
      return decided(row);
    }

    case "arcade_decide_listing": {
      const row = await asStaff(owner, (client) =>
        value<ReviewRow>(
          client,
          `select to_jsonb(review) as value
             from public.decide_arcade_listing(target_listing => $1::uuid,
               decision => $2::text, reasons => $3::text[],
               note_to_developer => $4::text, staff_note => $5::text) review`,
          [
            asked.listing_id,
            asked.decision,
            asked.reasons,
            asked.note_to_developer,
            asked.staff_note,
          ],
        ),
      );
      await afterDecision(row.app_id, {
        kind: "listing_decided",
        decision: row.decision,
        reasons: canned(row.reasons ?? asked.reasons),
        note: asked.note_to_developer,
      });
      return decided(row);
    }

    case "arcade_decide_rereview": {
      // In turn with a suspension, a restore or a flag on the same game,
      // as those take turns with each other (stateBefore).
      const { row, before, after } = await asStaff(owner, async (client) => {
        const before = await stateBefore(client, asked.app_id);
        const row = await value<ReviewRow>(
          client,
          `select to_jsonb(review) as value
             from public.decide_arcade_rereview(target_app => $1::uuid,
               decision => $2::text, reasons => $3::text[],
               note_to_developer => $4::text, staff_note => $5::text,
               checklist => $6::jsonb) review`,
          [
            asked.app_id,
            asked.decision,
            asked.reasons,
            asked.note_to_developer,
            asked.staff_note,
            JSON.stringify(asked.checklist),
          ],
        );
        return {
          row,
          before,
          after: await moderationState(client, row.app_id),
        };
      });
      // A re-review is never announced (0128, `arcade.md` 10.3): one that
      // passes tells the developer nothing, not even by email, or a covert
      // check would say when it happened. One that suspends is a suspension,
      // and is mailed as one, with its reasons, but only when it stopped the
      // game: one already suspended or flagged was told so then.
      await afterDecision(
        row.app_id,
        row.decision === "suspended" &&
          before &&
          after &&
          !stopped(before) &&
          stopped(after)
          ? {
              kind: "app_suspended",
              reasons: canned(row.reasons ?? asked.reasons),
              note: asked.note_to_developer,
            }
          : null,
      );
      return decided(row);
    }

    // Suspend, restore, schedule a re-review, release a report hold (0132).
    // A suspension is the kill for one game: the caches go at once, so
    // launches, identity tokens and new player documents are refused now and
    // running frames close within a minute. Releasing a hold that hid the
    // game puts it back the same way, and dismisses the reports named. The
    // developer is mailed only when the game's state moved: a second
    // suspension, from another case or a double click, changes nothing, and
    // the database writes nothing for it either.
    case "arcade_app": {
      const { app, before, after } = await asStaff(owner, async (client) => {
        const before = await stateBefore(client, asked.app_id);
        const app = await value<{
          id: string;
          slug: string | null;
          status: string;
        }>(
          client,
          `select to_jsonb(app) as value
             from public.moderate_arcade_app(target_app => $1::uuid,
               app_action => $2::text, reason => $3::text, note => $4::text,
               report_ids => $5::uuid[]) app`,
          [
            asked.app_id,
            asked.action,
            asked.reason,
            asked.note,
            asked.report_ids,
          ],
        );
        return { app, before, after: await moderationState(client, app.id) };
      });
      await forgetArcadeApp(app.id, app.slug);
      const mail = stateMail(
        before,
        after,
        asked.reason,
        asked.action === "release_hold",
      );
      if (mail) void sendArcadeMail(app.id, null, mail);
      return { id: app.id, slug: app.slug, status: app.status };
    }

    // The kill switch. An app flag stops the game as a suspension does, and
    // its developer hears it the same way (only when it moved); a global
    // flag stops every game and tells nobody. Either way the keys of every
    // game it changed go now: launches, identity tokens and new player
    // documents are refused at once, and running frames close at their next
    // heartbeat.
    case "arcade_flag": {
      const target = asked.level === "app" ? asked.app_id : null;
      const { before, after, apps } = await asStaff(owner, async (client) => {
        const before = target ? await stateBefore(client, target) : null;
        await client.query(
          `select public.set_arcade_flag(flag_level => $1::text,
             target_app => $2::uuid, active => $3::boolean, reason => $4::text)`,
          [asked.level, asked.app_id, asked.active, asked.reason],
        );
        return {
          before,
          after: target ? await moderationState(client, target) : null,
          apps: asked.level === "global" ? await liveApps(client) : [],
        };
      });
      if (asked.level === "global") await forgetArcadeGlobal(apps);
      if (asked.app_id) await forgetArcadeAppById(asked.app_id);
      const mail = stateMail(before, after, asked.reason);
      if (target && mail) void sendArcadeMail(target, null, mail);
      return null;
    }

    case "arcade_access":
      await asStaff(owner, (client) =>
        client.query(
          `select public.set_arcade_access(access_kind => $1::text,
             target_profile => $2::uuid, allowed => $3::boolean,
             note => $4::text)`,
          [asked.kind, asked.profile_id, asked.allowed, asked.note],
        ),
      );
      return null;

    // A host, or a whole registrable domain (0131). Answers the pattern the
    // list keeps, so the console shows what was denied.
    case "arcade_denylist": {
      const pattern = denylistPattern(asked);
      const apps = await asStaff(owner, async (client) => {
        await client.query(
          `select public.set_arcade_host_denylist(host_pattern => $1::text,
             active => $2::boolean, reason => $3::text)`,
          [pattern, asked.active, asked.reason],
        );
        return appsUnder(client, pattern);
      });
      await Promise.all(
        apps.map((app) => forgetArcadeApp(app.appId, app.slug)),
      );
      return { pattern };
    }

    // A publisher block (0130) stops the account's writes, not its games:
    // nothing a player reaches changes, so no cache is forgotten.
    case "arcade_publisher_block":
      await asStaff(owner, (client) =>
        client.query(
          `select public.set_arcade_publisher_block(target_profile => $1::uuid,
             blocked => $2::boolean, reason => $3::text)`,
          [asked.profile_id, asked.blocked, asked.reason],
        ),
      );
      return null;

    // A network denylist entry (0131) refuses submitting, approving and
    // going live; a game already live stays as it is, so no cache is
    // forgotten either.
    case "arcade_network_denylist":
      await asStaff(owner, (client) =>
        client.query(
          `select public.set_arcade_network_denylist(entry_kind => $1::text,
             entry_value => $2::text, entry_action => $3::text,
             active => $4::boolean, reason => $5::text)`,
          [asked.kind, asked.value, asked.action, asked.active, asked.reason],
        ),
      );
      return null;

    case "arcade_settings":
      return asStaff(owner, (client) =>
        value<unknown>(
          client,
          "select public.set_arcade_settings(changes => $1::jsonb) as value",
          [JSON.stringify(asked.changes)],
        ),
      );
  }
}

const NO_STORE = { "Cache-Control": "private, no-store" };

const domainPreviewSchema = z.object({
  arcade: z.literal("domain"),
  host: z
    .string()
    .trim()
    .regex(/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/),
});

/**
 * `GET /api/moderation?arcade=domain&host=...`: the registrable domain of
 * a host and the pattern a whole-domain denylist entry would keep
 * (`*.example.com`), or both null when the host has none, which the action
 * then refuses. For the console to show what it is about to deny before it
 * does; the Public Suffix List is server code. It reads only that list,
 * public and the same for everybody, never the database, so it decides
 * nothing and checks nobody: the action is where the database does.
 */
function domainPreview(params: URLSearchParams) {
  const parsed = domainPreviewSchema.safeParse(Object.fromEntries(params));
  if (!parsed.success)
    return Response.json(
      {
        error: {
          code: "invalid_request",
          message: "That is not a host.",
          reason: "fields_invalid",
          field: "host",
        },
      },
      { status: 400, headers: NO_STORE },
    );
  const domain = registrableDomain(parsed.data.host);
  return Response.json(
    {
      host: parsed.data.host,
      registrable_domain: domain,
      pattern: domain ? `*.${domain}` : null,
    },
    { headers: NO_STORE },
  );
}

/** The reason a read that found nothing answers with, by what was read. */
const MISSING: Partial<Record<ArcadeModerationRead["arcade"], string>> = {
  item: "app_not_found",
  diff: "release_not_found",
};

/**
 * `GET /api/moderation?arcade=queue|item|published|access|coverage|diff`:
 * the definer readers' JSON as they return it, media keys resolved to
 * addresses, with no `data` envelope. The answer is the route's whole
 * response, refusals included, with the reason the console words.
 *
 * - coverage: the re-review coverage strip (0129), any MODERATOR or ADMIN.
 * - diff: two completed checks of a release side by side (0129), the pair
 *   the reader picks unless `base` or `head` names one; a check of another
 *   game is `check_not_found`, the same check twice is `fields_invalid`
 *   with field `base_check`. It reads and writes nothing, so no claim and
 *   no passkey.
 * - published: `state` (0132) narrows the list to the games a report hold
 *   hid, those with open reports, or the suspended ones; `all` by default.
 * - domain: what a whole-domain denylist entry for `host` would keep
 *   (`domainPreview`).
 */
export async function readArcadeModerationResponse(
  owner: AuthUser,
  params: URLSearchParams,
): Promise<Response> {
  if (params.get("arcade") === "domain") return domainPreview(params);
  const parsed = arcadeModerationReadSchema.safeParse(
    Object.fromEntries(params),
  );
  if (!parsed.success)
    return Response.json(
      {
        error: {
          code: "invalid_request",
          message: "That is not an Arcade read.",
          reason: "fields_invalid",
        },
      },
      { status: 400, headers: NO_STORE },
    );
  const read = parsed.data;
  try {
    const data = await asStaff(owner, (client) => {
      switch (read.arcade) {
        case "queue":
          return value<unknown>(
            client,
            `select public.arcade_review_queue(queue_kind => $1::text,
               after_cursor => $2::text, page_size => $3::integer) as value`,
            [read.queue, read.cursor ?? null, read.limit ?? 50],
          );
        case "item":
          return value<unknown>(
            client,
            `select public.arcade_review_item(item_kind => $1::text,
               target => $2::uuid) as value`,
            [read.item_kind, read.target],
          );
        case "published":
          return value<unknown>(
            client,
            `select public.arcade_published(search => $1::text,
               after_cursor => $2::text, page_size => $3::integer,
               state_filter => $4::text) as value`,
            [
              read.q?.trim() || null,
              read.cursor ?? null,
              read.limit ?? 50,
              read.state,
            ],
          );
        case "access":
          return value<unknown>(
            client,
            "select public.arcade_access_overview() as value",
          );
        case "coverage":
          return value<unknown>(
            client,
            "select public.arcade_rereview_coverage() as value",
          );
        case "diff":
          return value<unknown>(
            client,
            `select public.arcade_check_diff(target_release => $1::uuid,
               base_check => $2::uuid, head_check => $3::uuid) as value`,
            [read.release, read.base ?? null, read.head ?? null],
          );
      }
    });
    if (data === null || data === undefined)
      return Response.json(
        {
          error: {
            code: "not_found",
            message: "Not found.",
            reason: MISSING[read.arcade],
          },
        },
        { status: 404, headers: NO_STORE },
      );
    return Response.json(resolveMediaValues(data), { headers: NO_STORE });
  } catch (error) {
    const refusal = arcadeRefusal(error);
    if (refusal) return refusalResponse(refusal, NO_STORE);
    return Response.json(
      {
        error: {
          code: "internal",
          message: "The request could not be completed.",
        },
      },
      { status: 500, headers: NO_STORE },
    );
  }
}
