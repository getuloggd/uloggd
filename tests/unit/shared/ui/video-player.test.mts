import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VideoPlayer } from "@/components/shared/video-player/video-player";
import {
  DEFAULT_VOLUME,
  HIDE_CONTROLS_AFTER_MS,
  PLAYBACK_RATES,
  SEEK_STEP,
  VOLUME_STORAGE_KEY,
  bufferedEnd,
  clamp,
  clampTime,
  clampVolume,
  formatDuration,
  formatTime,
  fractionAt,
  hasAudioTrack,
  playerKeyAction,
  rateLabel,
  readVolume,
  shouldHideControls,
  tapZone,
  timeFraction,
  timeText,
  timeValueText,
  writeVolume,
} from "@/components/shared/video-player/video-player-model";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The site's own video player (`components/shared/video-player`), after X's:
 * every clip is watched in it, on its page, in the gallery's and the feed's
 * viewer and in a moderation case. Its decisions are a pure model, read
 * here; its markup is checked for what a screen reader and the site's rules
 * need (a named region, labelled buttons, the progress bar as a slider, no
 * native title tooltips, nothing that plays by itself).
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

test("a time is written as a player writes it", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(6.9), "0:06");
  assert.equal(formatTime(12.2), "0:12");
  assert.equal(formatTime(65), "1:05");
  assert.equal(formatTime(3723), "1:02:03");
  for (const nothing of [NaN, -3, Infinity])
    assert.equal(formatTime(nothing), "0:00");
  // A length is the tiles' (`clipDurationText`): rounded, never under 1s.
  assert.equal(formatDuration(42.4), "0:42");
  assert.equal(formatDuration(2.96), "0:03");
  assert.equal(formatDuration(0.2), "0:01");
  assert.equal(formatDuration(NaN), "0:00");
  assert.equal(timeText(12.2, 42), "0:12 / 0:42");
  assert.equal(timeText(0, 0), "0:00 / 0:00");
  // At the end both sides are the length, never "0:02 / 0:03".
  assert.equal(timeText(2.96, 2.96), "0:03 / 0:03");
  const said: Record<UiLang, string> = {
    "pt-BR": "0:12 de 0:42",
    en: "0:12 of 0:42",
    es: "0:12 de 0:42",
  };
  for (const [lang, text] of Object.entries(said))
    assert.equal(timeValueText(12.2, 42, lang as UiLang), text);
});

test("times, volumes and pointers stay inside their range", () => {
  assert.equal(clamp(5, 0, 1), 1);
  assert.equal(clamp(-1, 0, 1), 0);
  assert.equal(clamp(NaN, 0, 1), 0);
  assert.equal(clampVolume(1.4), 1);
  assert.equal(clampVolume(-0.2), 0);
  assert.equal(clampTime(50, 42), 42);
  assert.equal(clampTime(-5, 42), 0);
  // Before the length is known the end is open.
  assert.equal(clampTime(50, 0), 50);
  assert.equal(clampTime(NaN, 42), 0);
  assert.equal(timeFraction(21, 42), 0.5);
  assert.equal(timeFraction(5, 0), 0);
  assert.equal(timeFraction(60, 42), 1);
  assert.equal(fractionAt(150, { left: 100, width: 200 }), 0.25);
  assert.equal(fractionAt(50, { left: 100, width: 200 }), 0);
  assert.equal(fractionAt(500, { left: 100, width: 200 }), 1);
  assert.equal(fractionAt(150, { left: 100, width: 0 }), 0);
});

test("the bar shows what is loaded around the time played", () => {
  const ranges = (...pairs: [number, number][]) => ({
    length: pairs.length,
    start: (index: number) => pairs[index][0],
    end: (index: number) => pairs[index][1],
  });
  assert.equal(bufferedEnd(ranges([0, 10]), 4), 10);
  assert.equal(bufferedEnd(ranges([0, 3], [20, 30]), 22), 30);
  // A seek lands just before the range it starts.
  assert.equal(bufferedEnd(ranges([0, 3], [20, 30]), 19.8), 30);
  assert.equal(bufferedEnd(ranges([0, 3]), 12), 0);
  assert.equal(bufferedEnd(null, 5), 0);
});

