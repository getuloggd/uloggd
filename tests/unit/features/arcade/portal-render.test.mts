import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type {
  ArcadeOwnerSummary,
  ArcadeOwnerView,
  Eligibility,
  Listing,
  Release,
  UrlCheck,
} from "@/features/arcade/contracts";
import { ArcadeListing } from "@/features/arcade/components/portal/arcade-listing";
import { ArcadeMedia } from "@/features/arcade/components/portal/arcade-media";
import { ArcadeOverview } from "@/features/arcade/components/portal/arcade-overview";
import {
  ArcadePortalProvider,
  portalFailure,
} from "@/features/arcade/components/portal/arcade-portal-data";
import { ArcadeReleases } from "@/features/arcade/components/portal/arcade-releases";
import { ArcadeHeading } from "@/features/arcade/components/portal/arcade-screen";
import { ArcadePageSkeleton } from "@/features/arcade/components/portal/arcade-skeletons";
import {
  PortalField,
  fieldDescribedBy,
} from "@/features/arcade/components/portal/portal-fields";
import { savedUrl } from "@/features/arcade/components/portal/portal-rules";
import { ArcadeTermsAgain } from "@/features/arcade/components/portal/terms-dialog";
import {
  ReleaseForm,
  blankRelease,
  releaseBody,
} from "@/features/arcade/components/portal/release-form";
import {
  CheckGates,
  DataEventsGate,
} from "@/features/arcade/components/moderation/check-result";
import {
  ARCADE_FIRST,
  AppDeleteRefusalNote,
  appDeleteRefusal,
} from "@/features/developers/components/portal/app-general-form";
import { AppsGridView } from "@/features/developers/components/portal/apps-grid";
import { PortalDataProvider } from "@/features/developers/components/portal/portal-data";
import {
  ArcadeGameRow,
  PortalHomeSkeleton,
  PortalHomeView,
} from "@/features/developers/components/portal/portal-home";
import { PortalShell } from "@/features/developers/components/portal/portal-shell";
import { PortalSidebar } from "@/features/developers/components/portal/portal-sidebar";
import * as portalUi from "@/features/developers/components/portal/portal-ui";
import developersLoading from "@/app/[lang]/developers/loading";
import type { DeveloperApp } from "@/features/developers/app-types";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import { ApiError } from "@/shared/api/api-client";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The developer portal as it renders: the Arcade pages (what moderation is
 * doing to the game and why, the next step, a refused store page with its
 * reasons and its text, the images of a page with no draft yet, Verificar
 * URL and the way back to a previous release, every failure linked to its
 * guide, the overview's placeholder in the shape the page takes), deleting
 * an app that still has a game, and the portal's own frame: the apps grid
 * with its header, sort and size, the home and the one placeholder it shares
 * with its route, the home's Arcade rows, the sidebar with the folds a
 * reader kept and its route placeholder, and the Arcade pages' heading.
 */

const APP_ID = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";

const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(children: ReactNode) {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(
        ArcadePortalProvider,
        { appId: APP_ID, lang: "pt-BR" } as Parameters<
          typeof ArcadePortalProvider
        >[0],
        children,
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

const eligibility = {
  eligible: true,
  allowlisted: true,
  two_factor: true,
  mfa_session: true,
  email_verified: true,
  account_age_days: 90,
  adult: true,
  terms: { current: "2026-10-13", accepted: "2026-10-13" },
  banned: false,
  open_publishing: false,
  blocked: false,
  arcade_apps: { used: 0, limit: null },
} as Eligibility;

function listing(status: string, number: number, extra: Partial<Listing> = {}) {
  return {
    name: `Neon Run ${number}`,
    tagline: "Corra",
    description: { default_locale: "pt-BR", "pt-BR": "Um jogo." },
    tags: [],
    age_rating: "L",
    orientation: "any",
    platforms: ["desktop"],
    privacy_url: "https://studio.dev/privacy",
    terms_url: null,
    support_url: "https://studio.dev/support",
    controller_name: "Studio",
    controller_country: "BR",
    privacy_contact: "privacy@studio.dev",
    id: `listing-${number}`,
    number,
    status,
    media: [],
    submitted_at: null,
    decided_at: null,
    review: null,
    ...extra,
  } as Listing;
}

function release(number: number, extra: Partial<Release> = {}): Release {
  return {
    id: `release-${number}`,
    number,
    status: "approved",
    entry_url: `https://neon${number}.studio.dev/`,
    entry_origin: `https://neon${number}.studio.dev`,
    capabilities: [],
    scopes: [],
    orientation: "any",
    platforms: ["desktop"],
    third_parties: [],
    data_events_url: null,
    notes: "",
    created_at: "2026-10-01T12:00:00Z",
    submitted_at: "2026-10-01T12:00:00Z",
    decided_at: "2026-10-02T12:00:00Z",
    approved_at: "2026-10-02T12:00:00Z",
    review: null,
    last_check: null,
    live: false,
    previous_live: false,
    can_make_live: false,
    can_test: false,
    ...extra,
  };
}

function owner(extra: Partial<ArcadeOwnerView> = {}): ArcadeOwnerView {
  return {
    id: APP_ID,
    slug: "neon-run",
    status: "listed",
    hidden_reason: null,
    created_at: "2026-10-01T12:00:00Z",
    listed_at: "2026-10-03T12:00:00Z",
    removed_at: null,
    live_release_id: null,
    previous_live_release_id: null,
    listing: {
      approved: listing("approved", 1),
      pending: null,
      draft: null,
      rejected: null,
    },
    releases: [],
    data_events: { pending: 0, failed: 0, oldest_pending_at: null },
    events: [],
    notice: null,
    ...extra,
  };
}

test("a blocked game is not shown as live, and the developer reads moderation's reason, not a pointer to notifications", () => {
  const flagged = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner({
        notice: {
          kind: "flagged",
          reason: "Pede a senha do banco no menu",
          at: "2026-10-12T12:00:00Z",
        },
      }),
    }),
  );
  assert.match(flagged, /data-arcade-flagged="true"[^>]*>Bloqueado</);
  assert.doesNotMatch(flagged, /No ar em/);
  assert.doesNotMatch(flagged, /href="\/pt-BR\/arcade\/neon-run"/);
  assert.match(flagged, /Pede a senha do banco no menu/);

  const suspended = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner({
        status: "suspended",
        notice: {
          kind: "suspended",
          reason: "Formulário de login falso",
          at: "2026-10-12T12:00:00Z",
        },
      }),
    }),
  );
  assert.match(suspended, /data-arcade-notice-reason/);
  assert.match(suspended, /Formulário de login falso/);
  assert.doesNotMatch(suspended, /notificaç/);

  // A listed game with nothing holding it is live, with its address.
  const live = render(
    createElement(ArcadeOverview, { lang: "pt-BR", eligibility, app: owner() }),
  );
  assert.match(live, /No ar em/);
  assert.doesNotMatch(live, /data-arcade-notice-reason/);
});

test("a refused store page shows its reasons and its own text, not a blank form or the approved page", () => {
  const app = owner({
    listing: {
      approved: listing("approved", 1),
      pending: null,
      draft: null,
      rejected: listing("rejected", 2, {
        name: "Neon Run Turbo",
        review: {
          decision: "rejected",
          reasons: ["rating_mismatch"],
          note_to_developer: "Suba a classificação para 12.",
        },
      }),
    } as ArcadeOwnerView["listing"],
  });
  const html = render(createElement(ArcadeListing, { lang: "pt-BR", app }));
  assert.match(html, /A última revisão recusou a página/);
  assert.match(html, /Classificação indicativa errada/);
  assert.match(html, /Suba a classificação para 12\./);
  assert.match(html, /value="Neon Run Turbo"/);
});

