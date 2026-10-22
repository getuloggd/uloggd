"use client";

import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import type { CommentScope } from "@/features/privacy/comment-scope";
import { Globe2, Lock, Users } from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** The question this select asks, under the name its callers use. */
export type CommunityScope = CommentScope;

export function CommunityScopeSelect({
  value,
  onChange,
  lang,
}: {
  value: CommunityScope;
  onChange: (value: CommunityScope) => void;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const options = [
    {
      value: "EVERYONE" as const,
      label: tri(
        lang,
        "Todos podem comentar",
        "Anyone can comment",
        "Todos pueden comentar",
      ),
      icon: Globe2,
    },
    {
      value: "FOLLOWERS" as const,
      label: t.onlyFollowers,
      icon: Users,
    },
    {
      value: "NOBODY" as const,
      label: tri(
        lang,
        "Comentários fechados",
        "Comments closed",
        "Comentarios cerrados",
      ),
      icon: Lock,
    },
  ];
  // The same trigger as the visibility select it sits beside in every
  // composer: the choice's mark and the choice at the start, the chevron at
  // the end. Its own stylesheet spread an icon, the choice and the chevron
  // across the width, so the choice stood in the middle while the
  // visibility's began at the left.
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => onChange(next as CommunityScope)}
    >
      <Select.Trigger
        className={selectTriggerClass({
          className: "w-full justify-between",
        })}
        aria-label={tri(
          lang,
          "Privacidade dos comentários",
          "Comment privacy",
          "Privacidad de comentarios",
        )}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option
                key={option.value}
                value={option.value}
                label={option.label}
                icon={<option.icon size={14} aria-hidden />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