test("the keys are a player's, and Ctrl, Cmd or Alt leave them to the browser", () => {
  const key = (name: string, extra: object = {}) =>
    playerKeyAction({ key: name, ...extra });
  assert.deepEqual(key(" "), { type: "toggle" });
  assert.deepEqual(key("k"), { type: "toggle" });
  assert.deepEqual(key("K"), { type: "toggle" });
  assert.deepEqual(key("j"), { type: "seek-by", seconds: -SEEK_STEP });
  assert.deepEqual(key("ArrowLeft"), { type: "seek-by", seconds: -5 });
  assert.deepEqual(key("l"), { type: "seek-by", seconds: 5 });
  assert.deepEqual(key("ArrowRight"), { type: "seek-by", seconds: 5 });
  assert.deepEqual(key("ArrowUp"), { type: "volume-by", delta: 0.05 });
  assert.deepEqual(key("ArrowDown"), { type: "volume-by", delta: -0.05 });
  assert.deepEqual(key("m"), { type: "mute" });
  assert.deepEqual(key("f"), { type: "fullscreen" });
  assert.deepEqual(key("Home"), { type: "seek-to", fraction: 0 });
  assert.deepEqual(key("End"), { type: "seek-to", fraction: 1 });
  assert.deepEqual(key("0"), { type: "seek-to", fraction: 0 });
  assert.deepEqual(key("7"), { type: "seek-to", fraction: 0.7 });
  for (const browser of [
    key("k", { ctrlKey: true }),
    key("f", { metaKey: true }),
    key("ArrowLeft", { altKey: true }),
    key("Escape"),
    key("Tab"),
    key("Enter"),
    key("x"),
  ])
    assert.equal(browser, null);
});

test("without its J, K and L the player leaves those letters to the page and keeps the rest", () => {
  const key = (name: string) =>
    playerKeyAction({ key: name }, { jklKeys: false });
  // The moderation queue walks its cases with j and k: they pass through,
  // and L with them, so the three go together.
  for (const letter of ["j", "k", "l", "J", "K", "L"])
    assert.equal(key(letter), null, letter);
  assert.deepEqual(key(" "), { type: "toggle" });
  assert.deepEqual(key("ArrowLeft"), { type: "seek-by", seconds: -SEEK_STEP });
  assert.deepEqual(key("ArrowRight"), { type: "seek-by", seconds: SEEK_STEP });
  assert.deepEqual(key("ArrowUp"), { type: "volume-by", delta: 0.05 });
  assert.deepEqual(key("ArrowDown"), { type: "volume-by", delta: -0.05 });
  assert.deepEqual(key("m"), { type: "mute" });
  assert.deepEqual(key("F"), { type: "fullscreen" });
  assert.deepEqual(key("Home"), { type: "seek-to", fraction: 0 });
  assert.deepEqual(key("End"), { type: "seek-to", fraction: 1 });
  assert.deepEqual(key("5"), { type: "seek-to", fraction: 0.5 });
  // Everywhere else they are the player's, as they are by default.
  assert.deepEqual(playerKeyAction({ key: "k" }, { jklKeys: true }), {
    type: "toggle",
  });
  assert.deepEqual(playerKeyAction({ key: "j" }, {}), {
    type: "seek-by",
    seconds: -SEEK_STEP,
  });
});

