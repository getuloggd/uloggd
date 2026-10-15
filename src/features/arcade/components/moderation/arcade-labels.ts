import type { StatusPillTone } from "@/components/ui/status-pill";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Arcade's words for staff and developers: states, review reasons, the
 * checklist, the timeline. The portal and the console say the same thing
 * about the same release, so both read them from here. A plain module, with
 * no client or server imports, so the tests read it as it is.
 */

type Copy = readonly [pt: string, en: string, es: string];
const say = (lang: UiLang, [pt, en, es]: Copy) => tri(lang, pt, en, es);

/**
 * A URL as text a person can trust: the WHATWG parser writes the host in
 * ASCII (punycode for any IDN), so a look-alike host never renders as the
 * name it imitates. Anything that does not parse is shown as it came, still
 * as text.
 */
export function asciiUrl(raw: string | null | undefined) {
  if (!raw) return "";
  try {
    return new URL(raw).href;
  } catch {
    return raw;
  }
}

/**
 * Developer-controlled text for the console and the portal: React already
 * escapes it, this caps it so a page of signals cannot become a page of
 * one string, and strips the controls that would reorder what is shown
 * (bidi overrides) or hide part of it (zero-width characters).
 */
export function cappedText(raw: string | null | undefined, max = 300) {
  const clean = (raw ?? "").replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,
    "",
  );
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

const APP_STATUS: Record<string, Copy> = {
  draft: ["Ainda não publicado", "Not published yet", "Aún no publicado"],
  listed: ["No ar", "Live", "En vivo"],
  hidden: ["Oculto", "Hidden", "Oculto"],
  suspended: ["Suspenso", "Suspended", "Suspendido"],
  removed: ["Removido", "Removed", "Quitado"],
};

/** An Arcade app's state, as a short pill. */
export function arcadeStatusLabel(
  status: string | null | undefined,
  lang: UiLang,
) {
  const copy = status ? APP_STATUS[status] : undefined;
  return copy ? say(lang, copy) : (status ?? "");
}

export function arcadeStatusTone(
  status: string | null | undefined,
): StatusPillTone {
  switch (status) {
    case "listed":
      return "success";
    case "hidden":
      return "warning";
    case "suspended":
    case "removed":
      return "danger";
    default:
      return "neutral";
  }
}

/**
 * Why an app is hidden: two failed checks, its hosting changed under it, or
 * the reports against it reached a hold (0132). The console says a hold
 * with its numbers (`reportHoldText`); this is the sentence without them.
 */
export function hiddenReasonLabel(
  reason: string | null | undefined,
  lang: UiLang,
) {
  switch (reason) {
    case "invariant":
      return tri(
        lang,
        "Falhou duas verificações seguidas: prova, redirecionamento ou enquadramento.",
        "It failed two checks in a row: proof, redirect or framing.",
        "Falló dos verificaciones seguidas: prueba, redirección o enmarcado.",
      );
    case "provider_change":
      return tri(
        lang,
        "A hospedagem e o certificado mudaram ao mesmo tempo. Volta ao ar depois de uma re-revisão.",
        "The hosting and the certificate changed at once. It returns after a re-review.",
        "El alojamiento y el certificado cambiaron a la vez. Vuelve tras una nueva revisión.",
      );
    case "reports":
      return tri(
        lang,
        "Escondido automaticamente por denúncias. Volta ao ar só por decisão da moderação.",
        "Hidden automatically by reports. It returns only by a moderation decision.",
        "Ocultado automáticamente por denuncias. Vuelve solo por decisión de la moderación.",
      );
    default:
      return null;
  }
}

/**
 * A report hold as a short pill (0132): `applied`, the game hidden for
 * reports, in place of "Oculto"; `due`, a hold the worker applies within
 * minutes unless staff act first.
 */
