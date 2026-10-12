import {
  isModerationContentType,
  type ModerationContentType,
} from "./moderation";

/**
 * What names a case: every report about the same thing is one case.
 *
 * Content is named by its kind and id, an account by `PROFILE` and the
 * account's id, written `<KIND>:<uuid>` the way `moderation_cases` writes it.
 * A report that names neither (about an account since deleted) is a case of
 * its own, `REPORT:<report id>`. In a module of its own because the address
 * (`queue-filters`) and the console's case helpers both need it, and neither
 * should import the other.
 */

export type CaseKind = ModerationContentType | "REPORT";

const KEY =
  /^([A-Z_]+):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export type ParsedCaseKey = {
  /** The key as the database writes it: the kind upper case, the id lower. */
  key: string;
  kind: CaseKind;
  id: string;
};

/** A key from the address or the database, or null when it names nothing. */
export function parseCaseKey(
  raw: string | null | undefined,
): ParsedCaseKey | null {
  const match = KEY.exec((raw ?? "").trim());
  if (!match) return null;
  const kind = match[1].toUpperCase();
  if (kind !== "REPORT" && !isModerationContentType(kind)) return null;
  const id = match[2].toLowerCase();
  return { key: `${kind}:${id}`, kind: kind as CaseKind, id };
}

/**
 * The case a report belongs to, by the database's own rule
 * (`private.moderation_case_key`): its content, the account when it is about
 * an account (an older report about a profile has no content type at all),
 * and the report alone when it names neither.
 */
export function caseKeyFor(report: {
  id: string;
  content_type: string | null;
  content_id: string | null;
  target_profile_id: string | null;
}): string | null {
  const kind = (report.content_type ?? "PROFILE").toUpperCase();
  const raw =
    kind !== "PROFILE" && report.content_id
      ? `${kind}:${report.content_id}`
      : kind === "PROFILE" && report.target_profile_id
        ? `PROFILE:${report.target_profile_id}`
        : `REPORT:${report.id}`;
  return parseCaseKey(raw)?.key ?? null;
}
