"use client";

import { House } from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The pages a visitor may simply leave: signing in (with creating an
 * account, a forgotten password and the e-mail to confirm, all on
 * `/login`) and setting a new password. Not the code step or the username:
 * an account owing either is sent back to it from every other page
 * (`proxy.ts`), so a way to the site there would only land on the same
 * page again, and each has its own way out ("Sair").
 */
const LEAVABLE = new Set(["login", "auth/reset-password"]);

/**
 * "Voltar ao site": the one way back on the site, by the owner's exception
 * of 2026-10-21. The sign-in pages draw no sidebar, header or footer, so
 * without it a visitor who opened them could only leave through the
 * browser. A plain link to the home page, not a step back through the
 * browser's history: where it goes is the same whichever page came before.
 * On the picture's panel, top right, over the dark of its scrim (or the
 * accent's gradient).
 */
export function AccessExitLink({ lang }: { lang: UiLang }) {
  // Null outside the app router's tree (a test rendering the panel alone).
  const route = (useSelectedLayoutSegments() ?? [])
    .filter((segment) => !segment.startsWith("("))
    .join("/");
  if (!LEAVABLE.has(route)) return null;
  return (
    <Link
      href={`/${lang}`}
      className="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-8 bg-black/40 px-3 text-12 font-semibold text-white no-underline backdrop-blur-sm transition-colors duration-(--motion-quick) hover:bg-black/55 hover:text-white focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-11"
      data-ui
      data-access-exit
    >
      <House className="flex-none" size={14} aria-hidden />
      {/* The row's last resort (`AccessPanel`): ellipsised rather than
          pushed past the panel's edge, which clips it. */}
      <span className="min-w-0 truncate">
        {tri(lang, "Voltar ao site", "Back to the site", "Volver al sitio")}
      </span>
    </Link>
  );
}
