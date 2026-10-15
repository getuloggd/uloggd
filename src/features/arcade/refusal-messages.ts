import {
  isArcadeUrlDeniedDetail,
  type ArcadeRefusalReason as ContractRefusalReason,
  type ArcadeUrlDeniedDetail,
} from "@/features/arcade/contracts";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What every Arcade refusal says, in the reader's language.
 *
 * The definer functions raise a reason code (the vocabulary is section 1 of
 * `docs/architecture/arcade-contract.md`), the routes pass it on as
 * `error.reason`, and this is the one place it becomes words. The player, the
 * store, Settings, the portal and the console all read it from here, so the
 * same refusal never reads two ways. A plain module: the server can render the
 * same sentence, and the tests read it without a browser.
 */

export const ARCADE_REFUSAL_REASONS = [
  // 42501 (403)
  "not_owner",
  "not_allowlisted",
  "two_factor_required",
  "mfa_required",
  "email_unverified",
  "account_too_new",
  "adult_required",
  "terms_required",
  "banned",
  "not_playable",
  "age_restricted",
  "birth_date_required",
  "account_suspended",
  "grant_required",
  "scope_not_declared",
  "play_inactive",
  "passkey_required",
  "own_app",
  "not_reviewer",
  "claim_required",
  "play_time_required",
  "admin_required",
  "remove_from_arcade_first",
  "same_reviewer",
  "publisher_blocked",
  // P0002 (404)
  "app_not_found",
  "release_not_found",
  "listing_not_found",
  "play_not_found",
  "check_not_found",
  "override_not_found",
  // 22023 (400)
  "slug_invalid",
  "slug_reserved",
  "url_invalid",
  "url_denied",
  "data_events_url_required",
  "nickname_invalid",
  "nonce_invalid",
  "fields_invalid",
  "media_invalid",
  // 55006 (409)
  "slug_taken",
  "origin_in_use",
  "release_locked",
  "listing_locked",
  "release_not_approved",
  "check_required",
  "check_failed",
  "check_stale",
  "approval_too_old",
  "provider_changed",
  "rollback_too_far",
  "review_claimed",
  "already_enabled",
  "override_expired",
  "arcade_app_limit",
  "domain_too_new",
  "terms_not_ready",
  // The data-events worker's, never a person's request; worded anyway so it
  // cannot surface as a code.
  "lease_lost",
  // Raised by the routes, never by the database.
  "reauthentication_required",
  "identity_unavailable",
  // 53400 (429): the API's own code, with the seconds to wait beside it.
  "rate_limited",
] as const;

export type ArcadeRefusalReason = (typeof ARCADE_REFUSAL_REASONS)[number];

/**
 * Every reason `contracts.ts` names has words here: a reason added there and
 * not here is a type error, before it can reach anybody as a generic line.
 */
export const ARCADE_REFUSALS_COVERED: [
  Exclude<ContractRefusalReason, ArcadeRefusalReason>,
] extends [never]
  ? true
  : never = true;

export function isArcadeRefusalReason(
  value: unknown,
): value is ArcadeRefusalReason {
  return (
    typeof value === "string" &&
    (ARCADE_REFUSAL_REASONS as readonly string[]).includes(value)
  );
}

type Copy = readonly [pt: string, en: string, es: string];

