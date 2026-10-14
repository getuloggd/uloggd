"use client";

import { ChevronDown, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type {
  DirectoryItem,
  DirectoryResponse,
} from "@/features/arcade/contracts";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { secondaryActionClass } from "@/components/shared/page-sections";
import { DirectoryCard, directoryGridClass } from "./directory-card";
import { DIRECTORY_PAGE_SIZE } from "./store-words";

/**
 * The games after the first page, appended under it. The first page is the
 * server's, so the directory is readable before any script runs; this only
 * asks for the next cursor when the reader wants more.
 */
export function DirectoryMore({
  lang,
  query,
  cursor,
}: {
  lang: UiLang;
  query: string;
  cursor: string;
}) {
  const [items, setItems] = useState<DirectoryItem[]>([]);
  const [next, setNext] = useState<string | null>(cursor);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function more() {
    if (!next || pending) return;
    setPending(true);
    setFailed(false);
    const params = new URLSearchParams({
      cursor: next,
      limit: String(DIRECTORY_PAGE_SIZE),
    });
    if (query) params.set("q", query);
    try {
      const page = await api.get<DirectoryResponse>(`/arcade/apps?${params}`);
      setItems((current) => [...current, ...page.data]);
      setNext(page.next);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {items.length > 0 && (
        <ul className={directoryGridClass}>
          {items.map((item) => (
            <DirectoryCard key={item.slug} item={item} lang={lang} />
          ))}
        </ul>
      )}
      {next && (
        <div className="flex flex-col items-center gap-2">
          {failed && (
            <p className="m-0 text-12 text-danger" role="alert">
              {tri(
                lang,
                "Não foi possível carregar mais jogos. Tente de novo.",
                "Could not load more games. Try again.",
                "No se pudieron cargar más juegos. Inténtalo de nuevo.",
              )}
            </p>
          )}
          <button
            type="button"
            className={secondaryActionClass}
            onClick={() => void more()}
            disabled={pending}
            data-ui
          >
            {pending ? (
              <LoaderCircle className="spin" size={15} aria-hidden />
            ) : (
              <ChevronDown size={15} aria-hidden />
            )}
            {tri(lang, "Mais jogos", "More games", "Más juegos")}
          </button>
        </div>
      )}
    </>
  );
}
