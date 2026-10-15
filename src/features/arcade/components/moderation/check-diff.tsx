"use client";

import {
  ArrowLeftRight,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadeCheckDiff,
  ArcadeCheckRef,
  ArcadeCheckSide,
  ScriptHash,
} from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import {
  consoleButtonClass,
  consoleEyebrowClass,
} from "@/features/moderation/components/console-classes";
import { ConsoleSelect } from "@/features/moderation/components/console-select";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { useNow } from "@/shared/hooks/use-now";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { asciiUrl, cappedText, checkErrorLabel } from "./arcade-labels";
import {
  arcadeFailure,
  readArcadeCheckDiff,
  type ArcadeFailure,
} from "./arcade-request";
import { CheckDiffSkeleton } from "./arcade-skeletons";
import {
  CheckFold,
  GATE_LABELS,
  NETWORK_LABELS,
  SIGNAL_ROWS,
  signalValue,
  type CheckCopy,
} from "./check-result";
import {
  HEADLINE_TONE,
  checkOptionLabel,
  checkRefOf,
  checkSideLabel,
  diffChecks,
  diffHeadline,
  type CheckDiffModel,
  type DiffHeadline,
  type DiffMark,
  type DiffNote,
  type DiffRow,
  type DiffRowKey,
  type ScriptDiffItem,
} from "./check-diff-rules";

/**
 * "O que mudou": two checks of a game side by side, older on the left and
 * newer on the right, for the review item and the published game. The pair
 * starts as the database picks it (the newest check against the approval's,
 * or the submission's, or the one before) and staff may pick either side.
 *
 * Everything on either side came from the developer's site, so every value
 * is React text only, capped, with hosts in ASCII and URLs as the parser
 * writes them. None of it goes into a link, an attribute, a tooltip or a
 * menu option, and nothing here links to the developer's origin.
 */

/** How many values of a set are listed before the rest is only counted. */
const ITEMS_MAX = 50;
/** How many summary pills show before "+N". */
const HEADLINE_MAX = 6;

const HEADLINE_COPY: Record<DiffHeadline, CheckCopy> = {
  stopped_passing: ["Deixou de passar", "Stopped passing", "Dejó de pasar"],
  passing_again: ["Voltou a passar", "Passing again", "Vuelve a pasar"],
  new_tracker: ["Rastreador novo", "New tracker", "Rastreador nuevo"],
  new_undeclared: [
    "Origem não declarada nova",
    "New undeclared origin",
    "Origen no declarado nuevo",
  ],
  new_origins: ["Origens novas", "New origins", "Orígenes nuevos"],
  new_form: ["Formulário novo", "New form", "Formulario nuevo"],
  more_sensitive_fields: [
    "Mais campos de senha ou pagamento",
    "More password or payment fields",
    "Más campos de contraseña o pago",
  ],
  new_clickfix: [
    "Instrução de comando nova",
    "New command instructions",
    "Instrucción de comando nueva",
  ],
  lookalike: [
    "Passou a parecer o uloggd",
    "Now looks like uloggd",
    "Ahora se parece a uloggd",
  ],
  changed_since_review: [
    "Alterado desde a revisão",
    "Changed since review",
    "Cambiado desde la revisión",
  ],
  page_changed: ["Página mudou", "Page changed", "La página cambió"],
  scripts_changed: [
    "Scripts mudaram",
    "Scripts changed",
    "Los scripts cambiaron",
  ],
  provider_and_key: [
    "Provedor e chave TLS mudaram",
    "Provider and TLS key changed",
    "Cambiaron el proveedor y la clave TLS",
  ],
  provider: ["Provedor mudou", "Provider changed", "Cambió el proveedor"],
  other_origin: ["Outra origem", "Another origin", "Otro origen"],
  network_changed: ["Rede mudou", "Network changed", "La red cambió"],
};