test("the images of an approved page can be changed without a draft first", () => {
  const app = owner({
    listing: {
      approved: listing("approved", 1, {
        media: [
          {
            kind: "icon",
            position: 0,
            image_url: "/icons/icon-192.png",
          },
        ],
      }),
      pending: null,
      draft: null,
      rejected: null,
    },
  });
  const html = render(createElement(ArcadeMedia, { lang: "pt-BR", app }));
  assert.doesNotMatch(html, /Salve o rascunho para enviar imagens/);
  assert.match(html, /data-media-slot="icon-0"/);
  assert.match(html, /data-media-slot="screenshot-5"/);
  // The approved icon is in its slot, offered to replace.
  assert.match(html, /Trocar/);
  // With no store page at all there is nothing to attach them to.
  const none = render(
    createElement(ArcadeMedia, {
      lang: "pt-BR",
      app: owner({
        listing: { approved: null, pending: null, draft: null, rejected: null },
      }),
    }),
  );
  assert.match(none, /Salve o rascunho para enviar imagens/);
});

test("the live release can be checked again; the previous one goes live again, never by a back button", () => {
  const live = release(2, { live: true, can_test: false });
  const html = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({ live_release_id: live.id, releases: [live] }),
    }),
  );
  assert.equal(html.match(/data-arcade-check/g)?.length, 1);
  assert.match(html, /Testar fica disponível depois de uma verificação/);

  // Approved and waiting (submitted Monday, approved Wednesday): checked
  // again, so it can be tested before going live.
  const waiting = release(3, { can_make_live: true });
  const approved = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({ releases: [waiting] }),
    }),
  );
  assert.equal(approved.match(/data-arcade-check/g)?.length, 1);

  const previous = release(1, { previous_live: true, can_make_live: true });
  const rollback = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({
        previous_live_release_id: previous.id,
        releases: [previous],
      }),
    }),
  );
  assert.match(rollback, /Tornar ao vivo de novo/);
  assert.doesNotMatch(rollback, /Voltar|Volver/);
});

test("on a suspended game the previous release says why it cannot go live, not that it is too far back", () => {
  const previous = release(1, { previous_live: true, can_make_live: false });
  const html = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({
        status: "suspended",
        previous_live_release_id: previous.id,
        releases: [previous],
      }),
    }),
  );
  assert.match(html, /O jogo está suspenso pela moderação/);
  assert.doesNotMatch(html, /Só o lançamento imediatamente anterior/);
  assert.doesNotMatch(html, /Reenviar como novo lançamento/);
  // A suspended game cannot be tested: no hint promising it after a check.
  assert.doesNotMatch(html, /Testar fica disponível/);

  // Nor is Testar offered on a release whose own check passed: the launch
  // of a suspended or blocked game is refused, so the page says why instead.
  const checked = release(2, { status: "draft", can_test: true });
  for (const held of [
    owner({ status: "suspended", releases: [checked] }),
    owner({
      notice: { kind: "flagged", reason: null, at: "2026-10-05T12:00:00Z" },
      releases: [checked],
    }),
  ]) {
    const page = render(
      createElement(ArcadeReleases, { lang: "pt-BR", app: held }),
    );
    assert.doesNotMatch(page, /data-arcade-test="/);
    assert.match(page, /data-arcade-held/);
  }
  const free = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({ releases: [checked] }),
    }),
  );
  assert.match(free, /data-arcade-test="/);
  assert.doesNotMatch(free, /data-arcade-held/);
});

test("the overview's placeholder has the enabled overview's shape: next step, state, three summaries, the timeline", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadePageSkeleton, { page: "overview" }),
  );
  assert.match(html, /lg:grid-cols-3/);
  assert.doesNotMatch(html, /lg:grid-cols-2/);
  // The next step, the state card, the three summaries in their grid, the
  // timeline.
  assert.equal(html.match(/rounded-16 border/g)?.length, 6);
  const grid = html.slice(html.indexOf("lg:grid-cols-3"));
  assert.equal(grid.match(/rounded-16 border/g)?.length, 4);
  // The next step as a live game draws it: the sentence's lines read from
  // its own column (four below 15rem, three from there, two from 18.5rem,
  // one from 35.5rem), beside its button from `sm`.
  const step = html.slice(0, html.indexOf("lg:grid-cols-3"));
  assert.match(step, /@container\/step/);
  assert.match(
    step,
    /<span class="grid text-15"><span class="flex h-\[1\.625em\] items-center @min-\[15rem\]\/step:hidden">[\s\S]*?<span class="flex h-\[1\.625em\] items-center @min-\[18\.5rem\]\/step:hidden">[\s\S]*?<span class="flex h-\[1\.625em\] items-center @min-\[35\.5rem\]\/step:hidden">[\s\S]*?<span class="flex h-\[1\.625em\] items-center">/,
  );
  assert.match(step, /skeleton-block h-10 w-full flex-none rounded-10 sm:w-36/);
  // The state: the title's 17px line with its pill, then one 13px relaxed
  // line, the live game's address.
  assert.match(
    step,
    /<span class="flex h-\[1\.5em\] items-center gap-3 text-17">[\s\S]*?<\/span><\/span><span class="flex h-\[1\.625em\] items-center text-13">/,
  );
});

test("a check's error and the data events URL are said in words", () => {
  const check = {
    id: "c1",
    kind: "manual",
    checked_at: "2026-10-12T12:00:00Z",
    passed: false,
    proof_ok: false,
    redirect_ok: false,
    framing_ok: false,
    status_code: null,
    location: null,
    content_type: null,
    entry_sha256: null,
    changed_since_approval: false,
    provider: null,
    network: {
      addresses: [],
      cname_chain: [],
      tls_issuer: null,
      tls_spki_sha256: null,
      hsts: null,
    },
    signals: {} as UrlCheck["signals"],
    error: "dns_failed",
  } as UrlCheck;
  const gates = renderToStaticMarkup(
    createElement(CheckGates, { check, lang: "pt-BR" }),
  );
  assert.match(gates, /O nome do site não foi encontrado no DNS\./);
  assert.doesNotMatch(gates, />dns_failed</);

  const refused = renderToStaticMarkup(
    createElement(DataEventsGate, {
      lang: "en",
      check: {
        checked: true,
        ok: false,
        error: "address_refused",
        checked_at: "2026-10-12T12:00:00Z",
      },
    }),
  );
  assert.match(refused, /data-data-events-check="failed"/);
  assert.match(refused, /points at an address that is not public/);
  const fine = renderToStaticMarkup(
    createElement(DataEventsGate, {
      lang: "es",
      check: {
        checked: true,
        ok: true,
        error: null,
        checked_at: "2026-10-12T12:00:00Z",
      },
    }),
  );
  assert.match(fine, /data-data-events-check="ok"/);
  assert.equal(
    renderToStaticMarkup(
      createElement(DataEventsGate, { lang: "en", check: null }),
    ),
    "",
  );
});

