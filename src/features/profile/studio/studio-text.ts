import {
  BLOCKS,
  type BlockType,
  type ProfileBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type { Refusal } from "@/features/profile/layout/layout-operations";
import { findBlock } from "@/features/profile/layout/layout-operations";
import type { Device } from "@/features/profile/layout/profile-layout";
import { LAYOUT_LIMITS } from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveStatus } from "./layout-saver";

/**
 * What the editor says, in the three languages, kept out of the components so
 * the sentences can be tested: a refused operation is announced to a screen
 * reader and shown to everybody, and a move is described as the place it
 * landed, which is the only way somebody who cannot see the canvas knows
 * where a block went.
 */

const LANG_INDEX: Record<UiLang, 0 | 1 | 2> = { "pt-BR": 0, en: 1, es: 2 };

export function langIndex(lang: UiLang) {
  return LANG_INDEX[lang] ?? 0;
}

export function typeName(lang: UiLang, type: BlockType) {
  return BLOCKS[type].name[langIndex(lang)];
}

/**
 * The name a block goes by in the editor: its own title when it has one, so
 * two game shelves can be told apart, and the name of its type otherwise.
 */
export function blockLabel(lang: UiLang, block: ProfileBlock) {
  const config = block.config as { title?: unknown; text?: unknown };
  const own =
    typeof config.title === "string"
      ? config.title.trim()
      : typeof config.text === "string"
        ? config.text.trim()
        : "";
  return own || typeName(lang, block.type);
}

export function deviceName(lang: UiLang, device: Device) {
  return device === "mobile"
    ? tri(lang, "Celular", "Phone", "Móvil")
    : device === "tablet"
      ? tri(lang, "Tablet", "Tablet", "Tableta")
      : tri(lang, "Computador", "Desktop", "Escritorio");
}

/**
 * The block type a refusal is about: the one the operation named in its
 * `detail` (a section copy refused for a block that may appear only once
 * says which), or the one the caller was working on.
 */
export function refusedType(
  outcome: { reason: Refusal; detail?: string },
  fallback?: BlockType,
): BlockType | undefined {
  if (
    outcome.reason === "max_of_type" &&
    outcome.detail &&
    Object.hasOwn(BLOCKS, outcome.detail)
  )
    return outcome.detail as BlockType;
  return fallback;
}

/** The sentence for an operation that was refused, never a silent no. */
export function refusalMessage(
  lang: UiLang,
  reason: Refusal,
  context: { type?: BlockType } = {},
) {
  switch (reason) {
    case "not_found":
      return tri(
        lang,
        "Esse item não está mais no layout.",
        "That item is no longer in the layout.",
        "Ese elemento ya no está en el diseño.",
      );
    case "limit":
      return tri(
        lang,
        `Limite atingido: até ${LAYOUT_LIMITS.blocks} blocos no perfil, ${LAYOUT_LIMITS.blocksPerColumn} por coluna e ${LAYOUT_LIMITS.sections} seções.`,
        `Limit reached: up to ${LAYOUT_LIMITS.blocks} blocks on a profile, ${LAYOUT_LIMITS.blocksPerColumn} per column and ${LAYOUT_LIMITS.sections} sections.`,
        `Límite alcanzado: hasta ${LAYOUT_LIMITS.blocks} bloques en el perfil, ${LAYOUT_LIMITS.blocksPerColumn} por columna y ${LAYOUT_LIMITS.sections} secciones.`,
      );
    case "max_of_type": {
      if (!context.type)
        return tri(
          lang,
          "O perfil já tem o máximo de blocos desse tipo.",
          "The profile already has as many blocks of this kind as it can.",
          "El perfil ya tiene el máximo de bloques de este tipo.",
        );
      const { max } = BLOCKS[context.type];
      const name = typeName(lang, context.type);
      return max === 1
        ? tri(
            lang,
            `${name} só pode aparecer uma vez no perfil.`,
            `${name} can only appear once on a profile.`,
            `${name} solo puede aparecer una vez en el perfil.`,
          )
        : tri(
            lang,
            `O perfil já tem ${max} blocos de ${name}, o máximo.`,
            `The profile already has ${max} ${name} blocks, the most it can.`,
            `El perfil ya tiene ${max} bloques de ${name}, el máximo.`,
          );
    }
    case "required":
      return tri(
        lang,
        "O cabeçalho do perfil é obrigatório: ele não pode ser removido nem escondido.",
        "The profile header is required: it cannot be removed or hidden.",
        "El encabezado del perfil es obligatorio: no se puede quitar ni ocultar.",
      );
    case "edge":
      return tri(
        lang,
        "Não dá para mover mais nessa direção.",
        "It cannot move any further that way.",
        "No se puede mover más en esa dirección.",
      );
    case "span":
      return tri(
        lang,
        "Cada coluna precisa ter pelo menos 3 de 12 partes da largura.",
        "Every column needs at least 3 of the 12 parts of the width.",
        "Cada columna necesita al menos 3 de las 12 partes del ancho.",
      );
    case "invalid":
      return tri(
        lang,
        "Esse valor não é aceito aqui.",
        "That value is not accepted here.",
        "Ese valor no se acepta aquí.",
      );
    case "too_large":
      return tri(
        lang,
        "O layout ficou grande demais para salvar. Encurte algum texto ou remova blocos.",
        "The layout is too large to save. Shorten some text or remove blocks.",
        "El diseño es demasiado grande para guardar. Acorta algún texto o quita bloques.",
      );
  }
}

