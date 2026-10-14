import "server-only";
import { getSiteConfig } from "@/shared/constants/site-config";
import {
  createResendNoticeMailer,
  type NoticeEmail,
  type NoticeMailer,
} from "@/integrations/resend/notice-mailer";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { ownerContact } from "./arcade-calls";

/**
 * The emails an Arcade developer gets (`arcade.md` 2.2 and 9.4).
 *
 * Every sensitive action on a game (submitting, going live, removing) is
 * mailed to its owner, so a stolen session that does one of them is noticed
 * by the person whose account it is. Every decision that changes something
 * is mailed too, and only those: a re-review scheduled by hand is never
 * announced (0128), so one that passes says nothing, and one that suspends
 * is mailed as the suspension it is. A suspend or a restore that found the
 * game already so is not mailed again. None of them ever names the
 * reviewer: the developer hears from "a moderação", whoever it was, because
 * a reviewer who can be found can be pressured.
 *
 * Sending never fails the request that caused it. The address and language
 * come from `private.arcade_owner_contact`, read by the backend role; the
 * address is never logged.
 */

export type ArcadeMailEvent =
  | { kind: "listing_submitted" }
  | { kind: "release_submitted"; release: number | null }
  | { kind: "release_live"; release: number | null; rollback: boolean }
  | { kind: "app_removed" }
  | {
      kind: "release_decided";
      release: number | null;
      decision: string;
      reasons: string[];
      note: string | null;
    }
  | {
      kind: "listing_decided";
      decision: string;
      reasons: string[];
      note: string | null;
    }
  /**
   * By moderation, a re-review or the kill switch on the game. `note` is
   * the reason staff wrote for the developer; `reasons` the canned ones.
   */
  | { kind: "app_suspended"; reasons: string[]; note: string | null }
  /**
   * By moderation, or by a passing check that lists a hidden game again
   * (`by: "checks"`), which no person decided and the email does not say
   * one did.
   */
  | { kind: "app_restored"; note: string | null; by?: "checks" }
  | { kind: "app_hidden"; hidden_reason: string | null }
  | { kind: "data_events_failing" };

type Written = { subject: string; paragraphs: string[] };

/**
 * The words for a canned review reason and a hidden reason, which the portal
 * and the console share (`components/moderation/arcade-labels.ts`). Passed
 * in rather than imported, so the routes that send mail do not load a UI
 * module (and the icons it reaches) until an email is actually written.
 */
export type MailLabels = {
  reviewReason: (reason: string, lang: UiLang) => string;
  hiddenReason: (
    reason: string | null | undefined,
    lang: UiLang,
  ) => string | null;
};

const ITS_YOU = (lang: UiLang) =>
  tri(
    lang,
    "Se não foi você, entre no uloggd e reveja a segurança da sua conta agora.",
    "If this was not you, sign in to uloggd and review your account's security now.",
    "Si no fuiste tú, entra en uloggd y revisa la seguridad de tu cuenta ahora.",
  );

function numbered(release: number | null) {
  return release === null ? "" : ` #${release}`;
}

/** The decision's reasons and note, as the developer reads them. */
function why(
  labels: MailLabels,
  lang: UiLang,
  reasons: string[],
  note: string | null,
): string[] {
  const lines: string[] = [];
  if (reasons.length)
    lines.push(
      `${tri(lang, "Motivos", "Reasons", "Motivos")}: ${reasons
        .map((reason) => labels.reviewReason(reason, lang))
        .join("; ")}.`,
    );
  if (note?.trim())
    lines.push(
      `${tri(lang, "Observação da moderação", "Note from moderation", "Nota de la moderación")}: ${note.trim()}`,
    );
  return lines;
}

