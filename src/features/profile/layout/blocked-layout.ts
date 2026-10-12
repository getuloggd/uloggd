import type {
  BlockType,
  LayoutColumn,
  LayoutSection,
  ProfileLayout,
} from "./layout-blocks";
import { GRID_COLUMNS } from "./profile-layout";

/** What a profile shows to somebody on either side of a block. */
const BLOCKED_SHOWS = new Set<BlockType>(["identity", "shortcuts"]);

/**
 * The columns that are left, widened back to the whole row in proportion to
 * the spans they had, so what is drawn is still a section the grid knows how
 * to lay out (3 + 3 of a 3/6/3 row become 6 + 6, a lone column takes all 12).
 * What rounding leaves over goes to the widest.
 */
function refill(columns: LayoutColumn[]): LayoutColumn[] {
  const total = columns.reduce((sum, column) => sum + column.span, 0);
  if (total === GRID_COLUMNS) return columns;
  const spans = columns.map((column) =>
    Math.floor((column.span * GRID_COLUMNS) / total),
  );
  let rest = GRID_COLUMNS - spans.reduce((sum, span) => sum + span, 0);
  while (rest-- > 0) spans[spans.indexOf(Math.max(...spans))]++;
  return columns.map((column, index) => ({ ...column, span: spans[index] }));
}

/**
 * When either side blocked the other, the profile is its header (with the
 * shortcuts that sit with it) and a notice, as it always was: the layout
 * keeps those blocks where the owner put them and drops everything else,
 * along with the columns and sections that end up empty, so nothing draws an
 * empty box or a gap. A canvas keeps only the elements embedding one of
 * those blocks (its pictures and words are the owner's content too) and
 * goes when none is left. The result is still a valid layout.
 */
export function blockedLayout(layout: ProfileLayout): ProfileLayout {
  return {
    ...layout,
    sections: layout.sections.flatMap((section): LayoutSection[] => {
      if (section.kind === "canvas") {
        const elements = section.elements.filter(
          (element) =>
            element.type === "block" &&
            BLOCKED_SHOWS.has(element.config.block.type),
        );
        return elements.length ? [{ ...section, elements }] : [];
      }
      const columns = section.columns
        .map((column) => ({
          ...column,
          blocks: column.blocks.filter((block) =>
            BLOCKED_SHOWS.has(block.type),
          ),
        }))
        .filter((column) => column.blocks.length);
      return columns.length ? [{ ...section, columns: refill(columns) }] : [];
    }),
  };
}
