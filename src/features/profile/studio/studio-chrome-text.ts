import {
  DEFAULT_BACKGROUND,
  HEX_COLOR,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { PanelSide } from "./studio-panels";

/**
 * The words of the editor's chrome: the panels' handles, the canvas aids,
 * the element menu and the shortcuts list; and the small pure rules the
 * form controls follow (a colour the owner typed, a background with
 * nothing in it), kept apart from React so the tests read them directly.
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

/** The canvas aids in the bar: snapping guides and the grid overlay. */
export function canvasAidText(lang: UiLang) {
  return {
    group: tri(lang, "Ajudas do canvas", "Canvas aids", "Ayudas del lienzo"),
    guides: tri(
      lang,
      "Guias de alinhamento (segure Alt para ignorar)",
      "Snap guides (hold Alt to pass them)",
      "Guías de alineación (mantén Alt para ignorarlas)",
    ),
    guidesShort: tri(lang, "Guias", "Guides", "Guías"),
    grid: tri(lang, "Grade", "Grid", "Cuadrícula"),
    gridLong: tri(
      lang,
      "Mostrar a grade sobre o canvas",
      "Show the grid over the canvas",
      "Mostrar la cuadrícula sobre el lienzo",
    ),
  };
}

/**
 * The words for what can be done to elements, shared by the element menu,
 * the selection's toolbar and the shortcuts list, so each action has one
 * name wherever it is offered. A selection of several says so in the rows
 * that act on all of them, so "Remove" never surprises with three gone.
 */
export function elementMenuText(
  lang: UiLang,
  { count, locked }: { count: number; locked: boolean },
) {
  const many = count > 1;
  const few = (pt: string, en: string, es: string) =>
    many
      ? tri(
          lang,
          `${pt} ${count} elementos`,
          `${en} ${count} elements`,
          `${es} ${count} elementos`,
        )
      : tri(lang, pt, en, es);
  return {
    menu: tri(
      lang,
      "Ações do elemento",
      "Element actions",
      "Acciones del elemento",
    ),
    more: uiText(lang).moreActions,
    duplicate: few("Duplicar", "Duplicate", "Duplicar"),
    copy: few("Copiar", "Copy", "Copiar"),
    cut: few("Recortar", "Cut", "Cortar"),
    paste: tri(lang, "Colar", "Paste", "Pegar"),
    lock: locked
      ? few("Desbloquear", "Unlock", "Desbloquear")
      : few("Bloquear", "Lock", "Bloquear"),
    front: tri(
      lang,
      "Trazer para a frente",
      "Bring to front",
      "Traer al frente",
    ),
    forward: tri(lang, "Avançar uma camada", "Bring forward", "Subir una capa"),
    backward: tri(lang, "Recuar uma camada", "Send backward", "Bajar una capa"),
    back: tri(lang, "Enviar para trás", "Send to back", "Enviar al fondo"),
    opacity: tri(lang, "Opacidade", "Opacity", "Opacidad"),
    remove: few("Remover", "Remove", "Quitar"),
  };
}

/** The opacity steps the menu offers, as the element keeps them. */
export const OPACITY_CHOICES = [1, 0.75, 0.5, 0.25] as const;
export type OpacityChoice = (typeof OPACITY_CHOICES)[number];

export function addCanvasText(lang: UiLang) {
  return tri(
    lang,
    "Adicionar canvas abaixo",
    "Add a canvas below",
    "Añadir lienzo debajo",
  );
}

export type ShortcutRow = { keys: string[]; label: string };
export type ShortcutGroup = { title: string; rows: ShortcutRow[] };

/**
 * The shortcuts list, in two groups: the editor and its blocks, then the
 * elements on a canvas. Keys as this keyboard writes them: `mod` is "⌘" on
 * Apple and "Ctrl+" elsewhere.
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
    {
      title: tri(
        lang,
        "Elementos no canvas",
        "Elements on a canvas",
        "Elementos en el lienzo",
      ),
      rows: [
        {
          keys: ["←", "→", "↑", "↓"],
          label: tri(
            lang,
            "Empurrar o elemento selecionado um passo; com Shift, dez",
            "Nudge the selected element one step; with Shift, ten",
            "Empujar el elemento seleccionado un paso; con Shift, diez",
          ),
        },
        {
          keys: ["Enter"],
          label: tri(
            lang,
            "Selecionar o elemento em foco; com Shift, somar à seleção",
            "Select the focused element; with Shift, add it to the selection",
            "Seleccionar el elemento enfocado; con Shift, sumarlo a la selección",
          ),
        },
        {
          keys: ["Tab", "Shift+Tab"],
          label: tri(
            lang,
            "Passar ao elemento seguinte ou anterior do canvas, a partir de um elemento",
            "Go to the canvas's next or previous element, from an element",
            "Pasar al elemento siguiente o anterior del lienzo, desde un elemento",
          ),
        },
        {
          keys: ["Shift+clique"],
          label: tri(
            lang,
            "Somar à seleção",
            "Add to the selection",
            "Sumar a la selección",
          ),
        },
        {
          keys: [`${mod}A`],
          label: tri(
            lang,
            "Selecionar todos os elementos do canvas",
            "Select every element on the canvas",
            "Seleccionar todos los elementos del lienzo",
          ),
        },
        {
          keys: [`${mod}D`],
          label: tri(lang, "Duplicar", "Duplicate", "Duplicar"),
        },
        {
          keys: [`${mod}C`, `${mod}X`, `${mod}V`],
          label: tri(
            lang,
            "Copiar, recortar e colar, também entre canvases",
            "Copy, cut and paste, across canvases too",
            "Copiar, cortar y pegar, también entre lienzos",
          ),
        },
        {
          keys: [`${mod}V`],
          label: tri(
            lang,
            "Colar uma imagem copiada de fora: ela é enviada e posta no canvas, onde está o ponteiro",
            "Paste an image copied elsewhere: it is uploaded and placed on the canvas, under the pointer",
            "Pegar una imagen copiada de fuera: se sube y se coloca en el lienzo, donde está el puntero",
          ),
        },
        {
          keys: [`${mod}]`, `${mod}[`],
          label: tri(
            lang,
            "Avançar ou recuar uma camada; com Shift, trazer para a frente ou enviar para trás",
            "Bring forward or send backward one layer; with Shift, bring to front or send to back",
            "Subir o bajar una capa; con Shift, traer al frente o enviar al fondo",
          ),
        },
        {
          keys: [`${mod}L`],
          label: tri(
            lang,
            "Bloquear ou desbloquear a seleção",
            "Lock or unlock the selection",
            "Bloquear o desbloquear la selección",
          ),
        },
        {
          keys: ["Delete"],
          label: tri(
            lang,
            "Remover a seleção",
            "Remove the selection",
            "Quitar la selección",
          ),
        },
        {
          keys: ["Esc"],
          label: tri(
            lang,
            "Soltar a seleção",
            "Let go of the selection",
            "Soltar la selección",
          ),
        },
        {
          keys: ["Shift"],
          label: tri(
            lang,
            "Ao redimensionar, manter a proporção; ao girar, ir de 15 em 15 graus",
            "While resizing, keep the proportions; while rotating, go 15 degrees at a time",
            "Al redimensionar, mantener la proporción; al girar, ir de 15 en 15 grados",
          ),
        },
        {
          keys: [alt.replace("+", "")],
          label: tri(
            lang,
            "Ao arrastar, ignorar as guias de alinhamento; ao redimensionar, crescer ou encolher a partir do centro",
            "While dragging, pass the snap guides; while resizing, grow or shrink from the centre",
            "Al arrastrar, ignorar las guías de alineación; al redimensionar, crecer o encoger desde el centro",
          ),
        },
      ],
    },
  ];
}

/**
 * A colour as the owner typed it, as the document keeps it (#rrggbb,
 * lowercase) or null when it is not one yet: "abc" is on its way to
 * "#aabbcc" and must not be sent, and "#ABC" is a form the schema refuses.
 */
export function normalizeHex(input: string): string | null {
  const trimmed = input.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  return HEX_COLOR.test(withHash) ? withHash.toLowerCase() : null;
}

/**
 * A background with neither a colour nor an image is no background: the
 * document keeps null, not a block of defaults, so the page stays light.
 */
export function settledBackground(
  background: LayoutBackground,
): LayoutBackground | null {
  return background.color === null && background.media === null
    ? null
    : background;
}

/** A background's working copy: the stored one, or the defaults to edit from. */
export function workingBackground(background: LayoutBackground | null) {
  return background ?? DEFAULT_BACKGROUND;
}

/** A number the owner typed, kept to the field's bounds and step. */
export function settleNumber(
  input: string | number,
  { min, max, step = 1 }: { min: number; max: number; step?: number },
): number | null {
  const value = typeof input === "number" ? input : Number(input);
  if (input === "" || !Number.isFinite(value)) return null;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  const stepped = Math.round(value / step) * step;
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(decimals));
}
