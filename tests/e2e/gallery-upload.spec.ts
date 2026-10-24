import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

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

/**
 * The upload route, answering in order; a send waits for `hold` when given,
 * or `delay` milliseconds (a send that takes a while, with `paceUploads`).
 */
async function fakeUploads(
  page: Page,
  answers: {
    status: number;
    body: object;
    hold?: Promise<void>;
    delay?: number;
  }[],
) {
  let call = 0;
  await page.route(
    (url) => url.pathname === "/api/screenshots",
    async (route: Route) => {
      if (route.request().method() !== "POST") return route.continue();
      const answer = answers[Math.min(call, answers.length - 1)];
      call += 1;
      await answer.hold;
      if (answer.delay)
        await new Promise((resolve) => setTimeout(resolve, answer.delay));
      // A send called back from the tray is gone by the time it is answered.
      await route
        .fulfill({
          status: answer.status,
          contentType: "application/json",
          body: JSON.stringify(answer.body),
        })
        .catch(() => {});
    },
  );
  return () => call;
}

/**
 * Makes every upload take `ms` to send, as a slow connection would: the
 * faked route answers at once, so the page's own byte counts are replaced
 * by counts spread over that time (the request still goes, and is recorded
 * and answered as before). What the queue makes of a long send (bytes, rate,
 * time left, "Quase lá") is read from these.
 */
async function paceUploads(page: Page, ms: number) {
  await page.addInitScript((duration) => {
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (!(body instanceof FormData)) return send.call(this, body);
      let total = 0;
      for (const [, value] of body.entries())
        total += typeof value === "string" ? value.length : value.size;
      const upload = this.upload;
      const progress = upload.onprogress;
      const loaded = upload.onload;
      upload.onprogress = null;
      upload.onload = null;
      const started = Date.now();
      const timer = window.setInterval(() => {
        const share = Math.min(1, (Date.now() - started) / duration);
        progress?.call(
          this,
          new ProgressEvent("progress", {
            lengthComputable: true,
            loaded: Math.floor(total * share),
            total,
          }),
        );
        if (share < 1) return;
        window.clearInterval(timer);
        loaded?.call(this, new ProgressEvent("load"));
      }, 250);
      this.addEventListener("loadend", () => window.clearInterval(timer));
      return send.call(this, body);
    };
  }, ms);
}