const NOTE_COPY: Record<DiffNote, CheckCopy> = {
  hides_live: [
    "Num jogo no ar, isto esconde o jogo até uma re-revisão passar.",
    "On a live game, this hides it until a re-review passes.",
    "En un juego en vivo, esto lo oculta hasta que pase una nueva revisión.",
  ],
  make_live_refuses: [
    "Tornar ao vivo recusa um provedor diferente do da aprovação.",
    "Making live refuses a provider other than the approval's.",
    "Publicar rechaza un proveedor distinto del de la aprobación.",
  ],
  renewal: [
    "Renovar o certificado costuma trocar a chave.",
    "Renewing a certificate often changes the key.",
    "Renovar el certificado suele cambiar la clave.",
  ],
  unchanged_for_checker: [
    "Inalterado para o verificador",
    "Unchanged for the checker",
    "Sin cambios para el verificador",
  ],
  not_read: [
    "Não lido nesta verificação",
    "Not read by this check",
    "No leído en esta verificación",
  ],
  not_recorded: [
    "Não registrado nesta verificação",
    "Not recorded by this check",
    "No registrado en esta verificación",
  ],
};

const signalLabel = (key: DiffRowKey) =>
  SIGNAL_ROWS.find((one) => one.key === key)?.label;

/** A row's name: the check's own labels where it has them. */
function rowLabel(key: DiffRowKey, lang: UiLang) {
  const copy: CheckCopy | undefined = (() => {
    switch (key) {
      case "entry_url":
        return ["URL de entrada", "Entry URL", "URL de entrada"];
      case "declared_origins":
        return [
          "Terceiros declarados",
          "Declared third parties",
          "Terceros declarados",
        ];
      case "proof_ok":
        return GATE_LABELS.proof;
      case "redirect_ok":
        return GATE_LABELS.redirect;
      case "framing_ok":
        return GATE_LABELS.framing;
      case "error":
        return [
          "Erro da verificação",
          "Check error",
          "Error de la verificación",
        ];
      case "data_events":
        return [
          "URL de eventos de dados",
          "Data events URL",
          "URL de eventos de datos",
        ];
      case "status_code":
        return ["Status", "Status", "Status"];
      case "content_type":
        return ["Tipo de conteúdo", "Content type", "Tipo de contenido"];
      case "location":
        return [
          "Destino do redirecionamento",
          "Redirect location",
          "Destino de la redirección",
        ];
      case "x_frame_options":
        return ["X-Frame-Options", "X-Frame-Options", "X-Frame-Options"];
      case "frame_ancestors":
        return ["frame-ancestors", "frame-ancestors", "frame-ancestors"];
      case "entry_sha256":
        return NETWORK_LABELS.page_hash;
      case "script_hashes":
        return ["Hash dos scripts", "Script hashes", "Hash de los scripts"];
      case "provider":
        return NETWORK_LABELS.provider;
      case "tls_spki_sha256":
        return ["SPKI sha256", "SPKI sha256", "SPKI sha256"];
      case "tls_issuer":
        return NETWORK_LABELS.tls_issuer;
      case "cname_chain":
        return NETWORK_LABELS.cname_chain;
      case "hsts":
        return ["HSTS", "HSTS", "HSTS"];
      case "addresses":
        return NETWORK_LABELS.addresses;
      default:
        return signalLabel(key);
    }
  })();
  return copy ? tri(lang, ...copy) : key;
}

function nothing(lang: UiLang) {
  return (
    <span className="font-sans text-12 text-muted">
      {tri(lang, "Nenhum", "None", "Ninguno")}
    </span>
  );
}

function Mono({ children }: { children: ReactNode }) {
  return (
    <span className="font-mono text-12 break-all whitespace-pre-line text-fg">
      {children}
    </span>
  );
}

