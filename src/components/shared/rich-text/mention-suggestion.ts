import type { Editor } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { PluginKey, type EditorState } from "@tiptap/pm/state";
import type { SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import { MENTION_QUERY } from "@/shared/text/markdown/mentions";
import { reopensSuggestion } from "./suggestion-reopen";

/**
 * The `@` suggestions (docs/architecture/rich-text.md, section 5), without
 * React: the suggestion plugin's options and a small store its render
 * callbacks feed. The list itself is `MentionSuggestions`, a Base UI
 * popover anchored to the caret, so it nests in a dialog's portal rather
 * than being mounted at the end of the body.
 */

/** One person, as `GET /api/people/suggest` answers. */
export type MentionPerson = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
};

export type MentionSnapshot = {
  /** People are listed: the list is on screen. */
  open: boolean;
  query: string;
  items: MentionPerson[];
  /** The highlighted person's index. */
  active: number;
  /** The listed people are for an earlier query; a newer one is coming. */
  loading: boolean;
  /** Where the `@` being typed is on screen. */
  anchor: (() => DOMRect | null) | null;
  /** Changes on every update, so the popup follows the caret. */
  version: number;
};

const CLOSED: MentionSnapshot = {
  open: false,
  query: "",
  items: [],
  active: 0,
  loading: false,
  anchor: null,
  version: 0,
};

type PickPerson = (person: { username: string; id: string }) => void;

export type MentionStore = ReturnType<typeof createMentionStore>;

/**
 * The list's state. While the next query's people load, the last ones stay
 * listed (no flicker as each letter is typed), but Enter and Tab wait for
 * them: a person found for "@ana" is not who "@anab" means.
 */
export function createMentionStore() {
  let snapshot = CLOSED;
  let pick: PickPerson | null = null;
  const listeners = new Set<() => void>();
  const emit = (next: MentionSnapshot) => {
    snapshot = { ...next, version: snapshot.version + 1 };
    listeners.forEach((listener) => listener());
  };

  const store = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,

    /** The plugin's `onStart` and `onUpdate`. */
    update(props: {
      query: string;
      items: MentionPerson[];
      loading: boolean;
      clientRect?: (() => DOMRect | null) | null;
      command: PickPerson;
    }) {
      pick = props.command;
      const items =
        props.loading && props.items.length === 0
          ? snapshot.items
          : props.items;
      const same =
        items.length === snapshot.items.length &&
        items.every((person, index) => person.id === snapshot.items[index]?.id);
      emit({
        ...snapshot,
        open: items.length > 0,
        query: props.query,
        items,
        active: same ? Math.min(snapshot.active, items.length - 1) : 0,
        loading: props.loading,
        anchor: props.clientRect ?? snapshot.anchor,
      });
    },

    /** The plugin's `onExit`. */
    close() {
      pick = null;
      if (snapshot.open || snapshot.query || snapshot.loading) emit(CLOSED);
    },

    highlight(index: number) {
      if (!snapshot.open || index === snapshot.active) return;
      const last = snapshot.items.length - 1;
      emit({ ...snapshot, active: Math.max(0, Math.min(last, index)) });
    },

    /** Inserts the person; false when there is nobody to insert. */
    choose(index = snapshot.active) {
      const person = snapshot.items[index];
      if (!snapshot.open || snapshot.loading || !person || !pick) return false;
      pick({ username: person.username, id: person.id });
      return true;
    },

    /**
     * The plugin's `onKeyDown`, while a suggestion is active: true when the
     * list took the key. Escape is the plugin's own (it closes the list
     * and keeps it closed for this `@`).
     */
    keyDown(key: string) {
      if (!snapshot.open) return false;
      const last = snapshot.items.length - 1;
      switch (key) {
        case "ArrowDown":
          store.highlight(snapshot.active >= last ? 0 : snapshot.active + 1);
          return true;
        case "ArrowUp":
          store.highlight(snapshot.active <= 0 ? last : snapshot.active - 1);
          return true;
        case "Home":
          store.highlight(0);
          return true;
        case "End":
          store.highlight(last);
          return true;
        case "Enter":
        case "Tab":
          // Taken even while the next people load, so it neither picks a
          // stale person nor sends the half-typed name.
          store.choose();
          return true;
        default:
          return false;
      }
    },
  };
  return store;
}

const QUERY_AT_CARET = new RegExp(`${MENTION_QUERY.source}$`, "u");

/** A name's letters right after the caret. */
const NAME_AFTER = /^[a-zA-Z0-9_]{0,32}/;

/** A whole `@name` as the grammar allows one (`MENTION_QUERY`). */
const WHOLE_MENTION = /^@(?:[a-zA-Z0-9][a-zA-Z0-9_]{0,31})?$/;

/**
 * The `@` the caret is in, read with the site's one mention grammar
 * (`MENTION_QUERY`), so the list opens exactly where the page would draw a
 * mention: not after a letter, a digit, a dot or a slash
 * (`ana@example.com`), not inside code. The text before the caret in its
 * line, an atom or a break counting as one character that is not part of a
 * word, and the name's letters after it: a caret put back anywhere in
 * "@er", right after the `@` included, asks for "er", as Discord's list
 * does, and picking replaces the whole name.
 */
