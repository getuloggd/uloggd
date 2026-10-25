import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  cleanSecondFactorInput,
  parseSecondFactorCode,
} from "@/features/settings/second-factor-code";
import {
  SETTINGS_CARD_IDS,
  matchesSettingsSearch,
  settingsSearchItems,
} from "@/features/settings/settings-search-index";
import { SETTINGS_TABS } from "@/features/settings/settings-tabs";
import { SettingsSkeleton } from "@/features/settings/components/settings-skeleton";
import { TwoFactorSettings } from "@/features/settings/components/two-factor-settings";
import { DeleteAccount } from "@/features/settings/components/delete-account";
import { passwordProblem } from "@/features/settings/components/password-settings";
import { orderSessions } from "@/features/settings/components/session-settings";
import { enabledHere } from "@/features/settings/components/push-settings";
import { passkeyName } from "@/features/settings/components/passkey-settings";
import { dialogPopupClass } from "@/components/ui/dialog-skin";
import { settingsIconButtonClass } from "@/features/settings/components/settings-parts";
import { settingsChoiceGridClass } from "@/features/settings/components/settings-card";

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");
const component = (name: string) =>
  read(`src/features/settings/components/${name}.tsx`);

/**
 * Turning two-factor off and making new recovery codes took only the six
 * digits, so somebody who lost the phone, the case recovery codes exist for,
 * could do neither.
 */
test("a second-factor field takes the app's digits or a recovery code", () => {
  assert.deepEqual(parseSecondFactorCode("123456"), {
    kind: "totp",
    code: "123456",
  });
  assert.deepEqual(parseSecondFactorCode("AbC12-x9Yz0"), {
    kind: "backup",
    code: "AbC12-x9Yz0",
  });
  // Pasted without the dash or with spaces, and with its case kept: the
  // stored codes compare exactly.
  assert.deepEqual(parseSecondFactorCode("AbC12x9Yz0"), {
    kind: "backup",
    code: "AbC12-x9Yz0",
  });
  assert.equal(cleanSecondFactorInput(" 123 456 "), "123456");
  assert.equal(parseSecondFactorCode("12345"), null);
  assert.equal(parseSecondFactorCode("abc-def"), null);
});

test("the two-factor card says nothing about the state before it knows it", () => {
  // It used to read OFF and offer "add authenticator" while still asking,
  // and after a failed read, to accounts that had two-factor on.
  const html = renderToStaticMarkup(
    createElement(TwoFactorSettings, { lang: "pt-BR", hasPassword: true }),
  );
  assert.doesNotMatch(html, /Desativada/);
  assert.doesNotMatch(html, /Adicionar autenticador/);
  assert.doesNotMatch(html, /Proteção ativa/);
  assert.match(html, /role="status"/);
  assert.match(html, /id="security-two-factor-title"/);
});