const MESSAGES: Record<Exclude<ArcadeRefusalReason, "rate_limited">, Copy> = {
  not_owner: [
    "Este aplicativo não é seu.",
    "This application is not yours.",
    "Esta aplicación no es tuya.",
  ],
  not_allowlisted: [
    "O Arcade está em prévia, aberto só a desenvolvedores convidados, e sua conta ainda não está na lista.",
    "Arcade is in preview, open only to invited developers, and your account is not on the list yet.",
    "Arcade está en vista previa, abierto solo a desarrolladores invitados, y tu cuenta aún no está en la lista.",
  ],
  two_factor_required: [
    "Ative a verificação em duas etapas na sua conta para continuar.",
    "Turn on two-factor authentication on your account to continue.",
    "Activa la verificación en dos pasos en tu cuenta para continuar.",
  ],
  mfa_required: [
    "Esta sessão ainda não confirmou a verificação em duas etapas. Digite o código do autenticador e tente de novo.",
    "This session has not confirmed two-factor authentication yet. Enter the code from your authenticator and try again.",
    "Esta sesión aún no confirmó la verificación en dos pasos. Escribe el código del autenticador e inténtalo de nuevo.",
  ],
  email_unverified: [
    "Confirme seu e-mail antes de continuar.",
    "Verify your email before you continue.",
    "Confirma tu correo antes de continuar.",
  ],
  account_too_new: [
    "Sua conta precisa ter pelo menos 30 dias.",
    "Your account needs to be at least 30 days old.",
    "Tu cuenta necesita tener al menos 30 días.",
  ],
  adult_required: [
    "Publicar no Arcade exige ter 18 anos ou mais.",
    "Publishing on Arcade requires being 18 or older.",
    "Publicar en Arcade requiere tener 18 años o más.",
  ],
  terms_required: [
    "Aceite os termos do Arcade para desenvolvedores antes de continuar.",
    "Accept the Arcade developer terms before you continue.",
    "Acepta los términos de Arcade para desarrolladores antes de continuar.",
  ],
  banned: [
    "Uma conta suspensa não pode usar o Arcade.",
    "A suspended account cannot use Arcade.",
    "Una cuenta suspendida no puede usar Arcade.",
  ],
  not_playable: [
    "Este jogo não está disponível agora.",
    "This game is not available right now.",
    "Este juego no está disponible ahora.",
  ],
  age_restricted: [
    "Este jogo não está liberado para a sua idade.",
    "This game is not available for your age.",
    "Este juego no está disponible para tu edad.",
  ],
  birth_date_required: [
    "Informe sua data de nascimento nas configurações para jogar.",
    "Add your date of birth in Settings to play.",
    "Indica tu fecha de nacimiento en Configuración para jugar.",
  ],
  account_suspended: [
    "Sua conta está suspensa.",
    "Your account is suspended.",
    "Tu cuenta está suspendida.",
  ],
  grant_required: [
    "Este jogo ainda não tem a sua permissão para isso.",
    "This game does not have your permission for that yet.",
    "Este juego aún no tiene tu permiso para eso.",
  ],
  scope_not_declared: [
    "O jogo pediu uma permissão que o lançamento não declarou.",
    "The game asked for a permission its release did not declare.",
    "El juego pidió un permiso que su lanzamiento no declaró.",
  ],
  play_inactive: [
    "Esta partida não está mais ativa. Abra o jogo de novo.",
    "This play session is no longer active. Open the game again.",
    "Esta partida ya no está activa. Abre el juego de nuevo.",
  ],
  passkey_required: [
    "Esta ação exige uma sessão iniciada com passkey.",
    "This action needs a session signed in with a passkey.",
    "Esta acción requiere una sesión iniciada con passkey.",
  ],
  own_app: [
    "Ninguém revisa nem modera o próprio jogo.",
    "Nobody reviews or moderates their own game.",
    "Nadie revisa ni modera su propio juego.",
  ],
  not_reviewer: [
    "Só revisores nomeados do Arcade podem fazer isso.",
    "Only named Arcade reviewers can do that.",
    "Solo los revisores designados de Arcade pueden hacer eso.",
  ],
  claim_required: [
    "Assuma a revisão antes de decidir. Ela pode ter expirado ou passado para outra pessoa.",
    "Claim the review before deciding. It may have expired or gone to someone else.",
    "Asume la revisión antes de decidir. Puede haber expirado o pasado a otra persona.",
  ],
  play_time_required: [
    "Jogue pelo menos 3 minutos como persona, nesta revisão, antes de aprovar.",
    "Play at least 3 minutes as the persona, in this review, before approving.",
    "Juega al menos 3 minutos como persona, en esta revisión, antes de aprobar.",
  ],
  admin_required: [
    "Só administradores podem fazer isso.",
    "Only admins can do that.",
    "Solo los administradores pueden hacer eso.",
  ],
  remove_from_arcade_first: [
    "Remova do Arcade primeiro.",
    "Remove it from Arcade first.",
    "Quítala de Arcade primero.",
  ],
  same_reviewer: [
    "Quem aprovou o lançamento no ar não faz a re-revisão dele. Fica para outra pessoa da equipe.",
    "Whoever approved the live release does not re-review it. It goes to someone else on the team.",
    "Quien aprobó el lanzamiento publicado no hace su nueva revisión. Queda para otra persona del equipo.",
  ],
  publisher_blocked: [
    "Sua conta não pode publicar no Arcade. Fale com a equipe pelo contato da página Sobre.",
    "Your account cannot publish on Arcade. Contact the team through the About page.",
    "Tu cuenta no puede publicar en Arcade. Habla con el equipo por el contacto de la página Acerca de.",
  ],
  app_not_found: [
    "Este jogo do Arcade não foi encontrado.",
    "This Arcade game was not found.",
    "No se encontró este juego de Arcade.",
  ],
  release_not_found: [
    "Este lançamento não foi encontrado.",
    "This release was not found.",
    "No se encontró este lanzamiento.",
  ],
  // Mostly a developer without a saved store page yet: a test launch, a
  // submission or an image all need one (the player's bar and consent take
  // the game's name and controller from it).
  listing_not_found: [
    "Este jogo ainda não tem uma página da loja salva. Salve a página da loja e tente de novo.",
    "This game has no saved store page yet. Save the store page and try again.",
    "Este juego todavía no tiene una página de la tienda guardada. Guarda la página de la tienda e inténtalo de nuevo.",
  ],
  play_not_found: [
    "Esta partida não foi encontrada. Abra o jogo de novo.",
    "This play session was not found. Open the game again.",
    "No se encontró esta partida. Abre el juego de nuevo.",
  ],
  check_not_found: [
    "Esta verificação não foi encontrada.",
    "This check was not found.",
    "No se encontró esta verificación.",
  ],
  override_not_found: [
    "Nenhuma URL de desenvolvimento ativa para este jogo.",
    "There is no active development URL for this game.",
    "No hay ninguna URL de desarrollo activa para este juego.",
  ],
  slug_invalid: [
    "O endereço deve ter de 3 a 40 caracteres: letras minúsculas, números e hífens, sem hífen no começo ou no fim.",
    "The address must be 3 to 40 characters: lowercase letters, numbers and hyphens, with no hyphen at either end.",
    "La dirección debe tener de 3 a 40 caracteres: letras minúsculas, números y guiones, sin guion al principio ni al final.",
  ],
  slug_reserved: [
    "Este endereço é reservado. Escolha outro.",
    "This address is reserved. Choose another.",
    "Esta dirección está reservada. Elige otra.",
  ],
  url_invalid: [
    "Esta URL não segue as regras: https na porta padrão, sem usuário, consulta nem fragmento, e um domínio público.",
    "This URL breaks the rules: https on the default port, no user, query or fragment, and a public domain.",
    "Esta URL no cumple las reglas: https en el puerto predeterminado, sin usuario, consulta ni fragmento, y un dominio público.",
  ],
  url_denied: [
    "Este domínio não é aceito no Arcade.",
    "This domain is not accepted on Arcade.",
    "Este dominio no se acepta en Arcade.",
  ],
  data_events_url_required: [
    "Um lançamento que pede identify precisa de uma URL de eventos de dados.",
    "A release that asks for identify needs a data events URL.",
    "Un lanzamiento que pide identify necesita una URL de eventos de datos.",
  ],
  nickname_invalid: [
    "O apelido deve ter de 2 a 32 caracteres, sem caracteres invisíveis.",
    "The nickname must be 2 to 32 characters, with no invisible characters.",
    "El apodo debe tener de 2 a 32 caracteres, sin caracteres invisibles.",
  ],
  nonce_invalid: [
    "O jogo fez um pedido inválido.",
    "The game made an invalid request.",
    "El juego hizo una solicitud no válida.",
  ],
  fields_invalid: [
    "Alguns campos não estão certos. Confira e tente de novo.",
    "Some fields are not right. Check them and try again.",
    "Algunos campos no están bien. Revísalos e inténtalo de nuevo.",
  ],
  media_invalid: [
    "Esta imagem não serve aqui. Confira o formato e o tamanho.",
    "This image does not fit here. Check its format and size.",
    "Esta imagen no sirve aquí. Revisa el formato y el tamaño.",
  ],
  slug_taken: [
    "Este endereço já está em uso.",
    "This address is already taken.",
    "Esta dirección ya está en uso.",
  ],
  origin_in_use: [
    "Esta origem já pertence a outro aplicativo. Cada jogo precisa da sua própria origem.",
    "This origin already belongs to another application. Each game needs its own origin.",
    "Este origen ya pertenece a otra aplicación. Cada juego necesita su propio origen.",
  ],
  release_locked: [
    "Um lançamento enviado não muda mais. Crie um novo lançamento.",
    "A submitted release no longer changes. Create a new release.",
    "Un lanzamiento enviado ya no cambia. Crea un lanzamiento nuevo.",
  ],
  listing_locked: [
    "A página da loja está em revisão e não pode ser editada agora.",
    "The store page is under review and cannot be edited right now.",
    "La página de la tienda está en revisión y no se puede editar ahora.",
  ],
  release_not_approved: [
    "Este lançamento ainda não foi aprovado.",
    "This release has not been approved yet.",
    "Este lanzamiento aún no fue aprobado.",
  ],
  check_required: [
    "Verifique a URL antes de continuar.",
    "Check the URL before you continue.",
    "Verifica la URL antes de continuar.",
  ],
  check_failed: [
    "A verificação da URL falhou. Corrija o que ela apontou e verifique de novo.",
    "The URL check failed. Fix what it found and check again.",
    "La verificación de la URL falló. Corrige lo que encontró y verifica de nuevo.",
  ],
  check_stale: [
    "A última verificação ficou velha. Verifique a URL de novo.",
    "The last check is too old. Check the URL again.",
    "La última verificación quedó vieja. Verifica la URL de nuevo.",
  ],
  approval_too_old: [
    "A aprovação tem mais de 90 dias. Reenvie como novo lançamento.",
    "The approval is more than 90 days old. Resubmit it as a new release.",
    "La aprobación tiene más de 90 días. Reenvíalo como nuevo lanzamiento.",
  ],
  provider_changed: [
    "A hospedagem mudou desde a aprovação. Envie um novo lançamento para revisão.",
    "The hosting provider changed since the approval. Submit a new release for review.",
    "El proveedor de alojamiento cambió desde la aprobación. Envía un lanzamiento nuevo a revisión.",
  ],
  rollback_too_far: [
    "Só dá para voltar ao lançamento imediatamente anterior. Reenvie este como novo lançamento.",
    "You can only roll back to the release right before. Resubmit this one as a new release.",
    "Solo se puede volver al lanzamiento inmediatamente anterior. Reenvía este como nuevo lanzamiento.",
  ],
  review_claimed: [
    "Outra pessoa já está revisando isto.",
    "Someone else is already reviewing this.",
    "Otra persona ya está revisando esto.",
  ],
  already_enabled: [
    "O Arcade já está ativado neste aplicativo.",
    "Arcade is already enabled on this application.",
    "Arcade ya está activado en esta aplicación.",
  ],
  override_expired: [
    "A URL de desenvolvimento expirou. Salve de novo para renovar.",
    "The development URL expired. Save it again to renew it.",
    "La URL de desarrollo caducó. Guárdala de nuevo para renovarla.",
  ],
  arcade_app_limit: [
    "Você chegou ao limite de jogos no Arcade.",
    "You reached the limit of Arcade games.",
    "Llegaste al límite de juegos en Arcade.",
  ],
  domain_too_new: [
    "Este domínio foi registrado há pouco tempo para o Arcade. Use um domínio mais antigo ou tente de novo mais tarde.",
    "This domain was registered too recently for Arcade. Use an older domain or try again later.",
    "Este dominio se registró hace muy poco para Arcade. Usa un dominio más antiguo o inténtalo de nuevo más tarde.",
  ],
  // Staff's, from the settings: the developer never meets it.
  terms_not_ready: [
    "A publicação aberta só pode ser ligada depois que a versão dos termos aprovada pela assessoria for publicada.",
    "Open publishing can only be turned on after the terms version approved by counsel is published.",
    "La publicación abierta solo se puede activar después de que se publique la versión de los términos aprobada por la asesoría.",
  ],
  lease_lost: [
    "Esta entrega de eventos já foi encerrada ou passou do prazo.",
    "This event delivery was already closed or ran out of time.",
    "Esta entrega de eventos ya se cerró o se le acabó el plazo.",
  ],
  reauthentication_required: [
    "Por segurança, entre de novo antes de continuar.",
    "For your safety, sign in again before you continue.",
    "Por seguridad, inicia sesión de nuevo antes de continuar.",
  ],
  identity_unavailable: [
    "A identidade do Arcade está fora do ar agora. Tente de novo mais tarde.",
    "Arcade identity is unavailable right now. Try again later.",
    "La identidad de Arcade no está disponible ahora. Inténtalo de nuevo más tarde.",
  ],
};

