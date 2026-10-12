import { defaultLayout } from "@/features/profile/layout/default-layout";
import type {
  ProfileBlock,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type {
  LayoutMediaAsset,
  LayoutMediaMap,
} from "@/features/profile/layout/block-data";
import {
  readStoredLayout,
  readStoredLayoutReport,
  upgradeLayout,
  validateLayout,
  type LayoutIssue,
} from "@/features/profile/layout/layout-validation";
import {
  LAYOUT_LIMITS,
  type ImageSource,
} from "@/features/profile/layout/profile-layout";

/**
 * What the layout endpoints accept and answer, without the database.
 *
 * Kept apart from the SQL in `profile-layout.ts` so the rules a request is
 * held to can be tested without a connection: the routes only translate a
 * refusal from here into an `ApiFailure`.
 */

/**
 * The most a save request may weigh before it is parsed at all.
 *
 * The document itself is capped at LAYOUT_LIMITS.bytes once serialized
 * compactly; a client may indent it, so the body gets several times that.
 * Anything heavier cannot be a valid layout however it was formatted, and
 * refusing it here spares the server parsing and validating it.
 */
export const LAYOUT_BODY_BYTES = 256_000;

/** The editor shows them one by one; past this many the first few are enough. */
export const MAX_LAYOUT_ISSUES = 20;

export type LayoutRefusal = {
  ok: false;
  detail: string;
  issues?: LayoutIssue[];
};

export type LayoutSaveRequest =
  { ok: true; layout: ProfileLayout; version: number } | LayoutRefusal;

export type LayoutPublishRequest =
  { ok: true; version: number } | LayoutRefusal;

function bodyObject(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The database's versions are `integer`; anything larger is refused here, not as a 500. */
const MAX_VERSION = 2_147_483_647;

function wholeAtLeast(value: unknown, min: number): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= min &&
    (value as number) <= MAX_VERSION
  );
}

const tooLarge = (): LayoutRefusal => {
  const message = `The layout is larger than ${LAYOUT_LIMITS.bytes} bytes.`;
  return {
    ok: false,
    detail: message,
    issues: [{ code: "too_large", message }],
  };
};

/**
 * A save: `{ layout, version }`, where version is the one the editor loaded
 * (0 when it believes nothing is saved yet). The layout goes through the
 * strict validation, the only one that is trusted. A schema 1 document (an
 * older replica's editor, an API client written before schema 2) is upgraded
 * first and saved as schema 2.
 */
export function readLayoutSave(raw: string): LayoutSaveRequest {
  // A string is never longer in characters than in UTF-8 bytes, so the cheap
  // check comes first and the encoding is only paid for a body near the line.
  if (
    raw.length > LAYOUT_BODY_BYTES ||
    new TextEncoder().encode(raw).length > LAYOUT_BODY_BYTES
  )
    return tooLarge();
  const body = bodyObject(raw);
  if (!body) return { ok: false, detail: "The body must be a JSON object." };
  if (!wholeAtLeast(body.version, 0))
    return {
      ok: false,
      detail: "version must be a whole number, 0 when nothing is saved yet.",
    };
  const result = validateLayout(upgradeLayout(body.layout));
  if (!result.ok)
    return {
      ok: false,
      detail: "The layout is not valid.",
      issues: result.issues.slice(0, MAX_LAYOUT_ISSUES),
    };
  return { ok: true, layout: result.layout, version: body.version };
}

/** A publish: `{ version }`, the saved version the editor is showing. */
export function readLayoutPublish(raw: string): LayoutPublishRequest {
  if (raw.length > 4_096)
    return { ok: false, detail: "The body must be a JSON object." };
  const body = bodyObject(raw);
  if (!body) return { ok: false, detail: "The body must be a JSON object." };
  if (!wholeAtLeast(body.version, 1))
    return {
      ok: false,
      detail: "version must be the saved version to publish, 1 or more.",
    };
  return { ok: true, version: body.version };
}

/**
 * The version a conflict was raised against, or null when the error is not
 * a layout conflict.
 *
 * The database names the current version in the HINT of its 55006, which the
 * generic translation drops; the editor needs it to offer a reload, so the
 * routes read it here and put it in the answer.
 */
