import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  accountHandle,
  accountName,
  afterSwitch,
  announcesViewer,
  leaveBySigningOut,
  switchDestination,
  wayBackAccount,
} from "@/features/auth/account-switch.ts";
import { accountSwitchText } from "@/features/auth/account-switch-text.ts";
import {
  DeviceAccountsError,
  leaveDeviceAccount,
  listDeviceAccounts,
  listReadsSettled,
  refusalOf,
} from "@/features/auth/device-accounts-client.ts";
import {
  ConfirmingAccount,
  MfaChallenge,
} from "@/features/auth/components/mfa-challenge.tsx";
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

test("the sheets dim the phone drawer they open from", async () => {
  // On a phone "Mudar de conta" and "Gerenciar contas" open from the account
  // menu inside the drawer, which is a dialog of its own, and Base UI skips
  // a nested dialog's backdrop unless it is forced: the drawer's links
  // stayed bright right above the sheet, which read as part of the drawer.
  for (const name of ["switch dialog", "manage dialog"])
    assert.match(
      await drawn(name),
      /<div class="fixed inset-0 [^"]*bg-black\/55[^"]*" data-part="overlay" data-force-render="">/,
      name,
    );
  const drawer = await read("src/components/layout/mobile-sidebar.tsx");
  assert.match(
    drawer,
    /<Dialog\.Content[\s\S]*<AccountMenu[\s\S]*variant="drawer"[\s\S]*<\/Dialog\.Content>/,
  );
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

test("the code page names the account it asks the code of", async () => {
  // It named the way back ("Continuar como @a") and not the account asking,
  // so with several accounts nobody could tell whose authenticator to open.
  const ana = account("ana", { display_name: "Ana Lima", active: true });
  for (const [lang, said] of [
    ["pt-BR", "Conta: @ana"],
    ["en", "Account: @ana"],
    ["es", "Cuenta: @ana"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(ConfirmingAccount, { account: ana, lang }),
    );
    assert.equal(words(html), said, lang);
    assert.ok(!html.includes(EM_DASH), lang);
    // A long @username is cut short rather than widening the card.
    assert.match(html, /<span class="min-w-0 truncate">@ana<\/span>/);
    assert.match(html, /<span class="size-6 [^"]*flex-none [^"]*rounded-full/);
  }
  // Without a @username, the name the menu shows.
  assert.equal(
    words(
      renderToStaticMarkup(
        createElement(ConfirmingAccount, {
          account: account("x", { username: null, display_name: "Ana" }),
          lang: "pt-BR",
        }),
      ),
    ),
    "Conta: Ana",
  );
  // The pill and the placeholder it replaces are one box, so the help and
  // the code under them stay where they are when the list lands.
  // Its classes without the colours and the type, which only the pill has.
  const box = (html: string) =>
    (/^<(?:p|span) class="([^"]+)"/.exec(html)?.[1] ?? "")
      .split(" ")
      .filter(
        (name) => !/^(?:bg-|text-|font-|border-|skeleton-block$)/.test(name),
      )
      .sort();
  const pill = renderToStaticMarkup(
    createElement(ConfirmingAccount, { account: ana, lang: "pt-BR" }),
  );
  const waiting = renderToStaticMarkup(
    createElement(ConfirmingAccount, { account: undefined, lang: "pt-BR" }),
  );
  assert.match(waiting, /aria-hidden="true" data-account-placeholder="true"/);
  assert.deepEqual(box(pill), box(waiting));
  // Only a session owing its code is named, and from the first paint it holds
  // the pill's place; a sign-in still waiting for its code has no session,
  // and the list's active account is then somebody else.
  const card = (signedIn: boolean) =>
    renderToStaticMarkup(
      createElement(MfaChallenge, {
        lang: "pt-BR",
        canTrustDevice: !signedIn,
        signedIn,
      }),
    );
  assert.match(card(true), /data-account-placeholder/);
  assert.doesNotMatch(card(false), /data-account-placeholder|data-confirming/);
  const mfa = await read("src/features/auth/components/mfa-challenge.tsx");
  assert.match(
    mfa,
    /const active =\s*answer\.accounts\.find\(\(account\) => account\.active\) \?\? null;[\s\S]*?setConfirming\(active\);/,
  );
});

test("giving up the code says it signs out when a session owes it", async () => {
  // The same request either way (leave the active account, then none), but
  // after a switch, or a passkey or provider sign-in, it deletes a session
  // the browser holds: "Entrar com outra conta" read like choosing another
  // account and signed this one out. A password sign-in still waiting for
  // its code has no session, and giving up only abandons it.
  const way = {
    "pt-BR": ["Entrar com outra conta", "Sair da conta"],
    en: ["Use another account", "Sign out"],
    es: ["Usar otra cuenta", "Cerrar sesión"],
  } as const;
  const wayOut = (html: string) =>
    /lucide-log-out[^>]*>[\s\S]*?<\/svg>([^<]*)<\/button>/.exec(html)?.[1];
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const [abandon, signOut] = way[lang];
    const waiting = renderToStaticMarkup(
      createElement(MfaChallenge, {
        lang,
        canTrustDevice: true,
        signedIn: false,
      }),
    );
    const owing = renderToStaticMarkup(
      createElement(MfaChallenge, {
        lang,
        canTrustDevice: false,
        signedIn: true,
      }),
    );
    assert.equal(wayOut(waiting), abandon, lang);
    assert.equal(wayOut(owing), signOut, lang);
    assert.ok(!owing.includes(abandon), lang);
  }
  // The page knows which it is before anything loads: a session or none.
  const page = await read("src/app/[lang]/(platform)/auth/mfa/page.tsx");
  assert.match(
    page,
    /canTrustDevice=\{pending && !current\}\s+signedIn=\{current !== null\}/,
  );
});

test("a server without the accounts routes is told apart from a failure", async () => {
  // A replica still on the previous build answers with its own 404 page.
  assert.equal(refusalOf(404, null), "unavailable");
  // The route's own 404 names its refusal.
  assert.equal(refusalOf(404, { error: "unknown_account" }), "unknown_account");
  assert.equal(refusalOf(500, null), "failed");
  assert.equal(refusalOf(500, { error: "failed" }), "failed");
  // The maintenance answer's error is an object, not a refusal.
  assert.equal(
    refusalOf(503, { error: { code: "maintenance", message: "x" } }),
    "failed",
  );

  const original = globalThis.fetch;
  const refusal = (call: () => Promise<unknown>) =>
    call().then(
      () => assert.fail("the call answered"),
      (failure: unknown) => {
        assert.ok(failure instanceof DeviceAccountsError);
        return failure.refusal;
      },
    );
  try {
    globalThis.fetch = async () =>
      new Response("<!DOCTYPE html><title>404</title>", {
        status: 404,
        headers: { "content-type": "text/html" },
      });
    assert.equal(await refusal(listDeviceAccounts), "unavailable");
    assert.equal(
      await refusal(() => leaveDeviceAccount({ then: "next" })),
      "unavailable",
    );
    globalThis.fetch = async () =>
      Response.json({ error: "unknown_account" }, { status: 404 });
    assert.equal(
      await refusal(() => leaveDeviceAccount({ handle: "h", then: "next" })),
      "unknown_account",
    );
    globalThis.fetch = async () => {
      throw new TypeError("network");
    };
    assert.equal(await refusal(listDeviceAccounts), "failed");
  } finally {
    globalThis.fetch = original;
  }
});

test("a way out waits for a list read on its way, whose answer writes a device cookie", async () => {
  // Opening the menu reads the list, and the read writes the active
  // account's device cookie again: answered after "Sair", it put a cookie
  // back for the session "Sair" had just deleted.
  const original = globalThis.fetch;
  const asked: string[] = [];
  const held: (() => void)[] = [];
  try {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (url === "/api/account/accounts")
        await new Promise<void>((resolve) => held.push(resolve));
      return Response.json(
        url.endsWith("/leave")
          ? { left: null, active: null }
          : { accounts: [], active: null, pending: false, limit: 4 },
      );
    }) as typeof fetch;
    const listed = listDeviceAccounts();
    const left = leaveDeviceAccount({ then: "next" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.deepEqual(asked, ["/api/account/accounts"]);
    held.shift()!();
    await listed;
    await left;
    assert.deepEqual(asked, [
      "/api/account/accounts",
      "/api/account/accounts/leave",
    ]);

    // With nothing on its way there is nothing to wait for, and a read that
    // never answers holds a way out back only for a moment.
    const before = Date.now();
    await listReadsSettled(5_000);
    assert.ok(Date.now() - before < 1_000);
    const stuck = listDeviceAccounts();
    await listReadsSettled(50);
    assert.ok(Date.now() - before < 1_000);
    held.shift()!();
    await stuck;
  } finally {
    for (const release of held) release();
    globalThis.fetch = original;
  }
  // "Sair de todas as contas" waits the same way before its sign-out.
  const menu = await read("src/components/layout/account-menu.tsx");
  assert.match(
    menu,
    /await Promise\.all\(\[\s*browserPushEndpoint\(\),\s*listReadsSettled\(\),\s*\]\);\s*const response = await fetch\(`\/\$\{lang\}\/auth\/signout`/,
  );
});

test("'Sair' signs every account out instead only when the list proves there is no other", async () => {
  const one = { accounts: [account("a", { active: true })] };
  const two = { accounts: [account("a", { active: true }), account("b")] };
  assert.equal(leaveBySigningOut("unavailable", one), true);
  // On a replica already on this build the sign-out route takes them all.
  assert.equal(leaveBySigningOut("unavailable", two), false);
  // A list that never arrived (the first open, a failed read) proves nothing.
  assert.equal(leaveBySigningOut("unavailable", null), false);
  // A blip or a 500 is reported, never retried as something wider.
  assert.equal(leaveBySigningOut("failed", one), false);
  assert.equal(leaveBySigningOut("rate_limited", one), false);

  const switcher = await read("src/components/layout/account-switcher.tsx");
  assert.match(
    switcher,
    /leavingActive &&\s*failure instanceof DeviceAccountsError &&\s*leaveBySigningOut\(failure\.refusal, read\)\s*\)\s*\{\s*const left = await everyAccount\.signOut\(\);/,
  );
  assert.doesNotMatch(switcher, /failure\.refusal === "failed"/);
});

test("a sign-in waiting for its code does not move the other tabs", async () => {
  // The code step with nobody on it is a password sign-in in progress: the
  // other tabs keep their account until the code makes the new one active.
  assert.equal(announcesViewer("/pt-BR/auth/mfa", ""), false);
  assert.equal(announcesViewer("/en/auth/mfa/", ""), false);
  // An account switched into that owes its code is named there, and the
  // other tabs follow it to the code step.
  assert.equal(announcesViewer("/pt-BR/auth/mfa", "id-b"), true);
  // Anywhere else, signed out is news.
  assert.equal(announcesViewer("/pt-BR/login", ""), true);
  assert.equal(announcesViewer("/pt-BR", ""), true);
  assert.equal(announcesViewer("/pt-BR/auth/mfa-help", ""), true);

  const watch = await read("src/features/auth/components/account-watch.tsx");
  assert.match(
    watch,
    /if \(\s*storedViewer\(\) !== viewerHere\(\) &&\s*announcesViewer\(window\.location\.pathname, viewerHere\(\)\)\s*\)\s*window\.localStorage\.setItem\(ACCOUNT_STORAGE_KEY, viewerHere\(\)\);/,
  );
});

test("the reload question says nothing was saved only when a write was refused", async () => {
  const saved = {
    "pt-BR": /nada foi salvo/,
    en: /nothing was saved/,
    es: /no se guardó nada/,
  } as const;
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const text = accountSwitchText(lang);
    assert.match(text.staleDescription, saved[lang], lang);
    assert.doesNotMatch(text.staleMovedDescription, saved[lang], lang);
  }
  const watch = await read("src/features/auth/components/account-watch.tsx");
  // The guard against reloading twice in a row asks with its own words; a
  // refusal already on screen keeps its own.
  assert.match(
    watch,
    /if \(reloadedRecently\(\)\) \{[\s\S]*?setStale\(\(now\) => \(\{\s*open: true,\s*reason: now\.open \? now\.reason : "moved",\s*\}\)\);\s*return;/,
  );
  assert.match(
    watch,
    /const refused = \(\) => setStale\(\{ open: true, reason: "refused" \}\);/,
  );
  assert.match(
    watch,
    /\{stale\.reason === "moved"\s*\? text\.staleMovedDescription\s*: text\.staleDescription\}/,
  );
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
