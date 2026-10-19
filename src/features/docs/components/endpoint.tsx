import { Fragment } from "react";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { say, type Endpoint, type Param } from "@/features/docs/api-reference";
import {
  referenceCellClass,
  referenceFrameClass,
  referenceHeadCellClass,
  referenceTableClass,
} from "@/features/docs/components/tables";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { getSiteConfig } from "@/shared/constants/site-config";
import { cn } from "@/shared/utils/utils";

/**
 * A cell when its row is stacked (below): a part of the row's line, with
 * no column edge or padding of its own.
 */
const stackedCellClass =
  "@max-[30rem]/params:block @max-[30rem]/params:border-0 @max-[30rem]/params:p-0";

/**
 * An endpoint's parameters: the reference's table where its frame has room
 * for three columns, and below 480px of frame (a phone, or the column beside
 * the docs' sidebar on a tablet) each parameter as a block of its own: the
 * name, whether it is required and its type on one line, the note under
 * them across the whole width. As a table there, the name column kept the
 * name and "obrigatório" on one line and the notes were cut at the frame,
 * readable only by scrolling a table that gave no sign it scrolled. The
 * frame is the container, so it is its own width that decides, whatever
 * the page around it. Every part names its table role: WebKit drops a
 * table's semantics once CSS draws it as a block or a flex row, and a
 * screen reader then read the hidden header as a stray line of words
 * rather than as the columns' names.
 */
function Params({
  title,
  rows,
  lang,
}: {
  title: string;
  rows: Param[];
  lang: UiLang;
}) {
  return (
    <div>
      <h4>{title}</h4>
      <div className={cn(referenceFrameClass, "@container/params")}>
        <table
          role="table"
          className={cn(referenceTableClass, "@max-[30rem]/params:block")}
        >
          {/* Stacked, the rows say what each part is without a header; it
              stays for a screen reader. */}
          <thead role="rowgroup" className="@max-[30rem]/params:sr-only">
            <tr role="row">
              <th role="columnheader" className={referenceHeadCellClass}>
                {tri(lang, "Campo", "Field", "Campo")}
              </th>
              <th role="columnheader" className={referenceHeadCellClass}>
                {tri(lang, "Tipo", "Type", "Tipo")}
              </th>
              <th role="columnheader" className={referenceHeadCellClass}>
                {tri(lang, "Observações", "Notes", "Notas")}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="@max-[30rem]/params:block">
            {rows.map((row) => (
              <tr
                key={row.name}
                role="row"
                className="@max-[30rem]/params:flex @max-[30rem]/params:flex-wrap @max-[30rem]/params:items-baseline @max-[30rem]/params:gap-x-2.5 @max-[30rem]/params:gap-y-1.5 @max-[30rem]/params:border-b @max-[30rem]/params:border-line @max-[30rem]/params:px-3 @max-[30rem]/params:py-2.5 @max-[30rem]/params:last:border-b-0"
              >
                <td
                  role="cell"
                  className={cn(referenceCellClass, stackedCellClass)}
                >
                  <code>{row.name}</code>
                  {row.required && (
                    <b className="ml-1.5 text-9 font-[650] tracking-[0.04em] text-brand-bright uppercase">
                      {tri(lang, "obrigatório", "required", "obligatorio")}
                    </b>
                  )}
                </td>
                <td
                  role="cell"
                  className={cn(
                    referenceCellClass,
                    "whitespace-nowrap",
                    stackedCellClass,
                    "@max-[30rem]/params:text-dim",
                  )}
                >
                  {row.type}
                </td>
                <td
                  role="cell"
                  className={cn(
                    referenceCellClass,
                    "wrap-anywhere",
                    stackedCellClass,
                    "@max-[30rem]/params:basis-full",
                  )}
                >
                  {say(lang, row.note)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * An address that may break after any of its slashes, so the longest
 * ("/api/v1/account/apps/{id}/arcade/releases/{rid}/withdraw") wraps on a
 * phone between its parts instead of widening the card.
 */
function BreakablePath({ path }: { path: string }) {
  return path.split("/").map((part, index) => (
    <Fragment key={index}>
      {index > 0 && "/"}
      {index > 1 && <wbr />}
      {part}
    </Fragment>
  ));
}

/**
 * The example in the docs' own code block, the frame, the copy button and
 * the scroll of the fenced blocks in the guides. Each line is a `line` span,
 * as Shiki writes a fenced block, so the frame's padding and empty lines
 * apply the same way; the newlines between them keep the copied text whole.
 * It is not highlighted: that would bring Shiki into the server bundle for
 * one page of examples. A guide's block is the panel on the page; this one
 * sits inside the endpoint's card, itself the panel, so it takes the inset
 * well a code block has inside a card elsewhere on the site (Markdown's),
 * without the drop shadow fumadocs gives a block: a well is sunk into the
 * card, and a shadow under it drew it lifted off the card instead.
 */
function ExampleCode({ text }: { text: string }) {
  return (
    <CodeBlock className="my-0 bg-inset shadow-none">
      <Pre>
        <code>
          {text.split("\n").map((line, index) => (
            <Fragment key={index}>
              {index > 0 && "\n"}
              <span className="line">{line}</span>
            </Fragment>
          ))}
        </code>
      </Pre>
    </CodeBlock>
  );
}

export function EndpointCard({
  endpoint,
  lang,
}: {
  endpoint: Endpoint;
  lang: UiLang;
}) {
  return (
    <article
      className="docs-endpoint rounded-12 border border-line bg-panel px-5 py-4.5"
      id={endpoint.path}
    >
      <header>
        <span data-method={endpoint.method}>{endpoint.method}</span>
        <code>
          <BreakablePath path={endpoint.path} />
        </code>
      </header>
      <p>{say(lang, endpoint.summary)}</p>
      <p className="docs-endpoint-meta">
        {endpoint.scope ? (
          <>
            {tri(lang, "Escopo", "Scope", "Permiso")}{" "}
            <code>{endpoint.scope}</code>
          </>
        ) : (
          tri(lang, "Não exige escopo", "No scope required", "No exige permiso")
        )}
        {" · "}
        {tri(
          lang,
          "Conta na cota",
          "Counted against the",
          "Cuenta en la cuota",
        )}{" "}
        <code>{endpoint.bucket}</code>
        {tri(lang, "", " allowance", "")}
      </p>
      {endpoint.query && (
        <Params
          title={tri(lang, "Parâmetros", "Query", "Parámetros")}
          rows={endpoint.query}
          lang={lang}
        />
      )}
      {endpoint.body && (
        <Params
          title={tri(lang, "Corpo", "Body", "Cuerpo")}
          rows={endpoint.body}
          lang={lang}
        />
      )}
      {endpoint.example && (
        // docs-example is the hook search.spec.ts finds the example by.
        <div className="docs-example">
          <h4>{tri(lang, "Exemplo", "Example response", "Ejemplo")}</h4>
          <ExampleCode
            text={endpoint.example.replaceAll(
              "{{siteUrl}}",
              getSiteConfig().siteUrl,
            )}
          />
        </div>
      )}
    </article>
  );
}