/** One side's value of a scalar row, read from the side, capped as the check view caps it. */
function scalarCell(key: DiffRowKey, side: ArcadeCheckSide, lang: UiLang) {
  const mono = (value: string | null, max: number) =>
    value ? <Mono>{cappedText(value, max)}</Mono> : nothing(lang);
  switch (key) {
    case "proof_ok":
    case "redirect_ok":
    case "framing_ok":
      return side[key] ? (
        <span className="text-12 font-semibold text-success">
          {tri(lang, "Passou", "Passed", "Aprobada")}
        </span>
      ) : (
        <span className="text-12 font-semibold text-danger">
          {tri(lang, "Falhou", "Failed", "Fallida")}
        </span>
      );
    case "error":
      return side.error ? (
        <span className="text-12 leading-normal text-fg [overflow-wrap:anywhere]">
          {checkErrorLabel(side.error, lang)}
        </span>
      ) : (
        nothing(lang)
      );
    case "data_events": {
      const events = side.data_events;
      if (!events || !events.checked) return nothing(lang);
      return (
        <span className="text-12 leading-normal text-fg [overflow-wrap:anywhere]">
          {events.ok === null
            ? tri(
                lang,
                "Ainda sem julgamento",
                "Not judged yet",
                "Aún sin juzgar",
              )
            : events.ok
              ? tri(lang, "Passou", "Passed", "Aprobada")
              : checkErrorLabel(events.error ?? "", lang)}
        </span>
      );
    }
    case "status_code":
      return mono(
        side.status_code === null ? null : String(side.status_code),
        8,
      );
    case "content_type":
      return mono(side.content_type, 80);
    case "location":
      return mono(side.location ? asciiUrl(side.location) : null, 300);
    case "x_frame_options":
      return mono(side.x_frame_options, 300);
    case "frame_ancestors":
      return mono(side.frame_ancestors, 300);
    case "entry_sha256":
      return mono(side.entry_sha256, 100);
    case "provider":
      return mono(side.provider, 120);
    case "tls_spki_sha256":
      return mono(side.network.tls_spki_sha256, 100);
    case "tls_issuer":
      return mono(side.network.tls_issuer, 200);
    case "hsts":
      return mono(side.network.hsts, 200);
    case "cname_chain":
      return side.network.cname_chain.length ? (
        <Mono>
          {side.network.cname_chain
            .slice(0, ITEMS_MAX)
            .map((host) => cappedText(arcadeAsciiHost(host), 253))
            .join(" → ")}
        </Mono>
      ) : (
        nothing(lang)
      );
    case "entry_url":
      return mono(asciiUrl(side.url), 512);
    default: {
      const signal = SIGNAL_ROWS.find((one) => one.key === key);
      if (!signal) return nothing(lang);
      const { text } = signalValue(side.signals, signal, lang);
      return text ? <Mono>{text}</Mono> : nothing(lang);
    }
  }
}

/** One value of a set row as text a reviewer can trust. */
function itemText(key: DiffRowKey, value: string) {
  switch (key) {
    case "addresses":
      return cappedText(value, 64);
    case "meta_refresh":
      return cappedText(asciiUrl(value), 300);
    case "clickfix":
      return cappedText(value);
    default:
      // Origins: the declared third parties and the signal families.
      return cappedText(arcadeAsciiHost(value), 300);
  }
}

/** The marks an origin carries, as the third parties beside a check show them. */
function MarkPills({ marks, lang }: { marks: DiffMark[]; lang: UiLang }) {
  return (
    <>
      {marks.includes("undeclared") && (
        <span className={statusPillClass({ tone: "warning" })}>
          {tri(lang, "Não declarado", "Undeclared", "No declarado")}
        </span>
      )}
      {marks.includes("tracker") && (
        <span className={statusPillClass({ tone: "danger" })}>
          {tri(
            lang,
            "Rastreador conhecido",
            "Known tracker",
            "Rastreador conocido",
          )}
        </span>
      )}
    </>
  );
}

function unchangedLine(count: number, lang: UiLang) {
  return (
    <li className="text-12 text-muted">
      {tri(
        lang,
        `e mais ${count} sem mudança`,
        `and ${count} unchanged`,
        `y ${count} sin cambios`,
      )}
    </li>
  );
}

