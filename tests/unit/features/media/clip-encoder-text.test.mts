import assert from "node:assert/strict";
import test from "node:test";
import {
  clipEncodeAbortedText,
  clipEncodeDoneText,
  clipEncodeErrorText,
  clipEncodeStateText,
  clipNoEncoderText,
  clipSizeText,
} from "@/features/media/clip-encoder/clip-encoder-text";
import type { ClipEncodeErrorCode } from "@/features/media/clip-encoder/clip-rules";

/** The upload form's words for the encoder: every state and refusal in three languages. */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const CODES: (
  ClipEncodeErrorCode | "clip_corrupt" | "clip_quota_daily" | "clip_quota_total"
)[] = [
  "clip_container",
  "clip_codec",
  "clip_tracks",
  "clip_duration",
  "clip_size",
  "clip_dimensions",
  "clip_keyframes",
  "clip_unreadable",
  "clip_no_video",
  "clip_undecodable",
  "clip_audio_unsupported",
  "clip_trim",
  "clip_too_large",
  "clip_encode_failed",
  "clip_browser_unsupported",
  "clip_corrupt",
  "clip_quota_daily",
  "clip_quota_total",
];

test("every refusal has its own words in every language, and no em dash", () => {
  for (const lang of LANGS) {
    const texts = CODES.map((code) => clipEncodeErrorText(lang, code));
    assert.equal(new Set(texts).size, CODES.length, lang);
    for (const text of texts) assert.ok(!text.includes(EM_DASH), text);
  }
  const english = CODES.map((code) => clipEncodeErrorText("en", code));
  for (const lang of ["pt-BR", "es"] as const)
    CODES.forEach((code, index) =>
      assert.notEqual(
        clipEncodeErrorText(lang, code),
        english[index],
        `${lang} ${code}`,
      ),
    );
});

test("an unknown code, or a name on Object's prototype, reads as the generic failure", () => {
  for (const lang of LANGS) {
    const generic = clipEncodeErrorText(lang, "clip_encode_failed");
    for (const code of [
      undefined,
      "",
      "busy",
      "toString",
      "constructor",
      "__proto__",
    ])
      assert.equal(clipEncodeErrorText(lang, code), generic, `${lang} ${code}`);
  }
});

test("the refusals that name a way out say it", () => {
  assert.match(
    clipEncodeErrorText("en", "clip_audio_unsupported"),
    /Remove audio/,
  );
  assert.match(
    clipEncodeErrorText("pt-BR", "clip_audio_unsupported"),
    /Remover áudio/,
  );
  assert.match(
    clipEncodeErrorText("es", "clip_audio_unsupported"),
    /Quitar audio/,
  );
  assert.match(
    clipEncodeErrorText("en", "clip_browser_unsupported"),
    /Chrome, Edge, Firefox/,
  );
  assert.match(clipEncodeErrorText("en", "clip_too_large"), /shorter/);
  assert.match(
    clipEncodeErrorText("en", "clip_undecodable"),
    /Most Compatible/,
  );
  assert.match(clipNoEncoderText("pt-BR"), /60 s e 7 MB/);
});

test("states read with the pass's progress in the reader's numbers", () => {
  assert.equal(clipEncodeStateText("en", "encoding", 0.42), "Compressing 42%");
  assert.equal(
    clipEncodeStateText("pt-BR", "encoding", 0.42),
    "Comprimindo 42%",
  );
  assert.match(
    clipEncodeStateText("es", "encoding", 0.42),
    /^Comprimiendo 42\s?%$/,
  );
  assert.equal(clipEncodeStateText("en", "encoding", 1.7), "Compressing 100%");
  assert.equal(clipEncodeStateText("en", "reading"), "Reading the video");
  for (const lang of LANGS)
    for (const state of [
      "reading",
      "encoding",
      "shrinking",
      "switching",
      "checking",
    ] as const) {
      const text = clipEncodeStateText(lang, state, 0.5);
      assert.ok(text.length > 0 && !text.includes(EM_DASH), `${lang} ${state}`);
    }
});

test("sizes are MB of 1024 x 1024 bytes, one decimal, in the reader's numbers", () => {
  assert.equal(clipSizeText("en", 6_396_314), "6.1 MB");
  assert.equal(clipSizeText("pt-BR", 6_396_314), "6,1 MB");
  assert.equal(clipSizeText("en", 7 * 1024 * 1024), "7 MB");
  // Under a megabyte the size is in kilobytes, never "0 MB".
  assert.equal(clipSizeText("en", 7_574), "7 KB");
  assert.equal(clipSizeText("pt-BR", 757_400), "740 KB");
  assert.equal(clipSizeText("es", 12), "1 KB");
  assert.equal(clipSizeText("en", 1024 * 1024), "1 MB");
  assert.equal(clipEncodeDoneText("pt-BR", 6_396_314), "Pronto, 6,1 MB");
  assert.equal(clipEncodeDoneText("es", 6_396_314), "Listo, 6,1 MB");
  for (const lang of LANGS) assert.ok(clipEncodeAbortedText(lang).length > 0);
});
