import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fileReport,
  fixtureQuery,
  giveScreenshot,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";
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
 * profile's gallery block and in a moderation case. Outside its own page a
 * clip is its poster with the play mark and its length, and leads to
 * /clip/<id>; nothing plays by itself. A moderator judges the video itself,
 * so the case plays it, from the key its target carries.
 *
 * The test environment has no Blob, so every stored media address is
 * answered here: a poster, a thumbnail or a shot with a picture, a video
 * with a tiny real VP9 + Opus WebM from media-native/fixtures.
 */

/** A stored media key's path: a clip's three files, or a shot's picture. */
const MEDIA_PATH =
  /^\/(clips|screenshots)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(avif|webp|webm)$/;

const POSTER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#3a5f8f"/></svg>';

async function serveClipMedia(page: Page) {
  const video = await readFile(
    path.join(process.cwd(), "media-native/fixtures/vp9-opus.webm"),
  );
  await page.route(
    (url) => MEDIA_PATH.test(url.pathname),
    (route) =>
      route.request().url().endsWith(".webm")
        ? route.fulfill({ contentType: "video/webm", body: video })
        : route.fulfill({ contentType: "image/svg+xml", body: POSTER }),
  );
}

/**
 * A clip row as the media pipeline writes one: a poster, its thumbnail and
 * a WebM under the owner's clips/ prefix, three keys of their own.
 */
async function giveClip(
  account: TestAccount,
  options: { game: number; description: string; durationMs: number },
) {
  const key = (extension: string) =>
    `clips/${account.id}/${randomUUID()}.${extension}`;
  const [row] = await fixtureQuery<{ id: string; public_id: string }>(
    account,
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, description,
        visibility, media_kind, image_url, thumbnail_url, thumbnail_width,
        thumbnail_height, video_url, video_container, video_codec,
        audio_codec, duration_ms, video_bytes, frame_rate)
     values ($1, $2, $3, 1280, 720, $4, 'PUBLIC', 'video', $5, $6, 640, 360,
             $7, 'webm', 'vp9', 'opus', $8, 120000, 30)
     returning id, public_id`,
    [
      account.id,
      900000 + options.game,
      `e2e-game-${options.game}`,
      options.description,
      key("avif"),
      key("webp"),
      key("webm"),
      options.durationMs,
    ],
  );
  return row;
}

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
  test("the home draws a clip as its poster, the play mark and its length", async ({
    page,
  }) => {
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
    await serveClipMedia(page);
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
      grid.getByRole("link", { name: "Ver curtidas do clip" }),
    ).toHaveAttribute("href", "/pt-BR/clip/ClipHome01");
    // The home never plays a video.
    await expect(grid.locator("video")).toHaveCount(0);
  });

  test("the profile's gallery block shows a clip beside a shot", async ({
    page,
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
                createBlock("screenshots", "galleryblock"),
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
    await serveClipMedia(page);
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
    await expect(
      gallery.getByRole("link", { name: /^Abrir shot de / }),
    ).toHaveAttribute("href", /^\/pt-BR\/shot\//);
    await expect(gallery.locator("video")).toHaveCount(0);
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

    const video = view.locator("video[data-moderation-clip]");
    await expect(video).toHaveAttribute("controls", "");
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
    await expect(
      view.getByRole("button", { name: "Remover clip" }),
    ).toBeVisible();
  });
});