/** A changed set: what appeared, then what went, then how many stayed. */
function SetItems({ row, lang }: { row: DiffRow; lang: UiLang }) {
  const added = row.added.slice(0, ITEMS_MAX);
  const removed = row.removed.slice(0, ITEMS_MAX);
  return (
    <ul className="m-0 grid min-w-0 list-none gap-1.5 p-0">
      {added.map((value) => (
        <li
          key={`+${value}`}
          className="flex min-w-0 flex-wrap items-center gap-1.5"
          data-diff-item="added"
        >
          <Plus size={12} className="flex-none text-success" aria-hidden />
          <span className="sr-only">
            {tri(lang, "Apareceu:", "Added:", "Apareció:")}
          </span>
          <Mono>{itemText(row.key, value)}</Mono>
          <span className={statusPillClass({ tone: "brand" })} aria-hidden>
            {tri(lang, "Apareceu", "Added", "Apareció")}
          </span>
          <MarkPills marks={row.marks.get(value) ?? []} lang={lang} />
        </li>
      ))}
      {removed.map((value) => (
        <li
          key={`-${value}`}
          className="flex min-w-0 flex-wrap items-center gap-1.5"
          data-diff-item="removed"
        >
          <Minus size={12} className="flex-none text-muted" aria-hidden />
          <span className="sr-only">
            {tri(lang, "Sumiu:", "Removed:", "Desapareció:")}
          </span>
          <span className="font-mono text-12 break-all text-muted line-through">
            {itemText(row.key, value)}
          </span>
          <span className={statusPillClass()} aria-hidden>
            {tri(lang, "Sumiu", "Removed", "Desapareció")}
          </span>
          <MarkPills marks={row.marks.get(value) ?? []} lang={lang} />
        </li>
      ))}
      {row.same > 0 && unchangedLine(row.same, lang)}
    </ul>
  );
}

/** A set that did not change: its values, once. */
function KeptItems({ row, lang }: { row: DiffRow; lang: UiLang }) {
  if (!row.kept.length) return nothing(lang);
  return (
    <Mono>
      {row.kept
        .slice(0, ITEMS_MAX)
        .map((value) => itemText(row.key, value))
        .join("\n")}
    </Mono>
  );
}

const shortHash = (hash: ScriptHash | null) =>
  hash?.sha256 ? cappedText(hash.sha256.slice(0, 16), 16) : null;

/** The script hashes, script by script, when both checks recorded them. */
function ScriptItems({
  row,
  lang,
  all,
}: {
  row: DiffRow;
  lang: UiLang;
  /** The unchanged row lists every script; a changed one lists the changes. */
  all: boolean;
}) {
  const shown = row.scripts.filter((one) => all || one.change !== "same");
  if (!shown.length) return nothing(lang);
  const word: Record<ScriptDiffItem["change"], CheckCopy | null> = {
    added: ["Apareceu", "Added", "Apareció"],
    removed: ["Sumiu", "Removed", "Desapareció"],
    changed: ["Mudou", "Changed", "Cambió"],
    unread: null,
    same: null,
  };
  return (
    <ul className="m-0 grid min-w-0 list-none gap-1.5 p-0">
      {shown.map((one) => {
        const said = word[one.change];
        return (
          <li
            key={one.url}
            className="flex min-w-0 flex-wrap items-center gap-1.5"
            data-diff-item={one.change}
          >
            {one.change === "added" ? (
              <Plus size={12} className="flex-none text-success" aria-hidden />
            ) : one.change === "removed" ? (
              <Minus size={12} className="flex-none text-muted" aria-hidden />
            ) : one.change === "changed" ? (
              <ArrowLeftRight
                size={12}
                className="flex-none text-warning"
                aria-hidden
              />
            ) : null}
            {said && <span className="sr-only">{tri(lang, ...said)}:</span>}
            <span
              className={cn(
                "font-mono text-12 break-all",
                one.change === "removed"
                  ? "text-muted line-through"
                  : "text-fg",
              )}
            >
              {cappedText(asciiUrl(one.url), 300)}
            </span>
            {said && (
              <span
                className={statusPillClass({
                  tone:
                    one.change === "changed"
                      ? "warning"
                      : one.change === "added"
                        ? "brand"
                        : "neutral",
                })}
                aria-hidden
              >
                {tri(lang, ...said)}
              </span>
            )}
            {one.change === "unread" ? (
              <span className="text-12 text-muted">
                {tri(lang, ...NOTE_COPY.not_read)}
              </span>
            ) : one.change === "changed" ? (
              <span className="font-mono text-11 text-muted">
                {shortHash(one.before)} → {shortHash(one.after)}
              </span>
            ) : (
              shortHash(one.after ?? one.before) && (
                <span className="font-mono text-11 text-muted">
                  {shortHash(one.after ?? one.before)}
                </span>
              )
            )}
          </li>
        );
      })}
      {!all && row.same > 0 && unchangedLine(row.same, lang)}
    </ul>
  );
}

