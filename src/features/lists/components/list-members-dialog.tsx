"use client";

import Link from "next/link";
import { X } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import type { ListCollaborator } from "@/features/activity/content-types";
import { getMediaUrl } from "@/features/media/media-url";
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
        <Dialog.Overlay className="drawer-backdrop" />
        <Dialog.Content className="share-dialog list-members-dialog">
          <header>
            <div>
              <Dialog.Title>
                {tri(
                  lang,
                  "Membros da lista",
                  "List members",
                  "Miembros de la lista",
                )}
              </Dialog.Title>
              <Dialog.Description>
                {tri(
                  lang,
                  `${everyone.length} pessoas montam esta lista.`,
                  `${everyone.length} people build this list.`,
                  `${everyone.length} personas arman esta lista.`,
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label={t.close}>
              <X size={17} />
            </Dialog.Close>
          </header>
          <ul className="list-members">
            {everyone.map((person) => (
              <li key={person.profile_id}>
                <Link href={`/${lang}/u/${person.username}`}>
                  <i aria-hidden>
                    {person.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getMediaUrl(person.avatar_url)}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      (person.display_name || person.username)
                        .slice(0, 1)
                        .toUpperCase()
                    )}
                  </i>
                  <b>{person.display_name || `@${person.username}`}</b>
                  <small>@{person.username}</small>
                </Link>
                {person.owner && <em>{tri(lang, "Dono", "Owner", "Dueño")}</em>}
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
