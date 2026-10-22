import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SessionEvent } from "@/features/activity/content-types";
import {
  momentPreviews,
  PlayTimeline,
} from "@/features/play/components/play-timeline";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * "Durante a sessão" on a session's page. A moment carries its own spoiler
 * and sensitive marks, apart from the session's: a picture marked inside a
 * session marked neither way is veiled as the profile's gallery block veils
 * it (`SpoilerVeil`), and a clip previews under the pointer only when
 * neither the session nor the clip is marked. An answer without the marks
 * (a replica on the build before them) is unmarked, as every moment was.
 */

function moment(extra: Partial<SessionEvent> = {}): SessionEvent {
  return {
    id: "1",
    kind: "SHOT",
    body: null,
    marker: null,
    at: "2026-10-22T20:00:00.000Z",
    screenshot_public_id: "ShotOne123",
    // A local path: next/image refuses remote hosts outside a Next build.
    image_url: "/test/shot.avif",
    screenshot_kind: "shot",
    video_url: null,
    duration_ms: null,
    contains_spoilers: false,
    sensitive: false,
    ...extra,
  };
}

const clip = (extra: Partial<SessionEvent> = {}) =>
  moment({
    id: "2",
    screenshot_public_id: "ClipOne123",
    image_url: "/test/poster.avif",
    screenshot_kind: "clip",
    video_url: "https://media.test/clips/clip.webm",
    duration_ms: 42_000,
    ...extra,
  });

function render(
  events: SessionEvent[],
  lang: UiLang = "pt-BR",
  previews = true,
) {
  return renderToStaticMarkup(
    createElement(PlayTimeline, { events, lang, previews }),
  ).replace(/<!-- -->/g, "");
}

/** Each moment's row. */
function rows(html: string) {
  return [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(
    (match) => match[1],
  );
}

test("an unmarked moment is its picture in the clear, named by what it is", () => {
  const [row] = rows(render([moment()]));
  assert.match(row, /href="\/pt-BR\/shot\/ShotOne123"/);
  assert.match(row, /shot\.avif/);
  assert.doesNotMatch(row, /data-veil|blur-xl|aria-label/);
  assert.match(row, /<span>Shot<\/span>/);
});

test("a shot marked a spoiler inside an unmarked session is veiled, and still leads to its page", () => {
  const html = render([moment({ contains_spoilers: true })]);
  const [row] = rows(html);
  assert.match(row, /href="\/pt-BR\/shot\/ShotOne123"/);
  assert.match(row, /data-veil="spoiler"/);
  // The picture blurred under the veil, the site's veiled picture.
  assert.match(row, /<img[^>]*class="scale-110 blur-xl"/);
  assert.match(row, />Spoiler</);
  assert.match(row, /aria-label="Shot com spoiler"/);
  assert.match(
    rows(render([moment({ contains_spoilers: true })], "en"))[0],
    /aria-label="Spoiler shot"/,
  );
  assert.match(
    rows(render([moment({ contains_spoilers: true })], "es"))[0],
    /aria-label="Shot con spoiler"/,
  );
});

test("a sensitive clip is veiled as sensitive, which wins over a spoiler", () => {
  const labels: [UiLang, string, string][] = [
    ["pt-BR", "Sensível", "Clip sensível"],
    ["en", "Sensitive", "Sensitive clip"],
    ["es", "Sensible", "Clip sensible"],
  ];
  for (const [lang, pill, label] of labels) {
    const [row] = rows(
      render([clip({ sensitive: true, contains_spoilers: true })], lang),
    );
    assert.match(row, new RegExp(`href="/${lang}/clip/ClipOne123"`));
    assert.match(row, /data-veil="sensitive"/);
    assert.match(row, new RegExp(`>${pill}<`));
    assert.match(row, new RegExp(`aria-label="${label}"`));
    assert.match(row, /<img[^>]*class="scale-110 blur-xl"/);
  }
  assert.match(
    rows(render([moment({ sensitive: true })], "en"))[0],
    /aria-label="Sensitive shot"/,
  );
});

test("an answer without the marks shows every poster, as the page always did", () => {
  const old = moment();
  delete old.contains_spoilers;
  delete old.sensitive;
  const [row] = rows(render([old]));
  assert.doesNotMatch(row, /data-veil|blur-xl/);
  const nulls = rows(
    render([clip({ contains_spoilers: null, sensitive: null })]),
  )[0];
  assert.doesNotMatch(nulls, /data-veil|blur-xl/);
});

test("a clip previews only when neither the session nor the clip is marked", () => {
  assert.equal(momentPreviews(clip(), true), true);
  // The session marked either way.
  assert.equal(momentPreviews(clip(), false), false);
  // The clip marked inside an unmarked session.
  assert.equal(momentPreviews(clip({ contains_spoilers: true }), true), false);
  assert.equal(momentPreviews(clip({ sensitive: true }), true), false);
  // A shot has nothing to play.
  assert.equal(momentPreviews(moment(), true), false);
  // Without the marks: unmarked, as before them.
  const old = clip();
  delete old.contains_spoilers;
  delete old.sensitive;
  assert.equal(momentPreviews(old, true), true);
  // No video in the page as the server sends it: the preview's element is
  // added in the browser, for a pointer that hovers.
  assert.doesNotMatch(render([clip()]), /<video/);
});