/** "5 minutos", "1 hour", "30 segundos": how long to wait, rounded up. */
export function arcadeWaitText(seconds: number, lang: UiLang) {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60)
    return total === 1
      ? tri(lang, "1 segundo", "1 second", "1 segundo")
      : tri(lang, `${total} segundos`, `${total} seconds`, `${total} segundos`);
  if (total < 3600) {
    const minutes = Math.ceil(total / 60);
    return minutes === 1
      ? tri(lang, "1 minuto", "1 minute", "1 minuto")
      : tri(
          lang,
          `${minutes} minutos`,
          `${minutes} minutes`,
          `${minutes} minutos`,
        );
  }
  const hours = Math.ceil(total / 3600);
  return hours === 1
    ? tri(lang, "1 hora", "1 hour", "1 hora")
    : tri(lang, `${hours} horas`, `${hours} hours`, `${hours} horas`);
}

/**
 * The sentence for one reason. A rate limit names the wait when the route
 * said it (`retry_after`, the database's HINT). A reason this build does not
 * know yet (a newer server during a deploy) reads as a plain refusal rather
 * than as its code.
 */
export function arcadeRefusalMessage(
  reason: string | null | undefined,
  lang: UiLang,
  retryAfterSeconds?: number | null,
) {
  if (reason === "rate_limited") {
    return typeof retryAfterSeconds === "number" &&
      Number.isFinite(retryAfterSeconds) &&
      retryAfterSeconds > 0
      ? tri(
          lang,
          `Muitas tentativas seguidas. Tente de novo em ${arcadeWaitText(retryAfterSeconds, lang)}.`,
          `Too many attempts in a row. Try again in ${arcadeWaitText(retryAfterSeconds, lang)}.`,
          `Demasiados intentos seguidos. Inténtalo de nuevo en ${arcadeWaitText(retryAfterSeconds, lang)}.`,
        )
      : tri(
          lang,
          "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
          "Too many attempts in a row. Wait a little and try again.",
          "Demasiados intentos seguidos. Espera un poco e inténtalo de nuevo.",
        );
  }
  if (isArcadeRefusalReason(reason) && reason !== "rate_limited") {
    const [pt, en, es] = MESSAGES[reason];
    return tri(lang, pt, en, es);
  }
  return tri(
    lang,
    "Não deu para concluir. Tente de novo.",
    "It could not be done. Try again.",
    "No se pudo completar. Inténtalo de nuevo.",
  );
}

