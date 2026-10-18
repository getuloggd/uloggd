import { Fragment } from "react";
import { CodeBlock, Pre } from "fumadocs-ui/components/codeblock";
import { say, type Endpoint, type Param } from "@/features/docs/api-reference";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { getSiteConfig } from "@/shared/constants/site-config";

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
    <div className="docs-params">
      <h4>{title}</h4>
      <div className="docs-table-wrap">
        <table>
          <thead>
            <tr>
              <th>{tri(lang, "Campo", "Field", "Campo")}</th>
              <th>{tri(lang, "Tipo", "Type", "Tipo")}</th>
              <th>{tri(lang, "Observações", "Notes", "Notas")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <td>
                  <code>{row.name}</code>
                  {row.required && (
                    <b className="docs-required">
                      {tri(lang, "obrigatório", "required", "obligatorio")}
                    </b>
                  )}
                </td>
                <td>{row.type}</td>
                <td>{say(lang, row.note)}</td>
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
 * one page of examples.
 */
function ExampleCode({ text }: { text: string }) {
  return (
    <CodeBlock className="my-0">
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
