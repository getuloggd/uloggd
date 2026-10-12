import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Working the queue from the keyboard.
 *
 * Every key here is a button already on screen; the keyboard only saves the
 * pointer trip between them. j and k walk the list, the letters press the
 * open case's own buttons, and the ones that act on an account or take
 * content down only open the confirmation the button opens, never more.
 *
 * A plain module so the map can be tested, and so the "?" panel lists exactly
 * what the handler answers to.
 */

export type TriageAction =
  | "next"
  | "previous"
  | "open"
  | "take"
  | "resolve"
  | "dismiss"
  | "note"
  | "select"
  | "warn"
  | "ban"
  | "remove"
  | "help";

/** Each action and the keys that ask for it, in the order the panel lists. */
export const TRIAGE_KEYS: readonly {
  keys: readonly string[];
  action: TriageAction;
}[] = [
  { keys: ["j"], action: "next" },
  { keys: ["k"], action: "previous" },
  { keys: ["Enter", "o"], action: "open" },
  { keys: ["t"], action: "take" },
  { keys: ["r"], action: "resolve" },
  { keys: ["d"], action: "dismiss" },
  { keys: ["n"], action: "note" },
  { keys: ["x"], action: "select" },
  { keys: ["w"], action: "warn" },
  { keys: ["b"], action: "ban" },
  { keys: ["e"], action: "remove" },
  { keys: ["?"], action: "help" },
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
 * What a held key may keep doing: moving through the list. Anything else
 * acts once per press. The next case opens as soon as a decision lands, so a
 * held "r" resolved that one too.
 */
const REPEATABLE: ReadonlySet<TriageAction> = new Set(["next", "previous"]);

/**
 * Whether a key landed somewhere that takes text. Typing "r" in a note must
 * write an "r", not resolve the case the note is about.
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

/**
 * Whether Enter belongs to the element it landed on. On a button or a link
 * (a case's row is a link) Enter presses it, which is already what the
 * reader meant; handling it here as well would act twice.
 */
const PRESSABLE_ROLES = new Set([
  "button",
  "link",
  "tab",
  "checkbox",
  "option",
]);
function pressable(target: unknown) {
  if (!target || typeof target !== "object") return false;
  const element = target as {
    tagName?: string;
    getAttribute?: (name: string) => string | null;
  };
  const tag = (element.tagName ?? "").toUpperCase();
  if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return true;
  return PRESSABLE_ROLES.has(element.getAttribute?.("role") ?? "");
}

/** The action a key asks for, or null when it is not the console's to take. */
export function triageAction(event: KeyLike): TriageAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (typing(event.target)) return null;
  // Shift is allowed through for "?", which is a shifted key on most layouts,
  // and folded away for the letters, so caps lock does not switch them off.
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === "Enter" && pressable(event.target)) return null;
  const action =
    TRIAGE_KEYS.find((entry) => entry.keys.includes(key))?.action ?? null;
  if (action && event.repeat && !REPEATABLE.has(action)) return null;
  return action;
}

/** What each key does, in the reader's words, for the "?" panel. */
export function triageActionLabel(action: TriageAction, lang: UiLang) {
  switch (action) {
    case "next":
      return tri(lang, "Próximo caso", "Next case", "Siguiente caso");
    case "previous":
      return tri(lang, "Caso anterior", "Previous case", "Caso anterior");
    case "open":
      return tri(lang, "Abrir o caso", "Open the case", "Abrir el caso");
    case "take":
      return tri(
        lang,
        "Assumir ou devolver à fila",
        "Take it or release it",
        "Asumir o devolver a la cola",
      );
    case "resolve":
      return tri(lang, "Resolver", "Resolve", "Resolver");
    case "dismiss":
      return tri(lang, "Descartar", "Dismiss", "Descartar");
    case "note":
      return tri(
        lang,
        "Escrever a nota interna",
        "Write the internal note",
        "Escribir la nota interna",
      );
    case "select":
      return tri(
        lang,
        "Selecionar para decidir em lote",
        "Select for a bulk decision",
        "Seleccionar para decidir en lote",
      );
    case "warn":
      return tri(
        lang,
        "Avisar o autor (pede confirmação)",
        "Warn the author (asks first)",
        "Avisar al autor (pide confirmación)",
      );
    case "ban":
      return tri(
        lang,
        "Banir o autor (pede confirmação)",
        "Ban the author (asks first)",
        "Banear al autor (pide confirmación)",
      );
    case "remove":
      return tri(
        lang,
        "Remover o conteúdo (pede confirmação)",
        "Remove the content (asks first)",
        "Quitar el contenido (pide confirmación)",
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

/** How a key is printed in the panel: Enter in the reader's words. */
export function triageKeyLabel(key: string, lang: UiLang) {
  return key === "Enter" ? tri(lang, "Enter", "Enter", "Intro") : key;
}
