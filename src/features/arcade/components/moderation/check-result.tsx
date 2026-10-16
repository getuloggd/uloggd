"use client";

import { Check, ChevronDown, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadeDataEventsCheck,
  Signals,
  UrlCheck,
} from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  asciiUrl,
  cappedText,
  checkErrorLabel,
  checkKindLabel,
} from "./arcade-labels";

/**
 * What a URL check saw, for the developer who ran "Verificar URL" and for
 * the reviewer deciding on it: the three checks that block (proof of
 * control, no redirect, framing allowed), the network fingerprint, and the
 * signals. Signals are hints for a person, never verdicts, and everything in
 * them came from the developer's site, so each one is plain text, capped,
 * with the controls that could reorder or hide it stripped.
 */

const LIST_MAX = 50;

/** A label in the three locales, in the order `tri` takes them. */
export type CheckCopy = readonly [pt: string, en: string, es: string];

/** The three blocking checks by name, for their rows here and in the diff. */
export const GATE_LABELS = {
  proof: ["Prova de controle", "Proof of control", "Prueba de control"],
  redirect: ["Sem redirecionamento", "No redirect", "Sin redirección"],
  framing: [
    "Enquadramento permitido",
    "Framing allowed",
    "Enmarcado permitido",
  ],
} as const satisfies Record<string, CheckCopy>;

export type CheckGuideKey = keyof typeof GATE_LABELS;

/** The network fingerprint's rows by name, here and in the diff. */
export const NETWORK_LABELS = {
  addresses: ["Endereços", "Addresses", "Direcciones"],
  cname_chain: ["Cadeia CNAME", "CNAME chain", "Cadena CNAME"],
  provider: ["Provedor", "Provider", "Proveedor"],
  tls_issuer: [
    "Emissor do certificado",
    "Certificate issuer",
    "Emisor del certificado",
  ],
  page_hash: ["Hash da página", "Page hash", "Hash de la página"],
} as const satisfies Record<string, CheckCopy>;

/** The check in one line: passed or not, which kind, when. */
export function CheckSummary({
  check,
  lang,
  className,
}: {
  check: UrlCheck;
  lang: UiLang;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-12 text-muted",
        className,
      )}
    >
      <span
        className={statusPillClass({
          tone: check.passed ? "success" : "danger",
        })}
      >
        {check.passed
          ? tri(lang, "Passou", "Passed", "Aprobada")
          : tri(lang, "Falhou", "Failed", "Fallida")}
      </span>
      <span>{checkKindLabel(check.kind, lang)}</span>
      <RelativeTime value={check.checked_at} lang={lang} />
      {check.changed_since_approval && (
        <span className={statusPillClass({ tone: "warning" })}>
          {tri(
            lang,
            "Alterado desde a revisão",
            "Changed since review",
            "Cambiado desde la revisión",
          )}
        </span>
      )}
    </span>
  );
}

function Gate({
  ok,
  title,
  detail,
  lang,
  guide,
}: {
  ok: boolean;
  title: string;
  detail: ReactNode;
  lang: UiLang;
  /** Where the developer reads how to fix it, shown only when it failed. */
  guide?: string;
}) {
  return (
    <li className="grid min-w-0 grid-cols-[20px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-0.5">
      <span
        className={cn(
          "mt-px grid size-5 place-items-center rounded-full",
          ok ? "bg-success/12 text-success" : "bg-danger/12 text-danger",
        )}
        aria-hidden
      >
        {ok ? (
          <Check size={12} strokeWidth={3} />
        ) : (
          <X size={12} strokeWidth={3} />
        )}
      </span>
      <span className="text-13 font-semibold text-fg">
        {title}
        <span className="sr-only">
          {ok
            ? tri(lang, ": passou", ": passed", ": aprobada")
            : tri(lang, ": falhou", ": failed", ": fallida")}
        </span>
      </span>
      <span className="col-start-2 text-12 leading-relaxed text-dim [overflow-wrap:anywhere]">
        {detail}
      </span>
      {!ok && guide && (
        <Link
          href={guide}
          className="col-start-2 justify-self-start text-12 font-semibold text-brand-bright no-underline hover:underline"
          data-ui
          data-check-guide
        >
          {tri(lang, "Como resolver", "How to fix it", "Cómo resolverlo")}
        </Link>
      )}
    </li>
  );
}

