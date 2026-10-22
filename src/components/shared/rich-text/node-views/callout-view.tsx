"use client";

import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import {
  AlertTriangle,
  Bug,
  Check,
  CircleCheck,
  CircleHelp,
  Flame,
  FlaskConical,
  Info,
  Lightbulb,
  NotebookPen,
  OctagonAlert,
  type LucideIcon,
} from "lucide-react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { useRichEditor } from "./editor-context";

/**
 * The callout types the page draws, with its icon and tone for each
 * (`alertVariants` in `markdown-content.tsx`, which this list follows);
 * a name the page does not know is drawn as `neutral`.
 */
export const CALLOUT_TYPES: Record<
  string,
  { icon: LucideIcon; tone: string; label: [string, string, string] }
> = {
  info: {
    icon: Info,
    tone: "info",
    label: ["Informação", "Info", "Información"],
  },
  note: { icon: NotebookPen, tone: "info", label: ["Nota", "Note", "Nota"] },
  tip: { icon: Lightbulb, tone: "success", label: ["Dica", "Tip", "Consejo"] },
  success: {
    icon: CircleCheck,
    tone: "success",
    label: ["Sucesso", "Success", "Éxito"],
  },
  important: {
    icon: Flame,
    tone: "warning",
    label: ["Importante", "Important", "Importante"],
  },
  warning: {
    icon: AlertTriangle,
    tone: "warning",
    label: ["Atenção", "Warning", "Advertencia"],
  },
  danger: {
    icon: OctagonAlert,
    tone: "danger",
    label: ["Perigo", "Danger", "Peligro"],
  },
  bug: { icon: Bug, tone: "danger", label: ["Bug", "Bug", "Bug"] },
  question: {
    icon: CircleHelp,
    tone: "info",
    label: ["Pergunta", "Question", "Pregunta"],
  },
  example: {
    icon: FlaskConical,
    tone: "neutral",
    label: ["Exemplo", "Example", "Ejemplo"],
  },
  neutral: {
    icon: Info,
    tone: "neutral",
    label: ["Neutro", "Neutral", "Neutro"],
  },
};

const typeLabel = (type: string, lang: UiLang) => {
  const [pt, en, es] = (CALLOUT_TYPES[type] ?? CALLOUT_TYPES.neutral).label;
  return tri(lang, pt, en, es);
};

/**
 * A callout drawn as the page draws it (`md-alert`, its tone and icon),
 * the icon being the menu that changes its type.
 */
export function CalloutView({ node, updateAttributes }: ReactNodeViewProps) {
  const { lang } = useRichEditor();
  const type = String(node.attrs.type ?? "info");
  const variant = CALLOUT_TYPES[type] ?? CALLOUT_TYPES.neutral;
  const Icon = variant.icon;
  const label = tri(
    lang,
    `Tipo do destaque: ${typeLabel(type, lang)}`,
    `Callout type: ${typeLabel(type, lang)}`,
    `Tipo de destacado: ${typeLabel(type, lang)}`,
  );
  return (
    <NodeViewWrapper className="md-alert" data-tone={variant.tone}>
      <span contentEditable={false}>
        <DropdownMenu.Root>
          <Tooltip label={label}>
            <DropdownMenu.Trigger
              className="-m-1 grid size-6.5 cursor-pointer place-items-center rounded-6 text-inherit hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
              data-ui
              aria-label={label}
            >
              <Icon size={15} aria-hidden />
            </DropdownMenu.Trigger>
          </Tooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="min-w-44" sideOffset={6}>
              {Object.entries(CALLOUT_TYPES).map(([name, option]) => {
                const OptionIcon = option.icon;
                return (
                  <DropdownMenu.Item
                    key={name}
                    onSelect={() => updateAttributes({ type: name })}
                    className="gap-2.25 text-12"
                  >
                    <OptionIcon size={15} aria-hidden />
                    {typeLabel(name, lang)}
                    {name === type && <Check size={14} aria-hidden />}
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </span>
      <NodeViewContent className="min-w-0 [&>div]:grid [&>div]:gap-1.5" />
    </NodeViewWrapper>
  );
}