test("removing a factor and new recovery codes both check the recovery form", async () => {
  const source = await component("two-factor-settings");
  assert.match(source, /verifyBackupCode\(\{ code: code\.code \}\)/);
  // One field asks for either: the app's six digits in the one-time code
  // cells, or a recovery code behind the switch under them.
  assert.match(source, /const codeField = \(\s*<SecondFactorCodeField/);
  const field = await component("presence-proof");
  const shared = field.slice(
    field.indexOf("export function SecondFactorCodeField"),
    field.indexOf("function SecondFactorStep"),
  );
  assert.match(shared, /<OtpInput/);
  assert.match(shared, /formatRecoveryCode\(event\.target\.value\)/);
  for (const words of [
    "Usar um código de recuperação",
    "Use a recovery code",
    "Usar un código de recuperación",
  ])
    assert.ok(shared.includes(words), words);
  // The recovery dialog is not painted as destructive, and closing a code
  // dialog clears what was typed.
  const recovery = source.slice(
    source.indexOf('open={confirming === "recovery"}'),
    source.indexOf('open={confirming === "remove"}'),
  );
  assert.doesNotMatch(recovery, /tone: "danger"/);
  assert.match(source, /function openConfirm[\s\S]{0,200}setConfirmCode\(""\)/);
  // Codes can be kept as a file, and copying says whether it worked.
  assert.match(source, /link\.download = tri\(/);
  assert.match(source, /setCopy\("failed"\)/);
});

test("the shared dialog skin is a sheet with the safe area on phones", () => {
  const popup = dialogPopupClass({ size: "sm", tone: "danger" });
  assert.match(popup, /bottom-0/);
  assert.match(popup, /pb-\[max\(20px,env\(safe-area-inset-bottom\)\)\]/);
  assert.match(popup, /sm:top-1\/2/);
  assert.match(popup, /border-danger\/30/);
});

test("the delete confirmation sends what the button checked", async () => {
  const source = await component("delete-account");
  // Trimmed for the check and for the request alike.
  assert.match(source, /confirmation: deletionConfirmation\(confirmation\)/);
  assert.match(source, /Escribe exactamente \$\{expected\} para confirmar\./);
  const html = renderToStaticMarkup(
    createElement(DeleteAccount, { username: "ana", lang: "es" }),
  );
  assert.match(html, /Eliminar cuenta/);
  assert.match(html, /id="delete-account-title"/);
});

test("password problems are told apart, and a first password is not told to check one", async () => {
  assert.equal(passwordProblem("short1", "short1"), "weak");
  assert.equal(passwordProblem("longenough1", "longenough2"), "mismatch");
  assert.equal(passwordProblem("longenough1", "longenough1"), null);
  const source = await component("password-settings");
  assert.match(source, /Não foi possível criar a senha agora/);
  assert.match(source, /revokeOtherSessions: signOutOthers/);
  assert.match(source, /aria-pressed=\{shown\}/);
});

test("forms leave validation to the site's own messages", async () => {
  for (const name of ["email-settings", "password-settings"]) {
    const source = await component(name);
    assert.match(source, /noValidate/, `${name} still uses browser bubbles`);
    assert.doesNotMatch(source, /\brequired\b/);
    assert.doesNotMatch(source, /minLength=/);
  }
});

test("interface text is in the reader's language, with no glued prepositions", async () => {
  const email = await component("email-settings");
  assert.match(email, /"you@example\.com"/);
  assert.match(email, /"tu@ejemplo\.com"/);
  const username = await component("username-settings");
  assert.match(username, /"your_username"/);
  assert.doesNotMatch(username, /alterar novamente em \$\{/);
  assert.doesNotMatch(username, /again on \$\{nextChangeLabel/);
  const passkeys = await component("passkey-settings");
  assert.doesNotMatch(passkeys, /"Criada em"/);
  assert.doesNotMatch(passkeys, /"Creada el"/);
  assert.match(passkeys, /"Chaves de acesso", "Passkeys", "Llaves de acceso"/);
  const install = await component("install-settings");
  assert.match(install, /"Añadir a pantalla de inicio"/);
  assert.doesNotMatch(install, /barra de endereço/);
  const push = await component("push-settings");
  assert.doesNotMatch(push, /escolhido em Notificações/);
  const methods = await component("login-methods");
  assert.match(methods, /tri\(lang, "E-mail", "Email", "Correo"\)/);
});

/**
 * "Como você entra" drew Google as a grey "G" from Simple Icons while the
 * login page drew the four-colour mark, and the login's Discord and Twitch
 * were glyphs drawn nowhere else. One module holds the marks now, and the
 * monochrome copies are gone, so the two pages cannot drift apart again.
 */
test("the sign-in methods card draws the login page's marks", async () => {
  const shared = /from "@\/components\/shared\/provider-icons"/;
  const methods = await component("login-methods");
  assert.match(methods, shared);
  assert.match(methods, /Icon: GoogleIcon/);
  assert.doesNotMatch(methods, /react-icons/);
  assert.match(
    await read("src/features/auth/components/login-panel.tsx"),
    shared,
  );
  // The dot between the address and the date is drawn in the gap, not
  // written after the address, where a wrap left it opening the next line.
  assert.doesNotMatch(methods, /\$\{identity\.email\} · /);
  // The mark lines up with the provider's name, not with the middle of a
  // row a long address wrapped to three lines on a phone: the row starts
  // from the top, and the mark's box is as tall as the name's line.
  assert.match(
    methods,
    /className=\{cn\(settingsRowClass, "items-start justify-start"\)\}/,
  );
  assert.match(
    methods,
    /className=\{cn\(\s*"flex h-5 flex-none items-center",\s*known\?\.tint \?\? "text-dim",\s*\)\}\s*>\s*<Icon size=\{16\} \/>/,
  );
  assert.match(
    methods,
    /<span className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">\s*<strong/,
  );

  const root = new URL("../../../../src/", import.meta.url);
  const offenders: string[] = [];
  for (const name of await readdir(root, { recursive: true })) {
    if (!/\.(ts|tsx|mts)$/.test(name)) continue;
    const source = await readFile(
      new URL(name.replaceAll("\\", "/"), root),
      "utf8",
    );
    if (/\bSi(Google|Discord|Twitch|Steam)\b/.test(source))
      offenders.push(name);
  }
  assert.deepEqual(
    offenders,
    [],
    "these draw a provider's mark from react-icons instead of provider-icons",
  );
});

test("the username dialog announces its result and offers a retry", async () => {
  const source = await component("username-settings");
  assert.match(source, /aria-describedby="username-change-hint"/);
  assert.match(source, /id="username-change-hint"\s+aria-live="polite"/);
  assert.match(source, /role="alert"/);
  assert.match(source, /setAvailability\("failed"\)/);
});

test("this session leads the list, and the others go in one action", async () => {
  const ordered = orderSessions([{ id: "a" }, { id: "b" }, { id: "c" }], "c");
  assert.deepEqual(
    ordered.map(({ id }) => id),
    ["c", "a", "b"],
  );
  const source = await component("session-settings");
  assert.match(source, /authClient\.revokeOtherSessions\(\)/);
});

test("push is on for this device only if the server lists it", () => {
  const devices = [{ endpoint: "https://push/one" }];
  assert.equal(enabledHere(devices, "https://push/one"), true);
  // The browser still holds a subscription the server does not have.
  assert.equal(enabledHere(devices, "https://push/two"), false);
  assert.equal(enabledHere([], null), false);
});

test("a new passkey is named after the browser that made it", () => {
  assert.equal(
    passkeyName(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    ),
    "Chrome · Windows",
  );
  assert.equal(passkeyName("curl/8"), null);
});

test("every touch target in these cards is at least 40px", async () => {
  for (const name of [
    "passkey-settings",
    "push-settings",
    "session-settings",
    "two-factor-settings",
    "username-settings",
  ]) {
    const source = await component(name);
    assert.doesNotMatch(
      source,
      /size-(6|7|8|9)\b/,
      `${name} has a small icon button`,
    );
    // The username dialog's "Tentar de novo" was 32px tall.
    assert.doesNotMatch(
      source,
      /min-h-(6|7|8|9)\b/,
      `${name} has a short button`,
    );
  }
  // The icon button these cards share, now the site's (`iconButtonClass`):
  // 40px, 44px under a finger, in every tone.
  for (const tone of ["neutral", "danger"] as const) {
    const icon = settingsIconButtonClass({ tone }).split(/\s+/);
    for (const size of ["size-10", "pointer-coarse:size-11"])
      assert.ok(icon.includes(size), `the ${tone} icon button lacks ${size}`);
  }
});

test("the search reaches every tab, in any locale's words", () => {
  const items = settingsSearchItems("pt-BR");
  for (const tab of SETTINGS_TABS)
    assert.ok(
      items.some((item) => item.tab === tab),
      `nothing in the search opens ${tab}`,
    );
  const ids = SETTINGS_CARD_IDS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length, "two cards share an address");
  const find = (query: string) =>
    items
      .filter((item) => matchesSettingsSearch(item, query))
      .map(({ id }) => id);
  assert.ok(find("seguranca").length > 0);
  assert.ok(find("password").includes("security-password-title"));
  assert.ok(find("2fa").includes("security-two-factor-title"));
  assert.ok(find("bloqueados").includes("privacy-blocked-title"));
  assert.deepEqual(find(""), []);
});

test("the cards these tabs draw carry the address the search links to", async () => {
  const owned: Record<string, string> = {
    "general-username-title": "username-settings",
    "general-login-methods-title": "login-methods",
    "general-birth-date-title": "account-settings",
    "general-infractions-title": "account-settings",
    "security-overview-title": "security-overview",
    "security-email-title": "email-settings",
    "security-password-title": "password-settings",
    "security-two-factor-title": "two-factor-settings",
    "security-passkeys-title": "passkey-settings",
    "security-sessions-title": "session-settings",
    "install-title": "install-settings",
    "push-title": "push-settings",
    "delete-account-title": "delete-account",
  };
  for (const [id, file] of Object.entries(owned)) {
    assert.ok(
      SETTINGS_CARD_IDS.some((card) => card.id === id),
      `${id} is not in the search`,
    );
    assert.match(
      await component(file),
      new RegExp(`"${id}"`),
      `${file} lost ${id}`,
    );
  }
});

test("the skeleton draws the tab that was asked for", () => {
  const general = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "general" }),
  );
  // One slot per tab in the real tab's box, not a row of pills.
  assert.equal(general.match(/min-h-10\.5/g)?.length, SETTINGS_TABS.length);
  assert.doesNotMatch(general, /rounded-7/);
  assert.match(general, /md:grid-cols-2/);
  const security = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "security" }),
  );
  assert.match(security, /lg:grid-cols-5/);
  assert.doesNotMatch(general, /lg:grid-cols-5/);
});