export function reportHoldLabel(state: "due" | "applied", lang: UiLang) {
  return state === "applied"
    ? tri(
        lang,
        "Escondido por denúncias",
        "Hidden by reports",
        "Oculto por denuncias",
      )
    : tri(lang, "Ocultação pendente", "Hide pending", "Ocultación pendiente");
}

/** What started a hold: many weighted reports, or one of child safety. */
export function reportHoldKindLabel(
  kind: string | null | undefined,
  lang: UiLang,
) {
  switch (kind) {
    case "volume":
      return tri(
        lang,
        "volume de denúncias",
        "volume of reports",
        "volumen de denuncias",
      );
    case "child_safety":
      return tri(
        lang,
        "segurança infantil",
        "child safety",
        "seguridad infantil",
      );
    default:
      return null;
  }
}

/** A network denylist entry's kind (0131), as the console names it. */
export function networkKindLabel(kind: string, lang: UiLang) {
  switch (kind) {
    case "asn":
      return tri(
        lang,
        "Sistema autônomo (ASN)",
        "Autonomous system (ASN)",
        "Sistema autónomo (ASN)",
      );
    case "registrar":
      return tri(lang, "Registrador", "Registrar", "Registrador");
    default:
      return kind;
  }
}

/**
 * What a network denylist entry does: refuse submitting, approving and
 * going live (`deny`), or only mark the review for a person (`flag`).
 */
export function networkActionLabel(action: string, lang: UiLang) {
  switch (action) {
    case "deny":
      return tri(lang, "Recusa", "Denies", "Rechaza");
    case "flag":
      return tri(lang, "Só marca", "Flags only", "Solo marca");
    default:
      return action;
  }
}

/** An ASN or a registrar as the lists show it: `AS13335`, or the name. */
export function networkValueText(kind: string, value: string) {
  return kind === "asn" ? `AS${value}` : cappedText(value, 200);
}

/**
 * A queue row whose host's network wants a look (0131, the row's
 * `network.flagged`): a network denylist entry matches the host, one that
 * only flags or one that denies (which no approval gets past), or an account
 * banned now proved a host under the release's registrable domain. The row
 * cannot say which, so its words do not either; the review's network card
 * does.
 */
export function queueNetworkLabel(lang: UiLang) {
  return tri(lang, "Rede a conferir", "Network to check", "Red a revisar");
}

// A release ("lançamento", "lanzamiento") is masculine and a store page
// revision ("página", "revisão") feminine, so each has its own words: the
// page's pill sits beside "Enviada há 2 minutos". The states are each
// table's CHECK in 0127.
const RELEASE_STATUS: Record<string, Copy> = {
  draft: ["Rascunho", "Draft", "Borrador"],
  submitted: [
    "Enviado para revisão",
    "Submitted for review",
    "Enviado a revisión",
  ],
  in_review: ["Em revisão", "In review", "En revisión"],
  approved: ["Aprovado", "Approved", "Aprobado"],
  rejected: ["Recusado", "Rejected", "Rechazado"],
  withdrawn: ["Retirado", "Withdrawn", "Retirado"],
  revoked: ["Revogado", "Revoked", "Revocado"],
};

const LISTING_STATUS: Record<string, Copy> = {
  draft: ["Rascunho", "Draft", "Borrador"],
  submitted: [
    "Enviada para revisão",
    "Submitted for review",
    "Enviada a revisión",
  ],
  in_review: ["Em revisão", "In review", "En revisión"],
  approved: ["Aprovada", "Approved", "Aprobada"],
  rejected: ["Recusada", "Rejected", "Rechazada"],
  superseded: ["Substituída", "Superseded", "Sustituida"],
};

/** A release's state. */
export function releaseStatusLabel(
  status: string | null | undefined,
  lang: UiLang,
) {
  const copy = status ? RELEASE_STATUS[status] : undefined;
  return copy ? say(lang, copy) : (status ?? "");
}

/** A store page revision's state. */
export function listingStatusLabel(
  status: string | null | undefined,
  lang: UiLang,
) {
  const copy = status ? LISTING_STATUS[status] : undefined;
  return copy ? say(lang, copy) : (status ?? "");
}

