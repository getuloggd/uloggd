"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { accountSwitchText } from "@/features/auth/account-switch-text";
import {
  ACCOUNT_STALE_EVENT,
  ACCOUNT_STORAGE_KEY,
  ACCOUNT_SWITCHED_EVENT,
} from "@/shared/api/account-change";
import { pageViewer } from "@/shared/api/viewer-header";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A tab reloads by itself once in a while at most. If it has to again
 * straight away, something keeps changing the account under it, and it
 * asks rather than reloading in a loop.
 */
const RELOADED_KEY = "uloggd:account-reloaded";
const RELOAD_SPACING_MS = 10_000;

const viewerHere = () => pageViewer() ?? "";

function storedViewer() {
  try {
    return window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function reloadedRecently() {
  try {
    const at = Number(window.sessionStorage.getItem(RELOADED_KEY));
    return Number.isFinite(at) && Date.now() - at < RELOAD_SPACING_MS;
  } catch {
    return false;
  }
}

function noteReload() {
  try {
    window.sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // Storage refused: the next change asks instead of reloading.
  }
}

/**
 * Keeps a tab on the account the browser is using (`account-change.ts`).
 *
 * Each page load says which account it was rendered for; a tab still
 * showing another one reloads when it hears that, or when it comes back to
 * the front and finds it out, so after "Mudar de conta" in one tab the
 * others follow. A write that was refused anyway (409 `account_changed`)
 * brings up the question instead: reload, or stay and read.
 */
export function AccountWatch({ lang }: { lang: UiLang }) {
  const text = accountSwitchText(lang);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    // This page is the browser's account now: say so, for the other tabs.
    // Only a change is written, so a tab opened on the same account wakes
    // nobody.
    try {
      if (storedViewer() !== viewerHere())
        window.localStorage.setItem(ACCOUNT_STORAGE_KEY, viewerHere());
    } catch {
      // Storage refused: this tab neither tells nor hears; its writes are
      // still refused by the server when they would land on another account.
    }
    // What this tab last knew the browser's account to be. Only a change
    // from it counts: a tab that signed in without a full load (the login
    // form refreshes in place) shows a newer account than it wrote, and
    // must not take its own sign-in for somebody else's.
    let seen = storedViewer();

    function moved(now: string | null) {
      if (now === null || now === viewerHere()) return;
      // A page with something better to do than reload says so (the Arcade
      // player ends its play and tells the person why).
      const reloading = window.dispatchEvent(
        new CustomEvent(ACCOUNT_SWITCHED_EVENT, {
          cancelable: true,
          detail: { viewer: now || null },
        }),
      );
      if (!reloading) return;
      if (reloadedRecently()) {
        setStale(true);
        return;
      }
      noteReload();
      window.location.reload();
    }

    function heard(now: string | null) {
      if (now === null || now === seen) return;
      seen = now;
      moved(now);
    }

    const storage = (event: StorageEvent) => {
      if (event.key === ACCOUNT_STORAGE_KEY) heard(event.newValue);
    };
    // A tab that slept through the change (frozen in the background, or
    // restored from the back/forward cache) finds out when it is seen.
    const visible = () => {
      if (document.visibilityState === "visible") heard(storedViewer());
    };
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) heard(storedViewer());
    };
    const refused = () => setStale(true);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", shown);
    window.addEventListener(ACCOUNT_STALE_EVENT, refused);
    return () => {
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", shown);
      window.removeEventListener(ACCOUNT_STALE_EVENT, refused);
    };
  }, []);

  return (
    <Dialog.Root open={stale} onOpenChange={setStale}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm" })}
          data-account-stale
        >
          <span className={dialogMarkClass()} aria-hidden>
            <RefreshCw size={20} />
          </span>
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>
              {text.staleTitle}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {text.staleDescription}
            </Dialog.Description>
          </div>
          <footer className={dialogFooterClass}>
            <Dialog.Close className={dialogActionClass()} data-ui>
              {text.notNow}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              onClick={() => {
                noteReload();
                window.location.reload();
              }}
              data-ui
            >
              <RefreshCw size={15} aria-hidden />
              {text.reload}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