/**
 * Where a block is, in words: "section 1, column 2, position 3". Positions
 * count from one, the way people do.
 */
export function placeDescription(
  lang: UiLang,
  layout: ProfileLayout,
  blockId: string,
) {
  const place = findBlock(layout, blockId);
  if (!place) return "";
  const section = place.sectionIndex + 1;
  const column = place.columnIndex + 1;
  const position = place.index + 1;
  return place.section.columns.length > 1
    ? tri(
        lang,
        `seção ${section}, coluna ${column}, posição ${position}`,
        `section ${section}, column ${column}, position ${position}`,
        `sección ${section}, columna ${column}, posición ${position}`,
      )
    : tri(
        lang,
        `seção ${section}, posição ${position}`,
        `section ${section}, position ${position}`,
        `sección ${section}, posición ${position}`,
      );
}

export function movedMessage(
  lang: UiLang,
  layout: ProfileLayout,
  blockId: string,
) {
  const place = findBlock(layout, blockId);
  if (!place) return "";
  const name = blockLabel(lang, place.block);
  const where = placeDescription(lang, layout, blockId);
  return tri(
    lang,
    `${name} agora está na ${where}.`,
    `${name} moved to ${where}.`,
    `${name} ahora está en la ${where}.`,
  );
}

export function addedMessage(
  lang: UiLang,
  layout: ProfileLayout,
  blockId: string,
) {
  const place = findBlock(layout, blockId);
  if (!place) return "";
  const name = typeName(lang, place.block.type);
  const where = placeDescription(lang, layout, blockId);
  return tri(
    lang,
    `Novo bloco ${name} na ${where}.`,
    `New ${name} block at ${where}.`,
    `Nuevo bloque ${name} en la ${where}.`,
  );
}

/** "Column 1: 4 of 12", what a divider reads out as it moves. */
export function spansText(lang: UiLang, spans: readonly number[]) {
  return spans.join(" / ") + tri(lang, " de 12", " of 12", " de 12");
}

/**
 * A validation issue in the reader's language. The issues carry English
 * messages for the API's developers; the editor names the rule instead.
 */
export function issueMessage(
  lang: UiLang,
  issue: { code: string; type?: BlockType },
) {
  const reason: Refusal =
    issue.code === "too_large"
      ? "too_large"
      : issue.code === "too_many_blocks"
        ? "limit"
        : issue.code === "too_many_of_type"
          ? "max_of_type"
          : issue.code.startsWith("required")
            ? "required"
            : issue.code === "spans"
              ? "span"
              : "invalid";
  return refusalMessage(lang, reason, { type: issue.type });
}

