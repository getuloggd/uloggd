"use client";

import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { LoadError } from "@/components/ui/load-error";
import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import {
  LAYOUT_LIMITS,
  type ImageSource,
} from "@/features/profile/layout/profile-layout";
import type { ListFolder } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { useCanvasRead } from "./canvas-data";
import { IconButton, Segmented } from "./studio-controls";
import {
  CoverSearch,
  ScreenshotsGrid,
  UploadControls,
  UploadStatus,
  UploadsGrid,
} from "./studio-media-library";
import {
  barButtonClass,
  dialogClass,
  fieldLabelClass,
  iconButtonClass,
  inputClass,
  overlayClass,
} from "./studio-ui";

/**
 * The pickers a block's or an element's properties need for things chosen
 * by hand: games from the catalogue, an image (an upload of the owner's,
 * one of their screenshots or a game's cover), one of their list folders.
 * Each reads through the same public API the profile does, so what can be
 * picked is what the page can show.
 */

type GameInfo = { name: string; cover: string | null };

export function GamePicker({
  slugs,
  lang,
  onChange,
}: {
  slugs: readonly string[];
  lang: UiLang;
  onChange: (slugs: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [known, setKnown] = useState<Record<string, GameInfo>>({});
  const search = useCatalogSearch(query, open);
  const full = slugs.length >= LAYOUT_LIMITS.games;

  function toggle(slug: string, info: GameInfo) {
    setKnown((current) => ({ ...current, [slug]: info }));
    if (slugs.includes(slug)) onChange(slugs.filter((one) => one !== slug));
    else if (!full) onChange([...slugs, slug]);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className={fieldLabelClass}>
          {tri(lang, "Jogos escolhidos", "Picked games", "Juegos elegidos")}
        </span>
        <span className="text-10 text-muted tabular-nums">
          {slugs.length}/{LAYOUT_LIMITS.games}
        </span>
      </div>
      {slugs.length > 0 ? (
        <ol className="flex flex-col gap-1">
          {slugs.map((slug, index) => (
            <li
              key={slug}
              className="flex min-h-10 min-w-0 items-center gap-2 rounded-8 border border-line bg-inset py-1 pr-1 pl-2.5"
            >
              <span className="w-4 flex-none text-10 text-muted tabular-nums">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate text-12 text-fg">
                {known[slug]?.name ?? slugTitle(slug)}
              </span>
              <IconButton
                label={tri(
                  lang,
                  `Tirar ${known[slug]?.name ?? slugTitle(slug)}`,
                  `Take out ${known[slug]?.name ?? slugTitle(slug)}`,
                  `Quitar ${known[slug]?.name ?? slugTitle(slug)}`,
                )}
                onClick={() => onChange(slugs.filter((one) => one !== slug))}
                className="size-8"
              >
                <X size={14} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            "Nenhum jogo escolhido ainda. O bloco não aparece para os visitantes enquanto estiver vazio.",
            "No games picked yet. Visitors do not see the block while it is empty.",
            "Todavía no hay juegos elegidos. Los visitantes no ven el bloque mientras esté vacío.",
          )}
        </p>
      )}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger asChild>
          <button type="button" data-ui className={barButtonClass}>
            <Plus size={14} aria-hidden />
            {tri(lang, "Escolher jogos", "Pick games", "Elegir juegos")}
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={overlayClass} />
          <Dialog.Content
            className={cn(
              dialogClass,
              "max-h-[min(640px,calc(100dvh-24px))] gap-3",
            )}
          >
            <header className="flex items-center justify-between gap-3">
              <Dialog.Title className="text-16 font-semibold">
                {tri(lang, "Escolher jogos", "Pick games", "Elegir juegos")}
              </Dialog.Title>
              <Dialog.Close
                aria-label={uiText(lang).close}
                data-ui
                className={iconButtonClass}
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            <Dialog.Description className="text-12 text-dim">
              {tri(
                lang,
                `Busque no catálogo e toque para incluir ou tirar. Até ${LAYOUT_LIMITS.games} jogos.`,
                `Search the catalogue and tap to add or take out. Up to ${LAYOUT_LIMITS.games} games.`,
                `Busca en el catálogo y toca para añadir o quitar. Hasta ${LAYOUT_LIMITS.games} juegos.`,
              )}
            </Dialog.Description>
            <label className="relative flex items-center">
              <Search
                size={15}
                aria-hidden
                className="pointer-events-none absolute left-3 text-muted"
              />
              <input
                type="search"
                className={cn(inputClass, "pl-9")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={uiText(lang).search}
                aria-label={tri(
                  lang,
                  "Buscar jogos",
                  "Search games",
                  "Buscar juegos",
                )}
              />
            </label>
            <div
              className="-mx-1 min-h-40 flex-1 overflow-y-auto overscroll-contain px-1"
              aria-busy={search.loading || undefined}
            >
              {query.trim().length < 2 ? (
                <p className="py-6 text-center text-12 text-muted">
                  {tri(
                    lang,
                    "Digite pelo menos duas letras.",
                    "Type at least two letters.",
                    "Escribe al menos dos letras.",
                  )}
                </p>
              ) : search.error ? (
                <p className="py-6 text-center text-12 text-muted">
                  {uiText(lang).couldNotLoad}{" "}
                  <button
                    type="button"
                    data-ui
                    onClick={search.reload}
                    className="cursor-pointer font-semibold text-brand-bright underline"
                  >
                    {uiText(lang).tryAgain}
                  </button>
                </p>
              ) : search.loading ? (
                <ul className="flex flex-col gap-1" aria-hidden>
                  {Array.from({ length: 5 }, (_, index) => (
                    <li key={index} className="flex items-center gap-3 p-1.5">
                      <span className="skeleton-block h-13 w-10 rounded-5" />
                      <span className="skeleton-block h-3.5 w-40" />
                    </li>
                  ))}
                </ul>
              ) : search.results.length === 0 ? (
                <p className="py-6 text-center text-12 text-muted">
                  {tri(
                    lang,
                    "Nenhum jogo encontrado.",
                    "No games found.",
                    "No se encontraron juegos.",
                  )}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {search.results.map((game) => {
                    const picked = slugs.includes(game.slug);
                    return (
                      <li key={game.igdbId}>
                        <button
                          type="button"
                          data-ui
                          aria-pressed={picked}
                          disabled={!picked && full}
                          onClick={() =>
                            toggle(game.slug, {
                              name: game.name,
                              cover: game.coverUrl || null,
                            })
                          }
                          className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-9 p-1.5 text-left transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-brand-wash"
                        >
                          {game.coverUrl ? (
                            <Image
                              src={game.coverUrl}
                              alt=""
                              width={40}
                              height={53}
                              unoptimized
                              className="h-13 w-10 flex-none rounded-5 object-cover"
                            />
                          ) : (
                            <span className="h-13 w-10 flex-none rounded-5 bg-raised" />
                          )}
                          <span className="min-w-0 flex-1 truncate text-13 text-fg">
                            {game.name}
                          </span>
                          {picked && (
                            <Check
                              size={16}
                              aria-hidden
                              className="mr-1 flex-none text-brand-bright"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

type SourceTab = "uploads" | "screenshots" | "covers";

/**
 * The editor's one image picker: the owner's uploads (with the upload
 * button and the drop zone), their screenshots and the catalogue's covers,
 * in a dialog the workspace opens for whichever form asked (`PickImage` in
 * `studio-controls.tsx`): an image element, an image block, a background.
 * Picking answers a source and closes; closing without picking answers
 * nothing.
 */
export function ImagePickerDialog({
  open,
  current,
  lang,
  username,
  onPick,
  onClose,
}: {
  open: boolean;
  current: ImageSource | null;
  lang: UiLang;
  username: string;
  onPick: (source: ImageSource) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SourceTab>("uploads");
  // Opening on the kind already picked, once per opening.
  const [openedFor, setOpenedFor] = useState<ImageSource | null | undefined>(
    undefined,
  );
  if (open && openedFor === undefined) {
    setOpenedFor(current);
    setTab(
      current?.kind === "screenshot"
        ? "screenshots"
        : current?.kind === "cover"
          ? "covers"
          : "uploads",
    );
  } else if (!open && openedFor !== undefined) setOpenedFor(undefined);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content
          data-studio-image-picker
          className={cn(
            dialogClass,
            "max-h-[min(720px,calc(100dvh-24px))] w-[min(640px,calc(100vw-24px))] gap-3",
          )}
        >
          <header className="flex items-center justify-between gap-3">
            <Dialog.Title className="text-16 font-semibold">
              {tri(lang, "Escolher imagem", "Pick an image", "Elegir imagen")}
            </Dialog.Title>
            <Dialog.Close
              aria-label={uiText(lang).close}
              data-ui
              className={iconButtonClass}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <Dialog.Description className="text-12 text-dim">
            {tri(
              lang,
              "Uma imagem sua, uma das suas capturas ou a capa de um jogo do catálogo.",
              "An image of yours, one of your screenshots or a game's cover from the catalogue.",
              "Una imagen tuya, una de tus capturas o la portada de un juego del catálogo.",
            )}
          </Dialog.Description>
          <Segmented
            label={tri(lang, "De onde", "From", "De dónde")}
            value={tab}
            options={[
              {
                value: "uploads",
                label: tri(lang, "Minhas imagens", "My images", "Mis imágenes"),
              },
              { value: "screenshots", label: uiText(lang).screenshots },
              {
                value: "covers",
                label: tri(lang, "Capa de jogo", "Game cover", "Portada"),
              },
            ]}
            onChange={setTab}
          />
          <div className="-mx-1 min-h-40 flex-1 overflow-y-auto overscroll-contain px-1">
            {tab === "uploads" && (
              <div className="flex flex-col gap-3">
                <UploadControls lang={lang}>
                  <UploadStatus lang={lang} />
                </UploadControls>
                <UploadsGrid
                  lang={lang}
                  current={current?.kind === "media" ? current.id : null}
                  onPick={onPick}
                />
              </div>
            )}
            {tab === "screenshots" && (
              <ScreenshotsGrid
                lang={lang}
                username={username}
                current={current?.kind === "screenshot" ? current.id : null}
                onPick={onPick}
              />
            )}
            {tab === "covers" && (
              <CoverSearch
                lang={lang}
                current={current?.kind === "cover" ? current.slug : null}
                onPick={onPick}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type FolderAnswer = { data: ListFolder[]; unfiled: number };

export function FolderSelect({
  username,
  value,
  lang,
  onChange,
}: {
  username: string;
  value: string | null;
  lang: UiLang;
  onChange: (publicId: string | null) => void;
}) {
  // Read once per editing session, like the screenshots.
  const read = useCanvasRead<FolderAnswer>({
    path: `/profiles/${encodeURIComponent(username)}/lists/folders`,
    base: "v1",
  });
  const folders: ListFolder[] | null =
    read.status === "ready" ? read.value.data : null;
  const NONE = "none";
  const options = [
    {
      value: NONE,
      label: tri(lang, "Todas as listas", "All lists", "Todas las listas"),
    },
    ...(folders ?? []).map((folder) => ({
      value: folder.public_id,
      label: folder.name,
    })),
  ];
  // A folder that was deleted since it was picked still shows, by its id, so
  // the choice is visible and can be changed.
  if (value && folders && !folders.some((folder) => folder.public_id === value))
    options.push({
      value,
      label: tri(lang, "Pasta removida", "Removed folder", "Carpeta eliminada"),
    });
  const label = tri(lang, "Pasta", "Folder", "Carpeta");
  // A failed read is said as one, not as "you have no folders".
  if (read.status === "error")
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className={fieldLabelClass}>{label}</span>
        <LoadError
          lang={lang}
          what={tri(
            lang,
            "suas pastas de listas",
            "your list folders",
            "tus carpetas de listas",
          )}
          onRetry={read.retry}
        />
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className={fieldLabelClass}>{label}</span>
      <Select.Root
        value={value ?? NONE}
        onValueChange={(next) => onChange(next === NONE ? null : next)}
        items={Object.fromEntries(
          options.map((option) => [option.value, option.label]),
        )}
      >
        <Select.Trigger
          aria-label={label}
          data-ui
          disabled={folders === null}
          className={cn(
            inputClass,
            "flex cursor-pointer items-center justify-between gap-2 text-left",
          )}
        >
          <Select.Value className="min-w-0 truncate" />
          <Select.Icon>
            <ChevronDown size={14} aria-hidden className="text-muted" />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            className={menuPanelClass(
              "max-h-72 w-(--anchor-width) overflow-y-auto",
            )}
          >
            <Select.Viewport>
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  data-ui
                  className={menuItemClass()}
                >
                  <Select.ItemText>{option.label}</Select.ItemText>
                  <Select.ItemIndicator className="ml-auto">
                    <Check size={13} aria-hidden />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
      {folders !== null && folders.length === 0 && (
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            "Você não tem pastas de listas. Sem uma pasta, o bloco mostra suas listas públicas.",
            "You have no list folders. Without one, the block shows your public lists.",
            "No tienes carpetas de listas. Sin una carpeta, el bloque muestra tus listas públicas.",
          )}
        </p>
      )}
    </div>
  );
}

/** A choice from a few options, as a select: for sets too long for a segmented row. */
export function OptionSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className={fieldLabelClass}>{label}</span>
      <Select.Root
        value={value}
        onValueChange={(next) => onChange(next as T)}
        items={Object.fromEntries(
          options.map((option) => [option.value, option.label]),
        )}
      >
        <Select.Trigger
          aria-label={label}
          data-ui
          className={cn(
            inputClass,
            "flex cursor-pointer items-center justify-between gap-2 text-left",
          )}
        >
          <Select.Value className="min-w-0 truncate" />
          <Select.Icon>
            <ChevronDown size={14} aria-hidden className="text-muted" />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            className={menuPanelClass(
              "max-h-72 w-(--anchor-width) overflow-y-auto",
            )}
          >
            <Select.Viewport>
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  data-ui
                  className={menuItemClass()}
                >
                  <Select.ItemText>{option.label}</Select.ItemText>
                  <Select.ItemIndicator className="ml-auto">
                    <Check size={13} aria-hidden />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
