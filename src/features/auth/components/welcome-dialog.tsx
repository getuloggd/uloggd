"use client";

import { X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@/components/ui/dialog";
import { buttonClass } from "@/components/ui/button";
import { AmbientBackdrop } from "@/components/shared/ambient-backdrop";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogPopupClass,
} from "@/components/ui/dialog-skin";
import { holdCookieNotice } from "@/features/cookies/cookie-notice-hold";
import {
  WELCOME_DELAY_MS,
  countWelcomePage,
  markWelcomeSeen,
  readWelcomeContext,
  shouldWelcome,
  welcomePossible,
  welcomeWouldInterrupt,
} from "@/features/auth/welcome";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { accessGradientClass } from "./auth-ui";

/**
 * Whether the cookie notice is on the screen: while it is, it keeps the
 * room it takes at the bottom in `--bottom-notice` (`CookieConsent`), which
 * the pages that end above it read too.
 */
function cookieNoticeUp() {
  return (
    document.documentElement.style.getPropertyValue("--bottom-notice") !== ""
  );
}

/**
 * The welcome a signed-out visitor meets once, a few pages in (`welcome.ts`
 * says when): uloggd in three lines over a game's picture (or the accent's
 * gradient and its ambient decoration, `AmbientBackdrop`), creating an
 * account, looking around first, or signing in. On the dialog skin, a
 * sheet on a phone and a card from 621px, dark over the picture in every
 * theme, as text over artwork is everywhere on the site.
 *
 * Drawn by the site's shell (`(platform)/layout.tsx`) for a signed-out
 * reader only, so never on the sign-in pages, which are outside it, and
 * only after hydration: the server's page and a crawler's first paint have
 * no dialog in them, and it opens over the page without moving it. The
 * shell stays mounted while somebody follows its links, so it sees each
 * page they open, loaded or reached by a link (`usePathname`), and counts
 * it (`countWelcomePage`); it opens on the third, `WELCOME_DELAY_MS` after
 * that page shows. Somebody writing in a field or in another dialog or
 * menu at that moment is left to it (`welcomeWouldInterrupt`), and the next
 * page they open tries again.
 *
 * The cookie notice and the welcome never cover each other. On the pages
 * before the one it opens on nothing holds the notice: the welcome will
 * not open there, and the visitor can answer it. On that page the notice
 * waits while the welcome is open (`holdCookieNotice`) and comes up as it
 * closes; the welcome goes first, since it is what the visit is for, and
 * the notice asks nothing the site needs answered before then (only
 * necessary cookies are set). A page that was loaded decides before the
 * notice comes up (it waits for hydration), so the notice is held from the
 * decision on: it would otherwise come up during the delay and go again as
 * the welcome opened. A page reached by a link may find it up since an
 * earlier page, and then it stays where the visitor has been seeing it and
 * goes as the welcome opens, before its veil has begun to fade in, so it
 * never sits under it; if the welcome gives way to somebody busy, it never
 * moved at all. "Criar conta" and "Entrar" leave the dialog open while the
 * sign-in page loads, so they keep the notice waiting too: the shell goes
 * as that page comes, and its cleanup lets the notice up there, never
 * under the veil.
 *
 * It is marked seen as it opens (`markWelcomeSeen`), so it opens once per
 * browser however the visit ends.
 *
 * Focus starts on the dialog itself, not on a button. Nobody asked for it,
 * so nobody is at the keyboard yet, and a browser draws the ring when a
 * script moves focus before any input: on "Explorar o site" it opened
 * ringed, heavier and wider than "Criar conta" above it. The popup takes
 * focus without a ring (the skin's `outline-none`), a screen reader reads
 * the dialog's name, the three lines, as it lands, Tab goes on to the
 * buttons in their order and Escape closes it. Focus returns to wherever
 * the page had it before, usually nowhere, as the dialog opened by itself.
 */