test("the Profile tab's layout card is the card every other tab draws", async () => {
  // It was its own box (11px corners, a 14px title) above the profile form.
  const panel = await component("profile-settings-panel");
  assert.match(panel, /<SettingsCard\s+id="profile-layout-title"/);
  const profile = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "profile" }),
  );
  assert.doesNotMatch(profile, /rounded-11/);
});

test("every card on the Profile tab is the card every other tab draws", async () => {
  // Informações públicas, Avatar do perfil, Banner do perfil and Vitrine
  // kept a box of their own (11px corners, a 16px title, no icon tile)
  // beside the layout card's SettingsCard.
  const panel = await component("profile-settings-panel");
  for (const id of [
    "profile-layout-title",
    "profile-details-title",
    "profile-avatar-title",
    "profile-banner-title",
    "profile-showcase-title",
  ])
    assert.match(panel, new RegExp(`<SettingsCard\\s+id="${id}"`), id);
  // Nor a hook for the stylesheet: the Vitrine's editor takes the card's
  // 8px corners from its own `frameClassName`.
  assert.doesNotMatch(
    panel,
    /<section\b|profile-image-setting|profile-drawer-setting/,
  );
  assert.match(panel, /<FullEditor\b[\s\S]{0,700}?frameClassName="rounded-8"/);
  // A picture's failure and its result are every card's lines.
  assert.match(panel, /<p className=\{settingsErrorClass\} role="alert">/);
  assert.match(
    panel,
    /<SettingsResult>\{notice\?\.kind === kind && notice\.text\}/,
  );
  // On a phone the details card lets the save row stick to the screen's
  // foot; a clipping card would hold it in place.
  assert.match(
    panel,
    /id="profile-details-title"[\s\S]{0,700}?className="max-sm:overflow-visible"/,
  );
  // The frames and headers they wore are gone from the sheet: it is
  // unlayered, so any one left would beat the card's utilities.
  const css = (await read("src/features/profile/styles/profile.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.doesNotMatch(
    css,
    /\.profile-image-setting|\.profile-banner-preview|\.profile-image-error|\.profile-details-form (?:\{|header|h2)|\.profile-drawer-setting/,
  );
  // The skeleton waits in the same five cards.
  const profile = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "profile" }),
  );
  assert.equal(profile.match(/rounded-12 border border-edge/g)?.length, 5);
  assert.match(profile, /skeleton-block h-84 w-full rounded-8/);
});

