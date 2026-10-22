import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_INTERFACE_PREFERENCES,
  normalizeInterfacePreferences,
} from "@/features/settings/interface-preferences";

test("interface preferences accept only supported local values", () => {
  assert.deepEqual(
    normalizeInterfacePreferences({
      font: "readable",
      readingSize: "extra-large",
      reduceMotion: true,
      mineralNotices: false,
    }),
    {
      font: "readable",
      readingSize: "extra-large",
      reduceMotion: true,
      mineralNotices: false,
    },
  );
});

test("interface preferences preserve every bundled font choice", () => {
  for (const font of ["system", "source-sans", "readable", "serif"] as const) {
    assert.equal(normalizeInterfacePreferences({ font }).font, font);
  }
});

test("interface preferences fall back safely for malformed storage", () => {
  assert.deepEqual(
    normalizeInterfacePreferences({
      font: "comic-sans",
      readingSize: "huge",
      reduceMotion: "yes",
    }),
    DEFAULT_INTERFACE_PREFERENCES,
  );
  assert.deepEqual(
    normalizeInterfacePreferences(null),
    DEFAULT_INTERFACE_PREFERENCES,
  );
});

/**
 * A browser that refuses storage (some private windows, strict privacy
 * settings) used to make every change here throw inside the click, so the
 * font or the motion switch did nothing. The theme already survived that;
 * these now apply anyway and hold for the rest of the visit.
 */
test("interface preferences still apply when storage refuses the write", async () => {
  const { saveInterfacePreferences, readInterfacePreferences } =
    await import("@/features/settings/interface-preferences");
  const dataset: Record<string, string> = {};
  const events: string[] = [];
  const globals = globalThis as Record<string, unknown>;
  const previous = { window: globals.window, document: globals.document };
  globals.window = {
    localStorage: {
      getItem: () => null,
      setItem: () => {
        throw new Error("SecurityError");
      },
    },
    dispatchEvent: (event: Event) => events.push(event.type),
  };
  globals.document = { documentElement: { dataset } };
  try {
    const chosen = {
      ...DEFAULT_INTERFACE_PREFERENCES,
      font: "serif" as const,
      reduceMotion: true,
    };
    assert.doesNotThrow(() => saveInterfacePreferences(chosen));
    assert.equal(dataset.interfaceFont, "serif");
    assert.equal(dataset.reduceMotion, "true");
    assert.equal(events.length, 1);
    assert.deepEqual(readInterfacePreferences(), chosen);
  } finally {
    globals.window = previous.window;
    globals.document = previous.document;
  }
});
