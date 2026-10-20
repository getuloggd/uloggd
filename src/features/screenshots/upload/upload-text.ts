import {
  clipEncodeStateText,
  clipSizeText,
} from "@/features/media/clip-encoder/clip-encoder-text";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { BatchProgress, ItemProgress } from "./upload-progress";
import { ACCOUNT_CHANGE_WAIT_MS } from "./upload-queue-model";

/**
 * The upload queue's words, in pt-BR, English and Spanish: sizes, rates and
 * the time left as the reader's own numbers, each item's stage, and the
 * tray's lines. The refusals stay in `gallery-upload-text.ts`, shared with
 * the dialog.
 */

const MB = 1024 * 1024;
const KB = 1024;

type ByteUnit = "MB" | "KB";

/**
 * The bytes an upload has sent, said one way wherever they are said (an
 * item's line, the batch's, with or without a total): in the unit of the
 * amount they are part of, megabytes with one decimal from one megabyte
 * and kilobytes under it, and rounded down, so they never read as more
 * than went. Rounded to the nearest, the batch said "1,3 MB enviados"
 * over an item's "1,2 de 1,8 MB" for the same bytes.
 */
function unitOf(bytes: number): ByteUnit {
  return bytes >= MB ? "MB" : "KB";
}

function sentIn(unit: ByteUnit, bytes: number) {
  const sent = Math.max(0, bytes);
  return unit === "MB"
    ? Math.floor((sent / MB) * 10) / 10
    : Math.floor(sent / KB);
}

