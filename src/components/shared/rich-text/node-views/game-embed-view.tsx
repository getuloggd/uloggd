"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import {
  GalleryHorizontal,
  Gamepad2,
  LayoutGrid,
  Pencil,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { tri } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import type { GameEmbedKind } from "../extensions/game-embed";
import { GamePicker } from "../game-picker";
import { gamesOf, slugsRawOf } from "../game-slugs";
import { toolLabel, type RichTool } from "../toolbar-tools";
import { useRichEditor } from "./editor-context";

const KIND: Record<GameEmbedKind, { tool: RichTool; icon: LucideIcon }> = {
  card: { tool: "game", icon: Gamepad2 },
  mini: { tool: "gamemini", icon: Tag },
  grid: { tool: "gamegrid", icon: LayoutGrid },
  "grid-auto": { tool: "gamegridauto", icon: GalleryHorizontal },
};

/**
 * A game card or grid while it is written: one chip saying what the page
 * will draw (a card, a compact card, a grid, a carousel) and which games,
 * with the catalogue search that changes them. The card itself is in the
 * preview, which fetches the games.
 */
export function GameEmbedView({ node, updateAttributes }: ReactNodeViewProps) {
  const { lang } = useRichEditor();
  const [open, setOpen] = useState(false);
  const kind =
    (node.attrs.kind as GameEmbedKind) in KIND
      ? (node.attrs.kind as GameEmbedKind)
      : "card";
  const { tool, icon: Icon } = KIND[kind];
  const games = gamesOf(String(node.attrs.slugsRaw ?? ""));
  const names = games.map((game) => slugTitle(game.slug)).join(", ");
  const change = tri(lang, "Trocar jogos", "Change games", "Cambiar juegos");
  return (
    <NodeViewWrapper
      as="span"
      className="mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-6 border border-line bg-raised py-0.5 pr-0.5 pl-1.5 align-middle text-12 leading-normal text-fg"
      contentEditable={false}
    >
      <Icon size={13} aria-hidden className="flex-none text-warning" />
      <span className="flex-none text-10 font-semibold text-muted">
        {toolLabel(tool, lang)}
      </span>
      <span className="min-w-0 truncate">
        {names || tri(lang, "Nenhum jogo", "No games", "Ningún juego")}
      </span>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Tooltip label={change}>
          <Popover.Trigger
            className="grid size-6 flex-none cursor-pointer place-items-center rounded-5 text-muted hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
            data-ui
            aria-label={change}
          >
            <Pencil size={12} aria-hidden />
          </Popover.Trigger>
        </Tooltip>
        <Popover.Portal>
          <Popover.Content
            className={menuPanelClass("w-80 p-3")}
            aria-label={change}
          >
            <GamePicker
              lang={lang}
              multiple={kind === "grid" || kind === "grid-auto"}
              initial={games}
              editing
              onCancel={() => setOpen(false)}
              onPick={(picked) => {
                setOpen(false);
                updateAttributes({ slugsRaw: slugsRawOf(picked) });
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </NodeViewWrapper>
  );
}
