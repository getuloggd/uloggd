"use client";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogFooterBarClass,
} from "@/components/ui/dialog-skin";
import { EditorDialogHeader } from "@/components/shared/editor-dialog";
import { editorDialogClass } from "@/components/shared/editor-dialog-class";
import { eyebrowClass } from "@/components/ui/eyebrow";
import {
  ArrowUpRight,
  Check,
  Grid3x3,
  Layers3,
  ListOrdered,
  LoaderCircle,
  Plus,
  Search,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError, settle } from "@/shared/api/api-client";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { Visibility } from "@/features/privacy/visibility";
import { BINGO_GAMES } from "@/features/lists/lists-types";
import { cn } from "@/shared/utils/utils";

export type GameListOption = {
  id: string;
  publicId?: string;
  name: string;
  containsGame: boolean;
  /** The row holding this game in the list, which removing it addresses. */
  itemId?: string | null;
  count?: number;
  kind?: "COLLECTION" | "RANKED" | "BINGO";
  visibility?: Visibility;
  shared?: boolean;
  owner?: string | null;
  covers?: string[];
};

/** Where one list's toggle stands: being written, written, or refused. */
type RowState = "saving" | "saved" | "failed";

/**
 * A bingo card with no free cell left for this game. Taking a game off a
 * full card still works, so only one that does not hold it is closed.
 */
function cardFull(list: GameListOption) {
  return (
    list.kind === "BINGO" &&
    !list.containsGame &&
    (list.count ?? 0) >= BINGO_GAMES
  );
}

/** What a list is, in a few words under its name. */
function optionMeta(list: GameListOption, lang: UiLang) {
  const kind =
    list.kind === "RANKED"
      ? tri(lang, "Ranking", "Ranking", "Ranking")
      : list.kind === "BINGO"
        ? "Bingo"
        : tri(lang, "Coleção", "Collection", "Colección");
  // Why a full card cannot be pressed, where its count would be.
  const count = cardFull(list)
    ? tri(lang, "Cartela cheia", "Card full", "Cartón lleno")
    : typeof list.count === "number"
      ? tri(
          lang,
          `${list.count} ${list.count === 1 ? "jogo" : "jogos"}`,
          `${list.count} ${list.count === 1 ? "game" : "games"}`,
          `${list.count} ${list.count === 1 ? "juego" : "juegos"}`,
        )
      : null;
  const visibility =
    list.visibility === "PRIVATE"
      ? tri(lang, "Privada", "Private", "Privada")
      : list.visibility === "FOLLOWERS"
        ? uiText(lang).followers
        : list.visibility === "PUBLIC"
          ? tri(lang, "Pública", "Public", "Pública")
          : null;
  const owner =
    list.shared && list.owner
      ? tri(lang, `de @${list.owner}`, `by @${list.owner}`, `de @${list.owner}`)
      : null;
  return [kind, count, owner ?? visibility].filter(Boolean).join(" · ");
}

/** The list's first covers, fanned; its kind's mark when it is empty. */
function OptionPreview({ list }: { list: GameListOption }) {
  const covers = (list.covers ?? []).slice(0, 3);
  const Icon =
    list.kind === "RANKED"
      ? ListOrdered
      : list.kind === "BINGO"
        ? Grid3x3
        : Layers3;
  return (
    <span className="game-list-option-preview" aria-hidden>
      {covers.length ? (
        covers.map((url, index) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={`${url}-${index}`} src={url} alt="" loading="lazy" />
        ))
      ) : (
        <Icon size={16} />
      )}
    </span>
  );
}

/**
 * The end of a row: a box that is ticked while the game is in the list, a
 * spinner while that is being written, and a word for the outcome.
 */
