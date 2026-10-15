import type { StatusPillTone } from "@/components/ui/status-pill";
import type {
  ArcadeOwnerSummary,
  ArcadeOwnerView,
} from "@/features/arcade/contracts";
import { arcadePortalHref } from "@/features/arcade/arcade-links";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * Where an app's game stands on Arcade and what its developer does next, in
 * one sentence and one link: the portal's home and the Arcade overview say
 * the same thing about the same game, so both read it from here. It works on
 * the apps list's summary (`public.arcade_owner_summary`, 0129); the overview
 * has the whole owner view, and `summaryFromOwnerView` reduces that to the
 * same summary, so the rule exists once. A plain module, with no client or
 * server imports, so the tests read it as it is.
 */

type Copy = readonly [pt: string, en: string, es: string];

export type NextStepKey =
  | "removed"
  | "suspended"
  | "flagged"
  | "hidden_reports"
  | "hidden_invariant"
  | "hidden_provider_change"
  | "data_events_failing"
  | "no_listing"
  | "no_release"
  | "rejected"
  | "draft_release"
  | "listing_draft"
  | "in_review"
  | "approved"
  | "live";

/**
 * Where an action leads: a page of the app's Arcade section, or the guide's
 * part on what may change behind a live game's URL.
 */
export type NextStepPlace =
  "overview" | "listing" | "releases" | "players" | "guide";

export type NextStep = {
  key: NextStepKey;
  tone: NonNullable<StatusPillTone>;
  text: Copy;
  action: {
    place: NextStepPlace;
    label: Copy;
    href: (lang: UiLang, appId: string) => string;
  };
};

const LABELS: Record<NextStepPlace, Copy> = {
  overview: ["Ver detalhes", "See details", "Ver detalles"],
  listing: [
    "Abrir a página da loja",
    "Open the store page",
    "Abrir la página de la tienda",
  ],
  releases: ["Ver lançamentos", "See releases", "Ver lanzamientos"],
  players: ["Ver detalhes", "See details", "Ver detalles"],
  // The releases page's own words for the same link.
  guide: ["O que pode mudar", "What can change", "Qué puede cambiar"],
};

function action(place: NextStepPlace): NextStep["action"] {
  return {
    place,
    label: LABELS[place],
    // None is a player path, so every one is an ordinary link.
    href: (lang, appId) => {
      if (place === "guide") return arcadeGuideHref(lang, "whatMayChange");
      const overview = arcadePortalHref(lang, appId);
      return place === "overview" ? overview : `${overview}/${place}`;
    },
  };
}

/**
 * The first that holds wins: what moderation or the daily check is doing to
 * the game, then what is broken, then the next thing missing on the way to
 * the store, then what waits on someone else, then what is done.
 */
