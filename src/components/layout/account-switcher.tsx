"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  LoaderCircle,
  LogOut,
  Plus,
  RotateCcw,
  UsersRound,
  X,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { statusPillClass } from "@/components/ui/status-pill";
import { avatarInitial } from "@/features/profile/avatar";
import { VerifiedNameMark } from "@/features/profile/components/verified-badge";
import type {
  DeviceAccount,
  DeviceAccounts,
} from "@/features/auth/device-accounts";
import {
  DeviceAccountsError,
  leaveDeviceAccount,
  listDeviceAccounts,
  switchDeviceAccount,
} from "@/features/auth/device-accounts-client";
import {
  accountHandle,
  accountName,
  afterSwitch,
  leaveBySigningOut,
  rememberWayBack,
  switchDestination,
} from "@/features/auth/account-switch";
import { accountSwitchText } from "@/features/auth/account-switch-text";
import { addAccountPath } from "@/features/auth/add-account";
import {
  confirmGalleryAccountChange,
  galleryAccountChangeFailed,
  useGalleryAccountChangeAsks,
} from "@/features/screenshots/upload/upload-queue";
import { reportStaleAccount } from "@/shared/api/account-change";
import { pageViewer } from "@/shared/api/viewer-header";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/*
 * "Mudar de conta": the accounts signed in on this browser, in the account
 * menus (the sidebar's, the phone drawer's and the developer portal's).
 *
 * Nothing here decides anything. The routes under /api/account/accounts
 * hold the tokens, ask for the second factor again on every switch and
 * refuse a stale tab; this lists what they answer and goes where they say.
 * A switch ends in a full load, so every provider on the page starts over
 * as the new account and the viewer the page names is the new one.
 */

/**
 * The list as last read on this page. A menu opened again shows it at once
 * and asks again behind it, so an account signed out in another tab drops
 * out a moment later rather than the menu starting empty every time.
 */
let lastRead: DeviceAccounts | null = null;

type Busy = { kind: "switch" | "leave"; handle: string | null } | null;
type EveryAccount = { signingOut: boolean; signOut: () => Promise<boolean> };

export type AccountSwitcher = ReturnType<typeof useAccountSwitcher>;

/**
 * The state behind one account menu. `everyAccount` is the menu's
 * `useSignOut`, the one way out that signs every account out.
 */
