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
 * a card fill, a margin); these utilities outrank it, since prose is a
 * component, so the frame is this one. A table wider than its frame scrolls
 * inside it, and a long word in a note breaks rather than widening a column.
 */
export const referenceFrameClass =
  "my-3 overflow-x-auto rounded-12 border border-line";
export const referenceTableClass =
  "my-0 w-full border-collapse border-0 text-13";
export const referenceHeadCellClass = cn(
  eyebrowClass,
  "border-b border-line px-3 py-2.25 text-left align-top",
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
