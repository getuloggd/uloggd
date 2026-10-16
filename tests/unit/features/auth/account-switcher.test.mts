import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  accountHandle,
  accountName,
  afterSwitch,
  switchDestination,
  wayBackAccount,
} from "@/features/auth/account-switch.ts";
import { accountSwitchText } from "@/features/auth/account-switch-text.ts";
import { ApiError, api } from "@/shared/api/api-client.ts";
import { ACCOUNT_STALE_EVENT } from "@/shared/api/account-change.ts";
import type { DeviceAccount } from "@/features/auth/device-accounts.ts";

/**
 * "Mudar de conta" as the person meets it: where a switch lands, the way
 * back, the words in three languages, the menus and dialogs as they draw
 * (through the probe, which opens up their portals), and the page-wide
 * reload question when a stale tab's write is refused. The server's side
 * (tokens, the second factor again, the stale-tab refusal) is in
 * `tests/unit/integrations/better-auth/device-accounts.test.mts`,
 * `tests/unit/server/auth/device-accounts-routes.test.mts` and
 * `tests/unit/server/api/account-scope.test.mts`.
 */

const EM_DASH = String.fromCharCode(0x2014);
const read = (file: string) => readFile(file, "utf8");

const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/features/auth/fixtures/account-switcher-probe.mts",
);
let probed: Promise<Record<string, string>>;
function drawn(name: string) {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "https://uloggd.com",
      },
      timeout: 90_000,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed.then((markup) => {
    assert.ok(markup[name], `the probe did not draw ${name}`);
    return markup[name];
  });
}

