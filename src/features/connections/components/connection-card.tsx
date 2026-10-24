"use client";
import type { ConnectionPerson } from "@/features/connections/types";

import { getMediaUrl } from "@/features/media/media-url";

import Image from "next/image";
import { avatarInitial } from "@/features/profile/avatar";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { VerifiedNameMark } from "@/features/profile/components/verified-badge";
import { FollowButton } from "./follow-button";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { withEmoji } from "@/shared/text/emoji";

/**
 * How the viewer already knows this person, in one short phrase.
 *
 * Scanning a followers list is mostly the question "who here do I know", and
 * answering it per row is what makes a long list navigable. Mutual is stated
 * on its own rather than as two badges, because two badges on the same card
 * read as more information than they carry.
 */
function relationshipLabel(person: ConnectionPerson, lang: UiLang) {
  if (person.viewer_follows && person.follows_viewer)
    return tri(lang, "Vocês se seguem", "You follow each other", "Se siguen");
  if (person.viewer_follows)
    return tri(lang, "Você segue", "You follow", "Lo sigues");
  if (person.follows_viewer)
    return tri(lang, "Segue você", "Follows you", "Te sigue");
  return null;
}

export function ConnectionCard({
  person,
  lang,
  viewerId,
  note,
}: {
  person: ConnectionPerson;
  lang: UiLang;
  /** Signed-in viewer, so the card can offer to follow without a detour. */
  viewerId?: string | null;
  /**
   * Why this card is in front of the viewer, when the list is not simply
   * everyone. The suggestions shelf says how many games the two libraries
   * share; a followers list has no such reason and passes nothing.
   */
  note?: string;
}) {
  const relationship = relationshipLabel(person, lang);
  return (
    <article
      className="profile-connection-card"
      data-context-kind="profile"
      data-context-title={person.display_name || `@${person.username}`}
      data-context-href={`/${lang}/u/${person.username}`}
    >
      <Link
        prefetch={false}
        data-context-link
        href={`/${lang}/u/${person.username}`}
        aria-label={`@${person.username}`}
      >
        <span className="profile-connection-avatar">
          {person.avatar_url ? (
            <Image
              src={getMediaUrl(person.avatar_url)}
              alt=""
              fill
              sizes="52px"
              unoptimized
            />
          ) : (
            avatarInitial(person)
          )}
        </span>
        <span className="profile-connection-copy">
          <strong>
            <span>
              {withEmoji(person.display_name) || `@${person.username}`}
            </span>
            {/* The check is a picture here, not a button: the whole card is
                one link, so the mark cannot open anything of its own. */}
            {person.verified && <VerifiedNameMark />}
          </strong>
          <small>
            {/* Its own element so only the handle carries the link's
                underline, not the relationship chips beside it. */}
            <span className="profile-connection-handle">
              @{person.username}
            </span>
            {/* The reason first, then the relationship. On a suggestion the
                reason is the new information and the relationship is context;
                on every other list there is no reason and nothing moves. */}
            {note && (
              <b className="profile-connection-relationship profile-connection-reason">
                {note}
              </b>
            )}
            {relationship && (
              <b className="profile-connection-relationship">{relationship}</b>
            )}
          </small>
          {/* The bio's words, worked out by the server (`bio_text`): the
              card is one link, so a mention's own link cannot go in it, and
              its Markdown is not drawn on one clamped line. */}
          {person.bio_text && <p>{withEmoji(person.bio_text)}</p>}
        </span>
        <ArrowRight className="profile-connection-arrow" size={16} />
      </Link>
      {/* Outside the link: a button nested in an anchor is invalid, and
          following someone from a list should not also navigate to them.
          `viewer_follows` is resolved per page of results and is absent for
          signed-out visitors, where this renders nothing. */}

      <FollowButton
        viewerId={viewerId ?? null}
        profileId={person.id}
        username={person.username}
        initial={Boolean(person.viewer_follows)}
        profileName={person.display_name || `@${person.username}`}
        lang={lang}
      />
    </article>
  );
}
