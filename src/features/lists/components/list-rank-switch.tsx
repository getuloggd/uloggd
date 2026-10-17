"use client";

import { ListOrdered } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Numbering a collection from best to worst: a switch under the list's
 * format rather than a format of its own, since a tierlist ranks through its
 * tiers. The same row where a list is made and in its settings.
 */
export function ListRankSwitch({
  lang,
  checked,
  onCheckedChange,
}: {
  lang: UiLang;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const t = uiText(lang);
  return (
    <div className="flex min-w-0 items-center justify-between gap-3.5 rounded-10 border border-control bg-inset px-3.5 py-3">
      <span className="flex min-w-0 items-center gap-2.5">
        <ListOrdered
          size={16}
          className="flex-none text-brand-bright"
          aria-hidden
        />
        <span className="min-w-0">
          <strong className="block text-12 font-[620] text-fg">{t.rank}</strong>
          <small className="mt-0.5 block text-11 leading-snug text-muted">
            {tri(
              lang,
              "Numera do melhor ao pior; você define a posição.",
              "Numbers from best to worst; you set the position.",
              "Numera del mejor al peor; tú defines la posición.",
            )}
          </small>
        </span>
      </span>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={t.rank}
      />
    </div>
  );
}
