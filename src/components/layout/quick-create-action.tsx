"use client";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/shared/utils/utils";
import { BookOpen, FilePen, Layers3, Plus, ScanLine } from "lucide-react";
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

// The floating button steps aside while somebody reads down the page and
// comes back the moment they turn round. Same feel as the smart header: a
// few pixels of travel before a direction counts, so a finger resting on the
// glass does not make it blink.
const FAB_TOP_RANGE = 80;
const FAB_DIRECTION_THRESHOLD = 8;
// Close enough to the end that the reserved room under the footer is in view.
const FAB_BOTTOM_RANGE = 24;

/**
 * Whether the floating button should be tucked away. It stays out while the
 * page scrolls down and returns on the way up, near the top and at the very
 * end. It never leaves while it, or its menu, is in use: focus inside it or
 * an open menu keeps it where it is.
 */
function useTuckedOnScroll(
  active: boolean,
  frameRef: RefObject<HTMLDivElement | null>,
  menuOpen: boolean,
) {
  const [tucked, setTucked] = useState(false);
  const menuOpenRef = useRef(menuOpen);

  useEffect(() => {
    menuOpenRef.current = menuOpen;
  }, [menuOpen]);

  useEffect(() => {
    const frameElement = frameRef.current;
    if (!active || !frameElement) return;
    let anchorY = Math.max(window.scrollY, 0);
    let frame: number | null = null;

    // Keyboard focus only: a tap leaves focus on the button after the menu
    // closes, and that should not pin it in place for the rest of the read.
    const inUse = () => {
      if (menuOpenRef.current) return true;
      const focused = document.activeElement;
      return (
        focused instanceof HTMLElement &&
        frameElement.contains(focused) &&
        focused.matches(":focus-visible")
      );
    };
    const onScroll = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        const currentY = Math.max(window.scrollY, 0);
        const atEnd =
          currentY + window.innerHeight >=
          document.documentElement.scrollHeight - FAB_BOTTOM_RANGE;
        if (currentY <= FAB_TOP_RANGE || atEnd) {
          anchorY = currentY;
          setTucked(false);
          return;
        }
        const delta = currentY - anchorY;
        if (Math.abs(delta) < FAB_DIRECTION_THRESHOLD) return;
        anchorY = currentY;
        if (delta < 0 || inUse()) setTucked(false);
        else setTucked(true);
      });
    };
    const onFocusIn = () => setTucked(false);

    window.addEventListener("scroll", onScroll, { passive: true });
    frameElement.addEventListener("focusin", onFocusIn);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      frameElement.removeEventListener("focusin", onFocusIn);
    };
  }, [active, frameRef]);

  // An open menu always has its button in view, whatever the scroll did.
  return active && tucked && !menuOpen;
}

/**
 * The create menu, in the content header on wider screens and as the
 * floating button on a phone. One trigger per screen: the sidebar no longer
 * carries one, so the same action never shows twice.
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
  placement: "header" | "fab";
  requiresSignIn: string;
  listsHref: string;
}) {
  const mobile = placement === "fab";
  const frameRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const tucked = useTuckedOnScroll(mobile, frameRef, menuOpen);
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
      ref={frameRef}
      className={
        mobile
          ? cn(
              // `quick-create-mobile` lets a page with its own bar at the
              // bottom (the awards editor) set this aside. While the cookie
              // notice is up it sits above it, like the playlog bar:
              // `--bottom-notice` is the room the notice takes from the
              // bottom edge, its own gap included, so it replaces the inset.
              "quick-create-mobile fixed right-4 bottom-[calc(18px+var(--bottom-notice,env(safe-area-inset-bottom)))] z-29 sm:hidden",
              // Tucked: slid below the bottom edge and faded, out of reach of
              // a tap. Over the notice it travels the same distance, passing
              // behind it (the notice is higher in the stack). The
              // reduced-motion reset (both the system setting and the site's
              // switch) makes the move instant.
              "transition-[translate,opacity] duration-(--motion-quick) ease-out",
              tucked &&
                "pointer-events-none translate-y-[calc(100%+18px+var(--bottom-notice,env(safe-area-inset-bottom)))] opacity-0",
            )
          : "flex"
      }
      data-tucked={mobile ? (tucked ? "true" : "false") : undefined}
    >
      <DropdownMenu.Root onOpenChange={(open) => setMenuOpen(open)}>
        {/* Tooltip on the outside: both it and `asChild` clone their child, so
            nesting the other way round has the menu trigger and the tooltip
            trigger fighting over the same button. There is only a hint while
            signed out, and an empty label renders the child untouched. */}
        <Tooltip label={enabled ? "" : requiresSignIn}>
          <DropdownMenu.Trigger asChild disabled={!enabled}>
            <button
              type="button"
              className={cn(
                CREATE_TRIGGER,
                mobile ? CREATE_FAB : CREATE_HEADER,
              )}
              aria-label={enabled ? createLabel : requiresSignIn}
              data-ui
            >
              <Plus size={mobile ? 25 : 17} strokeWidth={2.4} aria-hidden />
              {!mobile && <span>{createLabel}</span>}
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="w-[min(320px,calc(100vw-24px))] p-2"
            side={mobile ? "top" : "bottom"}
            align="end"
            sideOffset={mobile ? 10 : 8}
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
