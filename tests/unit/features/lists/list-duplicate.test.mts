import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ApiError } from "@/shared/api/api-client";
import {
  listCopyName,
  listDuplicateFailure,
} from "@/features/lists/components/list-duplicate-words";
import { ListMoreActions } from "@/features/lists/components/list-more-actions";
import { ListOriginLine } from "@/features/lists/components/list-origin-line";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * Duplicating a list (2026-11-26): "Duplicar" in the "..." at the end of
 * every list's like and share row, the copy's name in the reader's
 * language, what a refusal says, and the line under a copy's author that
 * credits the list it came from.
 */

const source = (file: string) =>
  readFile(new URL(`../../../../src/${file}`, import.meta.url), "utf8");

const LANGS = ["pt-BR", "en", "es"] as const satisfies readonly UiLang[];

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(children: ReactNode) {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, children),
  ).replace(/<!-- -->/g, "");
}

test("a copy is named after its original, with the word for a copy in the reader's language", () => {
  assert.equal(listCopyName("Melhores RPGs", "pt-BR"), "Melhores RPGs (cópia)");
  assert.equal(listCopyName("Best RPGs", "en"), "Best RPGs (copy)");
  assert.equal(listCopyName("Mejores RPG", "es"), "Mejores RPG (copia)");
  // The name as the list has it, without the spaces around it.
  assert.equal(listCopyName("  Zelda  ", "pt-BR"), "Zelda (cópia)");
});

test("a long name loses its end, never the word, within 100 characters", () => {
  for (const lang of LANGS) {
    const copy = listCopyName("a".repeat(100), lang);
    assert.equal([...copy].length, 100, lang);
    assert.match(copy, /\((cópia|copy|copia)\)$/);
  }
  // A name that fits with the word is left whole.
  const fits = "b".repeat(92);
  assert.equal(listCopyName(fits, "pt-BR"), `${fits} (cópia)`);
  // Counted in characters, as the database counts them: an emoji at the cut
  // is kept or dropped whole, never split into half a surrogate pair.
  const emoji = listCopyName(`${"c".repeat(91)}🎮🎮🎮`, "pt-BR");
  assert.equal([...emoji].length, 100);
  assert.ok(emoji.startsWith(`${"c".repeat(91)}🎮 (cópia)`), emoji);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji));
  // A cut that lands after a space does not leave it before the word.
  const spaced = listCopyName(`${"d".repeat(91)} ${"e".repeat(20)}`, "pt-BR");
  assert.equal(spaced, `${"d".repeat(91)} (cópia)`);
});

test("a refused copy says why in three languages: the limit with its wait, a list gone, anything else", () => {
  const limited = new ApiError("rate_limited", "full", 429, {
    retry_after: 290,
  });
  assert.equal(
    listDuplicateFailure(limited, "pt-BR"),
    "Você criou muitas listas em pouco tempo. Tente de novo em 5 minutos.",
  );
  assert.equal(
    listDuplicateFailure(limited, "en"),
    "You made too many lists in a short time. Try again in 5 minutes.",
  );
  assert.equal(
    listDuplicateFailure(limited, "es"),
    "Creaste demasiadas listas en poco tiempo. Inténtalo de nuevo en 5 minutos.",
  );
  // Seconds, an hour, and no wait given.
  assert.match(
    listDuplicateFailure(
      new ApiError("rate_limited", "full", 429, { retry_after: 1 }),
      "pt-BR",
    ),
    /em 1 segundo\.$/,
  );
  assert.match(
    listDuplicateFailure(
      new ApiError("rate_limited", "full", 429, { retry_after: 3600 }),
      "en",
    ),
    /in 1 hour\.$/,
  );
  assert.match(
    listDuplicateFailure(new ApiError("rate_limited", "full", 429), "es"),
    /Espera un poco e inténtalo de nuevo\.$/,
  );
  const gone = new ApiError("not_found", "list not found", 404);
  assert.equal(
    listDuplicateFailure(gone, "pt-BR"),
    "Esta lista não existe mais ou deixou de estar visível para você.",
  );
  assert.match(listDuplicateFailure(gone, "en"), /no longer exists/);
  assert.match(listDuplicateFailure(gone, "es"), /ya no existe/);
  // A suspended account, a second factor owed, the network: a second try
  // may get past them, and the words say so rather than a code.
  for (const failure of [
    new ApiError("forbidden", "The rules refuse this.", 403),
    new ApiError("forbidden", "Complete two-factor verification.", 403, {
      reason: "mfa_required",
    }),
    new TypeError("Failed to fetch"),
    null,
  ]) {
    assert.equal(
      listDuplicateFailure(failure, "pt-BR"),
      "Não deu para duplicar a lista agora. Tente de novo.",
    );
    assert.match(
      listDuplicateFailure(failure, "en"),
      /could not be duplicated/,
    );
    assert.match(listDuplicateFailure(failure, "es"), /No se pudo duplicar/);
  }
});

