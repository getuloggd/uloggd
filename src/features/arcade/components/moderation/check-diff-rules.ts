import type {
  ArcadeCheckAnchor,
  ArcadeCheckRef,
  ArcadeCheckSide,
  ScriptHash,
  Signals,
} from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { checkKindLabel } from "./arcade-labels";

/**
 * What changed between two checks of a game ("O que mudou", `arcade.md`
 * 10.1): the database hands the console two checks as they were recorded
 * (`ArcadeCheckDiff`), and the comparison is made here, row by row, with the
 * tone a reviewer should read it in. The rules are about what the checker
 * received, never a verdict: a site can answer the checker one way and a
 * player another. A plain module, read by the tests.
 *
 * Every value is kept as it was recorded; capping, ASCII hosts and escaping
 * are the view's (`check-diff.tsx`), so the comparison sees the exact bytes.
 */

export type DiffTone = "danger" | "warning" | "success" | "neutral";

/**
 * How a row is drawn: a gate (passed or not), a scalar beside a scalar, a
 * set of values (what appeared, what went), or the script hashes.
 */
export type DiffKind = "gate" | "value" | "set" | "scripts";

/** What an origin in a set is besides new or gone. */
export type DiffMark = "tracker" | "undeclared";

/** The codes of the summary at the top, each with its pill's words. */
export const DIFF_HEADLINES = [
  "stopped_passing",
  "passing_again",
  "new_tracker",
  "new_undeclared",
  "new_origins",
  "new_form",
  "more_sensitive_fields",
  "new_clickfix",
  "lookalike",
  "changed_since_review",
  "page_changed",
  "scripts_changed",
  "provider_and_key",
  "provider",
  "other_origin",
  "network_changed",
] as const;
export type DiffHeadline = (typeof DIFF_HEADLINES)[number];

export const HEADLINE_TONE: Record<DiffHeadline, DiffTone> = {
  stopped_passing: "danger",
  passing_again: "success",
  new_tracker: "danger",
  new_undeclared: "warning",
  new_origins: "warning",
  new_form: "warning",
  more_sensitive_fields: "danger",
  new_clickfix: "danger",
  lookalike: "danger",
  changed_since_review: "warning",
  page_changed: "warning",
  scripts_changed: "warning",
  provider_and_key: "danger",
  provider: "warning",
  other_origin: "warning",
  network_changed: "neutral",
};

/** A line under a row that explains what its change means. */
export type DiffNote =
  | "hides_live"
  | "make_live_refuses"
  | "renewal"
  | "unchanged_for_checker"
  | "not_read"
  | "not_recorded";

export type ScriptChange = "added" | "removed" | "changed" | "unread" | "same";

/** One script, by its URL, on the two sides. */
export type ScriptDiffItem = {
  url: string;
  change: ScriptChange;
  before: ScriptHash | null;
  after: ScriptHash | null;
};

/** The rows the diff draws, in the order it draws them. */
export const SIGNAL_SET_KEYS = [
  "script_origins",
  "frame_origins",
  "form_actions",
  "connect_hints",
  "meta_refresh",
  "clickfix",
  "tracker_origins",
  "undeclared_origins",
] as const;
type SignalSetKey = (typeof SIGNAL_SET_KEYS)[number];

/** The families whose values are origins: they get the tracker and undeclared marks. */
const ORIGIN_FAMILIES: ReadonlySet<string> = new Set([
  "script_origins",
  "frame_origins",
  "form_actions",
  "connect_hints",
  "tracker_origins",
  "undeclared_origins",
]);

export type DiffRowKey =
  | "entry_url"
  | "declared_origins"
  | "proof_ok"
  | "redirect_ok"
  | "framing_ok"
  | "error"
  | "data_events"
  | "status_code"
  | "content_type"
  | "location"
  | "x_frame_options"
  | "frame_ancestors"
  | "entry_sha256"
  | "script_hashes"
  | "provider"
  | "tls_spki_sha256"
  | "tls_issuer"
  | "cname_chain"
  | "hsts"
  | "addresses"
  | Exclude<keyof Signals, "script_hashes">;

export type DiffRow = {
  key: DiffRowKey;
  kind: DiffKind;
  changed: boolean;
  tone: DiffTone;
  /** A scalar as recorded on each side, for `gate` and `value` rows. */
  before: string | null;
  after: string | null;
  /** A set row: what only the newer check has, and what only the older had. */
  added: string[];
  removed: string[];
  /** How many values both sides share, and which. */
  same: number;
  kept: string[];
  /** Per value of a set row (origin families only). */
  marks: Map<string, DiffMark[]>;
  /** The script hashes row: one item per URL, sorted by URL. */
  scripts: ScriptDiffItem[];
  /** Which side's check was recorded before the checker hashed scripts. */
  missing: "before" | "after" | "both" | null;
  /** What this row adds to the summary, most severe first. */
  headline: DiffHeadline[];
  notes: DiffNote[];
};

