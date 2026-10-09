import { defineConfig, defineDocs } from "fumadocs-mdx/config";

// The processed Markdown of each page is kept in the build, so the docs can
// hand a page over as text ("Copiar página", "Ver como Markdown") without
// reading content/ at runtime, which a deploy does not carry.
export const docs = defineDocs({
  dir: "content/docs",
  docs: { postprocess: { includeProcessedMarkdown: true } },
});

export default defineConfig();