test("a refused field says what is wrong in words under it, tied to the control", () => {
  const error = "Use de 2 a 40 caracteres, sem caracteres invisíveis.";
  const html = renderToStaticMarkup(
    createElement(
      PortalField,
      {
        label: "Nome",
        htmlFor: "f-name",
        hint: "Dica",
        error,
      } as Parameters<typeof PortalField>[0],
      createElement("input", {
        id: "f-name",
        "aria-invalid": true,
        "aria-describedby": fieldDescribedBy("f-name", { hint: true, error }),
      }),
    ),
  );
  // The words, not only a red border, with the ids the control points at.
  assert.match(html, /aria-describedby="f-name-hint f-name-error"/);
  assert.match(html, /<span id="f-name-error"[^>]*>Use de 2 a 40 caracteres/);
  assert.match(html, /<span id="f-name-hint"[^>]*>Dica/);
  assert.equal(fieldDescribedBy("x", {}), undefined);
  assert.equal(fieldDescribedBy("x", { error: null, hint: true }), "x-hint");
});

function deleteRefusal(reason: unknown, lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(AppDeleteRefusalNote, {
        lang,
        appId: APP_ID,
        refusal: appDeleteRefusal(reason),
      }),
    ),
  ).replace(/<!-- -->/g, "");
}

test("deleting an app with a game on Arcade says to remove it first, with the way to Arcade", () => {
  // As the route answers it: 409, with the database's reason.
  const html = deleteRefusal(
    new ApiError("conflict", "Remove it from Arcade first.", 409, {
      reason: "remove_from_arcade_first",
    }),
  );
  assert.match(html, /data-delete-refusal="arcade"/);
  assert.match(html, /Remova o jogo do Arcade primeiro/);
  assert.match(
    html,
    new RegExp(`href="/pt-BR/developers/applications/${APP_ID}/arcade[#"]`),
  );
  assert.match(html, />Abrir o Arcade</);
  assert.doesNotMatch(html, /Código do erro/);
});

test("any other refused delete names its cause, never only that it could not be done", () => {
  // The rules refused it: the words cannot say why, so the code line does.
  const refused = deleteRefusal(
    new ApiError("forbidden", "The rules refuse this.", 403),
  );
  assert.match(refused, /data-delete-refusal="refused"/);
  assert.match(refused, /O servidor recusou a exclusão do aplicativo\./);
  assert.match(refused, /Código do erro <code[^>]*>forbidden · 403<\/code>/);
  // A reason the answer carries is part of the code line.
  assert.match(
    deleteRefusal(
      new ApiError("forbidden", "Sign in again.", 403, {
        reason: "reauthentication_required",
      }),
      "en",
    ),
    /Error code <code[^>]*>forbidden · 403 · reauthentication_required<\/code>/,
  );

  const server = deleteRefusal(
    new ApiError("internal", "The request could not be completed.", 500),
    "es",
  );
  assert.match(server, /data-delete-refusal="server"/);
  assert.match(server, /El servidor no pudo eliminar la aplicación ahora\./);
  assert.match(server, /Código del error <code[^>]*>internal · 500<\/code>/);

  // A session that ended is sent to sign in, and back to this app.
  const session = deleteRefusal(
    new ApiError("unauthorized", "This request carries no identity.", 401),
  );
  assert.match(session, /Sua sessão terminou\./);
  assert.ok(
    session.includes(
      `href="/pt-BR/login?next=${encodeURIComponent(`/pt-BR/developers/applications/${APP_ID}`)}"`,
    ),
  );

  assert.match(
    deleteRefusal(new ApiError("not_found", "No app of yours.", 404)),
    /Este aplicativo não está mais na sua conta/,
  );
  assert.match(
    deleteRefusal(
      new ApiError("rate_limited", "Full.", 429, { retry_after: 120 }),
    ),
    /Muitas tentativas seguidas\. Tente de novo em/,
  );
  assert.match(
    deleteRefusal(new TypeError("Failed to fetch")),
    /A conexão caiu antes da resposta/,
  );

  // None falls back to the old bare sentence, and none uses an em dash.
  for (const html of [refused, server, session])
    assert.doesNotMatch(html, /Não deu para excluir o aplicativo|\u2014/);
});

/** A link of the page by its address, attributes in whatever order React wrote them. */
function link(html: string, href: string) {
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g))
    if (match[1].includes(`href="${href}"`))
      return { attributes: match[1], text: match[2].replace(/<[^>]+>/g, "") };
  return null;
}

test("deleting an app whose game is still on Arcade says so before the attempt, and links to the removal", () => {
  const upfront = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(AppDeleteRefusalNote, {
        lang: "pt-BR",
        appId: APP_ID,
        refusal: ARCADE_FIRST,
        upfront: true,
      }),
    ),
  ).replace(/<!-- -->/g, "");
  assert.match(upfront, /data-delete-upfront="true"/);
  // A note, not an alert: nothing went wrong yet.
  assert.doesNotMatch(upfront, /role="alert"/);
  assert.match(upfront, /Remova o jogo do Arcade primeiro/);
  assert.ok(
    upfront.includes(
      `href="/pt-BR/developers/applications/${APP_ID}/arcade#arcade-remove"`,
    ),
  );
  // The refusal itself goes to the same place.
  const refused = deleteRefusal(
    new ApiError("conflict", "Remove it from Arcade first.", 409, {
      reason: "remove_from_arcade_first",
    }),
  );
  assert.match(refused, /role="alert"/);
  assert.ok(refused.includes("/arcade#arcade-remove"));

  // The overview's removal is where that link lands.
  const overview = render(
    createElement(ArcadeOverview, { lang: "pt-BR", eligibility, app: owner() }),
  );
  assert.match(
    overview,
    /<section id="arcade-remove" class="[^"]*scroll-mt-24/,
  );
});