export function arcadeNextStep(summary: ArcadeOwnerSummary): NextStep {
  const step = (
    key: NextStepKey,
    tone: NextStep["tone"],
    text: Copy,
    place: NextStepPlace,
  ): NextStep => ({ key, tone, text, action: action(place) });
  const { listing, releases } = summary;

  if (summary.status === "removed")
    return step(
      "removed",
      "neutral",
      ["Removido do Arcade.", "Removed from Arcade.", "Quitado de Arcade."],
      "overview",
    );
  if (summary.status === "suspended")
    return step(
      "suspended",
      "danger",
      [
        "Suspenso pela moderação.",
        "Suspended by moderation.",
        "Suspendido por moderación.",
      ],
      "overview",
    );
  // A blocked game keeps `listed` but nobody can open it: never "live".
  if (summary.notice === "flagged")
    return step(
      "flagged",
      "danger",
      [
        "Bloqueado pela moderação.",
        "Blocked by moderation.",
        "Bloqueado por moderación.",
      ],
      "overview",
    );
  // Reports reached a hold (0132): moderation looks at them, and nothing is
  // the developer's to do until a person decides.
  if (summary.status === "hidden" && summary.hidden_reason === "reports")
    return step(
      "hidden_reports",
      "warning",
      [
        "Fora do ar enquanto a moderação analisa denúncias.",
        "Taken down while moderation looks at reports.",
        "Retirado mientras moderación revisa denuncias.",
      ],
      "overview",
    );
  if (summary.status === "hidden")
    return summary.hidden_reason === "provider_change"
      ? step(
          "hidden_provider_change",
          "warning",
          [
            "Oculto até uma nova revisão: o provedor de hospedagem mudou.",
            "Hidden until a new review: the hosting provider changed.",
            "Oculto hasta una nueva revisión: el proveedor de alojamiento cambió.",
          ],
          "releases",
        )
      : step(
          "hidden_invariant",
          "warning",
          [
            "Oculto: a verificação diária falhou duas vezes.",
            "Hidden: the daily check failed twice.",
            "Oculto: la verificación diaria falló dos veces.",
          ],
          "releases",
        );
  if (summary.data_events.failed > 0)
    return step(
      "data_events_failing",
      "danger",
      [
        "Eventos de dados com falha: seu servidor não está recebendo.",
        "Data events are failing: your server is not receiving them.",
        "Eventos de datos con fallos: tu servidor no los está recibiendo.",
      ],
      "players",
    );
  if (
    !listing.approved &&
    !listing.pending &&
    !listing.draft &&
    !listing.rejected
  )
    return step(
      "no_listing",
      "brand",
      [
        "Próximo passo: preencher a página da loja.",
        "Next: fill in the store page.",
        "Siguiente: completar la página de la tienda.",
      ],
      "listing",
    );
  const anyRelease =
    releases.draft > 0 ||
    releases.pending > 0 ||
    releases.ready > 0 ||
    releases.rejected_latest ||
    summary.live_release_number !== null;
  if (!anyRelease)
    return step(
      "no_release",
      "brand",
      [
        "Próximo passo: criar um lançamento com a URL do jogo.",
        "Next: create a release with the game's URL.",
        "Siguiente: crear un lanzamiento con la URL del juego.",
      ],
      "releases",
    );
  // A refused store page counts until something newer is in review, the
  // way the store page editor shows its reasons (`rejectedListing`).
  const listingRejected = listing.rejected && !listing.pending;
  if (releases.rejected_latest || listingRejected)
    return step(
      "rejected",
      "danger",
      [
        "Recusado na revisão: veja os motivos.",
        "Rejected in review: see the reasons.",
        "Rechazado en la revisión: mira los motivos.",
      ],
      releases.rejected_latest ? "releases" : "listing",
    );
  if (
    releases.draft > 0 &&
    releases.pending === 0 &&
    releases.ready === 0 &&
    summary.live_release_number === null
  )
    return step(
      "draft_release",
      "brand",
      [
        "Próximo passo: verificar a URL, testar e enviar para revisão.",
        "Next: check the URL, test and submit for review.",
        "Siguiente: verificar la URL, probar y enviar a revisión.",
      ],
      "releases",
    );
  if (listing.draft && !listing.approved && !listing.pending)
    return step(
      "listing_draft",
      "brand",
      [
        "Próximo passo: enviar a página da loja para revisão.",
        "Next: submit the store page for review.",
        "Siguiente: enviar la página de la tienda a revisión.",
      ],
      "listing",
    );
  if (releases.pending > 0 || listing.pending)
    return step(
      "in_review",
      "neutral",
      [
        "Em revisão. Você recebe uma notificação com a decisão.",
        "In review. You get a notification with the decision.",
        "En revisión. Recibes una notificación con la decisión.",
      ],
      "overview",
    );
  // `ready` counts approved releases newer than the live one (any approved
  // one when none is live), so the release that was live before is not one.
  if (releases.ready > 0)
    return step(
      "approved",
      "success",
      [
        "Aprovado: torne o lançamento ao vivo.",
        "Approved: make the release live.",
        "Aprobado: pon el lanzamiento en vivo.",
      ],
      "releases",
    );
  // On the air with nothing waiting. The state pill already says it is
  // live (beside the name on the home, in the state card on the overview),
  // so the step says what would need the developer: updates within what was
  // reviewed stay on the same URL, and the rest is a new release, as the
  // releases page and the guide put it. Its link is that part of the guide:
  // the releases are one click away in the live release's own card.
  if (summary.status === "listed")
    return step(
      "live",
      "neutral",
      [
        "Tudo em dia. Mudanças além do que foi revisado pedem um novo lançamento.",
        "All set. Changes beyond what was reviewed need a new release.",
        "Todo en orden. Los cambios que van más allá de lo revisado requieren un nuevo lanzamiento.",
      ],
      "guide",
    );
  // Not reached by any state the database allows (a game off the air with
  // a live release has a store page that is not approved, which a step
  // above names); the release's own steps are the safe thing to point at.
  return step(
    "draft_release",
    "brand",
    [
      "Próximo passo: verificar a URL, testar e enviar para revisão.",
      "Next: check the URL, test and submit for review.",
      "Siguiente: verificar la URL, probar y enviar a revisión.",
    ],
    "releases",
  );
}

/**
 * The steps that only say where the game stands, with nothing its developer
 * can do: removed, stopped by moderation, or held while it looks at reports.
 * The home's rows say them, having nothing else about the game; on the
 * overview the state card is the whole story (the state, and moderation's
 * reason) right below, so the overview draws no next step for them rather
 * than the same thing twice.
 * Rare states: a live game, the common one, always has its step.
 */
const STATE_ONLY: ReadonlySet<NextStepKey> = new Set<NextStepKey>([
  "removed",
  "suspended",
  "flagged",
  "hidden_reports",
]);

/** Whether a step asks something of the developer or says what comes next. */
export function isActionable(step: NextStep): boolean {
  return !STATE_ONLY.has(step.key);
}

/**
 * The overview's whole owner view, reduced to the summary the apps list
 * reads, counted the way `public.arcade_owner_summary` counts it.
 */
export function summaryFromOwnerView(
  view: ArcadeOwnerView,
): ArcadeOwnerSummary {
  const live =
    view.releases.find((release) => release.id === view.live_release_id) ??
    null;
  const liveNumber = live?.number ?? null;
  const newest = view.releases.reduce<(typeof view.releases)[number] | null>(
    (best, release) =>
      best === null || release.number > best.number ? release : best,
    null,
  );
  const pending = view.listing.pending?.status;
  return {
    slug: view.slug,
    status: view.status,
    hidden_reason: view.hidden_reason,
    notice: view.notice?.kind ?? null,
    live_release_number: liveNumber,
    listing: {
      approved: view.listing.approved !== null,
      pending:
        pending === "submitted" || pending === "in_review" ? pending : null,
      draft: view.listing.draft !== null,
      rejected: (view.listing.rejected ?? null) !== null,
    },
    releases: {
      draft: view.releases.filter((release) => release.status === "draft")
        .length,
      pending: view.releases.filter(
        (release) =>
          release.status === "submitted" || release.status === "in_review",
      ).length,
      ready: view.releases.filter(
        (release) =>
          release.status === "approved" &&
          (liveNumber === null || release.number > liveNumber),
      ).length,
      rejected_latest: newest?.status === "rejected",
    },
    data_events: {
      pending: view.data_events.pending,
      held: view.data_events.held ?? 0,
      failed: view.data_events.failed,
    },
  };
}