/**
 * The three checks that block submission, approval and make-live. With
 * `guides`, a gate that failed links to the page that explains how to fix
 * it: the developer portal passes them; the console passes none, since a
 * reviewer does not fix the developer's site.
 */
export function CheckGates({
  check,
  lang,
  guides,
}: {
  check: UrlCheck;
  lang: UiLang;
  guides?: Partial<Record<CheckGuideKey, string>>;
}) {
  const location = check.location ? asciiUrl(check.location) : null;
  return (
    <ul className="m-0 grid min-w-0 list-none gap-3 p-0">
      <Gate
        lang={lang}
        ok={check.proof_ok}
        guide={guides?.proof}
        title={tri(lang, ...GATE_LABELS.proof)}
        detail={
          check.proof_ok
            ? tri(
                lang,
                "O arquivo /.well-known/uloggd-arcade.json da origem lista este aplicativo.",
                "The origin's /.well-known/uloggd-arcade.json lists this application.",
                "El archivo /.well-known/uloggd-arcade.json del origen incluye esta aplicación.",
              )
            : tri(
                lang,
                "O arquivo /.well-known/uloggd-arcade.json não respondeu, passou de 4 KiB ou não lista o ID deste aplicativo.",
                "The /.well-known/uloggd-arcade.json file did not answer, is over 4 KiB, or does not list this application's ID.",
                "El archivo /.well-known/uloggd-arcade.json no respondió, supera 4 KiB o no incluye el ID de esta aplicación.",
              )
        }
      />
      <Gate
        lang={lang}
        ok={check.redirect_ok}
        guide={guides?.redirect}
        title={tri(lang, ...GATE_LABELS.redirect)}
        detail={
          check.redirect_ok ? (
            tri(
              lang,
              "A URL respondeu 200 com uma página HTML.",
              "The URL answered 200 with an HTML page.",
              "La URL respondió 200 con una página HTML.",
            )
          ) : (
            <>
              {tri(
                lang,
                `A URL respondeu ${check.status_code ?? "sem status"}${check.content_type ? ` (${cappedText(check.content_type, 80)})` : ""}, e precisa responder 200 com HTML.`,
                `The URL answered ${check.status_code ?? "with no status"}${check.content_type ? ` (${cappedText(check.content_type, 80)})` : ""}, and it must answer 200 with HTML.`,
                `La URL respondió ${check.status_code ?? "sin estado"}${check.content_type ? ` (${cappedText(check.content_type, 80)})` : ""}, y debe responder 200 con HTML.`,
              )}
              {location && (
                <>
                  {" "}
                  {tri(lang, "Destino:", "Location:", "Destino:")}{" "}
                  <code className="font-mono break-all text-fg">
                    {cappedText(location, 300)}
                  </code>
                </>
              )}
            </>
          )
        }
      />
      <Gate
        lang={lang}
        ok={check.framing_ok}
        guide={guides?.framing}
        title={tri(lang, ...GATE_LABELS.framing)}
        detail={
          check.framing_ok
            ? tri(
                lang,
                "Nenhum X-Frame-Options, e o frame-ancestors aceita o uloggd.",
                "No X-Frame-Options, and frame-ancestors admits uloggd.",
                "Ningún X-Frame-Options, y frame-ancestors admite a uloggd.",
              )
            : tri(
                lang,
                "O site manda X-Frame-Options, ou um frame-ancestors que não inclui https://uloggd.com.",
                "The site sends X-Frame-Options, or a frame-ancestors that leaves out https://uloggd.com.",
                "El sitio envía X-Frame-Options, o un frame-ancestors que no incluye https://uloggd.com.",
              )
        }
      />
      {check.error && (
        <li
          className="rounded-8 border border-danger/30 bg-danger/8 px-3 py-2 text-12 leading-relaxed text-danger [overflow-wrap:anywhere]"
          data-check-error={cappedText(check.error, 64)}
        >
          {checkErrorLabel(check.error, lang)}
        </li>
      )}
    </ul>
  );
}

