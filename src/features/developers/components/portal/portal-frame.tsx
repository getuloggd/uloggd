import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { PortalNav } from "./portal-nav";

export type PortalAccount = {
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

/**
 * The developer portal's frame, a site of its own like the docs: the mark
 * and "Developer Portal", the way to the docs and to the account, its
 * navigation on the left and the page.
 */
export function PortalFrame({
  lang,
  account,
  children,
}: {
  lang: UiLang;
  account: PortalAccount;
  children: ReactNode;
}) {
  const name = account.display_name || account.username || "";
  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-(--header-glass-base) px-4 backdrop-blur-[16px] sm:px-6 lg:px-8">
        <Link
          className="flex min-w-0 items-center gap-2.5 text-fg no-underline hover:text-fg"
          href={`/${lang}/developers`}
          data-ui
        >
          <Image
            className="flex-none rounded-[22%]"
            src="/icons/icon-192.png"
            alt=""
            width={30}
            height={30}
          />
          <span className="text-16 font-[760] tracking-[-0.04em]">uloggd</span>
          <span className="truncate text-11 font-[650] tracking-[0.08em] text-muted uppercase max-sm:hidden">
            Developer Portal
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <Link
            className="inline-flex h-10 items-center gap-1.5 rounded-8 px-3 text-13 font-semibold text-dim no-underline transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg"
            href={`/${lang}/developers/docs`}
            data-ui
          >
            {tri(lang, "Documentação", "Docs", "Documentación")}
            <ArrowUpRight size={14} aria-hidden />
          </Link>
          <span className="mx-1 h-6 w-px bg-line" aria-hidden />
          <Link
            className="flex items-center gap-2 rounded-full no-underline focus-visible:outline-2 focus-visible:outline-brand-bright"
            href={
              account.username ? `/${lang}/u/${account.username}` : `/${lang}`
            }
            aria-label={name}
            data-ui
          >
            {account.avatar_url ? (
              <Image
                className="size-9 rounded-full object-cover"
                src={getMediaUrl(account.avatar_url)}
                alt=""
                width={36}
                height={36}
              />
            ) : (
              <span className="grid size-9 place-items-center rounded-full bg-raised text-13 font-semibold text-dim">
                {(name[0] ?? "?").toUpperCase()}
              </span>
            )}
          </Link>
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-3 py-5 sm:px-6 md:flex-row md:gap-8 lg:px-8 lg:py-8">
        <aside className="md:w-56 md:flex-none">
          <div className="md:sticky md:top-24">
            <PortalNav lang={lang} />
          </div>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
