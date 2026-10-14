import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type {
  ArcadeOwnerView,
  Eligibility,
  Listing,
  Release,
  UrlCheck,
} from "@/features/arcade/contracts";
import { ArcadeListing } from "@/features/arcade/components/portal/arcade-listing";
import { ArcadeMedia } from "@/features/arcade/components/portal/arcade-media";
import { ArcadeOverview } from "@/features/arcade/components/portal/arcade-overview";
import { ArcadePortalProvider } from "@/features/arcade/components/portal/arcade-portal-data";
import { ArcadeReleases } from "@/features/arcade/components/portal/arcade-releases";
import { ArcadePageSkeleton } from "@/features/arcade/components/portal/arcade-skeletons";
import {
  PortalField,
  fieldDescribedBy,
} from "@/features/arcade/components/portal/portal-fields";
import {
  CheckGates,
  DataEventsGate,
} from "@/features/arcade/components/moderation/check-result";

/**
 * The developer portal's Arcade pages as they render: what moderation is
 * doing to the game and why, a refused store page with its reasons and its
 * text, the images of a page with no draft yet, Verificar URL and the way
 * back to a previous release, and the overview's placeholder in the shape
 * the page takes.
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

test("the overview's placeholder has the enabled overview's shape: state, three summaries, the timeline", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadePageSkeleton, { page: "overview" }),
  );
  assert.match(html, /lg:grid-cols-3/);
  assert.doesNotMatch(html, /lg:grid-cols-2/);
  // The state card, the three summaries in their grid, the timeline.
  assert.equal(html.match(/rounded-16 border/g)?.length, 5);
  const grid = html.slice(html.indexOf("lg:grid-cols-3"));
  assert.equal(grid.match(/rounded-16 border/g)?.length, 4);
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
