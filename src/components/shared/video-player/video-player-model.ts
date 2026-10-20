import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What the site's video player decides without a browser: how a time is
 * written, what a key does, when the controls may go, where a tap lands,
 * the speeds it offers, the volume it remembers, and why a clip would not
 * load. `video-player.tsx` draws it; the unit tests read this file alone.
 */

/** How far the arrows, J and L and a double tap move, in seconds. */
export const SEEK_STEP = 5;
/** How far Up and Down move the volume, out of 1. */
export const VOLUME_STEP = 0.05;
/** How long the controls stay after the last movement while it plays. */
export const HIDE_CONTROLS_AFTER_MS = 2500;
/** Two taps closer than this are a double tap. */
export const DOUBLE_TAP_MS = 300;
/** The speeds the settings menu offers, slowest first. */
export const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2] as const;
/** Where the viewer's volume and mute are kept between clips and visits. */
export const VOLUME_STORAGE_KEY = "uloggd:video-volume";

/** A number held between two others; anything that is not one is `min`. */
export function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** A volume, 0 to 1. */
export function clampVolume(volume: number) {
  return clamp(volume, 0, 1);
}

/**
 * A time inside the video: never before its start, and never past its end
 * once the end is known (an unknown length leaves the end open).
 */
export function clampTime(time: number, duration: number) {
  const end = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return Number.isFinite(time) ? Math.min(end, Math.max(0, time)) : 0;
}

/** How much of the video a time is, 0 to 1 (0 while the length is unknown). */
export function timeFraction(time: number, duration: number) {
  return Number.isFinite(duration) && duration > 0
    ? clamp(time / duration, 0, 1)
    : 0;
}

function clock(total: number) {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * A moment as a player writes it: `0:07`, `1:05`, `1:02:03`, by the whole
 * seconds already played (a clip at 6.9s has not reached 0:07). A time that
 * is missing or not a number is `0:00`, never `NaN:NaN`.
 */
export function formatTime(seconds: number) {
  return clock(
    Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0,
  );
}

/**
 * A length as the clip's marks write it (`clipDurationText`): to the nearest
 * second and never under one, so the player's `0:03` is the tile's `0:03`.
 */
export function formatDuration(seconds: number) {
  return Number.isFinite(seconds) && seconds > 0
    ? clock(Math.max(1, Math.round(seconds)))
    : "0:00";
}

/**
 * The time where it is played, `0:12 / 0:42`. At the end it reads the length
 * on both sides: a clip of 2.96s rounds to `0:03` while its last frame is at
 * `0:02`, and `0:02 / 0:03` at the end reads as a clip cut short.
 */
export function timeText(current: number, duration: number) {
  const total = formatDuration(duration);
  const done =
    Number.isFinite(duration) && duration > 0 && current >= duration - 0.05;
  return `${done ? total : formatTime(current)} / ${total}`;
}

/** The progress bar's value read out: "0:12 de 0:42". */
export function timeValueText(current: number, duration: number, lang: UiLang) {
  const [now, total] = timeText(current, duration).split(" / ");
  return tri(
    lang,
    `${now} de ${total}`,
    `${now} of ${total}`,
    `${now} de ${total}`,
  );
}

/** A speed as the menu names it: "Normal", and "0,5x" or "0.5x" by language. */
export function rateLabel(rate: number, lang: UiLang) {
  return rate === 1 ? "Normal" : `${rate.toLocaleString(lang)}x`;
}

/** Where a pointer is along a bar, 0 at its start and 1 at its end. */
export function fractionAt(
  clientX: number,
  rect: { left: number; width: number },
) {
  return rect.width > 0 ? clamp((clientX - rect.left) / rect.width, 0, 1) : 0;
}

/**
 * How far the video is loaded ahead of `time`: the end of the buffered range
 * that holds it (or starts just after it, where a seek lands), and 0 when
 * nothing around it is loaded.
 */
export function bufferedEnd(
  ranges: Pick<TimeRanges, "length" | "start" | "end"> | null | undefined,
  time: number,
) {
  if (!ranges) return 0;
  for (let index = 0; index < ranges.length; index++)
    if (ranges.start(index) <= time + 0.5 && ranges.end(index) >= time)
      return ranges.end(index);
  return 0;
}

export type PlayerKeyAction =
  | { type: "toggle" }
  | { type: "seek-by"; seconds: number }
  | { type: "seek-to"; fraction: number }
  | { type: "volume-by"; delta: number }
  | { type: "mute" }
  | { type: "fullscreen" };

/**
 * What a key does while the player has the keyboard, as on the players the
 * reader already knows: Space and K play and pause, J and L and the arrows
 * move 5s, Up and Down change the volume, M mutes, F goes full screen, Home
 * and End go to the start and the end, and 0 to 9 to that tenth of it.
 * With Ctrl, Cmd or Alt the key belongs to the browser.
 *
 * Without `jklKeys` J, K and L are left to the page, where it has letters of
 * its own: the moderation queue walks its cases with j and k, and a player
 * that took them there stopped the walk at the first clip played.
 */
export function playerKeyAction(
  event: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
  },
  { jklKeys = true }: { jklKeys?: boolean } = {},
): PlayerKeyAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (!jklKeys && (key === "j" || key === "k" || key === "l")) return null;
  switch (key) {
    case " ":
    case "k":
      return { type: "toggle" };
    case "j":
    case "ArrowLeft":
      return { type: "seek-by", seconds: -SEEK_STEP };
    case "l":
    case "ArrowRight":
      return { type: "seek-by", seconds: SEEK_STEP };
    case "ArrowUp":
      return { type: "volume-by", delta: VOLUME_STEP };
    case "ArrowDown":
      return { type: "volume-by", delta: -VOLUME_STEP };
    case "m":
      return { type: "mute" };
    case "f":
      return { type: "fullscreen" };
    case "Home":
      return { type: "seek-to", fraction: 0 };
    case "End":
      return { type: "seek-to", fraction: 1 };
  }
  return /^[0-9]$/.test(key)
    ? { type: "seek-to", fraction: Number(key) / 10 }
    : null;
}