export type CheckDiffModel = {
  rows: DiffRow[];
  /** How many rows changed. */
  changed: number;
  /** A side did not receive the page: its signals and hashes are not compared. */
  pageMissing: boolean;
  /** The older side is an approval's check, so a changed page is "since review". */
  approvalBase: boolean;
  /** The two sides are checks of different releases. */
  crossRelease: boolean;
};

export type DiffContext = {
  /**
   * Whether the older side is the check a release was approved on. Read
   * from the side itself when not given.
   */
  approvalBase?: boolean;
};

function row(
  key: DiffRowKey,
  kind: DiffKind,
  extra: Partial<DiffRow> = {},
): DiffRow {
  return {
    key,
    kind,
    changed: false,
    tone: "neutral",
    before: null,
    after: null,
    added: [],
    removed: [],
    same: 0,
    kept: [],
    marks: new Map(),
    scripts: [],
    missing: null,
    headline: [],
    notes: [],
    ...extra,
  };
}

/** A side that never received the entry page has no signals worth comparing. */
export function receivedPage(side: ArcadeCheckSide) {
  return side.redirect_ok && !(side.entry_sha256 === null && side.error);
}

function gateRow(
  key: "proof_ok" | "redirect_ok" | "framing_ok",
  before: boolean,
  after: boolean,
): DiffRow {
  const changed = before !== after;
  return row(key, "gate", {
    changed,
    tone: !changed ? "neutral" : before ? "danger" : "success",
    before: before ? "pass" : "fail",
    after: after ? "pass" : "fail",
    headline: !changed ? [] : before ? ["stopped_passing"] : ["passing_again"],
  });
}

function errorRow(before: string | null, after: string | null): DiffRow {
  const changed = before !== after;
  // No error is the passing state: an error appearing is the gate failing,
  // one going away is it passing again, one error for another is neither.
  const stopped = changed && before === null;
  const again = changed && after === null;
  return row("error", "gate", {
    changed,
    tone: stopped ? "danger" : again ? "success" : "neutral",
    before,
    after,
    headline: stopped ? ["stopped_passing"] : again ? ["passing_again"] : [],
  });
}

function scalarRow(
  key: DiffRowKey,
  before: string | null,
  after: string | null,
  changedTone: DiffTone = "neutral",
  headline: DiffHeadline[] = [],
): DiffRow {
  const changed = before !== after;
  return row(key, "value", {
    changed,
    tone: changed ? changedTone : "neutral",
    before,
    after,
    headline: changed ? headline : [],
  });
}

const text = (value: number | null | undefined) =>
  value === null || value === undefined ? null : String(value);

/** The data events URL's state as one comparable word. */
export function dataEventsState(side: ArcadeCheckSide) {
  const events = side.data_events;
  if (!events) return null;
  if (!events.checked) return "none";
  if (events.ok === null) return "unjudged";
  return events.ok ? "ok" : `failed:${events.error ?? ""}`;
}

/** Values in their first order, each once. */
function unique(values: readonly string[]) {
  return [...new Set(values)];
}

function setRow(
  key: DiffRowKey,
  before: readonly string[],
  after: readonly string[],
): DiffRow {
  const old = new Set(before);
  const now = new Set(after);
  const added = unique(after).filter((value) => !old.has(value));
  const removed = unique(before).filter((value) => !now.has(value));
  const kept = unique(after).filter((value) => old.has(value));
  return row(key, "set", {
    changed: added.length > 0 || removed.length > 0,
    added,
    removed,
    same: kept.length,
    kept,
  });
}

/** The term a clickfix line starts with ("powershell", "win + r"). */
function clickfixTerm(line: string) {
  const at = line.indexOf(": ");
  return (at >= 0 ? line.slice(0, at) : line).trim().toLowerCase();
}