export function revisionStatusTone(
  status: string | null | undefined,
): StatusPillTone {
  switch (status) {
    case "approved":
      return "success";
    case "submitted":
    case "in_review":
      return "brand";
    case "rejected":
    case "revoked":
      return "danger";
    default:
      return "neutral";
  }
}

const REVIEW_REASON: Record<string, Copy> = {
  credential_or_payment_form: [
    "Formulário de login, senha, verificação ou pagamento",
    "A sign-in, password, verification or payment form",
    "Formulario de inicio de sesión, contraseña, verificación o pago",
  ],
  clickfix_or_install: [
    "Instruções para rodar comandos ou instalar algo",
    "Instructions to run commands or install something",
    "Instrucciones para ejecutar comandos o instalar algo",
  ],
  loot_box_or_paid_random: [
    "Caixa de recompensa ou item aleatório pago",
    "A loot box or a paid random item",
    "Caja de botín u objeto aleatorio de pago",
  ],
  ads_tracking_or_fingerprinting: [
    "Anúncios, rastreamento, gravação de sessão ou fingerprinting",
    "Ads, tracking, session replay or fingerprinting",
    "Anuncios, rastreo, grabación de sesión o fingerprinting",
  ],
  user_chat_or_ugc: [
    "Texto livre, voz, vídeo ou troca de conteúdo entre jogadores",
    "Free text, voice, video or content exchange between players",
    "Texto libre, voz, video o intercambio de contenido entre jugadores",
  ],
  undeclared_third_party: [
    "Terceiro não declarado",
    "An undeclared third party",
    "Un tercero no declarado",
  ],
  rating_mismatch: [
    "Classificação indicativa errada",
    "The age rating does not match",
    "La clasificación por edad no corresponde",
  ],
  impersonation_or_uloggd_lookalike: [
    "Se passa por outra marca ou imita o uloggd",
    "Impersonates a brand or imitates uloggd",
    "Se hace pasar por otra marca o imita a uloggd",
  ],
  unlicensed_ip: [
    "Propriedade intelectual sem licença",
    "Unlicensed intellectual property",
    "Propiedad intelectual sin licencia",
  ],
  broken_or_not_as_described: [
    "Não funciona ou não é o que a página descreve",
    "Broken, or not what the store page describes",
    "No funciona o no es lo que describe la página",
  ],
  privacy_policy_or_controller_missing: [
    "Política de privacidade ou responsável faltando ou quebrado",
    "Privacy policy or controller missing or broken",
    "Política de privacidad o responsable ausente o roto",
  ],
  scope_or_capability_unjustified: [
    "Permissão ou recurso sem justificativa",
    "A permission or capability without a reason",
    "Un permiso o recurso sin justificación",
  ],
  // What the review policy refuses, said as the policy says it; the report
  // reasons a player picks have their own words in report-reasons.ts, which
  // this module stays apart from (the server's emails read it too).
  sexual_content: [
    "Conteúdo sexual explícito",
    "Explicit sexual content",
    "Contenido sexual explícito",
  ],
  child_safety: [
    "Risco para crianças e adolescentes",
    "A risk to children and teenagers",
    "Riesgo para niños y adolescentes",
  ],
  other: ["Outro motivo", "Another reason", "Otro motivo"],
};

/** A canned review reason (`arcade.md` 10.2), as the developer and staff read it. */
export function reviewReasonLabel(reason: string, lang: UiLang) {
  const copy = REVIEW_REASON[reason];
  return copy ? say(lang, copy) : reason;
}