test("signing in comes back to the tab that was asked for", async () => {
  // The page builds the return address with the tab, but a signed-out
  // request never reaches it: the proxy sends it to the login first, and it
  // used to keep the path alone, so ?tab=security came back as the first tab.
  const proxy = await read("src/proxy.ts");
  const loginRedirects = [
    ...proxy.matchAll(
      /new URL\(`\/\$\{lang\}\/login`, request\.url\);[\s\S]*?url\.searchParams\.set\("next", ([^)]+)\);/g,
    ),
  ];
  assert.ok(loginRedirects.length >= 2);
  for (const [, next] of loginRedirects)
    assert.equal(next, "pathname + request.nextUrl.search");
});

test("the privacy skeleton draws the tab's eight cards", async () => {
  const privacy = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "privacy" }),
  );
  // One card per heading the tab draws (account, profile, library, the two
  // comment scopes, Twitch, Steam, blocked), each in the card's frame, in
  // the tab's own gap.
  assert.equal(privacy.match(/rounded-12 border border-edge/g)?.length, 8);
  assert.match(privacy, /<div class="grid gap-3">/);
  // The four choice groups in the radio group's own grid
  // (`settingsChoiceGridClass`, in a container as the group is), with the
  // options the page has: two for who sees the profile, three for the
  // others. Every group drew three, so the profile card grew a third box and
  // then lost it.
  const groups = [
    ...privacy.matchAll(
      /<span class="block @container"><span class="([^"]*)">((?:<span class="skeleton-block h-11[^"]*"><\/span>)+)<\/span><\/span>/g,
    ),
  ].map(([, grid, boxes]) => [
    grid,
    boxes.match(/skeleton-block h-11/g)?.length ?? 0,
  ]);
  assert.deepEqual(
    groups,
    [2, 3, 3, 3].map((count) => [settingsChoiceGridClass(count), count]),
  );
  // And that grid is the page's own.
  assert.match(
    await component("privacy-settings"),
    /<RadioGroup\s+className=\{settingsChoiceGridClass\(options\.length\)\}/,
  );
});

