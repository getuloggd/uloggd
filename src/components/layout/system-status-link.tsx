import {
  STATUS_PAGE_URL,
  type SystemState,
} from "@/integrations/better-stack/status-page";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** What the footer says for each aggregate state, in the page's language. */
export function systemStatusLabel(state: SystemState, lang: UiLang) {
  switch (state) {
    case "operational":
      return tri(
        lang,
        "Todos os sistemas operacionais.",
        "All systems operational.",
        "Todos los sistemas funcionan con normalidad.",
      );
    case "degraded":
      return tri(
        lang,
        "Alguns sistemas estão degradados.",
        "Some systems are degraded.",
        "Algunos sistemas están degradados.",
      );
    case "downtime":
      return tri(
        lang,
        "Alguns sistemas estão indisponíveis.",
        "Some systems are unavailable.",
        "Algunos sistemas no están disponibles.",
      );
    case "maintenance":
      return tri(
        lang,
        "Manutenção em andamento.",
        "Maintenance in progress.",
        "Mantenimiento en curso.",
      );
    default:
      return tri(
        lang,
        "Ver status dos sistemas",
        "View system status",
        "Ver el estado de los sistemas",
      );
  }
}

/**
 * The footer's status pill: a dot and a sentence, the whole of it a link to
 * the public status page in a new tab. "unknown" (the state could not be
 * read) has a neutral dot and only offers the link; it never claims health.
 */
export function SystemStatusLink({
  state,
  lang,
}: {
  state: SystemState;
  lang: UiLang;
}) {
  const label = systemStatusLabel(state, lang);
  return (
    <a
      className="system-status-link"
      href={STATUS_PAGE_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-state={state}
      aria-label={`${label} ${tri(
        lang,
        "Abre a página de status em uma nova aba.",
        "Opens the status page in a new tab.",
        "Abre la página de estado en una pestaña nueva.",
      )}`}
    >
      <span className="system-status-dot" aria-hidden />
      <span>{label}</span>
    </a>
  );
}