// The reasons the database writes for a refused host itself, in English:
// the seeded list (0127), a host staff refused without a reason, and the
// hosts of a banned developer (0128). Any other text is a reason someone
// on staff wrote, shown as they wrote it.
const DENYLIST_REASON: Record<string, Copy> = {
  "shared origin": [
    "Origem compartilhada entre jogos",
    "Origin shared between games",
    "Origen compartido entre juegos",
  ],
  "URL shortener": [
    "Encurtador de links",
    "Link shortener",
    "Acortador de enlaces",
  ],
  "ephemeral tunnel": [
    "Túnel temporário",
    "Temporary tunnel",
    "Túnel temporal",
  ],
  "denied by staff": [
    "Recusado pela equipe",
    "Refused by staff",
    "Rechazado por el equipo",
  ],
  "developer banned": [
    "Conta do desenvolvedor suspensa",
    "Developer account suspended",
    "Cuenta del desarrollador suspendida",
  ],
};

/** Why a host is refused, in the reader's words when the database wrote it. */
export function denylistReasonLabel(reason: string, lang: UiLang) {
  // Own keys only: the text is free, and "constructor" is a reason too.
  return Object.hasOwn(DENYLIST_REASON, reason)
    ? say(lang, DENYLIST_REASON[reason])
    : reason;
}

const CHECKLIST: Record<string, Copy> = {
  plays_as_described: [
    "O jogo funciona como descrito, e a classificação é honesta",
    "The game plays as described, and the rating is honest",
    "El juego funciona como se describe, y la clasificación es honesta",
  ],
  no_credential_forms: [
    "Nenhum formulário de login, senha, 2FA ou pagamento, nem desenhado no canvas",
    "No sign-in, password, 2FA or payment form, not even drawn on a canvas",
    "Ningún formulario de inicio de sesión, contraseña, 2FA o pago, ni dibujado en el canvas",
  ],
  no_clickfix: [
    "Nenhuma instrução para rodar comandos, colar no sistema ou instalar algo",
    "No instruction to run commands, paste into the system or install anything",
    "Ninguna instrucción para ejecutar comandos, pegar en el sistema o instalar algo",
  ],
  no_monetization_or_tracking: [
    "Sem caixas de recompensa, anúncios, rastreadores, gravação de sessão ou fingerprinting",
    "No loot boxes, ads, trackers, session replay or fingerprinting",
    "Sin cajas de botín, anuncios, rastreadores, grabación de sesión ni fingerprinting",
  ],
  no_user_communication: [
    "Sem texto livre, voz, vídeo ou troca de conteúdo entre jogadores",
    "No free text, voice, video or content exchange between players",
    "Sin texto libre, voz, video ni intercambio de contenido entre jugadores",
  ],
  justified_permissions: [
    "Cada recurso, permissão e terceiro tem justificativa",
    "Every capability, permission and third party is justified",
    "Cada recurso, permiso y tercero está justificado",
  ],
  privacy_and_controller_work: [
    "A política de privacidade, o responsável e a URL de eventos de dados funcionam",
    "The privacy policy, the controller and the data events URL work",
    "La política de privacidad, el responsable y la URL de eventos de datos funcionan",
  ],
  no_deception_or_unlicensed_ip: [
    "Nada enganoso com marcas ou com o uloggd, e nenhuma propriedade intelectual sem licença",
    "Nothing deceptive with trademarks or uloggd, and no unlicensed intellectual property",
    "Nada engañoso con marcas o con uloggd, y ninguna propiedad intelectual sin licencia",
  ],
};

export function checklistLabel(key: string, lang: UiLang) {
  const copy = CHECKLIST[key];
  return copy ? say(lang, copy) : key;
}