/**
 * The data events URL's line in a review: the checker resolves its host
 * under the same address rules as the game's, without sending it anything,
 * so a URL that could never take a delivery is seen before approval rather
 * than as failures after it.
 */
export function DataEventsGate({
  check,
  lang,
}: {
  check: ArcadeDataEventsCheck | null | undefined;
  lang: UiLang;
}) {
  // No completed check yet: the check's own section says so.
  if (!check) return null;
  if (!check.checked || check.ok === null)
    return (
      <p className="m-0 text-12 text-muted" data-data-events-check="none">
        {check.checked
          ? tri(
              lang,
              "A verificação ainda não conseguiu julgar a URL de eventos de dados.",
              "The check could not judge the data events URL yet.",
              "La verificación aún no pudo juzgar la URL de eventos de datos.",
            )
          : tri(
              lang,
              "A verificação não olhou uma URL de eventos de dados: o lançamento não declara uma.",
              "The check looked at no data events URL: the release declares none.",
              "La verificación no miró una URL de eventos de datos: el lanzamiento no declara ninguna.",
            )}
      </p>
    );
  const ok = check.ok;
  return (
    <ul
      className="m-0 grid min-w-0 list-none gap-3 p-0"
      data-data-events-check={ok ? "ok" : "failed"}
    >
      <Gate
        lang={lang}
        ok={ok}
        title={tri(
          lang,
          "URL de eventos de dados",
          "Data events URL",
          "URL de eventos de datos",
        )}
        detail={
          <>
            {ok
              ? tri(
                  lang,
                  "O endereço resolve para um destino público. Nada foi enviado a ele.",
                  "The address resolves to a public destination. Nothing was sent to it.",
                  "La dirección resuelve a un destino público. No se le envió nada.",
                )
              : checkErrorLabel(check.error ?? "", lang)}{" "}
            <RelativeTime value={check.checked_at} lang={lang} />
          </>
        }
      />
    </ul>
  );
}

function Value({ children }: { children: ReactNode }) {
  return (
    <dd className="m-0 min-w-0 font-mono text-12 break-all text-fg">
      {children}
    </dd>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-12 text-muted">{label}</dt>
      {children}
    </div>
  );
}

function none(lang: UiLang) {
  return (
    <span className="font-sans text-muted">
      {tri(lang, "Nenhum", "None", "Ninguno")}
    </span>
  );
}

function capped(list: readonly string[]) {
  return list.slice(0, LIST_MAX).map((item) => cappedText(item));
}

