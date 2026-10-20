import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveClip,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";

/**
 * The site's own video player (`components/shared/video-player`), after X's,
 * on a clip's page: the large play button on the poster, then its own
 * controls (the bar, play, the time, the volume, the speed, full screen),
 * which go while it plays and nobody moves, and come back on a move, a tap
 * or the keyboard. The clips are the fixture WebMs (`serveClipMedia`); the
 * long one runs seventy seconds, so the controls have time to go.
 */
test.describe("the video player", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  /** The cookie banner arrives after hydration and covers the foot. */
  const dismissConsent = (page: Page) =>
    page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});

  /** The clip's page as drawn, not its loading placeholder beside it. */
  const clipPage = (page: Page) =>
    page.locator(
      'main.screenshot-page[data-kind="clip"]:not([aria-busy]):visible',
    );

  const video = (player: Locator) => player.locator("video");
  const currentTime = (player: Locator) =>
    video(player).evaluate((node: HTMLVideoElement) => node.currentTime);

  /**
   * Presses the large play button once the page has hydrated: a press
   * before that lands on the server's markup and does nothing.
   */
  async function start(player: Locator, how: "click" | "tap" = "click") {
    const button = player.getByRole("button", { name: "Reproduzir" });
    await expect(async () => {
      await button[how]({ timeout: 2_000 });
      await expect(player).toHaveAttribute("data-state", "playing", {
        timeout: 1_000,
      });
    }).toPass({ timeout: 20_000 });
  }

  test("plays, pauses, seeks, mutes and changes speed from its own controls", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the pointer's controls; a finger's case is below");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = await createAccount("vplayer");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 1,
      description: "a long run",
      durationMs: 60_000,
    });
    await serveClipMedia(page, { webm: "long-70s" });

    await page.goto(`/pt-BR/clip/${clip.public_id}`);
    await dismissConsent(page);
    const player = clipPage(page).locator("[data-video-player]");
    await expect(player).toBeVisible({ timeout: 30_000 });
    await expect(player).toHaveAttribute(
      "aria-label",
      "Player de vídeo: a long run",
    );
    // On its poster: the large button alone, and nothing playing.
    const controls = player.locator("[data-video-controls]");
    await expect(controls).toBeHidden();
    await expect(video(player)).not.toHaveAttribute("controls");
    expect(
      await video(player).evaluate((node: HTMLVideoElement) => node.paused),
    ).toBe(true);

    await start(player);
    // The button goes once it plays; the keyboard stays with the player.
    await expect(player).toBeFocused();
    await expect(controls).toBeVisible();

    // Space and K pause and play it, as its own button does.
    await page.keyboard.press("Space");
    await expect(player).toHaveAttribute("data-state", "paused");
    await page.keyboard.press("k");
    await expect(player).toHaveAttribute("data-state", "playing");
    await controls.getByRole("button", { name: "Pausar" }).click();
    await expect(player).toHaveAttribute("data-state", "paused");

    // The bar: the time under the pointer, and a click goes there.
    const bar = player.getByRole("slider", { name: "Progresso do vídeo" });
    await expect(bar).toHaveAttribute("aria-valuemax", "70");
    const box = (await bar.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(player.locator("[data-video-bubble]")).toHaveText(/^0:3[45]$/);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => currentTime(player)).toBeGreaterThan(33);
    expect(await currentTime(player)).toBeLessThan(37);
    await expect(bar).toHaveAttribute("aria-valuetext", /^0:3[4-6] de 1:10$/);

    // By the keyboard, from the frame: Tab reaches the bar, which takes
    // Home, the arrows and the numbers.
    await player.focus();
    await page.keyboard.press("Tab");
    await expect(bar).toBeFocused();
    await page.keyboard.press("Home");
    await expect.poll(() => currentTime(player)).toBeLessThan(0.5);
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => currentTime(player)).toBeCloseTo(5, 0);
    await page.keyboard.press("5");
    await expect.poll(() => currentTime(player)).toBeCloseTo(35, 0);

    // Playing with a control in the keyboard's hands, the controls stay,
    // wherever the pointer is.
    await page.keyboard.press("k");
    await expect(player).toHaveAttribute("data-state", "playing");
    await page.mouse.move(4, 4);
    await page.waitForTimeout(3_500);
    await expect(player).toHaveAttribute("data-controls", "shown");
    // With the frame focused they go after their 2.5s...
    await player.focus();
    await expect(player).toHaveAttribute("data-controls", "hidden", {
      timeout: 6_000,
    });
    await expect(controls).toHaveCSS("opacity", "0");
    // ...and come back as soon as the pointer moves over it.
    const frame = (await player.boundingBox())!;
    await page.mouse.move(
      frame.x + frame.width / 2,
      frame.y + frame.height / 3,
    );
    await expect(player).toHaveAttribute("data-controls", "shown");
    await expect(controls).toHaveCSS("opacity", "1");
    await page.keyboard.press("k");
    await expect(player).toHaveAttribute("data-state", "paused");

    // Muted, and remembered for the next clip.
    await controls.getByRole("button", { name: "Silenciar" }).click();
    await expect
      .poll(() =>
        video(player).evaluate((node: HTMLVideoElement) => node.muted),
      )
      .toBe(true);
    await expect(
      controls.getByRole("button", { name: "Ativar som" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("uloggd:video-volume")),
    ).toContain('"muted":true');

    // The speed, from the settings menu.
    await controls.getByRole("button", { name: "Configurações" }).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("menuitemradio", { name: "Normal" }),
    ).toHaveAttribute("aria-checked", "true");
    await menu.getByRole("menuitemradio", { name: "1,5x" }).click();
    await expect(menu).toBeHidden();
    await expect
      .poll(() =>
        video(player).evaluate((node: HTMLVideoElement) => node.playbackRate),
      )
      .toBe(1.5);

    await page.reload();
    const again = clipPage(page).locator("[data-video-player] video");
    await expect
      .poll(() => again.evaluate((node: HTMLVideoElement) => node.muted), {
        timeout: 30_000,
      })
      .toBe(true);
  });

  test("a clip without sound says so where the volume would be", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "the words show where the player has room for them");
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const owner = await createAccount("vsilent");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 2,
      description: "no sound here",
      silent: true,
    });
    await serveClipMedia(page, { webm: "vp9-silent" });

    await page.goto(`/pt-BR/clip/${clip.public_id}`);
    await dismissConsent(page);
    const player = clipPage(page).locator("[data-video-player]");
    await expect(player).toBeVisible({ timeout: 30_000 });
    await start(player);
    const controls = player.locator("[data-video-controls]");
    const silent = controls.getByRole("button", { name: "Sem áudio" });
    await expect(silent).toBeVisible();
    await expect(silent).toHaveAttribute("aria-disabled", "true");
    await expect(silent).toContainText("Sem áudio");
    await expect(
      controls.getByRole("button", { name: "Silenciar" }),
    ).toHaveCount(0);
  });

  test("a finger: a tap shows the controls and a double tap moves 5s", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a finger's case");
    test.setTimeout(120_000);
    const owner = await createAccount("vtouch");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 3,
      description: "under a finger",
      durationMs: 60_000,
    });
    await serveClipMedia(page, { webm: "long-70s" });

    await page.goto(`/pt-BR/clip/${clip.public_id}`);
    await dismissConsent(page);
    const player = clipPage(page).locator("[data-video-player]");
    await expect(player).toBeVisible({ timeout: 30_000 });
    const big = (await player
      .getByRole("button", { name: "Reproduzir" })
      .boundingBox())!;
    expect(big.width).toBeGreaterThanOrEqual(44);
    await start(player, "tap");

    // Playing and untouched, the controls go by themselves...
    await expect(player).toHaveAttribute("data-controls", "hidden", {
      timeout: 6_000,
    });
    // ...and a tap on the picture brings them back.
    const frame = (await player.boundingBox())!;
    await page.touchscreen.tap(
      frame.x + frame.width / 2,
      frame.y + frame.height / 3,
    );
    await expect(player).toHaveAttribute("data-controls", "shown");

    // Under a finger the play button and the bar are 44px targets.
    const controls = player.locator("[data-video-controls]");
    const pause = (await controls
      .getByRole("button", { name: "Pausar" })
      .boundingBox())!;
    expect(pause.width).toBeGreaterThanOrEqual(44);
    expect(pause.height).toBeGreaterThanOrEqual(44);
    const bar = (await player
      .getByRole("slider", { name: "Progresso do vídeo" })
      .boundingBox())!;
    expect(bar.height).toBeGreaterThanOrEqual(44);
    // A finger has no slider for the volume: the mute button alone.
    await expect(controls.getByRole("slider", { name: "Volume" })).toBeHidden();

    // Two taps on the right third: 5s on, and the mark says so.
    const before = await currentTime(player);
    const x = frame.x + frame.width * 0.85;
    const y = frame.y + frame.height / 3;
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect(
      player.locator('[data-video-seek-hint="forward"]'),
    ).toBeVisible();
    expect(await currentTime(player)).toBeGreaterThan(before + 4);
  });
});
