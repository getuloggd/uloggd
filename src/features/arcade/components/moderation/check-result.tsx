"use client";

import { Check, ChevronDown, Minus, X } from "lucide-react";
import type { ReactNode } from "react";
import { RelativeTime } from "@/components/shared/relative-time";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadeDataEventsCheck,
  Signals,
  UrlCheck,
} from "@/features/arcade/contracts";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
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
}: {
  ok: boolean;
  title: string;
  detail: ReactNode;
  lang: UiLang;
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
    </li>
  );
}

/** The three checks that block submission, approval and make-live. */
export function CheckGates({ check, lang }: { check: UrlCheck; lang: UiLang }) {
  const location = check.location ? asciiUrl(check.location) : null;
  return (
    <ul className="m-0 grid min-w-0 list-none gap-3 p-0">
      <Gate
        lang={lang}
        ok={check.proof_ok}
        title={tri(
          lang,
          "Prova de controle",
          "Proof of control",
          "Prueba de control",
        )}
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
        title={tri(
          lang,
          "Sem redirecionamento",
          "No redirect",
          "Sin redirección",
        )}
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
        title={tri(
          lang,
          "Enquadramento permitido",
          "Framing allowed",
          "Enmarcado permitido",
        )}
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
      <Row label={tri(lang, "Endereços", "Addresses", "Direcciones")}>
        <Value>
          {network.addresses.length
            ? capped(network.addresses).join(", ")
            : none(lang)}
        </Value>
      </Row>
      <Row label={tri(lang, "Cadeia CNAME", "CNAME chain", "Cadena CNAME")}>
        <Value>
          {network.cname_chain.length
            ? capped(network.cname_chain).join(" → ")
            : none(lang)}
        </Value>
      </Row>
      <Row label={tri(lang, "Provedor", "Provider", "Proveedor")}>
        <Value>
          {check.provider ? cappedText(check.provider, 120) : none(lang)}
        </Value>
      </Row>
      <Row
        label={tri(
          lang,
          "Emissor do certificado",
          "Certificate issuer",
          "Emisor del certificado",
        )}
      >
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
            : tri(lang, "Hash da página", "Page hash", "Hash de la página")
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

type SignalRow = {
  key: keyof Signals;
  label: [string, string, string];
  /** Drawn in the warning colour when present: worth a reviewer's look. */
  alarm?: boolean;
};

const SIGNAL_ROWS: SignalRow[] = [
  {
    key: "script_origins",
    label: ["Scripts de", "Scripts from", "Scripts de"],
  },
  {
    key: "frame_origins",
    label: ["Frames de", "Frames from", "Frames de"],
  },
  {
    key: "form_actions",
    label: ["Formulários para", "Forms posting to", "Formularios hacia"],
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

function signalValue(signals: Signals, row: SignalRow, lang: UiLang) {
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
  signals: Signals | null;
  row: SignalRow;
  lang: UiLang;
}) {
  if (!signals)
    return (
      <span className="text-12 text-muted">
        <Minus size={12} aria-hidden className="inline" />
        <span className="sr-only">
          {tri(lang, "Sem verificação", "No check", "Sin verificación")}
        </span>
      </span>
    );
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
 * The signals of a check, and of the one before it when there is one, side
 * by side: what changed between two looks at the same site is what a
 * reviewer needs to see first. A real diff view arrives in phase 1.5.
 */
export function CheckSignals({
  check,
  previous,
  lang,
}: {
  check: UrlCheck;
  /** The check before, for staff; undefined draws one column. */
  previous?: UrlCheck | null;
  lang: UiLang;
}) {
  const compare = previous !== undefined;
  return (
    <div className="grid min-w-0 gap-2">
      {compare && (
        <div className="hidden min-w-0 gap-3 text-11 font-semibold tracking-[0.04em] text-muted uppercase sm:grid sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)]">
          <span />
          <span>{tri(lang, "Última", "Latest", "Última")}</span>
          <span>{uiText(lang).previous}</span>
        </div>
      )}
      <dl className="m-0 grid min-w-0 gap-2.5">
        {SIGNAL_ROWS.map((row) => (
          <div
            key={row.key}
            className={cn(
              "grid min-w-0 gap-1",
              compare
                ? "sm:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3"
                : "sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3",
            )}
          >
            <dt className="text-12 text-muted">{tri(lang, ...row.label)}</dt>
            <dd className="m-0 grid min-w-0 gap-0.5">
              {compare && (
                <span className="text-10 font-semibold text-muted uppercase sm:hidden">
                  {tri(lang, "Última", "Latest", "Última")}
                </span>
              )}
              <SignalCell signals={check.signals} row={row} lang={lang} />
            </dd>
            {compare && (
              <dd className="m-0 grid min-w-0 gap-0.5">
                <span className="text-10 font-semibold text-muted uppercase sm:hidden">
                  {uiText(lang).previous}
                </span>
                <SignalCell
                  signals={previous?.signals ?? null}
                  row={row}
                  lang={lang}
                />
              </dd>
            )}
          </div>
        ))}
      </dl>
    </div>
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
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-6 text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright [&::-webkit-details-marker]:hidden">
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

/** The whole check: gates, fingerprint and signals. */
export function CheckDetails({
  check,
  previous,
  lang,
  staff = false,
}: {
  check: UrlCheck;
  previous?: UrlCheck | null;
  lang: UiLang;
  staff?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-3" data-check={check.id}>
      <CheckSummary check={check} lang={lang} />
      <CheckGates check={check} lang={lang} />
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
        <CheckSignals check={check} previous={previous} lang={lang} />
      </CheckFold>
    </div>
  );
}

/** Origins in ASCII, for the third parties beside what the check found. */
export function originList(origins: readonly string[]) {
  return capped(origins.map(arcadeAsciiHost));
}
