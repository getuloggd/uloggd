"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  Check,
  Languages,
  Palette,
  Settings,
} from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { useSignOut } from "@/components/layout/account-menu";
import {
  AccountsDialog,
  SignOutEntries,
  SwitchAccountEntry,
  useAccountSwitcher,
} from "@/components/layout/account-switcher";
import { FlagMark } from "@/components/shared/flag-mark";
import { LANGUAGES } from "@/components/layout/locale-switcher";
import { getMediaUrl } from "@/features/media/media-url";
import { ThemeSwitch } from "@/features/settings/components/theme-switch";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { usePortalData } from "./portal-data";

function Avatar({
  url,
  name,
  size,
}: {
  url: string | null;
  name: string;
  size: number;
}) {
  return url ? (
    <Image
      className="flex-none rounded-full object-cover"
      src={getMediaUrl(url)}
      alt=""
      width={size}
      height={size}
      // A square, whatever the photo: the base style lets an image keep its
      // own proportions, so the size is set here and the photo cropped.
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="grid flex-none place-items-center rounded-full bg-raised text-13 font-semibold text-dim"
      style={{ width: size, height: size }}
    >
      {(name[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** `sm`: a submenu has room beside the menu from here; below it, a sheet. */
const ROOMY = "(min-width: 621px)";

function subscribeRoomy(listener: () => void) {
  const query = window.matchMedia(ROOMY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * The account, from the portal's header: who is signed in, the theme, the
 * account's settings, the language, the other accounts in this browser and
 * signing out.
 */
export function PortalAccountMenu({
  lang,
  email,
}: {
  lang: UiLang;
  email: string;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const { me } = usePortalData();
  const router = useRouter();
  const pathname = usePathname();
  const switcher = useAccountSwitcher(lang, useSignOut(lang));
  const roomy = useSyncExternalStore(
    subscribeRoomy,
    () => window.matchMedia(ROOMY).matches,
    () => true,
  );
  if (!me) return <span className="skeleton-block size-9 rounded-full" />;
  const name = me.display_name || me.username || "";
  const language = LANGUAGES.find((one) => one.locale === lang);

  return (
    <>
      <DropdownMenu.Root
        onOpenChange={(open) => {
          if (open) switcher.opened();
        }}
      >
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="flex cursor-pointer items-center rounded-full transition-transform duration-(--motion-quick) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright active:scale-95"
            aria-label={t("Conta", "Account", "Cuenta")}
            data-ui
          >
            <Avatar url={me.avatar_url} name={name} size={36} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="w-72 p-1.5"
            align="end"
            sideOffset={8}
            collisionPadding={12}
          >
            <div className="flex items-center gap-3 p-2.5">
              <Avatar url={me.avatar_url} name={name} size={44} />
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-14 font-semibold text-fg">
                  {name}
                </span>
                <span className="truncate text-12 text-muted">{email}</span>
              </div>
            </div>
            <DropdownMenu.Separator />
            <div className="flex min-h-10 items-center justify-between gap-3 px-2.25">
              <span className="flex items-center gap-2 text-11 font-medium text-dim">
                <Palette size={16} aria-hidden />
                {t("Tema", "Theme", "Tema")}
              </span>
              <ThemeSwitch lang={lang} />
            </div>
            <DropdownMenu.Item asChild>
              <Link
                href={`/${lang}/settings?tab=general`}
                className="grid grid-cols-[16px_1fr_14px] gap-2.5"
              >
                <Settings size={16} />
                {t("Gerenciar conta", "Manage account", "Administrar cuenta")}
                <ArrowUpRight size={14} className="text-muted" />
              </Link>
            </DropdownMenu.Item>
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger className="grid grid-cols-[16px_1fr] gap-2.5">
                <Languages size={16} />
                <span className="flex flex-col">
                  {t("Idioma", "Language", "Idioma")}
                  <small className="text-11 font-normal text-muted">
                    {language?.label}
                  </small>
                </span>
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent className="p-1.5" sideOffset={6}>
                  {LANGUAGES.map((one) => (
                    <DropdownMenu.Item
                      key={one.locale}
                      className="grid grid-cols-[auto_1fr_16px] gap-2.5"
                      onSelect={() => {
                        const parts = pathname.split("/");
                        parts[1] = one.locale;
                        router.push(parts.join("/"));
                      }}
                    >
                      {/* The flag the site's language menu shows it by. */}
                      <FlagMark region={one.region} />
                      <span>{one.label}</span>
                      {one.locale === lang && (
                        <Check size={15} className="text-brand-bright" />
                      )}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
            <DropdownMenu.Separator />
            <SwitchAccountEntry
              switcher={switcher}
              lang={lang}
              nested={roomy}
            />
            <DropdownMenu.Separator />
            <SignOutEntries switcher={switcher} lang={lang} />
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <AccountsDialog switcher={switcher} lang={lang} />
    </>
  );
}
