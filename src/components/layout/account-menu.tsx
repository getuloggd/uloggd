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
  LoaderCircle,
  LogOut,
  Settings,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  VerifiedBadge,
  VerifiedNameMark,
} from "@/features/profile/components/verified-badge";
import {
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
 * competing with the person's main navigation destinations.
 */
const ACCOUNT_INITIAL =
  "grid size-9 flex-none place-items-center overflow-hidden rounded-full border border-control bg-inset font-interface text-12 leading-[normal] font-bold text-fg [&>img]:block [&>img]:size-full [&>img]:object-cover";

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
 * Every account in the browser signs out, and this browser's push endpoint
 * goes along so none of them keeps being pushed to here.
 */
export function useSignOut(lang: UiLang) {
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const pushEndpoint = await browserPushEndpoint();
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
    } catch {
      setSigningOut(false);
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

  const { signingOut, signOut } = useSignOut(lang);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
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
        <DropdownMenu.Content
          className="isolate w-58"
          align="start"
          side="top"
          sideOffset={8}
          collisionPadding={12}
        >
          <div className="p-2.25 [&>*]:block [&>*]:truncate">
            <strong className="flex! min-w-0 items-center gap-1.5 text-11">
              <span className="min-w-0 truncate">{label}</span>
              {standing && (
                <ProfileLevelBadge lang={lang} standing={standing} />
              )}
              {account.verified && (
                <VerifiedBadge lang={lang} profileId={account.id} />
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
          <DropdownMenu.Item
            tone="danger"
            disabled={signingOut}
            onSelect={(event) => {
              event.preventDefault();
              void signOut();
            }}
          >
            {signingOut ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <LogOut size={16} />
            )}
            {signingOut
              ? tri(lang, "Saindo…", "Signing out…", "Cerrando sesión…")
              : t.signOut}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