/** The network fingerprint, which make-live compares with the approval's. */
export function CheckNetwork({
  check,
  lang,
  staff = false,
}: {
  check: UrlCheck;
  lang: UiLang;
  /** Staff read the hash as what the checker saw, never as the game itself. */
  staff?: boolean;
}) {
  const network = check.network;
  return (
    <dl className="m-0 grid min-w-0 gap-2">
      <Row label={tri(lang, ...NETWORK_LABELS.addresses)}>
        <Value>
          {network.addresses.length
            ? capped(network.addresses).join(", ")
            : none(lang)}
        </Value>
      </Row>
      <Row label={tri(lang, ...NETWORK_LABELS.cname_chain)}>
        <Value>
          {network.cname_chain.length
            ? capped(network.cname_chain).join(" → ")
            : none(lang)}
        </Value>
      </Row>
      <Row label={tri(lang, ...NETWORK_LABELS.provider)}>
        <Value>
          {check.provider ? cappedText(check.provider, 120) : none(lang)}
        </Value>
      </Row>
      <Row label={tri(lang, ...NETWORK_LABELS.tls_issuer)}>
        <Value>
          {network.tls_issuer
            ? cappedText(network.tls_issuer, 200)
            : none(lang)}
        </Value>
      </Row>
      <Row label="SPKI sha256">
        <Value>
          {network.tls_spki_sha256
            ? cappedText(network.tls_spki_sha256, 100)
            : none(lang)}
        </Value>
      </Row>
      <Row label="HSTS">
        <Value>
          {network.hsts ? cappedText(network.hsts, 200) : none(lang)}
        </Value>
      </Row>
      <Row
        label={
          staff
            ? tri(
                lang,
                "Hash (inalterado para o verificador)",
                "Hash (unchanged for the checker)",
                "Hash (sin cambios para el verificador)",
              )
            : tri(lang, ...NETWORK_LABELS.page_hash)
        }
      >
        <Value>
          {check.entry_sha256
            ? cappedText(check.entry_sha256, 100)
            : none(lang)}
        </Value>
      </Row>
    </dl>
  );
}

/**
 * A signal shown as one row. The script hashes are not one of them: they
 * are a list of records, which the check diff compares script by script.
 */
export type SignalKey = Exclude<keyof Signals, "script_hashes">;

export type SignalRow = {
  key: SignalKey;
  label: CheckCopy;
  /** Drawn in the warning colour when present: worth a reviewer's look. */
  alarm?: boolean;
};

export const SIGNAL_ROWS: readonly SignalRow[] = [
  // Each label names the list on its own: it is also the heading of the
  // row in the check diff, where no value follows it on the same line.
  {
    key: "script_origins",
    label: ["Origens de scripts", "Script origins", "Orígenes de scripts"],
  },
  {
    key: "frame_origins",
    label: ["Origens de frames", "Frame origins", "Orígenes de frames"],
  },
  {
    key: "form_actions",
    label: [
      "Destinos de formulários",
      "Form destinations",
      "Destinos de formularios",
    ],
    alarm: true,
  },
  {
    key: "connect_hints",
    label: ["Pré-conexões", "Preconnects", "Preconexiones"],
  },
  {
    key: "meta_refresh",
    label: ["Meta refresh", "Meta refresh", "Meta refresh"],
    alarm: true,
  },
  {
    key: "password_fields",
    label: ["Campos de senha", "Password fields", "Campos de contraseña"],
    alarm: true,
  },
  {
    key: "payment_fields",
    label: ["Campos de pagamento", "Payment fields", "Campos de pago"],
    alarm: true,
  },
  {
    key: "clickfix",
    label: [
      "Instruções de comando",
      "Command instructions",
      "Instrucciones de comando",
    ],
    alarm: true,
  },
  {
    key: "tracker_origins",
    label: [
      "Rastreadores conhecidos",
      "Known trackers",
      "Rastreadores conocidos",
    ],
    alarm: true,
  },
  {
    key: "undeclared_origins",
    label: [
      "Origens não declaradas",
      "Undeclared origins",
      "Orígenes no declarados",
    ],
    alarm: true,
  },
  {
    key: "uloggd_lookalike",
    label: ["Parece o uloggd", "Looks like uloggd", "Se parece a uloggd"],
    alarm: true,
  },
  {
    key: "sdk_version",
    label: ["Versão do SDK", "SDK version", "Versión del SDK"],
  },
  {
    key: "scripts_scanned",
    label: ["Scripts lidos", "Scripts scanned", "Scripts leídos"],
  },
];

/**
 * A signal as the console shows it: a list as lines (origins in ASCII), a
 * flag as yes or no, a count in the reader's digits, text capped. `present`
 * says it is worth the warning colour.
 */
