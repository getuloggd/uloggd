import remarkDirective from "remark-directive";

/*
 * The full renderers' directives, on their own so the compact field's live
 * formatting (`source-reading.ts`) reads a journal note's `:::` lines as
 * the page does without carrying the rest of `pipeline.ts`.
 */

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