test("a new clip in the same place is a new player, nothing of the last one kept", () => {
  // A moderation case keeps its player while the moderator walks from clip
  // to clip, giving it only a new `src`: the last clip's playing, its end
  // and a file found gone carried over. The player of each file is keyed
  // by it, so React starts it over, as the browser's own player did.
  const props = {
    src: "https://media.example.com/clips/a/one.webm",
    label: "Clip de Celeste",
    lang: "pt-BR" as const,
  };
  const first = VideoPlayer(props);
  const next = VideoPlayer({
    ...props,
    src: "https://media.example.com/clips/a/two.webm",
  });
  assert.equal(first.type, next.type);
  assert.equal(first.key, props.src);
  assert.equal(next.key, "https://media.example.com/clips/a/two.webm");
  // Anything else that changes keeps the player it is.
  assert.equal(
    VideoPlayer({ ...props, poster: "https://media.example.com/p.avif" }).key,
    first.key,
  );
  // Everything the caller gave reaches it, the handle included.
  const ref = { current: null };
  const given = VideoPlayer({
    ...props,
    ref,
    jklKeys: false,
    "data-moderation-clip": true,
  }).props as Record<string, unknown>;
  assert.equal(given.ref, ref);
  assert.equal(given.jklKeys, false);
  assert.equal(given["data-moderation-clip"], true);
  assert.equal(given.src, props.src);
});

test("the controls go only while it plays and nobody is using them", () => {
  const playing = {
    playing: true,
    idle: true,
    scrubbing: false,
    overControls: false,
    menuOpen: false,
    keyboardFocus: false,
  };
  assert.equal(HIDE_CONTROLS_AFTER_MS, 2500);
  assert.equal(shouldHideControls(playing), true);
  assert.equal(shouldHideControls({ ...playing, idle: false }), false);
  assert.equal(shouldHideControls({ ...playing, playing: false }), false);
  assert.equal(shouldHideControls({ ...playing, scrubbing: true }), false);
  assert.equal(shouldHideControls({ ...playing, overControls: true }), false);
  assert.equal(shouldHideControls({ ...playing, menuOpen: true }), false);
  assert.equal(shouldHideControls({ ...playing, keyboardFocus: true }), false);
});

test("a double tap goes back on the left third and on on the right", () => {
  assert.equal(tapZone(10, 300), "back");
  assert.equal(tapZone(150, 300), "middle");
  assert.equal(tapZone(290, 300), "forward");
  assert.equal(tapZone(10, 0), "middle");
});

test("the speeds, slowest first, named in the reader's language", () => {
  assert.deepEqual([...PLAYBACK_RATES], [0.5, 1, 1.25, 1.5, 2]);
  assert.equal(rateLabel(1, "pt-BR"), "Normal");
  assert.equal(rateLabel(0.5, "pt-BR"), "0,5x");
  assert.equal(rateLabel(1.25, "es"), "1,25x");
  assert.equal(rateLabel(1.5, "en"), "1.5x");
  assert.equal(rateLabel(2, "en"), "2x");
});

test("the volume is the viewer's, with sound on until they say otherwise", () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, value),
  };
  assert.deepEqual(readVolume(storage), { volume: 1, muted: false });
  assert.deepEqual(DEFAULT_VOLUME, { volume: 1, muted: false });
  writeVolume(storage, { volume: 0.4, muted: true });
  assert.equal(memory.get(VOLUME_STORAGE_KEY), '{"volume":0.4,"muted":true}');
  assert.deepEqual(readVolume(storage), { volume: 0.4, muted: true });
  // Anything storage can hold that is not ours is the default.
  for (const junk of ["not json", "null", "[]", '{"volume":"loud"}']) {
    memory.set(VOLUME_STORAGE_KEY, junk);
    assert.deepEqual(readVolume(storage), DEFAULT_VOLUME, junk);
  }
  memory.set(VOLUME_STORAGE_KEY, '{"volume":7}');
  assert.deepEqual(readVolume(storage), { volume: 1, muted: false });
  // A storage that throws (blocked, full) is no storage at all.
  const refusing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("full");
    },
  };
  assert.deepEqual(readVolume(refusing), DEFAULT_VOLUME);
  assert.doesNotThrow(() =>
    writeVolume(refusing, { volume: 0.5, muted: false }),
  );
  assert.deepEqual(readVolume(null), DEFAULT_VOLUME);
});