function signalSetRow(
  key: SignalSetKey,
  base: ArcadeCheckSide,
  head: ArcadeCheckSide,
  trackers: ReadonlySet<string>,
  declared: ReadonlySet<string>,
  own: string,
): DiffRow {
  const made = setRow(key, base.signals[key] ?? [], head.signals[key] ?? []);
  if (!made.changed) return made;
  const headline: DiffHeadline[] = [];
  let tone: DiffTone = "neutral";
  const raise = (to: DiffTone) => {
    const order: DiffTone[] = ["neutral", "success", "warning", "danger"];
    if (order.indexOf(to) > order.indexOf(tone)) tone = to;
  };
  if (ORIGIN_FAMILIES.has(key)) {
    const mark = (value: string, added: boolean) => {
      const host = arcadeAsciiHost(value);
      const marks: DiffMark[] = [];
      if (trackers.has(host)) marks.push("tracker");
      // What the newer release declares is what an origin is held to; a
      // gone origin no longer needs declaring, and the game's own never does.
      if (added && host !== own && !declared.has(host))
        marks.push("undeclared");
      if (marks.length) made.marks.set(value, marks);
      return marks;
    };
    let plain = false;
    for (const value of made.added) {
      const marks = mark(value, true);
      if (marks.includes("tracker")) {
        headline.push("new_tracker");
        raise("danger");
      }
      if (marks.includes("undeclared")) {
        headline.push("new_undeclared");
        raise("warning");
      }
      if (!marks.length) plain = true;
    }
    for (const value of made.removed) mark(value, false);
    if (made.added.length && key === "form_actions") {
      headline.push("new_form");
      raise("warning");
    } else if (
      plain &&
      (key === "script_origins" ||
        key === "frame_origins" ||
        key === "connect_hints")
    ) {
      headline.push("new_origins");
      raise("warning");
    }
  } else if (key === "clickfix") {
    // The excerpt after the term changes with any edit of the page; only a
    // term the older check never saw is news.
    const terms = new Set((base.signals.clickfix ?? []).map(clickfixTerm));
    if (made.added.some((line) => !terms.has(clickfixTerm(line)))) {
      headline.push("new_clickfix");
      raise("danger");
    }
  } else if (key === "meta_refresh" && made.added.length) raise("warning");
  made.tone = tone;
  made.headline = unique(headline) as DiffHeadline[];
  return made;
}

/**
 * A script whose hash says nothing about the whole of it: none (it did not
 * answer 200, or the checker's 4 MiB left nothing to request it with), or
 * one of a read cut at the checker's allowance, which covers only the start
 * and ends wherever the budget left it. Neither can be "same" or "changed";
 * only a whole 200 on both sides can.
 */
const unreadScript = (one: ScriptHash) => one.sha256 === null || one.truncated;

function scriptsRow(base: ArcadeCheckSide, head: ArcadeCheckSide): DiffRow {
  const before = base.signals.script_hashes;
  const after = head.signals.script_hashes;
  // A check from before the checker hashed scripts has no list at all,
  // which is "not recorded", never "no scripts" and never a change.
  if (before === undefined || after === undefined)
    return row("script_hashes", "scripts", {
      missing:
        before === undefined && after === undefined
          ? "both"
          : before === undefined
            ? "before"
            : "after",
      notes: ["not_recorded"],
    });
  const old = new Map<string, ScriptHash>();
  for (const one of before) if (!old.has(one.url)) old.set(one.url, one);
  const now = new Map<string, ScriptHash>();
  for (const one of after) if (!now.has(one.url)) now.set(one.url, one);
  const urls = [...new Set([...old.keys(), ...now.keys()])].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const scripts = urls.map((url): ScriptDiffItem => {
    const was = old.get(url) ?? null;
    const is = now.get(url) ?? null;
    const change: ScriptChange = !was
      ? "added"
      : !is
        ? "removed"
        : unreadScript(was) || unreadScript(is)
          ? "unread"
          : was.sha256 === is.sha256
            ? "same"
            : "changed";
    return { url, change, before: was, after: is };
  });
  const changed = scripts.some(
    (one) =>
      one.change === "added" ||
      one.change === "removed" ||
      one.change === "changed",
  );
  return row("script_hashes", "scripts", {
    changed,
    tone: changed ? "warning" : "neutral",
    scripts,
    same: scripts.filter((one) => one.change === "same").length,
    headline: changed ? ["scripts_changed"] : [],
    notes: scripts.some((one) => one.change === "unread") ? ["not_read"] : [],
  });
}

