import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import { unified, type Processor } from "unified";
import {
  compactRemarkPlugins,
  compactSanitizeSchema,
  processCompactContent,
  rehypeDropRaw,
} from "../compact";
import { DIALECTS, type DialectName } from "../dialects";
import {
  processContent,
  remarkBlockDirectives,
  remarkPlugins,
  reviewSanitizeSchema,
  sanitizeSchema,
} from "../pipeline";
import { rehypeSpoilerMarks } from "../spoiler-syntax";

/**
 * A text read the way its page reads it (docs/architecture/rich-text.md,
 * section 2, "Parsing", step 3): the renderer's own steps from `pipeline.ts`
 * (or `compact.ts`) up to the tree the sanitizer is given, and that tree
 * sanitized as the page sanitizes it. Internal to the codec.
 */

export type HastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: { start?: { offset?: number }; end?: { offset?: number } };
  data?: unknown;
};

export type Reading = {
  /** The text after the renderer's preparation (`processContent`). */
  processed: string;
  /** The tree before the sanitizer: what the codec maps. */
  tree: HastNode;
};

type Renderer = "review" | "showcase" | "compact";

export const rendererOf = (dialect: DialectName): Renderer =>
  DIALECTS[dialect].renderer;

const readers = new Map<string, Processor>();
const sanitizers = new Map<string, Processor>();
const parsers = new Map<string, Processor>();

function reader(dialect: DialectName) {
  const renderer = rendererOf(dialect);
  const key = renderer === "compact" ? dialect : renderer;
  let processor = readers.get(key);
  if (!processor) {
    processor = (renderer === "compact"
      ? unified()
          .use(remarkParse)
          .use(compactRemarkPlugins(dialect))
          .use(remarkRehype, { allowDangerousHtml: true })
          .use(rehypeSpoilerMarks as never)
          .use(rehypeDropRaw as never)
      : unified()
          .use(remarkParse)
          .use(remarkPlugins as never[])
          .use(remarkRehype, { allowDangerousHtml: true })
          .use(rehypeSpoilerMarks as never)
          .use(rehypeRaw)
    ).freeze() as unknown as Processor;
    readers.set(key, processor);
  }
  return processor;
}

/** The sanitize schema the page uses for a dialect. */
export function schemaOf(dialect: DialectName) {
  const renderer = rendererOf(dialect);
  return renderer === "compact"
    ? compactSanitizeSchema
    : renderer === "review"
      ? reviewSanitizeSchema
      : sanitizeSchema;
}

/** The text prepared and read into the tree the sanitizer gets. */
export function readText(text: string, dialect: DialectName): Reading {
  const renderer = rendererOf(dialect);
  const processed =
    renderer === "compact"
      ? processCompactContent(text, dialect)
      : processContent(text, renderer);
  const processor = reader(dialect);
  const tree = processor.runSync(
    processor.parse(processed),
    processed,
  ) as unknown as HastNode;
  return { processed, tree };
}

/** The tree as the page draws it: sanitized (emoji are left as text). */
export function sanitized(tree: HastNode, dialect: DialectName): HastNode {
  const key = rendererOf(dialect);
  let processor = sanitizers.get(key);
  if (!processor) {
    processor = unified()
      .use(rehypeSanitize, schemaOf(dialect) as never)
      .freeze() as unknown as Processor;
    sanitizers.set(key, processor);
  }
  return processor.runSync(structuredClone(tree) as never) as HastNode;
}

/**
 * The parser that finds a text's blocks (step 1): remark-parse with the
 * dialect's syntax and nothing that transforms the tree.
 */
export function blockParser(dialect: DialectName) {
  const renderer = rendererOf(dialect);
  const key = renderer === "compact" ? dialect : "full";
  let processor = parsers.get(key);
  if (!processor) {
    processor = (renderer === "compact"
      ? unified()
          .use(remarkParse)
          .use(compactRemarkPlugins(dialect).slice(0, 1))
      : unified()
          .use(remarkParse)
          .use(remarkGfm)
          .use(remarkBlockDirectives as never)
    ).freeze() as unknown as Processor;
    parsers.set(key, processor);
  }
  return processor;
}

/**
 * A tree as a comparable string: no positions and no parser data, and the
 * spoiler groups numbered by where each first appears (a text read in
 * pieces numbers its groups from zero in each piece), or left out.
 */
export function treeKey(
  node: HastNode | HastNode[],
  groups: "renumber" | "drop" = "renumber",
) {
  const numbers = new Map<string, number>();
  const clean = (value: HastNode): unknown => {
    const out: Record<string, unknown> = { type: value.type };
    if (value.tagName !== undefined) out.tagName = value.tagName;
    if (value.value !== undefined) out.value = value.value;
    if (value.properties) {
      const properties = { ...value.properties };
      if (value.tagName === "spoiler" && "group" in properties) {
        if (groups === "drop") delete properties.group;
        else {
          const group = String(properties.group);
          if (!numbers.has(group)) numbers.set(group, numbers.size);
          properties.group = String(numbers.get(group));
        }
      }
      out.properties = properties;
    }
    if (value.children) out.children = value.children.map(clean);
    return out;
  };
  return JSON.stringify(Array.isArray(node) ? node.map(clean) : clean(node));
}
