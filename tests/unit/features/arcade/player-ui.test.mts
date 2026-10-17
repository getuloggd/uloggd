import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AppPage } from "@/features/arcade/contracts.ts";
import { ArcadeStorePage } from "@/features/arcade/components/store/store-page.tsx";
import { ArcadeDirectory } from "@/features/arcade/components/store/directory.tsx";
import { DirectoryMore } from "@/features/arcade/components/store/directory-more.tsx";
import { ArcadePlayer } from "@/features/arcade/components/player/arcade-player.tsx";
import { PlayerBar } from "@/features/arcade/components/player/player-bar.tsx";
import { PlayerSkeleton } from "@/features/arcade/components/player/player-skeleton.tsx";
import {
  PlayerStageCover,
  type OverrideUnpinned,
  type PlayerCover,
} from "@/features/arcade/components/player/player-stage.tsx";
import { ArcadeGrantRowsSkeleton } from "@/features/arcade/components/settings/grant-rows-skeleton.tsx";
import { ArcadeGrantsSettings } from "@/features/arcade/components/settings/grants-settings.tsx";
import { SettingsSkeleton } from "@/features/settings/components/settings-skeleton.tsx";
import {
  ARCADE_EXTERNAL_REL,
  arcadeAsciiHost,
  arcadeExternalLink,
} from "@/features/arcade/components/common/urls.ts";
import {
  ARCADE_DEVELOPER_TERMS_VERSION,
  getLegalContent,
  isLegalDocument,
  type LegalDocument,
} from "@/features/legal/legal-content.ts";

/** A document's words, the way the page prints them, as one string. */
function documentText(lang: string, document: LegalDocument) {
  const content = getLegalContent(lang, document);
  return [
    content.title,
    content.intro,
    content.updated,
    ...content.sections.flatMap((section) => [
      section.title,
      ...section.paragraphs,
      ...(section.bullets ?? []),
    ]),
  ].join(" ");
}