test("the overview says the next step first, with the way there unless it is the overview", () => {
  const approved = release(3, { status: "approved", can_make_live: true });
  const live = release(2, { live: true });
  const ready = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner({
        live_release_id: live.id,
        releases: [approved, live],
      }),
    }),
  );
  assert.match(ready, /data-next-step="approved"/);
  assert.match(ready, /Próximo passo/);
  assert.match(ready, /Aprovado: torne o lançamento ao vivo\./);
  assert.match(
    link(ready, `/pt-BR/developers/applications/${APP_ID}/arcade/releases`)
      ?.attributes ?? "",
    /data-next-step-action="releases"/,
  );
  // Under its own title the step does not say "Próximo passo" twice.
  const fresh = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner({
        status: "draft",
        listed_at: null,
        listing: { approved: null, pending: null, draft: null, rejected: null },
      }),
    }),
  );
  assert.match(fresh, /data-next-step="no_listing"/);
  assert.match(fresh, />Preencher a página da loja\.</);
  assert.doesNotMatch(fresh, /Próximo passo: preencher/);
  // It comes before the state.
  assert.ok(
    ready.indexOf("data-next-step=") < ready.indexOf('id="arcade-state"'),
  );

  // Blocked: nothing for the developer to do, so no next step; the state
  // card is the whole story, without a link back to the page it is on.
  const flagged = render(
    createElement(ArcadeOverview, {
      lang: "en",
      eligibility,
      app: owner({
        live_release_id: live.id,
        releases: [live],
        notice: { kind: "flagged", reason: null, at: "2026-10-12T12:00:00Z" },
      }),
    }),
  );
  assert.doesNotMatch(flagged, /data-next-step/);
  assert.doesNotMatch(flagged, /Next step/);
  assert.match(flagged, /data-arcade-flagged="true"/);
  assert.match(flagged, /Moderation blocked the game/);

  // Live with nothing waiting, the common steady state: the card stays (the
  // placeholder keeps its place), with what a change would need and the
  // guide's part on what may change, as the quieter button. The releases
  // are the live release card's own link, there once. The state card says
  // where the game is, once, with its link to the store.
  const onAir = render(
    createElement(ArcadeOverview, {
      lang: "es",
      eligibility,
      app: owner({ live_release_id: live.id, releases: [live] }),
    }),
  );
  assert.match(onAir, /data-next-step="live"/);
  assert.match(onAir, /Siguiente paso/);
  assert.match(
    onAir,
    />Todo en orden\. Los cambios que van más allá de lo revisado requieren un nuevo lanzamiento\.</,
  );
  const guideLink = link(onAir, arcadeGuideHref("es", "whatMayChange"));
  assert.equal(guideLink?.text, "Qué puede cambiar");
  assert.match(guideLink?.attributes ?? "", /data-next-step-action="guide"/);
  assert.match(guideLink?.attributes ?? "", /\bbg-raised\b/);
  assert.doesNotMatch(guideLink?.attributes ?? "", /\bbg-brand\b/);
  const releases = `/es/developers/applications/${APP_ID}/arcade/releases`;
  assert.equal(
    [...onAir.matchAll(/<a\b[^>]*>/g)].filter((one) =>
      one[0].includes(`href="${releases}"`),
    ).length,
    1,
  );
  assert.equal(link(onAir, releases)?.text, "Ver lanzamientos");
  assert.doesNotMatch(
    link(onAir, releases)?.attributes ?? "",
    /data-next-step-action/,
  );
  // The sentence avoids a last word alone on its line.
  assert.match(onAir, /<p class="[^"]*\btext-pretty\b[^"]*">Todo en orden/);
  assert.equal(onAir.match(/En vivo en /g)?.length, 1);
  assert.equal(
    link(onAir, "/es/arcade/neon-run")?.text,
    "uloggd.com/arcade/neon-run",
  );
  // An approved release to make live is still the page's main action.
  assert.match(
    link(ready, `/pt-BR/developers/applications/${APP_ID}/arcade/releases`)
      ?.attributes ?? "",
    /\bbg-brand\b/,
  );

  // Live with a newer release in review: a step again, which the state
  // card does not repeat.
  const reviewing = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner({
        live_release_id: live.id,
        releases: [release(3, { status: "submitted" }), live],
      }),
    }),
  );
  assert.match(reviewing, /data-next-step="in_review"/);
  assert.equal(reviewing.match(/No ar em /g)?.length, 1);
});

test("an account not invited is told whom to ask, and the preview's guide is linked", () => {
  const html = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility: { ...eligibility, allowlisted: false, eligible: false },
      app: null,
    }),
  );
  assert.match(html, /Peça um convite pelo contato da página /);
  assert.equal(link(html, "/pt-BR/about")?.text, "Sobre nós");
  assert.ok(html.includes(`href="${arcadeGuideHref("pt-BR", "invite")}"`));
  const en = render(
    createElement(ArcadeOverview, {
      lang: "en",
      eligibility: { ...eligibility, allowlisted: false, eligible: false },
      app: null,
    }),
  );
  assert.match(en, /Ask for an invitation through the contact on the /);
  assert.match(en, />About us<\/a> page\./);
});

test("with open publishing on, an invited account is told so, and any other counts its games against the limit", () => {
  const open = { ...eligibility, open_publishing: true };
  const overview = (state: Eligibility, lang: UiLang = "pt-BR") =>
    render(
      createElement(ArcadeOverview, { lang, eligibility: state, app: null }),
    );

  const invited = overview(open);
  assert.match(invited, /data-arcade-invited="true">Convidado</);
  assert.doesNotMatch(invited, /data-criterion="allowlisted"/);
  assert.doesNotMatch(invited, /data-criterion="arcade_apps"/);
  // The preview's guide is about invitations, which no longer decide.
  assert.doesNotMatch(invited, /data-arcade-guide="invite"/);
  assert.match(overview(open, "en"), />Invited</);
  assert.match(overview(open, "es"), />Invitado</);

  const stranger: Eligibility = {
    ...open,
    allowlisted: false,
    arcade_apps: { used: 1, limit: 3 },
  };
  const room = overview(stranger);
  assert.doesNotMatch(room, /data-arcade-invited/);
  assert.doesNotMatch(room, /data-criterion="allowlisted"/);
  assert.match(room, /data-criterion="arcade_apps" data-ok="true"/);
  assert.match(room, />Jogos no Arcade: 1 de 3</);
  assert.match(room, /Uma conta sem convite publica até 3 jogos\./);
  assert.doesNotMatch(room, /Resolva os requisitos acima/);

  const full: Eligibility = {
    ...stranger,
    eligible: false,
    arcade_apps: { used: 3, limit: 3 },
  };
  const html = overview(full);
  assert.match(html, /data-criterion="arcade_apps">/);
  assert.match(html, />Jogos no Arcade: 3 de 3</);
  assert.match(
    html,
    /Você chegou ao limite de jogos no Arcade\. Os jogos removidos do Arcade não contam\./,
  );
  assert.match(html, /Resolva os requisitos acima para ativar\./);
  assert.match(overview(full, "en"), />Arcade games: 3 of 3</);
  assert.match(overview(full, "es"), />Juegos en Arcade: 3 de 3</);

  // While publishing is by invitation, the invitation is what is asked for;
  // the limit the database also reads for an account not invited is not.
  const closed = overview({
    ...eligibility,
    eligible: false,
    allowlisted: false,
    arcade_apps: { used: 0, limit: 3 },
  });
  assert.match(closed, /data-criterion="allowlisted"/);
  assert.doesNotMatch(closed, /data-criterion="arcade_apps"/);
  assert.doesNotMatch(closed, /data-arcade-invited/);
});

test("a blocked account reads why first, before and after enabling, in the refusal's own words", () => {
  const blocked: Eligibility = {
    ...eligibility,
    eligible: false,
    blocked: true,
    terms: { current: "2026-10-13", accepted: null },
  };
  const html = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility: blocked,
      app: null,
    }),
  );
  const notice = html.indexOf("data-arcade-blocked");
  assert.ok(notice >= 0, "no blocked notice");
  assert.ok(notice < html.indexOf('id="arcade-requirements"'));
  assert.match(
    html,
    /Sua conta não pode publicar no Arcade\. Fale com a equipe pelo contato da página Sobre\./,
  );
  // Every requirement is met, so none is said to be missing.
  assert.doesNotMatch(html, /Resolva os requisitos acima/);

  const enabled = render(
    createElement(ArcadeOverview, {
      lang: "en",
      eligibility: blocked,
      app: owner(),
    }),
  );
  assert.match(
    enabled,
    /data-arcade-blocked[\s\S]*Your account cannot publish on Arcade\./,
  );
  assert.ok(
    enabled.indexOf("data-arcade-blocked") <
      enabled.indexOf('id="arcade-state"'),
  );
  // No next step: every one would be refused while the block lasts.
  assert.doesNotMatch(enabled, /data-next-step=/);
  const free = render(
    createElement(ArcadeOverview, {
      lang: "pt-BR",
      eligibility,
      app: owner(),
    }),
  );
  assert.doesNotMatch(free, /data-arcade-blocked/);
});