export function useAccountSwitcher(lang: UiLang, everyAccount: EveryAccount) {
  const text = accountSwitchText(lang);
  const [read, setRead] = useState<DeviceAccounts | null>(lastRead);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  // What went wrong last, and where: a failed switch is told in the list
  // it was chosen from, a failed sign-out beside "Sair".
  const [problem, setProblem] = useState<{
    text: string;
    from: "switch" | "leave";
  } | null>(null);
  const [dialog, setDialog] = useState<"switch" | "manage" | null>(null);
  // Where this page sends a new account: the same page, or its section's
  // root when only the account that owns it can open it.
  const [here, setHere] = useState<string | null>(null);

  const accounts = read?.accounts ?? [];
  const active = accounts.find((account) => account.active) ?? null;

  /**
   * Read when a menu opens, never with the page: each account is read in a
   * transaction of its own on the server.
   */
  const load = useCallback(async () => {
    setHere(
      switchDestination(window.location.pathname, window.location.search),
    );
    try {
      const answer = await listDeviceAccounts();
      lastRead = answer;
      setRead(answer);
      setFailed(false);
    } catch {
      // A list already on screen stays; only an empty one says it failed.
      setFailed(true);
    }
  }, []);

  function fail(from: "switch" | "leave", words: string | null) {
    setProblem(words ? { text: words, from } : null);
  }

  function failureText(failure: unknown, fallback: string) {
    const refusal =
      failure instanceof DeviceAccountsError ? failure.refusal : "failed";
    if (refusal === "account_changed") {
      // The page offers the reload; repeating it here says nothing new.
      reportStaleAccount();
      return null;
    }
    if (refusal === "rate_limited") return text.switchLimited;
    if (refusal === "unknown_account") {
      void load();
      return text.accountGone;
    }
    return fallback;
  }

  async function switchTo(account: DeviceAccount) {
    if (busy || everyAccount.signingOut) return;
    if (account.active) {
      setDialog(null);
      return;
    }
    // Gallery uploads still to go are this account's: the session decides
    // whose gallery they land in, so what has not started is cancelled and
    // the one being sent is waited for, or nothing changes
    // (`upload-queue.ts`).
    if (!(await confirmGalleryAccountChange("switch"))) return;
    setBusy({ kind: "switch", handle: account.handle });
    setProblem(null);
    try {
      const answer = await switchDeviceAccount(account.handle);
      rememberWayBack(active?.handle ?? null);
      // Still busy while the page loads: nothing here can be sent twice.
      window.location.replace(
        afterSwitch(
          lang,
          switchDestination(window.location.pathname, window.location.search),
          answer.account.second_factor_owed,
        ),
      );
    } catch (failure) {
      // Still this account: the uploads' guards stand again.
      galleryAccountChangeFailed();
      fail("switch", failureText(failure, text.switchFailed));
      setBusy(null);
    }
  }

  /**
   * Signs one account out of this browser, and only it: the active one
   * when `account` is null or active, and then the next account becomes
   * active, or the login page opens when none is left. Its notifications
   * stop arriving here too.
   */
  async function leave(account: DeviceAccount | null) {
    if (busy || everyAccount.signingOut) return;
    const leavingActive = !account || account.active;
    if (leavingActive && !(await confirmGalleryAccountChange("signout")))
      return;
    setBusy({ kind: "leave", handle: account?.handle ?? null });
    setProblem(null);
    try {
      const answer = await leaveDeviceAccount({
        // The active account is named by the page instead, so a stale tab
        // never signs out an account it is not showing.
        ...(account && !account.active ? { handle: account.handle } : {}),
        then: "next",
        viewer: pageViewer(),
        forgetPush: true,
      });
      if (!leavingActive) {
        setBusy(null);
        await load();
        return;
      }
      const next = answer.active;
      window.location.replace(
        next
          ? afterSwitch(
              lang,
              switchDestination(
                window.location.pathname,
                window.location.search,
              ),
              next.second_factor_owed,
            )
          : `/${lang}/login`,
      );
    } catch (failure) {
      // A replica still on the previous build has no such route while a
      // deploy rolls; with no other account in the list, its sign-out route
      // does the same thing (`leaveBySigningOut`), without asking again.
      if (
        leavingActive &&
        failure instanceof DeviceAccountsError &&
        leaveBySigningOut(failure.refusal, read)
      ) {
        const left = await everyAccount.signOut();
        if (left) return;
        fail("leave", text.signOutFailed);
      } else fail("leave", failureText(failure, text.signOutFailed));
      // Still this account: the uploads' guards stand again.
      galleryAccountChangeFailed();
      setBusy(null);
    }
  }

  return {
    read,
    accounts,
    active,
    /** More than one account: "Sair de todas as contas" is offered. */
    several: accounts.length > 1,
    /** No room for another account in this browser. */
    full: read !== null && accounts.length >= read.limit,
    /** The list never arrived. */
    failed: failed && read === null,
    busy,
    /** The last failure's words, wherever it happened. */
    error: problem?.text ?? null,
    /** Where it happened: the list of accounts, or a way out. */
    errorFrom: problem?.from ?? null,
    dialog,
    addHref: addAccountPath(lang, here),
    load,
    switchTo,
    leave,
    signOutAll: everyAccount.signOut,
    signingOutAll: everyAccount.signingOut,
    /** Called when a menu opens. */
    opened() {
      setProblem(null);
      void load();
    },
    openDialog(mode: "switch" | "manage") {
      setProblem(null);
      setDialog(mode);
      void load();
    },
    closeDialog() {
      if (!busy) setDialog(null);
    },
    /** Before leaving for the add form: the account to come back to. */
    addingAccount() {
      rememberWayBack(active?.handle ?? null);
    },
  };
}