/** The save status in a few words, for the bar and its live region. */
export function statusText(
  lang: UiLang,
  status: SaveStatus,
  online = true,
): string {
  switch (status.state) {
    case "saved":
      return uiText(lang).saved;
    case "pending":
      return uiText(lang).unsavedChanges;
    case "saving":
      return uiText(lang).saving;
    case "retrying":
      return online
        ? tri(
            lang,
            "Não foi possível salvar, tentando de novo",
            "Could not save, trying again",
            "No se pudo guardar, reintentando",
          )
        : tri(
            lang,
            "Sem conexão, tentando de novo",
            "Offline, retrying",
            "Sin conexión, reintentando",
          );
    case "invalid": {
      const issue = status.issues[0];
      const reason = issue
        ? issueMessage(lang, issue)
        : tri(
            lang,
            "o servidor recusou o layout.",
            "the server refused the layout.",
            "el servidor rechazó el diseño.",
          );
      return tri(
        lang,
        `Não salvo: ${reason}`,
        `Not saved: ${reason}`,
        `No guardado: ${reason}`,
      );
    }
    case "conflict":
      return tri(
        lang,
        "Alterado em outra aba ou aparelho",
        "Changed in another tab or device",
        "Cambiado en otra pestaña o dispositivo",
      );
    case "denied":
      return tri(
        lang,
        "Sua sessão terminou",
        "Your session ended",
        "Tu sesión terminó",
      );
  }
}

/**
 * Why Publish cannot be pressed now, or null when it can. While a save is
 * only waiting or in flight Publish stays available: it sends the save first.
 */
export function publishBlocked(
  lang: UiLang,
  status: SaveStatus,
  differs: boolean,
): string | null {
  if (status.state === "invalid")
    return tri(
      lang,
      "Corrija o que impede o rascunho de ser salvo para publicar.",
      "Fix what keeps the draft from saving to publish it.",
      "Corrige lo que impide guardar el borrador para publicarlo.",
    );
  if (status.state === "conflict")
    return tri(
      lang,
      "Resolva o conflito com a outra aba antes de publicar.",
      "Resolve the conflict with the other tab before publishing.",
      "Resuelve el conflicto con la otra pestaña antes de publicar.",
    );
  if (status.state === "denied")
    return tri(
      lang,
      "Entre de novo para publicar.",
      "Sign in again to publish.",
      "Inicia sesión de nuevo para publicar.",
    );
  if (status.state === "retrying")
    return tri(
      lang,
      "O rascunho ainda não foi salvo. Assim que salvar, dá para publicar.",
      "The draft has not saved yet. Once it saves, it can be published.",
      "El borrador aún no se guardó. En cuanto se guarde, se podrá publicar.",
    );
  if (!differs && status.state === "saved")
    return tri(
      lang,
      "Os visitantes já veem exatamente este layout.",
      "Visitors already see exactly this layout.",
      "Los visitantes ya ven exactamente este diseño.",
    );
  return null;
}

/**
 * What an empty block will show once it has something, for the canvas's
 * placeholder. Visitors never see this: on the public page a block with
 * nothing to show is left out entirely, so the sentence also says that.
 */
