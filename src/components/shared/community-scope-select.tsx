"use client";

import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import type { CommentScope } from "@/features/privacy/comment-scope";
import { Check, ChevronDown, Globe2, Lock, Users } from "lucide-react";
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
  // composer: the choice at the start, the chevron at the end. Its own
  // stylesheet spread an icon, the choice and the chevron across the width,
  // so the choice stood in the middle while the visibility's began at the
  // left.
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
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="editor-select-menu"
          position="popper"
          sideOffset={6}
        >
          <Select.Viewport>
            {options.map((option) => (
              <Select.Item
                className="editor-select-option"
                value={option.value}
                key={option.value}
              >
                <option.icon size={14} />
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={13} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