function networkRows(
  base: ArcadeCheckSide,
  head: ArcadeCheckSide,
  approvalBase: boolean,
): DiffRow[] {
  const known = (a: string | null, b: string | null) =>
    a !== null && b !== null && a !== b;
  // Both sides must have named one for it to have moved: a check that never
  // reached the site has no provider, which is not a new one.
  const providerMoved = known(base.provider, head.provider);
  const keyMoved = known(
    base.network.tls_spki_sha256,
    head.network.tls_spki_sha256,
  );
  const both = providerMoved && keyMoved;

  const provider = scalarRow("provider", base.provider, head.provider);
  if (both) {
    provider.tone = "danger";
    provider.headline = ["provider_and_key"];
    // The same pair of changes is what hides a live game on its own
    // (`provider_change`), so against the approval it is said.
    if (approvalBase) provider.notes = ["hides_live"];
  } else if (providerMoved) {
    provider.tone = "warning";
    provider.headline = ["provider"];
    if (approvalBase) provider.notes = ["make_live_refuses"];
  } else if (provider.changed) provider.headline = ["network_changed"];

  const spki = scalarRow(
    "tls_spki_sha256",
    base.network.tls_spki_sha256,
    head.network.tls_spki_sha256,
  );
  if (both) {
    spki.tone = "danger";
    spki.headline = ["provider_and_key"];
  } else if (spki.changed) {
    spki.headline = ["network_changed"];
    if (keyMoved) spki.notes = ["renewal"];
  }

  const quiet = (made: DiffRow) => {
    if (made.changed) made.headline = ["network_changed"];
    return made;
  };
  const addresses = setRow(
    "addresses",
    base.network.addresses,
    head.network.addresses,
  );
  return [
    provider,
    spki,
    quiet(
      scalarRow("tls_issuer", base.network.tls_issuer, head.network.tls_issuer),
    ),
    quiet(
      scalarRow(
        "cname_chain",
        base.network.cname_chain.join(" → ") || null,
        head.network.cname_chain.join(" → ") || null,
      ),
    ),
    quiet(scalarRow("hsts", base.network.hsts, head.network.hsts)),
    quiet(addresses),
  ];
}

/**
 * The two checks compared, older (`base`) on the left of every row and
 * newer (`head`) on the right. Rows that did not change are kept, marked
 * unchanged, for the fold that lists them.
 */
export function diffChecks(
  base: ArcadeCheckSide,
  head: ArcadeCheckSide,
  context: DiffContext = {},
): CheckDiffModel {
  const approvalBase =
    context.approvalBase ??
    (base.is_approval ||
      base.anchor === "approved" ||
      base.anchor === "live_approved");
  const crossRelease = base.release_id !== head.release_id;
  const pageMissing = !receivedPage(base) || !receivedPage(head);
  const rows: DiffRow[] = [];

  if (crossRelease) {
    const otherOrigin = base.origin !== head.origin;
    rows.push(
      scalarRow(
        "entry_url",
        base.url,
        head.url,
        otherOrigin ? "warning" : "neutral",
        otherOrigin ? ["other_origin"] : [],
      ),
      setRow("declared_origins", base.declared_origins, head.declared_origins),
    );
  }

  rows.push(
    gateRow("proof_ok", base.proof_ok, head.proof_ok),
    gateRow("redirect_ok", base.redirect_ok, head.redirect_ok),
    gateRow("framing_ok", base.framing_ok, head.framing_ok),
    errorRow(base.error, head.error),
  );

  const eventsBefore = dataEventsState(base);
  const eventsAfter = dataEventsState(head);
  rows.push(
    scalarRow(
      "data_events",
      eventsBefore,
      eventsAfter,
      eventsBefore === "ok" && eventsAfter?.startsWith("failed")
        ? "warning"
        : "neutral",
    ),
    scalarRow(
      "status_code",
      text(base.status_code),
      text(head.status_code),
      "warning",
    ),
    scalarRow("content_type", base.content_type, head.content_type),
    scalarRow("location", base.location, head.location, "warning"),
    scalarRow("x_frame_options", base.x_frame_options, head.x_frame_options),
    scalarRow("frame_ancestors", base.frame_ancestors, head.frame_ancestors),
  );

  if (!pageMissing) {
    const hash = scalarRow(
      "entry_sha256",
      base.entry_sha256,
      head.entry_sha256,
      "warning",
      [approvalBase ? "changed_since_review" : "page_changed"],
    );
    if (!hash.changed) hash.notes = ["unchanged_for_checker"];
    rows.push(hash, scriptsRow(base, head));
  }

  rows.push(...networkRows(base, head, approvalBase));

  if (!pageMissing) {
    const trackers = new Set(
      [
        ...(base.signals.tracker_origins ?? []),
        ...(head.signals.tracker_origins ?? []),
      ].map(arcadeAsciiHost),
    );
    const declared = new Set(head.declared_origins.map(arcadeAsciiHost));
    const own = arcadeAsciiHost(head.origin);
    const set = (key: SignalSetKey) =>
      signalSetRow(key, base, head, trackers, declared, own);
    const rising = (key: "password_fields" | "payment_fields") =>
      scalarRow(
        key,
        text(base.signals[key]),
        text(head.signals[key]),
        head.signals[key] > base.signals[key] ? "danger" : "neutral",
        head.signals[key] > base.signals[key] ? ["more_sensitive_fields"] : [],
      );
    const lookalike = !base.signals.uloggd_lookalike
      ? head.signals.uloggd_lookalike
      : false;
    rows.push(
      set("script_origins"),
      set("frame_origins"),
      set("form_actions"),
      set("connect_hints"),
      set("meta_refresh"),
      rising("password_fields"),
      rising("payment_fields"),
      set("clickfix"),
      set("tracker_origins"),
      set("undeclared_origins"),
      scalarRow(
        "uloggd_lookalike",
        String(base.signals.uloggd_lookalike),
        String(head.signals.uloggd_lookalike),
        lookalike ? "danger" : "neutral",
        lookalike ? ["lookalike"] : [],
      ),
      scalarRow(
        "sdk_version",
        base.signals.sdk_version,
        head.signals.sdk_version,
      ),
      scalarRow(
        "scripts_scanned",
        text(base.signals.scripts_scanned),
        text(head.signals.scripts_scanned),
      ),
    );
  }

  return {
    rows,
    changed: rows.filter((one) => one.changed).length,
    pageMissing,
    approvalBase,
    crossRelease,
  };
}

