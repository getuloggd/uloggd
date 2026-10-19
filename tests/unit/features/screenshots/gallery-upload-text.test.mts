import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  clipEncodeErrorText,
  clipQuotaDailyText,
  clipQuotaTotalText,
} from "@/features/media/clip-encoder/clip-encoder-text.ts";
import {
  batchSummary,
  commentScopeShort,
  galleryFailureText,
  galleryRefusalText,
  gallerySendingDiscardText,
  galleryTitle,
  publishLabel,
} from "@/features/screenshots/components/gallery-upload-text.ts";

/**
 * The upload form's words: every refusal in three languages, in the kind's
 * own words, with the encoder's words for the encoder's and the probe's
 * codes, and never "captura" for a member's item.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const SERVER_CODES = [
  "busy",
  "rate_limited",
  "animated_image_unsupported",
  "invalid_image",
  "transport_too_large",
  "screening_unavailable",
  "service_unavailable",
  "network",
  "unauthorized",
  "account_changed",
  "publish_failed",
  "clip_poster",
];

const ENCODER_CODES = [
  "clip_container",
  "clip_codec",
  "clip_tracks",
  "clip_duration",
  "clip_size",
  "clip_dimensions",
  "clip_keyframes",
  "clip_corrupt",
  "clip_unreadable",
  "clip_no_video",
  "clip_undecodable",
  "clip_audio_unsupported",
  "clip_trim",
  "clip_too_large",
  "clip_encode_failed",
  "clip_browser_unsupported",
];

test("every refusal reads in three languages, without an em dash or a captura", () => {
  for (const kind of ["shot", "clip"] as const)
    for (const code of [...SERVER_CODES, ...ENCODER_CODES]) {
      const texts = LANGS.map((lang) =>
        galleryFailureText(lang, kind, { code }),
      );
      for (const text of texts) {
        assert.ok(text.length > 0, `${kind} ${code}`);
        assert.ok(!text.includes(EM_DASH), text);
        assert.doesNotMatch(text, /captura/i, text);
      }
      assert.notEqual(texts[0], texts[1], `${kind} ${code}`);
      assert.notEqual(texts[2], texts[1], `${kind} ${code}`);
    }
});

test("the encoder's and the probe's codes read in the encoder's own words", () => {
  for (const lang of LANGS)
    for (const code of ENCODER_CODES)
      assert.equal(
        galleryFailureText(lang, "clip", { code }),
        clipEncodeErrorText(lang, code),
        `${lang} ${code}`,
      );
  // Too large for the body is the clip's size rule, a picture that could
  // not be processed for a shot.
  assert.equal(
    galleryFailureText("en", "clip", { code: "transport_too_large" }),
    clipEncodeErrorText("en", "clip_size"),
  );
  assert.match(
    galleryFailureText("en", "shot", { code: "transport_too_large" }),
    /picture/,
  );
});

test("a poster too heavy asks for another cover, not a generic failure", () => {
  // The server's clip_poster: the clip itself was fine, so the words say
  // what to change, in the trim editor's own name for the poster.
  assert.match(
    galleryFailureText("pt-BR", "clip", { code: "clip_poster" }),
    /outro quadro para a capa/,
  );
  assert.match(
    galleryFailureText("en", "clip", { code: "clip_poster" }),
    /another frame for the cover/,
  );
  assert.match(
    galleryFailureText("es", "clip", { code: "clip_poster" }),
    /otro fotograma para la portada/,
  );
});

test("busy, screening and the generic failure are said for the kind", () => {
  for (const code of ["busy", "screening_unavailable", "something_new"])
    for (const lang of LANGS)
      assert.notEqual(
        galleryFailureText(lang, "shot", { code }),
        galleryFailureText(lang, "clip", { code }),
        `${lang} ${code}`,
      );
  assert.match(galleryFailureText("pt-BR", "clip", { code: "x" }), /o clip/);
  assert.match(galleryFailureText("pt-BR", "shot", { code: "x" }), /o shot/);
});

test("the daily quota says when; the lifetime one says which limit", () => {
  assert.match(
    galleryFailureText("pt-BR", "clip", {
      code: "clip_quota_daily",
      retryAfter: 3 * 3600 + 19 * 60 + 5,
    }),
    /em 3h 20min\.$/,
  );
  assert.match(clipQuotaDailyText("en", 59), /in 1 min\.$/);
  assert.match(clipQuotaDailyText("es", 7200), /en 2h\.$/);
  assert.equal(
    clipQuotaDailyText("en"),
    clipEncodeErrorText("en", "clip_quota_daily"),
  );
  assert.match(clipQuotaTotalText("en", "clips"), /300 clips\./);
  assert.match(clipQuotaTotalText("pt-BR", "bytes"), /1 GB\./);
  assert.equal(
    clipQuotaTotalText("es"),
    clipEncodeErrorText("es", "clip_quota_total"),
  );
  for (const lang of LANGS) {
    assert.notEqual(
      clipQuotaTotalText(lang, "clips"),
      clipQuotaTotalText(lang, "bytes"),
    );
    assert.equal(
      galleryFailureText(lang, "clip", {
        code: "clip_quota_total",
        limit: "bytes",
      }),
      clipQuotaTotalText(lang, "bytes"),
    );
  }
});

test("refusals on adding name the file and the reason", () => {
  for (const lang of LANGS) {
    const texts = (["type", "size", "animated"] as const).map((reason) =>
      galleryRefusalText(lang, { reason, name: "boss.gif" }),
    );
    for (const text of texts) assert.match(text, /^boss\.gif /);
    assert.equal(new Set(texts).size, 3);
    assert.match(galleryRefusalText(lang, { reason: "full", count: 3 }), /^3 /);
    assert.match(galleryRefusalText(lang, { reason: "full", count: 1 }), /^1 /);
  }
});

test("the dialog's title and counts use the gallery's words", () => {
  assert.equal(galleryTitle("pt-BR"), "Publicar na galeria");
  assert.equal(galleryTitle("en"), "Post to gallery");
  assert.equal(galleryTitle("es"), "Publicar en la galería");
  assert.equal(publishLabel("pt-BR", 1, "clip"), "Publicar clip");
  assert.equal(publishLabel("en", 1, "shot"), "Post shot");
  assert.equal(publishLabel("es", 4, null), "Publicar 4 elementos");
  assert.equal(batchSummary("pt-BR", 2, 1), "2 shots e 1 clip");
  assert.equal(batchSummary("en", 1, 0), "1 shot");
  assert.equal(batchSummary("es", 0, 3), "3 clips");
  for (const scope of ["EVERYONE", "FOLLOWERS", "NOBODY"] as const)
    assert.notEqual(
      commentScopeShort("pt-BR", scope),
      commentScopeShort("en", scope),
    );
});

test("the game page's button and the dialog it opens say the same", () => {
  const actions = readFileSync(
    "src/features/journal/components/game-log-actions.tsx",
    "utf8",
  );
  for (const lang of LANGS)
    assert.ok(actions.includes(`"${galleryTitle(lang)}"`), lang);
  assert.doesNotMatch(actions, /Nova captura/);
});

test("closing while an item is sent says it may still be posted, in three languages", () => {
  for (const lang of LANGS) {
    assert.equal(gallerySendingDiscardText(lang, null, true), null, lang);
    const clip = gallerySendingDiscardText(lang, "clip", false) ?? "";
    const shot = gallerySendingDiscardText(lang, "shot", false) ?? "";
    const more = gallerySendingDiscardText(lang, "clip", true) ?? "";
    for (const text of [clip, shot, more]) {
      assert.ok(text.length > 40, lang);
      assert.ok(!text.includes(EM_DASH), lang);
      assert.doesNotMatch(text, /captura/i);
    }
    assert.match(clip, /clip/, lang);
    assert.match(shot, /shot/, lang);
    assert.notEqual(clip, shot, lang);
    // With something still unsent, it also says that part is lost.
    assert.ok(more.startsWith(clip) && more.length > clip.length, lang);
  }
  assert.equal(
    gallerySendingDiscardText("pt-BR", "clip", false),
    "O clip que já está sendo enviado pode ser publicado mesmo assim. Confira a sua galeria antes de enviá-lo de novo.",
  );
  assert.notEqual(
    gallerySendingDiscardText("en", "shot", true),
    gallerySendingDiscardText("es", "shot", true),
  );
});