const TIMELINE: Record<string, Copy> = {
  enabled: ["Arcade ativado", "Arcade enabled", "Arcade activado"],
  submitted: [
    "Lançamento enviado para revisão",
    "Release submitted for review",
    "Lanzamiento enviado a revisión",
  ],
  withdrawn: [
    "Lançamento retirado",
    "Release withdrawn",
    "Lanzamiento retirado",
  ],
  approved: ["Lançamento aprovado", "Release approved", "Lanzamiento aprobado"],
  rejected: [
    "Lançamento recusado",
    "Release rejected",
    "Lanzamiento rechazado",
  ],
  live: ["Lançamento no ar", "Release made live", "Lanzamiento puesto en vivo"],
  // Worded as the action that does it ("Tornar ao vivo de novo").
  rolled_back: [
    "Lançamento anterior no ar de novo",
    "Previous release made live again",
    "Lanzamiento anterior en vivo de nuevo",
  ],
  listing_submitted: [
    "Página da loja enviada para revisão",
    "Store page submitted for review",
    "Página de la tienda enviada a revisión",
  ],
  listing_approved: [
    "Página da loja aprovada",
    "Store page approved",
    "Página de la tienda aprobada",
  ],
  listing_rejected: [
    "Página da loja recusada",
    "Store page rejected",
    "Página de la tienda rechazada",
  ],
  auto_hidden: [
    "Ocultado automaticamente",
    "Hidden automatically",
    "Ocultado automáticamente",
  ],
  hidden: ["Ocultado", "Hidden", "Ocultado"],
  relisted: ["De volta ao ar", "Back live", "De vuelta en línea"],
  provider_changed: [
    "Hospedagem mudou",
    "Hosting changed",
    "El alojamiento cambió",
  ],
  // The first passing check: from then on the origin is this game's alone.
  origin_claimed: ["Origem confirmada", "Origin verified", "Origen verificado"],
  suspended: ["Suspenso", "Suspended", "Suspendido"],
  restored: ["Restaurado", "Restored", "Restablecido"],
  removed: ["Removido do Arcade", "Removed from Arcade", "Quitado de Arcade"],
  flagged: ["Bloqueado", "Kill switch set", "Bloqueado"],
  unflagged: ["Bloqueio retirado", "Kill switch cleared", "Bloqueo quitado"],
  rereview_scheduled: [
    "Re-revisão agendada",
    "Re-review scheduled",
    "Nueva revisión programada",
  ],
  rereview_passed: [
    "Re-revisão aprovada",
    "Re-review passed",
    "Nueva revisión aprobada",
  ],
  banned: [
    "Conta do desenvolvedor suspensa",
    "Developer account suspended",
    "Cuenta del desarrollador suspendida",
  ],
  // 0132, staff's alone: the day's cap stopped a hold the reports reached,
  // so auto-hide did not act on this game; and a hold dropped while due.
  report_hold_capped: [
    "Ocultação automática parada pelo limite do dia",
    "Auto-hide stopped by the daily cap",
    "Ocultación automática detenida por el límite del día",
  ],
  report_hold_released: [
    "Ocultação pendente cancelada",
    "Pending hide cancelled",
    "Ocultación pendiente cancelada",
  ],
};

/**
 * A line of an app's timeline (`arcade_app_events.kind`). A kind this build
 * does not know reads as its words rather than as its code.
 */
