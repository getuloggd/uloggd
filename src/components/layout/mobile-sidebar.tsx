"use client";

import { cn } from "@/shared/utils/utils";
import { SIGNED_OUT_ICON } from "./sidebar-classes";
import { getMediaUrl } from "@/features/media/media-url";

/* eslint-disable @next/next/no-img-element */

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Gamepad2,
  HomeIcon,
  LibraryBig,
  Images,
  ListTree,
  LockKeyhole,
  LogIn,
  Menu,
  Star,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { Brand } from "./brand";
import { AccountMenu, type NavigationAccount } from "./account-menu";
import type { UiLang } from "@/shared/i18n/ui-text";
import { awardsLabel } from "@/features/awards/awards";
import { navigationPathIsActive } from "@/shared/navigation/navigation";

type MobileSidebarProps = {
  lang: UiLang;
  isAuthenticated: boolean;
  account: NavigationAccount | null;
  labels: {
    menu: string;
    close: string;
    home: string;
    arcade: string;
    library: string;
    reviews: string;
    lists: string;
    gallery: string;
    profile: string;
    signIn: string;
    syncJourney: string;
    requiresSignIn: string;
  };
};

// A destination in the drawer: the sidebar's row, a little roomier.
const DRAWER_ROW =
  "flex min-h-13 items-center gap-3.5 rounded-8 px-3 text-13 font-[430] text-dim hover:bg-hover hover:text-fg data-active:bg-hover data-active:font-semibold data-active:text-fg data-active:[&_svg]:text-fg data-active:[&_svg]:[stroke-width:2.5]";

export function MobileSidebar({
  lang,
  labels,
  isAuthenticated,
  account,
}: MobileSidebarProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const username = account?.username;
  // Without a username, the personal pages all lead to choosing one, and the
  // link standing in for them is never the current page (even on that page,
  // or all six light up at once).
  const onboardingHref = `/${lang}/onboarding/username`;
  const ownPage = (path: string) =>
    username ? `/${lang}/${path}/${username}` : onboardingHref;
  const links = [
    [HomeIcon, labels.home, `/${lang}`, false],
    // The header holds search on a phone; Arcade, its neighbour in the
    // sidebar, is here, open to visitors like Home.
    [Gamepad2, labels.arcade, `/${lang}/arcade`, false],
    [LibraryBig, labels.library, ownPage("library"), true],
    [Star, labels.reviews, ownPage("reviews"), true],
    [ListTree, labels.lists, ownPage("lists"), true],
    [Images, labels.gallery, ownPage("gallery"), true],
    [Trophy, awardsLabel(lang), ownPage("awards"), true],
    [UserRound, labels.profile, ownPage("u"), true],
  ] as const;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          // `mobile-menu-button` is kept for tests that open the drawer.
          className="mobile-menu-button grid size-10 flex-none cursor-pointer place-items-center border-0 bg-transparent p-0 leading-0 text-fg sm:hidden"
          aria-label={labels.menu}
          data-ui
        >
          {account ? (
            <span
              className="grid size-8.5 place-items-center overflow-hidden rounded-full border border-control bg-inset font-interface text-11 leading-[normal] font-semibold text-fg [&>img]:block [&>img]:size-full [&>img]:object-cover"
              aria-hidden
            >
              {account.avatarUrl ? (
                <img src={getMediaUrl(account.avatarUrl)} alt="" />
              ) : (
                (account.displayName || account.username || account.email)
                  .slice(0, 1)
                  .toUpperCase()
              )}
            </span>
          ) : (
            <Menu size={22} />
          )}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn("drawer-backdrop", rootVeilClass("scrim"))}
        />
        <Dialog.Content
          // `mobile-drawer` is kept as a hook for tests.
          className="mobile-drawer fixed inset-y-0 left-0 z-(--layer-sheet) flex max-h-dvh w-[min(82vw,296px)] flex-col overflow-hidden border-0 border-r border-line-strong bg-panel px-4 pt-5 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-[24px_0_60px_var(--shadow-modal)] outline-0 data-open:animate-drawer-in data-closed:animate-drawer-out"
          aria-describedby={undefined}
        >
          <div className="flex flex-none items-center justify-between px-1">
            <Dialog.Title className="sr-only">{labels.menu}</Dialog.Title>
            {/* Home, as the links below are: it closes the menu as it goes. */}
            <Brand lang={lang} onNavigate={() => setOpen(false)} />
            <Dialog.Close
              aria-label={labels.close}
              className="grid size-10 cursor-pointer place-items-center rounded-7 border-0 bg-hover text-fg"
              data-ui
            >
              <X size={20} />
            </Dialog.Close>
          </div>
          <div className="-mx-2 mt-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 [scrollbar-color:var(--shell-line-strong)_transparent] [scrollbar-width:thin]">
            <nav className="mt-1 grid gap-0.75">
              {links.map(([Icon, label, href, requiresAuth]) =>
                requiresAuth && !isAuthenticated ? (
                  <span
                    className={cn(
                      DRAWER_ROW,
                      "cursor-not-allowed text-muted opacity-62",
                    )}
                    key={label}
                    aria-disabled="true"
                    aria-label={labels.requiresSignIn}
                  >
                    <Icon size={21} />
                    <span>{label}</span>
                    <LockKeyhole className="ml-auto text-muted" size={13} />
                  </span>
                ) : (
                  <Dialog.Close asChild key={label}>
                    <Link
                      href={href}
                      className={DRAWER_ROW}
                      data-ui
                      data-active={
                        (href !== onboardingHref &&
                          navigationPathIsActive(pathname, href)) ||
                        undefined
                      }
                    >
                      <Icon size={21} />
                      <span>{label}</span>
                    </Link>
                  </Dialog.Close>
                ),
              )}
            </nav>
          </div>
          {account ? (
            <AccountMenu
              account={account}
              lang={lang}
              onNavigate={() => setOpen(false)}
              variant="drawer"
            />
          ) : (
            <Dialog.Close asChild>
              <Link
                className="mt-auto flex flex-none items-center gap-2.5 rounded-9 border border-edge bg-raised p-3"
                href={`/${lang}/login`}
                data-ui
                data-account
              >
                <span className={SIGNED_OUT_ICON} aria-hidden>
                  <LogIn size={18} />
                </span>
                <div>
                  <strong className="block text-11">{labels.signIn}</strong>
                  <span className="mt-0.75 block text-11 text-muted">
                    {labels.syncJourney}
                  </span>
                </div>
              </Link>
            </Dialog.Close>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
