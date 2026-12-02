import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * The developer docs, signed out: every guide answers in each language under
 * its own title, a heading id is a place a link can land, the Markdown copy
 * of a page is clean text, and a page that does not exist answers 404.
 *
 * The guides and titles are read from content/docs/(start), the files the
 * build compiled, so a guide added there is covered here without editing
 * this file.
 */

const START = path.join(process.cwd(), "content/docs/(start)");

const LANGS = [
  { lang: "pt-BR", suffix: "" },
  { lang: "en", suffix: ".en" },
  { lang: "es", suffix: ".es" },
] as const;

/** The guides in the order meta.json lists them, without the docs home. */
async function guides(): Promise<string[]> {
  const meta = JSON.parse(
    await readFile(path.join(START, "meta.json"), "utf8"),
  ) as { pages: string[] };
  return meta.pages.filter((slug) => slug !== "index");
}

/** A page's title from its front matter: the h1 the docs draw. */
async function titleOf(slug: string, suffix: string) {
  const text = await readFile(path.join(START, `${slug}${suffix}.mdx`), "utf8");
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const title = /^title:\s*(.+?)\s*$/m.exec(front)?.[1];
  if (!title) throw new Error(`${slug}${suffix}.mdx has no title`);
  return title.replace(/^"(.*)"$/, "$1");
}

for (const { lang, suffix } of LANGS)
  test(`every guide answers in ${lang} under its own title`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const slug of await guides()) {
      const address = `/${lang}/developers/docs/${slug}`;
      const response = await page.goto(address);
      expect(response?.status(), address).toBe(200);
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: await titleOf(slug, suffix),
          exact: true,
        }),
        address,
      ).toBeVisible();
    }
  });

test("a heading id is where a link lands", async ({ page }) => {
  await page.goto("/en/developers/docs/authentication#session-only");
  const heading = page.locator("#session-only");
  await expect(heading).toBeVisible();
  await expect(heading).toBeInViewport();
});

test("a page's Markdown copy keeps its headings and drops their ids", async ({
  request,
}) => {
  const answer = await request.get(
    "/api/docs/markdown?lang=en&slug=authentication",
  );
  expect(answer.status()).toBe(200);
  const text = await answer.text();
  expect(text).toContain("## Session-only routes");
  expect(text).not.toContain("[#");
});

test("a docs page that does not exist answers 404", async ({ request }) => {
  const answer = await request.get(
    "/en/developers/docs/resources/no-such-page",
  );
  expect(answer.status()).toBe(404);
});