test("terms that changed since the account accepted them come first, with the way to accept them again", () => {
  const changed: Eligibility = {
    ...eligibility,
    terms: { current: "2026-12-01", accepted: "2026-10-13" },
  };
  const overview = (
    state: Eligibility,
    app: ArcadeOwnerView,
    lang: UiLang = "pt-BR",
  ) => render(createElement(ArcadeOverview, { lang, eligibility: state, app }));
  const html = overview(changed, owner());
  assert.match(
    html,
    /data-arcade-terms-changed[\s\S]*Os termos do Arcade mudaram\. Aceite a nova versão para enviar lançamentos e páginas da loja\./,
  );
  assert.match(html, /<button[^>]*>Ler e aceitar<\/button>/);
  assert.ok(
    html.indexOf("data-arcade-terms-changed") <
      html.indexOf('id="arcade-state"'),
  );
  assert.match(
    overview(changed, owner(), "en"),
    /The Arcade terms changed\. Accept the new version to submit releases and store pages\.[\s\S]*>Read and accept</,
  );
  assert.match(
    overview(changed, owner(), "es"),
    /Los términos de Arcade cambiaron\. Acepta la nueva versión para enviar lanzamientos y páginas de la tienda\.[\s\S]*>Leer y aceptar</,
  );
  // The current terms, or a removed game with nothing left to send: none.
  assert.doesNotMatch(
    overview(eligibility, owner()),
    /data-arcade-terms-changed/,
  );
  assert.doesNotMatch(
    overview(
      changed,
      owner({ status: "removed", removed_at: "2026-10-12T12:00:00Z" }),
    ),
    /data-arcade-terms-changed/,
  );
});

test("a submission refused for changed terms offers the dialog there, as a sign-in refusal offers its step", () => {
  const said = {
    "pt-BR": [
      "Os termos do Arcade para desenvolvedores mudaram desde que você os aceitou. Leia e aceite a nova versão aqui, depois tente de novo.",
      "Ler e aceitar",
    ],
    en: [
      "The Arcade developer terms changed since you accepted them. Read and accept the new version here, then try again.",
      "Read and accept",
    ],
    es: [
      "Los términos de Arcade para desarrolladores cambiaron desde que los aceptaste. Lee y acepta la nueva versión aquí, y luego inténtalo de nuevo.",
      "Leer y aceptar",
    ],
  } as const;
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = render(
      createElement(ArcadeTermsAgain, { lang, onAccepted() {} }),
    );
    const [sentence, action] = said[lang];
    assert.match(html, /data-arcade-terms-again/, lang);
    assert.ok(html.includes(sentence), `${lang}: ${sentence}`);
    // The dialog's own trigger, a button that does not submit the form the
    // store page's refusal sits in.
    assert.match(
      html,
      new RegExp(
        `<button[^>]*type="button"[^>]*>(?:<svg[\\s\\S]*?</svg>)?${action}</button>`,
      ),
      lang,
    );
    assert.ok(!html.includes(String.fromCharCode(0x2014)), lang);
    assert.doesNotMatch(html, /\stitle="/, lang);
  }
});

test("a game held while moderation looks at reports says so, and that a person reviews every hide", () => {
  const at = "2026-10-14T12:00:00Z";
  const overview = (app: ArcadeOwnerView, lang: UiLang = "pt-BR") =>
    render(createElement(ArcadeOverview, { lang, eligibility, app }));
  const held = owner({
    status: "hidden",
    hidden_reason: "reports",
    notice: { kind: "hidden", reason: "reports", at },
  });
  const html = overview(held);
  assert.match(
    html,
    /data-arcade-report-hold="true">O jogo saiu do ar enquanto a moderação analisa denúncias\. Toda ocultação automática é revisada por uma pessoa\.</,
  );
  // Nothing is the developer's to do, and the daily check had no part in it.
  assert.doesNotMatch(html, /data-next-step=/);
  assert.doesNotMatch(html, /falhou duas/);
  assert.match(
    overview(held, "en"),
    /The game was taken down while moderation looks at reports\. A person reviews every automatic hide\./,
  );
  assert.match(
    overview(held, "es"),
    /El juego se retiró mientras moderación revisa denuncias\. Una persona revisa cada ocultación automática\./,
  );
  const failing = overview(
    owner({
      status: "hidden",
      hidden_reason: "invariant",
      notice: { kind: "hidden", reason: "invariant", at },
    }),
  );
  assert.doesNotMatch(failing, /data-arcade-report-hold/);
  assert.match(failing, /Falhou duas verificações seguidas/);
});

test("an address with accents goes in the ASCII form it is saved in, and the form says which under it", () => {
  assert.equal(
    savedUrl("https://jogo.café.com/"),
    "https://jogo.xn--caf-dma.com/",
  );
  assert.equal(
    savedUrl("  https://café.example/jogo  "),
    "https://xn--caf-dma.example/jogo",
  );
  assert.equal(
    savedUrl("https://api.café.com", "origin"),
    "https://api.xn--caf-dma.com",
  );
  // A path is kept, for the rules to refuse it as a third party.
  assert.equal(
    savedUrl("https://api.café.com/v1", "origin"),
    "https://api.xn--caf-dma.com/v1",
  );
  // ASCII already, not a URL, or a control character the parser would drop
  // unseen: sent as typed, for the rules to judge.
  assert.equal(savedUrl("https://jogo.example.com/"), null);
  assert.equal(savedUrl("https://xn--caf-dma.com/"), null);
  assert.equal(savedUrl("café"), null);
  assert.equal(savedUrl("https://jogo.café.com/\ta"), null);

  const body = releaseBody({
    ...blankRelease(),
    entry_url: "https://jogo.café.com/",
    data_events_url: "https://jogo.café.com/eventos",
    third_parties: [{ origin: "https://api.café.com", purpose: "Placar" }],
  });
  assert.equal(body.entry_url, "https://jogo.xn--caf-dma.com/");
  assert.equal(body.data_events_url, "https://jogo.xn--caf-dma.com/eventos");
  assert.deepEqual(body.third_parties, [
    { origin: "https://api.xn--caf-dma.com", purpose: "Placar" },
  ]);

  const form = (lang: UiLang) =>
    render(
      createElement(ReleaseForm, {
        lang,
        fields: { ...blankRelease(), entry_url: "https://jogo.café.com/" },
        onChange() {},
        invalid: new Set<string>(),
      }),
    );
  const html = form("pt-BR");
  const saved =
    /<span id="([^"]+)"[^>]*data-arcade-saved-as="true">Será salvo como <code[^>]*>([^<]+)<\/code>/.exec(
      html,
    );
  assert.ok(saved, "no saved-as line");
  assert.equal(saved[2], "https://jogo.xn--caf-dma.com/");
  const input = /<input id="[^"]+-url"[^>]*aria-describedby="([^"]+)"/.exec(
    html,
  );
  assert.ok(input?.[1].split(" ").includes(saved[1]), input?.[1]);
  // Only the input whose text changes says it.
  assert.equal(html.match(/data-arcade-saved-as/g)?.length, 1);
  assert.match(form("en"), />Will be saved as </);
  assert.match(form("es"), />Se guardará como </);
});

