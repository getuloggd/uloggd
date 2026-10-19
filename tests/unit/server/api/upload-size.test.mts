import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CLIP_UPLOAD_BODY_BYTES,
  declaresBodyOver,
  FORM_OVERHEAD_BYTES,
  IMAGE_UPLOAD_BODY_BYTES,
} from "@/server/api/upload-size.ts";

/**
 * Upload bodies are refused by their declared length before a route reads
 * them, and the proxy's buffer (next.config.ts) is wide enough for every
 * body a route accepts: under it, Next cut the rest off silently and a
 * 10 to 15 MiB picture failed as a broken form.
 */
const MiB = 1024 * 1024;
const declaring = (length: string | null) =>
  new Request("https://uloggd.example/api/screenshots", {
    method: "POST",
    headers: length === null ? {} : { "content-length": length },
  });

test("the limits: a file and its form", () => {
  assert.equal(FORM_OVERHEAD_BYTES, 256 * 1024);
  assert.equal(IMAGE_UPLOAD_BODY_BYTES, 15 * MiB + 256 * 1024);
  assert.equal(CLIP_UPLOAD_BODY_BYTES, 7 * MiB + 256 * 1024);
  assert.equal(CLIP_UPLOAD_BODY_BYTES, 7_340_032 + 262_144);
  // The screenshot routes check a picture's limit before the form, because
  // they cannot know the kind until it is read: that is only right while a
  // clip's body is the smaller. A larger clip limit needs those routes
  // changed first.
  assert.ok(CLIP_UPLOAD_BODY_BYTES <= IMAGE_UPLOAD_BODY_BYTES);
});

test("a declared body over the limit is refused, at the limit it passes", () => {
  assert.equal(
    declaresBodyOver(
      declaring(String(CLIP_UPLOAD_BODY_BYTES)),
      CLIP_UPLOAD_BODY_BYTES,
    ),
    false,
  );
  assert.equal(
    declaresBodyOver(
      declaring(String(CLIP_UPLOAD_BODY_BYTES + 1)),
      CLIP_UPLOAD_BODY_BYTES,
    ),
    true,
  );
  assert.equal(
    declaresBodyOver(declaring("0"), IMAGE_UPLOAD_BODY_BYTES),
    false,
  );
  assert.equal(
    declaresBodyOver(declaring(String(16 * MiB)), IMAGE_UPLOAD_BODY_BYTES),
    true,
  );
});

test("a length that is not a length is refused; none at all passes", () => {
  for (const value of ["-1", "1e9", "12 34", "0x10", "99999999999999999999"])
    assert.equal(
      declaresBodyOver(declaring(value), IMAGE_UPLOAD_BODY_BYTES),
      true,
      value,
    );
  assert.equal(
    declaresBodyOver(declaring(null), IMAGE_UPLOAD_BODY_BYTES),
    false,
  );
});

test("the proxy buffers every body a route accepts", () => {
  const config = readFileSync("next.config.ts", "utf8");
  const match = /proxyClientMaxBodySize:\s*(\d+)\s*\*\s*1024\s*\*\s*1024/.exec(
    config,
  );
  assert.ok(match, "next.config.ts sets proxyClientMaxBodySize in MiB");
  const limit = Number(match[1]) * MiB;
  assert.equal(limit, 16 * MiB);
  assert.ok(limit >= IMAGE_UPLOAD_BODY_BYTES);
  assert.ok(limit >= CLIP_UPLOAD_BODY_BYTES);
});

test("every upload route checks the declared length before reading its form", () => {
  for (const route of [
    "src/app/api/drafts/[id]/image/route.ts",
    "src/app/api/journal/images/route.ts",
    "src/app/api/profile/image/route.ts",
    "src/app/api/screenshots/route.ts",
    "src/app/api/v1/screenshots/route.ts",
    "src/app/api/v1/profile/layout/media/route.ts",
    "src/app/api/v1/account/apps/[id]/icon/route.ts",
    "src/app/api/v1/account/apps/[id]/arcade/media/route.ts",
  ]) {
    const source = readFileSync(route, "utf8");
    const guard = source.indexOf("declaresBodyOver(request,");
    const read = source.indexOf("request.formData()");
    assert.ok(guard > 0 && read > guard, route);
  }
});