test("the more menu's trigger: one square button named in three languages, no native tooltip", () => {
  for (const [lang, name] of [
    ["pt-BR", "Mais ações"],
    ["en", "More actions"],
    ["es", "Más acciones"],
  ] as const) {
    for (const signedIn of [false, true]) {
      const html = render(
        createElement(ListMoreActions, {
          listId: "list-1",
          name: "Quadro",
          ownerUsername: "ana",
          signedIn,
          canDuplicate: true,
          canReport: signedIn,
          lang,
        }),
      );
      const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map(
        ([tag]) => tag,
      );
      // Closed, the menu and both dialogs draw nothing but the trigger.
      assert.equal(buttons.length, 1, html);
      const [trigger] = buttons;
      assert.match(trigger, new RegExp(`aria-label="${name}"`));
      assert.match(trigger, /data-context-action="more"/);
      assert.match(trigger, /data-list-more/);
      assert.match(trigger, /\bdata-ui\b/);
      assert.doesNotMatch(html, /\stitle=/);
      assert.doesNotMatch(html, /role="dialog"/);
    }
  }
  // A collaborator on somebody else's draft can neither copy it (the
  // database refuses that source) nor report it: no menu at all.
  assert.equal(
    render(
      createElement(ListMoreActions, {
        listId: "list-1",
        name: "Quadro",
        ownerUsername: "ana",
        signedIn: true,
        canDuplicate: false,
        canReport: false,
        lang: "pt-BR",
      }),
    ),
    "",
  );
});

