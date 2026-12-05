import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveLibrary,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { removeFixtureMedia } from "./fixtures/media";
import { mediaStorageKey } from "@/features/media/media-url";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";

/**
 * Profile Studio from the owner's side, on a desktop and on a phone: the
 * editor opens on the real profile, edits autosave as a draft that visitors
 * do not see, Publish makes it theirs, and a second editor saving in between
 * is caught instead of overwritten.
 *
 * Every account is made by the test that uses it and destroyed in its
 * finally, so a failure halfway leaves nothing behind.
 */

const OWN = "/api/v1/profile/layout";

type OwnState = {
  draft: ProfileLayout;
  published: ProfileLayout | null;
  version: number;
};

async function ownState(request: APIRequestContext): Promise<OwnState> {
  const response = await request.get(OWN);
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

async function visibleLayout(request: APIRequestContext, username: string) {
  const response = await request.get(`/api/v1/profiles/${username}/layout`);
  expect(response.status()).toBe(200);
  return (await response.json()).data as {
    layout: ProfileLayout;
    customized: boolean;
  };
}

/** Every block of a layout, section by section, column by column. */
function blocksOf(layout: ProfileLayout) {
  return layout.sections.flatMap((section) =>
    section.columns.flatMap((column) => column.blocks),
  );
}

/** A section's column spans. */
function spansOf(section: ProfileLayout["sections"][number]) {
  return section.columns.map((column) => column.span);
}

async function openStudio(page: Page) {
  await page.goto("/pt-BR/studio");
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  await expect(page.locator("[data-studio]")).toBeVisible();
}

/**
 * The publish button on screen. Right after a reload the streamed page
 * also sits for a moment in React's hidden holding element, a second copy
 * nobody can see or press.
 */
function publishButton(page: Page) {
  return page.locator("[data-studio-publish]:visible");
}

async function waitSaved(page: Page) {
  await expect(page.locator('[data-save-state="saved"]:visible')).toBeVisible({
    timeout: 20_000,
  });
}

/** Ids of the canvas's blocks in reading order. */
async function canvasOrder(page: Page) {
  return page
    .locator("[data-studio] section[aria-label] [data-block-id]")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node as HTMLElement).dataset.blockId!),
    );
}

type Box = { x: number; y: number; width: number; height: number };

/**
 * Drags `grip` onto a point of `target`, as a person does: the canvas
 * scrolls by itself while the pointer is near its top or bottom edge, so the
 * pointer follows the target until it stops moving, then lets go.
 */
