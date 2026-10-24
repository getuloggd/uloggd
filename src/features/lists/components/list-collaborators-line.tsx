import Link from "next/link";
import { Users } from "lucide-react";
import type { ListCollaborator } from "@/features/activity/content-types";
import { getMediaUrl } from "@/features/media/media-url";
import { ListMembersDialog } from "./list-members-dialog";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Who builds a shared list, under its author: their faces in a row and their
 * names, the first three spelled out and the rest counted.
 */
export function ListCollaboratorsLine({
  people,
  owner = null,
  lang,
}: {
  people: ListCollaborator[];
  /** The list's author, first in the full list of members. */
  owner?: {
    username: string;
    display_name: string | null;
    avatar_url?: string | null;
    verified?: boolean;
  } | null;
  lang: UiLang;
}) {
  if (!people.length) return null;
  const named = people.slice(0, 3);
  const rest = people.length - named.length;
  return (
    <p className="list-collab-line">
      <Users size={13} aria-hidden />
      <span className="list-collab-faces" aria-hidden>
        {people.slice(0, 5).map((person) =>
          person.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={person.profile_id}
              src={getMediaUrl(person.avatar_url)}
              alt=""
              loading="lazy"
            />
          ) : (
            <span key={person.profile_id}>
              {(person.display_name || person.username)
                .slice(0, 1)
                .toUpperCase()}
            </span>
          ),
        )}
      </span>
      <span>
        {tri(lang, "com ", "with ", "con ")}
        {named.map((person, index) => (
          <span key={person.profile_id}>
            {index > 0 &&
              (index === named.length - 1 && !rest
                ? tri(lang, " e ", " and ", " y ")
                : ", ")}
            <Link href={`/${lang}/u/${person.username}`}>
              @{person.username}
            </Link>
          </span>
        ))}
        {rest > 0 && (
          <>
            {" "}
            <ListMembersDialog
              owner={owner}
              people={people}
              rest={rest}
              lang={lang}
            />
          </>
        )}
      </span>
    </p>
  );
}