function RowMark({
  member,
  state,
  lang,
}: {
  member: boolean;
  state: RowState | undefined;
  lang: UiLang;
}) {
  return (
    <span className="flex flex-none items-center gap-2" aria-hidden>
      {state === "saved" && (
        <span className="text-10 font-semibold text-success">
          {uiText(lang).saved}
        </span>
      )}
      {state === "failed" && (
        <span className="text-10 font-semibold text-danger">
          {tri(lang, "Não salvou", "Not saved", "No se guardó")}
        </span>
      )}
      {state === "saving" ? (
        <LoaderCircle className="spin text-muted" size={16} />
      ) : (
        <span
          className={cn(
            "grid size-4.5 place-items-center rounded-5 border-[1.5px] border-line-strong text-white",
            "transition-colors duration-(--motion-quick)",
            member && "border-brand bg-brand",
          )}
        >
          {member && <Check size={12} strokeWidth={3} />}
        </span>
      )}
    </span>
  );
}

/**
 * The one add-to-list flow used by game pages and card quick actions.
 *
 * Each list is a switch: pressing a row adds the game to that list or takes
 * it out, saved at once, with the row saying when it is saving, saved or
 * refused. It used to be one radio choice and a Save button that closed the
 * dialog, so putting a game in three lists meant opening it three times, and
 * a list that already held the game could not be left from here. A new list
 * can be made without leaving, and every row links to its list.
 *
 * Lists and membership are loaded only when requested, so game pages and cover
 * grids do not query account data until the viewer opens this picker.
 */
