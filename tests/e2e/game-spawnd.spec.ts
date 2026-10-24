import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The game page's Spawnd.gg tab (`spawnd-game-panel.tsx`), on the desktop
 * and the phone projects.
 *
 * A playable demo opens on a player: a 16:9 frame with the game's picture,
 * "Jogar agora" and the note that playing connects to spawnd.gg, and no
 * frame of spawnd's until that button is pressed. A game without one gets a
 * shorter banner over its picture. Either way nothing scrolls sideways and
 * axe finds nothing serious in the tab.
 *
 * E2E Game 14 is the fixture game whose page has a playable demo (the
 * harness's `e2eDemo` in `src/integrations/spawnd/spawnd.ts`; a game no other
 * spec visits, so the hero's demo link changes no one else's page) and E2E
 * Game 02 has none.
 *
 * Every request the page makes to spawnd's origin is answered by a stub and
 * counted, and there is none before the press. The panel makes no
 * preconnect either (it used to, once the frame came into view), and a
 * `link[rel=preconnect]` to spawnd is checked absent before the press.
 */

const STUB = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>spawnd demo stub</title></head>',
  '<body style="margin:0;background:#14121a;color:#fff;font:16px sans-serif">',
  "<main><h1>spawnd demo stub</h1></main>",
  "</body></html>",
].join("");

/** Answers every request to spawnd with the stub, and keeps the addresses. */
async function stubSpawnd(page: Page) {
  const asked: string[] = [];
  await page.route("https://www.spawnd.gg/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: STUB });
  });
  return asked;
}

async function openSpawndTab(page: Page, slug: string) {
  await page.goto(`/pt-BR/game/${slug}`);
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  await page.getByRole("tab", { name: "Spawnd.gg" }).click();
  const panel = page.getByRole("tabpanel", { name: "Spawnd.gg" });
  await expect(panel).toBeVisible();
  return panel;
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function noSeriousAxeFindings(page: Page) {
  const results = await new AxeBuilder({ page })
    .include("#game-panel-spawnd")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious,
    serious
      .map(
        (violation) =>
          `${violation.id}: ${violation.help} (${violation.nodes[0]?.target.join(" ")})`,
      )
      .join("\n"),
  ).toEqual([]);
}

/** A 16:9 box, within a pixel of rounding either way. */
async function expectWidescreen(frame: Locator) {
  const box = await frame.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width * (9 / 16) - box!.height)).toBeLessThanOrEqual(
    1.5,
  );
}

/** The picture under the words, drawn and loaded. */
async function expectArt(scope: Locator) {
  const art = scope.locator("img[data-spawnd-art]");
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute("alt", "");
  await expect
    .poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
}

test("a playable demo opens on its art and loads the player only when asked", async ({
  page,
}) => {
  const asked = await stubSpawnd(page);
  const panel = await openSpawndTab(page, "e2e-game-14");

  const frame = panel.locator('[data-spawnd-frame="idle"]');
  await expect(frame).toBeVisible();
  await expectWidescreen(frame);
  await expectArt(frame);
  await expect(
    frame.getByRole("heading", { name: "Jogue a demo de E2E Game 14" }),
  ).toBeVisible();
  await expect(
    frame.getByText(
      "A demo é servida pelo spawnd.gg. Ao jogar, seu navegador se conecta a esse serviço externo.",
    ),
  ).toBeVisible();
  const play = frame.getByRole("button", { name: "Jogar agora" });
  await expect(play).toBeVisible();
  await expect(
    frame.getByRole("link", { name: "Abrir no spawnd" }),
  ).toHaveAttribute("target", "_blank");

  // Nothing of spawnd's before the press: no frame, no preconnect, and not
  // one request.
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    page.locator('link[rel="preconnect"][href*="spawnd.gg"]'),
  ).toHaveCount(0);
  expect(asked).toEqual([]);

  // What spawnd is, beside (desktop) or under (phone) the demo's facts.
  const facts = panel.getByRole("region", { name: "Sobre a demo" });
  const explainer = panel.getByRole("region", { name: "O que é o spawnd?" });
  await expect(facts).toBeVisible();
  await expect(explainer).toBeVisible();
  const factsBox = (await facts.boundingBox())!;
  const explainerBox = (await explainer.boundingBox())!;
  const wide = page.viewportSize()!.width >= 768;
  if (wide) expect(Math.abs(explainerBox.y - factsBox.y)).toBeLessThan(1);
  else
    expect(explainerBox.y).toBeGreaterThanOrEqual(factsBox.y + factsBox.height);

  await noSeriousAxeFindings(page);
  await noSidewaysScroll(page);

  await play.click();
  const player = panel.locator("iframe");
  await expect(player).toHaveCount(1);
  await expect(player).toHaveAttribute(
    "src",
    /^https:\/\/www\.spawnd\.gg\/pt\/games\/embed\//,
  );
  await expect(player).toHaveAttribute(
    "title",
    "Demo de E2E Game 14 no spawnd",
  );
  const loaded = panel.locator('[data-spawnd-frame="loaded"]');
  await expect(loaded).toBeVisible();
  await expectWidescreen(loaded);
  // The art and the button give the frame to the game.
  await expect(loaded.locator("img[data-spawnd-art]")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Jogar agora" })).toHaveCount(
    0,
  );
  expect(asked.some((url) => url.includes("/games/embed/"))).toBe(true);

  // The bar under the frame: what is playing, full screen, and spawnd.
  await expect(
    panel.getByRole("heading", { name: "Demo de E2E Game 14 no spawnd" }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Tela cheia" })).toBeVisible();
  await expect(
    panel.getByRole("link", { name: "Abrir no spawnd" }),
  ).toBeVisible();

  await noSeriousAxeFindings(page);
  await noSidewaysScroll(page);
});

test("a game without a playable demo shows a banner over its art and no player", async ({
  page,
}) => {
  const asked = await stubSpawnd(page);
  const panel = await openSpawndTab(page, "e2e-game-2");

  const banner = panel.locator("[data-spawnd-banner]");
  await expect(banner).toBeVisible();
  await expectArt(banner);
  await expect(
    banner.getByRole("heading", { name: "Demo ainda não disponível" }),
  ).toBeVisible();
  await expect(
    banner.getByRole("link", { name: "Explorar demos" }),
  ).toHaveAttribute("href", "https://www.spawnd.gg/pt");

  await expect(panel.locator("[data-spawnd-frame]")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Jogar agora" })).toHaveCount(
    0,
  );
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    panel.getByRole("region", { name: "O que é o spawnd?" }),
  ).toBeVisible();
  await expect(panel.getByRole("region", { name: "Sobre a demo" })).toHaveCount(
    0,
  );
  expect(asked).toEqual([]);

  await noSeriousAxeFindings(page);
  await noSidewaysScroll(page);
});
