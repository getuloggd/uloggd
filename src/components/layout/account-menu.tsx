"use client";

import { cn } from "@/shared/utils/utils";
import { accountButtonClass, RAIL_LABEL } from "./sidebar-classes";
import { getMediaUrl } from "@/features/media/media-url";

/* eslint-disable @next/next/no-img-element */

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { avatarInitial } from "@/features/profile/avatar";
import {
  ChevronDown,
  FilePen,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState, type ComponentProps } from "react";
import {
  VerifiedBadge,
  VerifiedDialog,
  VerifiedNameMark,
} from "@/features/profile/components/verified-badge";
import {
  LevelDialog,
  LevelMark,
  ProfileLevelBadge,
} from "@/features/profile/components/profile-level-badge";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useXpStanding } from "@/features/profile/components/xp-feedback-provider";
import {
  OpenReportsBadge,
  useOpenReportCount,
} from "@/features/moderation/components/open-reports";
import {
  PUSH_ENDPOINT_FIELD,
  browserPushEndpoint,
} from "@/features/notifications/push-endpoint";
import {
  AccountsDialog,
  SignOutEntries,
  SwitchAccountEntry,
  useAccountSwitcher,
} from "./account-switcher";
import { listReadsSettled } from "@/features/auth/device-accounts-client";
import {
  confirmGalleryAccountChange,
  galleryAccountChangeFailed,
} from "@/features/screenshots/upload/upload-queue";

export type NavigationAccount = {
  id: string;
  email: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
  role: "USER" | "MODERATOR" | "ADMIN";
};

/**
 * The account row at the foot of the sidebar.
 *
 * The whole row is the menu trigger. Splitting it, with the name as a link to
 * the profile and only the caret opening the menu, left the caret as a bare
 * glyph on a row of text: it stopped reading as a button, which is a worse
 * trade than the shortcut was worth.
 *
 * The menu keeps destinations that belong to the account itself. The wallet
 * remains a header action, while settings and moderation live here instead of
 * competing with the person's main navigation destinations. The other
 * accounts in this browser are here too ("Mudar de conta",
 * `account-switcher.tsx`), above the ways out.
 */
const ACCOUNT_INITIAL =
  "grid size-9 flex-none place-items-center overflow-hidden rounded-full border border-control bg-inset font-interface text-12 leading-[normal] font-bold text-fg [&>img]:block [&>img]:size-full [&>img]:object-cover";

/** The room between the account row and the menu over it. */
const MENU_GAP = 8;

type MenuOffset = Extract<
  NonNullable<ComponentProps<typeof DropdownMenu.Content>["sideOffset"]>,
  (...args: never[]) => unknown
>;

/**
 * Where the sidebar's menu opens: above the account row, over the
 * sidebar's own rows. Its top edge fell wherever its height put it, and a
 * few pixels into a row it left a strip of that row above the menu: the
 * page's own row is highlighted, so a grey band sat on the menu's edge. A
 * row the menu would cut with less than half of it showing is covered whole
 * instead (the menu rises by what showed and the 3px between rows); a row
 * mostly showing stays, plainly a row behind the menu. The drawer's menu
 * has no sidebar around it and keeps the plain gap.
 */
function clearRowsOffset(
  anchor: HTMLElement | null,
  side: string,
  height: number,
) {
  const rows = anchor
    ?.closest(".sidebar")
    ?.querySelectorAll("nav a, nav button");
  if (side !== "top" || !anchor || !rows) return MENU_GAP;
  const top = anchor.getBoundingClientRect().top - MENU_GAP - height;
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    const showing = top - box.top;
    if (showing > 0 && box.bottom > top && showing < box.height / 2)
      return MENU_GAP + showing + 3;
  }
  return MENU_GAP;
}