export function conflictVersion(error: unknown): number | null {
  const { code, hint } = (error ?? {}) as { code?: unknown; hint?: unknown };
  if (code !== "55006" || typeof hint !== "string" || !/^\d+$/.test(hint))
    return null;
  const version = Number(hint);
  return Number.isSafeInteger(version) ? version : null;
}

export type StoredLayoutRow = {
  draft: unknown;
  published: unknown;
  version: number;
  published_version: number | null;
  published_at: Date | string | null;
  updated_at: Date | string | null;
};

export type OwnerLayoutState = {
  draft: ProfileLayout;
  published: ProfileLayout | null;
  version: number;
  published_version: number | null;
  published_at: string | null;
  updated_at: string | null;
  customized: boolean;
  /**
   * The stored draft held something this build could not read (a block type
   * from a newer release, or a document it could not parse), so `draft` is
   * missing it. The editor warns before its next save replaces the draft.
   */
  draft_incomplete: boolean;
};

const iso = (value: Date | string | null) =>
  value === null
    ? null
    : value instanceof Date
      ? value.toISOString()
      : new Date(value).toISOString();

/**
 * The owner's editor state.
 *
 * No row is the default layout at version 0, which is the version the first
 * save must name. A stored document this build cannot read is shown as the
 * default too, but under its real version, so the next save replaces it
 * instead of failing on a version the editor could never have known. The
 * published copy is what visitors are actually shown, so an unreadable one is
 * the default here as it is on the profile.
 */
export function ownerLayoutState(
  row: StoredLayoutRow | null,
): OwnerLayoutState {
  if (!row)
    return {
      draft: defaultLayout(),
      published: null,
      version: 0,
      published_version: null,
      published_at: null,
      updated_at: null,
      customized: false,
      draft_incomplete: false,
    };
  const draft = readStoredLayoutReport(row.draft);
  return {
    draft: draft.layout ?? defaultLayout(),
    published:
      row.published === null || row.published === undefined
        ? null
        : (readStoredLayout(row.published) ?? defaultLayout()),
    version: row.version,
    published_version: row.published_version,
    published_at: iso(row.published_at),
    updated_at: iso(row.updated_at),
    customized: true,
    draft_incomplete: draft.incomplete,
  };
}

export type PublicLayoutState = {
  layout: ProfileLayout;
  customized: boolean;
  /**
   * The layout media the published document names, by public id, resolved
   * to URLs. Only those: the read never names a media the document does
   * not, so an unpublished upload cannot be found through a profile.
   */
  media: LayoutMediaMap;
};

/** The ids of every `media` image source a document names, without repeats. */
export function layoutMediaIds(layout: ProfileLayout): string[] {
  const ids = new Set<string>();
  const add = (source: ImageSource | null | undefined) => {
    if (source?.kind === "media") ids.add(source.id);
  };
  const block = (block: ProfileBlock) => {
    add(block.style.background?.media);
    if (block.type === "image") add(block.config.source);
  };
  add(layout.page.background?.media);
  for (const section of layout.sections) {
    add(section.background?.media);
    if (section.kind === "flow") {
      for (const column of section.columns) column.blocks.forEach(block);
      continue;
    }
    for (const element of section.elements) {
      if (element.type === "image") add(element.config.source);
      if (element.type === "block") block(element.config.block);
    }
  }
  return [...ids];
}

/**
 * What a visitor is shown: the published document when there is one this
 * build can read, the default otherwise. `customized` says which, so a page
 * can tell a profile drawn from its owner's layout from one drawn by default.
 * The media map holds the given assets for the ids the layout's sources
 * name, as a plain object so it travels as JSON; with none given it is
 * empty, and the public read fills it from `readPublishedLayoutMedia`.
 */
export function publicLayoutState(
  published: unknown,
  media: ReadonlyMap<string, LayoutMediaAsset> = new Map(),
): PublicLayoutState {
  const layout =
    published === null || published === undefined
      ? null
      : readStoredLayout(published);
  if (!layout) return { layout: defaultLayout(), customized: false, media: {} };
  const named = layoutMediaIds(layout);
  return {
    layout,
    customized: true,
    media: Object.fromEntries(
      named.flatMap((id) => {
        const asset = media.get(id);
        return asset ? [[id, asset]] : [];
      }),
    ),
  };
}
