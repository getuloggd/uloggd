"use client";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { cn } from "@/shared/utils/utils";
import { BookOpen, FilePen, ImagePlus, Layers3, Plus } from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { Tooltip } from "@/components/ui/tooltip";

const CREATE_TRIGGER =
  "flex cursor-pointer items-center justify-center gap-2.5 border font-[650] transition-[background-color,border-color,color,transform] duration-(--motion-quick) ease-out active:scale-97 disabled:cursor-not-allowed";
// In the content header: the one filled control there, the page's main
// action, at the height of the bell and the wallet beside it.
const CREATE_HEADER = [
  "h-10 rounded-8 border-brand bg-brand px-3.5 text-12 text-white",
  "enabled:hover:border-brand-bright enabled:hover:bg-brand-bright data-popup-open:border-brand-bright data-popup-open:bg-brand-bright",
  "[&_svg]:transition-transform [&_svg]:duration-(--motion-quick) data-popup-open:[&_svg]:rotate-45",
].join(" ");
// In the phone's top bar: the same filled button, icon only, at the 40px of
// the menu, the wallet and the bell beside it.
const CREATE_BAR = [
  "size-10 rounded-8 border-brand bg-brand p-0 text-white",
  "enabled:hover:border-brand-bright enabled:hover:bg-brand-bright data-popup-open:border-brand-bright data-popup-open:bg-brand-bright",
  "[&_svg]:transition-transform [&_svg]:duration-(--motion-quick) data-popup-open:[&_svg]:rotate-45",
  "disabled:border-line-strong disabled:bg-raised disabled:text-muted",
].join(" ");

// A row that says what it makes: an icon in a box, a title and a line under
// it. The first row, the one most people come for, has its icon in the accent.
const QUICK_ROW =
  "grid min-h-14.5 grid-cols-[40px_minmax(0,1fr)] gap-2.5 rounded-8 p-2 text-fg transition-transform duration-(--motion-instant) active:scale-[0.985] [&>span:last-child]:grid [&>span:last-child]:min-w-0 [&>span:last-child]:gap-0.75 [&_strong]:text-12 [&_strong]:font-[650] [&_small]:text-10 [&_small]:leading-[1.35] [&_small]:text-pretty [&_small]:text-muted";
const QUICK_ICON =
  "grid size-10 place-items-center rounded-8 border border-edge bg-inset text-muted";

/**
 * The create menu, in the content header on wider screens and in the top bar
 * on a phone. One trigger per screen: the sidebar no longer carries one, so
 * the same action never shows twice.
 *
 * On a phone it was a floating button over the bottom-right corner, and that
 * corner always held something: a card's time, the game page's Compartilhar,
 * a list's title, a settings choice. No page can make room for a button that
 * floats over all of them, so it moved into the bar, beside the wallet and the
 * bell, where the header has it on a wider screen. The bar hides on the way
 * down and returns on the way up, as the floating button did.
 */
export function QuickCreateAction({
  lang,
  enabled,
  placement,
  requiresSignIn,
  listsHref,
}: {
  lang: UiLang;
  enabled: boolean;
  placement: "header" | "bar";
  requiresSignIn: string;
  listsHref: string;
}) {
  const bar = placement === "bar";
  const t = uiText(lang);
  const createLabel = t.create;
  const reviewLabel = tri(
    lang,
    "Avaliar um jogo",
    "Review a game",
    "Reseñar un juego",
  );

  return (
    // `quick-create-mobile` names the phone's trigger for the specs.
    <div className={bar ? "quick-create-mobile flex" : "flex"}>
      <DropdownMenu.Root>
        {/* Tooltip on the outside: both it and `asChild` clone their child, so
            nesting the other way round has the menu trigger and the tooltip
            trigger fighting over the same button. There is only a hint while
            signed out, and an empty label renders the child untouched. */}
        <Tooltip label={enabled ? "" : requiresSignIn}>
          <DropdownMenu.Trigger asChild disabled={!enabled}>
            <button
              type="button"
              className={cn(CREATE_TRIGGER, bar ? CREATE_BAR : CREATE_HEADER)}
              aria-label={enabled ? createLabel : requiresSignIn}
              data-ui
            >
              <Plus size={bar ? 20 : 17} strokeWidth={2.4} aria-hidden />
              {!bar && <span>{createLabel}</span>}
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="w-[min(320px,calc(100vw-24px))] p-2"
            side="bottom"
            align="end"
            sideOffset={8}
            collisionPadding={12}
          >
            <DropdownMenu.Label className="px-2 pb-2">
              {tri(lang, "Novo registro", "New entry", "Nuevo registro")}
            </DropdownMenu.Label>
            <DropdownMenu.Item
              asChild
              className={cn(QUICK_ROW, "[&_small]:text-dim")}
            >
              <Link href={`/${lang}/search?create=review`}>
                <span
                  className={cn(
                    QUICK_ICON,
                    "border-brand/28 bg-brand-wash text-brand-tonal",
                  )}
                  aria-hidden
                >
                  <BookOpen size={18} />
                </span>
                <span>
                  <strong>{reviewLabel}</strong>
                  <small>
                    {tri(
                      lang,
                      "Escolha o jogo e escreva sua experiência",
                      "Choose a game and share your experience",
                      "Elige el juego y comparte tu experiencia",
                    )}
                  </small>
                </span>
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={QUICK_ROW}>
              <Link href={`/${lang}/search?create=screenshot`}>
                <span className={QUICK_ICON} aria-hidden>
                  <ImagePlus size={18} />
                </span>
                <span>
                  <strong>
                    {tri(
                      lang,
                      "Publicar na galeria",
                      "Post to gallery",
                      "Publicar en la galería",
                    )}
                  </strong>
                  <small>
                    {tri(
                      lang,
                      "Guarde um momento do seu jogo em shot ou clip",
                      "Keep a moment from your game as a shot or a clip",
                      "Guarda un momento de tu juego como shot o clip",
                    )}
                  </small>
                </span>
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={QUICK_ROW}>
              <Link href={`${listsHref}?create=1`}>
                <span className={QUICK_ICON} aria-hidden>
                  <Layers3 size={18} />
                </span>
                <span>
                  <strong>{t.createList}</strong>
                  <small>
                    {tri(
                      lang,
                      "Monte uma coleção, ranking, tierlist, pirâmide ou bingo",
                      "Build a collection, ranking, tier list, pyramid, or bingo card",
                      "Crea una colección, ranking, tierlist, pirámide o bingo",
                    )}
                  </small>
                </span>
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="-mx-2 my-1.5" />
            <DropdownMenu.Item asChild className={QUICK_ROW}>
              <Link href={`/${lang}/drafts`}>
                <span className={QUICK_ICON} aria-hidden>
                  <FilePen size={18} />
                </span>
                <span>
                  <strong>
                    {tri(lang, "Rascunhos", "Drafts", "Borradores")}
                  </strong>
                  <small>
                    {tri(
                      lang,
                      "Continue o que você deixou para depois",
                      "Pick up what you left for later",
                      "Retoma lo que dejaste para después",
                    )}
                  </small>
                </span>
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Arrow />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
