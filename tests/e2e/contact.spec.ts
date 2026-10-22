import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { useOwnClientAddress } from "./fixtures/account";
import {
  CONTACT_FIXTURE_DOMAIN,
  forgetContactMessage,
} from "./fixtures/contact";

/**
 * Contato on a phone, signed out: the form says what is missing before it
 * sends anything, then sends to `POST /api/v1/contact` and gives way to the
 * thank-you, which says where a reply will go. The message and its row in
 * the limits' ledger are taken back afterwards, and the context sends a
 * client address of its own, so runs side by side or one after another do
 * not spend each other's limit.
 */
test("a visitor sends a message from a phone and is told where the reply goes", async ({
  page,
  context,
}) => {
  await useOwnClientAddress(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pt-BR/contact");
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "Fale com a gente" }),
  ).toBeVisible();
  // No way "back": the site's own navigation is around the page.
  await expect(main.getByRole("link", { name: /Voltar/ })).toHaveCount(0);

  // Nothing is sent while something required is missing: the first field
  // that is wrong takes the focus and says why.
  const send = main.getByRole("button", { name: "Enviar mensagem" });
  let posted = false;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/contact")) posted = true;
  });
  // What a field describes itself as at the moment it takes the focus, which
  // is when a screen reader reads it: the error, not the hint it named
  // before the render that called it wrong.
  type Heard = { heardOnFocus?: string };
  await page.evaluate(() => {
    document.addEventListener("focusin", (event) => {
      const field = event.target as HTMLElement;
      if (!field.matches("input, textarea")) return;
      const ids = field.getAttribute("aria-describedby")?.split(" ") ?? [];
      (window as unknown as Heard).heardOnFocus = ids
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ");
    });
  });
  await send.click();
  const email = main.getByRole("textbox", { name: "E-mail" });
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(
    main.getByText("Informe um e-mail para a resposta."),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as Heard).heardOnFocus),
  ).toBe("Informe um e-mail para a resposta.");
  await expect(main.getByText("Escreva sua mensagem.")).toBeVisible();
  expect(posted).toBe(false);

  const subject = main.getByRole("radio", { name: "Problema ou bug" });
  await subject.click();
  await expect(subject).toHaveAttribute("aria-checked", "true");

  const address = `contato-${randomUUID().slice(0, 8)}@${CONTACT_FIXTURE_DOMAIN}`;
  await main.getByRole("textbox", { name: /^Nome/ }).fill("Visitante de teste");
  await email.fill(address);
  await main
    .getByRole("textbox", { name: "Mensagem" })
    .fill("A carteira não abre no celular depois de atualizar a página.");
  await expect(main.getByText("Escreva sua mensagem.")).toHaveCount(0);

  let id: string | null = null;
  try {
    const [response] = await Promise.all([
      page.waitForResponse(
        (answer) =>
          answer.url().endsWith("/api/v1/contact") &&
          answer.request().method() === "POST",
      ),
      send.click(),
    ]);
    expect(response.status()).toBe(201);
    id = ((await response.json()) as { data: { id: string } }).data.id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const sent = main.getByRole("heading", { name: "Mensagem enviada" });
    await expect(sent).toBeVisible();
    await expect(sent).toBeFocused();
    await expect(main).toContainText(`qualquer resposta vai para ${address}`);
    await expect(
      main.getByRole("button", { name: "Escrever outra mensagem" }),
    ).toBeVisible();

    // A phone's width, and nothing past it.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    if (id) await forgetContactMessage(id);
  }
});

/**
 * Contato refused for the number of messages: the sender's own limit says
 * how long to wait, the ceiling every signed-out sender shares (`reason:
 * busy`) only that many messages are arriving, never that this sender sent
 * too many, and both give the address to write to instead. The answers are
 * the API's shape played back in the browser, so nothing reaches the
 * database and no limit is spent.
 */
test("a limit on messages says when to try again and where to write instead", async ({
  page,
}) => {
  const refusals = [
    {
      code: "rate_limited",
      message: "At most 3 messages in 10 minutes.",
      retry_after: 300,
    },
    {
      code: "rate_limited",
      message:
        "At most 30 messages an hour from senders who are not signed in.",
      reason: "busy",
      retry_after: 1200,
    },
  ];
  await page.route("**/api/v1/contact", async (route) => {
    const error = refusals.shift();
    if (!error) return route.abort();
    await route.fulfill({ status: 429, json: { error } });
  });
  await page.goto("/pt-BR/contact");
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});

  const main = page.getByRole("main");
  await main.getByRole("textbox", { name: "E-mail" }).fill("ana@exemplo.com");
  await main
    .getByRole("textbox", { name: "Mensagem" })
    .fill("A carteira não abre no celular depois de atualizar a página.");
  const send = main.getByRole("button", { name: "Enviar mensagem" });
  const alert = main.getByRole("alert");
  const write = alert.getByRole("link", { name: /@/ });

  await send.click();
  await expect(alert).toContainText(
    "Você mandou várias mensagens em pouco tempo. Dá para enviar outra daqui a 5 minutos.",
  );
  await expect(write).toHaveAttribute("href", /^mailto:/);

  await send.click();
  await expect(alert).toContainText(
    "Estamos recebendo muitas mensagens agora. Tente de novo daqui a 20 minutos",
  );
  await expect(alert).not.toContainText("Você mandou");
  await expect(write).toHaveAttribute("href", /^mailto:/);
});
