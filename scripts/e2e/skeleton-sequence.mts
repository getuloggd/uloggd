/**
 * Measures what a visitor sees while a page loads: every distinct placeholder
 * the page shows on the way to its content, in order, and the layout shift
 * (CLS) along the way. Navigation is client-side, the way a click moves
 * between pages, starting from a page that is already loaded.
 *
 *   npx tsx scripts/e2e/skeleton-sequence.mts http://localhost:3100 /pt-BR/lists/abc ...
 *
 * A healthy page shows at most one placeholder per region and then the
 * content: "A -> content". "A -> B -> content" is the alternation to fix.
 */
import { chromium } from "@playwright/test";

const [base, ...paths] = process.argv.slice(2);
if (!base || !paths.length) {
  console.error("usage: skeleton-sequence.mts <base url> <path>...");
  process.exit(1);
}

const browser = await chromium.launch();
const results = [];
for (const target of paths) {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
  });
  await page
    .goto(`${base}/pt-BR/settings`, { waitUntil: "networkidle" })
    .catch(() => {});
  await page.addScriptTag({
    content: `
      window.__frames = [];
      window.__shift = 0;
      window.__sources = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          window.__shift += entry.value;
          for (const source of entry.sources || []) {
            const node = source.node;
            if (!node || node.nodeType !== 1) continue;
            window.__sources.push(
              node.tagName.toLowerCase() + "." + [...node.classList].slice(0, 2).join(".") +
              " y " + Math.round(source.previousRect.y) + "->" + Math.round(source.currentRect.y) +
              " (" + entry.value.toFixed(3) + ")",
            );
          }
        }
      }).observe({ type: "layout-shift", buffered: false });
      const signature = () => {
        const nodes = document.querySelectorAll(
          'main [aria-busy="true"], main [class*="skeleton"], main [class*="-loading"]',
        );
        const names = new Set();
        for (const node of nodes) {
          const cls = [...node.classList].filter(
            (c) => /skeleton|loading/.test(c) && c !== "skeleton-block",
          );
          if (cls.length) names.add(cls.sort().join("."));
        }
        return [...names].sort().join(" + ") || "content";
      };
      let last = "";
      const tick = () => {
        const now = signature();
        if (now !== last) {
          window.__frames.push({ at: Math.round(performance.now()), what: now });
          last = now;
        }
      };
      new MutationObserver(tick).observe(document.documentElement, {
        subtree: true, childList: true, attributes: true, attributeFilter: ["class", "aria-busy"],
      });
      window.__mark = () => { window.__frames = []; window.__shift = 0; window.__sources = []; last = ""; tick(); };
    `,
  });
  await page.evaluate(() =>
    (window as unknown as { __mark: () => void }).__mark(),
  );
  const started = Date.now();
  await page.evaluate((href) => {
    const next = (
      window as unknown as { next?: { router?: { push: (h: string) => void } } }
    ).next;
    if (next?.router) next.router.push(href);
    else location.href = href;
  }, target);
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  const { frames, shift, sources } = await page.evaluate(() => ({
    frames: (window as unknown as { __frames: { at: number; what: string }[] })
      .__frames,
    shift: (window as unknown as { __shift: number }).__shift,
    sources: (window as unknown as { __sources: string[] }).__sources,
  }));
  const states = frames
    .map((frame) => frame.what)
    .filter((what) => what !== "content");
  // A later placeholder that only drops parts of the earlier one is the same
  // skeleton handing over piece by piece. One that brings in a placeholder the
  // page was not showing is an alternation.
  let swaps = 0;
  for (let index = 1; index < states.length; index++) {
    const before = new Set(states[index - 1].split(" + "));
    if (states[index].split(" + ").some((part) => !before.has(part))) swaps++;
  }
  const placeholders = swaps + (states.length ? 1 : 0);
  results.push({
    path: target,
    ms: Date.now() - started,
    sequence: frames.map((frame) => frame.what).join("  ->  "),
    distinctPlaceholders: placeholders,
    cls: Math.round(shift * 1000) / 1000,
    sources: [...new Set(sources)].slice(0, 4),
  });
  await page.close();
}
await browser.close();
for (const row of results)
  console.log(
    `${row.distinctPlaceholders > 1 || row.cls > 0.1 ? "FIX " : "ok  "} ${row.path}  cls=${row.cls}  skeletons=${row.distinctPlaceholders}
      ${row.sequence}` +
      (row.sources.length
        ? `
      shifts: ${row.sources.join(" | ")}`
        : ""),
  );