/** The words a reader hears: tags dropped, and what is hidden from it. */
const words = (html: string) =>
  html
    .replace(/<span[^>]*aria-hidden="true"[^>]*>[^<]*<\/span>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function account(
  handle: string,
  extra: Partial<DeviceAccount> = {},
): DeviceAccount {
  return {
    handle,
    id: `id-${handle}`,
    username: handle,
    display_name: null,
    avatar_url: null,
    verified: false,
    suspended: false,
    active: false,
    second_factor: false,
    ...extra,
  };
}

test("a switch lands on the same page, or the section's root for a page only its owner has", () => {
  assert.equal(
    switchDestination("/pt-BR/game/hades", "?review=1"),
    "/pt-BR/game/hades?review=1",
  );
  assert.equal(switchDestination("/en/settings", ""), "/en/settings");
  // An application belongs to the account that made it.
  for (const page of [
    "/pt-BR/developers/applications/6a3f2c1e",
    "/pt-BR/developers/applications/6a3f2c1e/keys",
    "/pt-BR/developers/applications/6a3f2c1e/arcade/test/r1",
  ])
    assert.equal(
      switchDestination(page, "?tab=1"),
      "/pt-BR/developers/applications",
      page,
    );
  // The list of applications is everybody's own.
  assert.equal(
    switchDestination("/es/developers/applications", ""),
    "/es/developers/applications",
  );
  assert.equal(
    switchDestination("/pt-BR/moderation/arcade/play/r1", ""),
    "/pt-BR/moderation",
  );
});

test("an account owing its second factor goes through the code first", () => {
  assert.equal(
    afterSwitch("pt-BR", "/pt-BR/settings", false),
    "/pt-BR/settings",
  );
  assert.equal(
    afterSwitch("pt-BR", "/pt-BR/game/hades?review=1", true),
    "/pt-BR/auth/mfa?next=%2Fpt-BR%2Fgame%2Fhades%3Freview%3D1",
  );
});

test("the way back is the account remembered, else another one, never the active one", () => {
  const owing = account("b", { active: true });
  const previous = account("a");
  const other = account("c");
  assert.equal(wayBackAccount([owing, other, previous], "a"), previous);
  assert.equal(wayBackAccount([owing, other, previous], "gone"), other);
  // Remembered, but it is the one owing its code now.
  assert.equal(wayBackAccount([owing, other], "b"), other);
  assert.equal(wayBackAccount([owing], "a"), null);
  assert.equal(wayBackAccount([], null), null);
});

test("an account reads as its display name and @username, with no email anywhere", async () => {
  assert.equal(accountName(account("ana", { display_name: "Ana" })), "Ana");
  assert.equal(accountName(account("ana")), "@ana");
  assert.equal(accountHandle(account("ana")), "@ana");
  assert.equal(accountHandle({ username: null }), null);
  // The answer's shape has no email field (its comments say so), so
  // nothing in the switcher can print one.
  const shape = (await read("src/features/auth/device-accounts.ts")).replace(
    /\/\*\*[\s\S]*?\*\//g,
    "",
  );
  assert.doesNotMatch(shape, /email/);
});

test("the switcher's words exist in Portuguese, English and Spanish", () => {
  const pt = accountSwitchText("pt-BR");
  const en = accountSwitchText("en");
  const es = accountSwitchText("es");
  assert.deepEqual(
    [pt.switchAccount, en.switchAccount, es.switchAccount],
    ["Mudar de conta", "Switch account", "Cambiar de cuenta"],
  );
  assert.deepEqual(
    [pt.addAccount, en.addAccount, es.addAccount],
    ["Adicionar conta", "Add account", "Añadir cuenta"],
  );
  assert.deepEqual(
    [pt.manageAccounts, en.manageAccounts, es.manageAccounts],
    ["Gerenciar contas", "Manage accounts", "Administrar cuentas"],
  );
  assert.deepEqual(
    [pt.signOutAll, en.signOutAll, es.signOutAll],
    [
      "Sair de todas as contas",
      "Sign out of all accounts",
      "Cerrar sesión en todas las cuentas",
    ],
  );
  assert.equal(pt.addAccountTitle, "Adicionar uma conta");
  assert.equal(pt.suspended, "Suspensa");
  assert.match(pt.full, /já tem 4 contas/);
  for (const [lang, text] of Object.entries({ pt, en, es }))
    for (const [key, value] of Object.entries(text)) {
      const shown = typeof value === "function" ? value("@ana") : value;
      assert.ok(shown.length > 0, `${lang}.${key}`);
      assert.ok(!shown.includes(EM_DASH), `${lang}.${key}`);
    }
  // Each language has its own words, not another's copied.
  for (const key of Object.keys(pt) as (keyof typeof pt)[]) {
    if (typeof pt[key] === "function") continue;
    if (key === "suspended" || key === "signOut") continue;
    assert.notEqual(pt[key], en[key], key);
  }
});

test("the submenu lists the accounts, the active one checked, a suspended one marked", async () => {
  const html = await drawn("submenu pt-BR");
  assert.match(html, /data-account-switch="true" data-part="subtrigger"/);
  assert.match(
    words(html),
    /^Mudar de conta Ana Lima @ana conta atual @bia Suspensa Adicionar conta Gerenciar contas$/,
  );
  // The active row: marked for a reader and checked for the eye.
  const rows = html.split('data-part="item"');
  assert.match(
    html,
    /aria-current="true" data-part="item">[\s\S]*?lucide-check[\s\S]*?<\/div>/,
  );
  assert.equal((html.match(/lucide-check/g) ?? []).length, 1);
  assert.ok(rows.length >= 4);
  // An avatar is a square whatever the photo: its size is in the CSS.
  assert.match(
    html,
    /<img[^>]*class="size-8 flex-none rounded-full[^"]*object-cover"/,
  );
  // "Adicionar conta" comes back to this page, through the add mode.
  assert.match(
    html,
    /<a data-part="item" href="\/pt-BR\/login\?add=1&amp;next=%2Fpt-BR%2Fsettings">/,
  );
  assert.ok(!html.includes(EM_DASH));
  assert.match(
    words(await drawn("submenu en")),
    /^Switch account .* Suspended Add account Manage accounts$/,
  );
  assert.match(
    words(await drawn("submenu es")),
    /^Cambiar de cuenta .* Suspendida Añadir cuenta Administrar cuentas$/,
  );
});

test("at four accounts 'Adicionar conta' cannot be pressed and says why", async () => {
  const html = await drawn("submenu full");
  assert.match(
    html,
    /data-part="item" data-disabled="">[\s\S]*?Adicionar conta<small[^>]*>Limite de 4 contas neste navegador<\/small>/,
  );
  assert.doesNotMatch(html, /login\?add=1/);
});

test("the list waits in rows of its shape, and a failed read offers another try", async () => {
  const loading = await drawn("submenu loading");
  assert.equal((loading.match(/skeleton-block size-8/g) ?? []).length, 2);
  assert.match(loading, /<div aria-hidden="true">/);
  const failed = await drawn("submenu failed");
  assert.match(
    words(failed),
    /Tentar de novo Não foi possível carregar as contas\./,
  );
});

