import remarkDirective from "remark-directive";

/*
 * The full renderers' directives, on their own so the source editors' live
 * formatting (`source-reading.ts`) reads `:::` lines as the page does
 * without carrying the rest of `pipeline.ts`.
 */

export type CalloutTone = "info" | "success" | "warning" | "danger" | "neutral";

/**
 * The callout types (`:::tip`, `::warning[Atenção]`) and the tone each is
 * drawn in: the showcase page's box (`markdown-content.tsx`, which keeps
 * its icons beside these) and the source editor's edge
 * (`source-reading.ts`) read the tone here, so the two cannot part.
 */
export const CALLOUT_TONES = {
  info: "info",
  note: "info",
  tip: "success",
  success: "success",
  important: "warning",
  warning: "warning",
  danger: "danger",
  bug: "danger",
  question: "info",
  example: "neutral",
  neutral: "neutral",
} as const satisfies Record<string, CalloutTone>;

export type CalloutType = keyof typeof CALLOUT_TONES;

/**
 * A directive's name as its callout type: a type not named above is drawn
 * neutral. Read as an own key, so a name such as `constructor` is not taken
 * from the object's prototype.
 */
export function calloutType(name: string | null | undefined): CalloutType {
  return name && Object.hasOwn(CALLOUT_TONES, name)
    ? (name as CalloutType)
    : "neutral";
}

// remark-directive also reads `:name` inside a line as an inline (text)
// directive, and any letter or digit can start the name: "Final:Aerith
// morre", "às 10:30" or "mailto:ana" lost the word after the colon and the
// paragraph split around an empty block. Only the block forms (`:::info` and
// `::info`) mean anything here, so the inline construct is left out and such
// text stays exactly as typed.
export function remarkBlockDirectives(this: { data(): object }) {
  const data = this.data() as {
    micromarkExtensions?: Array<{ text?: unknown }>;
  };
  const before = data.micromarkExtensions?.length ?? 0;
  remarkDirective.call(this);
  const extensions = data.micromarkExtensions ?? [];
  for (let index = before; index < extensions.length; index++) {
    const blocks = { ...extensions[index] };
    delete blocks.text;
    extensions[index] = blocks;
  }
}
