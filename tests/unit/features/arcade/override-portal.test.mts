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
  DevOverride,
  Listing,
  Release,
} from "@/features/arcade/contracts";
import {
  ArcadeOverrideEditor,
  overrideBaseReleases,
  overrideDefaultRelease,
  overrideState,
} from "@/features/arcade/components/portal/arcade-override";
import { ArcadePortalProvider } from "@/features/arcade/components/portal/arcade-portal-data";
import { ArcadeHeading } from "@/features/arcade/components/portal/arcade-screen";
import {
  ArcadeOverrideSkeleton,
  ArcadePageSkeleton,
  arcadePageFromPath,
} from "@/features/arcade/components/portal/arcade-skeletons";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The development URL's portal page as it renders: each state in its own
 * words in the three languages, the button that opens the player only when
 * the URL would open, the loopback note only for a loopback URL, and the
 * guide link every Arcade page carries in its heading.
 */

const APP_ID = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";
const LANGS = ["pt-BR", "en", "es"] as const satisfies readonly UiLang[];
const EM_DASH = String.fromCharCode(0x2014);

const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(children: ReactNode, lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(
        ArcadePortalProvider,
        { appId: APP_ID, lang } as Parameters<typeof ArcadePortalProvider>[0],
        children,
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

function listing(): Listing {
  return {
    name: "Neon Run",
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
    id: "listing-1",
    number: 1,
    status: "draft",
    media: [],
    submitted_at: null,
    decided_at: null,
    review: null,
  } as unknown as Listing;
}

function release(
  number: number,
  status: Release["status"],
  id = `release-${number}`,
): Release {
  return {
    id,
    number,
    status,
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
    submitted_at: null,
    decided_at: null,
    approved_at: null,
    review: null,
    last_check: null,
    live: false,
    previous_live: false,
    can_make_live: false,
    can_test: false,
  };
}

function owner(extra: Partial<ArcadeOwnerView> = {}): ArcadeOwnerView {
  return {
    id: APP_ID,
    slug: "neon-run",
    status: "draft",
    hidden_reason: null,
    created_at: "2026-10-01T12:00:00Z",
    listed_at: null,
    removed_at: null,
    live_release_id: null,
    previous_live_release_id: null,
    listing: {
      approved: null,
      pending: null,
      draft: listing(),
      rejected: null,
    },
    releases: [release(1, "approved"), release(2, "draft")],
    data_events: { pending: 0, failed: 0, oldest_pending_at: null },
    events: [],
    notice: null,
    ...extra,
  } as ArcadeOwnerView;
}

function devOverride(extra: Partial<DevOverride> = {}): DevOverride {
  return {
    url: "http://localhost:5173/",
    origin: "http://localhost:5173",
    host: "localhost:5173",
    loopback: true,
    release_id: "release-2",
    release_number: 2,
    set_at: "2026-10-14T12:00:00Z",
    expires_at: "2026-10-15T12:00:00Z",
    expired: false,
    ready: true,
    blocked_reason: null,
    changes_left: 18,
    ...extra,
  };
}

const TUNNEL = {
  url: "https://neon-dev.trycloudflare.com/",
  origin: "https://neon-dev.trycloudflare.com",
  host: "neon-dev.trycloudflare.com",
  loopback: false,
};

function page(
  override: DevOverride | null,
  lang: UiLang = "pt-BR",
  app: ArcadeOwnerView = owner(),
) {
  return render(
    createElement(ArcadeOverrideEditor, {
      lang,
      app,
      override,
      onStored: () => {},
    }),
    lang,
  );
}

/** The open control, whichever element it is drawn as. */
function openControl(html: string) {
  return (
    html.match(/<(a|button)[^>]*data-arcade-override-open[^>]*>/)?.[0] ?? ""
  );
}

test("each state of the development URL reads in its own words, in three languages", () => {
  const states = {
    none: [
      null,
      [
        "Nenhuma URL de desenvolvimento definida.",
        "No development URL set.",
        "No hay ninguna URL de desarrollo definida.",
      ],
    ],
    active: [devOverride(), ["Ativa até ", "Active until ", "Activa hasta "]],
    expired: [
      devOverride({
        expired: true,
        ready: false,
        blocked_reason: "override_expired",
      }),
      [
        "Expirou. Salve de novo para usar por mais 24 horas.",
        "Expired. Save again to use it for another 24 hours.",
        "Caducó. Guárdala de nuevo para usarla otras 24 horas.",
      ],
    ],
    blocked: [
      devOverride({ ready: false, blocked_reason: "not_playable" }),
      [
        "Este jogo não está disponível agora.",
        "This game is not available right now.",
        "Este juego no está disponible ahora.",
      ],
    ],
  } as const;
  for (const [state, [override, words]] of Object.entries(states))
    LANGS.forEach((lang, index) => {
      const html = page(override, lang);
      assert.match(html, new RegExp(`data-arcade-override="${state}"`), lang);
      assert.ok(html.includes(words[index]), `${state} ${lang}`);
      assert.ok(!html.includes(EM_DASH), `${state} ${lang}`);
    });
  assert.equal(overrideState(null), "none");
  assert.equal(overrideState(devOverride()), "active");
  assert.equal(
    overrideState(devOverride({ expired: true, ready: false })),
    "expired",
  );
  assert.equal(
    overrideState(devOverride({ ready: false, blocked_reason: "url_denied" })),
    "blocked",
  );
});

test("an active URL shows its host with the port, its base release and the saves left", () => {
  const html = page(devOverride());
  assert.match(html, /data-override-host="true">localhost:5173</);
  assert.match(html, /Lançamento base 2/);
  assert.match(html, /Restam 18 alterações hoje\./);
  assert.match(html, /<time dateTime="2026-10-15T12:00:00Z"/);
  assert.match(page(devOverride(), "en"), /18 changes left today\./);
  assert.match(page(devOverride(), "es"), /Quedan 18 cambios hoy\./);
  assert.match(
    page(devOverride({ changes_left: 1 })),
    /Resta 1 alteração hoje\./,
  );
  // An expired one is prefilled, so saving again is one click.
  const expired = page(
    devOverride({ expired: true, ready: false, url: "http://localhost:5173/" }),
  );
  assert.match(
    expired.match(/<input[^>]*data-override-url[^>]*>/)?.[0] ?? "",
    /value="http:\/\/localhost:5173\/"/,
  );
  // Nothing set: nothing to remove, and no count to show.
  const none = page(null);
  assert.doesNotMatch(none, /data-override-remove/);
  assert.doesNotMatch(none, /data-override-changes/);
  assert.match(page(devOverride()), /data-override-remove/);
});

test("Abrir no uloggd is a full-load anchor only when the URL would open", () => {
  const ready = openControl(page(devOverride()));
  assert.match(ready, /^<a /);
  assert.match(
    ready,
    new RegExp(
      `href="/pt-BR/developers/applications/${APP_ID}/arcade/override/play"`,
    ),
  );
  for (const override of [
    null,
    devOverride({ expired: true, ready: false }),
    devOverride({ ready: false, blocked_reason: "origin_in_use" }),
  ]) {
    const control = openControl(page(override));
    assert.match(control, /^<button /);
    assert.match(control, /disabled=""/);
    assert.doesNotMatch(control, /href=/);
  }
  // A base release the form cannot offer any more is no edit of the
  // owner's: nothing waits to be saved, so the saved URL still opens.
  const moved = page(devOverride({ release_id: "release-9" }));
  assert.match(openControl(moved), /^<a /);
  assert.doesNotMatch(moved, /data-override-save-first/);
  for (const lang of LANGS)
    assert.match(
      page(devOverride(), lang),
      /Abrir no uloggd|Open on uloggd|Abrir en uloggd/,
    );
});

test("the loopback note is there only for a loopback URL", () => {
  const loopback = page(devOverride());
  assert.match(loopback, /data-override-loopback/);
  assert.match(
    loopback,
    /O Chrome e o Edge podem pedir permissão para o uloggd\.com acessar apps neste dispositivo\./,
  );
  assert.match(
    page(devOverride(), "en"),
    /Chrome and Edge may ask whether uloggd\.com may access apps on this device\./,
  );
  assert.match(
    page(devOverride(), "es"),
    /Chrome y Edge pueden pedir permiso para que uloggd\.com acceda a apps en este dispositivo\./,
  );
  assert.doesNotMatch(page(devOverride(TUNNEL)), /data-override-loopback/);
  assert.doesNotMatch(page(null), /data-override-loopback/);
  // The two notes every URL gets, the framing one with its guide.
  for (const html of [page(null), page(devOverride(TUNNEL))]) {
    assert.match(html, /Só você vê esta URL, e só por 24 horas\./);
    assert.match(
      html,
      /O servidor precisa permitir o uloggd\.com em frame-ancestors\./,
    );
    assert.ok(html.includes(`href="${arcadeGuideHref("pt-BR", "framing")}"`));
  }
});

test("the form needs a release to borrow from and a saved store page to open", () => {
  // No release in a status a development URL may borrow from.
  const bare = owner({ releases: [release(1, "rejected")] });
  const noRelease = page(null, "pt-BR", bare);
  assert.match(noRelease, /data-override-no-release/);
  assert.match(
    noRelease,
    /Crie um lançamento primeiro: ele diz o que o jogo pode fazer e pedir\./,
  );
  assert.ok(
    noRelease.includes(
      `href="/pt-BR/developers/applications/${APP_ID}/arcade/releases"`,
    ),
  );
  assert.match(
    noRelease.match(/<button[^>]*data-override-save[^>]*>/)?.[0] ?? "",
    /disabled=""/,
  );
  assert.match(
    page(null, "en", bare),
    /Create a release first: it says what the game may do and ask for\./,
  );
  assert.match(
    page(null, "es", bare),
    /Crea un lanzamiento primero: dice lo que el juego puede hacer y pedir\./,
  );

  // No store page: said under the button, which is not offered.
  const unlisted = owner({
    listing: { approved: null, pending: null, draft: null, rejected: null },
  });
  const noListing = page(null, "pt-BR", unlisted);
  assert.match(noListing, /data-override-listing-hint/);
  assert.match(
    noListing,
    /antes de abrir: o player mostra o nome do jogo e o responsável por ela\./,
  );
  assert.match(
    page(null, "en", unlisted),
    /before opening: the player shows the game&#x27;s name and controller from it\./,
  );
  assert.match(
    page(null, "es", unlisted),
    /antes de abrir: el reproductor muestra el nombre del juego y el responsable desde ella\./,
  );
  // A saved URL blocked for that same reason says it once, where it stands.
  const blocked = page(
    devOverride({ ready: false, blocked_reason: "listing_not_found" }),
    "pt-BR",
    unlisted,
  );
  assert.doesNotMatch(blocked, /data-override-listing-hint/);
  assert.equal(blocked.match(/antes de abrir: o player mostra/g)?.length, 1);
  assert.match(page(devOverride()), /URL do jogo/);
  assert.match(page(devOverride(), "en"), /Game URL/);
  assert.match(page(devOverride(), "es"), /URL del juego/);
});

test("the base release starts on the saved one, else the newest draft, else the newest", () => {
  const app = owner({
    releases: [
      release(1, "approved"),
      release(2, "draft"),
      release(3, "submitted"),
      release(4, "rejected"),
      release(5, "draft"),
    ],
  });
  const releases = overrideBaseReleases(app);
  assert.deepEqual(
    releases.map((one) => one.number),
    [5, 3, 2, 1],
  );
  assert.equal(overrideDefaultRelease(releases, null), "release-5");
  assert.equal(
    overrideDefaultRelease(releases, devOverride({ release_id: "release-1" })),
    "release-1",
  );
  // A saved base release that can no longer be one is not offered.
  assert.equal(
    overrideDefaultRelease(releases, devOverride({ release_id: "release-4" })),
    "release-5",
  );
  const noDraft = overrideBaseReleases(
    owner({ releases: [release(1, "approved"), release(2, "in_review")] }),
  );
  assert.equal(overrideDefaultRelease(noDraft, null), "release-2");
  assert.equal(overrideDefaultRelease([], null), "");
});

test("every Arcade page heading links its guide", () => {
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(ArcadeHeading, {
          lang,
          title: "URL de desenvolvimento",
          lead: "Lead",
          guide: arcadeGuideHref(lang, "override"),
        }),
      ),
    );
    const link = html.match(/<a [^>]*data-arcade-guide[^>]*>.*?<\/a>/)?.[0];
    assert.ok(link, lang);
    assert.ok(link.includes(`href="${arcadeGuideHref(lang, "override")}"`));
    assert.match(link, />(Guia|Guide|Guía)<\/a>$/);
  }
  const bare = renderToStaticMarkup(
    createElement(ArcadeHeading, { lang: "pt-BR", title: "T", lead: "L" }),
  );
  assert.doesNotMatch(bare, /data-arcade-guide/);
});

test("the development URL's address loads under its own placeholder", () => {
  assert.equal(
    arcadePageFromPath(
      `/pt-BR/developers/applications/${APP_ID}/arcade/override`,
    ),
    "override",
  );
  assert.equal(
    arcadePageFromPath(`/en/developers/applications/${APP_ID}/arcade/players`),
    "players",
  );
  assert.equal(
    arcadePageFromPath(`/es/developers/applications/${APP_ID}/arcade`),
    "overview",
  );
  // The route's placeholder and the page's own, while it reads the URL,
  // are the same shape under the heading.
  const route = renderToStaticMarkup(
    createElement(ArcadePageSkeleton, { page: "override" }),
  );
  const own = renderToStaticMarkup(createElement(ArcadeOverrideSkeleton));
  assert.ok(route.includes(own));
});