const TONE_ORDER: DiffTone[] = ["danger", "warning", "success", "neutral"];

/**
 * The summary's codes, each once: the dangerous first, then what is worth a
 * look, then good news (a gate passing again), then the merely different.
 * Within a tone, in the order `DIFF_HEADLINES` names them.
 */
export function diffHeadline(model: CheckDiffModel): DiffHeadline[] {
  const codes = new Set(model.rows.flatMap((one) => one.headline));
  return DIFF_HEADLINES.filter((code) => codes.has(code)).sort(
    (a, b) =>
      TONE_ORDER.indexOf(HEADLINE_TONE[a]) -
      TONE_ORDER.indexOf(HEADLINE_TONE[b]),
  );
}

/** The anchor in uloggd's words, or null when the kind says it better. */
export function checkAnchorLabel(anchor: ArcadeCheckAnchor, lang: UiLang) {
  switch (anchor) {
    case "approved":
      return tri(lang, "Aprovação", "Approval", "Aprobación");
    case "live_approved":
      return tri(
        lang,
        "Aprovação do lançamento no ar",
        "Approval of the live release",
        "Aprobación del lanzamiento en vivo",
      );
    case "latest":
      return tri(lang, "Última", "Latest", "Última");
    default:
      return null;
  }
}

/**
 * Which check a side is, in uloggd's own words only: the release when it is
 * another one, then its anchor or its kind.
 */
export function checkSideLabel(
  check: Pick<
    ArcadeCheckRef,
    "anchor" | "kind" | "release_id" | "release_number"
  >,
  releaseId: string,
  lang: UiLang,
) {
  const release =
    check.release_id !== releaseId
      ? tri(
          lang,
          `Lançamento ${check.release_number} · `,
          `Release ${check.release_number} · `,
          `Lanzamiento ${check.release_number} · `,
        )
      : "";
  return `${release}${checkAnchorLabel(check.anchor, lang) ?? checkKindLabel(check.kind, lang)}`;
}

/**
 * A check as an option of the Antes and Depois menus: which one it is, when
 * (with the year only when it is not this year's), and whether it passed.
 * Nothing in it comes from the developer.
 */
export function checkOptionLabel(
  check: ArcadeCheckRef,
  releaseId: string,
  lang: UiLang,
  now: number = Date.now(),
) {
  const at = new Date(check.checked_at);
  const thisYear = at.getFullYear() === new Date(now).getFullYear();
  return [
    checkSideLabel(check, releaseId, lang),
    localDate(at, lang, thisYear ? "dayMonthTime" : "short"),
    check.passed
      ? tri(lang, "Passou", "Passed", "Aprobada")
      : tri(lang, "Falhou", "Failed", "Fallida"),
  ].join(" · ");
}

/** A diff side as a pickable check, for a side the history does not list. */
export function checkRefOf(side: ArcadeCheckSide): ArcadeCheckRef {
  return {
    id: side.id,
    kind: side.kind,
    checked_at: side.checked_at,
    passed: side.passed,
    release_id: side.release_id,
    release_number: side.release_number,
    entry_sha256: side.entry_sha256,
    provider: side.provider,
    anchor: side.anchor,
  };
}
