import {
  BUCKETS,
  ERROR_CODES,
  RESOURCES,
  say,
  type Endpoint,
  type Text,
} from "@/features/docs/api-reference";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export type ReferenceTable = { head: string[]; rows: (string | number)[][] };

/** Every scope a key may hold, and the resource it opens. */
export function scopeTable(lang: UiLang): ReferenceTable {
  const seen = new Map<string, Text>();
  for (const resource of RESOURCES)
    for (const endpoint of resource.endpoints)
      if (endpoint.scope && !seen.has(endpoint.scope))
        seen.set(endpoint.scope, resource.title);
  return {
    head: [
      tri(lang, "Escopo", "Scope", "Permiso"),
      tri(lang, "Alcança", "Covers", "Alcanza"),
    ],
    rows: [...seen].map(([scope, title]) => [scope, say(lang, title)]),
  };
}

export function limitTable(lang: UiLang): ReferenceTable {
  return {
    head: [
      tri(lang, "Cota", "Allowance", "Cuota"),
      tri(lang, "Por hora", "Per hour", "Por hora"),
      tri(lang, "Alcança", "Covers", "Alcanza"),
    ],
    rows: BUCKETS.map((one) => [one.name, one.ceiling, say(lang, one.note)]),
  };
}

export function errorTable(lang: UiLang): ReferenceTable {
  return {
    head: [
      tri(lang, "Código", "Code", "Código"),
      tri(lang, "Status", "Status", "Estado"),
      tri(lang, "Significa", "Means", "Significa"),
    ],
    rows: ERROR_CODES.map((one) => [one.code, one.status, say(lang, one.note)]),
  };
}

// ---- The same reference as Markdown, for a page copied as text. ----

const cell = (value: string | number) =>
  String(value).replace(/\|/g, "\|").replace(/\n/g, " ");

export function tableMarkdown({ head, rows }: ReferenceTable) {
  return [
    `| ${head.map(cell).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map(
      (row) =>
        `| ${row.map((value, column) => (column === 0 ? `\`${cell(value)}\`` : cell(value))).join(" | ")} |`,
    ),
  ].join("\n");
}

function endpointMarkdown(lang: UiLang, endpoint: Endpoint) {
  const lines = [`### \`${endpoint.method} ${endpoint.path}\``, ""];
  lines.push(
    `${tri(lang, "Escopo", "Scope", "Permiso")}: ${endpoint.scope ? `\`${endpoint.scope}\`` : tri(lang, "nenhum", "none", "ninguno")} · ${tri(lang, "Cota", "Allowance", "Cuota")}: \`${endpoint.bucket}\``,
    "",
    say(lang, endpoint.summary),
  );
  for (const [label, params] of [
    [tri(lang, "Consulta", "Query", "Consulta"), endpoint.query],
    [tri(lang, "Corpo", "Body", "Cuerpo"), endpoint.body],
  ] as const)
    if (params?.length)
      lines.push(
        "",
        `**${label}**`,
        "",
        ...params.map(
          (param) =>
            `- \`${param.name}\` (${param.type}${param.required ? `, ${tri(lang, "obrigatório", "required", "obligatorio")}` : ""}): ${say(lang, param.note)}`,
        ),
      );
  if (endpoint.example)
    lines.push("", "```json", endpoint.example.trim(), "```");
  return lines.join("\n");
}

export function resourceMarkdown(lang: UiLang, slug: string) {
  const resource = RESOURCES.find((one) => one.slug === slug);
  if (!resource) return "";
  // The blurb is the page's description, already at the top of the text.
  return resource.endpoints
    .map((endpoint) => endpointMarkdown(lang, endpoint))
    .join("\n\n");
}

/**
 * A page's Markdown with the reference components drawn as text: the
 * endpoints and the tables the page shows, instead of tags no reader of
 * plain text could open.
 */
export function expandReference(lang: UiLang, markdown: string) {
  return markdown
    .replace(/<Resource\s+slug="([^"]+)"\s*\/>/g, (_, slug: string) =>
      resourceMarkdown(lang, slug),
    )
    .replace(/<ScopeTable\s*\/>/g, () => tableMarkdown(scopeTable(lang)))
    .replace(/<LimitTable\s*\/>/g, () => tableMarkdown(limitTable(lang)))
    .replace(/<ErrorTable\s*\/>/g, () => tableMarkdown(errorTable(lang)))
    .replace(/\n{3,}/g, "\n\n");
}