const AVATAR_SIZES = {
  xs: ["size-6", 24],
  sm: ["size-8", 32],
  md: ["size-9", 36],
} as const;

/** A round picture of the account, or its letter. */
export function AccountAvatar({
  account,
  size,
}: {
  account: Pick<DeviceAccount, "avatar_url" | "username" | "display_name">;
  /** `xs` is the code page's account chip; `sm` a menu row; `md` a sheet's. */
  size: "xs" | "sm" | "md";
}) {
  // A square whatever the photo: the base style lets an image keep its own
  // proportions, so the size is set in CSS and the photo cropped.
  const [box, pixels] = AVATAR_SIZES[size];
  return account.avatar_url ? (
    <Image
      className={cn(
        box,
        "flex-none rounded-full border border-control object-cover",
      )}
      src={account.avatar_url}
      alt=""
      width={pixels}
      height={pixels}
    />
  ) : (
    <span
      className={cn(
        box,
        "grid flex-none place-items-center rounded-full border border-control bg-inset font-interface text-11 leading-[normal] font-bold text-fg",
      )}
      aria-hidden
    >
      {avatarInitial(account)}
    </span>
  );
}

/** Name and @username, with the marks that belong beside them. */
function AccountLines({
  account,
  lang,
}: {
  account: DeviceAccount;
  lang: UiLang;
}) {
  const text = accountSwitchText(lang);
  const handle = accountHandle(account);
  return (
    <span className="grid min-w-0 flex-1 gap-0.5 text-left">
      {/* The name's 12px on the row, which the verified mark beside it is
          one em of: it took the menu's 11px, and in the dialog the page's
          16px beside a 12px name. */}
      <span className="flex min-w-0 items-center gap-1.5 text-12">
        <span className="min-w-0 truncate font-semibold text-fg">
          {accountName(account)}
        </span>
        {account.verified && <VerifiedNameMark />}
        {account.suspended && (
          <span className={statusPillClass({ tone: "danger" })}>
            {text.suspended}
          </span>
        )}
      </span>
      {/* The name already is the @username when there is no display name. */}
      {account.display_name && handle && (
        <span className="truncate text-11 font-normal text-muted">
          {handle}
        </span>
      )}
      {account.active && <span className="sr-only">{text.current}</span>}
    </span>
  );
}

/** Two rows in the shape of an account, while the list is on its way. */
function AccountRowsSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex min-h-12 items-center gap-2.5 px-2.25 pointer-coarse:min-h-13"
        >
          <span className="skeleton-block size-8 flex-none rounded-full" />
          <span className="grid flex-1 gap-1.5">
            <span className="skeleton-block h-3 w-[62%]" />
            <span className="skeleton-block h-2.5 w-[40%]" />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * "Mudar de conta" in a menu. Where there is room beside the menu it opens
 * the list as a submenu, in Discord's shape; on a phone a nested menu has
 * nowhere to go, so the row opens a sheet with the same list instead.
 */
