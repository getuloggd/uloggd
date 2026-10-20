"use client";

import * as Dialog from "./dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "./dialog-skin";
import { TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { PLAYER_PATH_SHAPE } from "@/shared/security/content-security-policy";

// The guards on the page that hold unsaved work right now, and whether the
// page is leaving on purpose. Settings keeps every opened tab mounted, so a
// Profile draft keeps its guard while the reader is on the Data tab; "Entrar
// de novo" and deleting the account sign out first and navigate after, and
// the browser's "Leave site?" then came up with the session already gone.
const holders = new Set<symbol>();
const listeners = new Set<() => void>();
let leavingOnPurpose = false;

function announce() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Marks some unsaved work as held until the returned function is called.
 * Each guard calls it while it is dirty.
 */
export function holdUnsavedWork() {
  const token = Symbol("unsaved work");
  holders.add(token);
  announce();
  return () => {
    if (holders.delete(token)) announce();
  };
}

/** Whether anything on the page holds unsaved work, for a control to say so. */
export function useUnsavedWork() {
  return useSyncExternalStore(
    subscribe,
    () => holders.size > 0,
    () => false,
  );
}

/**
 * For a page about to navigate away on purpose, after it has said what will
 * be lost: the browser's own prompt must not ask again once the session it
 * would keep is already gone.
 */
export function leaveWithoutAsking() {
  leavingOnPurpose = true;
}

/** Whether closing or leaving the page now should bring up the browser's prompt. */
export function asksBeforeUnload() {
  return holders.size > 0 && !leavingOnPurpose;
}

/**
 * Whether the page said it is leaving on purpose, for work that asks before
 * the tab closes on its own terms (the gallery's upload queue, which keeps
 * going across pages and is not a guard's unsaved edit).
 */
export function leavingWithoutAsking() {
  return leavingOnPurpose;
}

/**
 * Warns before leaving a screen with unsaved edits.
 *
 * In-app navigation is caught by listening for link clicks in the capture
 * phase, because the App Router has no way to block a navigation once it has
 * started. That keeps the warning as a normal dialog in our own style rather
 * than the browser's.
 *
 * Closing the tab still goes through beforeunload, whose dialog we cannot
 * style or replace. It stays on anyway: an unstyled warning beats losing the
 * text someone just wrote.
 *
 * Drawn on the site's dialog skin, the way every other "this will be lost"
 * question is (the library's ConfirmDialog), with the safe answer first.
 */
export function UnsavedChangesGuard({
  dirty,
  lang,
  message,
}: {
  dirty: boolean;
  lang: UiLang;
  message?: string;
}) {
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const release = holdUnsavedWork();

    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Staying on the same route is not leaving, so a tab or filter link
      // never triggers the warning.
      if (url.pathname === window.location.pathname) return;

      event.preventDefault();
      setTarget(url.pathname + url.search);
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (asksBeforeUnload()) event.preventDefault();
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      release();
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [dirty]);

  return (
    <Dialog.Root
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) setTarget(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm", tone: "danger" })}
        >
          <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
            <TriangleAlert size={20} />
          </span>
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>
              {tri(
                lang,
                "Sair sem salvar?",
                "Leave without saving?",
                "¿Salir sin guardar?",
              )}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {message ??
                tri(
                  lang,
                  "Você tem alterações que ainda não foram salvas. Se sair agora, elas serão perdidas.",
                  "You have changes that have not been saved. If you leave now, they will be lost.",
                  "Tienes cambios sin guardar. Si sales ahora, se perderán.",
                )}
            </Dialog.Description>
          </div>
          <footer className={dialogFooterClass}>
            <Dialog.Close className={dialogActionClass()} data-ui>
              {tri(lang, "Continuar aqui", "Stay here", "Quedarme aquí")}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone: "danger" })}
              data-ui
              onClick={() => {
                const next = target;
                setTarget(null);
                if (!next) return;
                // A player page only ever opens by a full load: its document
                // carries the frame policy for exactly one origin, and a soft
                // navigation would reach it without one. The edits were just
                // given up, so the browser must not ask again.
                if (
                  PLAYER_PATH_SHAPE.test(
                    new URL(next, window.location.href).pathname,
                  )
                ) {
                  leaveWithoutAsking();
                  window.location.href = next;
                  return;
                }
                router.push(next);
              }}
            >
              {tri(
                lang,
                "Sair mesmo assim",
                "Leave anyway",
                "Salir de todos modos",
              )}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
