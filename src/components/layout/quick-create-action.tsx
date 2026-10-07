"use client";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { cn } from "@/shared/utils/utils";
import {
  BookOpen,
  FilePen,
  Layers3,
  LockKeyhole,
  Plus,
  ScanLine,
} from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { Tooltip } from "@/components/ui/tooltip";

const CREATE_TRIGGER =
  "flex cursor-pointer items-center justify-center gap-2.5 border font-[650] transition-[background-color,border-color,color,transform] duration-(--motion-quick) ease-out active:scale-97 disabled:cursor-not-allowed";
const CREATE_ROW = [
  "min-h-11 w-full rounded-9 border-brand/35 bg-brand-wash px-3 text-13 text-brand-tonal",
  "enabled:hover:border-brand enabled:hover:bg-[color-mix(in_srgb,var(--brand-blurple-wash)_76%,var(--brand-blurple)_24%)] enabled:hover:text-fg",
  "data-popup-open:border-brand data-popup-open:bg-[color-mix(in_srgb,var(--brand-blurple-wash)_76%,var(--brand-blurple)_24%)] data-popup-open:text-fg",
  "disabled:border-line disabled:bg-inset disabled:text-muted disabled:opacity-62",
  "[&>svg:last-child:not(:first-child)]:ml-auto",
  "rail:w-12 rail:px-0 rail:[&>span]:hidden rail:[&>svg:last-child:not(:first-child)]:hidden",
].join(" ");
const CREATE_FAB = [
  "size-14 rounded-full border-brand bg-brand p-0 text-white",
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

export function QuickCreateAction({
  lang,
  enabled,
  mobile = false,
  requiresSignIn,
  listsHref,
}: {
  lang: UiLang;
  enabled: boolean;
  mobile?: boolean;
  requiresSignIn: string;
  listsHref: string;
}) {
  const t = uiText(lang);
  const createLabel = t.create;
  const reviewLabel = tri(
    lang,
    "Avaliar um jogo",
    "Review a game",
    "Reseñar un juego",
  );

  return (
    <div
      className={
        mobile
          ? // `quick-create-mobile` lets a page with its own bar at the
            // bottom (the awards editor) set this aside.
            "quick-create-mobile fixed right-4 bottom-[calc(18px+env(safe-area-inset-bottom))] z-29 sm:hidden"
          : "mt-4 rail:flex rail:justify-center"
      }
    >
      <DropdownMenu.Root>
        {/* Tooltip on the outside: both it and `asChild` clone their child, so
            nesting the other way round has the menu trigger and the tooltip
            trigger fighting over the same button. There is only a hint while
            signed out, and an empty label renders the child untouched. */}
        <Tooltip label={enabled ? "" : requiresSignIn}>
          <DropdownMenu.Trigger asChild disabled={!enabled}>
            <button
              type="button"
              className={cn(CREATE_TRIGGER, mobile ? CREATE_FAB : CREATE_ROW)}
              aria-label={enabled ? createLabel : requiresSignIn}
              data-ui
            >
              <Plus size={mobile ? 25 : 20} aria-hidden />
              {!mobile && <span>{createLabel}</span>}
              {!enabled && !mobile && <LockKeyhole size={12} aria-hidden />}
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="w-[min(320px,calc(100vw-24px))] p-2"
            side={mobile ? "top" : "right"}
            align={mobile ? "end" : "start"}
            sideOffset={mobile ? 10 : 12}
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
                  <ScanLine size={18} />
                </span>
                <span>
                  <strong>
                    {tri(
                      lang,
                      "Captura de tela",
                      "Screenshot",
                      "Captura de pantalla",
                    )}
                  </strong>
                  <small>
                    {tri(
                      lang,
                      "Publique um momento do seu jogo",
                      "Share a moment from your game",
                      "Comparte un momento de tu juego",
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
                      "Monte uma coleção, ranking ou tierlist",
                      "Build a collection, ranking, or tier list",
                      "Crea una colección, ranking o tierlist",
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
