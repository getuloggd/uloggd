import {
  DEFAULT_BACKGROUND,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { PanelSide } from "./studio-panels";

/**
 * The words of the editor's chrome: the panels' handles and the shortcuts
 * list; and the small pure rules the background field follows (a
 * background with nothing in it), kept apart from React so the tests read
 * them directly.
 */

export function panelHandleLabel(lang: UiLang, side: PanelSide) {
  return side === "insert"
    ? tri(
        lang,
        "Largura do painel de blocos e camadas",
        "Width of the blocks and layers panel",
        "Ancho del panel de bloques y capas",
      )
    : tri(
        lang,
        "Largura do painel de propriedades",
        "Width of the properties panel",
        "Ancho del panel de propiedades",
      );
}

export type ShortcutRow = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; rows: ShortcutRow[] };

/**
 * The shortcuts list: the editor and its blocks. Keys as this keyboard
 * writes them: `mod` is "⌘" on Apple and "Ctrl+" elsewhere.
 */
export function shortcutGroups(lang: UiLang, mod: string): ShortcutGroup[] {
  const alt = mod === "⌘" ? "⌥" : "Alt+";
  return [
    {
      title: tri(
        lang,
        "Editor e blocos",
        "Editor and blocks",
        "Editor y bloques",
      ),
      rows: [
        { keys: [`${mod}Z`], label: tri(lang, "Desfazer", "Undo", "Deshacer") },
        {
          keys: [`${mod}Shift+Z`, `${mod}Y`],
          label: tri(lang, "Refazer", "Redo", "Rehacer"),
        },
        {
          keys: [`${alt}↑`, `${alt}↓`],
          label: tri(
            lang,
            "Mover o bloco em foco para cima ou para baixo",
            "Move the focused block up or down",
            "Mover el bloque enfocado arriba o abajo",
          ),
        },
        {
          keys: ["Enter"],
          label: tri(
            lang,
            "Selecionar o bloco em foco",
            "Select the focused block",
            "Seleccionar el bloque enfocado",
          ),
        },
        {
          keys: ["Delete"],
          label: tri(
            lang,
            "Remover o bloco em foco",
            "Remove the focused block",
            "Quitar el bloque enfocado",
          ),
        },
        {
          keys: ["←", "→"],
          label: tri(
            lang,
            "Mudar a largura das colunas, no divisor em foco",
            "Change the columns' widths, on a focused divider",
            "Cambiar el ancho de las columnas, en el divisor enfocado",
          ),
        },
        {
          keys: ["←", "→", "Home", "End"],
          label: tri(
            lang,
            "Mudar a largura de um painel lateral, na alça em foco; Enter restaura",
            "Change a side panel's width, on its focused handle; Enter resets it",
            "Cambiar el ancho de un panel lateral, en el asa enfocada; Enter lo restablece",
          ),
        },
        {
          keys: ["Esc"],
          label: tri(
            lang,
            "Devolver o foco ao bloco, soltar a seleção ou sair da prévia",
            "Return the focus to the block, let go of the selection or leave the preview",
            "Devolver el foco al bloque, soltar la selección o salir de la vista previa",
          ),
        },
        {
          keys: [`${mod}V`],
          label: tri(
            lang,
            "Colar uma imagem copiada de fora: ela é enviada e entra como bloco de imagem",
            "Paste an image copied elsewhere: it is uploaded and added as an image block",
            "Pegar una imagen copiada de fuera: se sube y entra como bloque de imagen",
          ),
        },
        {
          keys: ["?"],
          label: tri(
            lang,
            "Mostrar estes atalhos",
            "Show these shortcuts",
            "Mostrar estos atajos",
          ),
        },
      ],
    },
  ];
}

/**
 * A background without an image is no background: the document keeps
 * null, not a block of defaults, so the page stays light.
 */
export function settledBackground(
  background: LayoutBackground,
): LayoutBackground | null {
  return background.media === null ? null : background;
}

/** A background's working copy: the stored one, or the defaults to edit from. */
export function workingBackground(background: LayoutBackground | null) {
  return background ?? DEFAULT_BACKGROUND;
}
