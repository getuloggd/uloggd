import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { lowlight } from "@/shared/text/markdown/highlight";

/**
 * A fenced code block, highlighted as the page highlights it
 * (`shared/text/markdown/highlight.ts`). `language` is the first word of
 * the fence's info string as written, or null; a block with no language we
 * know is shown plain. Three Enters at the end leave it, as in Discord.
 *
 * A spoiler can cover a code block (`||Plot:\n```...```\nShe dies.||`), so
 * the block takes the spoiler mark where the dialect has one
 * (`extensionsFor`); nothing else formats code.
 */
export const RichCodeBlock = CodeBlockLowlight.configure({
  lowlight,
  defaultLanguage: null,
  exitOnTripleEnter: true,
});
