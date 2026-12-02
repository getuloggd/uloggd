"use client";

import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { LoadError } from "@/components/ui/load-error";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { readGameResultDetails } from "@/features/catalog/game-result-details";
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
import { Plus, Search, SearchX } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/shared/api/api-client";
import { useApi } from "@/shared/hooks/use-api";
import { useMemo, useState } from "react";
import type { LibraryGame } from "@/features/library/server/library-pool";
import type { TierlistGame } from "@/features/tierlists/tierlists";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * Adds games to a collection or ranking.
 *
 * Opening the dialog loads the library once, then filters it in memory.
 * Typing also searches the catalogue for games outside that library. Both
 * are drawn as the shared result rows (`GameRowButton`), the catalogue's
 * with what tells same-named entries apart; pressing a row adds it, and the
 * row then says the game is in the list.
 */
export function ListAddGame({
  listId,
  inListIds,
  lang,
}: {
  listId: string;
  inListIds: number[];
  lang: UiLang;
}) {
  // The owner's library, asked for by this field when editing opens rather
  // than by the page on the server: it used to be why switching to editing
  // drew the whole page again. The catalogue search works while it loads.
  const [open, setOpen] = useState(false);
  const library = useApi<{ data: LibraryGame[] }>(
    open ? "/library/pool" : null,
  );
  const pool = useMemo(() => {
    const used = new Set(inListIds);
    return (library.payload?.data ?? []).filter(
      (game) => !used.has(game.igdbId),
    );
  }, [library.payload, inListIds]);
  const t = uiText(lang);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [addingId, setAddingId] = useState<number | null>(null);
  const [added, setAdded] = useState<number[]>([]);
  const [error, setError] = useState(false);
  const catalogSearch = useCatalogSearch(query, open);
  const { results: catalog, loading: searching } = catalogSearch;
  const { fieldRef, listRef, onFieldKeyDown, onListKeyDown } =
    useGamePickerKeys();

  const matches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return pool;
    return pool.filter((game) => game.name.toLowerCase().includes(normalized));
  }, [pool, query]);

  const shortTerm = query.trim().length < 2;
  const catalogMatches = useMemo(() => {
    if (shortTerm) return [];
    const known = new Set([...pool.map((game) => game.igdbId), ...inListIds]);
    return catalog.filter((game) => !known.has(game.igdbId));
  }, [catalog, pool, inListIds, shortTerm]);

  async function add(game: TierlistGame | LibraryGame) {
    if (addingId !== null) return;
    setAddingId(game.igdbId);
    setError(false);
    try {
      await api.post(`/lists/${listId}/items`, {
        igdb_id: game.igdbId,
        game_slug: game.slug,
      });
      setAdded((current) => [...current, game.igdbId]);
      router.refresh();
    } catch {
      setError(true);
    }
    setAddingId(null);
  }

  // Only what was added in this session: the pool already leaves out what the
  // list held when the page drew it, and the refresh that would redraw the
  // list with the new game has not landed yet.
  const inList = new Set(added);
  const loadingLibrary = library.loading && !library.payload;

  function row(game: TierlistGame | LibraryGame, from: "library" | "catalog") {
    const there = inList.has(game.igdbId);
    return (
      <li key={`${from}-${game.igdbId}`}>
        <GameRowButton
          data-from={from}
          name={game.name}
          coverUrl={game.coverUrl}
          fallbackUrl={game.fallbackUrl}
          details={
            from === "catalog"
              ? catalogSearch.details.get(game.igdbId)
              : readGameResultDetails(game)
          }
          lang={lang}
          disabled={there || addingId !== null}
          onClick={() => void add(game)}
          state={there ? "added" : addingId === game.igdbId ? "busy" : "add"}
          stateLabel={
            there
              ? tri(lang, "Na lista", "In list", "En la lista")
              : tri(lang, "Adicionar", "Add", "Añadir")
          }
        />
      </li>
    );
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setError(false);
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button type="button" className="list-add-game-trigger">
          <Plus size={15} />{" "}
          {tri(lang, "Adicionar jogos", "Add games", "Añadir juegos")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={cn(
            editorDialogClass({ className: "list-add-game-dialog" }),
            gamePickerHeightClass,
          )}
          aria-describedby={undefined}
        >
          <EditorDialogHeader
            title={tri(lang, "Adicionar jogos", "Add games", "Añadir juegos")}
            closeLabel={t.close}
          />
          <GamePickerSearch
            value={query}
            onChange={setQuery}
            lang={lang}
            ref={fieldRef}
            onKeyDown={onFieldKeyDown}
            label={tri(
              lang,
              "Buscar jogos para adicionar",
              "Search games to add",
              "Buscar juegos para añadir",
            )}
            placeholder={tri(
              lang,
              "Buscar na biblioteca e no catálogo",
              "Search your library and the catalog",
              "Buscar en la biblioteca y el catálogo",
            )}
          >
            {error && (
              <p className="m-0 text-12 text-danger" role="alert">
                {tri(
                  lang,
                  "Não foi possível adicionar.",
                  "Could not add.",
                  "No se pudo añadir.",
                )}
              </p>
            )}
          </GamePickerSearch>
          <GamePickerBody
            listRef={listRef}
            onKeyDown={onListKeyDown}
            busy={loadingLibrary || (!shortTerm && searching)}
          >
            {library.error != null && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={library.reload} />
              </div>
            )}
            {loadingLibrary ? (
              <GameResultSkeleton rows={4} />
            ) : (
              matches.length > 0 && (
                <GamePickerSection
                  label={tri(
                    lang,
                    "Na sua biblioteca",
                    "In your library",
                    "En tu biblioteca",
                  )}
                  count={matches.length}
                >
                  {matches.map((game) => row(game, "library"))}
                </GamePickerSection>
              )
            )}
            {catalogMatches.length > 0 && (
              <GamePickerSection
                label={tri(
                  lang,
                  "Do catálogo",
                  "From the catalog",
                  "Del catálogo",
                )}
                count={catalogMatches.length}
              >
                {catalogMatches.map((game) => row(game, "catalog"))}
              </GamePickerSection>
            )}
            {searching && !shortTerm && !catalogMatches.length && (
              <GameResultSkeleton rows={3} />
            )}
            {catalogSearch.error && (
              <div className="px-2 py-2">
                <LoadError lang={lang} onRetry={catalogSearch.reload} />
              </div>
            )}
            {!catalogSearch.error &&
              library.error == null &&
              !loadingLibrary &&
              (!searching || shortTerm) &&
              !matches.length &&
              !catalogMatches.length &&
              (shortTerm ? (
                <GamePickerNote icon={<Search size={18} />}>
                  {tri(
                    lang,
                    "Digite para buscar em todo o catálogo.",
                    "Type to search the whole catalog.",
                    "Escribe para buscar en todo el catálogo.",
                  )}
                </GamePickerNote>
              ) : (
                <GamePickerNote icon={<SearchX size={18} />} status>
                  {tri(
                    lang,
                    "Nenhum jogo encontrado.",
                    "No game found.",
                    "Ningún juego encontrado.",
                  )}
                </GamePickerNote>
              ))}
          </GamePickerBody>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