/**
 * A `fields_invalid` refusal whose field says more than which input it was:
 * the store page's name or tagline using a word only uloggd may use
 * (`name_reserved`, `tagline_reserved`, from `arcade_reserved_words`). The
 * words listed are ones the database refuses in the reader's language or in
 * English. Null for any other field, which the form words itself.
 */
export function arcadeFieldRefusal(
  field: string | null | undefined,
  lang: UiLang,
) {
  switch (field) {
    case "name_reserved":
      return tri(
        lang,
        "Este nome usa uma palavra reservada, como uloggd, oficial, verificado, suporte, login, admin ou moderação. Tire essa palavra e salve de novo.",
        "This name uses a reserved word, such as uloggd, official, verified, support, login, admin or moderation. Take that word out and save again.",
        "Este nombre usa una palabra reservada, como uloggd, oficial, verificado, login, admin o moderador. Quita esa palabra y guarda de nuevo.",
      );
    case "tagline_reserved":
      return tri(
        lang,
        "Esta frase usa uma palavra reservada, como uloggd, oficial, verificado, suporte, login, admin ou moderação. Tire essa palavra e salve de novo.",
        "This tagline uses a reserved word, such as uloggd, official, verified, support, login, admin or moderation. Take that word out and save again.",
        "Este eslogan usa una palabra reservada, como uloggd, oficial, verificado, login, admin o moderador. Quita esa palabra y guarda de nuevo.",
      );
    default:
      return null;
  }
}

