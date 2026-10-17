"use client";
import { useRef, useEffect, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterBarClass,
  dialogHeaderBarClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  Plus,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
} from "lucide-react";
import { SafeImage } from "@/features/media/components/safe-image";
import { useApi } from "@/shared/hooks/use-api";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { emptyStateClass } from "@/components/shared/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { AwardCategory, AwardGame } from "@/features/awards/awards";

export function AwardNomineePicker({
  awardId,
  category,
  unrestricted,
  disabled,
  onAdd,
  lang,
}: {
  awardId: string;
  category: AwardCategory;
  unrestricted: boolean;
  disabled: boolean;
  onAdd: (game: AwardGame) => void;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const results = useRef<HTMLDivElement>(null);
  function changePage(next: number) {
    setPage(next);
    results.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const pool = useApi<{ data: AwardGame[]; has_more: boolean }>(
    open
      ? `/awards/${awardId}/eligible?q=${encodeURIComponent(term)}&page=${page}`
      : null,
    { keepPrevious: true },
  );
  const catalog = useCatalogSearch(query, open && unrestricted);
  const chosen = new Set(category.nominees);
  const combined = new Map((pool.payload?.data ?? []).map((g) => [g.id, g]));
  for (const g of catalog.results)
    combined.set(g.igdbId, {
      id: g.igdbId,
      name: g.name,
      slug: g.slug,
      coverUrl: g.coverUrl,
    });
  // Alphabetical, whichever source a game came from.
  const games = [...combined.values()]
    .filter(
      (g) =>
        !chosen.has(g.id) &&
        g.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) =>
      a.name.localeCompare(b.name, lang, {
        sensitivity: "base",
        numeric: true,
      }),
    );
  const full = category.nominees.length >= category.max_nominees;
  const title = tri(
    lang,
    "Escolher indicados",
    "Choose nominees",
    "Elegir nominados",
  );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setPage(1);
        }
      }}
    >
      <Dialog.Trigger disabled={disabled || full} className="awards-button">
        <Plus size={15} />
        {tri(lang, "Adicionar indicado", "Add nominee", "Añadir nominado")}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        {/* Flush: the search, the results and the empty line carry their
            own 20px inset. */}
        <Dialog.Content
          className={dialogPopupClass({ size: "lg", inset: "flush" })}
        >
          <header className={dialogHeaderBarClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>{title}</Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {category.name} · {category.nominees.length}/
                {category.max_nominees}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <label className="awards-search">
            <Search size={16} />
            <input
              aria-label={tri(
                lang,
                "Buscar jogo para indicar",
                "Search game to nominate",
                "Buscar juego para nominar",
              )}
              placeholder={tri(
                lang,
                "Buscar jogo...",
                "Search game...",
                "Buscar juego...",
              )}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <p className="awards-help px-5 pb-3">
            {unrestricted
              ? tri(
                  lang,
                  "Sua biblioteca e o catálogo do site.",
                  "Your library and the site's catalogue.",
                  "Tu biblioteca y el catálogo del sitio.",
                )
              : tri(
                  lang,
                  "Somente os jogos permitidos pelas regras desta edição.",
                  "Only games allowed by this edition's rules.",
                  "Solo los juegos permitidos por las reglas de esta edición.",
                )}
          </p>
          {!!pool.error && (
            <div className="mx-5 mb-4">
              <LoadError lang={lang} onRetry={pool.reload} />
            </div>
          )}
          {!!catalog.error && unrestricted && (
            <div className="mx-5 mb-4">
              <LoadError lang={lang} onRetry={catalog.reload} />
            </div>
          )}
          {(pool.loading || catalog.loading) && !games.length ? (
            <div className="awards-picker-grid" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <div className="awards-picker-loading" key={i}>
                  <span className="skeleton-block awards-nominee-cover" />
                  <span className="skeleton-block" />
                  <span className="skeleton-block" />
                </div>
              ))}
            </div>
          ) : (
            <div
              className="awards-picker-grid"
              ref={results}
              aria-busy={pool.loading || catalog.loading}
            >
              {games.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  disabled={full}
                  aria-label={`${tri(lang, "Indicar", "Nominate", "Nominar")} ${g.name}`}
                  onClick={() => onAdd(g)}
                >
                  <span className="awards-nominee-cover">
                    <SafeImage src={g.coverUrl} alt="" fill sizes="120px" />
                    {/* The action, on the cover it applies to, rather than a
                        loose plus sign under the title. */}
                    <span className="awards-picker-add" aria-hidden>
                      <Plus size={15} />
                    </span>
                  </span>
                  <strong>{g.name}</strong>
                </button>
              ))}
            </div>
          )}
          {catalog.loading && (
            <p role="status" className="awards-help">
              {tri(
                lang,
                "Buscando no catálogo...",
                "Searching the catalogue...",
                "Buscando en el catálogo...",
              )}
            </p>
          )}
          {!pool.loading &&
            !catalog.loading &&
            !games.length &&
            !pool.error &&
            !catalog.error && (
              <p
                className={emptyStateClass({
                  variant: "inline",
                  className: "mx-5 mt-1 mb-5",
                })}
              >
                {full
                  ? tri(
                      lang,
                      "Limite de indicados atingido.",
                      "Nominee limit reached.",
                      "Límite de nominados alcanzado.",
                    )
                  : tri(
                      lang,
                      "Nenhum jogo encontrado. Tente outra busca ou revise sua lista base.",
                      "No games found. Try another search or review the source list.",
                      "No se encontraron juegos. Prueba otra búsqueda o revisa la lista base.",
                    )}
              </p>
            )}
          <footer className={cn(dialogFooterBarClass, "flex-row justify-end")}>
            <button
              type="button"
              className={dialogActionClass()}
              data-ui
              disabled={page === 1 || pool.loading}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft size={16} />
              {t.previous}
            </button>
            <button
              type="button"
              className={dialogActionClass()}
              data-ui
              disabled={!pool.payload?.has_more || pool.loading}
              onClick={() => changePage(page + 1)}
            >
              {t.next}
              {pool.loading ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <ChevronRight size={16} />
              )}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
