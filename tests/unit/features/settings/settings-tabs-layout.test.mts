import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  SETTINGS_TABS,
  parseSettingsTab,
  settingsDocumentTitle,
  settingsSignInPath,
} from "@/features/settings/settings-tabs";

const shell = () =>
  readFile(
    new URL(
      "../../../../src/features/settings/components/account-settings.tsx",
      import.meta.url,
    ),
    "utf8",
  );

test("no settings tab is ever off the edge with nothing to say it is there", async () => {
  // The row wrapped from 621px, which left the first row's underline floating
  // between two rows, and on a phone it scrolled with the current tab out of
  // sight. It is one scrolling row at every width now: the current tab is
  // scrolled into view, and an edge with more tabs beyond it fades.
  const source = await shell();
  const bar = source.match(/tabBarClass\(\{\s*className:\s*cn\("([^"]+)"/)?.[1];
  assert.ok(bar, "the settings tab bar is missing");
  assert.doesNotMatch(bar, /flex-wrap/);
  assert.match(
    source,
    /querySelector<HTMLElement>\('\[aria-selected="true"\]'\)/,
  );
  assert.match(source, /node\.scrollTo\(/);
  assert.match(
    source,
    /\[mask-image:linear-gradient\(to_right,transparent,black_28px\)\]/,
  );
  assert.match(
    source,
    /\[mask-image:linear-gradient\(to_right,black_calc\(100%-28px\),transparent\)\]/,
  );
});

test("all account settings destinations remain in the tab model, data last", () => {
  assert.deepEqual(
    [...SETTINGS_TABS],
    [
      "general",
      "profile",
      "preferences",
      "privacy",
      "appearance",
      "connections",
      "arcade",
      "import",
      "security",
      "data",
    ],
  );
  assert.equal(parseSettingsTab("security"), "security");
  assert.equal(parseSettingsTab("developer"), "general");
  assert.equal(parseSettingsTab(null), "general");
});

test("a tab switch keeps every opened panel, so drafts and saved choices survive", async () => {
  // Drawing only the current tab rebuilt each panel from what the page read on
  // load: a profile draft vanished on a tab switch, and a privacy choice saved
  // a moment ago came back with its old value.
  const source = await shell();
  assert.match(source, /visited\.has\(id\)/);
  assert.match(source, /hidden=\{!active\}/);
  assert.doesNotMatch(source, /\{tab === "privacy" &&/);
  assert.doesNotMatch(source, /key=\{tab\}/);
  // Unsaved edits are marked on their tab.
  assert.match(source, /SettingsTabDirtyContext\.Provider/);
  assert.match(source, /alterações não salvas/);
});

test("the shell is not a second main landmark", async () => {
  const source = await shell();
  assert.doesNotMatch(source, /<main/);
  const layout = await readFile(
    new URL(
      "../../../../src/app/[lang]/(platform)/settings/layout.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(layout.match(/<main/g)?.length, 1);
  // Centred at the form measure, not pinned to the left edge.
  assert.match(layout, /mx-auto w-full max-w-\(--form-max\)/);
});

test("deleting the account sits in Data, not in the tab the page opens on", async () => {
  const source = await shell();
  const general = source.slice(
    source.indexOf('case "general":'),
    source.indexOf('case "profile":'),
  );
  const data = source.slice(source.indexOf('case "data":'));
  assert.doesNotMatch(general, /<DeleteAccount/);
  assert.match(data, /<DataSettings[\s\S]*<DeleteAccount/);
});

test("each section names the browser tab and survives signing in", () => {
  assert.equal(
    settingsDocumentTitle("security", "pt-BR"),
    "Segurança · Configurações",
  );
  assert.equal(settingsDocumentTitle("data", "es"), "Datos · Ajustes");
  // The return address keeps the section that was asked for.
  assert.equal(
    settingsSignInPath("pt-BR", "security"),
    `/pt-BR/login?next=${encodeURIComponent("/pt-BR/settings?tab=security")}`,
  );
  assert.equal(
    settingsSignInPath("en", "nonsense"),
    `/en/login?next=${encodeURIComponent("/en/settings?tab=general")}`,
  );
});

test("one failing secondary read leaves a hole, not an error page", async () => {
  const page = await readFile(
    new URL(
      "../../../../src/app/[lang]/(platform)/settings/page.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  for (const path of [
    "/account/birth-date",
    "/account/state",
    "/social/blocks",
    "/social/follow-requests",
    "/account/identities",
  ])
    assert.match(
      page,
      new RegExp(`settleServer\\(\\s*serverApi\\.get<[^>]+>\\("${path}"\\)`),
      `${path} is read without settleServer`,
    );
  assert.match(page, /settingsSignInPath\(/);
  assert.match(page, /generateMetadata/);
});
