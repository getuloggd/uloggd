import { expect, test } from "@playwright/test";

test("the game media viewer shows details and navigates the gallery", async ({
  page,
}) => {
  await page.goto("/pt-BR/game/e2e-game-1");
  await page.getByRole("tab", { name: "Mídia" }).click();
  await page.getByRole("button", { name: "Abrir imagem 1" }).click();

  const viewer = page.getByRole("dialog", { name: "Galeria do jogo" });
  await expect(viewer).toBeVisible();
  await expect(viewer.locator(".media-lightbox-caption")).toContainText(
    "Captura 1",
  );
  await viewer.getByRole("button", { name: "Próxima imagem" }).click();
  await expect(viewer.locator(".media-lightbox-caption")).toContainText(
    "Arte 2",
  );
  await viewer.getByRole("button", { name: "Ampliar imagem" }).click();
  await expect(viewer.locator(".media-lightbox-stage")).toHaveAttribute(
    "data-zoomed",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
});

test("the overview previews the media and the open tab lives in the address", async ({
  page,
}) => {
  await page.goto("/pt-BR/game/e2e-game-1");
  const preview = page.getByRole("region", { name: "Mídia" });
  await preview.getByRole("button", { name: "Abrir Arte 2" }).click();
  const viewer = page.getByRole("dialog", { name: "Galeria do jogo" });
  await expect(viewer.locator(".media-lightbox-caption")).toContainText(
    "Arte 2",
  );
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();

  // "Ver tudo" opens the media tab, and the address says so: a reload (or a
  // link someone was sent) lands on the same tab.
  await preview.getByRole("button", { name: "Ver tudo" }).click();
  const mediaTab = page.getByRole("tab", { name: "Mídia" });
  await expect(mediaTab).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/[?&]tab=media\b/);
  await page.reload();
  await expect(mediaTab).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: "Abrir imagem 1" }),
  ).toBeVisible();

  // Back on the overview, the parameter goes away.
  await page.getByRole("tab", { name: "Visão geral" }).click();
  await expect(page).not.toHaveURL(/[?&]tab=/);
});