export function SwitchAccountEntry({
  switcher,
  lang,
  nested,
  onNavigate,
}: {
  switcher: AccountSwitcher;
  lang: UiLang;
  nested: boolean;
  onNavigate?: () => void;
}) {
  const text = accountSwitchText(lang);
  // Gallery uploads still going make a switch ask first, over the page.
  const asks = useGalleryAccountChangeAsks();
  if (!nested)
    return (
      <DropdownMenu.Item onSelect={() => switcher.openDialog("switch")}>
        <ArrowLeftRight size={16} />
        {text.switchAccount}
        <ChevronRight size={15} className="text-muted" />
      </DropdownMenu.Item>
    );
  const { accounts, busy } = switcher;
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger data-account-switch>
        <ArrowLeftRight size={16} />
        {text.switchAccount}
        <ChevronRight size={15} className="text-muted" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className="w-70"
          sideOffset={6}
          collisionPadding={12}
        >
          {switcher.read ? (
            accounts.map((account) => (
              <DropdownMenu.Item
                key={account.handle}
                className="min-h-12 gap-2.5 py-1.5 pointer-coarse:min-h-13"
                // Open while a switch is on its way, so a refusal is read
                // where it was asked; the account in use just closes it.
                closeOnClick={account.active || asks}
                disabled={busy !== null}
                aria-current={account.active || undefined}
                onSelect={() => void switcher.switchTo(account)}
              >
                <AccountAvatar account={account} size="sm" />
                <AccountLines account={account} lang={lang} />
                {busy?.handle === account.handle ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : account.active ? (
                  <Check size={15} className="text-brand-bright" aria-hidden />
                ) : null}
              </DropdownMenu.Item>
            ))
          ) : switcher.failed ? (
            <DropdownMenu.Item
              closeOnClick={false}
              onSelect={() => void switcher.load()}
            >
              <RotateCcw size={16} />
              <span className="grid gap-0.5">
                {text.tryAgain}
                <small className="text-10 font-normal text-muted">
                  {text.loadFailed}
                </small>
              </span>
            </DropdownMenu.Item>
          ) : (
            <AccountRowsSkeleton />
          )}
          {switcher.errorFrom === "switch" && (
            <p
              className="m-0 px-2.25 py-1.5 text-11 leading-normal text-pretty text-danger"
              role="alert"
            >
              {switcher.error}
            </p>
          )}
          <DropdownMenu.Separator />
          <AddAccountItem
            switcher={switcher}
            lang={lang}
            onNavigate={onNavigate}
          />
          <DropdownMenu.Item onSelect={() => switcher.openDialog("manage")}>
            <UsersRound size={16} />
            {text.manageAccounts}
          </DropdownMenu.Item>
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}

/** "Adicionar conta", or the reason it cannot be pressed. */
function AddAccountItem({
  switcher,
  lang,
  onNavigate,
}: {
  switcher: AccountSwitcher;
  lang: UiLang;
  onNavigate?: () => void;
}) {
  const text = accountSwitchText(lang);
  if (switcher.full)
    return (
      <DropdownMenu.Item disabled className="min-h-12 py-1.5">
        <Plus size={16} />
        <span className="grid gap-0.5">
          {text.addAccount}
          <small className="text-10 font-normal text-muted">{text.limit}</small>
        </span>
      </DropdownMenu.Item>
    );
  return (
    <DropdownMenu.Item asChild>
      <Link
        href={switcher.addHref}
        onClick={() => {
          switcher.addingAccount();
          onNavigate?.();
        }}
      >
        <Plus size={16} />
        {text.addAccount}
      </Link>
    </DropdownMenu.Item>
  );
}

/**
 * The menu's way out: "Sair da conta" leaves the account this page shows
 * and moves to the next one; "Sair de todas as contas" sits beside it
 * whenever the browser holds more than one.
 */
export function SignOutEntries({
  switcher,
  lang,
}: {
  switcher: AccountSwitcher;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const text = accountSwitchText(lang);
  const leaving = switcher.busy?.kind === "leave";
  const pending = switcher.busy !== null || switcher.signingOutAll;
  // The rows stay open to show their spinner, unless gallery uploads make
  // them ask first: the question opens over the page, not under the menu.
  const asks = useGalleryAccountChangeAsks();
  return (
    <>
      <DropdownMenu.Item
        tone="danger"
        closeOnClick={asks}
        disabled={pending}
        onSelect={() => void switcher.leave(null)}
      >
        {leaving ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <LogOut size={16} />
        )}
        {leaving ? text.signingOut : t.signOut}
      </DropdownMenu.Item>
      {switcher.several && (
        <DropdownMenu.Item
          tone="danger"
          closeOnClick={asks}
          disabled={pending}
          onSelect={() => void switcher.signOutAll()}
        >
          {switcher.signingOutAll ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <LogOut size={16} />
          )}
          {text.signOutAll}
        </DropdownMenu.Item>
      )}
      {switcher.errorFrom === "leave" && switcher.dialog === null && (
        <p
          className="m-0 px-2.25 py-1.5 text-11 leading-normal text-pretty text-danger"
          role="alert"
        >
          {switcher.error}
        </p>
      )}
    </>
  );
}

