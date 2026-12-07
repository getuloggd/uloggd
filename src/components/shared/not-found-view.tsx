"use client";

import { Search } from "lucide-react";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { tri } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  StatusScreen,
  StatusScreenLinks,
  useBoundaryLang,
} from "./status-screen";

export function NotFoundView() {
  const lang = useBoundaryLang();
  return (
    <StatusScreen
      code="404"
      title={tri(
        lang,
        "Página não encontrada",
        "Page not found",
        "Página no encontrada",
      )}
      description={tri(
        lang,
        "O endereço pode ter mudado ou este conteúdo não existe mais. Se você procurava um jogo, busque pelo nome.",
        "The address may have changed, or this content no longer exists. If you were looking for a game, search for it by name.",
        "La dirección puede haber cambiado o este contenido ya no existe. Si buscabas un juego, búscalo por su nombre.",
      )}
    >
      {/* A real form: on a dead link, searching is the likeliest next step,
          and it works before the page has hydrated. The search box every
          other search on the site draws (the captures', the lists'): the field's well and outline around the magnifier, the
          words and the one search button inside it, ringed while anything
          in it has the keyboard. */}
      {/* Read by the secret badge for a page that does not exist
          (features/badges, DiscoveryListener). */}
      <span hidden data-discovery="not_found" />
      <form
        className={cn(
          "mt-7 flex min-h-11 w-full min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-1 pr-1 pl-3 text-muted",
          "transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand-bright",
          "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
        )}
        action={`/${lang}/search`}
        method="get"
        role="search"
      >
        {/* The whole box up to the button focuses the field. */}
        <label className="flex min-w-0 flex-1 cursor-text items-center gap-2 self-stretch">
          <Search size={15} aria-hidden className="flex-none" />
          <input
            type="search"
            name="q"
            maxLength={80}
            placeholder={tri(
              lang,
              "Buscar um jogo",
              "Search for a game",
              "Buscar un juego",
            )}
            aria-label={tri(
              lang,
              "Buscar no catálogo",
              "Search the catalog",
              "Buscar en el catálogo",
            )}
            className="min-w-0 flex-1 self-stretch border-0 bg-transparent text-13 text-fg outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
            data-ui
          />
        </label>
        <SearchSubmit lang={lang} className="self-stretch" />
      </form>
      <StatusScreenLinks lang={lang} />
    </StatusScreen>
  );
}
