import assert from "node:assert/strict";
import test from "node:test";
import { IMAGE_PRESETS } from "@/server/media/user-image.ts";
import { LayoutMediaError } from "@/features/profile/studio/layout-media-client.ts";
import {
  LAYOUT_ANIMATION_SECONDS,
  mediaErrorMessage,
  quotaText,
} from "@/features/profile/studio/studio-media-text.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * What the media library says, apart from React: why an upload or a
 * removal failed and how much of the quota is used, in all three languages
 * and with the numbers the server sent.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

test("uploads are said in all three languages", () => {
  const kinds = [
    "quota",
    "sensitive",
    "too_large",
    "invalid",
    "animation_too_long",
    "too_many_frames",
    "too_many_pixels",
    "too_heavy",
    "unsupported_animation",
    "unusable",
    "busy",
    "rate_limited",
    "in_use",
    "not_found",
    "mfa_required",
    "offline",
    "cancelled",
    "unavailable",
    "unknown",
  ] as const;
  // A picture refused for what it is says so in its own words: none of the
  // reasons a GIF can meet reads as "not an image uloggd accepts".
  const picture = new Set(
    kinds
      .filter((kind) =>
        [
          "invalid",
          "animation_too_long",
          "too_many_frames",
          "too_many_pixels",
          "too_heavy",
          "unsupported_animation",
          "unusable",
        ].includes(kind),
      )
      .map((kind) =>
        mediaErrorMessage("pt-BR", new LayoutMediaError(kind, "x", 400)),
      ),
  );
  assert.equal(picture.size, 7, "each picture refusal has words of its own");
  // The layout's own duration, the one the server's preset keeps.
  assert.equal(LAYOUT_ANIMATION_SECONDS * 1000, IMAGE_PRESETS.layout.duration);
  for (const lang of LANGS)
    assert.match(
      mediaErrorMessage(
        lang,
        new LayoutMediaError("animation_too_long", "x", 400),
      ),
      new RegExp(`\\b${LAYOUT_ANIMATION_SECONDS}\\b`),
    );
  for (const kind of kinds) {
    const error = new LayoutMediaError(kind, "x", 400, {
      limit: 15,
      count: 15,
      bytes_limit: 10485760,
      bytes: 5242880,
    });
    const said = LANGS.map((lang) => mediaErrorMessage(lang, error));
    for (const text of said) {
      assert.ok(text.length > 10, `${kind}: ${text}`);
      assert.ok(!text.includes(EM_DASH), `${kind} has an em dash`);
    }
    assert.equal(new Set(said).size, 3, `${kind} is not translated`);
  }
  // The numbers are the server's: whatever limits it sends are the ones said.
  assert.match(
    mediaErrorMessage(
      "pt-BR",
      new LayoutMediaError("quota", "x", 409, {
        limit: 15,
        count: 15,
        bytes_limit: 10485760,
        bytes: 5242880,
      }),
    ),
    /15 de 15 imagens e 5 de 10 MB/,
  );
  assert.match(
    mediaErrorMessage(
      "en",
      new LayoutMediaError("quota", "x", 409, {
        limit: 7,
        count: 2,
        bytes_limit: 3145728,
        bytes: 3145728,
      }),
    ),
    /2 of 7 images and 3 of 3 MB/,
  );
  // An answer without them says the limit without inventing numbers.
  for (const lang of LANGS) {
    const said = mediaErrorMessage(
      lang,
      new LayoutMediaError("quota", "x", 409),
    );
    assert.doesNotMatch(said, /\d/, lang);
  }
  assert.equal(new LayoutMediaError("quota", "x", 409).quota, null);
  assert.equal(
    quotaText("en", {
      count: 3,
      limit: 15,
      bytes: 1572864,
      bytes_limit: 10485760,
    }),
    "3 of 15 images, 1.5 of 10 MB",
  );
  // In the reader's numbers, and a small picture is not "0 MB".
  assert.equal(
    quotaText("pt-BR", {
      count: 3,
      limit: 15,
      bytes: 1572864,
      bytes_limit: 10485760,
    }),
    "3 de 15 imagens, 1,5 de 10 MB",
  );
  assert.equal(
    quotaText("es", {
      count: 1,
      limit: 15,
      bytes: 20480,
      bytes_limit: 10485760,
    }),
    "1 de 15 imágenes, 20 KB de 10 MB",
  );
  assert.equal(
    quotaText("en", { count: 0, limit: 15, bytes: 0, bytes_limit: 10485760 }),
    "0 of 15 images, 0 of 10 MB",
  );
  // The size refusal says the limit the browser and the server both keep.
  for (const lang of LANGS)
    assert.match(
      mediaErrorMessage(lang, new LayoutMediaError("too_large", "x", 0)),
      /15 MB/,
    );
});
