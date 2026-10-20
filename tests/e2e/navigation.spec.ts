import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

test("desktop sidebar resizes, persists and keeps collapse working", async ({
  page,
}, info) => {
  await page.goto("/pt-BR/search");
  const handle = page.getByRole("separator", {
    name: "Largura da barra lateral",
  });
  if (info.project.name.startsWith("mobile")) {
    await expect(handle).toBeHidden();
    return;
  }
  await expect(handle).toHaveAttribute("aria-valuenow", "232");
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(320, box.y + 100, { steps: 8 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", "320");
  await page.reload();
  await expect(handle).toHaveAttribute("aria-valuenow", "320");
  await expect
    .poll(async () => (await page.locator(".sidebar").boundingBox())?.width)
    .toBe(320);
  await page
    .getByRole("button", { name: /^(Recolher|Expandir) sidebar$/ })
    .click();
  await expect(handle).toBeHidden();
  await expect
    .poll(async () => (await page.locator(".sidebar").boundingBox())?.width)
    .toBe(64);
  await page
    .getByRole("button", { name: /^(Recolher|Expandir) sidebar$/ })
    .click();
  await expect(handle).toBeVisible();
  await expect
    .poll(async () => (await page.locator(".sidebar").boundingBox())?.width)
    .toBe(320);
  await handle.focus();
  await page.keyboard.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "232");
});

test("provider branding and verification controls follow the flat design", async ({
  page,
}) => {
  await page.goto("/pt-BR/login");
  const providers = page.getByRole("group", { name: "Continue com" });
  const twitch = providers.locator('[data-provider="twitch"]');
  await expect(twitch).toBeVisible();
  // The three providers share one row, the same width each.
  const boxes = await providers
    .locator("[data-provider]")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().toJSON()),
    );
  expect(boxes).toHaveLength(3);
  expect(new Set(boxes.map((box) => Math.round(box.top))).size).toBe(1);
  expect(Math.abs(boxes[0].width - boxes[2].width)).toBeLessThan(1);
  expect(
    await twitch.locator("svg").evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(145, 70, 255)");
  expect(
    await providers
      .locator('[data-provider="discord"] > svg')
      .evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(88, 101, 242)");
  expect(await twitch.evaluate((el) => getComputedStyle(el).boxShadow)).toBe(
    "none",
  );
  await page.goto("/pt-BR/verification");
  const apply = page.getByRole("link", { name: "Solicitar verificação" });
  await apply.hover();
  const style = await apply.evaluate((el) => {
    const css = getComputedStyle(el);
    return {
      text: css.textDecorationLine,
      color: css.color,
      shadow: css.boxShadow,
    };
  });
  expect(style).toEqual({
    text: "none",
    color: "rgb(255, 255, 255)",
    shadow: "none",
  });
  await expect(
    page
      .locator(".platform-footer")
      .getByRole("button", { name: "Configurações de cookies" }),
  ).toBeVisible();
});

test("sidebar identity aligns with the header and its divider reaches both edges", async ({
  page,
  context,
}, testInfo) => {
  // The account slot and its divider exist only for a signed-in reader,
  // and signed out the drawer shows Premiações locked, not as a link.
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const reader = await createAccount("sidebar");
  try {
    await signIn(context, reader);
    await page.goto("/pt-BR/search");

    if (testInfo.project.name.startsWith("mobile")) {
      await page.locator(".mobile-menu-button").click();
      const drawer = page.locator(".mobile-drawer nav");
      await expect(drawer).toBeVisible();
      await expect(
        drawer.getByRole("link", { name: "Premiações", exact: true }),
      ).toBeVisible();
      await expect(drawer.getByText("Carteira")).toHaveCount(0);
      // The mark at its top goes home and closes the menu, as its links do.
      await page
        .locator(".mobile-drawer")
        .getByRole("link", { name: "uloggd, página inicial" })
        .click();
      await expect(page).toHaveURL(/\/pt-BR$/);
      await expect(page.locator(".mobile-drawer")).toHaveCount(0);
      return;
    }

    await expect(
      page.locator('.sidebar a[aria-label="uloggd, página inicial"] img'),
    ).toBeVisible();
    await expect(
      page.locator('.sidebar a[aria-label="uloggd, página inicial"] span'),
    ).toHaveCount(0);
    const layout = await page.evaluate(() => {
      const sidebar = document
        .querySelector(".sidebar")!
        .getBoundingClientRect();
      const logo = document
        .querySelector('.sidebar a[aria-label="uloggd, página inicial"] img')!
        .getBoundingClientRect();
      const collapse = document
        .querySelector('button[aria-label$=" sidebar"]')!
        .getBoundingClientRect();
      const slot = document.querySelector(".sidebar [data-account]")!;
      const account = slot.getBoundingClientRect();
      const divider = getComputedStyle(slot, "::before");
      return {
        accountTop: account.top,
        logoCenter: logo.top + logo.height / 2,
        collapseCenter: collapse.top + collapse.height / 2,
        dividerLeft: account.left + Number.parseFloat(divider.left),
        dividerRight: account.right - Number.parseFloat(divider.right),
        dividerTop: account.top + Number.parseFloat(divider.top),
        sidebarLeft: sidebar.left,
        sidebarRight: sidebar.right,
      };
    });
    const handle = (await page
      .getByRole("separator", { name: "Largura da barra lateral" })
      .boundingBox())!;
    expect(handle.y).toBe(0);
    expect(handle.height).toBeGreaterThanOrEqual(
      await page.evaluate(() => innerHeight - 1),
    );
    expect(layout.logoCenter).toBe(32);
    expect(layout.collapseCenter).toBe(32);
    expect(
      Math.abs(layout.dividerLeft - layout.sidebarLeft),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(layout.dividerRight - layout.sidebarRight),
    ).toBeLessThanOrEqual(1);
    expect(layout.accountTop - layout.dividerTop).toBeGreaterThanOrEqual(8);
  } finally {
    await destroyAccount(reader);
  }
});

test("header joins the sidebar and viewport without floating chrome", async ({
  page,
}, testInfo) => {
  await page.goto("/pt-BR/search");
  const mobile = testInfo.project.name.startsWith("mobile");
  const header = page.locator(mobile ? ".mobile-header" : ".content-header");
  await expect(header).toBeVisible();

  const geometry = async () =>
    page.evaluate(
      (selector) => {
        const element = document.querySelector<HTMLElement>(selector)!;
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          left: box.left,
          right: box.right,
          top: box.top,
          sidebarRight: document
            .querySelector(".sidebar")!
            .getBoundingClientRect().right,
          contentRight: document
            .querySelector(".platform-content")!
            .getBoundingClientRect().right,
          radius: style.borderRadius,
          shadow: style.boxShadow,
          bottomBorder: style.borderBottomWidth,
        };
      },
      mobile ? ".mobile-header" : ".content-header",
    );

  const initial = await geometry();
  expect(initial.top).toBe(0);
  expect(initial.left).toBe(mobile ? 0 : initial.sidebarRight);
  expect(initial.right).toBe(initial.contentRight);
  expect(initial.radius).toBe("0px");
  expect(initial.shadow).toBe("none");
  expect(initial.bottomBorder).toBe("1px");

  if (!mobile) {
    await page.getByRole("button", { name: "Recolher sidebar" }).click();
    await expect.poll(async () => (await geometry()).left).toBe(64);
    const collapsed = await geometry();
    expect(collapsed.left).toBe(collapsed.sidebarRight);
    expect(collapsed.right).toBe(collapsed.contentRight);
  }
});