test("on a phone the entry opens a sheet instead of a nested menu", async () => {
  const html = await drawn("phone entry");
  assert.doesNotMatch(html, /data-part="subtrigger"|data-part="submenu"/);
  assert.match(html, /role="menuitem" data-part="item">[\s\S]*Mudar de conta/);
});

test("'Sair de todas as contas' sits beside 'Sair' only with more than one account", async () => {
  assert.equal(words(await drawn("sign out one")), "Sair da conta");
  assert.equal(
    words(await drawn("sign out two pt-BR")),
    "Sair da conta Sair de todas as contas",
  );
  assert.equal(
    words(await drawn("sign out two en")),
    "Sign out Sign out of all accounts",
  );
  assert.equal(
    words(await drawn("sign out two es")),
    "Cerrar sesión Cerrar sesión en todas las cuentas",
  );
});

test("'Gerenciar contas' has a 'Sair' for each account and one for all of them", async () => {
  const html = await drawn("manage dialog");
  assert.match(html, /data-accounts-dialog="manage"/);
  assert.match(html, /data-part="title">Gerenciar contas</);
  assert.match(html, /aria-label="Sair de Ana Lima"/);
  assert.match(html, /aria-label="Sair de @bia"/);
  assert.match(html, /Adicionar conta<\/a>/);
  assert.match(
    html,
    /border-danger\/40[^"]*"[^>]*>[\s\S]*?Sair de todas as contas<\/button>/,
  );
  // The account in use has the accent edge, like "esta sessão" in settings.
  assert.match(
    html,
    /rounded-9 border bg-raised px-3\.5 py-2\.5 border-brand\/35"/,
  );
  const full = await drawn("manage dialog full");
  assert.match(full, /Limite de 4 contas neste navegador/);
  assert.match(
    full,
    /<button type="button" class="[^"]*" disabled="" data-ui="true">[\s\S]*?Adicionar conta<\/button>/,
  );
});

test("the sheet switches on a tap and leads to 'Gerenciar contas'", async () => {
  const html = await drawn("switch dialog");
  assert.match(html, /data-accounts-dialog="switch"/);
  assert.match(html, /data-part="title">Mudar de conta</);
  assert.match(
    html,
    /<button type="button" class="[^"]*border-brand\/35"[^>]*aria-current="true"/,
  );
  assert.match(words(html), /Gerenciar contas Adicionar conta$/);
});

test("'Continuar como @a' offers each account the browser holds, with no password", async () => {
  const html = await drawn("continue as");
  assert.equal((html.match(/data-continue-as="true"/g) ?? []).length, 2);
  assert.match(
    words(html),
    /^Continuar como @ana Ana Lima Continuar como @bia Suspensa$/,
  );
  assert.doesNotMatch(html, /type="password"/);
});