export function WelcomeDialog({
  lang,
  e2e,
  art,
}: {
  lang: UiLang;
  /** The browser specs' server: off unless a spec opts in (`welcome.ts`). */
  e2e: boolean;
  /** The game's picture, streamed from the server; the gradient until then. */
  art: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const popup = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const context = readWelcomeContext(e2e);
    // Pages are counted only while it can still open: nothing is kept for a
    // browser that will never see it, or for a spec that has not asked.
    if (!welcomePossible(context)) return;
    if (!shouldWelcome(context, countWelcomePage(pathname))) return;
    // A notice not up yet is held from the decision on, or it would come up
    // during the delay and go again as the welcome opened; one already up
    // from an earlier page stays until then.
    if (!cookieNoticeUp()) holdCookieNotice(true);
    let opened = false;
    const opening = window.setTimeout(() => {
      if (welcomeWouldInterrupt()) {
        // Not over that: the next page tries again, and the notice may come
        // up meanwhile.
        holdCookieNotice(false);
        return;
      }
      opened = true;
      holdCookieNotice(true);
      markWelcomeSeen();
      setOpen(true);
    }, WELCOME_DELAY_MS);
    return () => {
      window.clearTimeout(opening);
      // Once it is open the notice waits until it closes: a page changed
      // under it (the browser's back button) does not close it.
      if (!opened) holdCookieNotice(false);
    };
  }, [e2e, pathname]);

  // The shell going, to the sign-in pages through "Criar conta" or "Entrar"
  // with the dialog still open, lets the notice up there.
  useEffect(() => () => holdCookieNotice(false), []);

  const lines = [
    tri(lang, "Seus jogos.", "Your games.", "Tus juegos."),
    tri(lang, "Suas jornadas.", "Your journeys.", "Tus recorridos."),
    tri(
      lang,
      "Uma comunidade que joga junto.",
      "A community that plays together.",
      "Una comunidad que juega unida.",
    ),
  ];

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Closed, however it closed: the notice may come up now.
        if (!next) holdCookieNotice(false);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          ref={popup}
          className={dialogPopupClass({
            size: "lg",
            inset: "flush",
            className:
              "isolate text-center sm:min-h-[min(34rem,calc(100dvh-32px))]",
          })}
          data-tone="dark"
          initialFocus={popup}
          data-welcome
        >
          <span
            className={cn("absolute inset-0 -z-1", accessGradientClass)}
            aria-hidden
          />
          <span className="absolute inset-0 -z-1" aria-hidden>
            {art}
          </span>
          <span
            className="absolute inset-0 -z-1 bg-linear-to-b from-panel/45 via-panel/75 to-panel/95"
            aria-hidden
          />
          {/* The decoration of the gradient alone, over the scrim so it
              reads to the dialog's foot: once the game's picture has come
              (`data-access-art`), the picture is the dialog's and this
              goes. */}
          <AmbientBackdrop
            scene="dialog"
            className="-z-1 [[data-welcome]:has([data-access-art])_&]:hidden"
          />
          <div className="flex flex-1 flex-col items-center justify-between gap-10 px-6 pt-14 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-12 sm:pt-16 sm:pb-12">
            <span className="flex items-center gap-2.5 text-24 font-[760] tracking-[-0.055em] text-fg">
              <Image
                className="size-10 rounded-10 object-cover outline outline-white/10 -outline-offset-1"
                src="/logo-mark.webp"
                alt=""
                width={40}
                height={40}
              />
              uloggd
            </span>
            <Dialog.Title className="m-0 flex flex-col text-28 leading-[1.14] font-[740] tracking-[-0.035em] text-balance sm:text-30">
              <span className="text-fg">{lines[0]}</span>
              <span className="text-fg">{lines[1]}</span>
              <span className="text-fg/70">{lines[2]}</span>
            </Dialog.Title>
            <div className="flex w-full max-w-80 flex-col items-center gap-2">
              <Link
                href={`/${lang}/login?mode=signup`}
                className={buttonClass({
                  tone: "primary",
                  size: "lg",
                  className: "w-full",
                })}
                data-ui
              >
                {tri(lang, "Criar conta", "Create account", "Crear cuenta")}
              </Link>
              <Dialog.Close
                className={buttonClass({
                  tone: "quiet",
                  size: "lg",
                  className: "w-full text-fg",
                })}
                data-ui
              >
                {tri(
                  lang,
                  "Explorar o site",
                  "Explore the site",
                  "Explorar el sitio",
                )}
              </Dialog.Close>
              <p className="m-0 mt-3 text-13 text-fg/80">
                {tri(
                  lang,
                  "Já tem uma conta?",
                  "Already have an account?",
                  "¿Ya tienes cuenta?",
                )}{" "}
                <Link
                  href={`/${lang}/login`}
                  className="font-semibold text-brand-bright no-underline hover:underline focus-visible:underline"
                  data-ui
                >
                  {tri(lang, "Entrar", "Sign in", "Entrar")}
                </Link>
              </p>
            </div>
          </div>
          <Dialog.Close
            className={cn(dialogCloseClass, "absolute top-3 right-3 m-0")}
            aria-label={uiText(lang).close}
            data-ui
          >
            <X size={18} aria-hidden />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
