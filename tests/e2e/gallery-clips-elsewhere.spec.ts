import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fileReport,
  fixtureQuery,
  giveClip,
  giveScreenshot,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";
import {
  createBlock,
  type ProfileLayout,
} from "../../src/features/profile/layout/layout-blocks";
import {
  DEFAULT_PAGE,
  DEFAULT_SECTION,
  LAYOUT_SCHEMA,
} from "../../src/features/profile/layout/profile-layout";

/**
 * A clip outside the gallery: on the home's community highlights, in the
 * community feed, in the profile's gallery block and in a moderation case.
 * Outside its own page a clip is its poster with the play mark and its
 * length, and leads to /clip/<id> (in the feed, to its viewer); nothing
 * plays by itself. Under a mouse it previews silently, as the gallery's
 * tiles do (2026-10-22): its element holds no source until it is pointed
 * at, a finger gets none at all, and a veiled clip none until its veil is
 * lifted. A moderator judges the video itself, so the case plays it, from
 * the key its target carries.
 *
 * The test environment has no Blob: clips are the rows the pipeline writes
 * (`giveClip`), and their files are answered from the fixture clips
 * (`serveClipMedia`), as in the gallery's own specs.
 */

/** The cookie banner arrives after hydration and covers the foot of the page. */
async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