/**
 * Revoke the native session, then navigate after the server clears its
 * cookies.
 *
 * The route answers with a redirect meant for a form post. Followed here,
 * it was one more request whose failure left the tab looking signed in:
 * when that redirect pointed at the internal listener, the cookies were
 * already gone but the fetch threw, so the page never moved until a manual
 * reload. The cookies arrive with the redirect itself, so it is not
 * followed; this navigates on its own. Shared by every account menu.
 *
 * Every account in the browser signs out ("Sair de todas as contas"), and
 * this browser's push endpoint goes along so none of them keeps being
 * pushed to here. A list read still on its way is waited for first, since
 * its answer would write a device cookie back after the sign-out
 * (`listReadsSettled`). Answers whether the page is on its way to the login
 * page.
 */
export function useSignOut(lang: UiLang) {
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    if (signingOut) return false;
    // Gallery uploads still to go are this account's: what has not started
    // is cancelled and the one being sent is waited for, or nobody signs
    // out (`upload-queue.ts`).
    if (!(await confirmGalleryAccountChange("signout"))) return false;
    setSigningOut(true);
    try {
      const [pushEndpoint] = await Promise.all([
        browserPushEndpoint(),
        listReadsSettled(),
      ]);
      const response = await fetch(`/${lang}/auth/signout`, {
        method: "POST",
        credentials: "same-origin",
        redirect: "manual",
        body: pushEndpoint
          ? new URLSearchParams({ [PUSH_ENDPOINT_FIELD]: pushEndpoint })
          : undefined,
      });
      if (!response.ok && response.type !== "opaqueredirect")
        throw new Error("signout_failed");
      window.location.replace(`/${lang}/login`);
      return true;
    } catch {
      // Still signed in: the uploads' guards stand again.
      galleryAccountChangeFailed();
      setSigningOut(false);
      return false;
    }
  }
  return { signingOut, signOut };
}

