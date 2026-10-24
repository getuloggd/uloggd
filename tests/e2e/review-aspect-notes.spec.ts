import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * A review's aspect notes and title in phase 3 of the rich text rollout
 * (docs/architecture/rich-text.md): the title is a plain line named
 * "Título" alone, with the emoji button beside it; each aspect's note is a
 * caption field named after its aspect, which axe finds named; the note
 * goes as typed, Markdown and all, even when the review is sent from
 * another tab; and the review's page draws it bold, in the plain note's
 * look.
 */
test.describe("review aspect notes", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  test.setTimeout(120_000);
  // The aspect cards rise in; axe reads colours as they are drawn.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("a note is written as a caption, sent as Markdown and drawn bold on the page", async ({
    context,
    page,
  }) => {
    const owner = await createAccount("aspectnote");
    try {
      await signIn(context, owner);
      await page.goto("/pt-BR/game/e2e-game-1?review=1");
      await page.waitForLoadState("networkidle");
      await page
        .getByRole("button", { name: "Continuar com necessários" })
        .click({ timeout: 5_000 })
        .catch(() => {});
      await page
        .getByRole("button", { name: "Escrever nova avaliação" })
        .click();

      // Named by its label alone: a label around it would have read the
      // counter and the emoji button's name into it.
      const title = page.getByRole("textbox", { name: "Título", exact: true });
      await title.fill("Primeira zerada");
      const titleField = page.locator("[data-compact-field]", { has: title });
      await expect(
        titleField.getByRole("button", { name: "Inserir emoji" }),
      ).toBeEnabled();

      await page.getByRole("tab", { name: /Aspectos/ }).click();
      await page.getByRole("button", { name: "Gameplay", exact: true }).click();
      const note = page.getByRole("textbox", {
        name: "Observação sobre Gameplay",
      });
      await fillRichText(note, "Um **ótimo** combate");
      // The field holds the Markdown as typed and draws the bold over its
      // own characters, markers and all.
      await expect(note.locator('[data-look="strong"]')).toHaveText("ótimo");

      const panel = page.locator("#review-panel-aspects");
      const results = await new AxeBuilder({ page })
        .include("#review-panel-aspects")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      const serious = results.violations.filter(
        (violation) =>
          violation.impact === "serious" || violation.impact === "critical",
      );
      expect(
        serious,
        serious
          .map((violation) => `${violation.id}: ${violation.help}`)
          .join("\n"),
      ).toEqual([]);

      // Sent from the review's own tab: the aspects' panel is gone then, and
      // the note is sent as it was typed.
      await page.getByRole("tab", { name: "Avaliação" }).click();
      await expect(panel).toBeHidden();
      const sent = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === "/api/v1/reviews" &&
          request.method() === "POST",
      );
      const answered = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/reviews" &&
          response.request().method() === "POST",
      );
      await page
        .getByRole("button", { name: "Publicar nova avaliação" })
        .click();
      const body = (await sent).postDataJSON();
      expect(body.title).toBe("Primeira zerada");
      expect(body.aspects).toEqual([
        {
          label: "Gameplay",
          rating: 50,
          note: "Um **ótimo** combate",
          custom: false,
        },
      ]);
      const response = await answered;
      expect(response.ok(), await response.text()).toBe(true);
      const review = (await response.json()).data;

      await page.goto(`/pt-BR/review/${review.public_id}`);
      // The visible note: a refresh can leave the page it replaced in the
      // document, hidden, and a style read there is empty.
      const drawn = page.locator(
        ".review-page-aspects article [data-rich-text]:visible",
      );
      await expect(drawn.locator("strong")).toHaveText("ótimo");
      await expect(drawn).toHaveText("Um ótimo combate");
      // `.review-page-aspects article p` drew the plain note: 11px at 1.55,
      // muted, 9px under the meter. The markup carries it now.
      const look = await drawn.evaluate((element) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--screen-muted)";
        element.append(probe);
        const muted = getComputedStyle(probe).color;
        probe.remove();
        const style = getComputedStyle(element);
        return {
          size: style.fontSize,
          lineHeight: style.lineHeight,
          colour: style.color,
          muted,
          above: style.marginTop,
          paragraph: getComputedStyle(element.querySelector("p")!).marginTop,
        };
      });
      expect(look.colour).toBe(look.muted);
      expect(look).toMatchObject({
        size: "11px",
        lineHeight: "17.05px",
        above: "9px",
        paragraph: "0px",
      });
    } finally {
      await destroyAccount(owner);
    }
  });
});
