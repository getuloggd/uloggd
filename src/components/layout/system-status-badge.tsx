import { readSystemState } from "@/integrations/better-stack/system-status";
import type { UiLang } from "@/shared/i18n/ui-text";
import { SystemStatusLink } from "./system-status-link";

/**
 * Reads the shared, briefly cached state on the server and renders the pill.
 * Rendered inside a Suspense boundary in the footer, so a slow status page
 * delays only this pill (by at most its 1.5s timeout), never the footer.
 */
export async function SystemStatusBadge({ lang }: { lang: UiLang }) {
  const state = await readSystemState().catch(() => "unknown" as const);
  return <SystemStatusLink state={state} lang={lang} />;
}
