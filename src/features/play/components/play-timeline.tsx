import { getMediaUrl } from "@/features/media/media-url";
import { Flag, ImageIcon, MapPin, Pencil } from "lucide-react";
import { playtimeClock } from "@/features/play/playtime";
import Image from "next/image";
import Link from "next/link";
import type { SessionEvent } from "@/features/activity/content-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ClipHoverPreview } from "@/features/screenshots/components/clip-preview";
import { screenshotPath } from "@/features/screenshots/screenshot-kind";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";

const MARKS = {
  NOTE: Pencil,
  PROGRESS: MapPin,
  SHOT: ImageIcon,
  STOP: Flag,
} as const;

/**
 * The moment itself is marked a spoiler or sensitive, apart from the
 * session. An answer without the marks (a replica on the build before
 * them) reads as unmarked, as every moment did until then: its poster is
 * shown as the page always showed it.
 */
function momentMarked(event: SessionEvent) {
  return Boolean(event.contains_spoilers || event.sensitive);
}

/**
 * Whether a moment plays under the pointer: a clip, in a session marked
 * neither spoiler nor sensitive (`previews`), and marked neither way
 * itself, since a marked clip is veiled and nothing plays over a veil.
 */
export function momentPreviews(event: SessionEvent, previews: boolean) {
  return previews && event.screenshot_kind === "clip" && !momentMarked(event);
}

/** The moment's link read out when its picture is veiled: what and why. */
function veiledMomentLabel(event: SessionEvent, lang: UiLang) {
  const clip = event.screenshot_kind === "clip";
  if (event.sensitive)
    return clip
      ? tri(lang, "Clip sensível", "Sensitive clip", "Clip sensible")
      : tri(lang, "Shot sensível", "Sensitive shot", "Shot sensible");
  return clip
    ? tri(lang, "Clip com spoiler", "Spoiler clip", "Clip con spoiler")
    : tri(lang, "Shot com spoiler", "Spoiler shot", "Shot con spoiler");
}

/**
 * What the session was like, in the order it happened.
 *
 * Not a second copy of the note: the note is what somebody wrote afterwards,
 * and this is what they wrote while it was going. Append-only, so it reads as
 * a record rather than a draft, and the time on each line is the clock from
 * the start rather than a wall time nobody remembers.
 *
 * A moment marked a spoiler or sensitive (its own marks, which a session
 * marked neither way can still hold) is veiled as the profile's gallery
 * block veils it (`SpoilerVeil`): its link leads to its page, where it is
 * revealed. A clip's moment plays silently under the pointer, as the
 * gallery's tiles do, only when neither the session (`previews`) nor the
 * clip is marked (`momentPreviews`).
 */
export function PlayTimeline({
  events,
  lang,
  previews = false,
}: {
  events: SessionEvent[];
  lang: UiLang;
  /** The session is marked neither spoiler nor sensitive. */
  previews?: boolean;
}) {
  const t = uiText(lang);
  if (!events.length) return null;
  // Counted from the first thing noted rather than from when the session
  // opened: `open_since` is cleared the moment it closes, and the first note
  // is the earliest instant the record still holds.
  const start = new Date(events[0].at).getTime();

  return (
    <section className="play-timeline">
      <header>
        <h2>
          {tri(
            lang,
            "Durante a sessão",
            "During the session",
            "Durante la sesión",
          )}
        </h2>
        <span>{events.length}</span>
      </header>
      <ol>
        {events.map((event) => {
          const Mark = MARKS[event.kind] ?? Pencil;
          const at = new Date(event.at).getTime();
          const minutes = Number.isFinite(start)
            ? Math.max(0, Math.floor((at - start) / 60000))
            : null;
          const veiled = momentMarked(event);
          return (
            <li key={event.id} data-kind={event.kind}>
              <span className="play-timeline-mark" aria-hidden>
                <Mark size={12} />
              </span>
              {minutes !== null && (
                <time className="play-timeline-at">
                  {playtimeClock(minutes)}
                </time>
              )}
              <div className="play-timeline-said">
                {event.kind === "PROGRESS" ? (
                  <strong>{event.marker}</strong>
                ) : event.kind === "SHOT" ? (
                  event.screenshot_public_id ? (
                    // A moment is a shot or a clip, each at its own page; an
                    // event without the kind (a replica on the build before
                    // clips) links `/shot/`, which sends a clip's id on.
                    <Link
                      href={screenshotPath(lang, {
                        public_id: event.screenshot_public_id,
                        kind: event.screenshot_kind,
                      })}
                      aria-label={
                        veiled ? veiledMomentLabel(event, lang) : undefined
                      }
                    >
                      {event.image_url && (
                        // The frame a clip's preview or a veil covers, the
                        // picture's own size and corners.
                        <span className="relative block flex-none overflow-hidden rounded-6">
                          <Image
                            src={getMediaUrl(event.image_url)}
                            alt=""
                            width={104}
                            height={58}
                            sizes="104px"
                            className={veiled ? veiledPictureClass : undefined}
                          />
                          {veiled ? (
                            <SpoilerVeil
                              lang={lang}
                              sensitive={Boolean(event.sensitive)}
                              compact
                            />
                          ) : (
                            momentPreviews(event, previews) && (
                              <ClipHoverPreview
                                src={getMediaUrl(event.video_url)}
                                mark={null}
                              />
                            )
                          )}
                        </span>
                      )}
                      <span>
                        {event.screenshot_kind === "clip" ? t.clip : t.shot}
                      </span>
                    </Link>
                  ) : (
                    <span className="play-timeline-gone">
                      {tri(
                        lang,
                        "Um shot ou clip que não está visível",
                        "A shot or clip that is not visible",
                        "Un shot o clip que no está visible",
                      )}
                    </span>
                  )
                ) : (
                  <p>{event.body}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
