"use client";
import { useEffect, useState } from "react";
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
  SearchX,
  X,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
} from "lucide-react";
import { useApi } from "@/shared/hooks/use-api";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import {
  GameResultSkeleton,
  GameRowButton,
} from "@/features/catalog/components/game-result";
import {
  GamePickerBody,
  GamePickerNote,
  GamePickerSearch,
  GamePickerSection,
  gamePickerHeightClass,
  useGamePickerKeys,
} from "@/features/catalog/components/game-picker-frame";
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
  const { fieldRef, listRef, onFieldKeyDown, onListKeyDown } =
    useGamePickerKeys();
  function changePage(next: number) {
    setPage(next);
    listRef.current?.scrollTo({ top: 0, behavior: "smooth" });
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
        {/* Flush: the search and the results carry their own inset. */}
        <Dialog.Content
          className={cn(
            dialogPopupClass({ size: "lg", inset: "flush" }),
            gamePickerHeightClass,
          )}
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
          <GamePickerSearch
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            lang={lang}
            ref={fieldRef}
            onKeyDown={onFieldKeyDown}
            label={tri(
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
          >
            <p className="m-0 text-12 text-muted">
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
          </GamePickerSearch>
          <GamePickerBody
            listRef={listRef}
            onKeyDown={onListKeyDown}
            busy={pool.loading || catalog.loading}
          >
            {!!pool.error && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={pool.reload} />
              </div>
            )}
            {!!catalog.error && unrestricted && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={catalog.reload} />
              </div>
            )}
            {(pool.loading || catalog.loading) && !games.length ? (
              <GameResultSkeleton rows={6} />
            ) : (
              games.length > 0 && (
                <GamePickerSection
                  label={
                    unrestricted
                      ? t.games
                      : tri(lang, "Elegíveis", "Eligible", "Elegibles")
                  }
                  count={games.length}
                >
                  {games.map((g) => (
                    <li key={g.id}>
                      <GameRowButton
                        name={g.name}
                        coverUrl={g.coverUrl}
                        details={catalog.details.get(g.id)}
                        lang={lang}
                        disabled={full}
                        aria-label={`${tri(lang, "Indicar", "Nominate", "Nominar")} ${g.name}`}
                        onClick={() => onAdd(g)}
                        state="add"
                      />
                    </li>
                  ))}
                </GamePickerSection>
              )
            )}
            {catalog.loading && games.length > 0 && (
              <p role="status" className="m-0 px-2 py-3 text-12 text-muted">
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
                <GamePickerNote icon={<SearchX size={18} />} status>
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
                </GamePickerNote>
              )}
          </GamePickerBody>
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
