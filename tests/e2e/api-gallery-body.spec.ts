import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  issueApiKey,
} from "./fixtures/account";

/**
 * How large a body `POST /api/v1/screenshots` reads, over the wire and
 * through the proxy's buffer (next.config.ts).
 *
 * The kind is a part of the form, so the route cannot know it before reading
 * the form: the declared body is held to a picture's limit (15 MiB plus
 * 256 KiB), whatever it carries, and a clip's file to its own 7 MiB once the
 * form is read (docs/operations/square-blob-media.md, the upload routes).
 * Neither request here stores anything: both are refused before the clip is
 * decoded or the quota read.
 */
test.describe("api v1 gallery body size", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);

  test("a clip under a picture's body is read and refused by its size, one over it by its length", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("apibody");
    try {
      const key = await issueApiKey(owner, ["screenshots.write"]);
      const send = (bytes: number) =>
        request.post("/api/v1/screenshots", {
          headers: { Authorization: `Bearer ${key.token}` },
          multipart: {
            igdb_id: "900001",
            game_slug: "e2e-game-1",
            video: {
              name: "heavy.webm",
              mimeType: "video/webm",
              buffer: Buffer.alloc(bytes),
            },
          },
        });

      // 12 MiB: under a picture's body, so the form is read, and the clip's
      // own limit refuses it.
      const read = await send(12 * 1024 * 1024);
      expect(read.status()).toBe(400);
      expect((await read.json()).error).toMatchObject({
        code: "invalid_request",
        reason: "clip_size",
      });

      // 15.5 MiB: over a picture's body and under the proxy's 16 MiB, so it
      // arrives whole and is refused by its declared length, in words that
      // fit either kind.
      const declared = await send(15 * 1024 * 1024 + 512 * 1024);
      expect(declared.status()).toBe(400);
      const refusal = (await declared.json()).error as {
        code: string;
        reason: string;
        message: string;
      };
      expect(refusal).toMatchObject({
        code: "invalid_request",
        reason: "too_large",
      });
      expect(refusal.message).toContain("picture");
      expect(refusal.message).toContain("clip");
    } finally {
      await destroyAccount(owner);
    }
  });
});