/**
 * Why an image was not taken for the store page: the media route's
 * `media_invalid` carries a `detail` (the format, the size, an animation, the
 * screening), and an outage of the image host or the screening has reasons
 * of its own that mean "try again shortly". Null when neither applies, so the
 * reason's own sentence stands.
 */
export function arcadeMediaRefusal(
  reason: string | null | undefined,
  detail: string | null | undefined,
  lang: UiLang,
) {
  if (
    reason === "upload_unavailable" ||
    reason === "screening_unavailable" ||
    reason === "upload_failed"
  )
    return tri(
      lang,
      "Não deu para receber a imagem agora. Tente de novo daqui a pouco.",
      "The image could not be taken right now. Try again shortly.",
      "No se pudo recibir la imagen ahora. Inténtalo de nuevo en un rato.",
    );
  if (reason !== "media_invalid") return null;
  switch (detail) {
    case "sensitive_image":
      return tri(
        lang,
        "Esta imagem não é aceita na loja.",
        "This image is not accepted in the store.",
        "Esta imagen no se acepta en la tienda.",
      );
    case "animated":
      return tri(
        lang,
        "A capa e as capturas precisam ser imagens estáticas.",
        "The cover and the screenshots must be still images.",
        "La portada y las capturas deben ser imágenes estáticas.",
      );
    case "unsupported_animation":
    case "too_many_frames":
    case "animation_too_long":
      return tri(
        lang,
        "Esta animação não é aceita. Envie uma imagem estática ou uma animação mais curta.",
        "This animation is not accepted. Upload a still image or a shorter animation.",
        "Esta animación no se acepta. Sube una imagen estática o una animación más corta.",
      );
    case "too_large":
    case "too_many_pixels":
      return tri(
        lang,
        "A imagem é grande demais. Envie um arquivo menor.",
        "The image is too large. Upload a smaller file.",
        "La imagen es demasiado grande. Sube un archivo más pequeño.",
      );
    case "invalid_format":
    case "invalid_image":
      return tri(
        lang,
        "Este arquivo não é uma imagem aceita. Envie PNG, JPEG, WebP, AVIF ou GIF.",
        "This file is not an accepted image. Upload PNG, JPEG, WebP, AVIF or GIF.",
        "Este archivo no es una imagen aceptada. Sube PNG, JPEG, WebP, AVIF o GIF.",
      );
    default:
      return null;
  }
}

