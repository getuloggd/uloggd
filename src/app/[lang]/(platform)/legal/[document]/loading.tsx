import { DocsBody, DocsPage } from "fumadocs-ui/layouts/docs/page";

/**
 * A legal document, waiting, in the docs frame it lands in: the title, the
 * introduction, the date line, then sections of paragraphs. It used to be the
 * sign-in form's card (a heading and three input bars), which is nothing like
 * an article.
 *
 * The "On this page" bar is the frame's own, as on the document: below
 * 1280px it is a 40px row over the article, and fumadocs only mounts it when
 * the index has entries, so with an empty index the article waited 40px
 * higher than it lands. It opens onto an empty index until the page arrives.
 */
export default function Loading() {
  return (
    <DocsPage toc={[]} tableOfContentPopover={{ enabled: true }}>
      <div className="grid gap-3" aria-busy="true" aria-hidden>
        <span className="skeleton-block h-9 w-[min(420px,75%)] rounded-8" />
        <span className="skeleton-block h-4 w-[min(600px,95%)] rounded-6" />
        <span className="skeleton-block h-4 w-[min(380px,60%)] rounded-6" />
        <span className="skeleton-block mt-1 h-3 w-40 rounded-4" />
      </div>
      <DocsBody aria-hidden>
        {Array.from({ length: 3 }, (_, section) => (
          <div className="mt-8 grid gap-2.5" key={section}>
            <span className="skeleton-block mb-1.5 h-5.5 w-[min(280px,60%)] rounded-6" />
            <span className="skeleton-block h-3.5 w-full rounded-4" />
            <span className="skeleton-block h-3.5 w-full rounded-4" />
            <span className="skeleton-block h-3.5 w-[92%] rounded-4" />
            <span className="skeleton-block h-3.5 w-[64%] rounded-4" />
          </div>
        ))}
      </DocsBody>
    </DocsPage>
  );
}