function amountFormat(lang: UiLang, unit: ByteUnit) {
  // One decimal always in megabytes, so the number keeps its width as it
  // climbs.
  return unit === "MB"
    ? new Intl.NumberFormat(lang, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : new Intl.NumberFormat(lang, { maximumFractionDigits: 0 });
}

/**
 * "2,1 de 6,8 MB": the bytes sent of the bytes to send, in one unit. The
 * total is rounded to the nearest, what has gone down, so it never reads as
 * done before it is. Under a megabyte, kilobytes ("120 de 340 KB").
 */
export function transferText(lang: UiLang, loaded: number, total: number) {
  const of = tri(lang, "de", "of", "de");
  const unit = unitOf(total);
  const number = amountFormat(lang, unit);
  const size =
    unit === "MB"
      ? Math.round((total / MB) * 10) / 10
      : Math.max(1, Math.round(total / KB));
  const sent = Math.min(size, sentIn(unit, loaded));
  return `${number.format(sent)} ${of} ${number.format(size)} ${unit}`;
}

/**
 * "4,2 MB enviados": the bytes gone, while the batch's total is not known.
 * `of` is what is known of it so far, which picks the unit as a total does,
 * so 343 KB of a 1,8 MB picture reads "0,3 MB enviados", as its own line
 * says "0,3 de 1,8 MB".
 */
export function sentText(lang: UiLang, bytes: number, of = bytes) {
  const unit = unitOf(Math.max(bytes, of));
  const size = `${amountFormat(lang, unit).format(sentIn(unit, bytes))} ${unit}`;
  return tri(lang, `${size} enviados`, `${size} sent`, `${size} enviados`);
}

/** "1,2 MB/s". */
export function rateText(lang: UiLang, bytesPerSecond: number) {
  return `${clipSizeText(lang, Math.max(1, bytesPerSecond))}/s`;
}

/**
 * "31%", in the reader's own way of writing it. Rounded down, as the bytes
 * are, so 99.6% never reads as 100% before it is.
 */
export function percentText(lang: UiLang, share: number) {
  return new Intl.NumberFormat(lang, {
    style: "percent",
    roundingMode: "floor",
  }).format(Math.min(1, Math.max(0, share)));
}

/**
 * "faltam 40 s", "falta 1 min": coarse on purpose. Seconds go by fives and
 * minutes by whole ones, so the line changes when something did; under ten
 * seconds it is "alguns segundos", which no estimate can beat.
 */
export function timeLeftText(lang: UiLang, seconds: number) {
  const left = Math.max(0, seconds);
  if (left < 10)
    return tri(
      lang,
      "faltam alguns segundos",
      "a few seconds left",
      "quedan unos segundos",
    );
  if (left < 57.5) {
    const shown = Math.ceil(left / 5) * 5;
    return tri(
      lang,
      `faltam ${shown} s`,
      `${shown} s left`,
      `quedan ${shown} s`,
    );
  }
  if (left < 3570) {
    const minutes = Math.max(1, Math.round(left / 60));
    return minutes === 1
      ? tri(lang, "falta 1 min", "1 min left", "queda 1 min")
      : tri(
          lang,
          `faltam ${minutes} min`,
          `${minutes} min left`,
          `quedan ${minutes} min`,
        );
  }
  const hours = Math.floor(left / 3600);
  const minutes = Math.round((left - hours * 3600) / 60);
  const span = minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  return hours === 1
    ? tri(lang, `falta ${span}`, `${span} left`, `queda ${span}`)
    : tri(lang, `faltam ${span}`, `${span} left`, `quedan ${span}`);
}

export function waitingText(lang: UiLang) {
  return tri(lang, "Na fila", "Waiting", "En espera");
}

export function sendingText(lang: UiLang) {
  return tri(lang, "Enviando", "Uploading", "Subiendo");
}

/** The last stretch of a send. */
export function nearEndText(lang: UiLang) {
  return tri(lang, "Quase lá", "Almost there", "Casi listo");
}

/**
 * In place of the time left while nothing has been counted for a while:
 * the connection stalled, and no estimate can say when it comes back.
 */
export function quietText(lang: UiLang) {
  return tri(
    lang,
    "Aguardando a conexão",
    "Waiting for the connection",
    "Esperando la conexión",
  );
}

/** Every byte is with the server, which reports nothing while it works. */
export function processingText(lang: UiLang) {
  return tri(
    lang,
    "Processando no servidor",
    "Processing on the server",
    "Procesando en el servidor",
  );
}

export function publishedText(lang: UiLang, kind: ScreenshotKind) {
  return kind === "clip"
    ? tri(lang, "Clip publicado", "Clip posted", "Clip publicado")
    : tri(lang, "Shot publicado", "Shot posted", "Shot publicado");
}

/** A send called back halfway: the server may have had all of it. */
export function cancelledText(lang: UiLang, kind: ScreenshotKind) {
  return kind === "clip"
    ? tri(
        lang,
        "Envio cancelado. O servidor pode já ter recebido o clip e publicá-lo; confira a sua galeria antes de enviar de novo.",
        "Upload cancelled. The server may already have the clip and post it; check your gallery before uploading it again.",
        "Envío cancelado. Puede que el servidor ya tenga el clip y lo publique; revisa tu galería antes de subirlo de nuevo.",
      )
    : tri(
        lang,
        "Envio cancelado. O servidor pode já ter recebido o shot e publicá-lo; confira a sua galeria antes de enviar de novo.",
        "Upload cancelled. The server may already have the shot and post it; check your gallery before uploading it again.",
        "Envío cancelado. Puede que el servidor ya tenga el shot y lo publique; revisa tu galería antes de subirlo de nuevo.",
      );
}

/**
 * The words for where an item is on its way: `stage` without numbers, for a
 * screen reader and the bar's name; `line`, what is shown, with them; and
 * `detail` under it while bytes go, the rate and the time left once they
 * can be trusted.
 */
export function itemStageText(
  lang: UiLang,
  kind: ScreenshotKind,
  progress: ItemProgress,
  compress?: {
    state: Parameters<typeof clipEncodeStateText>[1];
    progress: number;
  },
) {
  switch (progress.stage) {
    case "waiting":
      return {
        stage: waitingText(lang),
        line: waitingText(lang),
        detail: null,
      };
    case "compressing": {
      const state = compress?.state ?? "reading";
      const stage = clipEncodeStateText(lang, state);
      const counting = state !== "reading" && state !== "checking";
      return {
        stage,
        line: counting
          ? clipEncodeStateText(lang, state, compress?.progress ?? 0)
          : stage,
        detail: null,
      };
    }
    case "sending": {
      const stage = progress.near ? nearEndText(lang) : sendingText(lang);
      const parts = [stage];
      if (progress.loaded !== null && progress.total !== null) {
        parts.push(transferText(lang, progress.loaded, progress.total));
        parts.push(
          percentText(lang, progress.loaded / Math.max(1, progress.total)),
        );
      }
      const detail = progress.quiet
        ? quietText(lang)
        : progress.secondsLeft !== null
          ? [
              progress.rate !== null ? rateText(lang, progress.rate) : null,
              timeLeftText(lang, progress.secondsLeft),
            ]
              .filter(Boolean)
              .join(" · ")
          : null;
      return { stage, line: parts.join(" · "), detail };
    }
    case "processing":
      return {
        stage: processingText(lang),
        line: processingText(lang),
        detail: null,
      };
    case "published":
      return {
        stage: publishedText(lang, kind),
        line: publishedText(lang, kind),
        detail: null,
      };
    case "cancelled":
      return {
        stage: cancelledText(lang, kind),
        line: cancelledText(lang, kind),
        detail: null,
      };
    default:
      return { stage: "", line: "", detail: null };
  }
}

/** "2 de 3 publicados". */
export function publishedCountText(
  lang: UiLang,
  published: number,
  total: number,
) {
  return tri(
    lang,
    `${published} de ${total} ${total === 1 ? "publicado" : "publicados"}`,
    `${published} of ${total} posted`,
    `${published} de ${total} ${total === 1 ? "publicado" : "publicados"}`,
  );
}

function failedCountText(lang: UiLang, failed: number) {
  return failed === 1
    ? tri(lang, "1 falhou", "1 failed", "1 falló")
    : tri(lang, `${failed} falharam`, `${failed} failed`, `${failed} fallaron`);
}

/** The batch's bytes: "4,2 de 9,8 MB", or what went while the total is not known. */
export function batchBytesText(lang: UiLang, progress: BatchProgress) {
  if (progress.size <= 0 && progress.sent <= 0) return null;
  return progress.sizeKnown
    ? transferText(lang, progress.sent, progress.size)
    : sentText(lang, progress.sent, progress.size);
}

/**
 * The batch's time left while something goes: the time, the stall's words
 * while nothing is being counted, or nothing while it is not known.
 */
export function batchTimeText(lang: UiLang, progress: BatchProgress) {
  if (progress.inFlight === 0) return null;
  if (progress.quiet) return quietText(lang);
  return progress.secondsLeft !== null
    ? timeLeftText(lang, progress.secondsLeft)
    : null;
}

/**
 * The tray's one line: what is happening and how far the batch has gone
 * ("Enviando 1 de 3 · 18%", the share its bar shows, rounded down), and a
 * second, quieter part (the time left while sending, the failures once
 * done). The last stretch keeps its share ("Quase lá · 96%"); the server's
 * work has none to give, and says only that. `tone` says how it ended.
 */
export function trayHeadline(
  lang: UiLang,
  progress: BatchProgress,
  only: ScreenshotKind | null,
): {
  title: string;
  detail: string | null;
  tone: "working" | "done" | "failed";
} {
  if (progress.inFlight > 0) {
    const share = percentText(lang, progress.fraction);
    const title = progress.processing
      ? processingText(lang)
      : progress.near
        ? `${nearEndText(lang)} · ${share}`
        : tri(
            lang,
            `Enviando ${progress.position} de ${progress.total} · ${share}`,
            `Uploading ${progress.position} of ${progress.total} · ${share}`,
            `Subiendo ${progress.position} de ${progress.total} · ${share}`,
          );
    return {
      title,
      detail: batchTimeText(lang, progress),
      tone: "working",
    };
  }
  if (progress.failed === 0 && progress.cancelled === 0) {
    const title =
      progress.published === 1 && only
        ? publishedText(lang, only)
        : tri(
            lang,
            `${progress.published} itens publicados`,
            `${progress.published} items posted`,
            `${progress.published} elementos publicados`,
          );
    return { title, detail: null, tone: "done" };
  }
  return {
    title: publishedCountText(lang, progress.published, progress.total),
    detail: progress.failed ? failedCountText(lang, progress.failed) : null,
    tone: progress.failed ? "failed" : "done",
  };
}

/** What a screen reader hears once nothing is left on its way. */
export function trayDoneAnnouncement(lang: UiLang, progress: BatchProgress) {
  const published = publishedCountText(
    lang,
    progress.published,
    progress.total,
  );
  const failed = progress.failed
    ? `, ${failedCountText(lang, progress.failed)}`
    : "";
  return tri(
    lang,
    `Envios concluídos: ${published}${failed}.`,
    `Uploads finished: ${published}${failed}.`,
    `Envíos terminados: ${published}${failed}.`,
  );
}

export function trayLabel(lang: UiLang) {
  return tri(
    lang,
    "Envios para a galeria",
    "Gallery uploads",
    "Envíos a la galería",
  );
}

/** The work lives in this tab, which is what the member can lose. */
export function trayKeepsGoingText(lang: UiLang) {
  return tri(
    lang,
    "O envio continua enquanto você navega pelo site, mas para se a aba for fechada.",
    "Uploads keep going while you browse the site, but stop if you close the tab.",
    "El envío sigue mientras navegas por el sitio, pero se detiene si cierras la pestaña.",
  );
}

export function showUploadsText(lang: UiLang, expanded: boolean) {
  return expanded
    ? tri(lang, "Ocultar os envios", "Hide uploads", "Ocultar los envíos")
    : tri(lang, "Mostrar os envios", "Show uploads", "Mostrar los envíos");
}

/** The tray's way to call an item back, which differs once it is being sent. */
export function cancelItemText(lang: UiLang, name: string, sending: boolean) {
  return sending
    ? tri(
        lang,
        `Cancelar o envio de ${name}`,
        `Cancel uploading ${name}`,
        `Cancelar el envío de ${name}`,
      )
    : tri(lang, `Cancelar ${name}`, `Cancel ${name}`, `Cancelar ${name}`);
}

export function uploadAgainText(lang: UiLang) {
  return tri(lang, "Enviar de novo", "Upload again", "Subir de nuevo");
}

/**
 * What closing the dialog says when some of it is queued: only what was
 * never sent is lost; the queue keeps the rest going.
 */
export function galleryQueuedDiscardText(lang: UiLang) {
  return tri(
    lang,
    "O que você ainda não publicou vai se perder. O que já está na fila continua sendo enviado.",
    "What you have not posted yet will be lost. What is already queued keeps uploading.",
    "Lo que todavía no publicaste se perderá. Lo que ya está en la cola se sigue enviando.",
  );
}

/** What an account change does to the queue, which its question says. */
export type AccountChangeLoad = {
  /** Waiting or being compressed, none of it sent: cancelled. */
  cancelled: number;
  /** The kind of the item being sent, which the change waits for. */
  sending: ScreenshotKind | null;
  /** Failed, which nothing sends again once the page loads as another account: dropped. */
  failed: number;
};

function itemCountText(lang: UiLang, count: number) {
  return count === 1
    ? tri(lang, "1 item", "1 item", "1 elemento")
    : tri(lang, `${count} itens`, `${count} items`, `${count} elementos`);
}

/** "1 minuto": how long the change waits for the item being sent. */
function accountWaitText(lang: UiLang) {
  const minutes = Math.max(1, Math.round(ACCOUNT_CHANGE_WAIT_MS / 60_000));
  return minutes === 1
    ? tri(lang, "1 minuto", "a minute", "1 minuto")
    : tri(
        lang,
        `${minutes} minutos`,
        `${minutes} minutes`,
        `${minutes} minutos`,
      );
}

/**
 * The question before "Mudar de conta" or "Sair" while the queue holds work,
 * saying exactly what happens to it: what has not started is cancelled, the
 * item being sent finishes first (within `ACCOUNT_CHANGE_WAIT_MS`), and what
 * failed is dropped. Only items still on their way count as "indo".
 */
export function accountChangeText(
  lang: UiLang,
  kind: "switch" | "signout",
  load: AccountChangeLoad,
) {
  const switching = kind === "switch";
  const going = load.cancelled + (load.sending ? 1 : 0);
  const title = switching
    ? tri(
        lang,
        "Mudar de conta agora?",
        "Switch accounts now?",
        "¿Cambiar de cuenta ahora?",
      )
    : tri(lang, "Sair agora?", "Sign out now?", "¿Cerrar sesión ahora?");
  const parts: string[] = [];
  if (going > 0) {
    const items = itemCountText(lang, going);
    parts.push(
      tri(
        lang,
        `Você tem ${items} indo para a galeria desta conta.`,
        `You have ${items} on the way to this account's gallery.`,
        `Tienes ${items} en camino a la galería de esta cuenta.`,
      ),
    );
  }
  if (load.sending) {
    const what = load.sending;
    const wait = accountWaitText(lang);
    parts.push(
      switching
        ? tri(
            lang,
            `O ${what} que já está sendo enviado termina antes da troca; se levar mais de ${wait}, ele é cancelado.`,
            `The ${what} already uploading finishes before the switch; if it takes more than ${wait}, it is cancelled.`,
            `El ${what} que ya se está subiendo termina antes del cambio; si tarda más de ${wait}, se cancela.`,
          )
        : tri(
            lang,
            `O ${what} que já está sendo enviado termina antes de você sair; se levar mais de ${wait}, ele é cancelado.`,
            `The ${what} already uploading finishes before you sign out; if it takes more than ${wait}, it is cancelled.`,
            `El ${what} que ya se está subiendo termina antes de que cierres sesión; si tarda más de ${wait}, se cancela.`,
          ),
    );
  }
  const effects: string[] = [];
  if (load.cancelled > 0)
    effects.push(
      load.cancelled === 1
        ? tri(
            lang,
            "cancela o item que ainda não começou a ser enviado",
            "cancels the item that has not started uploading",
            "cancela el elemento que todavía no empezó a subirse",
          )
        : tri(
            lang,
            `cancela os ${load.cancelled} itens que ainda não começaram a ser enviados`,
            `cancels the ${load.cancelled} items that have not started uploading`,
            `cancela los ${load.cancelled} elementos que todavía no empezaron a subirse`,
          ),
    );
  if (load.failed > 0)
    effects.push(
      load.failed === 1
        ? tri(
            lang,
            "descarta o item que falhou",
            "drops the item that failed",
            "descarta el elemento que falló",
          )
        : tri(
            lang,
            `descarta os ${load.failed} itens que falharam`,
            `drops the ${load.failed} items that failed`,
            `descarta los ${load.failed} elementos que fallaron`,
          ),
    );
  if (effects.length) {
    const doing = switching
      ? tri(lang, "Mudar de conta", "Switching accounts", "Cambiar de cuenta")
      : tri(lang, "Sair", "Signing out", "Cerrar sesión");
    parts.push(`${doing} ${effects.join(tri(lang, " e ", " and ", " y "))}.`);
  }
  const confirm =
    load.cancelled > 0
      ? switching
        ? tri(
            lang,
            "Cancelar e mudar de conta",
            "Cancel and switch",
            "Cancelar y cambiar de cuenta",
          )
        : tri(
            lang,
            "Cancelar e sair",
            "Cancel and sign out",
            "Cancelar y cerrar sesión",
          )
      : switching
        ? tri(lang, "Mudar de conta", "Switch accounts", "Cambiar de cuenta")
        : tri(lang, "Sair", "Sign out", "Cerrar sesión");
  const stay =
    going > 0
      ? tri(lang, "Continuar enviando", "Keep uploading", "Seguir enviando")
      : tri(lang, "Agora não", "Not now", "Ahora no");
  return { title, description: parts.join(" "), confirm, stay };
}

/**
 * The same question once agreed to, while the change waits for the item
 * being sent: it goes as soon as that item is done, or now, calling the
 * send back. A send called back once every byte is with the server may
 * still be published, as the tray's own cancel says.
 */
export function accountFinishingText(
  lang: UiLang,
  kind: "switch" | "signout",
  sending: ScreenshotKind,
) {
  const switching = kind === "switch";
  const title = tri(
    lang,
    "Terminando o envio",
    "Finishing the upload",
    "Terminando el envío",
  );
  const description = switching
    ? tri(
        lang,
        `A troca de conta acontece assim que o ${sending} terminar de ser enviado. Mudar agora cancela esse envio; se o ${sending} já tiver chegado ao servidor, ele ainda pode ser publicado.`,
        `The switch happens as soon as the ${sending} finishes uploading. Switching now cancels that upload; if the ${sending} already reached the server, it may still be posted.`,
        `El cambio de cuenta ocurre en cuanto el ${sending} termine de subirse. Cambiar ahora cancela ese envío; si el ${sending} ya llegó al servidor, todavía puede publicarse.`,
      )
    : tri(
        lang,
        `Você sai assim que o ${sending} terminar de ser enviado. Sair agora cancela esse envio; se o ${sending} já tiver chegado ao servidor, ele ainda pode ser publicado.`,
        `You sign out as soon as the ${sending} finishes uploading. Signing out now cancels that upload; if the ${sending} already reached the server, it may still be posted.`,
        `Cierras sesión en cuanto el ${sending} termine de subirse. Cerrar sesión ahora cancela ese envío; si el ${sending} ya llegó al servidor, todavía puede publicarse.`,
      );
  const confirm = switching
    ? tri(lang, "Mudar agora", "Switch now", "Cambiar ahora")
    : tri(lang, "Sair agora", "Sign out now", "Cerrar sesión ahora");
  const stay = tri(
    lang,
    "Ficar nesta conta",
    "Stay on this account",
    "Seguir en esta cuenta",
  );
  return { title, description, confirm, stay };
}
