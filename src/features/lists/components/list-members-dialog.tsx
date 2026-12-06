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
import { popupScrollClass } from "@/components/ui/popup-bounds";
import { statusPillClass } from "@/components/ui/status-pill";
import type { ListCollaborator } from "@/features/activity/content-types";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { listRoleLabel } from "@/features/lists/components/list-role-select";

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
    verified?: boolean;
  } | null;
  people: ListCollaborator[];
  rest: number;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const everyone = [
    ...(owner
      ? [
          {
            ...owner,
            profile_id: "owner",
            verified: Boolean(owner.verified),
            role: undefined,
            owner: true,
          },
        ]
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
              padding, so the faces line up with the title above. The
              site's thin scrollbar, as a popup's, not the system's. */}
          <ul
            className={popupScrollClass(
              "-mx-2 grid max-h-[min(60dvh,420px)] content-start gap-0.5",
            )}
          >
            {everyone.map((person) => (
              <li
                key={person.profile_id}
                className="flex items-center gap-2 rounded-9 pr-2 transition-colors duration-(--motion-quick) hover:bg-hover"
              >
                {/* The name over the handle, as a person's card has them,
                    with the verified check beside it as everywhere a name
                    is listed (a picture, not the profile's button: the row
                    is a link). An account with no display name is its
                    handle alone, said once, on the name's line. */}
                <Link
                  href={`/${lang}/u/${person.username}`}
                  className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 rounded-9 px-2 py-1.5 text-fg no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
                  data-ui
                >
                  <span className="row-span-2">
                    <Avatar person={person} size="md" />
                  </span>
                  <b
                    className={cn(
                      "flex min-w-0 items-center gap-1 text-13 leading-[1.3] font-[620]",
                      person.display_name ? "self-end" : "row-span-2",
                    )}
                  >
                    <span className="min-w-0 truncate">
                      {person.display_name || `@${person.username}`}
                    </span>
                    {person.verified && <VerifiedMark size={14} />}
                  </b>
                  {person.display_name && (
                    <small className="min-w-0 self-start truncate text-11 leading-[1.4] text-muted">
                      @{person.username}
                    </small>
                  )}
                </Link>
                {person.owner && (
                  <em className={statusPillClass()}>
                    {tri(lang, "Dono", "Owner", "Dueño")}
                  </em>
                )}
                {person.role === "EDITOR" && (
                  <em className={statusPillClass()}>
                    {listRoleLabel(person.role, lang)}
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
