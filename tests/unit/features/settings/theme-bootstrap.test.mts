import assert from "node:assert/strict";
import test from "node:test";
import {
  isThemePreference,
  resolveTheme,
  themeBootstrapScript,
  themePreferences,
} from "@/features/settings/theme";

/**
 * The script that runs before the first paint.
 *
 * It is inlined into every document as a string, which means a syntax error in
 * it is not a failed build; it is every page on the site throwing before
 * anything renders, with nothing in any test to say so. So it gets compiled
 * and run here against a pretend document.
 */
function run(
  stored: Record<string, string>,
  { prefersDark = true, storageThrows = false } = {},
) {
  const storage = { ...stored };
  const root = {
    dataset: {} as Record<string, string>,
    attrs: {} as Record<string, string>,
    setAttribute(name: string, value: string) {
      this.attrs[name] = value;
    },
  };
  const refuse = () => {
    throw new Error("storage is unavailable");
  };
  new Function("document", "localStorage", "window", themeBootstrapScript)(
    { documentElement: root },
    storageThrows
      ? { getItem: refuse, setItem: refuse, removeItem: refuse }
      : {
          getItem: (key: string) => storage[key] ?? null,
          setItem: (key: string, value: string) => {
            storage[key] = value;
          },
          removeItem: (key: string) => {
            delete storage[key];
          },
        },
    { matchMedia: () => ({ matches: prefersDark }) },
  );
  return { root, storage };
}

test("the boot script is valid JavaScript", () => {
  assert.doesNotThrow(
    () => new Function(themeBootstrapScript),
    "the inlined boot script is not valid JavaScript",
  );
});

test("the site's themes are the only choices", () => {
  assert.deepEqual(
    [...themePreferences],
    ["auto", "light", "gray", "dark", "onyx"],
  );
  assert.equal(isThemePreference("custom"), false);
});

test("each stored theme lands on its palette before the first paint", () => {
  for (const preference of ["light", "gray", "dark", "onyx"] as const) {
    const { root, storage } = run({ "uloggd:theme": preference });
    assert.equal(root.dataset.themePreference, preference);
    assert.equal(root.dataset.theme, resolveTheme(preference, true));
    assert.equal(
      root.attrs.style,
      `color-scheme:${preference === "light" ? "light" : "dark"}`,
      "colour-scheme rides in the same attribute; writing it separately loses it",
    );
    assert.equal(storage["uloggd:theme"], preference, "a valid choice stays");
  }

  const light = run({ "uloggd:theme": "auto" }, { prefersDark: false });
  assert.equal(light.root.dataset.theme, "light");
  assert.equal(light.root.attrs.style, "color-scheme:light");
});

/**
 * Readers who picked the removed "your colour" theme still have it stored, the
 * preference and the derived palette beside it. They land on automatic with
 * none of the old colours applied, and storage is rewritten so the settings
 * screen and the next load agree with what they see.
 */
test("a stored custom theme becomes automatic and is cleared out", () => {
  const { root, storage } = run({
    "uloggd:theme": "custom",
    "uloggd:theme-custom": JSON.stringify({
      colour: "#5865f2",
      base: "light",
      style: "--console-canvas:#eef0ff",
    }),
  });
  assert.equal(root.dataset.themePreference, "auto");
  assert.equal(root.dataset.theme, "dark", "follows the device, not the base");
  assert.equal(root.attrs.style, "color-scheme:dark", "no leftover variables");
  assert.equal(storage["uloggd:theme"], "auto");
  assert.equal("uloggd:theme-custom" in storage, false);
});

test("whatever else is in storage ends on automatic", () => {
  // Storage is shared with the reader's own devtools and survives across
  // deploys, so none of these is hypothetical.
  const brokenStates: Record<string, string>[] = [
    { "uloggd:theme": "custom" },
    { "uloggd:theme": "custom", "uloggd:theme-custom": "{{{" },
    { "uloggd:theme": "mauve" },
    { "uloggd:theme-custom": '{"base":"light","style":"--x:#fff"}' },
    {},
  ];
  for (const broken of brokenStates) {
    const { root, storage } = run(broken);
    assert.equal(root.dataset.themePreference, "auto");
    assert.equal(root.attrs.style, "color-scheme:dark");
    assert.equal("uloggd:theme-custom" in storage, false);
    if ("uloggd:theme" in broken) assert.equal(storage["uloggd:theme"], "auto");
    else assert.equal("uloggd:theme" in storage, false, "nothing invented");
  }

  // Storage that refuses every call (private modes, blocked cookies) still
  // gets a theme rather than a page that threw before rendering.
  const { root } = run({}, { storageThrows: true });
  assert.equal(root.dataset.themePreference, "auto");
  assert.equal(root.dataset.theme, "dark");
});