test.describe("clips outside the gallery", () => {
  const accounts: TestAccount[] = [];
  const moderators = new Set<string>();

  // One at a time, the moderators last: they acted on the others.
  test.afterAll(async () => {
    const order = [
      ...accounts.filter((account) => !moderators.has(account.id)),
      ...accounts.filter((account) => moderators.has(account.id)),
    ];
    for (const account of order) await destroyAccount(account);
    accounts.length = 0;
    moderators.clear();
  });

  /**
   * The home reads the community's gallery from the browser, so its answer
   * is given here: one clip and one shot, as the activity read sends them.
   */
  async function serveHomeGallery(page: Page) {
    const owner = randomUUID();
    const entry = (extra: Record<string, unknown>) => ({
      kind: "screenshot",
      profileId: owner,
      profile: {
        username: "e2eclips",
        display_name: "E2E Clips",
        avatar_url: null,
        verified: false,
      },
      igdbId: 900001,
      gameSlug: "e2e-game-1",
      game: null,
      spoilers: false,
      sensitive: false,
      visibility: "PUBLIC",
      createdAt: new Date().toISOString(),
      likes: 0,
      likedByViewer: false,
      comments: 0,
      ...extra,
    });
    const asked = await serveClipMedia(page);
    // The shot's picture, which the clips' fixture does not answer.
    await page.route(
      /\/screenshots\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.avif$/,
      (route) =>
        route.fulfill({
          path: "tests/e2e/fixtures/clip-poster.avif",
          contentType: "image/avif",
        }),
    );
    await page.route(
      (url) =>
        url.pathname === "/api/v1/activity" &&
        url.searchParams.get("kinds") === "screenshot",
      (route) =>
        route.fulfill({
          json: {
            data: [
              entry({
                id: randomUUID(),
                publicId: "ClipHome01",
                mediaKind: "clip",
                imageUrl: `https://media.uloggd.com/clips/${owner}/${randomUUID()}.avif`,
                thumbnailUrl: `https://media.uloggd.com/clips/${owner}/${randomUUID()}.webp`,
                videoUrl: `https://media.uloggd.com/clips/${owner}/${randomUUID()}.webm`,
                durationMs: 42_000,
              }),
              entry({
                id: randomUUID(),
                publicId: "ShotHome01",
                mediaKind: "shot",
                imageUrl: `https://media.uloggd.com/screenshots/${owner}/${randomUUID()}.avif`,
                thumbnailUrl: null,
              }),
            ],
          },
        }),
    );
    return asked;
  }

  test("the home draws a clip as its poster, the play mark and its length", async ({
    page,
    isMobile,
  }) => {
    const asked = await serveHomeGallery(page);
    await page.goto("/pt-BR");
    await expect(
      page.getByRole("heading", { name: "Galeria da comunidade" }),
    ).toBeVisible({ timeout: 20_000 });
    const grid = page.locator(".home-highlight-photo-grid");
    const clip = grid.getByRole("link", { name: /^Abrir clip de / });
    await expect(clip).toHaveAttribute("href", "/pt-BR/clip/ClipHome01");
    await expect(clip.locator("svg.lucide-play")).toHaveCount(1);
    await expect(clip).toContainText("0:42");
    const shot = grid.getByRole("link", { name: /^Abrir shot de / });
    await expect(shot).toHaveAttribute("href", "/pt-BR/shot/ShotHome01");
    await expect(shot.locator("svg.lucide-play")).toHaveCount(0);
    await expect(
      grid.getByRole("link", { name: /^\d+ comentários? no clip de / }),
    ).toHaveAttribute("href", "/pt-BR/clip/ClipHome01#content-comments-title");
    // The home never plays a video by itself: the clip's preview waits,
    // with no source, for a mouse (a finger gets none), and a shot has none.
    await expect(clip.locator("video")).toHaveCount(isMobile ? 0 : 1);
    if (!isMobile) {
      const preview = clip.locator("video[data-clip-preview]");
      await expect(preview).toHaveAttribute("data-clip-preview", "idle");
      await expect(preview).toHaveAttribute("preload", "none");
      await expect(preview).not.toHaveAttribute("src", /./);
    }
    await expect(shot.locator("video")).toHaveCount(0);
    expect(asked).not.toContain("webm");
  });

  test("a clip on the home previews silently under the pointer, and stops when it leaves", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "a finger has no hover: the case above covers it");
    const asked = await serveHomeGallery(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/pt-BR");
    await dismissCookies(page);
    const clip = page
      .locator(".home-highlight-photo-grid")
      .getByRole("link", { name: /^Abrir clip de / });
    const preview = clip.locator("video[data-clip-preview]");
    await expect(preview).toHaveAttribute("preload", "none", {
      timeout: 20_000,
    });
    expect(asked).not.toContain("webm");

    await clip.hover();
    await expect(preview).toHaveAttribute("data-clip-preview", "playing", {
      timeout: 10_000,
    });
    expect(
      await preview.evaluate((video: HTMLVideoElement) => video.muted),
    ).toBe(true);
    await expect(clip.locator("[data-clip-mark]")).toHaveCSS("opacity", "0");

    await page.mouse.move(0, 0);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);
    await expect(clip.locator("[data-clip-mark]")).toHaveCSS("opacity", "1");
  });

  /**
   * A clip in the community feed (`ScreenshotLightbox`), marked as a
   * spoiler. The feed reads the home's activity from the browser, so its
   * answer is given here: that one clip. Under its veil it has no preview,
   * pointed at or not; the first press lifts the veil where it is, and only
   * then does the pointer start the preview. The second press opens the
   * viewer, which plays the clip itself, and the preview behind it stops
   * and lets its source go though the pointer has not moved.
   */
  test("a spoiler clip in the feed previews once revealed, and never behind its viewer", async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      "a finger has no hover: the home's first case covers it",
    );
    const owner = randomUUID();
    const asked = await serveClipMedia(page);
    await page.route(
      (url) =>
        url.pathname === "/api/v1/activity" && !url.searchParams.has("kinds"),
      (route) =>
        route.fulfill({
          json: {
            data: [
              {
                id: randomUUID(),
                publicId: "ClipFeed01",
                kind: "screenshot",
                mediaKind: "clip",
                profileId: owner,
                profile: {
                  username: "e2efeed",
                  display_name: "E2E Feed",
                  avatar_url: null,
                  verified: false,
                },
                igdbId: 900001,
                gameSlug: "e2e-game-1",
                game: null,
                imageUrl: `https://media.uloggd.com/clips/${owner}/${randomUUID()}.avif`,
                imageWidth: 1280,
                imageHeight: 720,
                thumbnailUrl: null,
                videoUrl: `https://media.uloggd.com/clips/${owner}/${randomUUID()}.webm`,
                durationMs: 42_000,
                spoilers: true,
                sensitive: false,
                visibility: "PUBLIC",
                createdAt: new Date().toISOString(),
                likes: 0,
                likedByViewer: false,
                comments: 0,
              },
            ],
          },
        }),
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/pt-BR");
    await dismissCookies(page);
    const frame = page
      .locator(".home-activity-section")
      .locator('button[data-context-action="image"]');
    await expect(frame).toHaveAccessibleName(
      "Revelar clip com spoiler, duração 0:42",
      { timeout: 20_000 },
    );
    await expect(frame.locator('[data-veil="spoiler"]')).toHaveCount(1);
    // Under its veil, no preview and no play mark, even under the pointer.
    await frame.hover();
    await expect(frame.locator("video")).toHaveCount(0);
    await expect(frame.locator("[data-clip-mark]")).toHaveCount(0);
    expect(asked).not.toContain("webm");

    // The first press lifts the veil where the clip is, and opens nothing.
    await frame.click();
    await expect(frame.locator("[data-veil]")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(frame).toHaveAccessibleName(
      "Assistir ao clip em tela cheia, duração 0:42",
    );
    const preview = frame.locator("video[data-clip-preview]");
    await expect(preview).toHaveAttribute("preload", "none");

    // Away from it, it holds no source; pointed at again, it plays, silent.
    await page.mouse.move(0, 0);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);
    await frame.hover();
    await expect(preview).toHaveAttribute("data-clip-preview", "playing", {
      timeout: 10_000,
    });
    expect(
      await preview.evaluate((video: HTMLVideoElement) => video.muted),
    ).toBe(true);
    await expect(frame.locator("[data-clip-mark]")).toHaveCSS("opacity", "0");

    // Opened, the viewer plays the clip; the preview behind it stops.
    await frame.click();
    const viewer = page.getByRole("dialog", { name: "Clip" });
    await expect(viewer).toBeVisible();
    await expect(
      viewer.locator(".media-lightbox-stage [data-video-player] video"),
    ).toHaveAttribute("src", /\/clips\/.+\.webm$/);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);
    // Longer than the preview's start delay (140ms): nothing starts again
    // behind the open viewer.
    await page.waitForTimeout(600);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);

    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  });

  /**
   * A profile whose layout is its identity and its gallery block, which
   * leaves spoilers out unless told `all` (and then veils them).
   */
  async function publishGalleryBlock(
    owner: TestAccount,
    spoilers: "safe" | "all" = "safe",
  ) {
    const gallery = createBlock("screenshots", "galleryblock");
    const layout: ProfileLayout = {
      schema: LAYOUT_SCHEMA,
      page: { ...DEFAULT_PAGE },
      sections: [
        {
          id: "gallerysection",
          ...DEFAULT_SECTION,
          columns: [
            {
              id: "gallerycolumn",
              span: 12,
              blocks: [
                createBlock("identity", "identityblock"),
                { ...gallery, config: { ...gallery.config, spoilers } },
              ],
            },
          ],
        },
      ],
    };
    await fixtureQuery(
      owner,
      "insert into public.profile_layouts(profile_id,draft,published,published_version,published_at) values($1,$2::jsonb,$2::jsonb,1,now())",
      [owner.id, JSON.stringify(layout)],
    );
  }

  test("the profile's gallery block shows a clip beside a shot", async ({
    page,
    isMobile,
  }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const owner = await createAccount("clipprofile");
    accounts.push(owner);
    const clip = await giveClip(owner, {
      game: 1,
      description: "Um clip do perfil",
      durationMs: 42_000,
    });
    await giveScreenshot(owner, { game: 2, description: "Um shot do perfil" });
    await publishGalleryBlock(owner);
    const asked = await serveClipMedia(page);
    await page.goto(`/pt-BR/u/${owner.username}`);
    const gallery = page.locator('[data-layout-block="screenshots"]');
    await expect(
      gallery.getByRole("heading", { name: "Galeria", exact: true }),
    ).toBeVisible();
    await expect(
      gallery.getByRole("link", { name: "Ver tudo", exact: true }),
    ).toHaveAttribute("href", `/pt-BR/gallery/${owner.username}`);
    const tile = gallery.getByRole("link", { name: /^Abrir clip de / });
    await expect(tile).toHaveAttribute("href", `/pt-BR/clip/${clip.public_id}`);
    await expect(tile.locator("svg.lucide-play")).toHaveCount(1);
    await expect(tile).toContainText("0:42");
    const shot = gallery.getByRole("link", { name: /^Abrir shot de / });
    await expect(shot).toHaveAttribute("href", /^\/pt-BR\/shot\//);
    // Nothing plays by itself: the clip's preview waits, with no source,
    // for a mouse (a finger gets none), and a shot has none.
    await expect(tile.locator("video")).toHaveCount(isMobile ? 0 : 1);
    if (!isMobile) {
      const preview = tile.locator("video[data-clip-preview]");
      await expect(preview).toHaveAttribute("data-clip-preview", "idle");
      await expect(preview).toHaveAttribute("preload", "none");
      await expect(preview).not.toHaveAttribute("src", /./);
    }
    await expect(shot.locator("video")).toHaveCount(0);
    expect(asked).not.toContain("webm");
  });

  test("a clip in the profile's gallery block previews under the pointer, a covered one never", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "a finger has no hover: the case above covers it");
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const owner = await createAccount("clipblockhover");
    accounts.push(owner);
    await giveClip(owner, { game: 1, description: "Um clip para apontar" });
    await giveClip(owner, {
      game: 2,
      description: "Um clip com spoiler",
      spoilers: true,
    });
    await publishGalleryBlock(owner, "all");
    const asked = await serveClipMedia(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(`/pt-BR/u/${owner.username}`);
    await dismissCookies(page);
    const gallery = page.locator('[data-layout-block="screenshots"]');
    const tiles = gallery.getByRole("link", { name: /^Abrir clip de / });
    await expect(tiles).toHaveCount(2, { timeout: 20_000 });
    const open = tiles.filter({ hasNot: page.locator("[data-veil]") });
    const covered = tiles.filter({ has: page.locator("[data-veil]") });
    // Under its veil a clip has no preview at all.
    await expect(covered).toHaveCount(1);
    await expect(covered.locator("video")).toHaveCount(0);
    const preview = open.locator("video[data-clip-preview]");
    await expect(preview).toHaveAttribute("preload", "none");
    expect(asked).not.toContain("webm");

    await open.hover();
    await expect(preview).toHaveAttribute("data-clip-preview", "playing", {
      timeout: 10_000,
    });
    expect(
      await preview.evaluate((video: HTMLVideoElement) => video.muted),
    ).toBe(true);
    await expect(open.locator("[data-clip-mark]")).toHaveCSS("opacity", "0");

    await page.mouse.move(0, 0);
    await expect(preview).toHaveAttribute("data-clip-preview", "idle");
    await expect(preview).not.toHaveAttribute("src", /./);
  });

  test("a reported clip plays in its case, and is taken down as a clip", async ({
    page,
    context,
  }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const offender = await createAccount("clipcase");
    accounts.push(offender);
    const reporter = await createAccount("clipreport");
    accounts.push(reporter);
    const moderator = await createAccount("clipmod");
    accounts.push(moderator);
    moderators.add(moderator.id);
    await makeStaff(moderator);
    const clip = await giveClip(offender, {
      game: 3,
      description: "Um clip denunciado",
      durationMs: 9_000,
    });
    await fileReport(reporter, offender, {
      reason: "SPAM",
      contentType: "SCREENSHOT",
      contentId: clip.id,
    });
    await signIn(context, moderator);
    await serveClipMedia(page);
    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await dismissCookies(page);
    const row = page
      .locator("[data-case-key]:visible")
      .filter({ hasText: offender.username });
    await expect(row).toContainText(/Clip de /, { timeout: 15_000 });
    await row.locator("[data-case-row]").click();
    const view = page.locator("[data-case-detail]:visible");
    await expect(view).toBeVisible({ timeout: 15_000 });

    const clipPlayer = view.locator("[data-moderation-clip]");
    const video = clipPlayer.locator("video");
    // The site's player, its large play button on the poster.
    await expect(video).not.toHaveAttribute("controls");
    await expect(
      clipPlayer.getByRole("button", { name: "Reproduzir" }),
    ).toBeVisible();
    await expect(video).toHaveAttribute("preload", "metadata");
    await expect(video).toHaveAttribute(
      "src",
      new RegExp(`/clips/${offender.id}/[0-9a-f-]{36}\\.webm$`),
    );
    await expect(video).toHaveAttribute(
      "poster",
      new RegExp(`/clips/${offender.id}/[0-9a-f-]{36}\\.avif$`),
    );
    // Never playing by itself: paused until the moderator presses play.
    expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(
      true,
    );
    await expect(view).toContainText("0:09");
    await expect(view.locator('[data-triage="open-content"]')).toHaveAttribute(
      "href",
      `/pt-BR/clip/${clip.public_id}`,
    );

    // Taken down as a clip: the case's own removal, confirmed, closes the
    // case, and the decided case says what came down.
    await view.getByRole("button", { name: "Remover clip" }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^remover$/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(row).toBeHidden({ timeout: 15_000 });
    const [stored] = await fixtureQuery<{ removed: boolean }>(
      offender,
      "select deleted_at is not null as removed from public.screenshots where profile_id = $1 and id = $2",
      [offender.id, clip.id],
    );
    expect(stored.removed).toBe(true);
    await page.goto(
      `/pt-BR/moderation?status=RESOLVED&find=${offender.username}`,
    );
    await page
      .locator("[data-case-key]:visible")
      .filter({ hasText: offender.username })
      .locator("[data-case-row]")
      .click();
    const decided = page.locator("[data-case-detail]:visible");
    await expect(decided).toContainText("Clip removido", { timeout: 15_000 });
    await expect(decided.locator("video")).toHaveCount(0);
  });

  /**
   * A covered clip is judged inside the site's sensitive cover, a disclosure
   * the moderator can close again. Closing it hid the clip and left it
   * playing, and sounding, out of sight.
   */
  test("a covered clip in its case stops when its cover is closed", async ({
    page,
    context,
  }) => {
    test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
    const offender = await createAccount("clipcover");
    accounts.push(offender);
    const reporter = await createAccount("clipcoverrep");
    accounts.push(reporter);
    const moderator = await createAccount("clipcovermod");
    accounts.push(moderator);
    moderators.add(moderator.id);
    await makeStaff(moderator);
    const clip = await giveClip(offender, {
      game: 4,
      description: "Um clip sensível denunciado",
      sensitive: true,
    });
    await fileReport(reporter, offender, {
      reason: "SPAM",
      contentType: "SCREENSHOT",
      contentId: clip.id,
    });
    await signIn(context, moderator);
    await serveClipMedia(page);
    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await dismissCookies(page);
    const row = page
      .locator("[data-case-key]:visible")
      .filter({ hasText: offender.username });
    await expect(row).toContainText(/Clip de /, { timeout: 15_000 });
    await row.locator("[data-case-row]").click();
    const view = page.locator("[data-case-detail]:visible");
    await expect(view).toBeVisible({ timeout: 15_000 });

    const cover = view.locator('details[data-cover="sensitive"]');
    const video = cover.locator("[data-moderation-clip] video");
    await expect(cover).toContainText("Conteúdo sensível");
    await expect(video).toBeHidden();
    await cover.locator("summary").click();
    await expect(video).toBeVisible();
    // Looped, so the fixture's three seconds cannot end and pause it alone.
    await video.evaluate((node: HTMLVideoElement) => {
      node.muted = true;
      node.loop = true;
      return node.play();
    });
    expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(
      false,
    );

    await cover.locator("summary").click();
    await expect(video).toBeHidden();
    await expect
      .poll(() => video.evaluate((node: HTMLVideoElement) => node.paused))
      .toBe(true);
  });
});
