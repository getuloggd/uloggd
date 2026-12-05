"use client";

import { useState } from "react";
import { Award } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { BadgeArt } from "@/features/badges/components/badge-art";
import { BadgeDialog } from "@/features/badges/components/badge-dialog";
import { BadgeProgressBar } from "@/features/badges/components/badge-progress-bar";
import { badgeRowClass, badgeRowsClass } from "@/features/badges/badge-classes";
import { earnedText, say, type BadgeEntry } from "@/features/badges/badge-view";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

function BadgeRow({
  entry,
  lang,
  onOpen,
}: {
  entry: BadgeEntry;
  lang: UiLang;
  onOpen: () => void;
}) {
  const earned = entry.earnedAt !== null;
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className={cn(
          badgeRowClass,
          "cursor-pointer transition-colors duration-(--motion-quick) ease-out hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright",
        )}
      >
        <BadgeArt badge={entry.badge} size={56} locked={!earned} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-14 font-semibold text-fg">
            {tri(lang, ...entry.badge.name)}
          </span>
          <span className="line-clamp-2 text-12 leading-snug text-dim">
            {tri(lang, ...entry.badge.rule)}
          </span>
          {earned && entry.earnedAt ? (
            <span className="truncate text-11 text-muted">
              {entry.hidden
                ? say("hidden", lang)
                : earnedText(entry.earnedAt, lang)}
            </span>
          ) : entry.closed ? (
            <span className="truncate text-11 text-muted">
              {say("closed", lang)}
            </span>
          ) : entry.progress ? (
            <BadgeProgressBar entry={entry} lang={lang} className="mt-1" />
          ) : null}
        </span>
      </button>
    </li>
  );
}

/**
 * A profile's badges page: what it earned, and for its owner a second tab
 * with what it has not yet, each with its progress. Every row opens the
 * badge's dialog.
 */
export function BadgesPage({
  earned,
  locked,
  isOwner,
  lang,
}: {
  earned: BadgeEntry[];
  locked: BadgeEntry[];
  isOwner: boolean;
  lang: UiLang;
}) {
  const [tab, setTab] = useState<"earned" | "locked">("earned");
  const [open, setOpen] = useState<BadgeEntry | null>(null);
  const shown = tab === "earned" ? earned : locked;
  return (
    <>
      {isOwner ? (
        <div
          role="tablist"
          aria-label={say("title", lang)}
          className={tabBarClass({ className: "mb-4" })}
        >
          {(
            [
              ["earned", say("earnedTab", lang), earned.length],
              ["locked", say("lockedTab", lang), locked.length],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`badges-tab-${value}`}
              aria-controls="badges-panel"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={tabClass()}
              data-ui
            >
              {label}
              <span className={tabCountClass({ count })}>{count}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div
        id="badges-panel"
        role={isOwner ? "tabpanel" : undefined}
        aria-labelledby={isOwner ? `badges-tab-${tab}` : undefined}
      >
        {shown.length ? (
          <ul className={badgeRowsClass}>
            {shown.map((entry) => (
              <BadgeRow
                key={entry.badge.slug}
                entry={entry}
                lang={lang}
                onOpen={() => setOpen(entry)}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Award}
            title={
              tab === "earned"
                ? tri(
                    lang,
                    "Nenhuma insígnia por aqui ainda",
                    "No badges here yet",
                    "Todavía no hay insignias aquí",
                  )
                : tri(
                    lang,
                    "Você conquistou todas",
                    "You earned them all",
                    "Las conseguiste todas",
                  )
            }
            lead={
              tab === "earned"
                ? isOwner
                  ? tri(
                      lang,
                      "Avalie, jogue, publique e converse: as insígnias chegam sozinhas. Veja em Ainda não o que falta para cada uma.",
                      "Review, play, post and chat: badges come on their own. See what each one still needs under Not yet.",
                      "Reseña, juega, publica y conversa: las insignias llegan solas. Mira en Todavía no lo que falta para cada una.",
                    )
                  : tri(
                      lang,
                      "As insígnias aparecem aqui conforme este perfil usa o uloggd.",
                      "Badges show here as this profile uses uloggd.",
                      "Las insignias aparecen aquí a medida que este perfil usa uloggd.",
                    )
                : undefined
            }
          />
        )}
      </div>
      <BadgeDialog entry={open} lang={lang} onClose={() => setOpen(null)} />
    </>
  );
}