const URL_DENIED: Record<ArcadeUrlDeniedDetail, Copy> = {
  idn: [
    "Endereços internacionais ainda não são aceitos.",
    "International addresses are not accepted yet.",
    "Las direcciones internacionales aún no se aceptan.",
  ],
  idn_invalid: [
    "Este endereço internacional não é válido aqui: use só letras, números e hífens, sem emoji nem símbolos.",
    "This international address is not valid here: use only letters, digits and hyphens, with no emoji or symbols.",
    "Esta dirección internacional no es válida aquí: usa solo letras, números y guiones, sin emoji ni símbolos.",
  ],
  idn_script: [
    "Este endereço internacional usa uma escrita que não é aceita, ou mistura escritas ou números de sistemas diferentes.",
    "This international address uses a script that is not accepted, or mixes scripts or digits from different systems.",
    "Esta dirección internacional usa una escritura que no se acepta, o mezcla escrituras o números de sistemas distintos.",
  ],
  idn_confusable: [
    "Este endereço pode ser confundido com outro, escrito com letras parecidas, e não é aceito.",
    "This address can be mistaken for another one written with look-alike letters, so it is not accepted.",
    "Esta dirección puede confundirse con otra escrita con letras parecidas, así que no se acepta.",
  ],
  network: [
    "Este domínio está numa rede de hospedagem ou num registrador que o Arcade não aceita.",
    "This domain is on a hosting network or with a registrar that Arcade does not accept.",
    "Este dominio está en una red de alojamiento o con un registrador que Arcade no acepta.",
  ],
};

