import type { Metadata } from "next";
import { Mail } from "lucide-react";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/layouts/docs/page";
import { notFound } from "next/navigation";
import {
  getLegalContent,
  isLegalDocument,
  legalContentLocale,
} from "@/features/legal/legal-content";
import { getDictionary, hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { socialMetadata } from "@/server/seo/seo";
import { getSiteConfig } from "@/shared/constants/site-config";

type Props = PageProps<"/[lang]/legal/[document]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, document } = await params;
  if (!hasLocale(lang) || !isLegalDocument(document)) return {};
  const content = getLegalContent(lang, document);
  const description = content.intro.slice(0, 160);
  return {
    title: content.title,
    description,
    ...socialMetadata({
      lang,
      path: `/legal/${document}`,
      title: content.title,
      description,
      // The card beside this page (opengraph-image.tsx) answers.
      image: null,
    }),
  };
}

/** An anchor for a section, from its title: "3. Conteúdo e conduta" -> "3-conteudo-e-conduta". */
function sectionId(title: string) {
  return title
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export default async function LegalPage({ params }: Props) {
  const { lang, document } = await params;
  if (!hasLocale(lang) || !isLegalDocument(document)) notFound();
  const content = getLegalContent(lang, document);
  const translated = legalContentLocale(lang) === lang;
  const d = await getDictionary(lang);
  const toc = content.sections.map((section) => ({
    title: section.title,
    url: `#${sectionId(section.title)}`,
    depth: 2,
  }));

  return (
    <DocsPage toc={toc}>
      <DocsTitle>{content.title}</DocsTitle>
      <DocsDescription>{content.intro}</DocsDescription>
      <p className="legal-updated">{content.updated}</p>
      {!translated && (
        <p className="legal-untranslated" role="note">
          {tri(
            lang,
            "Este documento ainda não tem versão neste idioma; o texto abaixo é o original em inglês, que é a versão que vale.",
            "This document is not available in this language yet; the text below is the English original, which is the binding version.",
            "Este documento todavía no tiene versión en este idioma; el texto de abajo es el original en inglés, que es la versión vinculante.",
          )}
        </p>
      )}
      <DocsBody className="legal-content">
        {content.sections.map((section) => (
          <section key={section.title} id={sectionId(section.title)}>
            <h2>{section.title}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.bullets && (
              <ul>
                {section.bullets.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <aside className="legal-contact">
          <Mail size={18} aria-hidden />
          <div>
            <strong>{d.legalUi.help}</strong>
            <a href={`mailto:${getSiteConfig().contactEmail}`}>
              {getSiteConfig().contactEmail}
            </a>
          </div>
        </aside>
      </DocsBody>
    </DocsPage>
  );
}