const rowClass =
  "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-9 border border-edge bg-raised px-3.5 py-2.5";

/**
 * The accounts in a sheet on a phone, a card from 621px: "Mudar de conta"
 * where a submenu has no room, and "Gerenciar contas" everywhere, with a
 * "Sair" for each account and one for all of them.
 */
export function AccountsDialog({
  switcher,
  lang,
  onNavigate,
}: {
  switcher: AccountSwitcher;
  lang: UiLang;
  onNavigate?: () => void;
}) {
  const t = uiText(lang);
  const text = accountSwitchText(lang);
  const { dialog, accounts, busy } = switcher;
  // Kept through the closing animation, so the sheet does not change its
  // title on the way out.
  const [shown, setShown] = useState(dialog ?? "switch");
  if (dialog && dialog !== shown) setShown(dialog);
  const manage = shown === "manage";
  const pending = busy !== null || switcher.signingOutAll;

  return (
    <Dialog.Root
      open={dialog !== null}
      onOpenChange={(open) => {
        if (!open) switcher.closeDialog();
      }}
    >
      <Dialog.Portal>
        {/* Forced: on a phone the sheet opens from inside the drawer's own
            dialog, and Base UI draws a nested dialog's backdrop only when
            told to. Without it the drawer's links stayed bright right above
            the sheet, which read as part of the drawer. */}
        <Dialog.Overlay className={dialogBackdropClass()} forceRender />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm" })}
          data-accounts-dialog={shown}
        >
          <header className={dialogHeaderClass}>
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={dialogMarkClass({ className: "size-10 rounded-10" })}
                aria-hidden
              >
                {manage ? (
                  <UsersRound size={18} />
                ) : (
                  <ArrowLeftRight size={18} />
                )}
              </span>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {manage ? text.manageAccounts : text.switchAccount}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {manage ? text.manageDescription : text.switchDescription}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              disabled={pending}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>

          {switcher.read ? (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {accounts.map((account) => (
                <li key={account.handle} className="min-w-0">
                  {manage ? (
                    <div
                      className={cn(
                        rowClass,
                        account.active && "border-brand/35",
                      )}
                    >
                      <AccountAvatar account={account} size="md" />
                      <AccountLines account={account} lang={lang} />
                      <button
                        type="button"
                        className={dialogActionClass({
                          className: "min-h-9 flex-none px-3 text-12",
                        })}
                        disabled={pending}
                        aria-label={text.signOutOf(accountName(account))}
                        onClick={() => void switcher.leave(account)}
                        data-ui
                      >
                        {busy?.kind === "leave" &&
                        (busy.handle === account.handle ||
                          (busy.handle === null && account.active)) ? (
                          <LoaderCircle
                            className="spin"
                            size={14}
                            aria-hidden
                          />
                        ) : (
                          <LogOut size={14} aria-hidden />
                        )}
                        {text.signOut}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className={cn(
                        rowClass,
                        "cursor-pointer text-left transition-[background-color,border-color] duration-(--motion-quick) hover:not-disabled:border-line-strong hover:not-disabled:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed",
                        account.active && "border-brand/35",
                      )}
                      disabled={pending}
                      aria-current={account.active || undefined}
                      onClick={() => void switcher.switchTo(account)}
                      data-ui
                    >
                      <AccountAvatar account={account} size="md" />
                      <AccountLines account={account} lang={lang} />
                      {busy?.handle === account.handle ? (
                        <LoaderCircle
                          className="spin flex-none text-muted"
                          size={16}
                          aria-hidden
                        />
                      ) : account.active ? (
                        <Check
                          size={16}
                          className="flex-none text-brand-bright"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : switcher.failed ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-9 border border-edge bg-raised px-3.5 py-2.5">
              <span className="text-12 text-dim">{text.loadFailed}</span>
              <button
                type="button"
                className={dialogActionClass({
                  className: "min-h-9 px-3 text-12",
                })}
                onClick={() => void switcher.load()}
                data-ui
              >
                <RotateCcw size={14} aria-hidden />
                {text.tryAgain}
              </button>
            </div>
          ) : (
            <div className="grid gap-1.5" aria-hidden>
              {[0, 1].map((row) => (
                <div key={row} className={rowClass}>
                  <span className="skeleton-block size-9 flex-none rounded-full" />
                  <span className="grid flex-1 gap-1.5">
                    <span className="skeleton-block h-3 w-[55%]" />
                    <span className="skeleton-block h-2.5 w-[35%]" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {switcher.error && (
            <p
              className="m-0 text-12 leading-relaxed text-pretty text-danger"
              role="alert"
            >
              {switcher.error}
            </p>
          )}
          {switcher.full && (
            <p className="m-0 text-11 leading-relaxed text-muted">
              {text.limit}
            </p>
          )}

          {/* Wraps from 621px: "Cerrar sesión en todas las cuentas" and
              its neighbour are wider together than the card. */}
          <footer className={cn(dialogFooterClass, "sm:flex-wrap")}>
            {manage ? (
              <>
                <AddAccountAction
                  switcher={switcher}
                  lang={lang}
                  onNavigate={onNavigate}
                />
                {switcher.several && (
                  <button
                    type="button"
                    className={dialogActionClass({ tone: "danger" })}
                    disabled={pending}
                    onClick={() => void switcher.signOutAll()}
                    data-ui
                  >
                    {switcher.signingOutAll ? (
                      <LoaderCircle className="spin" size={15} aria-hidden />
                    ) : (
                      <LogOut size={15} aria-hidden />
                    )}
                    {text.signOutAll}
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={dialogActionClass()}
                  disabled={pending}
                  onClick={() => switcher.openDialog("manage")}
                  data-ui
                >
                  <UsersRound size={15} aria-hidden />
                  {text.manageAccounts}
                </button>
                <AddAccountAction
                  switcher={switcher}
                  lang={lang}
                  onNavigate={onNavigate}
                />
              </>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * "Adicionar conta" in either dialog: the accent's button in both, as the
 * way to more accounts. It was the accent in "Mudar de conta" and neutral
 * in "Gerenciar contas", so the same action changed weight between two
 * views of the same list.
 */
function AddAccountAction({
  switcher,
  lang,
  onNavigate,
}: {
  switcher: AccountSwitcher;
  lang: UiLang;
  onNavigate?: () => void;
}) {
  const text = accountSwitchText(lang);
  const content = (
    <>
      <Plus size={15} aria-hidden />
      {text.addAccount}
    </>
  );
  // Disabled at the limit, with the reason printed above the buttons.
  if (switcher.full || switcher.busy !== null || switcher.signingOutAll)
    return (
      <button
        type="button"
        className={dialogActionClass({ tone: "primary" })}
        disabled
        data-ui
      >
        {content}
      </button>
    );
  return (
    <Link
      href={switcher.addHref}
      className={dialogActionClass({ tone: "primary" })}
      onClick={() => {
        switcher.addingAccount();
        switcher.closeDialog();
        onNavigate?.();
      }}
      data-ui
    >
      {content}
    </Link>
  );
}