test("whether a video has sound is asked of the browser that loaded it", () => {
  assert.equal(hasAudioTrack({ mozHasAudio: false }), false);
  assert.equal(hasAudioTrack({ audioTracks: { length: 1 } }), true);
  assert.equal(hasAudioTrack({ audioTracks: { length: 0 } }), false);
  // Chromium knows once it has played a moment, and not before.
  assert.equal(
    hasAudioTrack({ webkitAudioDecodedByteCount: 0, currentTime: 0 }),
    null,
  );
  assert.equal(
    hasAudioTrack({ webkitAudioDecodedByteCount: 0, currentTime: 1 }),
    false,
  );
  assert.equal(
    hasAudioTrack({ webkitAudioDecodedByteCount: 812, currentTime: 1 }),
    true,
  );
  assert.equal(hasAudioTrack({}), null);
});

const player = (
  props: Partial<Parameters<typeof VideoPlayer>[0]> = {},
  lang: UiLang = "pt-BR",
) =>
  renderToStaticMarkup(
    createElement(VideoPlayer, {
      src: "https://media.example.com/clips/a/b.webm",
      poster: "https://media.example.com/clips/a/c.avif",
      width: 1280,
      height: 720,
      durationMs: 42_000,
      label: "Clip de Celeste",
      lang,
      ...props,
    }),
  ).replace(/<!-- -->/g, "");

test("the player is a named region on its poster that plays nothing by itself", () => {
  const html = player();
  assert.match(
    html,
    /^<div role="region" aria-label="Player de vídeo: Clip de Celeste" tabindex="0" data-video-player="true"/,
  );
  const video = /<video([^>]*)>/.exec(html)?.[1] ?? "";
  assert.match(video, /src="https:\/\/media\.example\.com\/clips\/a\/b\.webm"/);
  assert.match(
    video,
    /poster="https:\/\/media\.example\.com\/clips\/a\/c\.avif"/,
  );
  assert.match(video, /\bplaysinline=""/i);
  assert.match(video, /preload="metadata"/);
  // Its own controls, not the browser's; never on its own, never looping.
  assert.doesNotMatch(video, /\bcontrols\b/);
  assert.doesNotMatch(video, /autoplay|\bloop\b|\bmuted\b/i);
  // The large play button and the length, until it is first played.
  assert.match(
    html,
    /<button[^>]*data-video-start="true"[^>]*aria-label="Reproduzir"/,
  );
  assert.match(html, /data-clip-duration[^>]*>.*0:42<\/span>/);
});

test("every control is labelled, in every language, and none has a title", () => {
  const words: Record<UiLang, string[]> = {
    "pt-BR": [
      "Player de vídeo: Clip de Celeste",
      "Reproduzir",
      "Progresso do vídeo",
      "Silenciar",
      "Volume",
      "Configurações",
      "Tela cheia",
    ],
    en: [
      "Video player: Clip de Celeste",
      "Play",
      "Video progress",
      "Mute",
      "Volume",
      "Settings",
      "Full screen",
    ],
    es: [
      "Reproductor de vídeo: Clip de Celeste",
      "Reproducir",
      "Progreso del vídeo",
      "Silenciar",
      "Volumen",
      "Configuración",
      "Pantalla completa",
    ],
  };
  for (const [lang, labels] of Object.entries(words)) {
    const html = player({}, lang as UiLang);
    for (const label of labels)
      assert.ok(html.includes(`aria-label="${label}"`), `${lang}: ${label}`);
    // Hints are the site's tooltips, never the browser's.
    assert.doesNotMatch(html, /\stitle=/);
    // Every button says what it does.
    for (const button of html.match(/<button[^>]*>/g) ?? [])
      assert.match(button, /aria-label="[^"]+"/, button);
  }
});