async function dragOnto(
  page: Page,
  grip: Locator,
  target: Locator,
  aim: (box: Box) => { x: number; y: number },
) {
  await grip.scrollIntoViewIfNeeded();
  const from = (await grip.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  let point = aim((await target.boundingBox())!);
  await page.mouse.move(point.x, point.y, { steps: 12 });
  for (let tries = 0; tries < 40; tries += 1) {
    await page.waitForTimeout(150);
    const next = aim((await target.boundingBox())!);
    if (Math.abs(next.y - point.y) < 1 && Math.abs(next.x - point.x) < 1) break;
    point = next;
    await page.mouse.move(point.x, point.y, { steps: 2 });
  }
  await page.mouse.up();
}

/**
 * Serious and critical axe findings on the page as it stands, with the same
 * tags and threshold as accessibility.spec.ts, named in the failure.
 */
async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations
    .filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical",
    )
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}, ${violation.nodes.length}x): ${violation.help}
    ${violation.nodes[0]?.target.join(" ")}`,
    );
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * The people the text's `@` list offers, answered here, so the list does
 * not depend on who is in the test database.
 */
async function answerPeople(page: Page) {
  await page.route(/\/api\/people\/suggest\?/, (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "00000000-0000-4000-8000-00000000a001",
            username: "ana",
            displayName: "Ana Lima",
            avatarUrl: null,
            verified: false,
          },
        ],
      },
    }),
  );
}

/**
 * A source editor's lines exactly as written, one per line of the stored
 * text: `toHaveText` would fold an empty line away.
 */
const linesOf = (text: Locator) =>
  text.locator("[data-line]").allTextContents();

test.describe("profile studio", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(180_000);

  test("compose, autosave, publish and catch a conflict on a desktop", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studiodesk");
      await giveLibrary(owner, [
        { game: 1, status: "PLAYING" },
        { game: 2, status: "COMPLETED", daysAgo: 2 },
      ]);
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);

      // The real profile, in the default arrangement.
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(
        canvas.getByRole("group", { name: /^Cabeçalho do perfil, bloco 1/ }),
      ).toBeVisible();
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      expect(await canvasOrder(page)).toEqual([
        "identity",
        "shortcuts",
        "showcase",
        "recentgames",
        "badges",
        "activity",
        "recentlists",
        "comments",
      ]);

      // Add a heading from the palette: it lands at the end and is selected.
      await page.locator('[data-insert-type="heading"]').click();
      const properties = page.getByRole("complementary", {
        name: "Propriedades",
      });
      const text = properties.getByLabel("Texto", { exact: true });
      await expect(text).toBeVisible();
      await text.fill("Meu canto");
      const heading = canvas.getByRole("group", { name: /^Meu canto, bloco/ });
      await expect(heading).toBeVisible();
      // Escape in a field gives the focus back to the block, still selected,
      // rather than dropping it at the top of the page.
      await page.keyboard.press("Escape");
      await expect(heading).toBeFocused();
      await expect(heading).toHaveAttribute("aria-current", "true");
      // Drawn by the public page's own view, inert while editing.
      await expect(
        heading.locator("[inert]").getByText("Meu canto"),
      ).toBeVisible();
      // A block with nothing to show yet explains itself to the owner.
      await expect(
        canvas.locator('[data-block-id="showcase"] [data-studio-empty]'),
      ).toBeVisible();
      const headingId = (await heading.getAttribute("data-block-id"))!;
      expect((await canvasOrder(page)).at(-1)).toBe(headingId);

      // Drag it by its handle above the showcase.
      const grip = heading.getByRole("button", { name: "Arrastar Meu canto" });
      const target = canvas.locator('[data-block-id="showcase"]');
      await dragOnto(page, grip, target, (to) => ({
        x: to.x + to.width / 2,
        y: to.y + 6,
      }));
      await expect
        .poll(async () => (await canvasOrder(page)).slice(2, 4))
        .toEqual([headingId, "showcase"]);

      // A dropped drag outside every column changes nothing.
      const before = await canvasOrder(page);
      const again = (await grip.boundingBox())!;
      await page.mouse.move(again.x + 5, again.y + 5);
      await page.mouse.down();
      await page.mouse.move(again.x + 40, again.y + 40, { steps: 4 });
      await page.keyboard.press("Escape");
      await page.mouse.up();
      expect(await canvasOrder(page)).toEqual(before);

      // Two columns in the second section, then a narrower first column by
      // keyboard on the divider. The heading now opens that section, and
      // while it is selected its bar holds the section's top edge, so the
      // section's tab steps aside until the selection is let go.
      const tab = canvas.getByRole("button", { name: "Seção 2" });
      await expect(tab).toHaveCount(0);
      await page.keyboard.press("Escape");
      await tab.click();
      await properties
        .getByRole("button", { name: "2 colunas, 6 + 6" })
        .click();
      const divider = canvas.getByRole("separator", {
        name: "Largura das colunas 1 e 2",
      });
      await expect(divider).toHaveAttribute("aria-valuenow", "6");
      await divider.focus();
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await expect(divider).toHaveAttribute("aria-valuenow", "4");

      // Dragged into the new, empty second column: it lands there and stays
      // selected (the click that ends the drag is the drag's own).
      const second = canvas
        .locator('[data-section-id="mainsection"] [data-drop-column]')
        .nth(1);
      await heading.scrollIntoViewIfNeeded();
      await heading.click();
      await dragOnto(page, grip, second, (empty) => ({
        x: empty.x + empty.width / 2,
        y: empty.y + Math.min(empty.height / 2, 40),
      }));
      await expect(
        second.locator(`[data-block-id="${headingId}"]`),
      ).toHaveCount(1);
      await expect(heading).toHaveAttribute("aria-current", "true");

      // Hidden on phones.
      await heading.click();
      const phone = properties.getByRole("switch", { name: "Celular" });
      await phone.click();
      await expect(phone).toHaveAttribute("aria-checked", "false");

      // Add and remove a divider, then undo and redo the removal.
      await page.locator('[data-insert-type="divider"]').click();
      const rule = canvas.getByRole("group", { name: /^Divisor, bloco/ });
      await expect(rule).toBeVisible();
      await rule.getByRole("button", { name: "Remover" }).click();
      await expect(rule).toHaveCount(0);
      await page.keyboard.press("Control+z");
      await expect(rule).toHaveCount(1);
      await page.keyboard.press("Control+Shift+z");
      await expect(rule).toHaveCount(0);

      // Saved as a draft: the owner's copy changed, the visitors' did not.
      await waitSaved(page);
      const draft = await ownState(context.request);
      expect(draft.version).toBeGreaterThan(0);
      const saved = blocksOf(draft.draft).find((one) => one.id === headingId);
      expect(saved?.config).toMatchObject({ text: "Meu canto" });
      expect(saved?.visibility.mobile).toBe(false);
      expect(spansOf(draft.draft.sections[1])).toEqual([4, 8]);
      expect(blocksOf(draft.draft).some((one) => one.type === "divider")).toBe(
        false,
      );
      expect(
        (await visibleLayout(context.request, owner.username)).customized,
      ).toBe(false);

      // The owner's links out of the editor are not on its canvas.
      await expect(canvas.locator('a[href$="/studio"]')).toHaveCount(0);
      await expect(
        canvas.locator('a[href*="/settings?tab=profile"]'),
      ).toHaveCount(0);

      // Preview: no editing chrome at all.
      await page.getByRole("button", { name: "Pré-visualizar" }).click();
      const studio = page.locator("[data-studio]");
      await expect(studio.getByRole("complementary")).toHaveCount(0);
      await expect(
        canvas.getByRole("button", { name: /^Arrastar/ }),
      ).toHaveCount(0);
      await expect(canvas.getByRole("separator")).toHaveCount(0);
      // Visitors never see an empty block: the preview leaves it out.
      await expect(canvas.locator('[data-block-id="showcase"]')).toHaveCount(0);
      await expect(canvas.locator("[data-studio-empty]")).toHaveCount(0);
      await expect(canvas.getByText("Meu canto")).toBeVisible();
      // As a visitor sees it, and nothing in it can be used: a link would
      // leave the editor.
      await expect(canvas.locator('a[href$="/studio"]')).toHaveCount(0);
      await expect(
        canvas.locator('[data-block-id="identity"] button', {
          hasText: "Seguir",
        }),
      ).toHaveCount(1);
      await expect(
        canvas.locator('[data-block-id="identity"] > [inert]'),
      ).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(studio.getByRole("complementary")).toHaveCount(2);

      // Reloading brings the draft back.
      await page.reload();
      await expect(
        canvas.getByRole("group", { name: /^Meu canto, bloco/ }),
      ).toBeVisible();

      // Publish: the visitors' copy is now the draft.
      await publishButton(page).click();
      await expect(publishButton(page)).toHaveText("Publicado", {
        timeout: 20_000,
      });
      const visible = await visibleLayout(context.request, owner.username);
      expect(visible.customized).toBe(true);
      expect(blocksOf(visible.layout).map((one) => one.id)).toContain(
        headingId,
      );

      const visitor = await browser.newContext({
        ...testInfo.project.use,
        viewport: { width: 1440, height: 900 },
      });
      try {
        const profile = await visitor.newPage();
        await profile.goto(`/pt-BR/u/${owner.username}`);
        // Streaming first parks the page in a hidden holder, where the heading
        // exists but cannot show: the visible copy is the one that counts.
        await expect(
          profile.getByText("Meu canto").filter({ visible: true }),
        ).toBeVisible();
        await expect(profile.locator("[data-studio]")).toHaveCount(0);
        // The editor's column dividers; the site's sidebar has a separator
        // of its own (its width), which is not the profile's.
        await expect(
          profile.getByRole("separator", { name: /^Largura das colunas/ }),
        ).toHaveCount(0);
        await expect(
          profile.getByRole("button", { name: /^Arrastar/ }),
        ).toHaveCount(0);
      } finally {
        await visitor.close();
      }

      // A second editor saves in between: this one is told, not overwritten.
      const other = await context.newPage();
      await openStudio(other);
      await other.locator('[data-insert-type="spacer"]').click();
      await waitSaved(other);
      await other.close();

      await page.locator('[data-insert-type="spacer"]').click();
      await expect(page.locator("[data-studio-conflict]")).toBeVisible({
        timeout: 20_000,
      });
      await page.getByRole("button", { name: "Recarregar" }).click();
      await expect(page.locator("[data-studio-conflict]")).toHaveCount(0);
      await waitSaved(page);

      // No page scrolls sideways at any width.
      for (const width of [360, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 860 });
        await page.waitForTimeout(150);
        await noSidewaysScroll(page);
      }
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  test("an image from the palette's library: an image block, published, drawn for visitors", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    let owner: TestAccount | null = null;
    let stored: string | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studioimage");
      const shot = await giveScreenshot(owner, {
        game: 1,
        description: "Um pôr do sol",
      });
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      const palette = page.locator('[data-studio-panel="insert"]');

      // A side panel is as wide as the owner makes it, by keyboard too.
      const before = (await palette.boundingBox())!.width;
      await page.locator('[data-panel-handle="insert"]').focus();
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(async () => (await palette.boundingBox())!.width)
        .toBeGreaterThan(before);

      // The palette has two tabs, and the section menu offers only columns:
      // the canvas sections are gone.
      await expect(
        palette.getByRole("button", { name: "Canvas", exact: true }),
      ).toHaveCount(0);
      await canvas.locator("[data-add-section]").click();
      await expect(page.getByRole("menuitem")).toHaveCount(8);
      await page.keyboard.press("Escape");

      // An image from the palette: uploaded when the image host is
      // configured (and taken down again at the end), else a screenshot.
      // Either way it becomes an image block where a click on the palette
      // puts one, selected.
      await palette
        .getByRole("button", { name: "Imagens", exact: true })
        .click();
      let source: { kind: string; id?: string };
      if (process.env.SQUARE_BLOB_ACCESS_KEY_ID) {
        const { default: sharp } = await import("sharp");
        const png = await sharp({
          create: {
            width: 320,
            height: 180,
            channels: 3,
            background: { r: 30, g: 100, b: 175 },
          },
        })
          .png()
          .toBuffer();
        await palette.locator('input[type="file"]').setInputFiles({
          name: "poster.png",
          mimeType: "image/png",
          buffer: png,
        });
        const upload = palette.locator("[data-studio-uploads] [data-media-id]");
        await expect(upload).toHaveCount(1, { timeout: 60_000 });
        const listed = await (await context.request.get(`${OWN}/media`)).json();
        stored = mediaStorageKey(listed.data[0].url);
        source = { kind: "media", id: listed.data[0].id };
        await upload.click();
      } else {
        await palette
          .locator(`[data-screenshot-id="${shot.public_id}"]`)
          .click();
        source = { kind: "screenshot", id: shot.public_id };
      }
      const placed = canvas.locator('[data-layout-block="image"]');
      await expect(placed).toHaveCount(1);
      await waitSaved(page);
      const saved = blocksOf((await ownState(context.request)).draft).filter(
        (one) => one.type === "image",
      );
      expect(saved).toHaveLength(1);
      if (saved[0].type === "image")
        expect(saved[0].config.source).toEqual(source);

      // Published: a visitor gets the picture, and no page scrolls sideways.
      await publishButton(page).click();
      await expect(publishButton(page)).toHaveText("Publicado", {
        timeout: 20_000,
      });
      const visitor = await browser.newContext({
        ...testInfo.project.use,
        viewport: { width: 1440, height: 900 },
      });
      try {
        const profile = await visitor.newPage();
        await profile.goto(`/pt-BR/u/${owner.username}`);
        const drawn = profile.locator('[data-layout-block="image"]:visible');
        await expect(drawn).toHaveCount(1);
        await expect(drawn.locator("img")).toBeVisible();
        await noSidewaysScroll(profile);
        await profile.setViewportSize({ width: 390, height: 844 });
        await expect(drawn.locator("img")).toBeVisible();
        await noSidewaysScroll(profile);
      } finally {
        await visitor.close();
      }
    } finally {
      await context.close();
      if (owner) {
        await removeFixtureMedia(stored, owner.id);
        await destroyAccount(owner);
      }
    }
  });

  test("the editor has no serious accessibility failures", async ({
    browser,
  }, testInfo) => {
    let owner: TestAccount | null = null;
    // Motion off, as in accessibility.spec.ts: axe reads colours mid-fade
    // otherwise.
    const context = await browser.newContext({
      ...testInfo.project.use,
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studioaxe");
      await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      expect(await seriousViolations(page)).toEqual([]);

      // With a block selected: its bar, its properties and the layers.
      const shortcuts = canvas.getByRole("group", { name: /^Atalhos, bloco/ });
      await shortcuts.click();
      await expect(shortcuts).toHaveAttribute("aria-current", "true");
      expect(await seriousViolations(page)).toEqual([]);
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  test("every operation without dragging on a phone", async ({
    browser,
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile"));
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studiophone");
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);
      await noSidewaysScroll(page);

      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(
        canvas.getByRole("group", { name: /^Cabeçalho do perfil, bloco 1/ }),
      ).toBeVisible();
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      const tools = page.getByRole("navigation", { name: "Ferramentas" });

      // Add from the sheet.
      await tools.getByRole("button", { name: "Adicionar" }).click();
      const addSheet = page.getByRole("dialog", { name: "Adicionar bloco" });
      await addSheet.locator('[data-insert-type="heading"]').click();
      await expect(addSheet).toHaveCount(0);

      // Configure it in the properties sheet.
      await tools.getByRole("button", { name: "Propriedades" }).click();
      const sheet = page.getByRole("dialog", { name: "Propriedades" });
      await sheet.getByLabel("Texto", { exact: true }).fill("No bolso");
      await sheet.getByRole("switch", { name: "Celular" }).click();
      await sheet.getByRole("button", { name: "Fechar" }).click();
      const heading = canvas.getByRole("group", { name: /^No bolso, bloco/ });
      await expect(heading).toBeVisible();
      const headingId = (await heading.getAttribute("data-block-id"))!;

      // Up twice with the block's own buttons.
      const end = await canvasOrder(page);
      expect(end.at(-1)).toBe(headingId);
      await heading.getByRole("button", { name: "Mover para cima" }).click();
      await heading.getByRole("button", { name: "Mover para cima" }).click();
      await expect
        .poll(async () => (await canvasOrder(page)).at(-3))
        .toBe(headingId);

      // Move to another section from the list.
      await heading.getByRole("button", { name: "Mover para…" }).click();
      await page.getByRole("menuitem", { name: "Seção 1" }).click();
      await expect
        .poll(async () => (await canvasOrder(page)).indexOf(headingId))
        .toBe(2);

      // Two columns and a wider first column, by stepper.
      await canvas.getByRole("button", { name: "Seção 2" }).click();
      await tools.getByRole("button", { name: "Propriedades" }).click();
      await sheet.getByRole("button", { name: "2 colunas, 6 + 6" }).click();
      await sheet
        .getByRole("group", { name: "Coluna 1 | coluna 2" })
        .getByRole("button", { name: "Aumentar" })
        .click();
      await expect(
        sheet.getByRole("group", { name: "Coluna 1 | coluna 2" }),
      ).toContainText("7 / 5");
      await sheet.getByRole("button", { name: "Fechar" }).click();

      // Remove, undo, redo from the bottom toolbar.
      await heading.click();
      await heading.getByRole("button", { name: "Remover" }).click();
      // It holds words the owner wrote, so it asks first.
      await page
        .getByRole("dialog", { name: "Remover No bolso?" })
        .getByRole("button", { name: "Remover" })
        .click();
      await expect(heading).toHaveCount(0);
      await tools.getByRole("button", { name: "Desfazer" }).click();
      await expect(heading).toHaveCount(1);
      await tools.getByRole("button", { name: "Refazer" }).click();
      await expect(heading).toHaveCount(0);
      await tools.getByRole("button", { name: "Desfazer" }).click();
      await expect(heading).toHaveCount(1);

      await waitSaved(page);
      const draft = await ownState(context.request);
      const saved = blocksOf(draft.draft).find((one) => one.id === headingId);
      expect(saved?.config).toMatchObject({ text: "No bolso" });
      expect(saved?.visibility.mobile).toBe(false);
      expect(spansOf(draft.draft.sections[1])).toEqual([7, 5]);
      expect(
        (await visibleLayout(context.request, owner.username)).customized,
      ).toBe(false);

      // Preview on a phone leaves out what is hidden on phones.
      await tools.getByRole("button", { name: "Prévia" }).click();
      await expect(canvas.getByText("No bolso")).toHaveCount(0);
      await expect(
        canvas.getByRole("button", { name: /^Arrastar/ }),
      ).toHaveCount(0);
      await tools.getByRole("button", { name: "Prévia" }).click();

      await publishButton(page).click();
      await expect(publishButton(page)).toHaveText("Publicado", {
        timeout: 20_000,
      });
      expect(
        (await visibleLayout(context.request, owner.username)).customized,
      ).toBe(true);
      await noSidewaysScroll(page);

      await page.reload();
      await expect(
        canvas.getByRole("group", { name: /^No bolso, bloco/ }),
      ).toBeVisible();
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  test("full screen, and leaving saves first or asks", async ({
    browser,
  }, testInfo) => {
    const phone = testInfo.project.name.startsWith("mobile");
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      ...(phone ? {} : { viewport: { width: 1440, height: 900 } }),
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studioexit");
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });

      // Only the editor: none of the site's shell, and the page itself
      // never scrolls.
      await expect(page.locator(".platform-shell")).toHaveCount(0);
      await expect(page.locator(".content-header")).toHaveCount(0);
      await expect(page.locator(".mobile-header")).toHaveCount(0);
      await expect(page.locator(".platform-footer")).toHaveCount(0);
      await expect(page.locator(".quick-create-mobile")).toHaveCount(0);
      const room = await page.evaluate(() => ({
        scroll: document.documentElement.scrollHeight,
        view: window.innerHeight,
      }));
      expect(room.scroll).toBeLessThanOrEqual(room.view);
      const exit = page.getByRole("button", { name: "Sair do editor" });
      await expect(exit).toBeVisible();

      /** A heading from the palette, from the sheet on a phone. */
      const addHeading = async () => {
        if (phone)
          await page
            .getByRole("navigation", { name: "Ferramentas" })
            .getByRole("button", { name: "Adicionar" })
            .click();
        await page.locator('[data-insert-type="heading"]:visible').click();
      };
      const headings = async () =>
        blocksOf((await ownState(context.request)).draft).filter(
          (one) => one.type === "heading",
        ).length;

      // A save that cannot go through: leaving asks, and staying stays.
      await page.route("**/api/v1/profile/layout", (route) =>
        route.request().method() === "PUT"
          ? route.abort("internetdisconnected")
          : route.continue(),
      );
      await addHeading();
      await exit.click();
      const ask = page.getByRole("dialog", { name: "Sair sem salvar?" });
      await expect(ask).toBeVisible({ timeout: 20_000 });
      await expect(ask).toContainText("não foram salvas");
      await ask.getByRole("button", { name: "Continuar editando" }).click();
      await expect(ask).toHaveCount(0);
      await expect(page).toHaveURL(/\/pt-BR\/studio$/);
      expect(await headings()).toBe(0);

      // Back online: the edit waiting is sent as the editor closes. It is a
      // draft the profile does not show yet, so leaving asks whether to
      // publish it first; leaving with the draft goes, and the site's shell
      // is back on the profile.
      await page.unroute("**/api/v1/profile/layout");
      await exit.click();
      const draftAsk = page.getByRole("dialog", {
        name: "Publicar antes de sair?",
      });
      await expect(draftAsk).toBeVisible({ timeout: 20_000 });
      await expect(ask).toHaveCount(0);
      await draftAsk
        .getByRole("button", { name: "Continuar editando" })
        .click();
      await expect(draftAsk).toHaveCount(0);
      await expect(page).toHaveURL(/\/pt-BR\/studio$/);
      await exit.click();
      await draftAsk.getByRole("button", { name: "Sair com rascunho" }).click();
      await expect(page).toHaveURL(new RegExp(`/pt-BR/u/${owner.username}$`), {
        timeout: 20_000,
      });
      await expect(ask).toHaveCount(0);
      await expect(page.locator(".platform-shell")).toBeVisible();
      // The site's header: the bar with search on a computer, its own on a
      // phone.
      await expect(
        page.locator(phone ? ".mobile-header" : ".content-header"),
      ).toBeVisible();
      expect(await headings()).toBe(1);

      // Leaving anyway: the edit that could not be saved stays behind.
      await openStudio(page);
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      await page.route("**/api/v1/profile/layout", (route) =>
        route.request().method() === "PUT"
          ? route.abort("internetdisconnected")
          : route.continue(),
      );
      await addHeading();
      await page.getByRole("button", { name: "Sair do editor" }).click();
      await ask.getByRole("button", { name: "Sair mesmo assim" }).click();
      await expect(page).toHaveURL(new RegExp(`/pt-BR/u/${owner.username}$`), {
        timeout: 20_000,
      });
      await expect(page.locator(".platform-shell")).toBeVisible();
      await page.unrouteAll({ behavior: "ignoreErrors" });
      expect(await headings()).toBe(1);

      // And in again from the profile: the shell goes as the editor opens.
      await page.getByRole("link", { name: "Personalizar" }).first().click();
      await expect(page).toHaveURL(/\/pt-BR\/studio$/);
      await expect(page.locator("[data-studio]")).toBeVisible();
      await expect(page.locator(".platform-shell")).toHaveCount(0);

      // Publish and leave: what visitors see is the draft by the time the
      // profile opens.
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      expect(
        (await visibleLayout(context.request, owner.username)).customized,
      ).toBe(false);
      await page.getByRole("button", { name: "Sair do editor" }).click();
      await draftAsk.getByRole("button", { name: "Publicar e sair" }).click();
      await expect(page).toHaveURL(new RegExp(`/pt-BR/u/${owner.username}$`), {
        timeout: 20_000,
      });
      expect(
        (await visibleLayout(context.request, owner.username)).customized,
      ).toBe(true);
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  test("templates, section copies, the palette's search, folding panels and zoom", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studiotools");
      await signIn(context, owner);
      const page = await context.newPage();
      await openStudio(page);
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      const sections = canvas.locator("[data-section-id]");
      const properties = page.getByRole("complementary", {
        name: "Propriedades",
      });
      const notice = page.locator("[data-studio-notice]");

      // The palette's search: by name or description, without accents or
      // case, and says so when nothing matches.
      await expect(page.locator("[data-studio-templates-entry]")).toBeVisible();
      const search = page.getByRole("searchbox", { name: "Buscar blocos" });
      await search.fill("TITULO");
      await expect(page.locator('[data-insert-type="heading"]')).toBeVisible();
      await expect(page.locator('[data-insert-type="games"]')).toHaveCount(0);
      await search.fill("nada parecido");
      await expect(page.getByText("Nenhum bloco encontrado.")).toBeVisible();
      await search.press("Escape");
      await expect(search).toHaveValue("");
      await expect(page.locator('[data-insert-type="games"]')).toBeVisible();

      // A template replaces the layout as one step, and undo brings it back.
      const before = await canvasOrder(page);
      await page.getByRole("button", { name: "Mais opções" }).click();
      await page.getByRole("menuitem", { name: "Modelos de layout" }).click();
      const gallery = page.getByRole("dialog", { name: "Modelos de layout" });
      // Five templates: the two that opened with a canvas went with it.
      await expect(gallery.locator("[data-template]")).toHaveCount(5);
      await gallery.locator('[data-template="sidebar"]').click();
      await expect(gallery).toContainText(
        "Seu layout atual será substituído; você pode desfazer.",
      );
      await gallery.getByRole("button", { name: "Usar modelo" }).click();
      await expect(gallery).toHaveCount(0);
      await expect(sections).toHaveCount(2);
      await expect(sections.first().locator("[data-drop-column]")).toHaveCount(
        2,
      );
      // The owner's own header carries over.
      expect(await canvasOrder(page)).toContain("identity");
      await page.keyboard.press("Control+z");
      await expect.poll(() => canvasOrder(page)).toEqual(before);

      // The header's section cannot be copied (the header appears once),
      // and says why; a section of headings can.
      await canvas.getByRole("button", { name: "Seção 1" }).click();
      await canvas.getByRole("button", { name: "Duplicar seção" }).click();
      await expect(notice).toContainText("só pode aparecer uma vez");
      await canvas.locator("[data-add-section]").click();
      await page.getByRole("menuitem", { name: "Uma coluna" }).click();
      await expect(sections).toHaveCount(3);
      await page.locator('[data-insert-type="heading"]').click();
      await properties.getByLabel("Texto", { exact: true }).fill("Copiada");
      // Escape twice: back to the block, then let go of it, so the
      // section's own tab is back.
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await canvas.getByRole("button", { name: "Seção 3" }).click();
      await canvas.getByRole("button", { name: "Duplicar seção" }).click();
      await expect(sections).toHaveCount(4);
      await expect(
        canvas.getByRole("group", { name: /^Copiada, bloco/ }),
      ).toHaveCount(2);
      await page.keyboard.press("Escape");

      // An ended session: signing in opens in a new tab, and trying again
      // sends the edit that waited.
      await page.route("**/api/v1/profile/layout", (route) =>
        route.request().method() === "PUT"
          ? route.fulfill({
              status: 401,
              json: { error: { code: "unauthorized", message: "Sign in." } },
            })
          : route.continue(),
      );
      await page.locator('[data-insert-type="divider"]').click();
      await expect(page.locator('[data-save-state="denied"]')).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByRole("link", { name: "Entrar em uma nova aba" }),
      ).toHaveAttribute("target", "_blank");
      // Signed in again as somebody else: the save waits, and says why.
      await page.route("**/api/v1/profile", (route) =>
        route.fulfill({ json: { data: { id: "someone-else" } } }),
      );
      await page.getByRole("button", { name: "Tentar de novo" }).click();
      await expect(
        page.getByText("Você entrou com outra conta.").first(),
      ).toBeVisible();
      await expect(page.locator('[data-save-state="denied"]')).toBeVisible();
      await page.unroute("**/api/v1/profile");
      await page.unroute("**/api/v1/profile/layout");
      await page.getByRole("button", { name: "Tentar de novo" }).click();
      await waitSaved(page);
      await page.keyboard.press("Escape");

      // "?" lists the shortcuts.
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.keyboard.press("?");
      const help = page.getByRole("dialog", { name: "Atalhos do teclado" });
      await expect(help).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(help).toHaveCount(0);

      // At 1024 the palette starts folded; it opens and folds again, the
      // canvas's zoom following, and the choice is kept. The reload below
      // brings back React's hidden holding copy for a moment (see
      // publishButton), so each of these is the copy on screen.
      await page.setViewportSize({ width: 1024, height: 768 });
      const palette = page.locator('[data-studio-panel="insert"]:visible');
      await expect(palette).toHaveAttribute("data-state", "closed");
      await expect(
        page.locator('[data-studio-panel="properties"]:visible'),
      ).toHaveAttribute("data-state", "closed");
      const zoom = page.locator("[data-studio-zoom]:visible");
      const percent = async () =>
        Number((await zoom.textContent())!.replace("%", ""));
      // The panels say closed before the zoom has caught up: the room is
      // measured by a ResizeObserver, a frame or two later, and on the way
      // the zoom still shows 1440's and then a frame where the panels were
      // drawn wide. The folded zoom is the one two reads 300ms apart agree on.
      let previous = Number.NaN;
      let folded = Number.NaN;
      await expect
        .poll(
          async () => {
            previous = folded;
            folded = await percent();
            return folded === previous;
          },
          { intervals: [300] },
        )
        .toBe(true);
      await palette.getByRole("button", { name: "Expandir painel" }).click();
      await expect(palette).toHaveAttribute("data-state", "open");
      await expect(
        palette.getByRole("button", { name: "Recolher painel" }),
      ).toBeFocused();
      await expect.poll(percent).toBeLessThan(folded);
      await page.reload();
      await expect(palette).toHaveAttribute("data-state", "open");
      await palette.getByRole("button", { name: "Recolher painel" }).click();
      await expect(palette).toHaveAttribute("data-state", "closed");
      await expect.poll(percent).toBe(folded);

      // 100% scrolls sideways at this width; fitting stops that.
      const scroller = canvas.locator(":scope > div").first();
      const sideways = () =>
        scroller.evaluate((node) => node.scrollWidth - node.clientWidth);
      await zoom.click();
      await page.getByRole("menuitemradio", { name: "100%" }).click();
      await expect(zoom).toHaveText("100%");
      await expect.poll(sideways).toBeGreaterThan(0);
      await zoom.click();
      await page
        .getByRole("menuitemradio", { name: /^Ajustar à tela/ })
        .click();
      await expect.poll(sideways).toBeLessThanOrEqual(0);
      await noSidewaysScroll(page);
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  /**
   * The text block's Markdown in the long source editor
   * (docs/architecture/rich-text.md): the text as typed, its formatting
   * drawn over it, and one counter, the editor's own. The Studio's undo
   * and redo, from outside the text, load its body back into the editor
   * without a step of the editor's own: a load that wrote back would be a
   * new edit, and redo would be gone. Escape stays with the editor while it
   * has something to close: the people list, then full screen. With nothing
   * left to close it reaches the Studio, as from the block's other fields:
   * the focus goes back to the block, still selected, and on a phone the
   * sheet the block's properties are in closes.
   */
  test("a text block: written in Markdown, the Studio's undo outside the text, and Escape from the people list and full screen back to the block", async ({
    browser,
  }, testInfo) => {
    const phone = testInfo.project.name.startsWith("mobile");
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      ...(phone ? {} : { viewport: { width: 1440, height: 900 } }),
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studiotext");
      await signIn(context, owner);
      const page = await context.newPage();
      await answerPeople(page);
      await openStudio(page);
      const canvas = page.getByRole("region", { name: "Tela do perfil" });
      await expect(canvas.getByText(`@${owner.username}`).first()).toBeVisible({
        timeout: 20_000,
      });
      const tools = page.getByRole("navigation", { name: "Ferramentas" });

      // A text block from the palette, from the sheet on a phone: it lands
      // selected. Found by its id from here on, since behind a phone's
      // sheet the canvas is out of the accessibility tree.
      if (phone) {
        await tools.getByRole("button", { name: "Adicionar" }).click();
        await page
          .getByRole("dialog", { name: "Adicionar bloco" })
          .locator('[data-insert-type="text"]')
          .click();
      } else await page.locator('[data-insert-type="text"]').click();
      const added = canvas.getByRole("group", { name: /^Texto, bloco/ });
      await expect(added).toBeVisible();
      const id = (await added.getAttribute("data-block-id"))!;
      const block = page.locator(
        `[data-studio] section[aria-label] [data-block-id="${id}"]`,
      );
      await expect(block).toHaveAttribute("aria-current", "true");

      /** The block's properties: the panel beside the canvas, or a sheet. */
      const openProperties = async () => {
        if (!phone)
          return page.getByRole("complementary", { name: "Propriedades" });
        await tools.getByRole("button", { name: "Propriedades" }).click();
        const sheet = page.getByRole("dialog", { name: "Propriedades" });
        await expect(sheet).toBeVisible();
        return sheet;
      };
      /** The text, once its editor has taken the skeleton's place. */
      const textIn = async (where: Locator | Page) => {
        const found = where.getByRole("textbox", {
          name: "Texto",
          exact: true,
        });
        await expect(found).toHaveAttribute("contenteditable", "true", {
          timeout: 20_000,
        });
        return found;
      };
      let properties = await openProperties();
      let text = await textIn(properties);
      // One count, at the editor's foot: the label above it has none.
      await expect(properties.getByText(/^\d+\/4\.?000$/)).toHaveCount(1);

      // Typed with bold: the asterisks stay, the words between them are
      // bold, and the block on the canvas draws it.
      await text.click();
      await page.keyboard.type("**forte** e leve");
      await expect(text.locator('[data-look="strong"]')).toHaveText("forte");
      await expect.poll(() => linesOf(text)).toEqual(["**forte** e leve"]);
      await expect(block.locator("strong", { hasText: "forte" })).toHaveCount(
        1,
      );

      // The Studio's undo, outside the text: the typing was one step, and
      // the empty body is loaded back into the editor. Redo brings the text
      // back. On a phone the tools are behind the sheet, so it closes first.
      const studioStep = async (name: "Desfazer" | "Refazer") => {
        if (phone) {
          await properties.getByRole("button", { name: "Fechar" }).click();
          await tools.getByRole("button", { name, exact: true }).click();
          properties = await openProperties();
        } else
          await page
            .getByRole("button", { name: new RegExp(`^${name} \\(`) })
            .click();
        text = await textIn(properties);
      };
      await studioStep("Desfazer");
      await expect.poll(() => linesOf(text)).toEqual([""]);
      await expect(block.locator("[data-studio-empty]")).toHaveCount(1);
      await studioStep("Refazer");
      await expect.poll(() => linesOf(text)).toEqual(["**forte** e leve"]);
      await expect(text.locator('[data-look="strong"]')).toHaveText("forte");

      // The people list's Escape closes the list alone: the text keeps its
      // focus, the block stays selected, and a phone's sheet stays open.
      const people = page.getByRole("listbox", {
        name: "Pessoas para mencionar",
      });
      await text.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" com @an");
      await expect(people).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(people).toBeHidden();
      await expect(text).toBeFocused();
      await expect(block).toHaveAttribute("aria-current", "true");
      if (phone) await expect(properties).toBeVisible();

      // In full screen, the list's Escape again closes the list alone, and
      // the next leaves full screen and goes no further: the block stays
      // selected and the text keeps its focus.
      await properties
        .getByRole("button", { name: "Tela cheia", exact: true })
        .click();
      const fullScreen = page.locator("[data-full-editor-fullscreen]");
      await expect(fullScreen).toBeVisible();
      text = await textIn(page);
      await text.click();
      await page.keyboard.press("End");
      await page.keyboard.type(" e @an");
      await expect(people).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(people).toBeHidden();
      await expect(fullScreen).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(fullScreen).toHaveCount(0);
      await expect(block).toHaveAttribute("aria-current", "true");
      if (phone) await expect(properties).toBeVisible();
      text = await textIn(properties);
      await expect(text).toBeFocused();
      const body = "**forte** e leve com @an e @an";
      await expect.poll(() => linesOf(text)).toEqual([body]);

      // With nothing of the editor's left to close, Escape in the text
      // gives the focus back to the block, still selected, as the heading's
      // field does; on a phone it closes the sheet.
      await page.keyboard.press("Escape");
      if (phone) await expect(properties).toBeHidden();
      else await expect(block).toBeFocused();
      await expect(block).toHaveAttribute("aria-current", "true");

      // Saved as typed.
      await waitSaved(page);
      const saved = blocksOf((await ownState(context.request)).draft).find(
        (one) => one.id === id,
      );
      expect(saved?.config).toMatchObject({ body });
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });

  test("the first paint is already the right layout", async ({
    browser,
  }, testInfo) => {
    const phone = testInfo.project.name.startsWith("mobile");
    let owner: TestAccount | null = null;
    const context = await browser.newContext({
      ...testInfo.project.use,
      ...(phone ? {} : { viewport: { width: 1100, height: 800 } }),
      reducedMotion: "reduce",
    });
    try {
      owner = await createAccount("studiopaint");
      await signIn(context, owner);
      const page = await context.newPage();
      // The page as the server drew it: the streamed HTML, never hydrated.
      // The bundles answer empty rather than fail, since a failed bundle
      // makes the page reload itself.
      await page.route("**/_next/static/**", (route) =>
        route.request().resourceType() === "script"
          ? route.fulfill({ contentType: "text/javascript", body: "" })
          : route.continue(),
      );
      await page.goto("/pt-BR/studio", { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-studio]")).toBeVisible({
        timeout: 20_000,
      });
      // The stage is not blank while its room is unmeasured: it waits in
      // the loading state's own drawing of the profile, in its frame.
      await expect(
        page.locator("[data-studio] [data-stage-skeleton]"),
      ).toBeVisible();
      await expect(
        page.locator("[data-studio] [data-stage-skeleton] .profile-stats"),
      ).toBeVisible();
      const tools = page.getByRole("navigation", { name: "Ferramentas" });
      if (phone) {
        await expect(page.locator("[data-studio-panel]")).toHaveCount(2);
        for (const panel of await page.locator("[data-studio-panel]").all())
          await expect(panel).toBeHidden();
        await expect(tools).toBeVisible();
        await expect(page.locator("[data-studio-exit]:visible")).toHaveCount(1);
      } else {
        // Between lg and xl both panels start folded to their rails.
        await expect(tools).toBeHidden();
        for (const side of ["insert", "properties"]) {
          const box = await page
            .locator(`[data-studio-panel="${side}"]`)
            .boundingBox();
          expect(box?.width).toBe(48);
        }
      }
    } finally {
      await context.close();
      if (owner) await destroyAccount(owner);
    }
  });
});