export function AddGameToListDialog({
  game,
  lang,
  trigger,
  open,
  onOpenChange,
}: {
  game: { id: number; slug: string; name: string; releaseYear?: number | null };
  lang: UiLang;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const dialogOpen = open ?? internalOpen;
  const [availableLists, setAvailableLists] = useState<GameListOption[] | null>(
    null,
  );
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [query, setQuery] = useState("");
  const [loadError, setLoadError] = useState(false);
  // Read by screen readers: what the last press did, to which list.
  const [announcement, setAnnouncement] = useState("");
  // Whether anything was written, so the page behind refreshes once on close
  // rather than after every press.
  const [changed, setChanged] = useState(false);
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const busy = creating || Object.values(rows).includes("saving");

  function changeOpen(next: boolean) {
    if (busy) return;
    if (!next) {
      setQuery("");
      setRows({});
      setAnnouncement("");
      setNaming(false);
      setNewName("");
      setCreateError(null);
      if (loadError) {
        setAvailableLists(null);
        setLoadError(false);
      }
      if (changed) {
        setChanged(false);
        router.refresh();
      }
    }
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }

  useEffect(() => {
    if (!dialogOpen || availableLists !== null) return;
    const controller = new AbortController();
    void fetch(`/api/lists/options?gameId=${game.id}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("list_options_failed");
        return (await response.json()) as { lists?: GameListOption[] };
      })
      .then((payload) => {
        setAvailableLists(Array.isArray(payload.lists) ? payload.lists : []);
      })
      .catch((requestError: unknown) => {
        if (
          requestError instanceof DOMException &&
          requestError.name === "AbortError"
        )
          return;
        setLoadError(true);
        setAvailableLists([]);
      });
    return () => controller.abort();
  }, [availableLists, dialogOpen, game.id]);

  const filteredLists = (availableLists ?? []).filter((list) =>
    list.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );

  function patch(id: string, next: Partial<GameListOption>) {
    setAvailableLists(
      (current) =>
        current?.map((list) =>
          list.id === id ? { ...list, ...next } : list,
        ) ?? null,
    );
  }

  /**
   * Adds the game to a list or takes it out, at once. The row flips first
   * and flips back if the write is refused, which is what a collaborator
   * without the right to remove, or a list deleted in another tab, gets.
   */
  async function toggle(list: GameListOption) {
    if (rows[list.id] === "saving" || creating || cardFull(list)) return;
    const adding = !list.containsGame;
    setRows((current) => ({ ...current, [list.id]: "saving" }));
    patch(list.id, {
      containsGame: adding,
      count:
        typeof list.count === "number"
          ? Math.max(0, list.count + (adding ? 1 : -1))
          : list.count,
    });
    const result = adding
      ? await settle(
          api.post<{ data: { id: string } | null }>(`/lists/${list.id}/items`, {
            igdb_id: game.id,
            game_slug: game.slug,
          }),
        )
      : list.itemId
        ? await settle(
            api.delete<{ data: unknown }>(
              `/lists/${list.id}/items/${list.itemId}`,
            ),
          )
        : { data: null, error: new Error("no item to remove") };
    if (result.error) {
      // A card filled from another tab since the picker opened: it is full
      // now, and its row closes and says so.
      const full =
        result.error instanceof ApiError &&
        result.error.extra.reason === "card_full";
      patch(list.id, {
        containsGame: list.containsGame,
        count: full ? BINGO_GAMES : list.count,
      });
      setRows((current) => ({ ...current, [list.id]: "failed" }));
      setAnnouncement(
        full
          ? tri(
              lang,
              `${list.name} já tem ${BINGO_GAMES} jogos, a cartela está cheia.`,
              `${list.name} already holds ${BINGO_GAMES} games; the card is full.`,
              `${list.name} ya tiene ${BINGO_GAMES} juegos, el cartón está lleno.`,
            )
          : tri(
              lang,
              `Não deu para salvar em ${list.name}.`,
              `Could not save to ${list.name}.`,
              `No se pudo guardar en ${list.name}.`,
            ),
      );
      return;
    }
    const added =
      adding && result.data && typeof result.data === "object"
        ? ((result.data as { id?: string }).id ?? null)
        : null;
    patch(list.id, { itemId: adding ? added : null });
    setRows((current) => ({ ...current, [list.id]: "saved" }));
    setChanged(true);
    setAnnouncement(
      adding
        ? tri(
            lang,
            `Adicionado a ${list.name}.`,
            `Added to ${list.name}.`,
            `Añadido a ${list.name}.`,
          )
        : tri(
            lang,
            `Removido de ${list.name}.`,
            `Removed from ${list.name}.`,
            `Quitado de ${list.name}.`,
          ),
    );
  }

  /**
   * Makes a collection and puts the game in it, without leaving the dialog.
   * It is made the way the lists page makes one, public, and its settings
   * are a click away on the list itself.
   */
  async function createList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (!name || creating) return;
    setCreating(true);
    setCreateError(null);
    const made = await settle(
      api.post<{
        data: {
          id: string;
          public_id: string;
          name: string;
          visibility: Visibility;
          ranked: boolean;
        };
      }>("/lists", { name }),
    );
    if (made.error || !made.data) {
      setCreating(false);
      setCreateError(
        tri(
          lang,
          "Não deu para criar a lista.",
          "The list could not be created.",
          "No se pudo crear la lista.",
        ),
      );
      return;
    }
    const list = made.data;
    const item = await settle(
      api.post<{ data: { id: string } | null }>(`/lists/${list.id}/items`, {
        igdb_id: game.id,
        game_slug: game.slug,
      }),
    );
    const option: GameListOption = {
      id: list.id,
      publicId: list.public_id,
      name: list.name,
      containsGame: !item.error,
      itemId: item.data?.id ?? null,
      count: item.error ? 0 : 1,
      kind: list.ranked ? "RANKED" : "COLLECTION",
      visibility: list.visibility,
      shared: false,
      owner: null,
      covers: [],
    };
    setAvailableLists((current) => [option, ...(current ?? [])]);
    setRows((current) => ({
      ...current,
      [list.id]: item.error ? "failed" : "saved",
    }));
    setChanged(true);
    setCreating(false);
    setNaming(false);
    setNewName("");
    setQuery("");
    setAnnouncement(
      item.error
        ? tri(
            lang,
            `${list.name} foi criada, mas o jogo não entrou nela.`,
            `${list.name} was created, but the game did not go in.`,
            `${list.name} se creó, pero el juego no entró.`,
          )
        : tri(
            lang,
            `${list.name} criada, com este jogo.`,
            `${list.name} created, with this game in it.`,
            `${list.name} creada, con este juego.`,
          ),
    );
  }

  const newListForm = naming ? (
    <form className="grid gap-2.5" onSubmit={createList}>
      <label>
        <span>
          {tri(
            lang,
            "Nome da nova lista",
            "New list name",
            "Nombre de la lista",
          )}
        </span>
        <input
          value={newName}
          maxLength={100}
          onChange={(event) => setNewName(event.target.value)}
          placeholder={tri(
            lang,
            "Ex.: Para jogar nas férias",
            "E.g. To play on holiday",
            "Ej.: Para jugar en vacaciones",
          )}
          autoFocus
          enterKeyHint="done"
        />
      </label>
      {createError && (
        <p className="social-form-error" role="alert">
          {createError}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="inline-flex min-h-10 items-center justify-center rounded-8 border border-control bg-raised px-3.5 text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:opacity-50"
          onClick={() => {
            setNaming(false);
            setNewName("");
            setCreateError(null);
          }}
          disabled={creating}
          data-ui
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-8 border border-brand bg-brand px-3.5 text-12 font-semibold text-white transition-colors duration-(--motion-quick) hover:not-disabled:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50"
          disabled={creating || !newName.trim()}
          aria-busy={creating || undefined}
          data-ui
        >
          {creating && <LoaderCircle className="spin" size={14} aria-hidden />}
          {tri(lang, "Criar e adicionar", "Create and add", "Crear y añadir")}
        </button>
      </div>
    </form>
  ) : (
    <button
      type="button"
      className="inline-flex min-h-10 items-center gap-2 justify-self-start rounded-8 px-3 text-12 font-semibold text-brand-tonal transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:opacity-50"
      onClick={() => setNaming(true)}
      disabled={busy}
      data-ui
    >
      <Plus size={15} aria-hidden />
      {tri(lang, "Nova lista", "New list", "Nueva lista")}
    </button>
  );

  return (
    <Dialog.Root open={dialogOpen} onOpenChange={changeOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={editorDialogClass({ className: "game-list-dialog" })}
          aria-describedby={undefined}
        >
          <EditorDialogHeader
            kicker={
              <>
                {tri(
                  lang,
                  "Adicionar à lista",
                  "Add to list",
                  "Añadir a la lista",
                )}
                {game.releaseYear ? (
                  <>
                    {" · "}
                    <time>{game.releaseYear}</time>
                  </>
                ) : null}
              </>
            }
            title={game.name}
            closeLabel={t.close}
            disabled={busy}
          />
          <div className="social-editor-form">
            <p className="sr-only" role="status" aria-live="polite">
              {announcement}
            </p>
            {availableLists === null ? (
              <div className="social-empty-inline" data-loading>
                <LoaderCircle className="spin" size={17} aria-hidden />
                {tri(
                  lang,
                  "Carregando listas…",
                  "Loading lists…",
                  "Cargando listas…",
                )}
              </div>
            ) : availableLists.length ? (
              <fieldset className="game-list-picker">
                <legend>
                  {tri(
                    lang,
                    "Marque as listas em que o jogo entra",
                    "Tick the lists this game goes in",
                    "Marca las listas en las que entra el juego",
                  )}
                </legend>
                <label className="game-list-picker-search">
                  <Search size={14} aria-hidden />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={tri(
                      lang,
                      "Buscar nas suas listas…",
                      "Search your lists…",
                      "Buscar en tus listas…",
                    )}
                    aria-label={tri(
                      lang,
                      "Buscar lista",
                      "Search lists",
                      "Buscar lista",
                    )}
                    autoFocus
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label={t.clear}
                    >
                      <X size={13} />
                    </button>
                  )}
                </label>
                <div className="game-list-picker-results">
                  {filteredLists.length ? (
                    (
                      [
                        [
                          tri(lang, "Suas listas", "Your lists", "Tus listas"),
                          filteredLists.filter((list) => !list.shared),
                        ],
                        [
                          tri(
                            lang,
                            "Listas colaborativas",
                            "Shared lists",
                            "Listas colaborativas",
                          ),
                          filteredLists.filter((list) => list.shared),
                        ],
                      ] as const
                    ).map(([heading, group]) =>
                      group.length ? (
                        <div key={heading} className="game-list-picker-group">
                          {/* Only labelled once there are two kinds of list
                              to tell apart. */}
                          {filteredLists.some((list) => list.shared) && (
                            <span
                              className={cn(eyebrowClass, "px-2.5 pt-1.5 pb-1")}
                            >
                              {heading}
                            </span>
                          )}
                          <ul className="m-0 grid list-none gap-0.5 p-0">
                            {group.map((list) => {
                              const state = rows[list.id];
                              const full = cardFull(list);
                              return (
                                <li
                                  key={list.id}
                                  className="flex min-w-0 items-center gap-1"
                                >
                                  <button
                                    type="button"
                                    aria-pressed={list.containsGame}
                                    aria-busy={state === "saving" || undefined}
                                    data-member={list.containsGame || undefined}
                                    // Closed but still reachable, so a
                                    // screen reader hears why with its name.
                                    aria-disabled={full || undefined}
                                    data-full={full || undefined}
                                    disabled={state === "saving" || creating}
                                    onClick={() => void toggle(list)}
                                    className={cn(
                                      "grid min-h-15 min-w-0 flex-1 grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2.75 rounded-8 py-1.75 pr-2.5 pl-2 text-left text-12 text-dim",
                                      "transition-colors duration-(--motion-instant) hover:bg-hover",
                                      "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
                                      "aria-pressed:bg-brand-wash disabled:cursor-progress data-full:cursor-not-allowed data-full:opacity-60 data-full:hover:bg-transparent",
                                    )}
                                    data-ui
                                  >
                                    <OptionPreview list={list} />
                                    <span className="game-list-option-copy">
                                      <strong>{list.name}</strong>
                                      <small>{optionMeta(list, lang)}</small>
                                    </span>
                                    <RowMark
                                      member={list.containsGame}
                                      state={state}
                                      lang={lang}
                                    />
                                  </button>
                                  {list.publicId && (
                                    <Link
                                      href={`/${lang}/lists/${list.publicId}`}
                                      prefetch={false}
                                      className={cn(
                                        "grid size-10 flex-none place-items-center rounded-8 text-muted pointer-coarse:size-11",
                                        "transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg",
                                        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
                                      )}
                                      aria-label={tri(
                                        lang,
                                        `Abrir ${list.name}`,
                                        `Open ${list.name}`,
                                        `Abrir ${list.name}`,
                                      )}
                                      data-ui
                                    >
                                      <ArrowUpRight size={16} aria-hidden />
                                    </Link>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : null,
                    )
                  ) : (
                    <p>
                      {tri(
                        lang,
                        "Nenhuma lista encontrada.",
                        "No lists found.",
                        "No se encontraron listas.",
                      )}
                    </p>
                  )}
                </div>
                <small>
                  {tri(
                    lang,
                    `${filteredLists.length} de ${availableLists.length} listas`,
                    `${filteredLists.length} of ${availableLists.length} lists`,
                    `${filteredLists.length} de ${availableLists.length} listas`,
                  )}
                </small>
              </fieldset>
            ) : loadError ? (
              <p className="social-empty-inline">
                {tri(
                  lang,
                  "Não foi possível carregar suas listas.",
                  "Could not load your lists.",
                  "No se pudieron cargar tus listas.",
                )}
              </p>
            ) : (
              <p className="social-empty-inline">
                {tri(
                  lang,
                  "Você ainda não tem listas. Crie a primeira aqui, e o jogo já entra nela.",
                  "You have no lists yet. Create the first one here, and the game goes straight in.",
                  "Todavía no tienes listas. Crea la primera aquí y el juego entra en ella.",
                )}
              </p>
            )}
            {availableLists !== null && !loadError && newListForm}
          </div>
          {/* The sheet's last row, under the lists that scroll, as every
              flush dialog's footer is: the whole width on a phone, at the
              end from 621px. It sat inside the scrolling form, a small
              button at the right on a phone. */}
          <footer className={dialogFooterBarClass}>
            <Dialog.Close
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              disabled={busy}
              data-ui
            >
              {tri(lang, "Concluído", "Done", "Hecho")}
            </Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
