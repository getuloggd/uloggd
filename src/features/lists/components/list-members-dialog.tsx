"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { Avatar } from "@/components/shared/avatar";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { statusPillClass } from "@/components/ui/status-pill";
import type { ListCollaborator } from "@/features/activity/content-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Everybody who builds a shared list, behind the "and N more" the line under
 * the author stops at. The line names three; a list made by a dozen people
 * otherwise had no way to say who the other nine were.
 */
export function ListMembersDialog({
  owner,
  people,
  rest,
  lang,
}: {
  owner: {
    username: string;
    display_name: string | null;
    avatar_url?: string | null;
  } | null;
  people: ListCollaborator[];
  rest: number;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const everyone = [
    ...(owner
      ? [{ ...owner, profile_id: "owner", verified: false, owner: true }]
      : []),
    ...people.map((person) => ({ ...person, owner: false })),
  ];
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button type="button" className="list-collab-more">
          {tri(lang, `e mais ${rest}`, `and ${rest} more`, `y ${rest} más`)}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Membros da lista",
                  "List members",
                  "Miembros de la lista",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  `${everyone.length} pessoas montam esta lista.`,
                  `${everyone.length} people build this list.`,
                  `${everyone.length} personas arman esta lista.`,
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          {/* The rows reach the dialog's edges by the inset of their own
              padding, so the faces line up with the title above. */}
          <ul className="-mx-2 grid max-h-[min(60dvh,420px)] gap-0.5 overflow-y-auto overscroll-contain">
            {everyone.map((person) => (
              <li
                key={person.profile_id}
                className="flex items-center gap-2 rounded-9 pr-2 transition-colors duration-(--motion-quick) hover:bg-hover"
              >
                <Link
                  href={`/${lang}/u/${person.username}`}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-9 px-2 py-1.75 text-fg no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
                  data-ui
                >
                  <Avatar person={person} size="md" />
                  <b className="min-w-0 truncate text-13 font-[620]">
                    {person.display_name || `@${person.username}`}
                  </b>
                  <small className="min-w-0 truncate text-12 text-muted">
                    @{person.username}
                  </small>
                </Link>
                {person.owner && (
                  <em className={statusPillClass()}>
                    {tri(lang, "Dono", "Owner", "Dueño")}
                  </em>
                )}
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