/**
 * The Arcade pages a player sees, rendered with fixture data the way the
 * server first draws them: what a developer typed is shown safely, the
 * player bar carries its warning and the pinned host from the first byte,
 * and every locale has its words.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const app = {
  app_id: "0f1e2d3c-4b5a-4968-8776-655443322110",
  slug: "neon-run",
  name: "Neon Run",
  tagline: "Corra pela cidade",
  icon_url: null,
  tile_url: null,
  tags: ["corrida", "arcade"],
  age_rating: "12",
  controller_name: "Estúdio Faísca",
  platforms: ["desktop", "mobile"],
  description: {
    default_locale: "pt-BR",
    "pt-BR": "Primeira linha.\nSegunda linha <b>sem markup</b>.",
  },
  cover_url: null,
  screenshots: [],
  orientation: "landscape",
  // Not https: never drawn as a link.
  privacy_url: "http://faisca.example/privacy",
  // An international name: shown in its ASCII form.
  terms_url: "https://fäisca.dev/terms",
  support_url: "https://faisca.dev/support",
  controller_country: "PT",
  privacy_contact: "privacidade@faisca.dev",
  host: "neon.faisca.dev",
  scopes: ["identify"],
  capabilities: ["pointer-lock"],
  reviewed_at: "2026-10-01T12:00:00Z",
} as unknown as AppPage & { app_id: string };

test("developer links are https only, in ASCII, without opener or ranking credit", () => {
  assert.equal(arcadeExternalLink("http://faisca.example/x"), null);
  assert.equal(arcadeExternalLink("javascript:alert(1)"), null);
  assert.equal(arcadeExternalLink("https://user:pw@faisca.dev/"), null);
  assert.deepEqual(arcadeExternalLink("https://fäisca.dev/terms"), {
    href: "https://xn--fisca-gra.dev/terms",
    host: "xn--fisca-gra.dev",
  });
  assert.equal(arcadeAsciiHost("https://neon.faisca.dev"), "neon.faisca.dev");
  assert.equal(
    arcadeAsciiHost("http://arcade-fixture.localhost:3201"),
    "arcade-fixture.localhost:3201",
  );

  const html = renderToStaticMarkup(
    createElement(ArcadeStorePage, {
      app,
      lang: "pt-BR",
      signedIn: true,
      contactEmail: "contato@uloggd.com",
    }),
  );
  assert.doesNotMatch(html, /faisca\.example/);
  assert.match(html, /xn--fisca-gra\.dev/);
  const blank = [...html.matchAll(/<a [^>]*target="_blank"[^>]*>/g)];
  assert.ok(blank.length >= 2);
  for (const [anchor] of blank)
    assert.ok(anchor.includes(`rel="${ARCADE_EXTERNAL_REL}"`), anchor);
  // Plain text: the description's line breaks stay, its tags do not run.
  assert.match(html, /whitespace-pre-line/);
  assert.match(html, /&lt;b&gt;sem markup&lt;\/b&gt;/);
  assert.match(html, /Hospedado por <strong[^>]*>neon\.faisca\.dev<\/strong>/);
  assert.match(html, /recebe seu endereço IP/);
  assert.match(html, /O que este jogo pode pedir/);
  // Jogar is a plain anchor to the player, never a client navigation.
  assert.match(html, /<a [^>]*href="\/pt-BR\/arcade\/neon-run\/play"/);
});

test("a signed-out visitor is asked to sign in, and reports by email", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadeStorePage, {
      app,
      lang: "pt-BR",
      signedIn: false,
      contactEmail: "contato@uloggd.com",
    }),
  );
  assert.match(html, /Entrar para jogar/);
  assert.doesNotMatch(html, /arcade\/neon-run\/play/);
  assert.match(html, /href="mailto:contato@uloggd\.com"/);
});

test("every Arcade page reads in all three languages", () => {
  for (const lang of LANGS) {
    const pages = [
      renderToStaticMarkup(
        createElement(ArcadeStorePage, {
          app,
          lang,
          signedIn: true,
          contactEmail: "contato@uloggd.com",
        }),
      ),
      renderToStaticMarkup(
        createElement(ArcadeDirectory, {
          lang,
          query: "",
          page: { data: [app], next: null },
        }),
      ),
      renderToStaticMarkup(
        createElement(ArcadePlayer, {
          lang,
          kind: "test",
          target: "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c",
          pinnedOrigin: "https://neon.faisca.dev",
          closeHref: `/${lang}/developers/applications/x/arcade`,
          initialName: "Neon Run",
          initialIconUrl: null,
          initialAppId: app.app_id,
          displayName: "Pessoa",
        }),
      ),
    ];
    for (const html of pages) assert.ok(!html.includes(EM_DASH));
  }
});

test("the player bar is in the first HTML, with its warning and the pinned host", () => {
  const html = renderToStaticMarkup(
    createElement(ArcadePlayer, {
      lang: "pt-BR",
      kind: "live",
      target: "neon-run",
      pinnedOrigin: "https://neon.faisca.dev",
      closeHref: "/pt-BR/arcade/neon-run",
      initialName: "Neon Run",
      initialIconUrl: null,
      initialAppId: app.app_id,
      displayName: null,
    }),
  );
  assert.match(html, /data-arcade-bar/);
  assert.match(html, /Neon Run/);
  assert.match(html, /Jogo da comunidade/);
  assert.match(html, /data-arcade-bar-host="true">neon\.faisca\.dev/);
  assert.match(html, /O uloggd nunca pede sua senha dentro de um jogo\./);
  // Covered until the client has checked the document and the intent.
  assert.match(html, /data-arcade-cover/);
  assert.doesNotMatch(html, /<iframe/);
  assert.doesNotMatch(html, /data-arcade-test-bar/);

  const test = renderToStaticMarkup(
    createElement(ArcadePlayer, {
      lang: "pt-BR",
      kind: "test",
      target: "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c",
      pinnedOrigin: "https://neon.faisca.dev",
      closeHref: "/pt-BR/developers/applications/x/arcade",
      initialName: "Neon Run",
      initialIconUrl: null,
      initialAppId: app.app_id,
      displayName: null,
    }),
  );
  assert.match(
    test,
    /Modo de teste: versão não revisada, só você vê isto\. Não digite senhas\./,
  );
});

test("the player's placeholder draws the bar and the cover where they land", () => {
  const html = renderToStaticMarkup(createElement(PlayerSkeleton));
  assert.match(html, /min-h-13/);
  assert.match(html, /lg:hidden/);
  assert.match(html, /skeleton-block size-14 rounded-16/);
});

test("the Arcade developer terms are a legal document of their own, in two languages", () => {
  // The documents name the site's contact address, which the site config
  // reads from the environment the server runs in.
  process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";
  assert.equal(ARCADE_DEVELOPER_TERMS_VERSION, "2026-10-13");
  assert.ok(isLegalDocument("arcade-developer-terms"));
  const pt = getLegalContent("pt-BR", "arcade-developer-terms");
  const en = getLegalContent("en", "arcade-developer-terms");
  assert.equal(pt.sections.length, en.sections.length);
  for (const document of [
    "terms",
    "privacy",
    "cookies",
    "arcade-developer-terms",
  ] as const) {
    for (const lang of ["pt-BR", "en"]) {
      const text = documentText(lang, document);
      assert.match(text, /Arcade/);
      assert.ok(!text.includes(EM_DASH), `${document} ${lang}`);
      assert.doesNotMatch(text, /\{\{contactEmail\}\}/);
    }
  }
  assert.match(
    documentText("en", "arcade-developer-terms"),
    /within 3 working days/,
  );
});

function cover(
  shown: PlayerCover,
  kind: "live" | "review" | "test" | "override",
  lang: (typeof LANGS)[number] = "pt-BR",
  unpinned: OverrideUnpinned | null = null,
) {
  return renderToStaticMarkup(
    createElement(PlayerStageCover, {
      cover: shown,
      kind,
      lang,
      name: "Neon Run",
      host: "neon.faisca.dev",
      unpinned,
      onPlay: () => {},
      onClose: () => {},
      onReload: () => {},
    }),
  );
}

/** The owner's play of a development URL, as the server first draws it. */
function overridePlayer(
  lang: (typeof LANGS)[number],
  pinnedOrigin: string | null = "http://localhost:5173",
) {
  return renderToStaticMarkup(
    createElement(ArcadePlayer, {
      lang,
      kind: "override",
      target: app.app_id,
      pinnedOrigin,
      closeHref: `/${lang}/developers/applications/${app.app_id}/arcade/override`,
      initialName: "Neon Run",
      initialIconUrl: null,
      initialAppId: app.app_id,
      displayName: null,
      unpinned: null,
    }),
  );
}