/** One side of the script hashes when the other side never recorded them. */
function ScriptSide({ side, lang }: { side: ArcadeCheckSide; lang: UiLang }) {
  const scripts = side.signals.script_hashes;
  if (scripts === undefined)
    return (
      <span className="text-12 text-muted">
        {tri(lang, ...NOTE_COPY.not_recorded)}
      </span>
    );
  if (!scripts.length) return nothing(lang);
  return (
    <Mono>
      {scripts
        .slice(0, ITEMS_MAX)
        .map((one) =>
          [cappedText(asciiUrl(one.url), 300), shortHash(one)]
            .filter(Boolean)
            .join(" "),
        )
        .join("\n")}
    </Mono>
  );
}

/** Which side a value is, on a phone, where the columns stack. */
function SideLabel({ children }: { children: string }) {
  return (
    <span className="text-10 font-semibold text-muted uppercase sm:hidden">
      {children}
    </span>
  );
}

const ROW_CLASS =
  "grid min-w-0 gap-1 border-b border-line py-2.5 last:border-b-0 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3";

/** One row of the diff, in the listing diff's grid. */
function DiffLine({
  row,
  base,
  head,
  lang,
}: {
  row: DiffRow;
  base: ArcadeCheckSide;
  head: ArcadeCheckSide;
  lang: UiLang;
}) {
  const before = tri(lang, "Antes", "Before", "Antes");
  const after = tri(lang, "Depois", "After", "Después");
  const code = row.headline[0];
  // A set, and the scripts when both checks recorded them, list their
  // values across both columns: what appeared and what went, each marked.
  const spans =
    row.kind === "set" || (row.kind === "scripts" && row.missing === null);
  return (
    <div
      className={ROW_CLASS}
      data-diff-row={row.key}
      data-changed={row.changed || undefined}
    >
      {/* At the row's top, with the values, as the listing diff draws it. */}
      <dt className="flex min-w-0 flex-wrap items-center gap-1.5 self-start text-12 text-muted">
        {rowLabel(row.key, lang)}
        {row.changed && (
          <span
            className={statusPillClass({
              tone: code ? HEADLINE_TONE[code] : row.tone,
            })}
          >
            {code
              ? tri(lang, ...HEADLINE_COPY[code])
              : tri(lang, "Mudou", "Changed", "Cambió")}
          </span>
        )}
      </dt>
      {spans ? (
        <dd className="m-0 grid min-w-0 gap-0.5 sm:col-span-2">
          {row.kind === "scripts" ? (
            <ScriptItems row={row} lang={lang} all={!row.changed} />
          ) : row.changed ? (
            <SetItems row={row} lang={lang} />
          ) : (
            <KeptItems row={row} lang={lang} />
          )}
        </dd>
      ) : (
        <>
          <dd className="m-0 grid min-w-0 gap-0.5">
            <SideLabel>{before}</SideLabel>
            {row.kind === "scripts" ? (
              <ScriptSide side={base} lang={lang} />
            ) : (
              scalarCell(row.key, base, lang)
            )}
          </dd>
          <dd className="m-0 grid min-w-0 gap-0.5">
            <SideLabel>{after}</SideLabel>
            {row.kind === "scripts" ? (
              <ScriptSide side={head} lang={lang} />
            ) : (
              scalarCell(row.key, head, lang)
            )}
          </dd>
        </>
      )}
      {/* The scripts say theirs beside the script or the side it is about. */}
      {row.kind !== "scripts" &&
        row.notes.map((note) => (
          <dd
            key={note}
            className="m-0 text-12 leading-normal text-muted sm:col-span-2 sm:col-start-2"
            data-diff-note={note}
          >
            {tri(lang, ...NOTE_COPY[note])}
          </dd>
        ))}
    </div>
  );
}

