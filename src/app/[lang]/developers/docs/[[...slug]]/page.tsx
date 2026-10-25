import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  DocsPage,
  DocsBody,
  DocsTitle,
  DocsDescription,
} from "fumadocs-ui/layouts/notebook/page";
import { PageActions } from "@/features/docs/components/page-actions";
import { getMDXComponents } from "@/features/docs/mdx-components";
import { source } from "@/features/docs/source";
import type { UiLang } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { socialMetadata } from "@/server/seo/seo";
import { docsCardPath, docsEyebrow } from "@/server/seo/site-pages";

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug?: string[] }>;
}): Promise<Metadata> {
  const { lang, slug } = await params;
  const page = source.getPage(slug, lang);
  if (!page || !hasLocale(lang)) return {};
  const title = page.data.title;
  const description = page.data.description ?? "";
  // The whole bundle, as every other page has: it returned the title and
  // description alone, so the page inherited the layout's `og:title`
  // ("uloggd") and `og:url` (the locale's home), and had no canonical. The
  // card is the page's own (docsCardPath, by its slug).
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/developers/docs${slug?.length ? `/${slug.join("/")}` : ""}`,
      title,
      description,
      type: "article",
      image: docsCardPath(lang, slug),
      imageAlt: `${title} · ${docsEyebrow(lang)} · uloggd`,
    }),
  };
}

export default async function DocsSection({
  params,
}: {
  params: Promise<{ lang: string; slug?: string[] }>;
}) {
  const { lang, slug } = await params;
  const page = source.getPage(slug, lang);
  if (!page) notFound();

  const MDX = page.data.body;

  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <DocsTitle>{page.data.title}</DocsTitle>
        <PageActions lang={lang as UiLang} slug={(slug ?? []).join("/")} />
      </div>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX components={getMDXComponents(lang as UiLang)} />
      </DocsBody>
    </DocsPage>
  );
}