/**
 * Whether the controls step aside. Only while the video plays and nobody
 * has moved for a while (`idle`): never while it is paused or ended, while
 * the pointer rests on the controls, while the bar is being dragged, while
 * the settings menu is open, or while a control inside has the keyboard's
 * focus, which would otherwise be on something nobody can see.
 */
export function shouldHideControls(state: {
  playing: boolean;
  idle: boolean;
  scrubbing: boolean;
  overControls: boolean;
  menuOpen: boolean;
  keyboardFocus: boolean;
}) {
  return (
    state.playing &&
    state.idle &&
    !state.scrubbing &&
    !state.overControls &&
    !state.menuOpen &&
    !state.keyboardFocus
  );
}

export type TapZone = "back" | "middle" | "forward";

/** Which third of the frame a tap is in: a double tap there goes back or on. */
export function tapZone(x: number, width: number): TapZone {
  if (!(width > 0)) return "middle";
  const fraction = x / width;
  return fraction < 1 / 3 ? "back" : fraction > 2 / 3 ? "forward" : "middle";
}

export type VolumePreference = { volume: number; muted: boolean };

/** Sound on, at full volume, until the viewer says otherwise. */
export const DEFAULT_VOLUME: VolumePreference = { volume: 1, muted: false };

/**
 * The volume this viewer left the last clip at. Storage can be missing,
 * full, blocked by the browser's privacy settings or hold anything at all;
 * every one of those is the default, sound on.
 */
export function readVolume(
  storage: Pick<Storage, "getItem"> | null | undefined,
): VolumePreference {
  try {
    const raw = storage?.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return DEFAULT_VOLUME;
    const saved = JSON.parse(raw) as Partial<VolumePreference> | null;
    if (!saved || typeof saved !== "object") return DEFAULT_VOLUME;
    return {
      volume:
        typeof saved.volume === "number" && Number.isFinite(saved.volume)
          ? clampVolume(saved.volume)
          : DEFAULT_VOLUME.volume,
      muted: saved.muted === true,
    };
  } catch {
    return DEFAULT_VOLUME;
  }
}

/** Keeps the viewer's volume for the next clip; a storage that refuses is fine. */
export function writeVolume(
  storage: Pick<Storage, "setItem"> | null | undefined,
  preference: VolumePreference,
) {
  try {
    storage?.setItem(
      VOLUME_STORAGE_KEY,
      JSON.stringify({
        volume: clampVolume(preference.volume),
        muted: preference.muted,
      }),
    );
  } catch {
    // Private windows and full storage: the volume is simply not kept.
  }
}

/**
 * Whether the video has a sound track, from what the browser says about the
 * one it loaded: Firefox's `mozHasAudio`, Safari's `audioTracks`, and in
 * Chromium the audio bytes it has decoded once it has played a moment.
 * Null when it cannot tell yet; the caller then trusts what the API said.
 */
export function hasAudioTrack(video: {
  currentTime?: number;
  mozHasAudio?: boolean;
  audioTracks?: { length: number };
  webkitAudioDecodedByteCount?: number;
}): boolean | null {
  if (typeof video.mozHasAudio === "boolean") return video.mozHasAudio;
  if (video.audioTracks && typeof video.audioTracks.length === "number")
    return video.audioTracks.length > 0;
  if (
    typeof video.webkitAudioDecodedByteCount === "number" &&
    (video.currentTime ?? 0) > 0.5
  )
    return video.webkitAudioDecodedByteCount > 0;
  return null;
}

/** The two formats a clip can be, as `canPlayType` asks about them. */
const CLIP_TYPES = {
  webm: 'video/webm; codecs="vp9"',
  mp4: 'video/mp4; codecs="avc1.640028"',
} as const;

export type ClipContainer = keyof typeof CLIP_TYPES;

/** A clip's format, from its file's address (`clips/<owner>/<uuid>.webm`). */
export function clipContainer(url: string): ClipContainer | null {
  const extension = /\.(webm|mp4)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return extension === "webm" || extension === "mp4" ? extension : null;
}

export type VideoFailure = "gone" | "unplayable";

/**
 * Why a clip's video would not load: its file is gone, or this browser
 * cannot play its format. A browser without the clip's codec answers like a
 * missing file; asking it which it is keeps "no longer available" for a
 * clip that really is gone. Every place a clip plays asks this, so all of
 * them say the same thing about the same file.
 */
export function clipFailure(
  video: Pick<HTMLVideoElement, "canPlayType">,
  container: ClipContainer | null | undefined,
): VideoFailure {
  const known = container ? CLIP_TYPES[container] : null;
  return known && video.canPlayType(known) === "" ? "unplayable" : "gone";
}