test("the progress bar is a slider that reads its time out", () => {
  const html = player();
  const slider = /<div([^>]*role="slider"[^>]*data-video-progress[^>]*)>/.exec(
    html,
  )?.[1];
  assert.ok(slider, "no progress slider");
  assert.match(slider, /tabindex="0"/);
  assert.match(slider, /aria-label="Progresso do vídeo"/);
  assert.match(slider, /aria-valuemin="0"/);
  assert.match(slider, /aria-valuemax="42"/);
  assert.match(slider, /aria-valuenow="0"/);
  assert.match(slider, /aria-valuetext="0:00 de 0:42"/);
  assert.match(player({}, "en"), /aria-valuetext="0:00 of 0:42"/);
  // The volume is a slider too, in percent.
  assert.match(
    html,
    /role="slider"[^>]*aria-label="Volume"[^>]*aria-valuemin="0"[^>]*aria-valuemax="100"[^>]*aria-valuenow="100"[^>]*aria-valuetext="100%"/,
  );
  // The time where it is played.
  assert.match(html, /data-video-time[^>]*>0:00 \/ 0:42</);
});

test("a clip without sound says so where the volume would be", () => {
  for (const [lang, word] of [
    ["pt-BR", "Sem áudio"],
    ["en", "No audio"],
    ["es", "Sin audio"],
  ] as const) {
    const html = player({ audio: false }, lang);
    assert.match(
      html,
      new RegExp(
        `<button[^>]*data-video-silent="true"[^>]*aria-label="${word}"[^>]*aria-disabled="true"`,
      ),
    );
    assert.doesNotMatch(html, /data-video-volume/);
  }
  assert.match(player({ audio: true }), /data-video-volume/);
});

test("the player keeps the site's rules: no stock palette, motion that can stand still", async () => {
  const source = await read(
    "src/components/shared/video-player/video-player.tsx",
  );
  assert.match(source, /^"use client";/);
  // The pulses are left out for a reader who asked for less motion.
  assert.match(source, /useStill\(\)/);
  assert.match(source, /if \(still\) return;/);
  // It reaches nothing in a feature: it is a shared widget.
  assert.doesNotMatch(source, /from "@\/features\//);
  const model = await read(
    "src/components/shared/video-player/video-player-model.ts",
  );
  assert.doesNotMatch(model, /from "react"|from "@\/features\//);
  // No long dash, written as its code so this file holds none either.
  assert.ok(!(source + model).includes(String.fromCharCode(0x2014)));
  // The tooltips follow the frame into full screen, where the body is not
  // shown, and the speed menu does too.
  assert.match(source, /const portal = fullscreen \? frame : null;/);
  assert.match(
    source,
    /<DropdownMenu\.Portal container=\{portal \?\? undefined\}>/,
  );
  // An iPhone only lets the video itself fill the screen.
  assert.match(source, /webkitEnterFullscreen\?\.\(\)/);
});

test("the player's edges: the cursor in full screen, a lost drag, an early full screen, an early length", async () => {
  const source = await read(
    "src/components/shared/video-player/video-player.tsx",
  );
  // The surface covers the whole frame and sets a cursor of its own, which
  // wins over the frame's: it hides there with the controls.
  assert.match(
    source,
    /data-video-surface\s+className=\{cn\(\s*"absolute inset-0 z-1 cursor-pointer touch-manipulation",[\s\S]*?hidden && fullscreen && "cursor-none",\s*\)\}/,
  );
  // A capture the browser drops without pointerup or pointercancel ends
  // the drag; the guard on the pointer makes the usual second call harmless.
  assert.match(
    source,
    /onPointerUp=\{barUp\}\s*onPointerCancel=\{barUp\}[\s\S]*?onLostPointerCapture=\{barUp\}/,
  );
  assert.match(
    source,
    /function barUp\(event: ReactPointerEvent<HTMLDivElement>\) \{\s*if \(scrub\.current\?\.pointer !== event\.pointerId\) return;/,
  );
  // An iPhone refuses its full screen until the metadata is in.
  assert.match(
    source,
    /try \{\s*\(video\.current as WebkitVideo \| null\)\?\.webkitEnterFullscreen\?\.\(\);\s*\} catch \{/,
  );
  // A length read before the page hydrated is not left to the API's.
  assert.match(
    source,
    /if \(!element \|\| element\.readyState < element\.HAVE_METADATA\) return;\s*const length = element\.duration;\s*if \(Number\.isFinite\(length\) && length > 0\) setLoaded\(length\);/,
  );
});