test("a refused address says why under its input, and a domain too new is said under the entry URL", () => {
  const refused = (extra: Record<string, unknown>, status = 400) =>
    portalFailure(
      new ApiError(
        status === 409 ? "conflict" : "invalid_request",
        "refused",
        status,
        extra,
      ),
      "pt-BR",
    );
  const plain = refused({ reason: "url_denied", field: "entry_url" }).message;
  const idn = refused({
    reason: "url_denied",
    detail: "idn",
    field: "entry_url",
  });
  assert.equal(idn.field, "entry_url");
  assert.equal(idn.message, "Endereços internacionais ainda não são aceitos.");
  for (const detail of [
    "idn_invalid",
    "idn_script",
    "idn_confusable",
    "network",
  ]) {
    const one = refused({
      reason: "url_denied",
      detail,
      field: "third_parties.0.origin",
    });
    assert.equal(one.field, "third_parties.0.origin", detail);
    assert.notEqual(one.message, plain, detail);
  }
  const young = refused({ reason: "domain_too_new" }, 409);
  assert.equal(young.field, "entry_url");
  assert.match(young.message, /registrado há pouco tempo/);

  const html = render(
    createElement(ReleaseForm, {
      lang: "pt-BR",
      fields: blankRelease(),
      onChange() {},
      invalid: new Set(["entry_url"]),
      refusal: { field: "entry_url", message: young.message },
    }),
  );
  assert.match(
    html,
    /<span id="[^"]+-url-error"[^>]*data-field-error="true">Este domínio foi registrado há pouco tempo/,
  );
});

test("a failed gate on the releases page links how to fix it, and a changed page says what may change", () => {
  const failing = {
    id: "c2",
    kind: "manual",
    checked_at: "2026-10-12T12:00:00Z",
    passed: false,
    proof_ok: false,
    redirect_ok: true,
    framing_ok: true,
    status_code: 200,
    location: null,
    content_type: "text/html",
    entry_sha256: null,
    changed_since_approval: true,
    provider: null,
    network: {
      addresses: [],
      cname_chain: [],
      tls_issuer: null,
      tls_spki_sha256: null,
      hsts: null,
    },
    signals: {} as UrlCheck["signals"],
    error: null,
  } as UrlCheck;
  const html = render(
    createElement(ArcadeReleases, {
      lang: "pt-BR",
      app: owner({
        releases: [release(4, { status: "approved", last_check: failing })],
      }),
    }),
  );
  // The proof failed: its guide, and only its guide.
  assert.equal(html.match(/data-check-guide/g)?.length, 1);
  const guide = link(html, arcadeGuideHref("pt-BR", "proof"));
  assert.equal(guide?.text, "Como resolver");
  assert.match(guide?.attributes ?? "", /data-check-guide/);
  assert.match(html, /data-arcade-changed-since-approval/);
  assert.match(
    html,
    /A página de entrada mudou desde a verificação que aprovou este lançamento\./,
  );
  assert.ok(
    html.includes(`href="${arcadeGuideHref("pt-BR", "whatMayChange")}"`),
  );
  assert.match(html, />O que pode mudar</);

  // A refused release links what each reason means.
  const refused = render(
    createElement(ArcadeReleases, {
      lang: "en",
      app: owner({
        releases: [
          release(5, {
            status: "rejected",
            review: {
              decision: "rejected",
              reasons: ["rating_mismatch"],
              note_to_developer: null,
            },
          } as Partial<Release>),
        ],
      }),
    }),
  );
  assert.ok(
    refused.includes(`href="${arcadeGuideHref("en", "refusalReasons")}"`),
  );
  assert.match(refused, />What each reason means</);
});

function app(extra: Partial<DeveloperApp> = {}): DeveloperApp {
  return {
    id: APP_ID,
    name: "Neon Run",
    description: "",
    icon_url: null,
    scopes: [],
    created_at: "2026-10-01T12:00:00Z",
    updated_at: "2026-10-12T12:00:00Z",
    active_keys: 0,
    last_used_at: null,
    arcade: null,
    ...extra,
  };
}

const summary: ArcadeOwnerSummary = {
  slug: "neon-run",
  status: "listed",
  hidden_reason: null,
  notice: null,
  live_release_number: 2,
  listing: { approved: true, pending: null, draft: false, rejected: false },
  releases: { draft: 0, pending: 0, ready: 0, rejected_latest: false },
  data_events: { pending: 0, held: 0, failed: 0 },
};

function grid(props: Omit<Parameters<typeof AppsGridView>[0], "lang">) {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(
        PortalDataProvider,
        null,
        createElement(AppsGridView, { lang: "pt-BR", ...props }),
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

test("the apps grid: a page header, the sort and the size, initials, and a game pad on an Arcade app", () => {
  const html = grid({
    apps: [
      app({ arcade: summary }),
      app({
        id: "7b4e3d2f-1c5e-4f8b-8d3c-2e1f6a7b8c9d",
        name: "Meu Projeto",
      }),
    ],
    failed: false,
    onRetry() {},
  });
  // The header: a large title, its line, the primary action.
  assert.match(html, /<h1 class="[^"]*">Aplicativos<\/h1>/);
  assert.match(html, /Crie aplicativos para levar o uloggd/);
  assert.match(html, />Novo aplicativo</);
  // The sort, remembered, and the size toggle, the small one by default.
  assert.match(html, /data-portal-sort="updated"/);
  assert.match(html, /aria-pressed="true"[^>]*data-portal-size="small"/);
  assert.match(html, /aria-pressed="false"[^>]*data-portal-size="large"/);
  // An app with no icon shows its initials.
  assert.match(html, />MP</);
  // The Arcade app's tile: the badge with its state, said in words after
  // the app's name, so the link reads "Neon Run, Arcade: No ar" (it read
  // "Arcade: No ar Neon Run", the state run into the name).
  assert.equal(html.match(/data-arcade-badge=/g)?.length, 1);
  assert.match(html, /data-arcade-badge="listed"[^>]*aria-hidden="true"/);
  assert.ok(
    html.includes('>Neon Run<span class="sr-only">, Arcade: No ar</span>'),
  );
  assert.equal(html.match(/Arcade: No ar/g)?.length, 1);
  // A blocked game reads as blocked on its tile.
  const blocked = grid({
    apps: [app({ arcade: { ...summary, notice: "flagged" } })],
    failed: false,
    onRetry() {},
  });
  assert.match(blocked, /Arcade: Bloqueado/);
  assert.match(blocked, /bg-danger/);
});

test("a failed read of the apps is said as a failure with a retry, not endless placeholders", () => {
  const failed = grid({ apps: null, failed: true, onRetry() {} });
  assert.match(failed, /class="load-error" role="alert"/);
  assert.match(failed, /Não deu para carregar seus aplicativos\./);
  assert.match(failed, /Tentar de novo/);
  assert.doesNotMatch(failed, /skeleton-block/);
  // On its way, the placeholders; never the error.
  const waiting = grid({ apps: null, failed: false, onRetry() {} });
  assert.match(waiting, /skeleton-block/);
  assert.doesNotMatch(waiting, /load-error/);
});

test("the home's Arcade row says the game's state and its next step, with one way there", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadeGameRow, {
      lang: "pt-BR",
      app: app(),
      arcade: {
        ...summary,
        status: "draft",
        live_release_number: null,
        listing: {
          approved: false,
          pending: null,
          draft: true,
          rejected: false,
        },
        releases: { draft: 1, pending: 0, ready: 0, rejected_latest: false },
      },
    }),
  ).replace(/<!-- -->/g, "");
  assert.match(html, /data-next-step="draft_release"/);
  assert.match(html, /data-arcade-status="draft"[^>]*>Ainda não publicado</);
  assert.match(html, /verificar a URL, testar e enviar para revisão/);
  assert.equal(html.match(/<a /g)?.length, 1);
  assert.ok(
    html.includes(
      `href="/pt-BR/developers/applications/${APP_ID}/arcade/releases"`,
    ),
  );
  const flagged = renderToStaticMarkup(
    createElement(ArcadeGameRow, {
      lang: "en",
      app: app(),
      arcade: { ...summary, notice: "flagged" },
    }),
  );
  assert.match(flagged, /data-arcade-flagged="true"[^>]*>Blocked</);
  assert.doesNotMatch(flagged, /Live at/);
  // Live with nothing waiting: the pill says it is live, and the row says
  // what the overview says, with the same way there.
  const onAir = renderToStaticMarkup(
    createElement(ArcadeGameRow, {
      lang: "pt-BR",
      app: app(),
      arcade: summary,
    }),
  ).replace(/<!-- -->/g, "");
  assert.match(onAir, /data-next-step="live"/);
  assert.match(onAir, /data-arcade-status="listed"[^>]*>No ar</);
  assert.match(
    onAir,
    />Tudo em dia\. Mudanças além do que foi revisado pedem um novo lançamento\.</,
  );
  assert.equal(onAir.match(/<a /g)?.length, 1);
  const guide = link(onAir, arcadeGuideHref("pt-BR", "whatMayChange"));
  assert.equal(guide?.text, "O que pode mudar");
  assert.match(guide?.attributes ?? "", /data-next-step-action="guide"/);
  assert.match(onAir, /<p class="[^"]*\btext-pretty\b[^"]*">Tudo em dia/);
});

