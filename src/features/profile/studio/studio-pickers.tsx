"use client";

import {
  Check,
  ChevronDown,
  EyeOff,
  ImageOff,
  Plus,
  Search,
  X,
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { LoadError } from "@/components/ui/load-error";
import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { getMediaUrl } from "@/features/media/media-url";
import { LAYOUT_LIMITS } from "@/features/profile/layout/profile-layout";
import type { ListFolder } from "@/features/lists/lists-types";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { useCanvasRead } from "./canvas-data";
import { IconButton } from "./studio-controls";
import {
  barButtonClass,
  dialogClass,
  fieldLabelClass,
  iconButtonClass,
  inputClass,
  overlayClass,
} from "./studio-ui";

/**
 * The pickers a block's properties need for things chosen by hand: games
 * from the catalogue, one of the owner's screenshots, one of their list
 * folders. Each reads through the same public API the profile does, so what
 * can be picked is what the page can show.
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
                          className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-9 p-1.5 text-left transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-brand-wash"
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

type Gallery = { data: ScreenshotPreview[] };

/**
 * The owner's latest screenshots, read once per editing session: selecting
 * another image block, or the same one again, asks nothing new.
 */
function useOwnScreenshots(username: string) {
  const read = useCanvasRead<Gallery>({
    path: `/profiles/${encodeURIComponent(username)}/screenshots`,
    base: "v1",
  });
  return {
    status: read.status,
    shots: read.status === "ready" ? read.value.data : [],
    retry: read.status === "error" ? read.retry : () => undefined,
  };
}

function ShotThumb({
  shot,
  className,
}: {
  shot: ScreenshotPreview;
  className?: string;
}) {
  const url = getMediaUrl(shot.image_url);
  if (!url)
    return (
      <span
        className={cn(
          "grid place-items-center rounded-7 bg-raised text-muted",
          className,
        )}
      >
        <ImageOff size={16} aria-hidden />
      </span>
    );
  return (
    <Image
      src={url}
      alt=""
      width={shot.width || 640}
      height={shot.height || 360}
      unoptimized
      className={cn(
        "rounded-7 object-cover",
        shot.contains_spoilers && "blur-sm",
        className,
      )}
    />
  );
}

export function ScreenshotPicker({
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
  const gallery = useOwnScreenshots(username);
  const chosen = gallery.shots.find((shot) => shot.public_id === value);
  return (
    <div className="flex flex-col gap-2">
      <span className={fieldLabelClass}>{uiText(lang).screenshot}</span>
      {value && (
        <div className="flex items-center gap-2">
          {chosen ? (
            <ShotThumb shot={chosen} className="aspect-video h-auto w-28" />
          ) : (
            <span className="text-11 text-muted">
              {tri(
                lang,
                "Uma captura que não está entre as mais recentes.",
                "A screenshot not among the latest ones.",
                "Una captura que no está entre las más recientes.",
              )}
            </span>
          )}
          <button
            type="button"
            data-ui
            onClick={() => onChange(null)}
            className={cn(barButtonClass, "ml-auto")}
          >
            <X size={14} aria-hidden />
            {tri(lang, "Tirar", "Clear", "Quitar")}
          </button>
        </div>
      )}
      {gallery.status === "loading" ? (
        <div className="grid grid-cols-3 gap-1.5" aria-hidden>
          {Array.from({ length: 6 }, (_, index) => (
            <span
              key={index}
              className="skeleton-block aspect-video rounded-7"
            />
          ))}
        </div>
      ) : gallery.status === "error" ? (
        <LoadError
          lang={lang}
          what={tri(lang, "suas capturas", "your screenshots", "tus capturas")}
          onRetry={gallery.retry}
        />
      ) : gallery.shots.length === 0 ? (
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            "Você ainda não tem capturas. Envie uma e ela aparece aqui para escolher.",
            "You have no screenshots yet. Upload one and it shows up here to pick.",
            "Todavía no tienes capturas. Sube una y aparecerá aquí para elegir.",
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-1.5">
          {gallery.shots.slice(0, 24).map((shot) => (
            <li key={shot.id}>
              <button
                type="button"
                data-ui
                aria-pressed={shot.public_id === value}
                aria-label={
                  shot.description ||
                  tri(
                    lang,
                    `Captura de ${slugTitle(shot.game_slug)}`,
                    `Screenshot from ${slugTitle(shot.game_slug)}`,
                    `Captura de ${slugTitle(shot.game_slug)}`,
                  )
                }
                onClick={() => onChange(shot.public_id)}
                className="relative block w-full cursor-pointer overflow-hidden rounded-8 outline-2 outline-offset-1 outline-transparent transition-[outline-color] duration-(--motion-quick) hover:outline-line-strong focus-visible:outline-brand-bright aria-pressed:outline-brand-bright"
              >
                <ShotThumb shot={shot} className="aspect-video h-auto w-full" />
                {shot.contains_spoilers && (
                  <span className="absolute inset-x-1 bottom-1 inline-flex items-center justify-center gap-1 rounded-5 bg-black/60 px-1 py-0.5 text-9 font-semibold text-white">
                    <EyeOff size={10} aria-hidden />
                    {tri(lang, "Spoiler", "Spoiler", "Spoiler")}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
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
