import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * The bio and the thought as rich text (docs/architecture/rich-text.md,
 * phase 3): written in the settings' compact fields, saved through the
 * form, drawn by `RichText` on the profile, and read as words where
 * Markdown cannot be drawn (a connection card, a link preview).
 */

/** A paste as the browser delivers it, with the clipboard's text. */
async function paste(target: Locator, text: string) {
  await target.evaluate((element, value) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", value);
    element.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: transfer,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

async function openSettings(page: Page) {
  await page.goto("/pt-BR/settings?tab=profile");
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/** The next save of the details form, answered. */
const saving = (page: Page) =>
  page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/profile" &&
      response.request().method() === "PATCH",
  );

/**
 * A profile's header, once the page has streamed in: it is there twice for
 * a moment, the copy shown and a hidden one (`profile-thought.spec.ts`).
 */
async function openProfile(page: Page, username: string) {
  await page.goto(`/pt-BR/u/${username}`);
  const main = page.locator("main.profile-page:not(.social-skeleton)");
  await expect(
    page.locator("main.profile-page:not(.social-skeleton):visible"),
  ).toBeVisible();
  await expect(main).toHaveCount(1);
  return main.locator(".profile-header");
}

/** The form's field by its label, once the editor has taken its place. */
async function editor(page: Page, name: string) {
  const field = page.getByRole("textbox", { name, exact: true });
  await expect(field).toHaveAttribute("contenteditable", "true", {
    timeout: 15_000,
  });
  return field;
}

test("the thought saves on Enter, through the form's save button, on one line", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const account = await createAccount("thoughtrt");
  try {
    await signIn(context, account);
    await openSettings(page);
    const thought = await editor(page, "Pensamento atual");
    // The hint under it still describes it.
    await expect(thought).toHaveAccessibleDescription(
      "Aparece em um balão sobre seu avatar.",
    );

    // Pasted lines come in as one, each break a space. The field holds the
    // Markdown as typed, markers and all, and draws the bold over its own
    // characters. The text ends on a word rather than on the mention, so the
    // @ list is closed when End and Enter are pressed below.
    await thought.click();
    await paste(thought, "Zerando **tudo**\ncom @bia hoje");
    await expect(thought).toHaveText("Zerando **tudo** com @bia hoje");
    await expect(thought.locator('[data-look="strong"]')).toHaveText("tudo");

    // Enter submits the form as Enter in its other fields does: through
    // "Salvar perfil", which the submit event names as its submitter.
    await page.evaluate(() => {
      const form = document.querySelector<HTMLFormElement>(
        'form[aria-labelledby="profile-details-title"]',
      );
      form?.addEventListener("submit", (event) => {
        (window as unknown as { submitter: string }).submitter =
          event.submitter?.textContent?.trim() ?? "";
      });
    });
    const saved = saving(page);
    await thought.press("End");
    await page.keyboard.press("Enter");
    const response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    expect(response.request().postDataJSON()).toMatchObject({
      thought: "Zerando **tudo** com @bia hoje",
    });
    expect(
      await page.evaluate(
        () => (window as unknown as { submitter?: string }).submitter,
      ),
    ).toBe("Salvar perfil");
    await expect(
      page.getByText("Perfil salvo e já visível para todo mundo."),
    ).toBeVisible();

    // "Reverter" puts the saved text back in the editor, with no reset of
    // the form behind it.
    await thought.press("End");
    await page.keyboard.type(" agora");
    await expect(thought).toHaveText("Zerando **tudo** com @bia hoje agora");
    await page.getByRole("button", { name: "Reverter", exact: true }).click();
    await expect(thought).toHaveText("Zerando **tudo** com @bia hoje");
    await expect(
      page.locator('input[type="hidden"][name="thought"]'),
    ).toHaveValue("Zerando **tudo** com @bia hoje");

    // The profile draws it in its bubble, with the bubble's own look.
    const header = await openProfile(page, account.username);
    const bubble = header.locator(".profile-thought-bubble > [data-rich-text]");
    await expect(bubble).toHaveText("Zerando tudo com @bia hoje");
    await expect(bubble.locator("strong")).toHaveText("tudo");
    await expect(bubble.locator("a.user-mention")).toHaveAttribute(
      "href",
      "/pt-BR/u/bia",
    );
    await expect(bubble).toHaveCSS("font-size", "11px");
    await expect(bubble).toHaveCSS("font-weight", "520");
    await expect(bubble).toHaveCSS("overflow-wrap", "anywhere");
    // Polled: the renderer's chunk may swap the server's drawing for its own
    // element in between, and the element it replaced has no style.
    await expect
      .poll(() =>
        bubble.evaluate((node) => {
          const style = getComputedStyle(node);
          return (
            style.getPropertyValue("text-wrap-style") ||
            style.getPropertyValue("text-wrap")
          );
        }),
      )
      .toContain("balance");
  } finally {
    await destroyAccount(account);
  }
});

test("the bio counts an emoji as one, and the profile and its preview read it", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const account = await createAccount("biort");
  try {
    await signIn(context, account);
    await openSettings(page);
    const bio = await editor(page, "Bio");
    const box = page.locator("[data-compact-field]").filter({ has: bio });

    // 500 emoji are 500 characters to the route and the database (1000
    // UTF-16 units): the form takes and saves them all.
    await bio.click();
    await paste(bio, "😀".repeat(500));
    await expect(box.locator("footer small")).toHaveText("500/500");
    let saved = saving(page);
    await page.getByRole("button", { name: "Salvar perfil" }).click();
    let response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    const stored = await (await page.request.get("/api/v1/profile")).json();
    expect(Array.from(stored.data.bio as string)).toHaveLength(500);
    expect(stored.data.bio).toBe("😀".repeat(500));

    // Bold and a mention, typed as a person types them.
    await fillRichText(bio, "Gosto de **RPG** e de @bia");
    await expect(bio).toHaveText("Gosto de **RPG** e de @bia");
    await expect(bio.locator('[data-look="strong"]')).toHaveText("RPG");
    saved = saving(page);
    await page.getByRole("button", { name: "Salvar perfil" }).click();
    response = await saved;
    expect(response.status(), await response.text()).toBe(200);
    expect(response.request().postDataJSON()).toMatchObject({
      bio: "Gosto de **RPG** e de @bia",
    });

    const shown = (await openProfile(page, account.username)).locator(
      ".profile-bio",
    );
    await expect(shown.locator("strong")).toHaveText("RPG");
    await expect(shown).not.toContainText("**");
    // The link preview has the words, not the Markdown.
    const description = page.locator('meta[name="description"]');
    await expect(description).toHaveAttribute(
      "content",
      "Gosto de RPG e de @bia",
    );
  } finally {
    await destroyAccount(account);
  }
});

test("a connection card shows the bio's words, with no link inside the card's", async ({
  page,
  context,
  browser,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const owner = await createAccount("biocardo");
  try {
    const follower = await createAccount("biocardf");
    try {
      const other = await browser.newContext({
        baseURL: "http://localhost:3100",
      });
      try {
        await signIn(other, follower);
        expect(
          (
            await other.request.patch("/api/v1/profile", {
              data: { bio: "**Zerando** _tudo_ com @ana" },
            })
          ).status(),
        ).toBe(200);
        expect(
          (
            await other.request.put(
              `/api/v1/social/following/${owner.username}`,
            )
          ).status(),
        ).toBe(200);
      } finally {
        await other.close();
      }

      await signIn(context, owner);
      await page.goto(`/pt-BR/u/${owner.username}/connections?tab=followers`);
      const card = page.locator(".profile-connection-card", {
        hasText: `@${follower.username}`,
      });
      const words = card.locator(".profile-connection-copy > p");
      await expect(words).toHaveText("Zerando tudo com @ana");
      // The card is one link: the mention is words inside it.
      await expect(words.locator("a")).toHaveCount(0);
    } finally {
      await destroyAccount(follower);
    }
  } finally {
    await destroyAccount(owner);
  }
});
