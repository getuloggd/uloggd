import { expandReference } from "@/features/docs/reference-tables";
import { source } from "@/features/docs/source";
import { hasLocale } from "@/shared/i18n/dictionaries";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A docs page as Markdown, for "Copiar página" and "Ver como Markdown", and
 * for the assistants a page can be opened in: `?lang=pt&slug=resources/lists`.
 * The text is the one kept in the build (source.config.ts), so nothing here
 * reads the content folder.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const lang = params.get("lang") ?? "";
  const slug = (params.get("slug") ?? "").split("/").filter(Boolean);
  const page = hasLocale(lang) ? source.getPage(slug, lang) : undefined;
  if (!page) return new Response("Not found\n", { status: 404 });
  const body = expandReference(
    lang as UiLang,
    await page.data.getText("processed"),
  );
  const text = `# ${page.data.title}\n\n${page.data.description ? `${page.data.description}\n\n` : ""}${body}`;
  return new Response(text, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
    },
  });
}
