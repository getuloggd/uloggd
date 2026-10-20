import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * "Publicar na galeria", from a game page: a shot and a real clip in one
 * batch, the clip trimmed, given a poster and its audio removed, compressed
 * in the browser (headless Chromium has WebCodecs with VP9 in software) and
 * sent one after the other. Then the edges: a clip whose length the page
 * never reads still loses its sound, files pasted while the picture check
 * is up are turned away, and a card left alone keeps its own visibility.
 *
 * The upload route is faked with `page.route`, since the test environment
 * has no Blob credentials: the shot goes up, the clip is refused as busy
 * once and goes up on its retry, without being compressed again. What the
 * form sends is read in the page, from the FormData itself, and the clip's
 * bytes are held to the server's own probe (`uloggd-media`) when the native
 * module loads here.
 */

const CLIP_UPLOAD_MAX_BYTES = 7_323_648;
const FIXTURE_CLIP = "media-native/fixtures/vp9-opus.webm";

type SentValue = string | { name: string; type: string; size: number };
type Sent = Record<string, SentValue>;

declare global {
  interface Window {
    __gallerySent: Sent[];
    __gallerySentBlobs: Record<number, Blob>;
    __galleryPhases: Record<string, string[]>;
  }
}

/**
 * Records every multipart body the page sends and every phase each card
 * passes through, before any script of the page runs.
 */
async function record(page: Page) {
  await page.addInitScript(() => {
    window.__gallerySent = [];
    window.__gallerySentBlobs = {};
    window.__galleryPhases = {};
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (body instanceof FormData) {
        const entry: Record<string, unknown> = {};
        for (const [name, value] of body.entries()) {
          if (typeof value === "string") entry[name] = value;
          else {
            entry[name] = {
              name: value.name,
              type: value.type,
              size: value.size,
            };
            if (name === "video")
              window.__gallerySentBlobs[window.__gallerySent.length] = value;
          }
        }
        window.__gallerySent.push(entry as Sent);
      }
      return send.call(this, body);
    };
    const seen = new WeakMap<Element, string>();
    new MutationObserver(() => {
      for (const card of document.querySelectorAll("[data-gallery-item]")) {
        const phase = card.getAttribute("data-phase") ?? "";
        if (seen.get(card) === phase) continue;
        seen.set(card, phase);
        const kind = card.getAttribute("data-gallery-item") ?? "?";
        (window.__galleryPhases[kind] ??= []).push(phase);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-phase"],
    });
  });
  // The browser's picture check loads its model from a CDN: refused here,
  // so it reports "could not check" at once and the dialog says so.
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
}

/** The upload route, answering in order; a send waits for `hold` when given. */
async function fakeUploads(
  page: Page,
  answers: { status: number; body: object; hold?: Promise<void> }[],
) {
  let call = 0;
  await page.route(
    (url) => url.pathname === "/api/screenshots",
    async (route: Route) => {
      if (route.request().method() !== "POST") return route.continue();
      const answer = answers[Math.min(call, answers.length - 1)];
      call += 1;
      await answer.hold;
      await route.fulfill({
        status: answer.status,
        contentType: "application/json",
        body: JSON.stringify(answer.body),
      });
    },
  );
  return () => call;
}

/** Pastes pictures one after another, as a capture tool leaves each on the clipboard. */
function pasteFiles(page: Page, files: { name: string; bytes: Buffer }[]) {
  return page.evaluate(
    (pasted) => {
      for (const { name, data } of pasted) {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(data)], name, { type: "image/jpeg" }),
        );
        document.body.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    },
    files.map(({ name, bytes }) => ({ name, data: [...bytes] })),
  );
}

/** The sent clip's bytes, read back from the page. */
async function sentClip(page: Page, index: number) {
  return Buffer.from(
    await page.evaluate(
      async (at) => [
        ...new Uint8Array(await window.__gallerySentBlobs[at].arrayBuffer()),
      ],
      index,
    ),
  );
}

async function openComposer(page: Page) {
  await page.goto("/pt-BR/game/e2e-game-1?screenshot=1");
  const dialog = page.locator(".social-editor-dialog");
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toContainText("Publicar na galeria");
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  return dialog;
}

/** The server's own probe, when the native module loads in this process. */
async function serverProbe() {
  try {
    const loaded = (await import(
      pathToFileURL(join(process.cwd(), "media-native/node/index.js")).href
    )) as {
      default?: { probeClip(bytes: Buffer): Record<string, unknown> };
      probeClip?(bytes: Buffer): Record<string, unknown>;
    };
    const native = loaded.default ?? loaded;
    return native.probeClip ? native.probeClip.bind(native) : null;
  } catch {
    return null;
  }
}

