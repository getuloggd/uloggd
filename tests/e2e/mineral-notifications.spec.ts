import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  fixtureQuery,
} from "./fixtures/account";

test("a real mineral transfer opens the recipient wallet and never looks like a list like", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const sender = await createAccount("mineralfrom");
  const recipient = await createAccount("mineralto");
  try {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await fixtureQuery(
      sender,
      "insert into public.mineral_grants(profile_id,level,mineral) values($1,2,'COPPER')",
      [sender.id],
    );
    // A week old: a newer account is refused before anything else (0146).
    await fixtureQuery(
      sender,
      "update public.profiles set created_at = now() - interval '30 days' where id = $1",
      [sender.id],
    );
    await signIn(context, sender);
    const sent = await context.request.post("/api/v1/minerals/transfers", {
      data: { username: recipient.username, items: { COPPER: 1 } },
    });
    expect(sent.status(), await sent.text()).toBe(201);
    await signIn(context, recipient);
    const inbox = await context.request.get("/api/v1/notifications");
    expect(inbox.status(), await inbox.text()).toBe(200);
    const notification = (await inbox.json()).data.find(
      (row: { kind: string }) => row.kind === "mineral_transfer",
    );
    expect(notification).toMatchObject({
      path: `wallet/${recipient.username}`,
      target_title: "1",
      actor: { username: sender.username },
    });
    for (const [lang, line, wrong, history] of [
      ["pt-BR", "te enviou minérios", "curtiu sua lista", "Histórico"],
      ["en", "sent you minerals", "liked your list", "History"],
      ["es", "te envió minerales", "le gustó tu lista", "Historial"],
    ]) {
      await page.goto(`/${lang}`);
      await page.locator(".notification-trigger:visible").click();
      const item = page.locator(".notification-item").filter({ hasText: line });
      await expect(item).toHaveCount(1);
      await expect(item).not.toContainText(wrong);
      await expect(item.locator("svg.lucide-gem")).toHaveCount(1);
      await expect(item).toHaveAttribute(
        "href",
        `/${lang}/wallet/${recipient.username}`,
      );
      await item.click();
      await expect(page).toHaveURL(`/${lang}/wallet/${recipient.username}`);
      await expect(
        page
          .getByRole("region", { name: history, exact: true })
          .locator(`a[href="/${lang}/u/${sender.username}"]`),
      ).toBeVisible();
    }
    // The transfer waits wrapped at the top of the wallet, opens once, and
    // stays opened on the next visit.
    await page.goto(`/en/wallet/${recipient.username}`);
    const gift = page.locator("[data-gift]");
    await expect(gift).toHaveCount(1);
    await gift.getByRole("button", { name: "Open", exact: true }).click();
    await expect(page.locator('[data-gift-state="opened"]')).toContainText(
      "sent you 1 mineral",
    );
    await page.reload();
    await expect(
      page.getByRole("region", { name: "History", exact: true }),
    ).toBeVisible();
    await expect(page.locator("[data-gift]")).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.clearCookies();
    await page.goto("/pt-BR");
  } finally {
    await destroyAccount(recipient);
    await destroyAccount(sender);
  }
});
