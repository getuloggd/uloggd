import { expect, test } from "@playwright/test";

/**
 * What the uptime monitor and a visitor see: the health endpoints' exact
 * contract on the running build, and the footer's status pill.
 */
test("the process health check is a fresh two-field ok", async ({
  request,
}) => {
  const response = await request.get("/api/health?probe=1");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.json();
  expect(Object.keys(body).sort()).toEqual(["status", "timestamp"]);
  expect(body.status).toBe("ok");
  expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
});

test("dependency checks answer with the same contract", async ({ request }) => {
  for (const path of ["/api/health/auth", "/api/health/catalog"]) {
    const response = await request.get(path);
    // 200 or 503 depending on the local dependency, never anything else.
    expect([200, 503]).toContain(response.status());
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["status", "timestamp"]);
    expect(body.status).toBe(response.status() === 200 ? "ok" : "unavailable");
  }
});

test("the footer links its status pill to the status page", async ({
  page,
}) => {
  await page.goto("/pt-BR/search");
  const link = page.locator(".platform-footer .system-status-link");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", "https://status.uloggd.com");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  const state = await link.getAttribute("data-state");
  expect([
    "operational",
    "degraded",
    "downtime",
    "maintenance",
    "unknown",
  ]).toContain(state);
  await expect(link).toHaveAttribute(
    "aria-label",
    /Abre a página de status em uma nova aba\.$/,
  );
  // The pill stays inside the screen on every width.
  await link.scrollIntoViewIfNeeded();
  const box = (await link.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  // Reachable by keyboard.
  await link.focus();
  await expect(link).toBeFocused();
});
