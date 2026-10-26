import assert from "node:assert/strict";
import test from "node:test";

/**
 * The reader's order for a comment's replies ("Ordenar respostas"), kept on
 * the browser per reader (docs/architecture/frontend-styling.md, "The
 * comment page"). A browser can refuse a write and still answer reads
 * (storage full, an old Safari's private window): the choice must then
 * last the page rather than be undone by what storage still holds, or
 * choosing Recentes would leave the tick on Relevantes and the replies
 * where they were. And storage refused outright costs only the keeping.
 */

type Behaviour = "works" | "refuses-writes" | "throws";

/** A localStorage that behaves as `behaviour` says, holding `initial`. */
function installStorage(
  behaviour: Behaviour,
  initial: Record<string, string> = {},
) {
  const data = new Map(Object.entries(initial));
  const events: string[] = [];
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem(key: string) {
        if (behaviour === "throws") throw new Error("blocked");
        return data.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (behaviour !== "works") throw new Error("quota exceeded");
        data.set(key, value);
      },
    },
    dispatchEvent(event: { type: string }) {
      events.push(event.type);
      return true;
    },
  };
  return { data, events };
}

// The module reads `window` only when its functions run.
const { keepReplySort, readReplySort } =
  await import("@/features/comments/components/comment-sort-menu");

const KEY = "uloggd:comment-reply-sort";

test("a kept order comes back for its reader, and anything else reads as Relevantes", () => {
  const { data, events } = installStorage("works", {
    [`${KEY}:visitor`]: "newest",
  });
  keepReplySort("ana", "recent");
  assert.equal(data.get(`${KEY}:ana`), "recent");
  assert.equal(readReplySort("ana"), "recent");
  // Another reader on the same browser, and a value from nowhere.
  assert.equal(readReplySort("bia"), "relevant");
  assert.equal(readReplySort(null), "relevant");
  // The page in this tab hears of it (other tabs have the storage event).
  assert.deepEqual(events, [KEY]);
});

test("a write the browser refuses still holds for the page, over an older kept order", () => {
  const { data, events } = installStorage("refuses-writes", {
    [`${KEY}:carla`]: "liked",
  });
  keepReplySort("carla", "recent");
  assert.equal(readReplySort("carla"), "recent");
  assert.equal(data.get(`${KEY}:carla`), "liked");
  assert.deepEqual(events, [KEY]);

  // Storage taking writes again answers again, a choice from another tab
  // included.
  const later = installStorage("works", { [`${KEY}:carla`]: "liked" });
  keepReplySort("carla", "relevant");
  assert.equal(readReplySort("carla"), "relevant");
  later.data.set(`${KEY}:carla`, "liked");
  assert.equal(readReplySort("carla"), "liked");
});

test("storage refused outright costs the keeping and nothing else", () => {
  installStorage("throws");
  assert.equal(readReplySort("dani"), "relevant");
  assert.doesNotThrow(() => keepReplySort("dani", "liked"));
  assert.equal(readReplySort("dani"), "liked");
});
