/**
 * The game adapter: a catalogue row as a Qirvox document.
 *
 * The engine knows nothing about games. The product's rules for them live
 * here and reach it as two numbers, the same rules today's PostgreSQL search
 * applies (src/integrations/catalog-postgres/search-provider.ts):
 *
 * - prior, 0..1: the catalogue relevance score (completeness, type, IGDB
 *   attention; db/catalog/0004) plus uloggd's own popularity, bounded the
 *   way search bounds it (at most a tenth, half of it at 1,500).
 * - visibility: normal and established games with a cover appear for any
 *   match; obscure ones with a cover only while those do not fill the page;
 *   noise and games without a cover only on an exact name.
 *
 * Aliases that are executable names ("re4.exe") are left out: a file name,
 * not a name anyone types, and 85k of the catalogue's 208k aliases.
 */

export type CatalogGameRow = {
  id: string;
  name: string;
  aliases: string[] | null;
  tier: number;
  relevance: number;
  cover_image_id: string | null;
  deleted: boolean;
};

export type QirvoxDocument = {
  id: string;
  kind: string;
  fields: { name: string; text: string }[];
  aliases: string[];
  rank: { prior: number; visibility: "normal" | "fallback" | "exact_only" };
};

const EXECUTABLE = /\.(exe|app|bat|sh|x86_64|bin)$/i;

export function gameDocument(
  row: CatalogGameRow,
  popularity = 0,
): QirvoxDocument | null {
  if (row.deleted || !row.name.trim()) return null;
  const community = (0.1 * popularity) / (popularity + 1500);
  const prior = Math.min(1, Math.max(0, row.relevance / 100 + community));
  const visibility =
    row.cover_image_id && row.tier >= 2
      ? "normal"
      : row.cover_image_id && row.tier === 1
        ? "fallback"
        : "exact_only";
  return {
    id: row.id,
    kind: "game",
    fields: [{ name: "name", text: row.name }],
    aliases: (row.aliases ?? []).filter(
      (alias) => alias.trim() && !EXECUTABLE.test(alias.trim()),
    ),
    rank: { prior: Math.round(prior * 10000) / 10000, visibility },
  };
}
