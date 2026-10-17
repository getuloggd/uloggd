import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import { uiText } from "@/shared/i18n/ui-text.ts";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListViewMode } from "@/features/lists/components/list-view-mode";
import { StarRating } from "@/features/library/components/star-rating";
import { primaryGameCompany } from "@/features/games/game-company";
import { resolveViewerRelationship } from "@/features/connections/connections";

test("game captions credit the developer before the publisher", () => {
  assert.equal(
    primaryGameCompany({
      developers: ["FromSoftware"],
      publishers: ["Bandai Namco"],
    }),
    "FromSoftware",
  );
  assert.equal(
    primaryGameCompany({ developers: [], publishers: ["Nintendo"] }),
    "Nintendo",
  );
});

test("the list owner can switch between the visitor view and editor", () => {
  const view = renderToStaticMarkup(
    createElement(ListViewMode, {
      href: "/pt-BR/lists/lista-1",
      lang: "pt-BR" as const,
    }),
  );
  assert.match(view, /Visualizar/);
  assert.match(view, /Editar/);
  assert.match(view, /href="\/pt-BR\/lists\/lista-1\?edit=1"/);
  assert.match(view, /aria-current="page"/);
});

test("the quick-create plus keeps list creation available", async () => {
  const source = await readFile(
    new URL(
      "../../../../src/components/layout/quick-create-action.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /href=\{`\$\{listsHref\}\?create=1`\}/);
  // The words moved into the shared dictionary; what has to hold here is that
  // the item is still labelled rather than which file spells it.
  assert.match(source, /t\.createList/);
  assert.equal(uiText("pt-BR").createList, "Criar lista");
  assert.equal(uiText("en").createList, "Create list");
  assert.equal(uiText("es").createList, "Crear lista");
});

test("rows in your own Following tab are always marked as followed", () => {
  assert.deepEqual(
    resolveViewerRelationship({
      viewerId: "viewer",
      profileId: "viewer",
      tab: "following",
      personId: "friend",
      followed: new Set(),
      followsViewer: new Set(),
    }),
    { viewer_follows: true, follows_viewer: false },
  );
});

test("batch relationship results still apply on somebody else's graph", () => {
  assert.deepEqual(
    resolveViewerRelationship({
      viewerId: "viewer",
      profileId: "someone-else",
      tab: "followers",
      personId: "friend",
      followed: new Set(["friend"]),
      followsViewer: new Set(["friend"]),
    }),
    { viewer_follows: true, follows_viewer: true },
  );
});

test("an unrated star control renders completely empty", () => {
  const html = renderToStaticMarkup(
    createElement(StarRating, {
      value: null,
      onChange: () => undefined,
      lang: "pt-BR" as const,
    }),
  );
  assert.equal((html.match(/data-fill="empty"/g) ?? []).length, 5);
  assert.doesNotMatch(html, /data-fill="half"|data-fill="full"/);
});

test("navigation and account actions keep the requested hierarchy", async () => {
  const [navigation, mobile, account] = await Promise.all([
    readFile(
      new URL(
        "../../../../src/components/layout/platform-navigation.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../../../src/components/layout/mobile-sidebar.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../../../src/components/layout/account-menu.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.ok(
    navigation.indexOf('key: "user"') > navigation.indexOf('key: "shots"'),
  );
  assert.doesNotMatch(navigation, /key: "settings"|key: "moderation"/);
  assert.doesNotMatch(mobile, /drawer-secondary/);
  // Settings and moderation live in the account menu, not the sidebar.
  assert.match(account, /\/settings\?tab=general/);
  assert.match(account, /\/moderation`/);
});

test("showcase overlays and card list actions share the intended surfaces", async () => {
  const [styles, stars, quickActions, gameActions, listDialog, listOptions] =
    await Promise.all([
      readProjectCss(
        new URL("../../../../src/styles/globals.css", import.meta.url),
      ),
      readFile(
        new URL(
          "../../../../src/features/library/components/star-rating.tsx",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../../../../src/features/library/components/game-quick-actions.tsx",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../../../../src/features/journal/components/game-log-actions.tsx",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../../../../src/features/lists/components/add-game-to-list-dialog.tsx",
          import.meta.url,
        ),
        "utf8",
      ),
      readFile(
        new URL(
          "../../../../src/app/api/lists/options/route.ts",
          import.meta.url,
        ),
        "utf8",
      ),
    ]);

  // Every menu, the editor's included, is positioned in the popover layer,
  // above a dialog it may open from.
  const menuPrimitive = await readFile(
    new URL("../../../../src/components/ui/dropdown-menu.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    menuPrimitive,
    /<BaseMenu\.Positioner\s+className="z-\(--layer-popover\)"/,
  );
  assert.match(styles, /\.md-center \.md-dark-only/);
  assert.doesNotMatch(stars, /onFocus=\{\(\) => setPreview/);
  assert.match(quickActions, /<AddGameToListDialog/);
  assert.match(gameActions, /<AddGameToListDialog/);
  assert.match(quickActions, /side = "right"/);
  assert.match(listDialog, /\/api\/lists\/options\?gameId=\$\{game\.id\}/);
  assert.doesNotMatch(listDialog, /supabase\.auth\.getUser/);
  // The dialog it opens is on the skin, whose backdrop and popup sit in the
  // dialog layer, under the menus above.
  assert.match(
    listDialog,
    /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
  );
  // A list that already holds the game is marked as such, and pressing it
  // takes the game out: each row is a toggle now, saved at once, not a
  // radio choice where a member list could only be shown disabled.
  assert.match(listDialog, /data-member=\{list\.containsGame/);
  assert.match(listDialog, /aria-pressed=\{list\.containsGame\}/);
  assert.match(
    listDialog,
    /api\.delete<[^>]*>\(\s*`\/lists\/\$\{list\.id\}\/items\/\$\{list\.itemId\}`/,
  );
  assert.match(listOptions, /getAuthUser\(\)/);
  assert.match(listOptions, /readOwnerListOptions/);
  const listReader = await readFile(
    new URL(
      "../../../../src/features/lists/server/list-options.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(listReader, /ownedDatabase/);
  assert.match(listReader, /exists.*game_list_items/s);
  // A tier list keeps its games on its board, so the picker never offers
  // one: a row written there was invisible and marked the game "already in
  // it" for good.
  assert.match(listReader, /l\.kind <> 'TIERLIST'/);
  // The order, not the numbers. What this dialog needs is a backdrop above
  // the page and a panel above the backdrop; pinning 1100 made the test fail
  // when the ladder was renumbered to put popovers above dialogs, which is a
  // change it has no opinion about.
  const layer = (name: string) => {
    const found = new RegExp(`--layer-${name}:\\s*(\\d+)`).exec(styles);
    assert.ok(found, `--layer-${name} is declared`);
    return Number(found[1]);
  };
  assert.ok(layer("dialog-backdrop") > layer("toast"));
  assert.ok(layer("dialog") > layer("dialog-backdrop"));
  // A select or a menu opened inside a dialog has to sit above it, or it
  // opens behind the thing that opened it.
  assert.ok(layer("popover") > layer("dialog"));
  assert.ok(layer("tooltip") > layer("popover"));
});

test("missing minerals use one neutral silhouette in light and dark themes", async () => {
  const styles = await readFile(
    new URL(
      "../../../../src/features/profile/styles/profile.css",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    styles,
    /\.mineral-wallet li\[data-empty\] img \{[\s\S]*?opacity: 0\.72;[\s\S]*?filter: brightness\(0\) invert\(72%\);/,
  );
  assert.match(
    styles,
    /:root\[data-theme="light"\] \.mineral-wallet li\[data-empty\] img \{[\s\S]*?opacity: 0\.44;[\s\S]*?filter: brightness\(0\);/,
  );
  assert.doesNotMatch(styles, /grayscale\(1\) brightness\(1\.9\)/);
  // The wallet page draws the same silhouette in utilities.
  const wallet = await readFile(
    new URL(
      "../../../../src/features/wallet/components/wallet-workspace.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(
    wallet,
    /opacity-72 brightness-0 invert-72 \[\[data-theme=light\]_&\]:opacity-44 \[\[data-theme=light\]_&\]:invert-0/,
  );
  assert.doesNotMatch(wallet, /grayscale/);
});