test("the data skeleton draws the eight categories and the account card", () => {
  const data = renderToStaticMarkup(
    createElement(SettingsSkeleton, { tab: "data" }),
  );
  // The clear card's grid, one row per category, taller where a row wraps.
  assert.match(
    data,
    /grid-cols-\[repeat\(auto-fit,minmax\(min\(340px,100%\),1fr\)\)\]/,
  );
  assert.equal(
    data.match(/h-14 w-full rounded-9 max-\[480px\]:h-28/g)?.length,
    8,
  );
  // "Limpar tudo", and the account card whose button drops under the text.
  assert.match(data, /border-danger\/30 px-3\.5/);
  assert.match(data, /bg-danger\/5 p-4 sm:flex-row/);
});

/**
 * The install card passed `{state === "ready" && ...}{state === "manual" &&
 * ...}` as its body. In a browser that cannot install both are false, and
 * the array `[false, false]` is truthy: the card drew a divider over an empty
 * padded strip. The card now opens a body only for something that renders.
 */
test("a card with nothing to show draws no body and no divider", async () => {
  const { SettingsCard } =
    await import("@/features/settings/components/settings-card");
  const { InstallSettings } =
    await import("@/features/settings/components/install-settings");
  const { Smartphone } = await import("lucide-react");
  const card = (children: ReactNode) =>
    renderToStaticMarkup(
      createElement(
        SettingsCard,
        { id: "t", icon: Smartphone, title: "T" },
        children,
      ),
    );
  for (const empty of [undefined, null, false, [false, false], [null, false]])
    assert.doesNotMatch(
      card(empty),
      /border-b border-line|grid min-w-0 gap-3 p-4/,
      `${JSON.stringify(empty)} drew a body`,
    );
  assert.match(card("x"), /border-b border-line/);
  assert.match(card([false, "x"]), /grid min-w-0 gap-3 p-4/);
  // The server draws the install card in its "unavailable" state.
  const install = renderToStaticMarkup(
    createElement(InstallSettings, { lang: "pt-BR" }),
  );
  assert.match(install, /id="install-title"/);
  assert.doesNotMatch(install, /border-b border-line|grid min-w-0 gap-3 p-4/);
});