test.describe("gallery upload", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(150_000);

  test("a shot and a trimmed clip go up one after the other, a failure retried", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("galleryup");
    try {
      await signIn(context, owner);
      await record(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const calls = await fakeUploads(page, [
        { status: 201, body: { id: "e2e-shot-1", kind: "shot" } },
        { status: 503, body: { error: "busy" }, hold: held },
        { status: 201, body: { id: "e2e-clip-1", kind: "clip" } },
      ]);

      const dialog = await openComposer(page);
      await expect(dialog).toContainText("Até 10 por vez");
      await dialog.locator('input[type="file"]').setInputFiles([
        {
          name: "boss.jpg",
          mimeType: "image/jpeg",
          buffer: await readFile("public/logo.jpg"),
        },
        {
          name: "run.webm",
          mimeType: "video/webm",
          buffer: await readFile(FIXTURE_CLIP),
        },
      ]);
      // The picture check says it ran, here that it could not.
      const check = page.getByRole("dialog", {
        name: "Não deu para verificar",
      });
      await expect(check).toBeVisible({ timeout: 20_000 });
      await check.getByRole("button", { name: "Entendi" }).last().click();

      const shot = dialog.locator('[data-gallery-item="shot"]');
      const clip = dialog.locator('[data-gallery-item="clip"]');
      await expect(shot).toHaveCount(1);
      await expect(clip).toHaveCount(1);
      await expect(dialog.locator("[data-gallery-summary]")).toHaveText(
        "1 shot e 1 clip",
      );

      // The trim opens on the whole 3 s video (its length as the player
      // reads it, a few milliseconds either way), then is cut by keyboard.
      const length = clip.locator("[data-clip-length]");
      await expect(length).toContainText("3,0 s", { timeout: 20_000 });
      const end = clip.getByRole("slider", { name: "Fim do trecho" });
      const start = clip.getByRole("slider", { name: "Início do trecho" });
      const whole = Number(await end.getAttribute("aria-valuenow"));
      expect(Math.abs(whole - 3_000)).toBeLessThan(50);
      await end.focus();
      for (let step = 0; step < 5; step += 1)
        await page.keyboard.press("ArrowLeft");
      await start.focus();
      await page.keyboard.press("Shift+ArrowRight");
      await expect(start).toHaveAttribute("aria-valuenow", "1000");
      await expect(end).toHaveAttribute("aria-valuenow", String(whole - 500));
      await expect(length).toContainText("1,5 s");

      // The poster: to the end of the selection, then a tenth back, shown
      // as a still.
      const poster = clip.getByRole("slider", { name: "Capa do clip" });
      await poster.focus();
      await page.keyboard.press("End");
      await expect(poster).toHaveAttribute(
        "aria-valuenow",
        String(whole - 500),
      );
      await page.keyboard.press("ArrowLeft");
      await expect(poster).toHaveAttribute(
        "aria-valuenow",
        String(whole - 600),
      );
      await expect(clip.locator("[data-clip-poster] img")).toBeVisible();

      await clip.getByRole("switch", { name: "Remover áudio" }).click();
      await expect(
        clip.getByRole("switch", { name: "Remover áudio" }),
      ).toHaveAttribute("aria-checked", "true");

      await shot.locator("textarea").fill("Um shot do e2e");
      await clip.locator("textarea").fill("Um clip do e2e");

      await dialog.getByRole("button", { name: "Publicar 2 itens" }).click();
      await expect(shot).toHaveAttribute("data-phase", "published", {
        timeout: 30_000,
      });
      await expect(
        shot.getByRole("link", { name: "Abrir o shot" }),
      ).toHaveAttribute("href", "/pt-BR/shot/e2e-shot-1");
      // Compressed, then held at the route while it is sent.
      await expect(clip).toHaveAttribute("data-phase", "sending", {
        timeout: 60_000,
      });
      await expect(dialog.locator("[data-gallery-summary]")).toContainText(
        "Publicando 2 de 2",
      );
      // The batch's settings are held while items go: a change now would
      // reach only the items not sent yet.
      const shared = dialog.locator("[data-gallery-shared]");
      await expect(shared.getByRole("combobox")).toHaveCount(2);
      for (const select of await shared.getByRole("combobox").all())
        await expect(select).toBeDisabled();
      // Closing now says the clip on its way may be posted all the same,
      // so a second try after reopening is not a surprise.
      await page.keyboard.press("Escape");
      const confirm = page.getByRole("dialog", {
        name: "Descartar as alterações?",
      });
      await expect(confirm).toContainText(
        "O clip que já está sendo enviado pode ser publicado mesmo assim.",
      );
      await confirm.getByRole("button", { name: "Continuar editando" }).click();
      await expect(confirm).toBeHidden();
      release();
      await expect(clip).toHaveAttribute("data-phase", "failed");
      await expect(
        shared.getByRole("combobox", { name: "Visibilidade" }),
      ).toBeEnabled();
      await expect(clip).toContainText(
        "Estamos processando muitos clips agora.",
      );
      await expect(dialog.locator("[data-gallery-summary]")).toHaveText(
        "1 de 2 publicados",
      );

      await clip.getByRole("button", { name: "Tentar de novo" }).click();
      await expect(clip).toHaveAttribute("data-phase", "published", {
        timeout: 30_000,
      });
      await expect(
        clip.getByRole("link", { name: "Abrir o clip" }),
      ).toHaveAttribute("href", "/pt-BR/clip/e2e-clip-1");
      // Two items stay listed, with the gallery on the kind published.
      await expect(
        dialog.getByRole("link", { name: "Ver na galeria" }),
      ).toHaveAttribute("href", "/pt-BR/gallery?kind=shots");
      await expect(dialog).toBeVisible();
      expect(calls()).toBe(3);

      const phases = await page.evaluate(() => window.__galleryPhases);
      expect(phases.shot).toEqual(
        expect.arrayContaining(["ready", "sending", "published"]),
      );
      const clipPhases = phases.clip ?? [];
      expect(clipPhases).toEqual(
        expect.arrayContaining(["waiting", "compressing", "sending", "failed"]),
      );
      // The retry sent the compressed clip it had, without compressing again.
      const retry = clipPhases.slice(clipPhases.lastIndexOf("failed") + 1);
      expect(retry).not.toContain("compressing");
      expect(retry.at(-1)).toBe("published");

      const sent = await page.evaluate(() => window.__gallerySent);
      expect(sent).toHaveLength(3);
      const [shotSent, clipSent, clipRetry] = sent;
      expect(shotSent).toMatchObject({
        gameSlug: "e2e-game-1",
        description: "Um shot do e2e",
        visibility: "PUBLIC",
        commentsScope: "EVERYONE",
        spoilers: "false",
        sensitive: "false",
        image: { type: "image/webp", name: "screenshot.webp" },
      });
      expect(shotSent.video).toBeUndefined();
      for (const body of [clipSent, clipRetry]) {
        expect(body.description).toBe("Um clip do e2e");
        expect(body.image).toBeUndefined();
        const video = body.video as {
          name: string;
          type: string;
          size: number;
        };
        expect(["video/webm", "video/mp4"]).toContain(video.type);
        expect(video.name).toMatch(/^clip\.(webm|mp4)$/);
        expect(video.size).toBeGreaterThan(0);
        expect(video.size).toBeLessThan(CLIP_UPLOAD_MAX_BYTES);
        // The poster on the clip's own timeline: about 2.4 s on the source,
        // 1.4 s into a cut that starts at 1 s.
        const posterMs = Number(body.posterMs);
        expect(posterMs).toBeGreaterThanOrEqual(1_300);
        expect(posterMs).toBeLessThanOrEqual(1_500);
      }
      expect(clipRetry.video).toEqual(clipSent.video);

      const bytes = await sentClip(page, 1);
      const probe = await serverProbe();
      if (probe) {
        const facts = probe(bytes);
        // Cut to 1.5 s, and without its sound.
        expect(Math.abs(Number(facts.durationMs) - 1_500)).toBeLessThan(150);
        expect(facts.audioCodec).toBeNull();
      } else {
        test.info().annotations.push({
          type: "probe",
          description:
            "uloggd-media did not load here; the bytes were not probed",
        });
        // An EBML header (WebM) or an ftyp box (MP4) at least.
        const webm = bytes
          .subarray(0, 4)
          .equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
        const mp4 = bytes.subarray(4, 8).toString("latin1") === "ftyp";
        expect(webm || mp4).toBe(true);
      }
    } finally {
      await destroyAccount(owner);
    }
  });

  test("on a phone the trim editor fits, drags under a thumb, and closing asks first", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("galleryph");
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn(context, owner);
      await record(page);
      const dialog = await openComposer(page);
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "run.webm",
        mimeType: "video/webm",
        buffer: await readFile(FIXTURE_CLIP),
      });
      const clip = dialog.locator('[data-gallery-item="clip"]');
      await expect(clip.locator("[data-clip-length]")).toContainText("3,0 s", {
        timeout: 20_000,
      });

      // Nothing past the window's edges, and nothing scrolls sideways.
      const box = await dialog.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 0.5);
      const overflow = await page.evaluate(() => {
        const form = document.querySelector("[data-gallery-upload]");
        return {
          form: form ? form.scrollWidth - form.clientWidth : 0,
          page: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(overflow.form).toBeLessThanOrEqual(0);
      expect(overflow.page).toBeLessThanOrEqual(0);

      // Each handle is a thumb's width, and inside the screen.
      const end = clip.getByRole("slider", { name: "Fim do trecho" });
      await end.scrollIntoViewIfNeeded();
      for (const name of [
        "Início do trecho",
        "Fim do trecho",
        "Capa do clip",
      ]) {
        const handle = await clip.getByRole("slider", { name }).boundingBox();
        expect(handle, name).not.toBeNull();
        expect(handle!.width, name).toBeGreaterThanOrEqual(40);
        expect(handle!.x, name).toBeGreaterThanOrEqual(0);
        expect(handle!.x + handle!.width, name).toBeLessThanOrEqual(390);
      }

      // Dragging the end handle halfway back shortens the selection.
      const track = await clip
        .getByRole("group", { name: /Linha do tempo/ })
        .boundingBox();
      const grip = await end.boundingBox();
      expect(track && grip).toBeTruthy();
      await page.mouse.move(
        grip!.x + grip!.width / 2,
        grip!.y + grip!.height / 2,
      );
      await page.mouse.down();
      await page.mouse.move(
        track!.x + track!.width / 2,
        grip!.y + grip!.height / 2,
        {
          steps: 8,
        },
      );
      await page.mouse.up();
      const value = Number(await end.getAttribute("aria-valuenow"));
      expect(value).toBeGreaterThan(1_200);
      expect(value).toBeLessThan(1_800);
      await expect(clip.locator("[data-clip-length]")).not.toContainText(
        "3,0 s",
      );

      // An item not yet published: closing asks, and staying keeps it.
      await page.keyboard.press("Escape");
      const confirm = page.getByRole("dialog", {
        name: "Descartar as alterações?",
      });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Continuar editando" }).click();
      await expect(clip).toBeVisible();
      await expect(dialog).toBeVisible();
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a clip whose length is never read still loses its sound, and pictures wait for the check", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("galleryau");
    try {
      await signIn(context, owner);
      await record(page);
      // A video the page cannot measure: a phone's browser that reads
      // nothing until it plays, or one that cannot preview the file. The
      // encoder reads the file in its own worker all the same.
      await page.addInitScript(() => {
        Object.defineProperty(HTMLMediaElement.prototype, "duration", {
          configurable: true,
          get: () => Number.NaN,
        });
      });
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await fakeUploads(page, [
        { status: 201, body: { id: "e2e-clip-2", kind: "clip" }, hold: held },
      ]);

      const dialog = await openComposer(page);
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "run.webm",
        mimeType: "video/webm",
        buffer: await readFile(FIXTURE_CLIP),
      });
      const clip = dialog.locator('[data-gallery-item="clip"]');
      await expect(clip).toHaveCount(1);
      // No length, so no timeline; the sound can still be removed.
      await expect(clip.locator("[data-clip-timeline]")).toHaveCount(0);

      // Two pictures pasted at once, then one while the check's dialog is
      // up: only the first is taken, under one check.
      const logo = await readFile("public/logo.jpg");
      await pasteFiles(page, [
        { name: "first.jpg", bytes: logo },
        { name: "second.jpg", bytes: logo },
      ]);
      const check = page.getByRole("dialog", {
        name: "Não deu para verificar",
      });
      await expect(check).toBeVisible({ timeout: 20_000 });
      await pasteFiles(page, [{ name: "third.jpg", bytes: logo }]);
      await check.getByRole("button", { name: "Entendi" }).last().click();
      await expect(check).toBeHidden();
      const shots = dialog.locator('[data-gallery-item="shot"]');
      await expect(shots).toHaveCount(1);
      await expect(shots).toContainText("first.jpg");
      await dialog.getByRole("button", { name: "Remover first.jpg" }).click();
      await expect(shots).toHaveCount(0);

      const mute = clip.getByRole("switch", { name: "Remover áudio" });
      await mute.click();
      await expect(mute).toHaveAttribute("aria-checked", "true");
      await dialog.getByRole("button", { name: "Publicar clip" }).click();
      await expect(clip).toHaveAttribute("data-phase", "sending", {
        timeout: 60_000,
      });

      const sent = await page.evaluate(() => window.__gallerySent);
      expect(sent).toHaveLength(1);
      expect(["video/webm", "video/mp4"]).toContain(
        (sent[0].video as { type: string }).type,
      );
      const bytes = await sentClip(page, 0);
      const probe = await serverProbe();
      if (probe) {
        expect(probe(bytes).audioCodec).toBeNull();
      } else {
        test.info().annotations.push({
          type: "probe",
          description:
            "uloggd-media did not load here; the tracks were read by name",
        });
        // The fixture's Opus track, by its WebM or MP4 codec name.
        for (const codec of ["A_OPUS", "Opus", "mp4a"])
          expect(bytes.includes(Buffer.from(codec, "latin1")), codec).toBe(
            false,
          );
      }
      release();
      await expect(page).toHaveURL(/\/pt-BR\/clip\/e2e-clip-2$/, {
        timeout: 20_000,
      });
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a card left alone keeps its own visibility, shown and sent", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("galleryvis");
    try {
      await signIn(context, owner);
      await record(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await fakeUploads(page, [
        { status: 201, body: { id: "e2e-shot-2", kind: "shot" }, hold: held },
      ]);

      const dialog = await openComposer(page);
      const logo = await readFile("public/logo.jpg");
      await dialog.locator('input[type="file"]').setInputFiles([
        { name: "a.jpg", mimeType: "image/jpeg", buffer: logo },
        { name: "b.jpg", mimeType: "image/jpeg", buffer: logo },
      ]);
      const check = page.getByRole("dialog", {
        name: "Não deu para verificar",
      });
      await expect(check).toBeVisible({ timeout: 20_000 });
      await check.getByRole("button", { name: "Entendi" }).last().click();
      await expect(check).toBeHidden();

      // The batch private, b public on its own.
      const shared = dialog.locator("[data-gallery-shared]");
      await shared.getByRole("combobox", { name: "Visibilidade" }).click();
      await page.getByRole("option", { name: "Privado", exact: true }).click();
      // Closed for good before the next one opens. The menu stays in the
      // page, hidden, and for the moment it takes to fade out its options
      // are still there to be found: the "Público" below was the batch's,
      // which then vanished, and the click waited on it until the timeout.
      await expect(page.getByRole("listbox")).toHaveCount(0);
      const b = dialog.locator('[data-gallery-item="shot"]', {
        hasText: "b.jpg",
      });
      await b.getByRole("button", { name: /^Privado · / }).click();
      await b.getByRole("combobox", { name: "Visibilidade" }).click();
      await page.getByRole("option", { name: "Público", exact: true }).click();
      await expect(b).toContainText("Só deste item");

      // a removed, b still says what it goes out as.
      await dialog.getByRole("button", { name: "Remover a.jpg" }).click();
      await expect(dialog.locator('[data-gallery-item="shot"]')).toHaveCount(1);
      await expect(b).toContainText("Só deste item");
      await expect(
        b.getByRole("button", { name: /^Público · / }),
      ).toBeVisible();
      await expect(dialog).toContainText("Para todos os itens");
      await expect(
        shared.getByRole("combobox", { name: "Visibilidade" }),
      ).toContainText("Privado");

      await dialog.getByRole("button", { name: "Publicar shot" }).click();
      await expect(b).toHaveAttribute("data-phase", "sending", {
        timeout: 30_000,
      });
      await expect
        .poll(() => page.evaluate(() => window.__gallerySent.length))
        .toBe(1);
      const [sent] = await page.evaluate(() => window.__gallerySent);
      expect(sent).toMatchObject({
        visibility: "PUBLIC",
        commentsScope: "EVERYONE",
      });
      release();
      await expect(page).toHaveURL(/\/pt-BR\/shot\/e2e-shot-2$/, {
        timeout: 20_000,
      });
    } finally {
      await destroyAccount(owner);
    }
  });
});