export function AccountMenu({
  account,
  lang,
  onNavigate,
  variant = "sidebar",
}: {
  account: NavigationAccount;
  lang: UiLang;
  onNavigate?: () => void;
  variant?: "sidebar" | "drawer";
}) {
  const t = uiText(lang);
  const handle = account.username ? `@${account.username}` : account.email;
  const label = account.displayName || handle;
  const initial = avatarInitial(account);
  const profileHref = account.username
    ? `/${lang}/u/${account.username}`
    : `/${lang}/onboarding/username`;
  const standing = useXpStanding();
  // Staff learn that reports are waiting from here, without the console
  // open: the same polled count the console's title uses.
  const staff = account.role === "ADMIN" || account.role === "MODERATOR";
  const openReports = useOpenReportCount(staff);

  const switcher = useAccountSwitcher(lang, useSignOut(lang));
  const trigger = useRef<HTMLButtonElement>(null);
  // The level and the check mark at the menu's head open their dialogs here,
  // beside the menu rather than inside it: a menu item that opens a dialog
  // closes its menu, and a dialog living in the menu would close with it.
  // The menu is controlled for that, and focus goes back to the account
  // button once the dialog closes, since the badge that opened it is gone.
  const [menuOpen, setMenuOpen] = useState(false);
  const [badgeDialog, setBadgeDialog] = useState<"level" | "verified" | null>(
    null,
  );
  const openBadgeDialog = (which: "level" | "verified") => {
    setMenuOpen(false);
    setBadgeDialog(which);
  };
  const closeBadgeDialog = (open: boolean) => {
    if (!open) setBadgeDialog(null);
  };
  const sideOffset = useCallback<MenuOffset>(
    ({ side, positioner }) =>
      clearRowsOffset(trigger.current, side, positioner.height),
    [],
  );

  return (
    <>
      <DropdownMenu.Root
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (open) switcher.opened();
        }}
      >
        <DropdownMenu.Trigger
          ref={trigger}
          className={accountButtonClass(variant)}
          data-ui
          data-account
        >
          <span className="relative flex-none">
            <span className={ACCOUNT_INITIAL}>
              {account.avatarUrl ? (
                <img src={getMediaUrl(account.avatarUrl)} alt="" />
              ) : (
                initial
              )}
            </span>
            {/* A dot on the row that opens the menu, since the count itself is
              inside it. */}
            {staff && openReports ? (
              <span
                className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-panel bg-alert"
                aria-hidden
              />
            ) : null}
          </span>
          <span className={cn("min-w-0", variant === "sidebar" && RAIL_LABEL)}>
            <strong className="flex min-w-0 items-center gap-1.5 text-12 text-fg">
              <span className="min-w-0 truncate">{label}</span>
              {/* Marks, not badges: this whole row is the trigger, and a button
                inside a button is invalid. The interactive pair lives in the
                menu below, where each has room to open what it describes. */}
              {standing && <LevelMark lang={lang} standing={standing} />}
              {account.verified && <VerifiedNameMark />}
            </strong>
            <small className="mt-0.75 block truncate text-11 text-muted">
              {handle}
            </small>
          </span>
          <ChevronDown
            size={15}
            className={cn("text-muted", variant === "sidebar" && RAIL_LABEL)}
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          {/* As wide as the account row it opens from, so it stays inside
            the sidebar's edge (a fixed 232px ran 12px past it) and fills
            the drawer's row on a phone. The rail's 48px row is too narrow
            to read, so it never goes under 208px. */}
          <DropdownMenu.Content
            className="isolate w-(--anchor-width) min-w-52"
            align="start"
            side="top"
            sideOffset={sideOffset}
            collisionPadding={12}
          >
            <div className="p-2.25 [&>*]:block [&>*]:truncate">
              <strong className="flex! min-w-0 items-center gap-1.5 text-11">
                <span className="min-w-0 truncate">{label}</span>
                {standing && (
                  <ProfileLevelBadge
                    lang={lang}
                    standing={standing}
                    onOpen={() => openBadgeDialog("level")}
                  />
                )}
                {account.verified && (
                  <VerifiedBadge
                    lang={lang}
                    profileId={account.id}
                    onOpen={() => openBadgeDialog("verified")}
                  />
                )}
              </strong>
              <span className="mt-1 text-11 text-muted">{handle}</span>
              <small className="mt-0.75 text-10 text-muted">
                {account.email}
              </small>
            </div>
            <DropdownMenu.Separator />
            <DropdownMenu.Item asChild>
              <Link href={profileHref} onClick={onNavigate}>
                <UserRound size={16} />
                {t.seeProfile}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild>
              <Link href={`/${lang}/settings?tab=general`} onClick={onNavigate}>
                <Settings size={16} />
                {tri(lang, "Configurações", "Settings", "Configuración")}
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild>
              <Link href={`/${lang}/drafts`} onClick={onNavigate}>
                <FilePen size={16} />
                {tri(lang, "Rascunhos", "Drafts", "Borradores")}
              </Link>
            </DropdownMenu.Item>
            {staff && (
              <DropdownMenu.Item asChild>
                <Link href={`/${lang}/moderation`} onClick={onNavigate}>
                  <ShieldCheck size={16} />
                  {tri(lang, "Moderação", "Moderation", "Moderación")}
                  <OpenReportsBadge count={openReports} lang={lang} />
                </Link>
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Separator />
            <SwitchAccountEntry
              switcher={switcher}
              lang={lang}
              nested={variant === "sidebar"}
              onNavigate={onNavigate}
            />
            <DropdownMenu.Separator />
            <SignOutEntries switcher={switcher} lang={lang} />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <AccountsDialog switcher={switcher} lang={lang} onNavigate={onNavigate} />
      {standing && (
        <LevelDialog
          lang={lang}
          standing={standing}
          open={badgeDialog === "level"}
          onOpenChange={closeBadgeDialog}
          finalFocus={trigger}
        />
      )}
      {account.verified && (
        <VerifiedDialog
          lang={lang}
          profileId={account.id}
          open={badgeDialog === "verified"}
          onOpenChange={closeBadgeDialog}
          finalFocus={trigger}
        />
      )}
    </>
  );
}
