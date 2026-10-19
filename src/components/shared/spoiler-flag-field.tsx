"use client";

import { EyeOff, ShieldAlert, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * An author's mark on what they are publishing, as one row: an icon, what
 * the mark is, what it does for the reader, and the shared switch. The same
 * row everywhere a mark is set (the review composer, the session editor, the
 * screenshot studio, the edit dialogs), where there used to be a red switch
 * in one place and a checkbox in three others.
 *
 * A div rather than a label, like the other switch rows on the site: the
 * composers' legacy `label` rules would lay it out as a field. The switch is
 * named by the title and described by the hint.
 *
 * `name` keeps a form's FormData reading it as a checkbox did: present as
 * "on" when set, absent when not.
 */
export function FlagSwitchField({
  icon: Icon,
  tone = "neutral",
  title,
  hint,
  checked,
  onCheckedChange,
  name,
  disabled,
  compact = false,
  describedBy,
  className,
}: {
  icon: LucideIcon;
  /** Warning for a spoiler, the tone its covers use. */
  tone?: "warning" | "neutral";
  title: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  name?: string;
  disabled?: boolean;
  /** One line beside other controls (a comment's footer): no icon, no hint. */
  compact?: boolean;
  /** The id of a line elsewhere that says more about the mark. */
  describedBy?: string;
  className?: string;
}) {
  const id = useId();
  const description =
    [hint && `${id}-hint`, describedBy].filter(Boolean).join(" ") || undefined;
  const field = name && checked && (
    <input type="hidden" name={name} value="on" />
  );
  if (compact)
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
        <Switch
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
          aria-labelledby={`${id}-title`}
          aria-describedby={describedBy}
        />
        <span
          id={`${id}-title`}
          className="truncate text-11 font-semibold text-dim"
        >
          {title}
        </span>
        {field}
      </span>
    );
  return (
    <div
      className={cn(
        "flex min-h-14 min-w-0 items-center gap-3 rounded-10 border border-control bg-inset px-3.5 py-2.5",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-8 flex-none place-items-center rounded-8",
          tone === "warning"
            ? "bg-warning/10 text-warning"
            : "bg-raised text-dim",
        )}
      >
        <Icon size={16} />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span id={`${id}-title`} className="text-12 font-[620] text-fg">
          {title}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="text-11 leading-[1.45] text-muted">
            {hint}
          </span>
        )}
      </span>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-labelledby={`${id}-title`}
        aria-describedby={description}
      />
      {field}
    </div>
  );
}

/** `screenshot` is a shot; a clip's poster is what a reader sees covered. */
export type SpoilerFlagKind =
  "review" | "session" | "screenshot" | "clip" | "comment";

function spoilerHint(kind: SpoilerFlagKind, lang: UiLang) {
  switch (kind) {
    // Reviews keep their title in the clear (a feed of covered headlines
    // would be unreadable), so the hint says to keep the spoiler out of it.
    case "review":
      return tri(
        lang,
        "O texto fica coberto até o leitor revelar. O título continua aparecendo, então deixe o spoiler fora dele.",
        "The text stays covered until the reader reveals it. The title stays visible, so keep spoilers out of it.",
        "El texto queda cubierto hasta que el lector lo revele. El título sigue visible, así que deja el spoiler fuera de él.",
      );
    case "session":
      return tri(
        lang,
        "A anotação e as imagens ficam cobertas até o leitor revelar.",
        "The note and pictures stay covered until the reader reveals them.",
        "La nota y las imágenes quedan cubiertas hasta que el lector las revele.",
      );
    case "screenshot":
      return tri(
        lang,
        "A imagem fica desfocada até o leitor revelar.",
        "The picture stays blurred until the reader reveals it.",
        "La imagen queda desenfocada hasta que el lector la revele.",
      );
    case "clip":
      return tri(
        lang,
        "O clip fica desfocado até o leitor revelar.",
        "The clip stays blurred until the reader reveals it.",
        "El clip queda desenfocado hasta que el lector lo revele.",
      );
    case "comment":
      return tri(
        lang,
        "O comentário fica coberto até o leitor revelar.",
        "The comment stays covered until the reader reveals it.",
        "El comentario queda cubierto hasta que el lector lo revele.",
      );
  }
}

/** "Contém spoilers", the author's own mark, with what it does per kind. */
export function SpoilerFlagField({
  lang,
  kind,
  ...field
}: {
  lang: UiLang;
  kind: SpoilerFlagKind;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  name?: string;
  disabled?: boolean;
  compact?: boolean;
  describedBy?: string;
  className?: string;
}) {
  return (
    <FlagSwitchField
      {...field}
      icon={EyeOff}
      tone="warning"
      title={uiText(lang).containsSpoilers}
      hint={spoilerHint(kind, lang)}
    />
  );
}

/**
 * "Conteúdo sensível", the mark that covers a shot or a clip for everyone.
 * `kind` names what is covered; a shot by default.
 */
export function SensitiveFlagField({
  lang,
  kind = "shot",
  ...field
}: {
  lang: UiLang;
  kind?: "shot" | "clip";
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  name?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <FlagSwitchField
      {...field}
      icon={ShieldAlert}
      title={tri(
        lang,
        "Conteúdo sensível",
        "Sensitive content",
        "Contenido sensible",
      )}
      hint={
        kind === "clip"
          ? tri(
              lang,
              "O clip fica coberto até cada pessoa decidir ver.",
              "The clip stays covered until each person chooses to see it.",
              "El clip queda cubierto hasta que cada persona decida verlo.",
            )
          : tri(
              lang,
              "A imagem fica coberta até cada pessoa decidir ver.",
              "The picture stays covered until each person chooses to see it.",
              "La imagen queda cubierta hasta que cada persona decida verla.",
            )
      }
    />
  );
}