export function emptyBlockText(lang: UiLang, block: ProfileBlock): string {
  switch (block.type) {
    case "social":
      return tri(
        lang,
        "Seus links aparecem aqui quando você adicionar redes sociais nas configurações do perfil.",
        "Your links show here once you add social accounts in your profile settings.",
        "Tus enlaces aparecen aquí cuando añadas redes sociales en la configuración del perfil.",
      );
    case "showcase":
      return tri(
        lang,
        "Sua vitrine aparece aqui quando você escrevê-la nas configurações do perfil.",
        "Your showcase shows here once you write it in your profile settings.",
        "Tu vitrina aparece aquí cuando la escribas en la configuración del perfil.",
      );
    case "games":
      return block.config.source === "selected"
        ? block.config.slugs.length
          ? tri(
              lang,
              "Nenhum dos jogos escolhidos foi encontrado no catálogo.",
              "None of the picked games were found in the catalogue.",
              "Ninguno de los juegos elegidos está en el catálogo.",
            )
          : tri(
              lang,
              "Escolha os jogos nas propriedades do bloco.",
              "Pick the games in the block's properties.",
              "Elige los juegos en las propiedades del bloque.",
            )
        : tri(
            lang,
            "Os jogos aparecem aqui quando houver algum deste tipo na sua biblioteca.",
            "Games show here once your library has some of this kind.",
            "Los juegos aparecen aquí cuando tu biblioteca tenga alguno de este tipo.",
          );
    case "reviews":
      return block.config.kinds === "journal"
        ? tri(
            lang,
            "Suas entradas de diário aparecem aqui quando você publicar alguma.",
            "Your journal entries show here once you publish one.",
            "Tus entradas de diario aparecen aquí cuando publiques alguna.",
          )
        : tri(
            lang,
            "Suas avaliações aparecem aqui quando você publicar alguma.",
            "Your reviews show here once you publish one.",
            "Tus reseñas aparecen aquí cuando publiques alguna.",
          );
    case "activity":
      return tri(
        lang,
        "O que você joga, avalia e registra aparece aqui.",
        "What you play, review and log shows here.",
        "Lo que juegas, valoras y registras aparece aquí.",
      );
    case "lists":
      return tri(
        lang,
        "Suas listas públicas que combinam com este filtro aparecem aqui.",
        "Your public lists that match this filter show here.",
        "Tus listas públicas que coinciden con este filtro aparecen aquí.",
      );
    case "screenshots":
      return tri(
        lang,
        "Seus shots e clips aparecem aqui quando você publicar algum.",
        "Your shots and clips show here once you publish one.",
        "Tus shots y clips aparecen aquí cuando publiques alguno.",
      );
    case "image":
      return block.config.source
        ? tri(
            lang,
            "A imagem escolhida não está mais disponível. Escolha outra nas propriedades.",
            "The picked image is no longer available. Pick another in the properties.",
            "La imagen elegida ya no está disponible. Elige otra en las propiedades.",
          )
        : tri(
            lang,
            "Escolha uma imagem sua, um shot ou a capa de um jogo nas propriedades do bloco.",
            "Pick an image of yours, a shot or a game's cover in the block's properties.",
            "Elige una imagen tuya, un shot o la portada de un juego en las propiedades del bloque.",
          );
    case "heatmap":
      return tri(
        lang,
        "Seus dias aparecem aqui quando houver sessões, avaliações ou shots no período.",
        "Your days show here once there are sessions, reviews or shots in the period.",
        "Tus días aparecen aquí cuando haya sesiones, reseñas o shots en el período.",
      );
    case "badges":
      return tri(
        lang,
        "Suas insígnias aparecem aqui quando você conquistar a primeira.",
        "Your badges show here once you earn the first one.",
        "Tus insignias aparecen aquí cuando consigas la primera.",
      );
    case "genres":
      return tri(
        lang,
        "Os gêneros aparecem aqui quando a sua biblioteca tiver jogos que você jogou.",
        "The genres show here once your library has games you played.",
        "Los géneros aparecen aquí cuando tu biblioteca tenga juegos que jugaste.",
      );
    case "text":
      return tri(
        lang,
        "Escreva o texto nas propriedades do bloco.",
        "Write the text in the block's properties.",
        "Escribe el texto en las propiedades del bloque.",
      );
    case "heading":
      return tri(
        lang,
        "Escreva o título nas propriedades do bloco.",
        "Write the heading in the block's properties.",
        "Escribe el título en las propiedades del bloque.",
      );
    default:
      return tri(
        lang,
        "Nada para mostrar ainda.",
        "Nothing to show yet.",
        "Nada que mostrar todavía.",
      );
  }
}

/** Under every empty placeholder: why the visitors' page looks different. */
export function emptyBlockNote(lang: UiLang) {
  return tri(
    lang,
    "Enquanto estiver vazio, este bloco não aparece para os visitantes.",
    "While it is empty, visitors do not see this block.",
    "Mientras esté vacío, los visitantes no ven este bloque.",
  );
}