test("conceals and reveals the adaptive header without shifting the page", async ({
  page,
}, testInfo) => {
  await page.goto("/pt-BR/search");
  await expect(
    page.locator('.catalog-search-page[data-hydrated="true"]'),
  ).toBeVisible({ timeout: 12_000 });

  const mobile = testInfo.project.name.startsWith("mobile");
  const header = page.locator(mobile ? ".mobile-header" : ".content-header");
  await expect(header).toHaveAttribute("data-scroll-hidden", "false");

  await page.evaluate(() => window.scrollTo({ top: 700, behavior: "instant" }));
  if (mobile) {
    // The route can finish hydrating just after the first scroll event. A
    // second downward movement checks the mounted header's actual behavior.
    await expect
      .poll(async () => {
        if ((await header.getAttribute("data-scroll-hidden")) === "true")
          return true;
        await page.evaluate(() =>
          window.scrollBy({ top: 24, behavior: "instant" }),
        );
        return (await header.getAttribute("data-scroll-hidden")) === "true";
      })
      .toBe(true);
  } else {
    await expect(header).toHaveAttribute("data-scroll-hidden", "true");
  }

  await page.evaluate(() => window.scrollBy({ top: -80, behavior: "instant" }));
  await expect(header).toHaveAttribute("data-scroll-hidden", "false");

  if (!mobile) {
    await page.evaluate(() =>
      window.scrollBy({ top: 100, behavior: "instant" }),
    );
    await expect(header).toHaveAttribute("data-scroll-hidden", "true");
    await page.mouse.move(600, 2);
    await expect(header).toHaveAttribute("data-scroll-hidden", "false");
  } else {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(header).toHaveAttribute("data-scroll-hidden", "false");

    const box = await header.boundingBox();
    expect(box).not.toBeNull();
    await page.touchscreen.tap(
      box!.x + box!.width / 2,
      box!.y + box!.height / 2,
    );
    await page.evaluate(() =>
      window.scrollTo({ top: 700, behavior: "instant" }),
    );
    await expect(header).toHaveAttribute("data-scroll-hidden", "true");
  }
});
