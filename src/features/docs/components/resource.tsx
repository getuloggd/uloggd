import { RESOURCES } from "@/features/docs/api-reference";
import type { UiLang } from "@/shared/i18n/ui-text";
import { EndpointCard } from "./endpoint";

/**
 * Every endpoint of one resource, from the reference rather than from prose.
 *
 * A page that listed its endpoints by hand would drift from the routes, and
 * the drift would look like documentation. This reads the same file the
 * contract test reads, so an endpoint can only appear here by existing.
 */
export function Resource({ slug, lang }: { slug: string; lang: UiLang }) {
  const resource = RESOURCES.find((one) => one.slug === slug);
  if (!resource)
    throw new Error(`the documentation asks for a resource named ${slug}`);

  // One column that is never wider than the page (grid-cols-1 is
  // minmax(0, 1fr)): a card holds the page's width, and a wide table or
  // example scrolls inside its own box instead of pushing the card out.
  return (
    <div className="mt-2 grid grid-cols-1 gap-4.5">
      {resource.endpoints.map((endpoint) => (
        <EndpointCard
          key={endpoint.method + endpoint.path}
          endpoint={endpoint}
          lang={lang}
        />
      ))}
    </div>
  );
}