export function signalValue(signals: Signals, row: SignalRow, lang: UiLang) {
  const value = signals[row.key];
  if (Array.isArray(value))
    return {
      present: value.length > 0,
      text: value.length
        ? capped(
            row.key.endsWith("origins") ? value.map(arcadeAsciiHost) : value,
          ).join("\n")
        : "",
    };
  if (typeof value === "boolean")
    return {
      present: value,
      text: value
        ? tri(lang, "Sim", "Yes", "Sí")
        : tri(lang, "Não", "No", "No"),
    };
  if (typeof value === "number")
    return {
      present: value > 0 && row.alarm === true,
      text: value.toLocaleString(lang),
    };
  return { present: false, text: value ? cappedText(value, 64) : "" };
}

function SignalCell({
  signals,
  row,
  lang,
}: {
  signals: Signals;
  row: SignalRow;
  lang: UiLang;
}) {
  const { present, text } = signalValue(signals, row, lang);
  return text ? (
    <span
      className={cn(
        "font-mono text-12 whitespace-pre-line break-all",
        present && row.alarm ? "text-warning" : "text-fg",
      )}
    >
      {text}
    </span>
  ) : (
    <span className="text-12 text-muted">
      {tri(lang, "Nada", "Nothing", "Nada")}
    </span>
  );
}

/**
 * The signals of one check, a row each. What changed between two checks is
 * the check diff's ("O que mudou"), which compares any two of them.
 */
export function CheckSignals({
  check,
  lang,
}: {
  check: UrlCheck;
  lang: UiLang;
}) {
  return (
    <dl className="m-0 grid min-w-0 gap-2.5">
      {SIGNAL_ROWS.map((row) => (
        <div
          key={row.key}
          className="grid min-w-0 gap-1 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3"
        >
          <dt className="text-12 text-muted">{tri(lang, ...row.label)}</dt>
          <dd className="m-0 grid min-w-0 gap-0.5">
            <SignalCell signals={check.signals} row={row} lang={lang} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A titled fold inside a check: the fingerprint, the signals. */
export function CheckFold({
  title,
  open = false,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      className="group/fold min-w-0 border-t border-line pt-3"
      open={open}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-6 text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          size={15}
          className="flex-none text-muted transition-transform duration-(--motion-quick) group-open/fold:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

/**
 * The whole check: gates, fingerprint and signals. `guides` passes through
 * to the gates (the developer portal's "Como resolver" links).
 */
export function CheckDetails({
  check,
  lang,
  staff = false,
  guides,
}: {
  check: UrlCheck;
  lang: UiLang;
  staff?: boolean;
  guides?: Partial<Record<CheckGuideKey, string>>;
}) {
  return (
    <div className="grid min-w-0 gap-3" data-check={check.id}>
      <CheckSummary check={check} lang={lang} />
      <CheckGates check={check} lang={lang} guides={guides} />
      <CheckFold
        title={tri(
          lang,
          "Impressão digital da rede",
          "Network fingerprint",
          "Huella de red",
        )}
        open={staff}
      >
        <CheckNetwork check={check} lang={lang} staff={staff} />
      </CheckFold>
      <CheckFold
        title={tri(
          lang,
          "Sinais para a revisão",
          "Signals for review",
          "Señales para la revisión",
        )}
        open={staff}
      >
        <p className="m-0 mb-3 text-12 leading-relaxed text-muted">
          {tri(
            lang,
            "Sinais são pistas para quem revisa, nunca um veredito. Eles descrevem o que o verificador recebeu, que pode não ser o que um jogador recebe.",
            "Signals are hints for the reviewer, never a verdict. They describe what the checker received, which may not be what a player receives.",
            "Las señales son pistas para quien revisa, nunca un veredicto. Describen lo que recibió el verificador, que puede no ser lo que recibe un jugador.",
          )}
        </p>
        <CheckSignals check={check} lang={lang} />
      </CheckFold>
    </div>
  );
}

/** Origins in ASCII, for the third parties beside what the check found. */
export function originList(origins: readonly string[]) {
  return capped(origins.map(arcadeAsciiHost));
}
