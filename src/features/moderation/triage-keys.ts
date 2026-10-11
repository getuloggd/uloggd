import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Working the queue from the keyboard.
 *
 * Every key here is a button already on the card; the keyboard only saves
 * the pointer trip between them. A queue worked at speed on a desktop spent
 * most of its time in that trip: three clicks per card and a scroll between
 * cards.
 *
 * A plain module so the map can be tested, and so the "?" panel lists exactly
 * what the handler answers to.
 */

export type TriageAction =
  | "next"
  | "previous"
  | "take"
  | "resolve"
  | "dismiss"
  | "note"
  | "open"
  | "select"
  | "help";

export const TRIAGE_KEYS: readonly { key: string; action: TriageAction }[] = [
  { key: "j", action: "next" },
  { key: "k", action: "previous" },
  { key: "t", action: "take" },
  { key: "r", action: "resolve" },
  { key: "d", action: "dismiss" },
  { key: "n", action: "note" },
  { key: "o", action: "open" },
  { key: "x", action: "select" },
  { key: "?", action: "help" },
];

type KeyLike = {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  /** Held down: the browser's auto-repeat, not another press. */
  repeat?: boolean;
  target?: unknown;
};

/**
 * What a held key may keep doing: moving through the cards. Anything else
 * acts once per press. Focus moves to the next card as soon as a decision
 * lands, so a held "r" resolved that one too.
 */
const REPEATABLE: ReadonlySet<TriageAction> = new Set(["next", "previous"]);

/**
 * Whether a key landed somewhere that takes text. Typing "r" in a note must
 * write an "r", not resolve the report the note is about.
 */
function typing(target: unknown) {
  if (!target || typeof target !== "object") return false;
  const element = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  const tag = (element.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (element.isContentEditable) return true;
  const role = element.getAttribute?.("role");
  return role === "textbox" || role === "combobox" || role === "listbox";
}

/** The action a key asks for, or null when it is not the console's to take. */
export function triageAction(event: KeyLike): TriageAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (typing(event.target)) return null;
  // Shift is allowed through for "?", which is a shifted key on most layouts,
  // and folded away for the letters, so caps lock does not switch them off.
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const action = TRIAGE_KEYS.find((entry) => entry.key === key)?.action ?? null;
  if (action && event.repeat && !REPEATABLE.has(action)) return null;
  return action;
}

/** What each key does, in the reader's words, for the "?" panel. */
export function triageActionLabel(action: TriageAction, lang: UiLang) {
  switch (action) {
    case "next":
      return tri(lang, "Próxima denúncia", "Next report", "Siguiente denuncia");
    case "previous":
      return tri(
        lang,
        "Denúncia anterior",
        "Previous report",
        "Denuncia anterior",
      );
    case "take":
      return tri(lang, "Assumir análise", "Start review", "Empezar revisión");
    case "resolve":
      return tri(lang, "Resolver", "Resolve", "Resolver");
    case "dismiss":
      return tri(lang, "Descartar", "Dismiss", "Descartar");
    case "note":
      return tri(
        lang,
        "Abrir a nota interna",
        "Open the internal note",
        "Abrir la nota interna",
      );
    case "open":
      return tri(
        lang,
        "Abrir o conteúdo denunciado",
        "Open the reported content",
        "Abrir el contenido denunciado",
      );
    case "select":
      return tri(
        lang,
        "Selecionar para decidir em lote",
        "Select for a bulk decision",
        "Seleccionar para decidir en lote",
      );
    case "help":
      return tri(
        lang,
        "Mostrar estes atalhos",
        "Show these shortcuts",
        "Mostrar estos atajos",
      );
  }
}
