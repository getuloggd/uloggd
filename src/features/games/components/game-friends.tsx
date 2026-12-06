"use client";

import Link from "next/link";
import { Star, Users, X } from "lucide-react";
import { useRef, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { buttonClass } from "@/components/ui/button";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Avatar } from "@/components/shared/avatar";
import { libraryStatusLabel } from "@/features/games/game-status";
import {
  gameFriendVerdict,
  type GameFriend,
  type GameFriends,
} from "@/features/games/game-friends";
import { StatusDot } from "@/features/library/components/status-dot";
import { VerifiedNameMark } from "@/features/profile/components/verified-badge";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { withEmoji } from "@/shared/text/emoji";
import { GameRailHeader } from "./game-rail-header";

/** How many people the rail lists; the dialog has everyone the reader found. */
export const RAIL_FRIENDS = 5;

/** What the line under a name says the game is to them. */
export function gameFriendShelfLabel(friend: GameFriend, lang: UiLang) {
  if (friend.shelf) return libraryStatusLabel(friend.shelf, lang);
  if (friend.inLibrary)
    return tri(lang, "Na biblioteca", "In their library", "En su biblioteca");
  return tri(lang, "Avaliou", "Reviewed it", "Lo reseñó");
}

/**
 * One person: their picture, name and shelf as one link to their profile,
 * then their score, which is a link of its own to the review when they
 * wrote one (two links side by side, since one cannot hold the other).
 */
function FriendRow({ friend, lang }: { friend: GameFriend; lang: UiLang }) {
  const name = friend.displayName || `@${friend.username}`;
  const verdict = gameFriendVerdict(friend, lang);
  const reviewWord = tri(lang, "Avaliação", "Review", "Reseña");
  return (
    <li
      className="flex min-w-0 items-center gap-1 rounded-9 transition-colors duration-(--motion-quick) hover:bg-quiet-hover"
      data-context-kind="profile"
      data-context-title={name}
      data-context-href={`/${lang}/u/${friend.username}`}
      data-game-friend={friend.username}
    >
      <Link
        prefetch={false}
        data-context-link
        href={`/${lang}/u/${friend.username}`}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-9 px-1.5 py-1.5 text-fg no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
      >
        <Avatar
          person={{
            username: friend.username,
            display_name: friend.displayName,
            avatar_url: friend.avatarUrl,
          }}
        />
        <span className="grid min-w-0 gap-0.5">
          <strong className="flex min-w-0 items-center gap-1 text-12 leading-snug font-[620] text-fg">
            <span className="truncate">{withEmoji(name)}</span>
            {friend.verified && <VerifiedNameMark />}
          </strong>
          <small className="flex min-w-0 items-center gap-1.5 text-11 leading-snug text-muted">
            <StatusDot status={friend.shelf} />
            <span className="truncate">
              {gameFriendShelfLabel(friend, lang)}
            </span>
          </small>
        </span>
      </Link>
      {friend.review ? (
        <Link
          prefetch={false}
          href={`/${lang}/review/${friend.review.publicId}`}
          aria-label={`${reviewWord}: ${name}${verdict ? `, ${verdict}` : ""}`}
          className="mr-1 inline-flex min-h-8 flex-none items-center gap-1 rounded-8 px-2 text-11 font-[620] whitespace-nowrap text-fg tabular-nums no-underline transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10 [&>svg]:flex-none [&>svg]:text-gold"
        >
          <Star size={12} fill="currentColor" aria-hidden />
          {verdict ?? reviewWord}
        </Link>
      ) : (
        verdict && (
          <span className="mr-1 inline-flex flex-none items-center gap-1 px-2 text-11 font-[620] whitespace-nowrap text-fg tabular-nums [&>svg]:flex-none [&>svg]:text-gold">
            <Star size={12} fill="currentColor" aria-hidden />
            {verdict}
          </span>
        )
      )}
    </li>
  );
}

const friendListClass = "m-0 -mx-1.5 grid list-none gap-0.5 p-0";

/**
 * "Quem você segue" in the game page's rail: the people the viewer follows
 * who have the game in their library or reviewed it, as far as the viewer
 * may read either on their profiles, with the shelf it is on and the score
 * they gave it. The rail lists five; a button opens everyone in a dialog, as
 * the age ratings do. Nothing is drawn for nobody: a signed-out visitor and
 * a viewer whose follows have not touched the game see no panel at all.
 */
export function GameFriendsPanel({
  friends,
  gameName,
  lang,
}: {
  friends: GameFriends;
  gameName: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const { people, total } = friends;
  if (!people.length) return null;
  const title = tri(
    lang,
    "Quem você segue",
    "People you follow",
    "Gente que sigues",
  );
  return (
    <section
      className="game-surface"
      aria-labelledby="game-friends-title"
      data-game-rail="friends"
    >
      <GameRailHeader id="game-friends-title" icon={Users} title={title} />
      <ul className={`${friendListClass} mt-3`}>
        {people.slice(0, RAIL_FRIENDS).map((friend) => (
          <FriendRow key={friend.profileId} friend={friend} lang={lang} />
        ))}
      </ul>
      {total > RAIL_FRIENDS && (
        <>
          <button
            ref={opener}
            type="button"
            aria-haspopup="dialog"
            className={buttonClass({
              tone: "quiet",
              size: "sm",
              className: "mt-2 -ml-2.5",
            })}
            onClick={() => setOpen(true)}
            data-ui
          >
            {tri(
              lang,
              `Ver todas as ${total} pessoas`,
              `See all ${total} people`,
              `Ver las ${total} personas`,
            )}
          </button>
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Portal>
              <Dialog.Overlay className={dialogBackdropClass()} />
              <Dialog.Content
                className={dialogPopupClass({ size: "sm" })}
                finalFocus={opener}
                data-game-friends-dialog
              >
                <header className={dialogHeaderClass}>
                  <div className="min-w-0">
                    <Dialog.Title className={dialogTitleClass}>
                      {title}
                    </Dialog.Title>
                    <Dialog.Description className={dialogDescriptionClass}>
                      {total > people.length
                        ? tri(
                            lang,
                            `${total} pessoas que você segue têm ${gameName}. Aqui estão as ${people.length} mais recentes.`,
                            `${total} people you follow have ${gameName}. Here are the latest ${people.length}.`,
                            `${total} personas que sigues tienen ${gameName}. Aquí están las ${people.length} más recientes.`,
                          )
                        : tri(
                            lang,
                            `Na biblioteca ou nas avaliações de ${gameName}.`,
                            `With ${gameName} in their library or reviews.`,
                            `Con ${gameName} en su biblioteca o sus reseñas.`,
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
                <ul className={friendListClass}>
                  {people.map((friend) => (
                    <FriendRow
                      key={friend.profileId}
                      friend={friend}
                      lang={lang}
                    />
                  ))}
                </ul>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </>
      )}
    </section>
  );
}