test("inside an app, the sidebar has its switcher, the five Arcade pages and the Arcade guide", () => {
  const base = `/pt-BR/developers/applications/${APP_ID}`;
  const html = renderToStaticMarkup(
    createElement(
      PathnameContext.Provider,
      { value: `${base}/arcade/override` },
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(
          PortalDataProvider,
          null,
          createElement(PortalSidebar, { lang: "pt-BR" }),
        ),
      ),
    ),
  ).replace(/<!-- -->/g, "");
  assert.match(html, /aria-label="Trocar de aplicativo"/);
  for (const id of ["app", "arcade", "resources"])
    assert.match(html, new RegExp(`data-portal-section="${id}"`));
  for (const page of ["", "/listing", "/releases", "/players", "/override"])
    assert.ok(html.includes(`href="${base}/arcade${page}"`), page);
  const override = link(html, `${base}/arcade/override`);
  assert.equal(override?.text, "URL de desenvolvimento");
  assert.match(override?.attributes ?? "", /aria-current="page"/);
  assert.equal(
    link(html, "/pt-BR/developers/docs/arcade")?.text,
    "Guia do Arcade",
  );
  // The way out is the apps list itself, never a back link.
  assert.doesNotMatch(html, /Voltar|Volver/);
});

test("the development URL page is part of the Arcade section, and a portal page comes in with no entrance", () => {
  const base = `/pt-BR/developers/applications/${APP_ID}`;
  const shell = (pathname: string) =>
    renderToStaticMarkup(
      createElement(
        PathnameContext.Provider,
        { value: pathname },
        createElement(
          AppRouterContext.Provider,
          { value: router },
          createElement(
            PortalShell,
            { lang: "pt-BR", email: "dev@example.com" } as Parameters<
              typeof PortalShell
            >[0],
            createElement("p", null, "page"),
          ),
        ),
      ),
    ).replace(/<!-- -->/g, "");
  // The header's documentation is the Arcade guide on every one of the five
  // pages, the development URL included, and the docs root elsewhere.
  for (const page of ["", "/listing", "/releases", "/players", "/override"])
    assert.equal(
      link(shell(`${base}/arcade${page}`), "/pt-BR/developers/docs/arcade")
        ?.text,
      "Documentação",
      page,
    );
  const keys = shell(`${base}/keys`);
  assert.equal(link(keys, "/pt-BR/developers/docs")?.text, "Documentação");
  // A page simply appears in the frame: no rise on the page area.
  for (const html of [shell(`${base}/arcade/override`), keys]) {
    const main = html.match(/<main\b[^>]*>/)?.[0] ?? "";
    assert.ok(main, "the frame has its page area");
    assert.doesNotMatch(main, /animate-/);
  }
});

