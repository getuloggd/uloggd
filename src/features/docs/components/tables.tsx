import {
  errorTable,
  limitTable,
  scopeTable,
} from "@/features/docs/reference-tables";
import { eyebrowClass } from "@/components/ui/eyebrow";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/*
 * The reference's tables, one look wherever they sit: the guides' scopes,
 * allowances and errors here, and every endpoint's parameters (endpoint.tsx).
 * They sit inside fumadocs' prose, which draws a table of its own (an edge,
 * rounded corners, a grey head, a margin), so the frame is this one. Prose
 * is a utility of the same build and the same weight as these, placed after
 * the margins and before the rest: the edge, the corners and the padding
 * here win by order, but its 2em margin won over `my-0` and left an empty
 * band inside the frame, above the head and under the last row. The margin
 * is therefore set from inside prose, one class heavier. The table has no
 * corners of its own, so its head runs into the frame's and is clipped by
 * them, in the site's raised step rather than fumadocs' grey: one frame with
 * its head, not a second rounded box inside it. A table wider than its frame
 * scrolls inside it, and a long word in a note breaks rather than widening
 * a column.
 */
export const referenceFrameClass =
  "my-3 overflow-x-auto rounded-12 border border-line";
export const referenceTableClass =
  "w-full border-collapse rounded-none border-0 text-13 [.prose_&]:my-0";
export const referenceHeadCellClass = cn(
  eyebrowClass,
  "border-b border-line bg-raised px-3 py-2.25 text-left align-top",
);
export const referenceCellClass =
  "border-b border-line px-3 py-2.25 text-left align-top [tr:last-child>&]:border-b-0";

function Table({
  head,
  rows,
}: {
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className={referenceFrameClass}>
      <table className={referenceTableClass}>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} className={referenceHeadCellClass}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((cell, column) => (
                <td
                  key={column}
                  className={cn(
                    referenceCellClass,
                    column > 0 && "wrap-anywhere",
                  )}
                >
                  {column === 0 ? <code>{cell}</code> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Every scope a key may hold, and the resource it opens. */
export function ScopeTable({ lang }: { lang: UiLang }) {
  return <Table {...scopeTable(lang)} />;
}

export function LimitTable({ lang }: { lang: UiLang }) {
  return <Table {...limitTable(lang)} />;
}

export function ErrorTable({ lang }: { lang: UiLang }) {
  return <Table {...errorTable(lang)} />;
}