test("a picked search result leaves the field empty", async () => {
  // Base UI fills the field with the picked title after the item's own click
  // has emptied it, so the field kept the title of the card it went to.
  const source = await component("settings-search");
  assert.match(
    source,
    /onValueChange=\{\(next, details\) => \{[\s\S]{0,400}if \(details\.reason === "item-press"\) return;/,
  );
});

test("sign-in methods that cannot be read get a retry, not a skeleton forever", async () => {
  const shell = await component("account-settings");
  assert.match(shell, /identities\.error != null/);
  assert.match(shell, /onRetry=\{identities\.reload\}/);
  // Two-factor waits for the answer instead of taking it as "no password".
  assert.doesNotMatch(shell, /knownHasPassword \?\? false/);
  const password = await component("password-settings");
  assert.match(password, /readFailed && onRetry \? \(\s*<LoadError/);
  assert.match(password, /"os seus métodos de entrada"/);
  const overview = await component("security-overview");
  assert.match(overview, /value === null \? \(/);
  const twoFactor = await component("two-factor-settings");
  assert.match(twoFactor, /const passwordUnknown = hasPassword === null;/);
  // Still nothing about the state before it knows it.
  const html = renderToStaticMarkup(
    createElement(TwoFactorSettings, { lang: "pt-BR", hasPassword: null }),
  );
  assert.doesNotMatch(html, /Adicionar autenticador/);
});

/**
 * The security summary reads what each card below learned. When the
 * two-factor, passkey or session card could not read its own state, its pill
 * stayed a placeholder forever, beside a card already saying it failed.
 */
test("a summary fact whose card could not read it says so, without a second retry", async () => {
  const { SecurityOverview } =
    await import("@/features/settings/components/security-overview");
  const facts = {
    twoFactor: "failed",
    passkeys: "failed",
    sessions: "failed",
  } as const;
  for (const [lang, failed] of [
    ["pt-BR", "Não carregou"],
    ["en", "Not loaded"],
    ["es", "No se cargó"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(SecurityOverview, {
        lang,
        currentEmail: null,
        hasPassword: null,
        passwordUnknown: true,
        facts,
      }),
    );
    // The password, two-factor, passkey and session facts each say it once.
    assert.equal(html.match(new RegExp(failed, "g"))?.length, 4, lang);
    assert.doesNotMatch(html, /skeleton-block/);
    // The retry stays the card's own.
    assert.doesNotMatch(html, /<button/);
  }
  // Still reading is still a placeholder.
  const reading = renderToStaticMarkup(
    createElement(SecurityOverview, {
      lang: "pt-BR",
      currentEmail: null,
      hasPassword: false,
      facts: { twoFactor: null, passkeys: null, sessions: null },
    }),
  );
  assert.equal(reading.match(/skeleton-block/g)?.length, 3);
  // The e-mail pill reads the browser's session, not a card: it stayed a
  // placeholder forever when that read failed. A failed or empty answer is
  // the same "Não carregou"; a session on its way is still a placeholder.
  const { emailVerifiedFact } =
    await import("@/features/settings/components/security-overview");
  const session = (
    emailVerified: boolean | null,
    error: unknown = null,
    isPending = false,
  ) => ({
    data: emailVerified === null ? null : { user: { emailVerified } },
    error,
    isPending,
  });
  assert.equal(emailVerifiedFact(session(null, null, true)), null);
  assert.equal(
    emailVerifiedFact(session(null, new Error("offline"))),
    "failed",
  );
  assert.equal(emailVerifiedFact(session(null)), "failed");
  assert.equal(emailVerifiedFact(session(true)), true);
  assert.equal(emailVerifiedFact(session(false)), false);
  // A refetch that fails keeps the session it had, and its answer with it.
  assert.equal(emailVerifiedFact(session(true, new Error("offline"))), true);
  const overview = await component("security-overview");
  assert.match(
    overview,
    /const verified = emailVerifiedFact\(authClient\.useSession\(\)\);/,
  );
  assert.match(
    overview,
    /: verified === "failed"\s*\? false\s*: verified === null\s*\? null/,
  );
  // On the server the session is always on its way, so only the address
  // waits, and nothing claims it failed.
  const waitingForSession = renderToStaticMarkup(
    createElement(SecurityOverview, {
      lang: "pt-BR",
      currentEmail: "ana@example.com",
      hasPassword: false,
      facts: { twoFactor: false, passkeys: 0, sessions: 1 },
    }),
  );
  assert.equal(waitingForSession.match(/skeleton-block/g)?.length, 1);
  assert.doesNotMatch(waitingForSession, /Não carregou/);
  // Each card reports its failed read, and a retry goes back to reading.
  assert.match(
    await component("two-factor-settings"),
    /onStatusChange\?\.\(enabled === null && readFailed \? "failed" : enabled\)/,
  );
  assert.match(
    await component("passkey-settings"),
    /onCountChange\?\.\(items \? items\.length : readError \? "failed" : null\)/,
  );
  assert.match(
    await component("session-settings"),
    /onCountChange\?\.\(sessions \? sessions\.length : readError \? "failed" : null\)/,
  );
});

test("the next username change is drawn in the reader's own zone", async () => {
  const source = await component("username-settings");
  assert.match(
    source,
    /<span suppressHydrationWarning>\s*\{tri\(\s*lang,\s*`Você poderá alterar de novo em/,
  );
});

test("the passkey list keeps focus on the row through arming, cancelling and renaming", async () => {
  const source = await component("passkey-settings");
  assert.match(source, /const focusNext = useRef<string \| null>\(null\);/);
  // Arming lands on the safe answer, cancelling on the trash button, a
  // rename on its pencil, a removal on the next row or on "Cadastrar".
  assert.match(
    source,
    /focusNext\.current = `keep:\$\{item\.id\}`;\s*setRenaming\(null\);\s*setArming\(item\.id\);/,
  );
  assert.match(
    source,
    /focusNext\.current = `remove:\$\{item\.id\}`;\s*setArming\(null\);/,
  );
  assert.match(source, /focusNext\.current = `rename:\$\{renaming\.id\}`;/);
  assert.match(source, /`remove:\$\{neighbour\.id\}`\s*: "register"/);
  for (const name of ["name", "keep", "rename", "remove"])
    assert.match(
      source,
      new RegExp(`ref=\\{control\\("${name}", item\\.id\\)\\}`),
    );
  // Each result is announced once, from the shared line.
  assert.match(source, /<SettingsResult>\{result\}<\/SettingsResult>/);
  assert.doesNotMatch(source, /<span role="status" className="sr-only">/);
});

/**
 * Escape did nothing on a passkey's armed removal (the confirm stayed) or in
 * its rename field (the field stayed), nor on Data's armed clear. It now gives
 * the cancel button's answer, focus included, from anywhere in the row, and
 * not while the request is running.
 */
test("Escape cancels an armed row or a rename like its cancel button", async () => {
  const source = await component("passkey-settings");
  const { cancelsRow } =
    await import("@/features/settings/components/settings-parts");
  const press = (key: string, isComposing = false, keyCode = 0) => {
    let prevented = false;
    const event = {
      key,
      nativeEvent: { isComposing, keyCode },
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as Parameters<typeof cancelsRow>[0];
    return { cancels: cancelsRow(event), prevented };
  };
  // Escape is the row's cancel, and nothing else hears it as more.
  assert.deepEqual(press("Escape"), { cancels: true, prevented: true });
  // Any other key is the field's or the button's own.
  for (const key of ["Enter", " ", "Tab", "a", "Esc"])
    assert.deepEqual(press(key), { cancels: false, prevented: false }, key);
  // Escape ending an input method's composition (a name typed in Japanese)
  // only ends the composition; the rename stays open.
  assert.deepEqual(press("Escape", true), { cancels: false, prevented: false });
  // Safari ends the composition with a keydown already out of it
  // (isComposing false) but still coded 229, the input method's key; that
  // Escape also cancelled the rename. A plain Escape carries 27.
  assert.deepEqual(press("Escape", false, 229), {
    cancels: false,
    prevented: false,
  });
  assert.deepEqual(press("Escape", false, 27), {
    cancels: true,
    prevented: true,
  });
  // Data's armed row, which the passkey row copies, answers it the same way.
  assert.match(
    await component("data-settings"),
    /onKeyDown=\{\(event\) => \{\s*if \(pending === null && cancelsRow\(event\)\) disarm\(\);/,
  );
  // The rename form and the armed pair answer Escape, unless saving...
  assert.match(
    source,
    /onSubmit=\{rename\}\s*onKeyDown=\{\(event\) => \{\s*if \(!busy && cancelsRow\(event\)\) stopRenaming\(\);/,
  );
  assert.match(
    source,
    /onKeyDown=\{\(event\) => \{\s*if \(!busy && cancelsRow\(event\)\) keep\(\);/,
  );
  // ...with the very handlers their cancel buttons run.
  assert.match(
    source,
    /const stopRenaming = \(\) => \{\s*focusNext\.current = `rename:\$\{item\.id\}`;\s*setRenaming\(null\);/,
  );
  assert.match(
    source,
    /className=\{settingsButtonClass\}\s*onClick=\{stopRenaming\}/,
  );
  assert.match(
    source,
    /ref=\{control\("keep", item\.id\)\}\s*className=\{settingsIconButtonClass\(\)\}\s*onClick=\{keep\}/,
  );
});

test("no settings card announces a result from a hidden twin", async () => {
  for (const name of [
    "passkey-settings",
    "privacy-settings",
    "session-settings",
    "two-factor-settings",
  ]) {
    const source = await component(name);
    assert.doesNotMatch(
      source,
      /<span role="status" className="sr-only">\s*\{(result|requestsResult)\}/,
      `${name} still pairs a hidden region with a visible line`,
    );
  }
  const { SettingsResult } =
    await import("@/features/settings/components/settings-card");
  const empty = renderToStaticMarkup(createElement(SettingsResult, {}));
  assert.equal(empty, '<p role="status" class="sr-only"></p>');
  const said = renderToStaticMarkup(
    createElement(SettingsResult, {}, "Chave de acesso removida."),
  );
  assert.equal(said.match(/Chave de acesso removida\./g)?.length, 1);
  assert.doesNotMatch(said, /sr-only/);
});

test("the connections notice and rows are visible before hydration", async () => {
  // Server-rendered at opacity 0 by their own entrances, they stayed
  // invisible until hydration on the return from Twitch or Steam.
  const source = await component("connection-settings");
  assert.match(source, /<AnimatePresence initial=\{false\}>/);
  assert.doesNotMatch(source, /<motion\.article/);
});
