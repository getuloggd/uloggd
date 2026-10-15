import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * The developer docs, signed out: every Arcade page answers in each language
 * under its own title, a heading id is a place a link can land, the Markdown
 * copy of a page is clean text, the verifiers page carries the code of each
 * language it embeds and fits a phone, and the docs home leads to Arcade.
 *
 * The pages and titles are read from content/docs/arcade, the files the build
 * compiled, so a page added there is covered here without editing this file.
 */

const ARCADE = path.join(process.cwd(), "content/docs/arcade");

const LANGS = [
  { lang: "pt-BR", suffix: "" },
  { lang: "en", suffix: ".en" },
  { lang: "es", suffix: ".es" },
] as const;

/**
 * The whole verifiers the docs may embed, and a line each one contains, so
 * the Markdown copy can be checked for the code of every language included.
 */
const VERIFIER_MARKERS: Record<string, string> = {
  "packages/arcade-sdk/examples/python/uloggd_arcade.py":
    "def verify_identity_token",
  "packages/arcade-sdk/examples/go/arcade/arcade.go":
    "func (v *Verifier) VerifyIdentityToken",
  "packages/arcade-sdk/examples/dotnet/UloggdArcade.cs":
    "VerifyIdentityTokenAsync",
};

/** The Arcade tab's pages in the order its meta.json lists them; "index" is the tab itself. */
async function arcadePages(): Promise<string[]> {
  const meta = JSON.parse(
    await readFile(path.join(ARCADE, "meta.json"), "utf8"),
  ) as { pages: string[] };
  return meta.pages;
}

/** A page's title from its front matter: the h1 the docs draw. */
async function titleOf(slug: string, suffix: string) {
  const text = await readFile(
    path.join(ARCADE, `${slug}${suffix}.mdx`),
    "utf8",
  );
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const title = /^title:\s*(.+?)\s*$/m.exec(front)?.[1];
  if (!title) throw new Error(`${slug}${suffix}.mdx has no title`);
  return title.replace(/^"(.*)"$/, "$1");
}

function arcadeAddress(lang: string, slug: string) {
  return slug === "index"
    ? `/${lang}/developers/docs/arcade`
    : `/${lang}/developers/docs/arcade/${slug}`;
}

for (const { lang, suffix } of LANGS)
  test(`every Arcade page answers in ${lang} under its own title`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    for (const slug of await arcadePages()) {
      const address = arcadeAddress(lang, slug);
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
  await page.goto("/en/developers/docs/arcade/hosting#proof-file");
  const heading = page.locator("#proof-file");
  await expect(heading).toBeVisible();
  await expect(heading).toBeInViewport();
});

test("a page's Markdown copy keeps its headings and drops their ids", async ({
  request,
}) => {
  const answer = await request.get(
    "/api/docs/markdown?lang=en&slug=arcade/hosting",
  );
  expect(answer.status()).toBe(200);
  const text = await answer.text();
  expect(text).toContain("## The proof file");
  expect(text).not.toContain("[#");
});

test("the verifiers page's Markdown carries the code of each language it embeds", async ({
  request,
}) => {
  const source = await readFile(path.join(ARCADE, "verifiers.en.mdx"), "utf8");
  const embedded = [
    ...source.matchAll(/<include\b[^>]*>([^<#]+)(?:#[^<]*)?<\/include>/g),
  ].map((match) => match[1].trim());

  const answer = await request.get(
    "/api/docs/markdown?lang=en&slug=arcade/verifiers",
  );
  expect(answer.status()).toBe(200);
  const text = await answer.text();
  expect(text).toContain("## Refusal codes");
  expect(text).not.toContain("[#");
  // Copied from a page, code with carriage returns pastes as broken lines.
  expect(text).not.toContain("\r");
  for (const [file, marker] of Object.entries(VERIFIER_MARKERS))
    if (embedded.includes(file)) expect(text, file).toContain(marker);
});

for (const { lang } of LANGS)
  test(`the verifiers page fits a phone's width in ${lang}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(arcadeAddress(lang, "verifiers"));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll).toBeLessThanOrEqual(client);
  });

test("an Arcade docs page that does not exist answers 404", async ({
  request,
}) => {
  const answer = await request.get("/en/developers/docs/arcade/no-such-page");
  expect(answer.status()).toBe(404);
});

test("the docs home leads to the Arcade guides", async ({ page }) => {
  await page.goto("/pt-BR/developers/docs");
  const arcade = page
    .locator('a[href="/pt-BR/developers/docs/arcade"]')
    .filter({ visible: true });
  await expect(arcade.first()).toBeVisible();
});
