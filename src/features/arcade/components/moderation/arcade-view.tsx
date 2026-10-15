"use client";

import { useState } from "react";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import { consolePanelClass } from "@/features/moderation/components/console-classes";
import type {
  ArcadeConsoleTab,
  QueueState,
} from "@/features/moderation/queue-filters";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ArcadeAccess } from "./arcade-access";
import { ArcadePublished } from "./arcade-published";
import { ArcadeQueue } from "./arcade-queue";

/**
 * The console's Arcade view: the review queue, the published games and,
 * for admins, who may publish and review. Its tab, the open review and the
 * open game live in the address like the rest of the console, so a link
 * lands where it was taken; the view reads its own data from the console's
 * route (`GET /api/moderation?arcade=`), so moving inside it reads nothing
 * on the server.
 */
export function ArcadeView({
  lang,
  actorRole,
  tab: addressTab,
  item: addressItem,
  app: addressApp,
  hidden,
  onAddress,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  tab: ArcadeConsoleTab;
  item: string | null;
  app: string | null;
  hidden: boolean;
  onAddress: (next: Partial<QueueState>) => void;
}) {
  // What is on screen, changed at once on a click; the address follows.
  // An address that changes from outside (the back button, a link from a
  // case) is taken over.
  const [tab, setTab] = useState(addressTab);
  const [item, setItem] = useState(addressItem);
  const [app, setApp] = useState(addressApp);
  const [seen, setSeen] = useState({ addressTab, addressItem, addressApp });
  if (
    seen.addressTab !== addressTab ||
    seen.addressItem !== addressItem ||
    seen.addressApp !== addressApp
  ) {
    setSeen({ addressTab, addressItem, addressApp });
    setTab(addressTab);
    setItem(addressItem);
    setApp(addressApp);
  }

  const shown: ArcadeConsoleTab =
    tab === "access" && actorRole !== "ADMIN" ? "queue" : tab;
  const tabs: [ArcadeConsoleTab, string][] = [
    ["queue", tri(lang, "Fila", "Queue", "Cola")],
    ["published", uiText(lang).published],
    ...(actorRole === "ADMIN"
      ? ([["access", tri(lang, "Acesso", "Access", "Acceso")]] as [
          ArcadeConsoleTab,
          string,
        ][])
      : []),
  ];

  return (
    <section
      className="grid min-w-0 content-start gap-3"
      hidden={hidden}
      aria-label="Arcade"
      data-arcade-console
    >
      <div className={consolePanelClass}>
        <nav
          className={tabBarClass({
            className: "border-b border-line px-1 sm:px-1.5",
          })}
          aria-label={tri(lang, "Arcade", "Arcade", "Arcade")}
        >
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tabClass()}
              aria-current={shown === id || undefined}
              data-ui
              onClick={() => {
                if (id === shown) return;
                setTab(id);
                onAddress({ arcade: id });
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        {shown === "queue" && (
          <ArcadeQueue
            lang={lang}
            selected={item}
            onSelect={(key) => {
              setItem(key);
              onAddress({ arcade: "queue", item: key });
            }}
            onOpenGame={(appId, waiting) => {
              // A game coming due or overdue opens where staff act on it:
              // its waiting re-review, or else its page in Publicados.
              if (waiting) {
                const key = `rereview:${appId}`;
                setItem(key);
                onAddress({ arcade: "queue", item: key });
              } else {
                setTab("published");
                setApp(appId);
                onAddress({ arcade: "published", app: appId });
              }
            }}
          />
        )}
        {shown === "published" && (
          <ArcadePublished
            lang={lang}
            actorRole={actorRole}
            selected={app}
            onSelect={(id) => {
              setApp(id);
              onAddress({ arcade: "published", app: id });
            }}
          />
        )}
        {shown === "access" && <ArcadeAccess lang={lang} />}
      </div>
    </section>
  );
}
