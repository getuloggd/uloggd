import {
  errorTable,
  limitTable,
  scopeTable,
} from "@/features/docs/reference-tables";
import type { UiLang } from "@/shared/i18n/ui-text";

function Table({
  head,
  rows,
}: {
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="docs-table-wrap">
      <table>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((cell, column) => (
                <td key={column}>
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