function home(props: Omit<Parameters<typeof PortalHomeView>[0], "lang">) {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(
        PortalDataProvider,
        null,
        createElement(PortalHomeView, { lang: "pt-BR", ...props }),
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

/**
 * The portal's route-level wait state, the route file's default export. Run
 * as CommonJS here, a default import arrives wrapped in the module object.
 */
const DevelopersLoading =
  (developersLoading as unknown as { default?: typeof developersLoading })
    .default ?? developersLoading;

/** The portal's route-level wait state at an address. */
function routeLoading(pathname: string) {
  return renderToStaticMarkup(
    createElement(
      PathnameContext.Provider,
      { value: pathname },
      createElement(DevelopersLoading),
    ),
  ).replace(/<!-- -->/g, "");
}

/** The sidebar inside an app, as the server draws it. */
function sidebar(pathname: string) {
  return renderToStaticMarkup(
    createElement(
      PathnameContext.Provider,
      { value: pathname },
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(
          PortalDataProvider,
          null,
          createElement(PortalSidebar, { lang: "pt-BR" }),
        ),
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

test("the home waits as one placeholder, the route's and the page's, keeps nothing for an Arcade game it has not read, and draws its static guides at once", () => {
  const skeleton = renderToStaticMarkup(createElement(PortalHomeSkeleton));
  // The apps to pick up again, as an account with one app or two has them:
  // one card where each app is its own row, a second beside it from `lg`.
  const cards = skeleton.match(/skeleton-block size-14 /g)?.length;
  assert.equal(cards, 2);
  assert.equal(skeleton.match(/hidden lg:flex/g)?.length, 1);
  // The guides are not placeholders: they need nothing read.
  assert.doesNotMatch(skeleton, /skeleton-block size-10 |portal-guides/);
  // The same markup in the route's wait state and in the page while the
  // apps list is on its way: the two cannot drift apart.
  const route = routeLoading("/pt-BR/developers/home");
  assert.ok(route.includes(skeleton));
  const waiting = home({ me: null, apps: null, failed: false, onRetry() {} });
  assert.ok(waiting.includes(skeleton));
  // The page's own heading is there at once; the Arcade section is not
  // reserved, since most accounts have no game.
  assert.match(waiting, /<h1 class="[^"]*">Boas-vindas<\/h1>/);
  for (const html of [skeleton, waiting])
    assert.doesNotMatch(html, /data-portal-arcade|Seus jogos no Arcade/);
  // The six guides, in their words and links, under the placeholder in the
  // page and in the route's wait state (inert there, as the rest of it is
  // hidden), and in the read page in the same section.
  const guides = (html: string) =>
    html.slice(html.indexOf('aria-labelledby="portal-guides"'));
  const read = home({ me: null, apps: [app()], failed: false, onRetry() {} });
  for (const html of [waiting, route, read]) {
    assert.match(html, /Para construir com o uloggd/);
    assert.equal(guides(html).match(/<li class="min-w-0"><a /g)?.length, 6);
    assert.ok(guides(html).includes('href="/pt-BR/developers/docs/scopes"'));
  }
  assert.equal(guides(waiting), guides(read));
  assert.ok(waiting.indexOf("aria-busy") < waiting.indexOf("portal-guides"));
  assert.match(
    route,
    /<div inert="">\s*<section[^>]*aria-labelledby="portal-guides"/,
  );
  // The route's wait state draws the guides in the address's language.
  assert.match(
    routeLoading("/es/developers/home"),
    /Para construir con uloggd/,
  );

  // Read: no game, no Arcade section; a game, its row under the recent apps.
  const none = home({ me: null, apps: [app()], failed: false, onRetry() {} });
  assert.doesNotMatch(none, /skeleton-block/);
  assert.doesNotMatch(none, /data-portal-arcade/);
  const games = home({
    me: null,
    apps: [app({ arcade: summary })],
    failed: false,
    onRetry() {},
  });
  assert.match(games, new RegExp(`data-arcade-row="${APP_ID}"`));
  assert.ok(
    games.indexOf("portal-recent") < games.indexOf("data-portal-arcade") &&
      games.indexOf("data-portal-arcade") < games.indexOf("portal-guides"),
  );
  // A failed read says so, with no placeholder left behind.
  const failed = home({ me: null, apps: null, failed: true, onRetry() {} });
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /skeleton-block/);
});

/** Each section of the route's sidebar placeholder: its links, and where they show. */
function sidebarSkeleton(html: string) {
  const sections: Record<
    string,
    { links: number; phone: boolean; beside: boolean; frame: string }
  > = {};
  for (const part of html.split('data-skeleton-section="').slice(1)) {
    const id = part.slice(0, part.indexOf('"'));
    const rows = /<span class="([^"]*\bgap-0\.5\b[^"]*)"/.exec(part)?.[1] ?? "";
    const phone = !/(^| )hidden( |$)/.test(rows);
    sections[id] = {
      links: part.match(/class="flex h-10 items-center/g)?.length ?? 0,
      phone,
      beside: phone || /(^| )md:flex( |$)/.test(rows),
      frame: "",
    };
  }
  for (const match of html.matchAll(
    /<span class="([^"]*)" data-skeleton-section="(\w+)"/g,
  ))
    sections[match[2]].frame = match[1];
  return sections;
}

test("on a phone, the route's sidebar placeholder opens the section the sidebar opens, in the sidebar's own boxes", () => {
  const base = `/pt-BR/developers/applications/${APP_ID}`;
  // Under /arcade: the Arcade section's five links, the others folded.
  const arcade = sidebarSkeleton(routeLoading(`${base}/arcade/override`));
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(arcade).map(([id, one]) => [id, [one.links, one.phone]]),
    ),
    { app: [3, false], arcade: [5, true], resources: [5, false] },
  );
  // Elsewhere in the app: its own three.
  const keys = sidebarSkeleton(routeLoading(`${base}/keys`));
  assert.equal(keys.app.phone, true);
  assert.equal(keys.arcade.phone, false);
  assert.equal(keys.resources.phone, false);
  // Beside the page, every section is open, the sidebar's default.
  for (const one of [...Object.values(arcade), ...Object.values(keys)])
    assert.equal(one.beside, true);

  // The real sidebar's boxes: a section is the same frame (its rule and the
  // 8px under its links), its header 44px, its links 40px, 2px apart.
  const real = sidebar(`${base}/keys`);
  const frame = /<div class="([^"]*)" data-portal-section="app"/.exec(
    real,
  )?.[1];
  assert.equal(
    frame,
    "flex flex-col border-b border-line pb-2 last:border-b-0",
  );
  for (const one of Object.values(keys)) assert.equal(one.frame, frame);
  assert.match(
    real,
    /data-portal-section="app"><button[^>]*class="flex min-h-11 /,
  );
  assert.match(real, /class="flex min-h-0 flex-col gap-0\.5 overflow-hidden"/);
  assert.match(real, /<a [^>]*class="flex min-h-10 /);
});

test("a section the reader folded is drawn folded on the first paint, not opened and snapped shut", () => {
  const html = sidebar(`/pt-BR/developers/applications/${APP_ID}/keys`);
  // A script in the server's HTML, ahead of the sections, so the parser
  // runs it before it reaches them.
  const script = /<script id="uloggd-portal-folds">([\s\S]*?)<\/script>/.exec(
    html,
  );
  assert.ok(script, "the fold script is in the server's HTML");
  assert.ok(html.indexOf(script[0]) < html.indexOf("data-portal-section="));
  // It names the folded sections on <html>, from the sidebar's own storage,
  // and leaves the page alone when storage refuses or holds nonsense.
  const run = (stored: string | null, failing = false) => {
    const root = { dataset: {} as Record<string, string> };
    vm.runInNewContext(script[1], {
      JSON,
      document: { documentElement: root },
      localStorage: {
        getItem(key: string) {
          if (failing) throw new Error("storage refused");
          return key === "uloggd-portal-sections" ? stored : null;
        },
      },
    });
    return root.dataset.portalFolded;
  };
  assert.equal(
    run(JSON.stringify({ app: true, arcade: false, resources: false })),
    "arcade resources",
  );
  assert.equal(run(null), "");
  assert.equal(run("not json"), undefined);
  assert.equal(run(null, true), undefined);
  // Each section folds from `md` (the only width where a kept fold
  // applies) under that attribute: its links hidden, its chevron down.
  for (const id of ["app", "arcade", "resources"]) {
    const variant = `md:[[data-portal-folded~=${id}]_&amp;]:`;
    for (const utility of [
      "grid-rows-[0fr]",
      "invisible",
      "opacity-0",
      "rotate-0",
    ])
      assert.ok(html.includes(variant + utility), `${id} ${utility}`);
  }
});

test("the Arcade pages' heading is the portal's, with the guide beside the title rather than across the heading", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadeHeading, {
      lang: "pt-BR",
      title: "Lançamentos",
      lead: "Cada versão do jogo.",
      guide: arcadeGuideHref("pt-BR", "releases"),
    }),
  );
  assert.ok(
    html.includes(`<h1 class="${portalUi.portalTitle}">Lançamentos</h1>`),
  );
  assert.ok(html.includes(`<p class="${portalUi.portalLead} md:col-span-2">`));
  // The title's column is as wide as the title; the link starts the next.
  assert.match(
    html,
    /<header class="[^"]*md:grid-cols-\[minmax\(0,max-content\)_1fr\]/,
  );
  assert.match(
    html,
    /<a [^>]*class="[^"]*justify-self-start[^"]*md:col-start-2 md:row-start-1/,
  );
});

test("every portal style string is in use", async () => {
  // A documented string nothing draws misleads the next reader into it.
  const root = path.join(process.cwd(), "src");
  const files = (await readdir(root, { recursive: true })).filter(
    (entry) => /\.tsx?$/.test(entry) && !entry.endsWith("portal-ui.ts"),
  );
  const sources = await Promise.all(
    files.map((entry) => readFile(path.join(root, entry), "utf8")),
  );
  for (const [name, value] of Object.entries(portalUi)) {
    if (typeof value !== "string" || name === "PORTAL_APPS_CHANGED") continue;
    assert.ok(
      sources.some((source) => new RegExp(`\\b${name}\\b`).test(source)),
      `${name} is exported but not used`,
    );
  }
});
