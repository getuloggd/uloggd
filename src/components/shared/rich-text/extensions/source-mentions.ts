import { Extension } from "@tiptap/core";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";

/**
 * The `@` people list in the compact field (docs/architecture/rich-text.md,
 * section 5): the suggestion plugin on its own, since the field's text has
 * no mention node to carry it. What picking writes is the name as text
 * (`sourceMentionOptions`), which the live formatting draws as a mention.
 */
export const SourceMentions = Extension.create<{
  suggestion: Omit<SuggestionOptions, "editor"> | null;
}>({
  name: "sourceMentions",

  addOptions() {
    return { suggestion: null };
  },

  addProseMirrorPlugins() {
    const { suggestion } = this.options;
    return suggestion
      ? [Suggestion({ editor: this.editor, ...suggestion })]
      : [];
  },
});
