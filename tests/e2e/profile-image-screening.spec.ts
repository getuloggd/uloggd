import { readFile, mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { createHash } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  fixtureQuery,
} from "./fixtures/account";
import { removeFixtureMedia } from "./fixtures/media";
import { mediaStorageKey } from "@/features/media/media-url";
test.describe("server screened Square profile images", () => {
  test.skip(!canSignIn || !process.env.SQUARE_BLOB_ACCESS_KEY_ID);
  test.setTimeout(120000);
  test("normal authenticated requests remain responsive during real animation screening", async ({
    context,
  }) => {
    const account = await createAccount("mediaconcurrent");
    let key: string | null = null;
    try {
      await signIn(context, account);
      const width = 160,
        height = 160,
        frames = 50,
        pixels = Buffer.alloc(width * height * frames * 3, 255);
      for (let frame = 0; frame < frames; frame++)
        for (let y = 20; y < 60; y++)
          for (let x = 20 + frame; x < 60 + frame; x++) {
            const at = ((frame * height + y) * width + x) * 3;
            pixels[at] = 30;
            pixels[at + 1] = test.info().project.name.startsWith("mobile")
              ? 140
              : 100;
            pixels[at + 2] = 175;
          }
      const bytes = await sharp(pixels, {
        animated: true,
        raw: {
          width,
          height: height * frames,
          channels: 3,
          pageHeight: height,
        },
      })
        .gif({ delay: Array(frames).fill(80), loop: 2 })
        .toBuffer();
      let settled = false;
      const upload = context.request
        .post("/api/profile/image", {
          multipart: {
            kind: "avatar",
            image: {
              name: "concurrency.gif",
              mimeType: "image/gif",
              buffer: bytes,
            },
          },
        })
        .finally(() => {
          settled = true;
        });
      const times: number[] = [];
      // Screening samples a few frames now, so the upload takes about a
      // second: sample often enough to see inside it, and cap the count to
      // stay below the session endpoint's shared 100/minute IP limit.
      while (!settled && times.length < 60) {
        const started = performance.now();
        const response = await context.request.get("/api/auth/get-session");
        expect(response.status()).toBe(200);
        times.push(performance.now() - started);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const response = await upload;
      expect(response.status(), await response.text()).toBe(200);
      key = mediaStorageKey((await response.json()).url);
      // At least two answers while the upload was still being processed.
      expect(times.length).toBeGreaterThanOrEqual(2);
      times.sort((a, b) => a - b);
      const p95Ms = Math.round(
        times[Math.min(times.length - 1, Math.floor(times.length * 0.95))],
      );
      expect(p95Ms).toBeLessThan(2500);
      await mkdir(".migration-artifacts/infrastructure-media", {
        recursive: true,
      });
      await writeFile(
        `.migration-artifacts/infrastructure-media/media-normal-requests-${test.info().project.name}.json`,
        JSON.stringify({ samples: times.length, p95Ms }, null, 2),
      );
    } finally {
      await destroyAccount(account);
      await removeFixtureMedia(key, account.id);
    }
  });
  test("cancelled and replaced crop previews release object URLs without uploading", async ({
    page,
    context,
  }) => {
    const account = await createAccount("cropcancel");
    try {
      await signIn(context, account);
      await page.addInitScript(() => {
        const state = { created: [] as string[], revoked: [] as string[] };
        (window as unknown as { previewUrls: typeof state }).previewUrls =
          state;
        const create = URL.createObjectURL.bind(URL),
          revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = function (object) {
          const value = create(object);
          state.created.push(value);
          return value;
        };
        URL.revokeObjectURL = function (value) {
          state.revoked.push(value);
          revoke(value);
        };
      });
      await page.goto("/pt-BR/settings?tab=profile");
      let uploads = 0;
      page.on("request", (request) => {
        if (
          request.method() === "POST" &&
          request.url().endsWith("/api/profile/image")
        )
          uploads++;
      });
      const bytes = await readFile("public/logo.jpg");
      for (let index = 0; index < 2; index++) {
        await page
          .locator('input[type="file"]')
          .first()
          .setInputFiles({
            name: `cancel-${index}.jpg`,
            mimeType: "image/jpeg",
            buffer: bytes,
          });
        const dialog = page.getByRole("dialog", { name: "Ajustar avatar" });
        await expect(dialog).toBeVisible();
        await dialog
          .getByRole("button", { name: "Cancelar", exact: true })
          .click();
        await expect(dialog).toBeHidden();
        await expect
          .poll(() =>
            page.evaluate(() => {
              const state = (
                window as unknown as {
                  previewUrls: { created: string[]; revoked: string[] };
                }
              ).previewUrls;
              return state.created.every((value) =>
                state.revoked.includes(value),
              );
            }),
          )
          .toBe(true);
      }
      expect(uploads).toBe(0);
    } finally {
      await destroyAccount(account);
    }
  });
  for (const kind of ["avatar", "banner"] as const)
    test(`animated ${kind} opens immediately and publishes the visible crop`, async ({
      page,
      context,
    }) => {
      const account = await createAccount("cropimage");
      let key: string | null = null;
      try {
        await signIn(context, account);
        await page.addInitScript(() => {
          const uploads: Promise<{ geometry: string; digest: string }>[] = [];
          (window as unknown as { imageUploads: typeof uploads }).imageUploads =
            uploads;
          const original = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (body) {
            if (
              body instanceof FormData &&
              body.get("crop") &&
              body.get("image") instanceof File
            ) {
              const file = body.get("image") as File;
              const geometry = String(body.get("crop"));
              uploads.push(
                file
                  .arrayBuffer()
                  .then((bytes) => crypto.subtle.digest("SHA-256", bytes))
                  .then((hash) => ({
                    geometry,
                    digest: Array.from(new Uint8Array(hash), (byte) =>
                      byte.toString(16).padStart(2, "0"),
                    ).join(""),
                  })),
              );
            }
            return original.call(this, body);
          };
        });
        await page.goto("/pt-BR/settings?tab=profile");
        const pixels = Buffer.alloc(320 * 240 * 4 * 2, 255);
        for (let offset = 320 * 240 * 4; offset < pixels.length; offset += 4) {
          pixels[offset] = 30;
          pixels[offset + 1] = 120;
          pixels[offset + 2] = 200;
        }
        const original = await sharp(pixels, {
          animated: true,
          raw: { width: 320, height: 480, channels: 4, pageHeight: 240 },
        })
          .gif({ delay: [80, 170], loop: 3 })
          .toBuffer();
        let requests = 0;
        page.on("request", (request) => {
          if (
            request.method() === "POST" &&
            request.url().endsWith("/api/profile/image")
          )
            requests++;
        });
        const input = page
          .locator('input[type="file"]')
          .nth(kind === "avatar" ? 0 : 1);
        await input.setInputFiles({
          name: "original.gif",
          mimeType: "image/gif",
          buffer: original,
        });
        const dialog = page.getByRole("dialog", {
          name: kind === "avatar" ? "Ajustar avatar" : "Ajustar banner",
        });
        await expect(dialog).toBeVisible();
        await expect(dialog.locator(".profile-crop-stage img")).toHaveAttribute(
          "src",
          /^blob:/,
        );
        expect(requests).toBe(0);
        const selection = dialog.locator(".ReactCrop__crop-selection");
        await expect(selection).toBeVisible();
        const rect = await selection.boundingBox();
        expect(rect).toBeTruthy();
        await page.mouse.move(
          rect!.x + rect!.width / 2,
          rect!.y + rect!.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(
          rect!.x + rect!.width / 2 + 8,
          rect!.y + rect!.height / 2 + 5,
        );
        await page.mouse.up();
        const uploaded = page.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            response.url().endsWith("/api/profile/image"),
        );
        await dialog
          .getByRole("button", { name: "Salvar imagem", exact: true })
          .click();
        await expect(
          dialog.getByRole("button", { name: "Salvar imagem", exact: true }),
        ).toBeDisabled();
        const response = await uploaded;
        expect(response.status()).toBe(200);
        const stream = await response.text();
        const events = stream
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(
          events.filter((event) => event.phase).map((event) => event.phase),
        ).toEqual(
          expect.arrayContaining([
            "validating",
            "cropping",
            "optimizing",
            "screening",
            "publishing",
          ]),
        );
        const result = events.at(-1).result;
        expect(result.url).toBeTruthy();
        key = mediaStorageKey(result.url);
        const [upload] = await page.evaluate(() =>
          Promise.all(
            (
              window as unknown as {
                imageUploads: Promise<{ geometry: string; digest: string }>[];
              }
            ).imageUploads,
          ),
        );
        expect(upload.digest).toBe(
          createHash("sha256").update(original).digest("hex"),
        );
        const geometry = JSON.parse(upload.geometry);
        expect(geometry.width).toBeGreaterThan(0);
        expect(geometry.height).toBeLessThanOrEqual(1);
        await expect(dialog).toBeHidden();
        expect(requests).toBe(1);
        const image = await context.request.get(result.url);
        expect(image.ok()).toBe(true);
        const metadata = await sharp(await image.body(), {
          animated: true,
        }).metadata();
        expect(metadata.pages).toBe(2);
        expect(metadata.delay).toEqual([80, 170]);
        expect(metadata.loop).toBe(3);
        // The largest rectangle of exactly the required shape inside the
        // selection: never larger than it, at most one 8 x 3 block smaller.
        expect(metadata.width).toBeLessThanOrEqual(
          Math.ceil(geometry.width * 320),
        );
        expect(metadata.width).toBeGreaterThan(geometry.width * 320 - 9);
        if (kind === "avatar") expect(metadata.width).toBe(metadata.pageHeight);
        else expect(metadata.width! * 3).toBe(metadata.pageHeight! * 8);
        await page.goto(`/pt-BR/u/${account.username}`);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        if (kind === "banner") {
          // Next temporarily retains the hidden streamed payload beside its shell.
          // Wait for hydration to replace that shell before inspecting the real hero.
          await expect(page.locator(".profile-banner")).toHaveCount(1);
          const hero = page.locator(".profile-banner");
          await expect(hero).toBeVisible();
        }
      } finally {
        await destroyAccount(account);
        await removeFixtureMedia(key, account.id);
      }
    });
  test("a banner dragged into the corner on a phone is saved exactly as drawn", async ({
    page,
    context,
  }) => {
    // The reported case: a portrait photo as a banner, the selection pushed
    // against the right and bottom edges, on a layout whose image box is
    // fractional. The old client divided by the rounded layout size and the
    // server answered invalid_crop for a selection the cropper had allowed.
    const account = await createAccount("cropedge");
    let key: string | null = null;
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn(context, account);
      await page.goto("/pt-BR/settings?tab=profile");
      const original = await sharp({
        create: {
          width: 1179,
          height: 2556,
          channels: 3,
          background: { r: 40, g: 90, b: 160 },
        },
      })
        .jpeg()
        .toBuffer();
      await page.locator('input[type="file"]').nth(1).setInputFiles({
        name: "IMG_0001.jpg",
        mimeType: "image/jpeg",
        buffer: original,
      });
      const dialog = page.getByRole("dialog", { name: "Ajustar banner" });
      await expect(dialog).toBeVisible();
      const selection = dialog.locator(".ReactCrop__crop-selection");
      await expect(selection).toBeVisible();
      const rect = (await selection.boundingBox())!;
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.mouse.down();
      // Far past the corner: the cropper clamps the selection to the image.
      await page.mouse.move(rect.x + rect.width / 2 + 600, rect.y + 3000, {
        steps: 12,
      });
      await page.mouse.up();
      const uploaded = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().endsWith("/api/profile/image"),
      );
      await dialog
        .getByRole("button", { name: "Salvar imagem", exact: true })
        .click();
      const response = await uploaded;
      expect(response.status()).toBe(200);
      const events = (await response.text())
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      const last = events.at(-1);
      expect(last.error).toBeUndefined();
      key = mediaStorageKey(last.result.url);
      const image = await context.request.get(last.result.url);
      const metadata = await sharp(await image.body()).metadata();
      expect(metadata.width! * 3).toBe(metadata.height! * 8);
      expect(metadata.width).toBeLessThanOrEqual(1600);
    } finally {
      await destroyAccount(account);
      await removeFixtureMedia(key, account.id);
    }
  });
  for (const animated of [false, true])
    test(
      animated
        ? "GIF keeps its animation and history can reuse its immutable key"
        : "static avatar is AVIF and renders on the profile",
      async ({ context, page }) => {
        const account = await createAccount("blobavatar");
        let key: string | null = null;
        try {
          await signIn(context, account);
          const pixels = Buffer.alloc(64 * 128 * 3);
          pixels.fill(255, 0, 64 * 64 * 3);
          const bytes = animated
            ? await sharp(pixels, {
                raw: { width: 64, height: 128, channels: 3, pageHeight: 64 },
              })
                .gif({ delay: [100, 250], loop: 2 })
                .toBuffer()
            : await readFile("public/logo.jpg");
          const response = await context.request.post("/api/profile/image", {
            multipart: {
              kind: "avatar",
              image: {
                name: animated ? "safe.gif" : "safe.jpg",
                mimeType: animated ? "image/gif" : "image/jpeg",
                buffer: bytes,
              },
            },
          });
          expect(response.status(), await response.text()).toBe(200);
          const { url } = await response.json();
          key = mediaStorageKey(url);
          expect(key).toBeTruthy();
          expect(key).toContain(`avatars/${account.id}/`);
          expect(key).toMatch(animated ? /\.webp$/ : /\.avif$/);
          const [history] = await fixtureQuery<{
            image_url: string;
            remote_id: string | null;
          }>(
            account,
            "select image_url,remote_id from public.profile_image_history where profile_id=$1",
            [account.id],
          );
          expect(history?.image_url).toBe(key);
          expect(history?.remote_id).toBeNull();
          const image = await context.request.get(url);
          expect(image.ok()).toBe(true);
          const meta = await sharp(await image.body()).metadata();
          expect(meta.pages ?? 1).toBe(animated ? 2 : 1);
          if (animated) {
            expect(meta.delay).toEqual([100, 250]);
            expect(meta.loop).toBe(2);
          } else {
            expect(meta.compression).toBe("av1");
            await page.goto(`/pt-BR/u/${account.username}`);
            await page
              .getByRole("button", { name: "Ver foto de perfil" })
              .click();
            await expect(
              page.getByRole("dialog", { name: /Foto de/ }),
            ).toBeVisible();
          }
          const reuse = await context.request.patch("/api/profile/image", {
            data: { kind: "avatar", url },
          });
          expect(reuse.status(), await reuse.text()).toBe(200);
          const removed = await context.request.delete(
            "/api/profile/image?kind=avatar",
          );
          expect(removed.status(), await removed.text()).toBe(200);
        } finally {
          await destroyAccount(account);
          await removeFixtureMedia(key, account.id);
        }
      },
    );
});