export function findMentionQuery($position: ResolvedPos) {
  const parent = $position.parent;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const before = parent.textBetween(
    0,
    $position.parentOffset,
    undefined,
    "\ufffc",
  );
  const match = QUERY_AT_CARET.exec(before);
  if (!match) return null;
  const after = parent.textBetween(
    $position.parentOffset,
    Math.min(parent.content.size, $position.parentOffset + 32),
    undefined,
    "\ufffc",
  );
  const whole = match[0] + NAME_AFTER.exec(after)![0];
  const text = WHOLE_MENTION.test(whole) ? whole : match[0];
  const from = $position.start() + match.index;
  return {
    range: { from, to: from + text.length },
    query: text.slice(1),
    text,
  };
}

/** The people for a query, or nobody when the answer fails. */
async function suggestPeople(query: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/people/suggest?q=${encodeURIComponent(query)}`,
    { signal, credentials: "same-origin" },
  );
  if (!response.ok) return [];
  const body = (await response.json().catch(() => null)) as {
    data?: unknown;
  } | null;
  if (!Array.isArray(body?.data)) return [];
  return body.data.filter(
    (person): person is MentionPerson =>
      Boolean(person) &&
      typeof person.id === "string" &&
      typeof person.username === "string",
  );
}

/** A suggestion plugin's own key, so the editor can ask whether it is open. */
export function mentionSuggestionKey() {
  return new PluginKey("mentionSuggestion");
}

type MentionOptions = Omit<
  SuggestionOptions<MentionPerson, { username: string; id: string }>,
  "editor"
>;

/**
 * The options `RichMention.configure({ suggestion })` takes: the grammar,
 * the request (150 ms after the last letter, from the first letter on), an
 * insert that writes `{username, id}` with a space after it, and render
 * callbacks that only feed `store`.
 *
 * `own` replaces where the list may open and what picking writes: the
 * compact field, whose text has no mention node, writes the name as text
 * (`sourceMentionOptions`).
 */
export function mentionSuggestion(
  store: MentionStore,
  pluginKey: PluginKey,
  own: Partial<Pick<MentionOptions, "allow" | "command">> = {},
): MentionOptions {
  return {
    pluginKey,
    char: "@",
    allowedPrefixes: null,
    debounce: 150,
    minQueryLength: 1,
    findSuggestionMatch: ({ $position }) => findMentionQuery($position),
    shouldResetDismissed: ({ transaction }) =>
      reopensSuggestion(transaction, pluginKey),
    allow: ({ state, range }) => {
      const $from = state.doc.resolve(range.from);
      const mention = state.schema.nodes.mention;
      const code = state.schema.marks.code;
      return (
        Boolean(mention && $from.parent.type.contentMatch.matchType(mention)) &&
        !(code && state.doc.rangeHasMark(range.from, range.to, code))
      );
    },
    items: ({ query, signal }) => suggestPeople(query, signal),
    command: ({ editor, range, props }) => insertMention(editor, range, props),
    render: () => {
      const feed = (props: SuggestionProps<MentionPerson>) =>
        store.update({
          query: props.query,
          items: props.items,
          loading: props.loading,
          clientRect: props.clientRect,
          command: props.command,
        });
      return {
        onStart: feed,
        onUpdate: feed,
        onExit: () => store.close(),
        onKeyDown: ({ event }) =>
          !event.isComposing && store.keyDown(event.key),
      };
    },
    ...own,
  };
}

/**
 * The compact field's own: the list opens wherever the page would draw a
 * mention, never in code as the page reads it (`inCode`), and the person
 * picked is written as `@name` text with a space after it.
 */
export function sourceMentionOptions(
  inCode: (state: EditorState, position: number) => boolean,
): Pick<MentionOptions, "allow" | "command"> {
  return {
    allow: ({ state, range }) => !inCode(state, range.from),
    command: ({ editor, range, props }) => {
      const after = editor.state.doc.textBetween(
        range.to,
        Math.min(range.to + 1, editor.state.doc.content.size),
      );
      const to = after === " " ? range.to + 1 : range.to;
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.insertText(`@${props.username} `, range.from, to);
          return true;
        })
        .run();
    },
  };
}

/** The mention in place of what was typed, and a space after it. */
function insertMention(
  editor: Editor,
  range: { from: number; to: number },
  person: { username: string; id: string },
) {
  const next = editor.state.doc.resolve(range.to).nodeAfter;
  const spaced = Boolean(next?.text?.startsWith(" "));
  editor
    .chain()
    .focus()
    .insertContentAt(
      { from: range.from, to: spaced ? range.to + 1 : range.to },
      [
        {
          type: "mention",
          attrs: { username: person.username, id: person.id },
        },
        { type: "text", text: " " },
      ],
    )
    .run();
}
