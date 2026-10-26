import { source } from "@/features/docs/source";
import { ogImage, plainCard, plainOgImage } from "@/server/seo/og-card";
import { shareImage } from "@/server/seo/share-image";
import { docsCardSlug, docsEyebrow } from "@/server/seo/site-pages";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import type { UiLang } from "@/shared/i18n/ui-text";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; page: string };

/** The tab a page is under ("Começar", "Recursos", "Arcade"), by its tree. */
function sectionOf(lang: UiLang, url: string) {
  type Node = {
    type: string;
    name?: unknown;
    url?: string;
    index?: { url: string };
    children?: Node[];
  };
  const holds = (node: Node): boolean =>
    node.url === url ||
    node.index?.url === url ||
    (node.children ?? []).some(holds);
  const tree = source.getPageTree(lang) as unknown as { children: Node[] };
  const folder = tree.children.find(
    (node) => node.type === "folder" && holds(node),
  );
  return typeof folder?.name === "string" ? folder.name : null;
}

/**
 * The card of a page of the developer documentation: its title and words,
 * under the documentation's section. Not beside the page: the documentation
 * is one optional catch-all route, under which Next refuses a metadata image,
 * so each page names this address (`docsCardPath`). Reads only the
 * documentation in the build, so it is kept a day.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, page: key } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "page", lang, subject: `docs:${key}` },
    async () => {
      const slug = docsCardSlug(key);
      const page = slug ? source.getPage(slug, lang) : null;
      if (!page) return plainOgImage(plainCard(lang, docsEyebrow(lang)));
      const section = sectionOf(lang, page.url);
      return ogImage({
        eyebrow: section
          ? `${docsEyebrow(lang)} · ${section}`
          : docsEyebrow(lang),
        title: page.data.title ?? "uloggd",
        body: page.data.description ?? null,
      });
    },
    plainCard(lang, docsEyebrow(lang)),
  );
}
