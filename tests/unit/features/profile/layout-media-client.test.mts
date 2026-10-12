import assert from "node:assert/strict";
import test from "node:test";
import {
  IMAGE_INPUT_TYPES,
  MAX_IMAGE_INPUT_BYTES,
} from "@/features/media/image-input.ts";
import {
  layoutMediaError,
  layoutMediaErrorKind,
  layoutMediaRefusal,
  LayoutMediaError,
  uploadLayoutMedia,
} from "@/features/profile/studio/layout-media-client.ts";
import { ApiError } from "@/shared/api/api-client.ts";

/**
 * The editor's upload helper refuses, without a request, the files the
 * server would refuse before reading them. The request is a stand-in
 * XMLHttpRequest that counts how many were opened and answers 201.
 */

type Sent = { method: string; url: string };

function withRequests<T>(run: (sent: Sent[]) => Promise<T>) {
  const sent: Sent[] = [];
  class FakeRequest {
    upload: Record<string, unknown> = {};
    responseType = "";
    timeout = 0;
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    private target: Sent = { method: "", url: "" };
    open(method: string, url: string) {
      this.target = { method, url };
    }
    setRequestHeader() {}
    abort() {
      this.onabort?.();
    }
    send() {
      sent.push(this.target);
      this.status = 201;
      this.responseText = JSON.stringify({
        data: {
          id: "k3Jd8Qp2Lm",
          url: "https://media.uloggd.com/layout/x.avif",
          width: 10,
          height: 10,
          bytes: 100,
          animated: false,
          created_at: "2026-10-11T19:02:00.000Z",
        },
      });
      queueMicrotask(() => this.onload?.());
    }
  }
  const previous = globalThis.XMLHttpRequest;
  Object.assign(globalThis, { XMLHttpRequest: FakeRequest });
  return run(sent).finally(() =>
    Object.assign(globalThis, { XMLHttpRequest: previous }),
  );
}

const file = (bytes: number, type: string, name = "picture") =>
  new File([new Uint8Array(bytes)], name, { type });

async function refusedWith(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof LayoutMediaError, String(error));
    return error;
  }
  assert.fail("the upload was not refused");
}

test("the five formats the server decodes are the ones the editor sends", () => {
  assert.deepEqual([...IMAGE_INPUT_TYPES].sort(), [
    "image/avif",
    "image/gif",
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);
  assert.equal(MAX_IMAGE_INPUT_BYTES, 15 * 1024 * 1024);
  for (const type of IMAGE_INPUT_TYPES)
    assert.equal(layoutMediaRefusal(file(8, type)), null, type);
});

test("a file of another type is refused as invalid without a request", async () => {
  await withRequests(async (sent) => {
    for (const type of [
      "image/svg+xml",
      "image/heic",
      "image/bmp",
      "video/mp4",
      "text/plain",
      "",
    ]) {
      const error = await refusedWith(uploadLayoutMedia(file(8, type)));
      assert.equal(error.kind, "invalid", type);
      assert.equal(error.status, 0);
    }
    const empty = await refusedWith(uploadLayoutMedia(file(0, "image/png")));
    assert.equal(empty.kind, "invalid");
    assert.equal(sent.length, 0);
  });
});

test("a file over 15 MB is refused as too_large without a request", async () => {
  await withRequests(async (sent) => {
    const error = await refusedWith(
      uploadLayoutMedia(file(MAX_IMAGE_INPUT_BYTES + 1, "image/gif")),
    );
    assert.equal(error.kind, "too_large");
    assert.equal(error.extra.reason, "too_large");
    assert.equal(sent.length, 0);
  });
});

test("a file the server takes is sent once, and its record comes back", async () => {
  await withRequests(async (sent) => {
    const record = await uploadLayoutMedia(
      file(MAX_IMAGE_INPUT_BYTES, "image/png", "big.png"),
    );
    assert.equal(record.id, "k3Jd8Qp2Lm");
    assert.deepEqual(sent, [
      { method: "POST", url: "/api/v1/profile/layout/media" },
    ]);
  });
});

test("each reason the server refuses a picture for has a kind of its own", () => {
  const refused = (reason?: unknown) =>
    layoutMediaErrorKind(400, "invalid_request", reason);
  // The reasons of the image pipeline (UserImageErrorCode).
  assert.equal(refused("sensitive_image"), "sensitive");
  assert.equal(refused("too_large"), "too_large");
  assert.equal(refused("invalid_format"), "invalid");
  assert.equal(refused("invalid_image"), "invalid");
  assert.equal(refused("animation_too_long"), "animation_too_long");
  assert.equal(refused("too_many_frames"), "too_many_frames");
  assert.equal(refused("too_many_pixels"), "too_many_pixels");
  assert.equal(refused("too_heavy"), "too_heavy");
  assert.equal(refused("unsupported_animation"), "unsupported_animation");
  // No reason: the request was not a picture at all.
  assert.equal(refused(), "invalid");
  assert.equal(refused(42), "invalid");
  // A reason this build does not know is said in general terms, never as
  // "not an image uloggd accepts", and never read off the prototype.
  assert.equal(refused("brand_new_reason"), "unusable");
  assert.equal(refused("constructor"), "unusable");
  assert.equal(refused("toString"), "unusable");
  // The rest of the statuses keep their meaning.
  assert.equal(
    layoutMediaErrorKind(409, "conflict", "quota_exceeded"),
    "quota",
  );
  assert.equal(layoutMediaErrorKind(429, "rate_limited", "busy"), "busy");
  assert.equal(layoutMediaErrorKind(503, "internal", undefined), "unavailable");
  // And an API error reaches the editor with that kind.
  const error = layoutMediaError(
    new ApiError("invalid_request", "too heavy", 400, { reason: "too_heavy" }),
  );
  assert.equal(error.kind, "too_heavy");
  assert.equal(error.status, 400);
});
