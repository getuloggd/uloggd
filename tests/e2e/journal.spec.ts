import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveJourney,
  giveLibrary,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * A named playthrough, read on its own page.
 *
 * The page has two halves that are easy to break apart without noticing: the
 * path of sessions, and the index of the months it was played in, which
 * jumps between them. The old jump rail spent some time rendering underneath
 * the timeline at every width, where a jump list is the sessions named a
 * second time below the cards it points at, and nothing failed. Since
 * 2026-10-20 the index is a card beside the path from 1024px and a row over
 * it below that, never a column after the last session.
 */
test.describe("journal", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];
  let publicId = "";
  let shotId = "";

  test.beforeAll(async () => {
    const owner = await createAccount("journal");
    accounts.push(owner);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    const journey = await giveJourney(owner, {
      game: 1,
      title: "Primeira run, sem guia",
      // Seventy-five days from the first to the last, so the run always
      // covers at least two months (the index shows only then) and has a
      // pause of over a month to be told.
      sessions: [
        { daysAgo: 75, minutes: 95, note: "Começou hoje.", marksStart: true },
        { daysAgo: 40, minutes: 130 },
        { daysAgo: 3, minutes: 210, note: "Terminei.", marksFinish: true },
      ],
    });
    publicId = journey.public_id;
    // A shot the last session claims, through a SHOT event on it, as the
    // play bar's "Shot" makes one: the session's moment, and the run's.
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "Um momento da jornada.",
    });
    shotId = shot.public_id;
    await fixtureQuery(
      owner,
      `insert into public.diary_entry_events (entry_id, profile_id, kind, screenshot_id)
       select entry.id, $1, 'SHOT', $2::uuid from public.diary_entries entry
        where entry.profile_id = $1 and entry.journey_id = $3::uuid
          and entry.marks_finish`,
      [owner.id, shot.id, journey.id],
    );
  });

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("the index of months sits beside the path, then over it", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/pt-BR/journal/${publicId}`);

    const path = page.locator("[data-journey-path]:visible");
    const rail = page.locator('[data-journey-index="rail"]:visible');
    await expect(path).toHaveCount(1);
    await expect(rail).toHaveCount(1);
    await expect(
      page.locator('[data-journey-index="strip"]:visible'),
    ).toHaveCount(0);

    const wide = await page.evaluate(() => {
      const a = document
        .querySelector("[data-journey-path]")!
        .getBoundingClientRect();
      const b = document
        .querySelector('[data-journey-index="rail"]')!
        .getBoundingClientRect();
      return b.left >= a.right - 2;
    });
    expect(wide).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    const strip = page.locator('[data-journey-index="strip"]:visible');
    await expect(strip).toHaveCount(1);
    await expect(rail).toHaveCount(0);
    // Over the first session, not after the last one.
    const narrow = await page.evaluate(() => {
      const index = document
        .querySelector('[data-journey-index="strip"]')!
        .getBoundingClientRect();
      const first = document
        .querySelector("[data-journey-session]")!
        .getBoundingClientRect();
      return index.bottom <= first.top + 1;
    });
    expect(narrow).toBe(true);
    const size = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
  });

  /**
   * The counters said "Sessões 40" for a run of seventy-eight: the number
   * was one page of sessions. Each session now carries its likes and its
   * replies, and a pause of a month is said where it falls.
   */
  test("the path counts the whole run, and each session can be liked and answered", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/pt-BR/journal/${publicId}`);

    await expect(page.locator("[data-journey-stats] dd").first()).toHaveText(
      "3",
    );
    const sessions = page.locator("[data-journey-session]");
    await expect(sessions).toHaveCount(3);
    // The site's like and comment, the feed's pair, named for the run's
    // game as the feed names a session's.
    for (const session of await sessions.all()) {
      const like = session.locator("button.content-like");
      await expect(like).toHaveCount(1);
      await expect(like).toHaveAttribute(
        "aria-label",
        /^Curtir a sessão de \S/,
      );
      const reply = session.locator('a[data-reaction="comment"]');
      await expect(reply).toHaveCount(1);
      await expect(reply).toHaveAttribute(
        "aria-label",
        /^Comentar na sessão de \S/,
      );
      await expect(reply).toHaveText("Comentar");
    }
    await expect(page.locator("[data-journey-gap]").first()).toContainText(
      "depois",
    );

    // The answer the page reads carries them, keyed by each session's id.
    const answer = await context.request.get(
      `/api/v1/journal/journeys/${publicId}/entries`,
    );
    expect(answer.status(), await answer.text()).toBe(200);
    const body = await answer.json();
    for (const session of body.data)
      expect(body.reactions[session.id]).toEqual({
        like_count: 0,
        liked_by_viewer: false,
        comment_count: 0,
      });
    // The last session's moment, keyed by it, and drawn in it.
    const finished = body.data.find(
      (session: { marks_finish: boolean }) => session.marks_finish,
    );
    expect(Object.keys(body.moments)).toEqual([finished.id]);
    expect(body.moments[finished.id]).toEqual([
      expect.objectContaining({ public_id: shotId, kind: "shot" }),
    ]);
    // And how many it has in all, which the card's "+N" reads past the
    // first few the answer carries.
    expect(body.moment_counts).toEqual({ [finished.id]: 1 });
    await expect(
      page.locator(
        `#session-${finished.public_id} [data-journey-moments] a[href$="/shot/${shotId}"]`,
      ),
    ).toBeVisible();

    // A like from the path lands on the session, and comes off again. The
    // button turns before the request lands and ignores a press meanwhile,
    // so each press waits for its answer.
    const like = sessions.first().locator("button.content-like");
    const press = () =>
      Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().includes("/api/v1/likes") &&
            response.request().method() === "POST" &&
            response.ok(),
        ),
        like.click(),
      ]);
    await press();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like).toContainText("1");
    await press();
    await expect(like).toHaveAttribute("aria-pressed", "false");
  });

  /**
   * A page past the last one said "Nenhuma sessão ainda" with no page links,
   * under a hero that counted every session. It goes to the last page now.
   */
  test("a page past the last one lands on the last one", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.goto(`/pt-BR/journal/${publicId}?page=9`);
    await expect(page).toHaveURL(new RegExp(`/pt-BR/journal/${publicId}$`));
    await expect(page.locator("[data-journey-session]")).toHaveCount(3);
  });

  test("the hero actions fit the phone they are on", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/pt-BR/journal/${publicId}`);

    const log = page.locator("[data-journey-log]:visible");
    await expect(log).toHaveCount(1);
    await expect(log).toBeVisible();
    // The label used to be wider than the button, because the link landed in
    // the cover's 76px column and spilled out of it across the share button.
    const fits = await log.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return {
        overflow: el.scrollWidth - Math.ceil(box.width),
        width: box.width,
      };
    });
    expect(fits.overflow).toBeLessThanOrEqual(1);
    expect(fits.width).toBeGreaterThan(100);

    const size = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
  });

  /**
   * Deleting a journey cascades to every session in it, and the composer used
   * to do that behind a bin that armed on the first press and disarmed four
   * seconds later without saying so. Worse, a press on any journey that was
   * not the selected one silently selected it instead, so the icon did one of
   * two different things depending on state the person could not see.
   */
  test("deleting a journey says what goes with it", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto("/pt-BR/game/e2e-game-1?session=1");

    const chooser = page.locator(".journey-history-strip:visible");
    await expect(chooser).toBeVisible({ timeout: 20_000 });

    // The bin on a journey asks about that journey, whether or not it is the
    // one currently selected.
    await chooser
      .getByRole("button", { name: /excluir primeira run/i })
      .click();
    const confirm = page.getByRole("dialog", {
      name: /excluir esta jornada/i,
    });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Primeira run");
    // Three sessions were seeded into it, and the sentence has to say so.
    await expect(confirm).toContainText("3");
    await expect(confirm).toContainText(/não pode ser desfeito/i);

    // And backing out leaves it alone.
    await confirm.getByRole("button", { name: /cancelar/i }).click();
    await expect(confirm).toBeHidden();
    await expect(chooser).toContainText("Primeira run");
  });

  /**
   * The chooser was a div wearing `role="list"` whose children wore
   * `role="listitem"`. A role replaces the element's own, so the "Nova" button
   * stopped being a button and every review link stopped being a link: a
   * screen reader heard a list of items with nothing pressable in it.
   */
  test("the journey chooser is a list of controls, not a list instead of them", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto("/pt-BR/game/e2e-game-1?session=1");

    const strip = page.locator(".journey-history-strip:visible");
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await expect(strip.locator("ul > li")).not.toHaveCount(0);

    // One journey was seeded: its row, its bin, and the new-journey chip.
    await expect(strip.getByRole("button", { name: /^nova$/i })).toBeVisible();
    await expect(strip.getByRole("button")).toHaveCount(3);

    // And the chip keeps the shape it had before it moved inside its item.
    const chip = strip.locator("[data-new]");
    const look = await chip.evaluate((el) => {
      const style = getComputedStyle(el);
      return { radius: style.borderTopLeftRadius, style: style.borderTopStyle };
    });
    expect(look.radius).toBe("999px");
    expect(look.style).toBe("dashed");
  });

  test("the period reads without being cut off", async ({ page, context }) => {
    await signIn(context, accounts[0]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/pt-BR/journal/${publicId}`);
    // Both ends carried the year in a tile a quarter of the row wide, so the
    // range always ended in an ellipsis.
    const cut = await page.evaluate(() => {
      const tiles = Array.from(
        document.querySelectorAll<HTMLElement>("[data-journey-stats] dd"),
      );
      return tiles
        .filter(
          (el) =>
            el.scrollWidth > Math.ceil(el.getBoundingClientRect().width) + 1,
        )
        .map((el) => el.textContent);
    });
    expect(cut).toEqual([]);
  });

  test("the counters keep one line and one height on a phone", async ({
    page,
    context,
  }) => {
    await signIn(context, accounts[0]);
    // In thirds of the row, the run's 7h 15min took two lines at 320px (and
    // 17h 20min at 390px), so the time's tile stood taller than the other
    // two; from 621px it wrapped again in the four across.
    for (const width of [320, 390, 640]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/pt-BR/journal/${publicId}`);
      // Signed in, the page streams in hidden and, for a moment, is there
      // twice; a hidden tile measures 0. Measure once it is shown and the
      // hidden one is gone.
      await expect(page.locator("[data-journey-stats]:visible")).toBeVisible();
      const stats = page.locator("[data-journey-stats]");
      await expect(stats).toHaveCount(1);
      await expect(stats.locator("dd").nth(2)).toHaveText("7h 15min");
      const tiles = await stats.evaluate((list) =>
        Array.from(list.children)
          .slice(0, 3)
          .map((tile) => {
            const value = tile.querySelector("dd")!;
            const box = value.getBoundingClientRect();
            return {
              height: Math.round(tile.getBoundingClientRect().height),
              lines: Math.round(
                box.height / parseFloat(getComputedStyle(value).lineHeight),
              ),
              cut: value.scrollWidth > Math.ceil(box.width) + 1,
            };
          }),
      );
      expect(
        tiles.map((tile) => tile.lines),
        `${width}px`,
      ).toEqual([1, 1, 1]);
      expect(new Set(tiles.map((tile) => tile.height)).size, `${width}px`).toBe(
        1,
      );
      expect(
        tiles.some((tile) => tile.cut),
        `${width}px`,
      ).toBe(false);
    }
  });

  test("a run says what kind of run it was", async ({ page, context }) => {
    await signIn(context, accounts[0]);
    await page.goto(`/pt-BR/journal/${publicId}`);

    // Nothing filled in is the ordinary state of a run, so the only thing on
    // the line is the offer to say something.
    const facts = page.locator("[data-journey-facts]:visible");
    await expect(facts).toHaveCount(1, { timeout: 25_000 });
    await expect(facts).toBeVisible({ timeout: 25_000 });
    await facts.locator('[data-journey-fact="edit"]').click();

    const dialog = page.locator(".journey-details-dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator(".editor-select-trigger").first().click();
    await page.getByRole("option", { name: "Concluída" }).click();
    await dialog.locator('input[placeholder*="Nightmare"]').fill("Difícil");
    await dialog.getByRole("button", { name: "Salvar" }).click();

    // The platform comes from a copy, which the run points at: saying "PS5"
    // is a library entry with the platform filled in and nothing else. The
    // state is the hero's, beside the word "Jornada", since 2026-10-20; the
    // rest stays on the run's line of facts.
    const status = page.locator("[data-journey-status]:visible");
    await expect(status).toHaveText("Concluída", { timeout: 25_000 });
    await expect(facts).toContainText("Difícil");

    await page.reload();
    await expect(page.locator("[data-journey-status]:visible")).toHaveText(
      "Concluída",
      { timeout: 25_000 },
    );
  });
});
