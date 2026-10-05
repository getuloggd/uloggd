/**
 * A phone-width sweep: for each page, whether it scrolls sideways and which
 * elements run past the screen's edge, plus a full-page screenshot to look
 * at. Run against a running build:
 *
 *   npx tsx scripts/e2e/mobile-audit.mts http://localhost:3100 /pt-BR /pt-BR/search ...
 */
import { chromium, devices } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const [base, ...paths] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["Pixel 5"] });
await mkdir("test-results/mobile", { recursive: true });
for (const path of paths) {
  const page = await context.newPage();
  await page.goto(base + path, { waitUntil: "networkidle" }).catch(() => {});
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 1500 })
    .catch(() => {});
  await page.waitForTimeout(1200);
  const report = await page.evaluate(`(() => {
    const width = window.innerWidth;
    const offenders = [];
    for (const node of document.querySelectorAll("body *")) {
      const style = getComputedStyle(node);
      if (style.position === "fixed" || style.display === "none" || style.visibility === "hidden") continue;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      // Inside something that scrolls sideways on purpose (a shelf).
      let clipped = false;
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const ps = getComputedStyle(parent);
        if (/(auto|scroll|hidden|clip)/.test(ps.overflowX)) { clipped = true; break; }
      }
      if (clipped) continue;
      if (rect.right > width + 1 || rect.left < -1)
        offenders.push((node.tagName.toLowerCase() + "." + [...node.classList].slice(0, 2).join(".")) + " " + Math.round(rect.left) + ".." + Math.round(rect.right));
    }
    return {
      scrollsSideways: document.documentElement.scrollWidth > width + 1,
      scrollWidth: document.documentElement.scrollWidth,
      offenders: [...new Set(offenders)].slice(0, 8),
    };
  })()`);
  const name =
    path.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root";
  await page.screenshot({
    path: `test-results/mobile/${name}.png`,
    fullPage: true,
  });
  console.log(
    `${(report as { scrollsSideways: boolean }).scrollsSideways ? "OVERFLOW" : "ok      "} ${path}` +
      ((report as { offenders: string[] }).offenders.length
        ? "\n    " +
          (report as { offenders: string[] }).offenders.join("\n    ")
        : ""),
  );
  await page.close();
}
await browser.close();
