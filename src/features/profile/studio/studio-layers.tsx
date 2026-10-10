"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Trash2,
} from "lucide-react";
import type { KeyboardEvent } from "react";
import {
  BLOCKS,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { IconButton } from "./studio-controls";
import { useStudioActions } from "./studio-context";
import { SpansGlyph } from "./studio-menus";
import { hiddenEverywhere } from "./studio-blocks";
import { blockCommand } from "./studio-keys";
import { blockLabel } from "./studio-text";
import type { Selection } from "./use-studio";

const rowClass =
  "flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-8 px-2 text-left text-12 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-11";

/**
 * The document as a tree: the page, its sections, their columns, their
 * blocks. Everything the canvas does by pointer is here as buttons, in
 * reading order, which is also how somebody with a keyboard or a screen
 * reader moves things.
 */
export function LayersPanel({
  layout,
  selection,
  lang,
}: {
  layout: ProfileLayout;
  selection: Selection;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  return (
    <nav
      aria-label={tri(lang, "Camadas", "Layers", "Capas")}
      data-studio-layers
      className="flex flex-col gap-0.5 p-3"
    >
      <button
        type="button"
        data-ui
        aria-pressed={selection === null}
        // The page's own settings: on a phone this opens them in their sheet.
        onClick={() => {
          actions.selectPage();
          actions.showProperties();
        }}
        className={rowClass}
      >
        <FileText size={14} aria-hidden className="flex-none" />
        <span className="truncate font-semibold">
          {tri(lang, "Página", "Page", "Página")}
        </span>
      </button>
      <ol className="flex flex-col gap-1">
        {layout.sections.map((section, sectionIndex) => {
          const sectionSelected =
            selection?.kind === "section" && selection.id === section.id;
          return (
            <li key={section.id} className="flex flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-0.5">
                <button
                  type="button"
                  data-ui
                  aria-pressed={sectionSelected}
                  data-layer-section={section.id}
                  onClick={() => actions.selectSection(section.id)}
                  className={cn(rowClass, "font-semibold")}
                >
                  <SpansGlyph
                    spans={section.columns.map((column) => column.span)}
                    className="h-3 w-7"
                  />
                  <span className="truncate">
                    {tri(
                      lang,
                      `Seção ${sectionIndex + 1}`,
                      `Section ${sectionIndex + 1}`,
                      `Sección ${sectionIndex + 1}`,
                    )}
                  </span>
                </button>
                {sectionSelected && (
                  <>
                    <IconButton
                      label={tri(
                        lang,
                        "Subir seção",
                        "Move section up",
                        "Subir sección",
                      )}
                      disabled={sectionIndex === 0}
                      onClick={() => actions.stepSection(section.id, -1)}
                      className="size-8"
                    >
                      <ArrowUp size={14} aria-hidden />
                    </IconButton>
                    <IconButton
                      label={tri(
                        lang,
                        "Descer seção",
                        "Move section down",
                        "Bajar sección",
                      )}
                      disabled={sectionIndex === layout.sections.length - 1}
                      onClick={() => actions.stepSection(section.id, 1)}
                      className="size-8"
                    >
                      <ArrowDown size={14} aria-hidden />
                    </IconButton>
                    <IconButton
                      label={tri(
                        lang,
                        "Duplicar seção",
                        "Duplicate section",
                        "Duplicar sección",
                      )}
                      onClick={() => actions.duplicateSection(section.id)}
                      className="size-8"
                    >
                      <Copy size={14} aria-hidden />
                    </IconButton>
                    <IconButton
                      label={tri(
                        lang,
                        "Remover seção",
                        "Remove section",
                        "Quitar sección",
                      )}
                      tone="danger"
                      onClick={() => actions.removeSection(section.id)}
                      className="size-8"
                    >
                      <Trash2 size={14} aria-hidden />
                    </IconButton>
                  </>
                )}
              </div>
              <ol className="flex flex-col gap-0.5 border-l border-line pl-2 ml-3.5">
                {section.columns.map((column, columnIndex) => (
                  <li key={column.id} className="flex flex-col gap-0.5">
                    {section.columns.length > 1 && (
                      <span className="flex items-center gap-2 px-2 pt-1 text-10 font-semibold tracking-[0.04em] text-muted uppercase">
                        {tri(
                          lang,
                          `Coluna ${columnIndex + 1}`,
                          `Column ${columnIndex + 1}`,
                          `Columna ${columnIndex + 1}`,
                        )}
                        <span className="tabular-nums normal-case tracking-normal">
                          {column.span}/12
                        </span>
                      </span>
                    )}
                    {column.blocks.length === 0 && (
                      <span className="px-2 py-1 text-11 text-muted italic">
                        {tri(lang, "Vazia", "Empty", "Vacía")}
                      </span>
                    )}
                    <ol className="flex flex-col gap-0.5">
                      {column.blocks.map((block) => {
                        const Icon = BLOCK_ICONS[block.type];
                        const selected =
                          selection?.kind === "block" &&
                          selection.id === block.id;
                        const hidden = hiddenEverywhere(block);
                        const required = BLOCKS[block.type].required;
                        const label = blockLabel(lang, block);
                        return (
                          <li
                            key={block.id}
                            className="flex min-w-0 items-center gap-0.5"
                          >
                            <button
                              type="button"
                              data-ui
                              data-layer-block={block.id}
                              aria-pressed={selected}
                              aria-describedby="studio-block-hint"
                              onClick={() => {
                                actions.selectBlock(block.id);
                                actions.revealBlock(block.id);
                              }}
                              onKeyDown={(
                                event: KeyboardEvent<HTMLButtonElement>,
                              ) => {
                                const command = blockCommand(event);
                                if (
                                  command === "move-up" ||
                                  command === "move-down"
                                ) {
                                  event.preventDefault();
                                  actions.stepBlock(
                                    block.id,
                                    command === "move-up" ? -1 : 1,
                                  );
                                } else if (command === "remove") {
                                  event.preventDefault();
                                  actions.removeBlock(block.id);
                                }
                              }}
                              className={cn(rowClass, hidden && "opacity-55")}
                            >
                              <Icon
                                size={14}
                                aria-hidden
                                className="flex-none"
                              />
                              <span className="truncate">{label}</span>
                            </button>
                            {!required && (
                              <IconButton
                                label={
                                  hidden
                                    ? tri(
                                        lang,
                                        `Mostrar ${label}`,
                                        `Show ${label}`,
                                        `Mostrar ${label}`,
                                      )
                                    : tri(
                                        lang,
                                        `Ocultar ${label}`,
                                        `Hide ${label}`,
                                        `Ocultar ${label}`,
                                      )
                                }
                                aria-pressed={hidden}
                                onClick={() => actions.toggleHidden(block.id)}
                                className="size-8"
                              >
                                {hidden ? (
                                  <EyeOff size={14} aria-hidden />
                                ) : (
                                  <Eye size={14} aria-hidden />
                                )}
                              </IconButton>
                            )}
                            {selected && (
                              <>
                                <IconButton
                                  label={tri(
                                    lang,
                                    "Mover para cima",
                                    "Move up",
                                    "Mover arriba",
                                  )}
                                  onClick={() =>
                                    actions.stepBlock(block.id, -1)
                                  }
                                  className="size-8"
                                >
                                  <ArrowUp size={14} aria-hidden />
                                </IconButton>
                                <IconButton
                                  label={tri(
                                    lang,
                                    "Mover para baixo",
                                    "Move down",
                                    "Mover abajo",
                                  )}
                                  onClick={() => actions.stepBlock(block.id, 1)}
                                  className="size-8"
                                >
                                  <ArrowDown size={14} aria-hidden />
                                </IconButton>
                                {!required && (
                                  <IconButton
                                    label={uiText(lang).remove}
                                    tone="danger"
                                    onClick={() =>
                                      actions.removeBlock(block.id)
                                    }
                                    className="size-8"
                                  >
                                    <Trash2 size={14} aria-hidden />
                                  </IconButton>
                                )}
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </li>
                ))}
              </ol>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