/** Which check each column is, and when it ran. */
function Columns({
  base,
  head,
  releaseId,
  lang,
}: {
  base: ArcadeCheckSide;
  head: ArcadeCheckSide;
  releaseId: string;
  lang: UiLang;
}) {
  const side = (one: ArcadeCheckSide) => (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <span className="min-w-0 truncate">
        {checkSideLabel(one, releaseId, lang)}
      </span>
      <ModerationTime
        value={one.checked_at}
        lang={lang}
        className="font-medium tracking-normal normal-case"
      />
    </span>
  );
  return (
    <div className="hidden min-w-0 gap-3 text-11 font-semibold tracking-[0.04em] text-muted uppercase sm:grid sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
      <span />
      {side(base)}
      {side(head)}
    </div>
  );
}

/**
 * The comparison itself, from the read and the model made of it. Pure: the
 * menus and the reads are `CheckDiff`'s.
 */
export function CheckDiffBody({
  lang,
  data,
  model,
}: {
  lang: UiLang;
  data: ArcadeCheckDiff;
  /** Null when there is only one check, so nothing to compare. */
  model: CheckDiffModel | null;
}) {
  const caveat = (
    <p className="m-0 text-12 leading-relaxed text-muted">
      {tri(
        lang,
        "Compara o que o verificador recebeu em duas visitas. Um site pode mostrar ao verificador outra coisa, então nada aqui é veredito.",
        "Compares what the checker received on two visits. A site can show the checker something else, so nothing here is a verdict.",
        "Compara lo que recibió el verificador en dos visitas. Un sitio puede mostrarle otra cosa al verificador, así que nada aquí es un veredicto.",
      )}
    </p>
  );
  if (!data.base || !data.head || !model)
    return (
      <div className="grid min-w-0 gap-2">
        {caveat}
        <p
          className="m-0 text-12 leading-normal text-dim"
          data-diff-state="one"
        >
          {tri(
            lang,
            "Só há uma verificação deste lançamento. Verificar agora faz outra para comparar.",
            "There is only one check of this release. Check now runs another to compare.",
            "Solo hay una verificación de este lanzamiento. Verificar ahora hace otra para comparar.",
          )}
        </p>
      </div>
    );
  const { base, head } = data;
  const headline = diffHeadline(model);
  const changed = model.rows.filter((one) => one.changed);
  const unchanged = model.rows.filter((one) => !one.changed);
  return (
    <div className="grid min-w-0 gap-3">
      {caveat}
      {data.approval && !data.approval.check_kept && (
        <p className="m-0 text-12 leading-normal text-muted" role="note">
          {tri(
            lang,
            "A verificação que aprovou este lançamento não está mais guardada. A comparação usa a anterior.",
            "The check that approved this release is no longer kept. The comparison uses the previous one.",
            "La verificación que aprobó este lanzamiento ya no se guarda. La comparación usa la anterior.",
          )}
        </p>
      )}
      {model.changed === 0 ? (
        <p
          className="m-0 text-13 leading-normal text-dim"
          data-diff-state="identical"
        >
          {tri(
            lang,
            "Nada mudou entre as duas verificações.",
            "Nothing changed between the two checks.",
            "Nada cambió entre las dos verificaciones.",
          )}
        </p>
      ) : (
        <div className="grid min-w-0 gap-1.5">
          <p className="m-0 text-12 font-semibold text-dim">
            {model.changed === 1
              ? tri(lang, "1 mudança", "1 change", "1 cambio")
              : tri(
                  lang,
                  `${model.changed} mudanças`,
                  `${model.changed} changes`,
                  `${model.changed} cambios`,
                )}
          </p>
          {headline.length > 0 && (
            <ul
              className="m-0 flex min-w-0 list-none flex-wrap items-center gap-1.5 p-0"
              aria-label={tri(
                lang,
                "Resumo das mudanças",
                "Summary of changes",
                "Resumen de los cambios",
              )}
            >
              {headline.slice(0, HEADLINE_MAX).map((code) => (
                <li
                  key={code}
                  className={statusPillClass({ tone: HEADLINE_TONE[code] })}
                  data-diff-headline={code}
                >
                  {tri(lang, ...HEADLINE_COPY[code])}
                </li>
              ))}
              {headline.length > HEADLINE_MAX && (
                <li className={statusPillClass()}>
                  +{headline.length - HEADLINE_MAX}
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      {model.pageMissing && (
        <p className="m-0 text-12 leading-normal text-warning" role="note">
          {tri(
            lang,
            "Uma das verificações não recebeu a página, então os sinais não são comparados.",
            "One of the checks did not receive the page, so the signals are not compared.",
            "Una de las verificaciones no recibió la página, así que las señales no se comparan.",
          )}
        </p>
      )}
      {changed.length > 0 && (
        <div className="grid min-w-0 gap-2">
          <Columns
            base={base}
            head={head}
            releaseId={data.release.id}
            lang={lang}
          />
          <dl className="m-0 grid min-w-0">
            {changed.map((one) => (
              <DiffLine
                key={one.key}
                row={one}
                base={base}
                head={head}
                lang={lang}
              />
            ))}
          </dl>
        </div>
      )}
      {unchanged.length > 0 && (
        <CheckFold
          title={tri(
            lang,
            `Sem mudança (${unchanged.length})`,
            `Unchanged (${unchanged.length})`,
            `Sin cambios (${unchanged.length})`,
          )}
        >
          <div className="grid min-w-0 gap-2">
            <Columns
              base={base}
              head={head}
              releaseId={data.release.id}
              lang={lang}
            />
            <dl className="m-0 grid min-w-0">
              {unchanged.map((one) => (
                <DiffLine
                  key={one.key}
                  row={one}
                  base={base}
                  head={head}
                  lang={lang}
                />
              ))}
            </dl>
          </div>
        </CheckFold>
      )}
    </div>
  );
}

/** Every check either side may be set to, the two on screen included. */
function pickable(data: ArcadeCheckDiff): ArcadeCheckRef[] {
  const refs = [...data.history];
  for (const side of [data.head, data.base])
    if (side && !refs.some((one) => one.id === side.id))
      refs.push(checkRefOf(side));
  return refs;
}

/**
 * The section as drawn from what is known: waiting, failed, or the diff
 * with its two menus. With no check at all there is nothing to compare and
 * the section is not drawn.
 */
export function CheckDiffSection({
  lang,
  headingId,
  className,
  data,
  failure,
  busy = false,
  picked = { base: null, head: null },
  now,
  onBase,
  onHead,
  onRetry,
}: {
  lang: UiLang;
  headingId: string;
  className?: string;
  data: ArcadeCheckDiff | null;
  failure: ArcadeFailure | null;
  busy?: boolean;
  /** The checks the reviewer picked, shown in the menus while they are read. */
  picked?: { base: string | null; head: string | null };
  now?: number;
  onBase?: (id: string) => void;
  onHead?: (id: string) => void;
  onRetry?: () => void;
}) {
  const model = useMemo(
    () => (data?.base && data.head ? diffChecks(data.base, data.head) : null),
    [data],
  );
  if (data && !data.head) return null;
  const base = picked.base ?? data?.base?.id ?? "";
  const head = picked.head ?? data?.head?.id ?? "";
  const refs = data ? pickable(data) : [];
  const option = (ref: ArcadeCheckRef) => ({
    value: ref.id,
    label: checkOptionLabel(ref, data?.release.id ?? "", lang, now),
  });
  return (
    <section
      className={cn("grid min-w-0 gap-3", className)}
      aria-labelledby={headingId}
      aria-busy={busy || undefined}
      data-check-diff
    >
      <h3
        id={headingId}
        className={cn(consoleEyebrowClass, "m-0 flex items-center gap-2")}
      >
        {tri(lang, "O que mudou", "What changed", "Qué cambió")}
        {busy && data && (
          <LoaderCircle className="spin" size={13} aria-hidden />
        )}
      </h3>
      {!data ? (
        failure ? (
          <LoadError
            lang={lang}
            message={arcadeFailure(failure, lang)}
            onRetry={() => onRetry?.()}
          />
        ) : (
          <CheckDiffSkeleton />
        )
      ) : (
        <>
          {refs.length > 1 && data.base && (
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
              <ConsoleSelect
                label={tri(lang, "Antes", "Before", "Antes")}
                value={base}
                className="w-full"
                disabled={!onBase}
                options={refs.filter((ref) => ref.id !== head).map(option)}
                onChange={(id) => onBase?.(id)}
              />
              <ConsoleSelect
                label={tri(lang, "Depois", "After", "Después")}
                value={head}
                className="w-full"
                disabled={!onHead}
                options={refs.filter((ref) => ref.id !== base).map(option)}
                onChange={(id) => onHead?.(id)}
              />
            </div>
          )}
          {failure && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <p
                className="m-0 min-w-0 text-12 leading-normal text-danger"
                role="alert"
              >
                {arcadeFailure(failure, lang)}
              </p>
              {onRetry && (
                <button
                  type="button"
                  className={consoleButtonClass({ size: "sm" })}
                  data-ui
                  onClick={onRetry}
                >
                  <RotateCcw size={13} aria-hidden />
                  {tri(
                    lang,
                    "Tentar de novo",
                    "Try again",
                    "Intentar de nuevo",
                  )}
                </button>
              )}
            </div>
          )}
          <CheckDiffBody lang={lang} data={data} model={model} />
        </>
      )}
    </section>
  );
}

/**
 * "O que mudou" for one release. It reads the pair the database picks, then
 * whatever the reviewer picks in Antes and Depois. While a new read is under
 * way the diff on screen stays, marked busy. A new `refreshKey` (a check
 * just ran) reads again with the newest check as Depois, keeping an Antes
 * the reviewer picked.
 */
export function CheckDiff({
  lang,
  releaseId,
  refreshKey,
  headingId,
  className,
}: {
  lang: UiLang;
  releaseId: string;
  refreshKey?: string | null;
  headingId: string;
  className?: string;
}) {
  const now = useNow();
  const [pick, setPick] = useState<{
    base: string | null;
    head: string | null;
  }>({ base: null, head: null });
  const [attempt, setAttempt] = useState(0);
  const [seenKey, setSeenKey] = useState(refreshKey);
  if (seenKey !== refreshKey) {
    setSeenKey(refreshKey);
    setPick((current) => ({ base: current.base, head: null }));
  }
  const [data, setData] = useState<ArcadeCheckDiff | null>(null);
  const [failure, setFailure] = useState<ArcadeFailure | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const request = [
    releaseId,
    pick.base ?? "",
    pick.head ?? "",
    refreshKey ?? "",
    attempt,
  ].join("|");

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeCheckDiff(releaseId, pick.base, pick.head, controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (controller.signal.aborted) return;
        if (answer?.ok) {
          setData(answer.data);
          setFailure(null);
        } else
          setFailure(
            answer ?? { error: "network", reason: null, retryAfter: null },
          );
        setDone(request);
      });
    return () => controller.abort();
  }, [request, releaseId, pick.base, pick.head]);

  // The menus show a pick before its read lands. Picking one side pins the
  // other to the check on screen, so the new pair is the one the reviewer
  // was looking at with one side changed.
  const shownBase = pick.base ?? data?.base?.id ?? null;
  const shownHead = pick.head ?? data?.head?.id ?? null;
  return (
    <CheckDiffSection
      lang={lang}
      headingId={headingId}
      className={className}
      data={data}
      failure={failure}
      busy={done !== request}
      picked={{ base: shownBase, head: shownHead }}
      now={now}
      onBase={(id) => setPick({ base: id, head: shownHead })}
      onHead={(id) => setPick({ base: shownBase, head: id })}
      onRetry={() => {
        // A picked check that is gone (pruned) fails the read; trying again
        // goes back to the pair the database picks.
        setPick({ base: null, head: null });
        setAttempt((count) => count + 1);
      }}
    />
  );
}
