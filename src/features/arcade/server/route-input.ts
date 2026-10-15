import "server-only";
import type { z } from "zod";
import { jsonBody } from "@/server/api/body";
import { UUID } from "@/server/api/path";
import { ApiFailure } from "@/server/api/route";
import {
  arcadeE2eOrigins,
  parseArcadeUrl,
  type ArcadeUrlUse,
} from "@/features/arcade/url-rules";
import type { ReleaseDraftInput } from "@/features/arcade/contracts";
import { arcadeFailure } from "./refusals";

/**
 * Reading an Arcade request: the ids in its path, its body against the
 * contract's schema, and the URLs in a release against the static rules.
 * Every refusal names a reason from the contract's vocabulary.
 */

/** The segment after `name` in the path, as an id. */
function idAfter(request: Request, name: string, label: string) {
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  const at = parts.lastIndexOf(name);
  const raw = at >= 0 ? decodeURIComponent(parts[at + 1] ?? "") : "";
  if (!UUID.test(raw))
    throw new ApiFailure("invalid_request", `That is not a ${label}.`);
  return raw.toLowerCase();
}

/** `/api/v1/account/apps/{id}/arcade/...`: the developer app's id. */
export function appIdFrom(request: Request) {
  return idAfter(request, "apps", "app id");
}

/** `.../arcade/releases/{rid}/...`: the release's id. */
export function releaseIdFrom(request: Request) {
  return idAfter(request, "releases", "release id");
}

/** `/api/v1/account/arcade/grants/{appId}`: the game's id. */
export function grantAppIdFrom(request: Request) {
  return idAfter(request, "grants", "game id");
}

/** The reasons a schema's own messages carry, as the refine calls name them. */
const SCHEMA_REASONS = new Set(["nickname_invalid", "slug_invalid"]);

/** The input an issue is about: its path's first segment, as the form names it. */
function fieldOf(issue: z.ZodError["issues"][number] | undefined) {
  const first = issue?.path[0];
  return first === undefined ? "body" : String(first);
}

/**
 * A schema refusal as the API's: `fields_invalid` with the first field that
 * was wrong, or the reason a refinement named (a nickname, a slug). One
 * `field`, as the database's refusals carry (`arcade-contract.md` 4).
 */
export function fieldsRefusal(error: z.ZodError) {
  const named = error.issues.find((issue) => SCHEMA_REASONS.has(issue.message));
  if (named)
    return arcadeFailure(named.message as "nickname_invalid" | "slug_invalid", {
      field: fieldOf(named),
    });
  return arcadeFailure("fields_invalid", { field: fieldOf(error.issues[0]) });
}

/** The JSON body, checked against the contract's schema. */
export async function bodyOf<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.output<T>> {
  const parsed = schema.safeParse(await jsonBody(request));
  if (!parsed.success) throw fieldsRefusal(parsed.error);
  return parsed.data;
}

/** The query string, checked against the contract's schema. */
export function queryOf<T extends z.ZodType>(
  request: Request,
  schema: T,
): z.output<T> {
  const parsed = schema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success) throw fieldsRefusal(parsed.error);
  return parsed.data;
}

/** The fixture origins, only under `ULOGGD_E2E=1`. */
export function e2eOrigins() {
  return arcadeE2eOrigins(process.env);
}

/**
 * One URL through the static rules; its canonical form, or the refusal. An
 * international name the label rules refuse says why in `detail`
 * (`idn_script`, ...), as the database's `url_denied` does.
 */
export function canonicalUrl(input: string, use: ArcadeUrlUse, field: string) {
  const verdict = parseArcadeUrl(input, use, { e2eOrigins: e2eOrigins() });
  if (!verdict.ok)
    throw arcadeFailure(
      verdict.reason,
      verdict.detail ? { field, detail: verdict.detail } : { field },
    );
  return verdict;
}

/**
 * A release's URLs as the rules say they are: the entry, the data events
 * URL and each third party's origin, each in its canonical form, which is
 * what the database stores. The database checks the denylist and the
 * origin's owner; these are the rules that need no I/O.
 */
export function canonicalRelease(fields: ReleaseDraftInput): ReleaseDraftInput {
  const entry = canonicalUrl(fields.entry_url, "entry", "entry_url");
  const events =
    fields.data_events_url === null
      ? null
      : canonicalUrl(fields.data_events_url, "data_events", "data_events_url");
  if (fields.scopes.includes("identify") && !events)
    throw arcadeFailure("data_events_url_required", {
      field: "data_events_url",
    });
  return {
    ...fields,
    entry_url: entry.href,
    data_events_url: events?.href ?? null,
    third_parties: fields.third_parties.map((party, index) => ({
      origin: canonicalUrl(
        party.origin,
        "third_party",
        `third_parties.${index}.origin`,
      ).origin,
      purpose: party.purpose,
    })),
  };
}