test("the development URL plays under its own striped bar, with the host and its port", () => {
  const bars = {
    "pt-BR":
      /Modo de teste: URL de desenvolvimento, só você vê isto\. Não digite senhas\./,
    en: /Test mode: development URL, only you can see this\. Do not type passwords\./,
    es: /Modo de prueba: URL de desarrollo, solo tú ves esto\. No escribas contraseñas\./,
  } as const;
  for (const lang of LANGS) {
    const html = overridePlayer(lang);
    assert.match(html, /data-arcade-test-bar/, lang);
    assert.match(html, bars[lang], lang);
    // Not the release test's words: nothing here was submitted.
    assert.doesNotMatch(html, /versão não revisada|unreviewed version/, lang);
    assert.match(html, /data-arcade-bar-host="true">localhost:5173/, lang);
    assert.ok(!html.includes(EM_DASH), lang);
  }
});

test("the owner's development URL offers no report it could only have refused", () => {
  const report =
    overridePlayer("pt-BR").match(
      /<button[^>]*aria-label="Denunciar"[^>]*>/,
    )?.[0] ?? "";
  assert.match(report, /disabled=""/);
});

test("a development URL's page with no policy says why, and how to fix it", () => {
  const unpinned = { at: "unpinned" } as const;
  const none = cover(unpinned, "override", "pt-BR", { why: "none" });
  assert.match(none, /Nenhuma URL de desenvolvimento ativa/);
  assert.match(none, /Defina uma no portal e abra de novo\./);
  const expired = cover(unpinned, "override", "pt-BR", { why: "expired" });
  assert.match(expired, /A URL de desenvolvimento expirou/);
  assert.match(
    expired,
    /Ela vale por 24 horas\. Salve de novo no portal para renovar\./,
  );
  // Anything else is said in the refusal's own words.
  const refused = cover(unpinned, "override", "pt-BR", {
    why: "refused",
    reason: "listing_not_found",
  });
  assert.match(refused, /A URL de desenvolvimento não pode ser aberta agora/);
  assert.match(refused, /ainda não tem uma página da loja salva/);
  const unknown = cover(unpinned, "override");
  assert.match(unknown, /Confira no portal se ela continua ativa/);
  // Never what a release's test needs.
  for (const html of [none, expired, refused, unknown])
    assert.doesNotMatch(html, /Verificar URL/);

  const english = cover(unpinned, "override", "en", { why: "none" });
  assert.match(english, /No active development URL/);
  assert.match(english, /Set one in the portal and open it again\./);
  assert.match(
    cover(unpinned, "override", "en", { why: "expired" }),
    /It lasts 24 hours\. Save it again in the portal to renew it\./,
  );
  const spanish = cover(unpinned, "override", "es", { why: "none" });
  assert.match(spanish, /Ninguna URL de desarrollo activa/);
  assert.match(spanish, /Define una en el portal y ábrela de nuevo\./);
  assert.match(
    cover(unpinned, "override", "es", { why: "expired" }),
    /La URL de desarrollo caducó/,
  );
  for (const lang of LANGS)
    for (const why of [
      { why: "none" },
      { why: "expired" },
      { why: "refused", reason: "not_playable" },
      null,
    ] as const)
      assert.ok(
        !cover(unpinned, "override", lang, why).includes(EM_DASH),
        lang,
      );
});