/** The words of each email; exported for the tests. */
export function writeArcadeMail(
  lang: UiLang,
  game: string,
  event: ArcadeMailEvent,
  labels: MailLabels,
): Written {
  switch (event.kind) {
    case "listing_submitted":
      return {
        subject: tri(
          lang,
          `Página da loja enviada para revisão: ${game}`,
          `Store page sent for review: ${game}`,
          `Página de la tienda enviada a revisión: ${game}`,
        ),
        paragraphs: [
          tri(
            lang,
            `A nova versão da página de ${game} no Arcade foi enviada para revisão. Os jogadores continuam vendo a versão aprovada até a decisão.`,
            `The new version of the Arcade store page of ${game} was sent for review. Players keep seeing the approved version until the decision.`,
            `La nueva versión de la página de ${game} en Arcade se envió a revisión. Los jugadores siguen viendo la versión aprobada hasta la decisión.`,
          ),
          ITS_YOU(lang),
        ],
      };
    case "release_submitted":
      return {
        subject: tri(
          lang,
          `Lançamento${numbered(event.release)} enviado para revisão: ${game}`,
          `Release${numbered(event.release)} sent for review: ${game}`,
          `Lanzamiento${numbered(event.release)} enviado a revisión: ${game}`,
        ),
        paragraphs: [
          tri(
            lang,
            `O lançamento${numbered(event.release)} de ${game} foi enviado para revisão. Enquanto isso, nada muda para quem joga.`,
            `Release${numbered(event.release)} of ${game} was sent for review. Meanwhile nothing changes for players.`,
            `El lanzamiento${numbered(event.release)} de ${game} se envió a revisión. Mientras tanto, nada cambia para quien juega.`,
          ),
          ITS_YOU(lang),
        ],
      };
    case "release_live":
      return {
        subject: event.rollback
          ? tri(
              lang,
              `${game} voltou ao lançamento${numbered(event.release)}`,
              `${game} is back on release${numbered(event.release)}`,
              `${game} volvió al lanzamiento${numbered(event.release)}`,
            )
          : tri(
              lang,
              `Lançamento${numbered(event.release)} ao vivo: ${game}`,
              `Release${numbered(event.release)} is live: ${game}`,
              `Lanzamiento${numbered(event.release)} en vivo: ${game}`,
            ),
        paragraphs: [
          tri(
            lang,
            `O lançamento${numbered(event.release)} de ${game} agora é o que os jogadores abrem no Arcade.`,
            `Release${numbered(event.release)} of ${game} is now what players open on Arcade.`,
            `El lanzamiento${numbered(event.release)} de ${game} es ahora lo que los jugadores abren en Arcade.`,
          ),
          ITS_YOU(lang),
        ],
      };
    case "app_removed":
      return {
        subject: tri(
          lang,
          `${game} foi removido do Arcade`,
          `${game} was removed from Arcade`,
          `${game} se eliminó de Arcade`,
        ),
        paragraphs: [
          tri(
            lang,
            `${game} saiu do Arcade. O endereço e a origem continuam reservados a você, e os registros ficam guardados por 180 dias.`,
            `${game} left Arcade. Its address and origin stay reserved to you, and its records are kept for 180 days.`,
            `${game} salió de Arcade. La dirección y el origen siguen reservados para ti, y los registros se guardan 180 días.`,
          ),
          ITS_YOU(lang),
        ],
      };
    case "release_decided": {
      const approved = event.decision === "approved";
      return {
        subject: approved
          ? tri(
              lang,
              `Lançamento${numbered(event.release)} aprovado: ${game}`,
              `Release${numbered(event.release)} approved: ${game}`,
              `Lanzamiento${numbered(event.release)} aprobado: ${game}`,
            )
          : tri(
              lang,
              `Lançamento${numbered(event.release)} recusado: ${game}`,
              `Release${numbered(event.release)} not approved: ${game}`,
              `Lanzamiento${numbered(event.release)} rechazado: ${game}`,
            ),
        paragraphs: [
          approved
            ? tri(
                lang,
                `A moderação aprovou o lançamento${numbered(event.release)} de ${game}. Você pode torná-lo ao vivo no portal.`,
                `Moderation approved release${numbered(event.release)} of ${game}. You can make it live in the portal.`,
                `La moderación aprobó el lanzamiento${numbered(event.release)} de ${game}. Puedes ponerlo en vivo en el portal.`,
              )
            : tri(
                lang,
                `A moderação recusou o lançamento${numbered(event.release)} de ${game}.`,
                `Moderation did not approve release${numbered(event.release)} of ${game}.`,
                `La moderación rechazó el lanzamiento${numbered(event.release)} de ${game}.`,
              ),
          ...why(labels, lang, event.reasons, event.note),
        ],
      };
    }
    case "listing_decided": {
      const approved = event.decision === "approved";
      return {
        subject: approved
          ? tri(
              lang,
              `Página da loja aprovada: ${game}`,
              `Store page approved: ${game}`,
              `Página de la tienda aprobada: ${game}`,
            )
          : tri(
              lang,
              `Página da loja recusada: ${game}`,
              `Store page not approved: ${game}`,
              `Página de la tienda rechazada: ${game}`,
            ),
        paragraphs: [
          approved
            ? tri(
                lang,
                `A moderação aprovou a nova página de ${game}. Os jogadores já veem esta versão.`,
                `Moderation approved the new page of ${game}. Players now see this version.`,
                `La moderación aprobó la nueva página de ${game}. Los jugadores ya ven esta versión.`,
              )
            : tri(
                lang,
                `A moderação recusou a nova página de ${game}. Os jogadores continuam vendo a versão aprovada.`,
                `Moderation did not approve the new page of ${game}. Players keep seeing the approved version.`,
                `La moderación rechazó la nueva página de ${game}. Los jugadores siguen viendo la versión aprobada.`,
              ),
          ...why(labels, lang, event.reasons, event.note),
        ],
      };
    }
    case "app_suspended":
      return {
        subject: tri(
          lang,
          `${game} foi suspenso no Arcade`,
          `${game} was suspended on Arcade`,
          `${game} se suspendió en Arcade`,
        ),
        paragraphs: [
          tri(
            lang,
            `A moderação suspendeu ${game}. Os jogadores não conseguem abri-lo até uma nova decisão.`,
            `Moderation suspended ${game}. Players cannot open it until a new decision.`,
            `La moderación suspendió ${game}. Los jugadores no pueden abrirlo hasta una nueva decisión.`,
          ),
          ...why(labels, lang, event.reasons, event.note),
        ],
      };
    case "app_restored":
      return {
        subject: tri(
          lang,
          `${game} voltou ao Arcade`,
          `${game} is back on Arcade`,
          `${game} volvió a Arcade`,
        ),
        paragraphs: [
          event.by === "checks"
            ? tri(
                lang,
                `As verificações automáticas de ${game} voltaram a passar, e os jogadores já podem abri-lo de novo.`,
                `The automatic checks of ${game} pass again, and players can open it again.`,
                `Las verificaciones automáticas de ${game} vuelven a pasar, y los jugadores ya pueden abrirlo de nuevo.`,
              )
            : tri(
                lang,
                `A moderação restaurou ${game}, e os jogadores já podem abri-lo de novo.`,
                `Moderation restored ${game}, and players can open it again.`,
                `La moderación restauró ${game}, y los jugadores ya pueden abrirlo de nuevo.`,
              ),
          ...why(labels, lang, [], event.note),
        ],
      };
    case "app_hidden": {
      const reason = labels.hiddenReason(event.hidden_reason, lang);
      return {
        subject: tri(
          lang,
          `${game} foi ocultado do Arcade`,
          `${game} was hidden from Arcade`,
          `${game} se ocultó de Arcade`,
        ),
        paragraphs: [
          tri(
            lang,
            `As verificações automáticas ocultaram ${game}, e os jogadores não conseguem abri-lo por enquanto.`,
            `The automatic checks hid ${game}, and players cannot open it for now.`,
            `Las verificaciones automáticas ocultaron ${game}, y los jugadores no pueden abrirlo por ahora.`,
          ),
          ...(reason ? [reason] : []),
        ],
      };
    }
    case "data_events_failing":
      return {
        subject: tri(
          lang,
          `Eventos de dados não entregues: ${game}`,
          `Data events not delivered: ${game}`,
          `Eventos de datos no entregados: ${game}`,
        ),
        paragraphs: [
          tri(
            lang,
            `O uloggd não conseguiu entregar eventos de dados de jogadores de ${game} ao endereço de eventos do lançamento. As tentativas continuam; veja os pendentes e as falhas em Dados dos jogadores.`,
            `uloggd could not deliver player data events of ${game} to the release's data events URL. Retries continue; see what is pending and what failed under Player data.`,
            `uloggd no pudo entregar eventos de datos de jugadores de ${game} a la dirección de eventos del lanzamiento. Los reintentos continúan; mira los pendientes y los fallos en Datos de jugadores.`,
          ),
          tri(
            lang,
            "Os termos pedem que cada evento seja tratado em até 15 dias. Você recebe no máximo um destes e-mails por dia.",
            "The terms ask for each event to be acted on within 15 days. You get at most one of these emails a day.",
            "Los términos piden atender cada evento en 15 días como máximo. Recibes como máximo uno de estos correos al día.",
          ),
        ],
      };
  }
}