test("the menus use the switcher, and the sidebar's menu stays inside the sidebar", async () => {
  const menu = await read("src/components/layout/account-menu.tsx");
  // As wide as the row it opens from: a fixed 232px ran 12px past the edge.
  assert.match(menu, /className="isolate w-\(--anchor-width\) min-w-52"/);
  assert.doesNotMatch(menu, /w-58/);
  assert.match(menu, /nested=\{variant === "sidebar"\}/);
  assert.match(menu, /if \(open\) switcher\.opened\(\);/);
  for (const part of [
    "<SwitchAccountEntry",
    "<SignOutEntries",
    "<AccountsDialog",
  ])
    assert.ok(menu.includes(part), part);
  const portal = await read(
    "src/features/developers/components/portal/portal-account-menu.tsx",
  );
  for (const part of [
    "<SwitchAccountEntry",
    "<SignOutEntries",
    "<AccountsDialog",
  ])
    assert.ok(portal.includes(part), part);
  assert.match(portal, /nested=\{roomy\}/);

  const switcher = await read("src/components/layout/account-switcher.tsx");
  // "Sair" leaves the account the page shows, then the next one, and takes
  // this browser's notifications for it along.
  assert.match(
    switcher,
    /leaveDeviceAccount\(\{[\s\S]*?then: "next",\s*viewer: pageViewer\(\),\s*forgetPush: true,\s*\}\)/,
  );
  // A switch is a full load, so every provider starts over as the new
  // account and the page names the new viewer.
  assert.match(switcher, /window\.location\.replace\(\s*afterSwitch\(/);
  // Nothing here signs every account out on its own: that is the menu's
  // `useSignOut`, handed in.
  assert.doesNotMatch(switcher, /authClient|\/auth\/signout/);
});

test("the login page opens for a signed-in visitor only to add an account", async () => {
  const page = await read("src/app/[lang]/(platform)/login/page.tsx");
  assert.match(
    page,
    /const adding = isAddAccountRequest\(query\) && mayAddDeviceAccount\(cookie\);\s*if \(user && !adding\)/,
  );
  assert.match(page, /addAccount=\{Boolean\(user\)\}/);
  const panel = await read("src/features/auth/components/login-panel.tsx");
  // The browser's "usado por último" belongs to the account already here.
  assert.match(
    panel,
    /const lastMethod = addAccount \? null : rememberedMethod;/,
  );
  assert.match(panel, /\? switchText\.addAccountTitle/);
  assert.match(panel, /case DEVICE_ACCOUNTS_FULL:\s*return switchText\.full;/);
  assert.match(panel, /failure === DEVICE_ACCOUNTS_FULL\.toLowerCase\(\)/);
  assert.doesNotMatch(panel, /Voltar/);
});

test("the code page offers the way back to the previous account", async () => {
  const mfa = await read("src/features/auth/components/mfa-challenge.tsx");
  assert.match(mfa, /switchDeviceAccount\(wayBack\.handle\)/);
  assert.match(mfa, /switchText\.continueAs\(/);
  // Giving the account up stays what it was.
  assert.match(mfa, /leaveDeviceAccount\(\{ then: "none" \}\)/);
});

test("a refused write from a stale tab asks the page for a reload", async () => {
  const fired: string[] = [];
  const target = new EventTarget();
  target.addEventListener(ACCOUNT_STALE_EVENT, (event) =>
    fired.push(event.type),
  );
  const original = globalThis.fetch;
  (globalThis as { window?: unknown }).window = target;
  try {
    globalThis.fetch = async () =>
      Response.json(
        {
          error: { code: "conflict", message: "x", reason: "account_changed" },
        },
        { status: 409 },
      );
    await assert.rejects(api.post("/x", { a: 1 }), ApiError);
    assert.deepEqual(fired, [ACCOUNT_STALE_EVENT]);
    // Another conflict is the caller's own business.
    globalThis.fetch = async () =>
      Response.json(
        { error: { code: "conflict", message: "x" } },
        { status: 409 },
      );
    await assert.rejects(api.post("/x", { a: 1 }), ApiError);
    assert.equal(fired.length, 1);
  } finally {
    globalThis.fetch = original;
    delete (globalThis as { window?: unknown }).window;
  }
  const layout = await read("src/app/[lang]/layout.tsx");
  assert.match(layout, /<AccountWatch lang=\{lang\} \/>/);
});

test("push settings explain a browser whose notifications go to another account", async () => {
  const push = await read("src/features/settings/components/push-settings.tsx");
  assert.match(
    push,
    /failure\.status === 409 &&\s*!isAccountChanged\(failure\)/,
  );
  assert.match(
    push,
    /Outra conta neste navegador recebe as notificações aqui\./,
  );
  assert.match(
    push,
    /Another account in this browser receives notifications here\./,
  );
  assert.match(
    push,
    /Otra cuenta en este navegador recibe las notificaciones aquí\./,
  );
});

test("an unsent review is kept per account", async () => {
  const form = await read(
    "src/features/reviews/components/review-studio-form.tsx",
  );
  assert.match(
    form,
    /export function reviewDraftKey\(profileId: string, gameId: number\) \{\s*return `uloggd:review-draft:\$\{profileId\}:\$\{gameId\}`;/,
  );
  // The text kept under the old key is moved, once, not lost.
  assert.match(
    form,
    /kept = localStorage\.getItem\(legacyDraftKey\);\s*localStorage\.removeItem\(legacyDraftKey\);\s*if \(kept !== null\) localStorage\.setItem\(draftKey, kept\);/,
  );
  const actions = await read(
    "src/features/journal/components/game-log-actions.tsx",
  );
  assert.match(actions, /draftKey=\{reviewDraftKey\(viewerId, game\.id\)\}/);
  assert.doesNotMatch(actions, /`uloggd:review-draft:\$\{game\.id\}`/);
  const page = await read("src/app/[lang]/(platform)/game/[slug]/page.tsx");
  assert.match(page, /viewerId=\{user\.id\}/);
});
