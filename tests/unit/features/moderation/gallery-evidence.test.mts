import assert from "node:assert/strict";
import test from "node:test";
import {
  createElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VideoPlayer } from "@/components/shared/video-player/video-player";
import { playerKeyAction } from "@/components/shared/video-player/video-player-model";
import {
  caseTitle,
  removalForCase,
  removalLabel,
  screenshotRemovalLabel,
} from "@/features/moderation/cases";
import {
  ReportTarget,
  reportOpenHref,
} from "@/features/moderation/components/report-target";
import {
  moderationActionLabel,
  reportContentLabel,
} from "@/features/moderation/moderation";
import { TRIAGE_KEYS } from "@/features/moderation/triage-keys";
import type { CaseTarget } from "@/features/moderation/types";
import type { UiLang } from "@/shared/i18n/ui-text";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";

// A shot's caption is drawn through the lazy boundary (phase 3), whose
// renderer the server loads as the module is read; here it is waited for,
// as no request has to.
await loadRichText();

/**
 * A reported gallery item in the console. A clip is a row of the
 * screenshots table, so its case is a SCREENSHOT case; the target says which
 * kind it is (`media_kind`), and the console names it, links it and, for a
 * clip, plays it, from the key the target carries. A target from a replica on
 * the build before clips says no kind and is a shot.
 */

const SHOT = "5b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const OWNER = "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
const VIDEO = "0d1c2b3a-4f5e-4a6b-8c7d-9e0f1a2b3c4d";

function item(extra: Partial<CaseTarget> = {}): CaseTarget {
  return {
    kind: "SCREENSHOT",
    id: SHOT,
    exists: true,
    deleted: false,
    public_id: "AbCdEf1234",
    excerpt: "Olha esse chefe",
    image_url: "/test/poster.avif",
    width: 1280,
    height: 720,
    contains_spoilers: false,
    sensitive: false,
    game_slug: "hollow-knight",
    game_name: "Hollow Knight",
    ...extra,
  } as CaseTarget;
}

const clip = (extra: Partial<CaseTarget> = {}) =>
  item({
    media_kind: "video",
    video_url: `clips/${OWNER}/${VIDEO}.webm`,
    duration_ms: 42_000,
    ...extra,
  });

function render(target: CaseTarget, reason = "SPAM", lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(ReportTarget, { target, reason, lang, full: true }),
  ).replace(/<!-- -->/g, "");
}

const kase = (target: CaseTarget) => ({
  content_type: "SCREENSHOT" as const,
  content_id: SHOT,
  target,
  author: null,
});

test("a reported clip plays where it is judged, from its poster, never by itself", () => {
  const html = render(clip());
  const video = html.match(/<video[^>]*>/)?.[0];
  assert.ok(video, "the clip is not a video");
  // In the site's player, named by the clip, with its own controls.
  assert.match(
    html,
    /<div role="region" aria-label="Player de vídeo: Clip de Hollow Knight"[^>]*data-video-player="true"[^>]*data-moderation-clip="true"/,
  );
  assert.doesNotMatch(video, /\bcontrols\b/);
  assert.match(video, /preload="metadata"/);
  assert.match(video, /poster="\/test\/poster\.avif"/);
  // The target carries the key; the player reads the media address.
  assert.match(
    video,
    new RegExp(`src="https?://[^"]+/clips/${OWNER}/${VIDEO}\\.webm"`),
  );
  assert.doesNotMatch(video, /autoplay/i);
  // What it is and how long it runs, beside the game.
  assert.match(html, />Clip</);
  assert.match(html, />0:42</);
  assert.doesNotMatch(html, /<img/);
});

/** The first element of `type` in a tree a component returned. */
function find(node: ReactNode, type: unknown): ReactElement | null {
  if (Array.isArray(node)) {
    for (const one of node) {
      const hit = find(one, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  if (node.type === type) return node;
  return find((node.props as { children?: ReactNode }).children, type);
}

test("the case's player leaves the queue its keys once it has the keyboard", () => {
  // Played, the player holds the focus; the queue's j and k must still walk
  // the cases (`triage-keys.ts`), so the case turns the player's J, K and L
  // off, and no key the queue answers to is the player's.
  for (const target of [clip(), clip({ sensitive: true })]) {
    const tree = ReportTarget({ target, reason: "SPAM", lang: "pt-BR" });
    const player = find(tree, VideoPlayer);
    assert.ok(player, "the clip is not in the site's player");
    assert.equal((player.props as { jklKeys?: boolean }).jklKeys, false);
  }
  for (const { keys } of TRIAGE_KEYS)
    for (const key of keys)
      for (const pressed of key.length === 1 ? [key, key.toUpperCase()] : [key])
        assert.equal(
          playerKeyAction({ key: pressed }, { jklKeys: false }),
          null,
          `the player takes the queue's "${pressed}"`,
        );
});

test("a covered clip waits behind the cover like a covered picture", () => {
  const html = render(clip({ sensitive: true }), "SEXUAL_CONTENT");
  assert.match(html, /<details/);
  assert.match(html, /Conteúdo sensível/);
  assert.match(html, /<video/);
});

test("a shot, or a target that says no kind, is a picture", () => {
  for (const target of [item({ media_kind: "image" }), item()]) {
    const html = render(target);
    assert.match(html, /<img[^>]*poster\.avif/);
    assert.doesNotMatch(html, /<video/);
  }
});

test("the case names, links and takes down the item by its kind", () => {
  assert.equal(caseTitle(kase(clip()), "pt-BR"), "Clip de Hollow Knight");
  assert.equal(caseTitle(kase(item()), "en"), "Shot of Hollow Knight");
  assert.equal(
    caseTitle(kase(clip({ game_name: null, game_slug: null })), "es"),
    "Clip",
  );
  assert.equal(reportOpenHref(clip(), "pt-BR"), "/pt-BR/clip/AbCdEf1234");
  assert.equal(reportOpenHref(item(), "pt-BR"), "/pt-BR/shot/AbCdEf1234");

  const removeClip = removalForCase(kase(clip()), []);
  assert.ok(removeClip?.kind === "SCREENSHOT");
  assert.equal(removalLabel(removeClip, "pt-BR"), "Remover clip");
  const removeShot = removalForCase(kase(item()), []);
  assert.ok(removeShot);
  assert.equal(removalLabel(removeShot, "en"), "Remove shot");
  // From an account's content, which does not say the kind, it names both.
  assert.equal(screenshotRemovalLabel(undefined, "es"), "Quitar shot o clip");

  assert.match(render(clip({ deleted: true })), /Clip removido/);
  assert.match(render(item({ deleted: true }), "SPAM", "en"), /Shot removed/);
});

test("the queue calls the kind of case the gallery, and a case its item", () => {
  assert.equal(reportContentLabel("SCREENSHOT", "pt-BR"), "Galeria");
  assert.equal(reportContentLabel("SCREENSHOT", "en", "clip"), "Clip");
  assert.equal(reportContentLabel("SCREENSHOT", "es", "shot"), "Shot");
  for (const lang of ["pt-BR", "en", "es"] as const)
    assert.doesNotMatch(
      moderationActionLabel("SCREENSHOT_REMOVED", lang),
      /captur|screenshot/i,
    );
});
