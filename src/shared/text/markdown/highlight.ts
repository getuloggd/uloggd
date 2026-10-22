import type { Root } from "hast";
import { createLowlight } from "lowlight";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import lua from "highlight.js/lib/languages/lua";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

/**
 * Code highlighting for the rich text editor's code blocks and for the page
 * that shows them (docs/architecture/rich-text.md, section 3), so a block
 * reads the same while it is written and once it is posted.
 *
 * The languages people here paste: game scripts and mods (Lua, C#, C++,
 * C, Java, Python, Rust), configuration files (INI and TOML, JSON, YAML,
 * XML), the web (JavaScript, TypeScript, CSS, HTML through XML), shell and
 * SQL. Each one's aliases come with it (`js`, `ts`, `sh`, `py`, `cs`,
 * `html`, `yml`, `toml`...). Plain text is one too, so ```text is a name.
 */
const base = createLowlight({
  bash,
  c,
  cpp,
  csharp,
  css,
  ini,
  java,
  javascript,
  json,
  lua,
  plaintext,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
});

/** The code itself, as one text: what a block without a language shows. */
function plain(value: string): Root {
  return {
    type: "root",
    children: [{ type: "text", value }],
    data: { language: undefined, relevance: 0 },
  };
}

/**
 * The shared lowlight. A block whose fence names no language we know is
 * shown as plain text instead of guessed at: guessing over these languages
 * coloured a sentence or a list of names as if it were code, and differently
 * as the text grew while it was typed. The editor's code block
 * (`CodeBlockLowlight`) guesses through `highlightAuto` when it has no
 * language, which is why that answer is plain here.
 */
export const lowlight = { ...base, highlightAuto: plain };

/** The languages highlighted, by name; `codeLanguage` also reads aliases. */
export const HIGHLIGHT_LANGUAGES: readonly string[] = base.listLanguages();

/**
 * A fence's language as the highlighter knows it, from the first word of its
 * info string, or null when it names none we highlight.
 */
export function codeLanguage(info: string | null | undefined) {
  const name = info?.trim().split(/\s+/, 1)[0]?.toLowerCase();
  return name && base.registered(name) ? name : null;
}

/** The code as a hast tree: highlighted in its language, or plain text. */
export function highlightCode(
  value: string,
  language: string | null | undefined,
): Root {
  const name = codeLanguage(language);
  return name ? base.highlight(name, value) : plain(value);
}
