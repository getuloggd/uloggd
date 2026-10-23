import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-sections";
import { privatePageMetadata } from "@/server/seo/seo";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { RichTextHarness, type HarnessField } from "./rich-text-harness";

export const metadata = privatePageMetadata;

// Here rather than beside the harness: a value a server component imports
// from a "use client" module is a client reference, not the value.
const FIELDS: HarnessField[] = [
  "review",
  "showcase",
  "comment",
  "bio",
  "thought",
];

/**
 * The rich text editors on one page, for the browser tests
 * (docs/architecture/rich-text.md, phase 1): the full editor for a review
 * and, in a dialog, for the showcase; the compact field for a comment, a
 * bio and a thought. Each sends what a real form would and shows it.
 *
 * It exists only under `ULOGGD_E2E=1`. Anywhere else the proxy does not know
 * the segment and answers a real 404 before this runs; `notFound()` here is
 * the second lock. A query parameter named after a field (`?review=...`)
 * is that field's starting text.
 */
export default async function RichTextHarnessPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!E2E_ENABLED) notFound();
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  const initial = Object.fromEntries(
    FIELDS.map((field) => {
      const value = query[field];
      return [field, typeof value === "string" ? value : ""];
    }),
  ) as Record<HarnessField, string>;
  return (
    <main className="grid w-full min-w-0 gap-8 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18">
      <PageHeader
        title={tri(
          lang,
          "Editores de texto",
          "Text editors",
          "Editores de texto",
        )}
        lead={tri(
          lang,
          "Página dos testes do navegador. Cada campo envia o texto como ele seria salvo.",
          "A page for the browser tests. Each field sends its text as it would be saved.",
          "Página de las pruebas del navegador. Cada campo envía el texto como se guardaría.",
        )}
      />
      <RichTextHarness lang={lang} initial={initial} />
    </main>
  );
}
