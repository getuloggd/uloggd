import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";

/**
 * Which of the Galeria's two kinds an item is, and where it lives.
 *
 * Every reader of a screenshot row may meet one from a replica still on the
 * build before clips (the replicas are replaced one at a time), which answers
 * without `kind`: a missing kind reads as a shot, here and everywhere. A plain
 * module, so the server's pages and the browser's gallery read the same rule.
 */
export function isClip(item: object) {
  // Any row: the readers that do not name the kind yet (a run's moments, a
  // session's events) are typed without it, and are shots until they do.
  return "kind" in item && item.kind === "clip";
}

/**
 * The item's own page: `/shot/<id>` or `/clip/<id>`. Each page sends an id
 * of the other kind on to the other address, so a link drawn from an answer
 * without the kind still arrives, one redirect later.
 */
export function screenshotPath(
  lang: string,
  item: { public_id: string; kind?: ScreenshotKind | null },
) {
  return `/${lang}/${isClip(item) ? "clip" : "shot"}/${item.public_id}`;
}

/**
 * A clip's length as a player writes it, `m:ss` (`0:07`, `1:00`), to the
 * nearest second and never under one, so a clip shorter than half a second
 * does not read as nothing. A clip is at most a minute, so there is never
 * an hour. Empty for a length that is missing or not a number, so a pill is
 * never drawn saying `NaN:NaN`.
 */
export function clipDuration(ms: number | null | undefined) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