test("a development URL that does not load names the server's two usual causes", () => {
  const failed = { at: "ended", why: "failed" } as const;
  const words = {
    "pt-BR":
      /Confira se o servidor está rodando e se permite o uloggd\.com em frame-ancestors\./,
    en: /Check that the server is running and allows uloggd\.com in frame-ancestors\./,
    es: /Comprueba que el servidor esté en marcha y permita uloggd\.com en frame-ancestors\./,
  } as const;
  for (const lang of LANGS) {
    assert.match(cover(failed, "override", lang), words[lang], lang);
    assert.doesNotMatch(cover(failed, "test", lang), /frame-ancestors/, lang);
  }
});

test("a play uloggd closed is not told as a suspended game", () => {
  // CLOSE 4010 is also a suspended player, an ended play or a reviewer's
  // lapsed claim: the cover never names one of them.
  for (const lang of LANGS) {
    const html = cover({ at: "ended", why: "killed" }, "live", lang);
    assert.doesNotMatch(html, /suspend|taken down|retirado/i, lang);
  }
  assert.match(
    cover({ at: "ended", why: "killed" }, "review"),
    /O uloggd encerrou esta partida/,
  );
});

test("a play ends, and says why, when another tab switches the account", async () => {
  // "Mudar de conta" in another tab: the play belonged to the account that
  // left, so the player ends it instead of the page reloading under the
  // game, and the cover offers the reload.
  const titles = {
    "pt-BR": "Outra conta está ativa agora",
    en: "Another account is active now",
    es: "Ahora hay otra cuenta activa",
  } as const;
  const reload = { "pt-BR": "Recarregar", en: "Reload", es: "Recargar" };
  for (const lang of LANGS) {
    const html = cover({ at: "ended", why: "account" }, "live", lang);
    assert.ok(html.includes(titles[lang]), lang);
    assert.ok(html.includes(reload[lang]), lang);
    assert.ok(!html.includes(EM_DASH), lang);
  }
  const player = await readFile(
    "src/features/arcade/components/player/arcade-player.tsx",
    "utf8",
  );
  assert.match(
    player,
    /const accountMoved = useEffectEvent\(\(event: Event\) => \{\s*const current = play\.current;\s*if \(!current \|\| current\.ended\) return;\s*event\.preventDefault\(\);\s*finish\("account"\);/,
  );
  assert.match(
    player,
    /window\.addEventListener\(ACCOUNT_SWITCHED_EVENT, moved\)/,
  );
});

test("a page with no policy says what its kind of play needs", () => {
  const unpinned = { at: "unpinned" } as const;
  const live = cover(unpinned, "live");
  const owner = cover(unpinned, "test");
  const reviewer = cover(unpinned, "review");
  assert.match(live, /Ele pode ter saído do ar/);
  // The owner is pointed at the check, the reviewer at the claim, and
  // neither is told the game may have been taken down.
  assert.match(owner, /Verificar URL/);
  assert.match(owner, /últimas 24 horas/);
  assert.match(reviewer, /Assuma a revisão de novo no console/);
  for (const html of [owner, reviewer])
    assert.doesNotMatch(html, /saído do ar/);
  for (const lang of LANGS)
    for (const kind of ["live", "review", "test"] as const)
      assert.ok(!cover(unpinned, kind, lang).includes(EM_DASH));
});

test("the owner's own test offers no report it could only have refused", () => {
  const report = (kind: "live" | "test") =>
    renderToStaticMarkup(
      createElement(ArcadePlayer, {
        lang: "pt-BR",
        kind,
        target:
          kind === "live" ? "neon-run" : "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c",
        pinnedOrigin: "https://neon.faisca.dev",
        closeHref: "/pt-BR/arcade/neon-run",
        initialName: "Neon Run",
        initialIconUrl: null,
        initialAppId: app.app_id,
        displayName: null,
      }),
    ).match(/<button[^>]*aria-label="Denunciar"[^>]*>/)?.[0] ?? "";
  assert.match(report("test"), /disabled=""/);
  assert.match(report("live"), /aria-label="Denunciar"/);
  assert.doesNotMatch(report("live"), /disabled=""/);
});

test("a request waiting on a game that may hold the pointer is answered from the bar", () => {
  const html = renderToStaticMarkup(
    createElement(PlayerBar, {
      lang: "pt-BR",
      name: "Neon Run",
      iconUrl: null,
      host: "neon.faisca.dev",
      asking: false,
      fullscreen: false,
      canReport: true,
      closing: false,
      note: "O jogo está pedindo uma permissão.",
      noteAction: { label: "Responder", onClick: () => {} },
      onFullscreen: () => {},
      onReport: () => {},
      onClose: () => {},
    }),
  );
  assert.match(
    html,
    /<button[^>]*data-arcade-bar-answer="true"[^>]*>Responder<\/button>/,
  );
});

test("the notice never opens over a play that has ended", async () => {
  // The heartbeat runs from the launch, so a play can end (a kill, a lost
  // connection) while its notice waits for a hidden tab to be shown. The
  // page has no browser to drive the player here, so the rule is read where
  // the notice opens: every opening checks the play first.
  const source = await readFile(
    new URL(
      "../../../../src/features/arcade/components/player/arcade-player.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const openings = source
    .split("\n")
    .filter((line) => line.includes("setNoticeOpen(true)"));
  assert.ok(openings.length > 0);
  for (const line of openings) assert.match(line, /!current\.ended/, line);
});

test("the store header wraps a long tagline and names the rating once", () => {
  const long = { ...app, tagline: "x".repeat(80) };
  const html = renderToStaticMarkup(
    createElement(ArcadeStorePage, {
      app: long,
      lang: "pt-BR",
      signedIn: true,
      contactEmail: "contato@uloggd.com",
    }),
  );
  const tagline = html.match(/<p class="([^"]*)">x{80}<\/p>/)?.[1] ?? "";
  assert.match(tagline, /\bwrap-anywhere\b/);
  // The words are beside the mark, so the mark itself is not read.
  assert.doesNotMatch(html, /alt="Classificação indicativa/);
  assert.match(html, /<img[^>]*alt=""[^>]*class_ind_12/);
  // The directory's card has no words beside it and keeps the name.
  const directory = renderToStaticMarkup(
    createElement(ArcadeDirectory, {
      lang: "pt-BR",
      query: "",
      page: { data: [app], next: null },
    }),
  );
  assert.match(directory, /alt="Classificação indicativa: /);
});

test("the review date is the same day whatever zone the database wrote it in", () => {
  const day = (reviewed_at: string) =>
    renderToStaticMarkup(
      createElement(ArcadeStorePage, {
        app: { ...app, reviewed_at },
        lang: "pt-BR",
        signedIn: true,
        contactEmail: "contato@uloggd.com",
      }),
    ).match(/Revisado pelo uloggd em ([^<.]+)\./)?.[1];
  assert.equal(day("2026-10-21T01:30:00+00:00"), "21 de outubro de 2026");
  assert.equal(day("2026-10-20T22:30:00-03:00"), "21 de outubro de 2026");
});

test("Settings > Arcade loads through one placeholder, from the route to the card", () => {
  const rows = renderToStaticMarkup(createElement(ArcadeGrantRowsSkeleton));
  const route = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "arcade" }),
  );
  const card = renderToStaticMarkup(
    createElement(ArcadeGrantsSettings, { lang: "pt-BR" }),
  );
  assert.ok(route.includes(rows));
  assert.ok(card.includes(rows));
  // The card still says it is loading, in words.
  assert.match(card, /role="status"><span class="sr-only">Carregando/);
});

test("the Arcade legal text says what it promises and what it forbids", () => {
  process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";
  // Only storage is kept apart; cookies may reach the developer's own site.
  assert.match(documentText("pt-BR", "cookies"), /como o Chrome, os cookies/);
  assert.match(documentText("en", "cookies"), /such as Chrome, the cookies/);
  assert.match(documentText("pt-BR", "privacy"), /como o Chrome, os cookies/);
  assert.match(documentText("en", "privacy"), /such as Chrome, the cookies/);
  assert.doesNotMatch(
    documentText("pt-BR", "cookies"),
    /fica no seu navegador, separado do que ele guarda/,
  );
  // The review refuses trackers, so the terms forbid them.
  const pt = documentText("pt-BR", "arcade-developer-terms");
  const en = documentText("en", "arcade-developer-terms");
  assert.match(pt, /Nenhum rastreador entre sites/);
  assert.match(en, /No cross-site trackers/);
  // A rating is a listing field, never a release's.
  assert.match(pt, /Uma mudança de classificação vai pela página da loja\./);
  assert.match(en, /A rating change goes through the store page\./);
  assert.doesNotMatch(pt, /um novo terceiro, mudança de classificação/);
  assert.doesNotMatch(en, /a new third party, a rating change/);
});

/** The first element of `type` in a tree, without rendering anything. */
function findElement(node: unknown, type: unknown): ReactElement | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement(node)) return undefined;
  if (node.type === type) return node;
  return findElement((node.props as { children?: unknown }).children, type);
}

test("a new search starts the list of more games over", () => {
  // Search params do not reset a page's state: React keeps the list's
  // games and cursor across a search unless its key changes.
  const more = (query: string, next: string | null) =>
    findElement(
      ArcadeDirectory({ lang: "pt-BR", query, page: { data: [app], next } }),
      DirectoryMore,
    );
  const browsing = more("", "cursor-a");
  assert.ok(browsing?.key);
  assert.equal(more("", "cursor-a")?.key, browsing.key);
  // A search, a cleared search and a new first page each start over.
  assert.notEqual(more("neon", "cursor-a")?.key, browsing.key);
  assert.notEqual(more("neon", "cursor-a")?.key, more("", "cursor-a")?.key);
  assert.notEqual(more("", "cursor-b")?.key, browsing.key);
  assert.equal(more("", null), undefined);
});
