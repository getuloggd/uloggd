"use client";

import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import { ArrowUpDown, Plus } from "lucide-react";
import { cn } from "@/shared/utils/utils";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { ListRole } from "@/features/lists/list-invitations";

export function listRoleLabel(role: ListRole, lang: UiLang) {
  return role === "EDITOR"
    ? tri(lang, "Editor", "Editor", "Editor")
    : tri(lang, "Colaborador", "Contributor", "Colaborador");
}

/** What each role may do, in the words the owner reads before choosing. */
export function listRoleHint(role: ListRole, lang: UiLang) {
  return role === "EDITOR"
    ? tri(
        lang,
        "Editores também organizam a ordem e cuidam de todos os jogos.",
        "Editors also arrange the order and look after every game.",
        "Los editores también ordenan la lista y cuidan todos los juegos.",
      )
    : tri(
        lang,
        "Colaboradores adicionam jogos e cuidam dos que adicionaram.",
        "Contributors add games and look after the ones they added.",
        "Los colaboradores añaden juegos y cuidan los que añadieron.",
      );
}

/**
 * A collaborator's role on a shared list (0159), for the owner: whom they
 * invite as what, and what each collaborator is now.
 */
export function ListRoleSelect({
  value,
  onChange,
  label,
  disabled = false,
  className,
  lang,
}: {
  value: ListRole;
  onChange: (role: ListRole) => void;
  /** Names the select for a screen reader: the person it is about. */
  label: string;
  disabled?: boolean;
  className?: string;
  lang: UiLang;
}) {
  const options = [
    { value: "CONTRIBUTOR" as const, icon: Plus },
    { value: "EDITOR" as const, icon: ArrowUpDown },
  ];
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => onChange(next as ListRole)}
      disabled={disabled}
    >
      <Select.Trigger
        className={selectTriggerClass({
          className: cn("min-h-8 flex-none gap-1.5 px-2.5 text-11", className),
        })}
        aria-label={label}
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
                label={listRoleLabel(option.value, lang)}
                icon={<option.icon size={14} aria-hidden />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
