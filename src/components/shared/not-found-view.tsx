"use client";

import { ArrowLeft, Search } from "lucide-react";
import { tri, uiText } from "@/shared/i18n/ui-text";
import {
  StatusScreen,
  StatusScreenLinks,
  useBoundaryLang,
} from "./status-screen";

export function NotFoundView() {
  const lang = useBoundaryLang();
  const t = uiText(lang);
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
          and it works before the page has hydrated. */}
      <form
        className="status-screen-search"
        action={`/${lang}/search`}
        method="get"
        role="search"
      >
        <label>
          <Search size={16} aria-hidden />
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
          />
        </label>
        <button type="submit">{t.search}</button>
      </form>
      <div className="status-screen-actions">
        <button
          type="button"
          className="status-screen-secondary"
          onClick={() => history.back()}
        >
          <ArrowLeft size={15} aria-hidden />
          {tri(lang, "Voltar", "Go back", "Volver")}
        </button>
      </div>
      <StatusScreenLinks lang={lang} />
    </StatusScreen>
  );
}