/** Whether leaving the tab now would bring up the browser's question. */
function holdsTab(page: Page) {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

/** Adds pictures to the open dialog and gets past the picture check's "could not check". */
async function addShots(page: Page, dialog: Locator, names: string[]) {
  const logo = await readFile("public/logo.jpg");
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(
      names.map((name) => ({ name, mimeType: "image/jpeg", buffer: logo })),
    );
  const check = page.getByRole("dialog", { name: "Não deu para verificar" });
  await expect(check).toBeVisible({ timeout: 20_000 });
  await check.getByRole("button", { name: "Entendi" }).last().click();
  await expect(check).toBeHidden();
  await expect(dialog.locator('[data-gallery-item="shot"]')).toHaveCount(
    names.length,
  );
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

      // Each description is the rich text field (caption): it holds the
      // Markdown as typed, draws the bold over its own characters, and sends
      // the text as written, markers and all.
      const shotText = shot.getByRole("textbox", { name: "Descrição" });
      const clipText = clip.getByRole("textbox", { name: "Descrição" });
      await fillRichText(shotText, "**Um shot** do e2e");
      await fillRichText(clipText, "Um **clip** do e2e");
      await expect(shotText).toHaveText("**Um shot** do e2e");
      await expect(shotText.locator('[data-look="strong"]')).toHaveText(
        "Um shot",
      );
      await expect(clipText.locator('[data-look="strong"]')).toHaveText("clip");

      await dialog.getByRole("button", { name: "Publicar 2 itens" }).click();
      await expect(shot).toHaveAttribute("data-phase", "published", {
        timeout: 30_000,
      });
      await expect(
        shot.getByRole("link", { name: "Abrir o shot" }),
      ).toHaveAttribute("href", "/pt-BR/shot/e2e-shot-1");
      // The published card keeps its words as the page will draw them.
      await expect(shot.locator("[data-rich-text] strong")).toHaveText(
        "Um shot",
      );
      await expect(shot.locator("[data-rich-text]")).not.toContainText("**");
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
      // The batch at a glance over the cards: what went up of what goes,
      // and one bar for all of it, past the shot's half. (Closing the
      // dialog now would leave the clip going, in the tray: the specs
      // below.)
      const batch = dialog.locator("[data-gallery-progress]");
      await expect(batch).toContainText("1 de 2 publicados");
      const overall = batch.getByRole("progressbar", {
        name: "Progresso do envio",
      });
      await expect
        .poll(async () => Number(await overall.getAttribute("aria-valuenow")))
        .toBeGreaterThan(50);
      await expect(overall).toHaveAttribute("aria-valuetext", /1 de 2/);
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
      // A failure is not done: the bar keeps what the clip keeps, its
      // compression (half of its share), and going again moves it nowhere.
      await expect(overall).toHaveAttribute("aria-valuenow", "75");

      await clip.getByRole("button", { name: "Tentar de novo" }).click();
      expect(
        Number(await overall.getAttribute("aria-valuenow")),
      ).toBeGreaterThanOrEqual(75);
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
        description: "**Um shot** do e2e",
        visibility: "PUBLIC",
        commentsScope: "EVERYONE",
        spoilers: "false",
        sensitive: "false",
        image: { type: "image/webp", name: "screenshot.webp" },
      });
      expect(shotSent.video).toBeUndefined();
      for (const body of [clipSent, clipRetry]) {
        expect(body.description).toBe("Um **clip** do e2e");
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

  test("closed while sending, the batch goes on in the tray across pages and ends with its links", async ({
    page,
    context,
  }, testInfo) => {
    test.skip(
      testInfo.project.name.startsWith("mobile"),
      "walks the site through the sidebar",
    );
    const owner = await createAccount("gallerytray");
    let release = () => {};
    try {
      await signIn(context, owner);
      await record(page);
      await paceUploads(page, 8_000);
      const held = new Promise<void>((resolve) => (release = resolve));
      const calls = await fakeUploads(page, [
        // Answered a second after its bytes are all counted.
        { status: 201, body: { id: "e2e-shot-3", kind: "shot" }, delay: 9_000 },
        { status: 201, body: { id: "e2e-clip-3", kind: "clip" }, hold: held },
      ]);

      const dialog = await openComposer(page);
      await addShots(page, dialog, ["boss.jpg"]);
      await dialog.locator('input[type="file"]').setInputFiles({
        name: "run.webm",
        mimeType: "video/webm",
        buffer: await readFile(FIXTURE_CLIP),
      });
      const clip = dialog.locator('[data-gallery-item="clip"]');
      await expect(clip.locator("[data-clip-length]")).toContainText("3,0 s", {
        timeout: 20_000,
      });
      await dialog.getByRole("button", { name: "Publicar 2 itens" }).click();
      const shotCard = dialog.locator('[data-gallery-item="shot"]');
      await expect(shotCard).toHaveAttribute("data-phase", "sending", {
        timeout: 30_000,
      });
      expect(await holdsTab(page)).toBe(true);

      // Everything was handed over: closing asks nothing, and the tray
      // takes the batch.
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("dialog", { name: "Descartar as alterações?" }),
      ).toHaveCount(0);
      const tray = page.locator("[data-upload-tray]");
      await expect(tray).toBeVisible();
      // The line says how far the batch has gone, as its bar does.
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        /^Enviando 1 de 2 · \d+%$/,
      );
      await expect(
        tray.getByRole("progressbar", { name: "Progresso do envio" }),
      ).toHaveAttribute("aria-valuetext", /0 de 2 publicados/);

      // Opened: each item, the shot with its bytes and, once the estimate
      // holds, its rate and time left.
      await tray.locator("[data-upload-toggle]").click();
      await expect(tray.locator("[data-upload-toggle]")).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      await expect(tray).toContainText(
        "O envio continua enquanto você navega pelo site, mas para se a aba for fechada.",
      );
      const shotRow = tray.locator('[data-upload-item="shot"]');
      const clipRow = tray.locator('[data-upload-item="clip"]');
      await expect(shotRow).toContainText("boss.jpg");
      await expect(clipRow).toContainText("run.webm");
      await expect(shotRow).toContainText(
        /(Enviando|Quase lá) · \d+(,\d)? de \d+(,\d)? (KB|MB) · \d+%/,
      );
      await expect(shotRow.locator("[data-upload-detail]")).toContainText(
        /\/s · falta/,
        { timeout: 6_000 },
      );
      await expect(clipRow).toContainText("Na fila");

      // A page of the site, reached without a full load: the tray and the
      // queue are the same ones.
      await page.evaluate(() => {
        (window as unknown as { __sameTab: boolean }).__sameTab = true;
      });
      await page.locator('.sidebar a[href="/pt-BR/search"]').click();
      await expect(page).toHaveURL(/\/pt-BR\/search/);
      expect(
        await page.evaluate(
          () => (window as unknown as { __sameTab?: boolean }).__sameTab,
        ),
      ).toBe(true);
      await expect(tray).toBeVisible();

      // The shot goes up; the clip is compressed here, then sent.
      await expect(shotRow).toHaveAttribute("data-phase", "published", {
        timeout: 30_000,
      });
      await expect(
        shotRow.getByRole("link", { name: "Abrir o shot" }),
      ).toHaveAttribute("href", "/pt-BR/shot/e2e-shot-3");
      await expect(clipRow).toHaveAttribute("data-phase", "sending", {
        timeout: 60_000,
      });
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        /Enviando 2 de 2|Quase lá|Processando no servidor/,
      );
      // The last item, every size known: the whole batch's time left, and
      // its last stretch.
      await expect(tray.locator("[data-upload-time]")).toContainText(/falta/, {
        timeout: 6_000,
      });
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        /Quase lá|Processando no servidor/,
        { timeout: 10_000 },
      );
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        "Processando no servidor",
        { timeout: 15_000 },
      );
      expect(await holdsTab(page)).toBe(true);

      release();
      await expect(clipRow).toHaveAttribute("data-phase", "published", {
        timeout: 20_000,
      });
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        "2 itens publicados",
      );
      await expect(
        clipRow.getByRole("link", { name: "Abrir o clip" }),
      ).toHaveAttribute("href", "/pt-BR/clip/e2e-clip-3");
      await expect(
        tray.getByRole("link", { name: "Ver na galeria" }),
      ).toHaveAttribute("href", "/pt-BR/gallery?kind=shots");
      // Said once it ended, in the live region.
      await expect(
        page.getByRole("status").filter({ hasText: "Envios concluídos" }),
      ).toContainText("Envios concluídos: 2 de 2 publicados.");
      expect(await holdsTab(page)).toBe(false);
      expect(calls()).toBe(2);

      await tray.getByRole("button", { name: "Fechar" }).click();
      await expect(tray).toHaveCount(0);
    } finally {
      release();
      await destroyAccount(owner);
    }
  });

  test("from the tray: an item waiting is cancelled, one mid-send is called back, a failure is retried", async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("gallerytrayx");
    let releaseFirst = () => {};
    let releaseSecond = () => {};
    try {
      await signIn(context, owner);
      await record(page);
      // Long enough for b to be called back while its bytes still go.
      await paceUploads(page, 8_000);
      const first = new Promise<void>((resolve) => (releaseFirst = resolve));
      const second = new Promise<void>((resolve) => (releaseSecond = resolve));
      const calls = await fakeUploads(page, [
        { status: 503, body: { error: "busy" }, hold: first },
        { status: 201, body: { id: "e2e-shot-b", kind: "shot" }, hold: second },
        { status: 201, body: { id: "e2e-shot-a", kind: "shot" } },
      ]);

      const dialog = await openComposer(page);
      await addShots(page, dialog, ["a.jpg", "b.jpg", "c.jpg"]);
      await dialog.getByRole("button", { name: "Publicar 3 itens" }).click();
      await expect(
        dialog.locator('[data-gallery-item="shot"]', { hasText: "a.jpg" }),
      ).toHaveAttribute("data-phase", "sending", { timeout: 30_000 });
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      const tray = page.locator("[data-upload-tray]");
      await tray.locator("[data-upload-toggle]").click();
      const row = (name: string) =>
        tray.locator("[data-upload-item]", { hasText: name });

      // c, still waiting: it leaves the batch.
      await tray.getByRole("button", { name: "Cancelar c.jpg" }).click();
      await expect(row("c.jpg")).toHaveCount(0);
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        /^Enviando 1 de 2 · \d+%$/,
      );

      // a is refused as busy; b goes, and is called back mid-send.
      releaseFirst();
      await expect(row("a.jpg")).toHaveAttribute("data-phase", "failed");
      await expect(row("a.jpg")).toContainText(
        "Estamos processando muitas imagens agora.",
      );
      await expect(row("b.jpg")).toHaveAttribute("data-phase", "sending", {
        timeout: 30_000,
      });
      // Its request has left the browser: only then is it called back
      // mid-send (a shot cancelled while it is still being prepared never
      // went, and simply leaves the batch).
      await expect.poll(calls).toBeGreaterThanOrEqual(2);
      await tray
        .getByRole("button", { name: "Cancelar o envio de b.jpg" })
        .click();
      await expect(row("b.jpg")).toHaveAttribute("data-phase", "cancelled");
      await expect(row("b.jpg")).toContainText(
        "O servidor pode já ter recebido o shot e publicá-lo",
      );
      await expect(
        row("b.jpg").getByRole("button", { name: "Enviar de novo" }),
      ).toBeVisible();
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        "0 de 2 publicados",
      );
      await expect(tray.locator("[data-upload-time]")).toHaveCount(0);

      // a, again from the tray.
      await row("a.jpg")
        .getByRole("button", { name: "Tentar de novo" })
        .click();
      await expect(row("a.jpg")).toHaveAttribute("data-phase", "published", {
        timeout: 30_000,
      });
      await expect(
        row("a.jpg").getByRole("link", { name: "Abrir o shot" }),
      ).toHaveAttribute("href", "/pt-BR/shot/e2e-shot-a");
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        "1 de 2 publicados",
      );

      // Sent: a, b (called back), a again. c never left the page.
      expect(calls()).toBe(3);
      const sent = await page.evaluate(() => window.__gallerySent);
      expect(sent).toHaveLength(3);
      expect(
        sent.map((body) => (body.image as { size: number }).size > 0),
      ).toEqual([true, true, true]);
    } finally {
      releaseFirst();
      releaseSecond();
      await destroyAccount(owner);
    }
  });

  test("signing out with uploads going asks first; a yes cancels what has not gone and waits for what is being sent", async ({
    page,
    context,
  }, testInfo) => {
    test.skip(
      testInfo.project.name.startsWith("mobile"),
      "the account menu is the sidebar's",
    );
    const owner = await createAccount("gallerytraysw");
    let release = () => {};
    try {
      await signIn(context, owner);
      await record(page);
      await paceUploads(page, 4_000);
      const held = new Promise<void>((resolve) => (release = resolve));
      const calls = await fakeUploads(page, [
        { status: 201, body: { id: "e2e-shot-q", kind: "shot" }, hold: held },
      ]);
      // Whether the send was answered or cut off by the page leaving.
      const sends = { finished: 0, failed: 0 };
      const isSend = (url: string, method: string) =>
        method === "POST" && new URL(url).pathname === "/api/screenshots";
      page.on("requestfinished", (request) => {
        if (isSend(request.url(), request.method())) sends.finished += 1;
      });
      page.on("requestfailed", (request) => {
        if (isSend(request.url(), request.method())) sends.failed += 1;
      });

      const dialog = await openComposer(page);
      await addShots(page, dialog, ["a.jpg", "b.jpg"]);
      await dialog.getByRole("button", { name: "Publicar 2 itens" }).click();
      await expect(
        dialog.locator('[data-gallery-item="shot"]', { hasText: "a.jpg" }),
      ).toHaveAttribute("data-phase", "sending", { timeout: 30_000 });
      await page.keyboard.press("Escape");
      const tray = page.locator("[data-upload-tray]");
      await expect(tray).toBeVisible();

      // "Continuar enviando": nothing changes.
      await page.locator(".sidebar button[data-account]").click();
      await page.getByRole("menuitem", { name: "Sair da conta" }).click();
      const question = page.getByRole("dialog", { name: "Sair agora?" });
      await expect(question).toBeVisible();
      // The menu closed for it, rather than staying over it.
      await expect(page.getByRole("menu")).toHaveCount(0);
      // What happens to each: a, being sent, finishes first; b, not
      // started, is cancelled.
      await expect(question).toContainText(
        "Você tem 2 itens indo para a galeria desta conta. O shot que já está sendo enviado termina antes de você sair; se levar mais de 1 minuto, ele é cancelado. Sair cancela o item que ainda não começou a ser enviado.",
      );
      await question
        .getByRole("button", { name: "Continuar enviando" })
        .click();
      await expect(question).toBeHidden();
      await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-1/);
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        /Enviando 1 de 2|Quase lá|Processando no servidor/,
      );

      // "Cancelar e sair": b leaves the queue, and the sign-out waits for
      // a, whose request leaving the page would cut off.
      await page.locator(".sidebar button[data-account]").click();
      await page.getByRole("menuitem", { name: "Sair da conta" }).click();
      await question.getByRole("button", { name: "Cancelar e sair" }).click();
      const finishing = page.getByRole("dialog", {
        name: "Terminando o envio",
      });
      await expect(finishing).toBeVisible();
      await expect(finishing).toContainText(
        "Você sai assim que o shot terminar de ser enviado. Sair agora cancela esse envio",
      );
      await expect(finishing.locator("[data-upload-waiting]")).toContainText(
        "a.jpg",
      );
      await expect(
        finishing.getByRole("progressbar", {
          name: /Enviando|Quase lá|Processando no servidor/,
        }),
      ).toBeVisible();
      await expect(
        finishing.getByRole("button", { name: "Sair agora" }),
      ).toBeVisible();
      await expect(
        finishing.getByRole("button", { name: "Ficar nesta conta" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-1/);
      expect(sends).toEqual({ finished: 0, failed: 0 });
      // Still sending: closing the tab would still ask.
      expect(await holdsTab(page)).toBe(true);

      // a is answered, published: then the account signs out, and the
      // browser does not ask a second time on the way out.
      release();
      await expect(page).toHaveURL(/\/pt-BR\/login/, { timeout: 20_000 });
      // a went once and was answered, not cut off; b was never sent, under
      // this account or the next.
      expect(calls()).toBe(1);
      expect(sends).toEqual({ finished: 1, failed: 0 });
    } finally {
      release();
      await destroyAccount(owner);
    }
  });

  test("on a phone the tray is a bar along the bottom, inside the screen", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("gallerytrayph");
    let release = () => {};
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await signIn(context, owner);
      await record(page);
      await paceUploads(page, 4_000);
      const held = new Promise<void>((resolve) => (release = resolve));
      await fakeUploads(page, [
        { status: 201, body: { id: "e2e-shot-p", kind: "shot" }, hold: held },
      ]);
      const dialog = await openComposer(page);
      await addShots(page, dialog, ["phone.jpg"]);
      await dialog.getByRole("button", { name: "Publicar shot" }).click();
      await expect(
        dialog.locator('[data-gallery-item="shot"]'),
      ).toHaveAttribute("data-phase", "sending", { timeout: 30_000 });
      await page.keyboard.press("Escape");
      const tray = page.locator("[data-upload-tray]");
      await expect(tray).toBeVisible();

      const inside = async () => {
        const box = await tray.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 0.5);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(844 + 0.5);
        // A bar across the screen, its 12px sides: measured against the
        // page's own width, which a classic scrollbar (the desktop project
        // at this size) narrows.
        const room = await page.evaluate(() =>
          Math.min(
            document.documentElement.clientWidth,
            document.body.clientWidth,
          ),
        );
        expect(box!.width).toBeGreaterThan(room - 2 * 12 - 1);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
      };
      await inside();
      // The phone's header and its buttons are clear of it.
      const header = await page.locator(".mobile-header").boundingBox();
      const box = await tray.boundingBox();
      if (header) expect(box!.y).toBeGreaterThan(header.y + header.height);

      // The phone's menu opened over it: the tray dims under the menu's
      // veil with the page, and the account row at the menu's foot, where
      // the tray was drawn over it, is the menu's own.
      await page.locator(".mobile-menu-button").click();
      const menu = page.locator(".mobile-drawer");
      await expect(menu).toBeVisible();
      await expect(menu.locator("button[data-account]")).toBeVisible();
      // The menu slides in: read the points where it comes to rest, not
      // part of the way across (the row was still left of the screen).
      await menu.evaluate((drawer) =>
        Promise.all(
          drawer.getAnimations({ subtree: true }).map((run) => run.finished),
        ),
      );
      await expect
        .poll(() =>
          menu.evaluate((drawer) => getComputedStyle(drawer).transform),
        )
        .toBe("none");
      const hits = await page.evaluate(() => {
        const at = (x: number, y: number) => document.elementFromPoint(x, y);
        const drawer = document.querySelector(".mobile-drawer")!;
        const row = drawer
          .querySelector("button[data-account]")!
          .getBoundingClientRect();
        const bar = document
          .querySelector("[data-upload-tray]")!
          .getBoundingClientRect();
        return {
          tray: Boolean(
            at(bar.right - 8, bar.top + bar.height / 2)?.closest(
              "[data-upload-tray]",
            ),
          ),
          account: drawer.contains(at(row.left + 12, row.top + row.height / 2)),
        };
      });
      expect(hits).toEqual({ tray: false, account: true });
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();

      await tray.locator("[data-upload-toggle]").click();
      await expect(tray.locator("[data-upload-panel]")).toBeVisible();
      await inside();
      await expect(tray.locator('[data-upload-item="shot"]')).toContainText(
        "phone.jpg",
      );

      release();
      await expect(tray.locator("[data-upload-headline]")).toHaveText(
        "Shot publicado",
        { timeout: 20_000 },
      );
      await expect(
        tray.getByRole("link", { name: "Ver na galeria" }),
      ).toBeVisible();
      await inside();
    } finally {
      release();
      await destroyAccount(owner);
    }
  });
});