/**
 * Why an address was refused, when `url_denied` carries a `detail`
 * (`ArcadeUrlDeniedDetail`): an internationalized name, or a network staff
 * refused. Null for any other refusal or detail, so the reason's own
 * sentence stands.
 */
export function arcadeUrlRefusal(
  reason: string | null | undefined,
  detail: string | null | undefined,
  lang: UiLang,
) {
  if (reason !== "url_denied" || !isArcadeUrlDeniedDetail(detail)) return null;
  const [pt, en, es] = URL_DENIED[detail];
  return tri(lang, pt, en, es);
}

/**
 * A refusal as the routes send it, whatever carried it: the API client's
 * `ApiError` (`code`, `status`, `extra.reason`, `extra.retry_after`,
 * `extra.detail`), the `{ error: { code, reason, retry_after, detail } }`
 * body itself, or the console route's `{ error: "refused", reason }`.
 */
export type ArcadeRefusal = {
  /** A reason from the vocabulary, or the API's own code when none came. */
  reason: string | null;
  retryAfter: number | null;
  status: number | null;
  /** What the refusal adds to its reason (`ArcadeErrorBody`), when it came. */
  detail: string | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

export function arcadeRefusalFrom(
  error: unknown,
  status: number | null = null,
): ArcadeRefusal {
  const outer = record(error);
  // An error envelope, or the ApiError the client threw, or its `extra`.
  const inner = record(outer?.error) ?? outer;
  const extra = record(inner?.extra);
  const reason =
    [inner?.reason, extra?.reason, outer?.reason].find(
      (value): value is string => typeof value === "string" && value !== "",
    ) ?? null;
  const code =
    [inner?.code, typeof outer?.error === "string" ? outer.error : null].find(
      (value): value is string => typeof value === "string" && value !== "",
    ) ?? null;
  const wait = [inner?.retry_after, extra?.retry_after, outer?.retry_after]
    .map((value) => (typeof value === "string" ? Number(value) : value))
    .find(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value),
    );
  const said = typeof inner?.status === "number" ? inner.status : status;
  const detail =
    [inner?.detail, extra?.detail, outer?.detail].find(
      (value): value is string => typeof value === "string" && value !== "",
    ) ?? null;
  return {
    reason:
      reason ??
      (code === "rate_limited" || said === 429 ? "rate_limited" : code),
    retryAfter: wait ?? null,
    status: said,
    detail,
  };
}

/**
 * The sentence for any failed Arcade call, from what `arcadeRefusalFrom`
 * reads: a refused address says why when its `detail` does.
 */
export function arcadeErrorMessage(
  error: unknown,
  lang: UiLang,
  status: number | null = null,
) {
  const refusal = arcadeRefusalFrom(error, status);
  const address = arcadeUrlRefusal(refusal.reason, refusal.detail, lang);
  if (address) return address;
  if (
    refusal.reason === "rate_limited" ||
    isArcadeRefusalReason(refusal.reason)
  )
    return arcadeRefusalMessage(refusal.reason, lang, refusal.retryAfter);
  if (refusal.reason === "network")
    return tri(
      lang,
      "A conexão caiu antes da resposta. Confira a internet e tente de novo.",
      "The connection dropped before the answer. Check your internet and try again.",
      "La conexión se cayó antes de la respuesta. Revisa tu internet e inténtalo de nuevo.",
    );
  return arcadeRefusalMessage(null, lang);
}