/** What the save status last said out loud. */
export type Spoken = {
  text: string;
  /** The last thing said was a problem (offline, refused, conflict, signed out). */
  problem: boolean;
  /** When the last "saved" that was said was saved, in ms. */
  savedAt: number;
  /** Counts what was said, so the same words said again are heard again. */
  n: number;
};

/** A "saved" is said again only this long after the last one. */
export const SAVED_QUIET_MS = 60_000;

/**
 * What a screen reader hears about saving. The bar shows every step, but
 * hearing "unsaved changes, saving, saved" at every pause in typing drowns
 * out everything else: problems are said as they happen, "saved" when it
 * ends a problem or after a quiet minute, and the steps in between not at
 * all.
 */
export function spokenStatus(
  previous: Spoken,
  lang: UiLang,
  status: SaveStatus,
  online = true,
): Spoken {
  if (status.state === "pending" || status.state === "saving") return previous;
  if (status.state !== "saved") {
    const text = statusText(lang, status, online);
    return previous.problem && previous.text === text
      ? previous
      : { ...previous, text, problem: true, n: previous.n + 1 };
  }
  const at = (status.at && Date.parse(status.at)) || 0;
  if (!previous.problem && at - previous.savedAt < SAVED_QUIET_MS)
    return previous;
  return {
    text: statusText(lang, status, online),
    problem: false,
    savedAt: at,
    n: previous.n + 1,
  };
}

/** The way out of the editor. It leaves edit mode; it is not a "back". */
export function exitEditorText(lang: UiLang) {
  return tri(lang, "Sair do editor", "Exit editor", "Salir del editor");
}

/**
 * Why leaving now would lose something, for the question asked before the
 * editor closes: the save was tried first and this is what stopped it.
 */
export function leaveWarning(
  lang: UiLang,
  status: SaveStatus,
  online = true,
): string {
  switch (status.state) {
    case "retrying":
      return online
        ? tri(
            lang,
            "O servidor não respondeu, então as últimas alterações ainda não foram salvas. Se sair agora, elas se perdem.",
            "The server did not answer, so your latest changes are not saved yet. If you leave now, they are lost.",
            "El servidor no respondió, así que tus últimos cambios aún no se guardaron. Si sales ahora, se pierden.",
          )
        : tri(
            lang,
            "Você está sem conexão, então as últimas alterações ainda não foram salvas. Se sair agora, elas se perdem.",
            "You are offline, so your latest changes are not saved yet. If you leave now, they are lost.",
            "Estás sin conexión, así que tus últimos cambios aún no se guardaron. Si sales ahora, se pierden.",
          );
    case "invalid":
      return tri(
        lang,
        "A última alteração foi recusada e não foi salva. Se sair agora, o rascunho fica como estava antes dela.",
        "Your latest change was refused and is not saved. If you leave now, the draft stays as it was before it.",
        "Tu último cambio fue rechazado y no se guardó. Si sales ahora, el borrador queda como estaba antes de él.",
      );
    case "conflict":
      return tri(
        lang,
        "Outra aba ou outro aparelho salvou este layout antes, então as suas últimas alterações não foram salvas. Se sair agora, elas se perdem.",
        "Another tab or device saved this layout first, so your latest changes are not saved. If you leave now, they are lost.",
        "Otra pestaña u otro dispositivo guardó este diseño antes, así que tus últimos cambios no se guardaron. Si sales ahora, se pierden.",
      );
    case "denied":
      return tri(
        lang,
        "Sua sessão terminou, então as últimas alterações não foram salvas. Entre de novo para salvá-las; se sair agora, elas se perdem.",
        "Your session ended, so your latest changes are not saved. Sign in again to save them; if you leave now, they are lost.",
        "Tu sesión terminó, así que tus últimos cambios no se guardaron. Inicia sesión de nuevo para guardarlos; si sales ahora, se pierden.",
      );
    default:
      return tri(
        lang,
        "As últimas alterações ainda não foram salvas. Se sair agora, elas se perdem.",
        "Your latest changes are not saved yet. If you leave now, they are lost.",
        "Tus últimos cambios aún no se guardaron. Si sales ahora, se pierden.",
      );
  }
}
