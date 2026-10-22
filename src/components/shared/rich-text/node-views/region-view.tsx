"use client";

import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import {
  AlignCenter,
  Languages,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { RegionTag } from "../extensions/region";
import { useRichEditor } from "./editor-context";

/** Each wrapper's badge: what it does to what is inside it. */
const BADGES: Record<
  RegionTag,
  { icon: LucideIcon; label: (lang: UiLang) => string }
> = {
  center: {
    icon: AlignCenter,
    label: (lang) => tri(lang, "Centralizado", "Centered", "Centrado"),
  },
  desktop: {
    icon: Monitor,
    label: (lang) =>
      tri(lang, "Somente desktop", "Desktop only", "Solo escritorio"),
  },
  mobile: {
    icon: Smartphone,
    label: (lang) => tri(lang, "Somente mobile", "Mobile only", "Solo móvil"),
  },
  dark: {
    icon: Moon,
    label: (lang) =>
      tri(lang, "Só no tema escuro", "Dark theme only", "Solo en tema oscuro"),
  },
  light: {
    icon: Sun,
    label: (lang) =>
      tri(lang, "Só no tema claro", "Light theme only", "Solo en tema claro"),
  },
  pt: {
    icon: Languages,
    label: (lang) =>
      tri(lang, "Só em português", "Portuguese only", "Solo en portugués"),
  },
  en: {
    icon: Languages,
    label: (lang) =>
      tri(lang, "Só em inglês", "English only", "Solo en inglés"),
  },
  es: {
    icon: Languages,
    label: (lang) =>
      tri(lang, "Só em espanhol", "Spanish only", "Solo en español"),
  },
};

/**
 * A showcase wrapper while it is written: everything inside it shown (the
 * page shows one theme's, one device's or one language's), in a dashed box
 * whose badge says for whom; a centred one is centred here too.
 */
export function RegionView({ node }: ReactNodeViewProps) {
  const { lang } = useRichEditor();
  const tag = (node.attrs.tag as RegionTag) ?? "center";
  const badge = BADGES[tag] ?? BADGES.center;
  const Icon = badge.icon;
  return (
    <NodeViewWrapper className="rounded-9 border border-dashed border-line-strong px-3 pt-1.5 pb-2.5">
      <span
        contentEditable={false}
        className="mb-1.5 inline-flex items-center gap-1 rounded-5 bg-hover px-1.5 py-0.5 text-10 font-semibold text-dim select-none"
      >
        <Icon size={11} aria-hidden />
        {badge.label(lang)}
      </span>
      <NodeViewContent
        className={cn(
          "min-w-0 [&>div]:grid [&>div]:gap-2.5",
          tag === "center" && "text-center [&>div]:justify-items-center",
        )}
      />
    </NodeViewWrapper>
  );
}