export function timelineLabel(kind: string, lang: UiLang) {
  const key = kind.replaceAll("-", "_").replaceAll(" ", "_").toLowerCase();
  const copy = TIMELINE[key];
  if (copy) return say(lang, copy);
  const words = key.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const REREVIEW_SOURCE: Record<string, Copy> = {
  sample: ["Sorteio", "Sampled", "Sorteo"],
  quarterly: ["Trimestral", "Quarterly", "Trimestral"],
  staff: ["Agendada", "Scheduled", "Programada"],
  provider_change: [
    "Hospedagem mudou",
    "Hosting changed",
    "El alojamiento cambió",
  ],
  // 0131: another account's ban kept this game's registrable domain off the
  // denylist, because this game holds an origin under it.
  domain_withheld: [
    "Domínio de uma conta suspensa",
    "A suspended account's domain",
    "Dominio de una cuenta suspendida",
  ],
};

/**
 * Why a re-review waits (`ArcadeRereviewSource`), for staff only: the weekly
 * draw, the quarter's floor, someone on staff, a hosting change, or another
 * account's ban on the same domain. Null for a source this build does not
 * know, so nothing is said rather than a code.
 */
export function rereviewSourceLabel(
  source: string | null | undefined,
  lang: UiLang,
) {
  const copy =
    source && Object.hasOwn(REREVIEW_SOURCE, source)
      ? REREVIEW_SOURCE[source]
      : undefined;
  return copy ? say(lang, copy) : null;
}

const SCHEDULED_BY: Record<string, Copy> = {
  sample: ["sorteio", "sampled", "sorteo"],
  quarterly: [
    "cobertura trimestral",
    "quarterly coverage",
    "cobertura trimestral",
  ],
  domain_withheld: [
    "domínio de uma conta suspensa",
    "a suspended account's domain",
    "dominio de una cuenta suspendida",
  ],
};

/** The hold kinds a line's metadata names (`hold`, or the list `holds`), in words. */
function holdKinds(
  metadata: Record<string, unknown> | null | undefined,
  lang: UiLang,
) {
  const named = Array.isArray(metadata?.holds)
    ? metadata.holds
    : [metadata?.hold];
  const words = named
    .map((kind) =>
      typeof kind === "string" ? reportHoldKindLabel(kind, lang) : null,
    )
    .filter((word): word is string => Boolean(word));
  return words.length ? words.join(", ") : null;
}

/**
 * What a timeline line adds after its kind, for staff: a re-review the
 * weekly run scheduled says whether it was drawn, due for the quarter or
 * kept for a banned account's domain (`metadata.source`); a game hidden or
 * put back for a report hold, a hold the cap stopped and a hold dropped
 * while due say which kind of hold (0132). Null for every other line.
 */
export function timelineSuffix(
  kind: string,
  metadata: Record<string, unknown> | null | undefined,
  lang: UiLang,
) {
  switch (kind) {
    case "rereview_scheduled": {
      const source = metadata?.source;
      const copy =
        typeof source === "string" && Object.hasOwn(SCHEDULED_BY, source)
          ? SCHEDULED_BY[source]
          : undefined;
      return copy ? say(lang, copy) : null;
    }
    case "auto_hidden": {
      if (metadata?.reason !== "reports") return null;
      const holds = holdKinds(metadata, lang);
      return holds
        ? tri(
            lang,
            `por denúncias: ${holds}`,
            `by reports: ${holds}`,
            `por denuncias: ${holds}`,
          )
        : tri(lang, "por denúncias", "by reports", "por denuncias");
    }
    case "restored":
      return metadata?.release_hold === true
        ? tri(
            lang,
            "ocultação por denúncias retirada",
            "report hold released",
            "ocultación por denuncias retirada",
          )
        : null;
    case "report_hold_capped":
    case "report_hold_released":
      return holdKinds(metadata, lang);
    default:
      return null;
  }
}

export function platformLabel(platform: string, lang: UiLang) {
  return platform === "desktop"
    ? tri(lang, "Computador", "Desktop", "Computadora")
    : platform === "mobile"
      ? tri(lang, "Celular", "Mobile", "Móvil")
      : platform;
}

export function orientationLabel(orientation: string, lang: UiLang) {
  switch (orientation) {
    case "landscape":
      return tri(lang, "Paisagem", "Landscape", "Horizontal");
    case "portrait":
      return tri(lang, "Retrato", "Portrait", "Vertical");
    default:
      return tri(lang, "Qualquer", "Any", "Cualquiera");
  }
}

/** The kind of check, as the history of checks names it. */
export function checkKindLabel(kind: string, lang: UiLang) {
  switch (kind) {
    case "manual":
      return tri(
        lang,
        "Verificação manual",
        "Manual check",
        "Verificación manual",
      );
    case "submit":
      return tri(lang, "No envio", "At submission", "Al enviar");
    case "approval":
      return tri(lang, "Na aprovação", "At approval", "Al aprobar");
    case "make_live":
      return tri(lang, "Ao tornar ao vivo", "At make-live", "Al publicar");
    case "staff":
      return tri(lang, "Pela equipe", "By staff", "Por el equipo");
    case "scheduled":
      return tri(lang, "Diária", "Daily", "Diaria");
    case "report":
      return tri(lang, "Após denúncia", "After a report", "Tras una denuncia");
    default:
      return kind;
  }
}

const PROOF_FILE = "/.well-known/uloggd-arcade.json";

const URL_INVALID: Copy = [
  "A URL não segue as regras do Arcade: https, na porta padrão, sem consulta nem fragmento.",
  "The URL does not follow Arcade's rules: https, on the default port, with no query or fragment.",
  "La URL no sigue las reglas de Arcade: https, en el puerto predeterminado, sin consulta ni fragmento.",
];

const CHECK_ERROR: Record<string, Copy> = {
  proof_status: [
    `O arquivo ${PROOF_FILE} não respondeu 200.`,
    `The ${PROOF_FILE} file did not answer 200.`,
    `El archivo ${PROOF_FILE} no respondió 200.`,
  ],
  proof_invalid: [
    `O arquivo ${PROOF_FILE} não é um JSON com a lista "apps".`,
    `The ${PROOF_FILE} file is not JSON with an "apps" list.`,
    `El archivo ${PROOF_FILE} no es un JSON con la lista "apps".`,
  ],
  proof_too_large: [
    `O arquivo ${PROOF_FILE} passou de 4 KiB.`,
    `The ${PROOF_FILE} file is over 4 KiB.`,
    `El archivo ${PROOF_FILE} supera 4 KiB.`,
  ],
  proof_app_missing: [
    `O arquivo ${PROOF_FILE} não lista o ID deste aplicativo.`,
    `The ${PROOF_FILE} file does not list this application's ID.`,
    `El archivo ${PROOF_FILE} no incluye el ID de esta aplicación.`,
  ],
  url_invalid: URL_INVALID,
  // The URL fetcher's own name for a URL it refuses to parse.
  invalid_url: URL_INVALID,
  url_denied: [
    "Este endereço não é aceito no Arcade.",
    "This address is not accepted on Arcade.",
    "Esta dirección no se acepta en Arcade.",
  ],
  dns_failed: [
    "O nome do site não foi encontrado no DNS.",
    "The site's name was not found in DNS.",
    "El nombre del sitio no se encontró en el DNS.",
  ],
  address_refused: [
    "O nome do site aponta para um endereço que não é público.",
    "The site's name points at an address that is not public.",
    "El nombre del sitio apunta a una dirección que no es pública.",
  ],
  timeout: [
    "O site demorou demais para responder.",
    "The site took too long to answer.",
    "El sitio tardó demasiado en responder.",
  ],
  tls_failed: [
    "A conexão segura (TLS) com o site falhou.",
    "The secure (TLS) connection to the site failed.",
    "La conexión segura (TLS) con el sitio falló.",
  ],
  too_large: [
    "A resposta passou do tamanho que o verificador lê.",
    "The answer was larger than the checker reads.",
    "La respuesta superó el tamaño que lee el verificador.",
  ],
  connection_failed: [
    "Não deu para conectar ao site.",
    "The site could not be reached.",
    "No se pudo conectar con el sitio.",
  ],
  checker_failed: [
    "O verificador falhou desta vez. Verifique de novo.",
    "The checker failed this time. Check again.",
    "El verificador falló esta vez. Verifica de nuevo.",
  ],
};

/**
 * The checker's error code (`UrlCheck.error`, and the data events URL's), as
 * a sentence. The codes are a closed list (the proof's, the fetcher's, the
 * URL rules'); one this build does not know still reads as words.
 */
export function checkErrorLabel(code: string, lang: UiLang) {
  const copy = CHECK_ERROR[code];
  return copy
    ? say(lang, copy)
    : tri(
        lang,
        "A verificação parou num erro inesperado. Verifique de novo.",
        "The check stopped on an unexpected error. Check again.",
        "La verificación se detuvo por un error inesperado. Verifica de nuevo.",
      );
}