function languageOf(locale: string | null | undefined): UiLang {
  return locale === "en" || locale === "es" ? locale : "pt-BR";
}

declare global {
  var uloggdNoticeMailer: NoticeMailer | null | undefined;
}

/**
 * The mailer, or null where none may send: unconfigured, or an end-to-end
 * run, whose server must never reach the email provider whatever key the
 * environment holds.
 */
function mailer(): NoticeMailer | null {
  if (globalThis.uloggdNoticeMailer !== undefined)
    return globalThis.uloggdNoticeMailer;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_FROM_EMAIL;
  globalThis.uloggdNoticeMailer =
    apiKey && from && process.env.ULOGGD_E2E !== "1"
      ? createResendNoticeMailer(apiKey, from)
      : null;
  return globalThis.uloggdNoticeMailer;
}

/**
 * Emails the app's owner about an event. Never throws: a request that
 * changed something has done so whether or not the email leaves.
 */
export async function sendArcadeMail(
  appId: string,
  game: string | null,
  event: ArcadeMailEvent,
) {
  try {
    const send = mailer();
    if (!send) return;
    const contact = await ownerContact(appId);
    if (!contact?.email) return;
    const lang = languageOf(contact.locale);
    const named =
      game?.trim() ||
      contact.name?.trim() ||
      tri(lang, "seu jogo", "your game", "tu juego");
    const { reviewReasonLabel, hiddenReasonLabel } =
      await import("@/features/arcade/components/moderation/arcade-labels");
    const written = writeArcadeMail(lang, named, event, {
      reviewReason: reviewReasonLabel,
      hiddenReason: hiddenReasonLabel,
    });
    const message: NoticeEmail = {
      to: contact.email,
      locale: lang,
      subject: written.subject,
      paragraphs: written.paragraphs,
      action: {
        label: tri(
          lang,
          "Abrir no portal",
          "Open in the portal",
          "Abrir en el portal",
        ),
        url: `${getSiteConfig().siteUrl}/${lang}/developers/applications/${appId}/arcade`,
      },
    };
    await send.send(message);
  } catch {
    console.error("arcade.mail.failed", { kind: event.kind });
  }
}