test("Duplicar asks first, sends the localized name, and opens the copy's editor", async () => {
  const menu = await source("features/lists/components/list-more-actions.tsx");
  assert.match(menu, /^"use client";/);
  // The words, in three languages.
  assert.match(menu, /tri\(lang, "Duplicar", "Duplicate", "Duplicar"\)/);
  assert.match(
    menu,
    /"Duplicar esta lista\?",\s*"Duplicate this list\?",\s*"¿Duplicar esta lista\?",/,
  );
  // The request: the contract's route, the name the reader's language makes.
  assert.match(
    menu,
    /api\.post<\{ data: \{ public_id: string \} \}>\(`\/lists\/\$\{listId\}\/duplicate`, \{\s*name: listCopyName\(name, lang\),\s*\}\)/,
  );
  // Into the copy's editor, by its short id.
  assert.match(
    menu,
    /router\.push\(`\/\$\{lang\}\/lists\/\$\{data\.public_id\}\?edit=1`\)/,
  );
  // Pending: the button busy and both answers held until the page changes;
  // a failure is said in the dialog, read out.
  assert.match(menu, /aria-busy=\{pending \|\| undefined\}/);
  assert.match(menu, /<LoaderCircle className="spin"/);
  assert.match(menu, /if \(pending\) return;\s*setConfirming\(open\);/);
  assert.match(menu, /setError\(listDuplicateFailure\(failure, lang\)\);/);
  assert.match(menu, /role="alert"/);
  // Signed out, the way in to sign in and back here, as the like's.
  assert.match(
    menu,
    /href=\{`\/\$\{lang\}\/login\?next=\$\{encodeURIComponent\(pathname \|\| `\/\$\{lang\}`\)\}`\}/,
  );
  // The report: "Denunciar lista", only where the page says.
  assert.match(
    menu,
    /\{canReport && \(\s*<DropdownMenu\.Item onSelect=\{\(\) => setReporting\(true\)\}>/,
  );
  assert.match(menu, /reportTitle\(subject, lang\)/);
  // "Duplicar", and its dialog, only where the page says it can be copied.
  assert.match(menu, /\{!canDuplicate \? null : signedIn \? \(/);
  assert.match(menu, /\{signedIn && canDuplicate && \(\s*<Dialog\.Root/);
});

test("a copy credits the list it came from, and nothing is drawn without one", () => {
  for (const origin of [null, undefined])
    assert.equal(
      renderToStaticMarkup(
        createElement(ListOriginLine, { origin, lang: "pt-BR" }),
      ),
      "",
    );
  const origin = {
    public_id: "AbC123xyz0",
    name: "Tier de RPGs",
    owner: { username: "fulano", display_name: "Fulano" },
  };
  for (const [lang, words] of [
    ["pt-BR", /Baseada na lista de <span[^>]*>@fulano<\/span><\/a>/],
    ["en", /Based on <span[^>]*>@fulano<\/span>&#x27;s list<\/a>/],
    ["es", /Basada en la lista de <span[^>]*>@fulano<\/span><\/a>/],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(ListOriginLine, { origin, lang }),
    ).replace(/<!-- -->/g, "");
    assert.match(html, new RegExp(`href="/${lang}/lists/AbC123xyz0"`));
    assert.match(html, words);
    // One line that gives way rather than pushing the header sideways.
    assert.match(html, /^<div class="[^"]*\bmin-w-0\b[^"]*">/);
    assert.match(
      html,
      /<a [^>]*class="[^"]*\btruncate\b[^"]*\bmin-w-0\b|<a [^>]*class="[^"]*\bmin-w-0\b[^"]*\btruncate\b/,
    );
    // Small and dim, as the collaborators' line.
    assert.match(html, /^<div class="[^"]*\btext-12\b[^"]*\btext-dim\b/);
    assert.doesNotMatch(html, /\stitle=/);
  }
});

test("every kind of list draws the credit under its author and the more menu after its share", async () => {
  const page = await source("app/[lang]/(platform)/lists/[id]/page.tsx");
  const branches = [
    page.slice(
      page.indexOf('if (list.kind === "TIERLIST") {'),
      page.indexOf('if (list.kind === "BINGO") {'),
    ),
    page.slice(
      page.indexOf('if (list.kind === "BINGO") {'),
      page.indexOf("const items = [...(list.items"),
    ),
    page.slice(page.indexOf("const items = [...(list.items")),
  ];
  for (const branch of branches) {
    const author = branch.indexOf("<ListAuthor ");
    const credit = branch.indexOf(
      "<ListOriginLine origin={list.duplicated_from} lang={lang} />",
    );
    const collaborators = branch.indexOf("<ListCollaboratorsLine");
    assert.ok(author > 0 && author < credit && credit < collaborators);
    const share = branch.indexOf("<ShareButton");
    const more = branch.indexOf("<ListMoreActions");
    assert.ok(share > 0 && share < more);
    // Once per page view.
    assert.equal(branch.split("<ListMoreActions").length - 1, 1);
    // Somebody else's draft is not offered for copying: duplicate_game_list
    // refuses it even to a collaborator who reads it.
    assert.match(
      branch.slice(more),
      /^<ListMoreActions[^>]*canDuplicate=\{isOwner \|\| !list\.draft\}/,
    );
    // Not under a condition of its own: every reader gets the menu.
    assert.doesNotMatch(
      branch.slice(branch.lastIndexOf("\n", more), more),
      /&&|\?/,
    );
  }
  assert.equal(page.split("<ListOriginLine").length - 1, 3);
});
