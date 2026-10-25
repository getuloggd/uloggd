import {
  Clapperboard,
  Gamepad2,
  Images,
  Layers3,
  LayoutGrid,
  Trophy,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Avatar } from "@/components/shared/avatar";
import { IconTile } from "@/components/shared/page-sections";
import { getMediaUrl } from "@/features/media/media-url";
import type { CommentTarget } from "@/features/comments/comment-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  commentContextBylineClass,
  commentContextCardClass,
  commentContextCoverClass,
  commentContextEyebrowClass,
  commentContextFrameThumbClass,
  commentContextTextClass,
  commentContextTitleClass,
} from "./comment-page-classes";

/** What the item is, over its name: "Avaliação de Hades", "Mural de @ana". */
export function commentContextEyebrow(target: CommentTarget, lang: UiLang) {
  const t = uiText(lang);
  const game = target.game?.name ?? null;
  switch (target.on) {
    case "review":
      return game
        ? tri(
            lang,
            `Avaliação de ${game}`,
            `Review of ${game}`,
            `Reseña de ${game}`,
          )
        : tri(lang, "Avaliação", "Review", "Reseña");
    case "diary":
      return game
        ? tri(
            lang,
            `Sessão de ${game}`,
            `Session of ${game}`,
            `Sesión de ${game}`,
          )
        : tri(lang, "Sessão", "Session", "Sesión");
    case "screenshot":
      if (target.variant === "clip")
        return game
          ? tri(lang, `Clip de ${game}`, `Clip of ${game}`, `Clip de ${game}`)
          : t.clip;
      return game
        ? tri(lang, `Shot de ${game}`, `Shot of ${game}`, `Shot de ${game}`)
        : t.shot;
    case "list":
      return target.variant === "tierlist" ? "Tier list" : t.list;
    case "award":
      return tri(lang, "Premiação", "Awards", "Premiación");
    case "profile":
      return tri(
        lang,
        `Mural de @${target.author.username}`,
        `@${target.author.username}'s wall`,
        `Muro de @${target.author.username}`,
      );
  }
}

/**
 * The item's picture: a review's or a session's game cover, a shot's or a
 * clip's frame, the wall's owner. A list, a tier list and an award have
 * none of their own, and a shot or clip marked as a spoiler or as sensitive
 * shows nothing of itself before it is opened: an icon on a tile instead.
 */
function ContextPicture({ target }: { target: CommentTarget }) {
  const picture = getMediaUrl(target.thumbnail_url);
  switch (target.on) {
    case "profile":
      return <Avatar person={target.author} size="lg" />;
    case "review":
    case "diary":
      return (
        <span className={commentContextCoverClass}>
          {picture ? (
            <Image
              src={picture}
              alt=""
              fill
              sizes="40px"
              unoptimized
              className="object-cover"
            />
          ) : (
            <Gamepad2 size={16} aria-hidden />
          )}
        </span>
      );
    case "screenshot": {
      const clip = target.variant === "clip";
      if (!picture || target.contains_spoilers || target.sensitive)
        return <IconTile icon={clip ? Clapperboard : Images} />;
      return (
        <span className={commentContextFrameThumbClass}>
          <Image
            src={picture}
            alt=""
            fill
            sizes="72px"
            unoptimized
            className="object-cover"
          />
        </span>
      );
    }
    case "list":
      return (
        <IconTile icon={target.variant === "tierlist" ? LayoutGrid : Layers3} />
      );
    case "award":
      return <IconTile icon={Trophy} />;
  }
}

/**
 * The first thing on a comment's page: the item the conversation is about,
 * as one link to it, landing on the conversation's first comment the reader
 * can see (`top`) in the item's thread. Not a way back (no arrow, no
 * "Voltar"): it says where the comment was written and opens it there.
 *
 * Its picture, then what it is ("Avaliação de Hades"), its own name or its
 * game's, and whose it is. A wall's card names its owner in the line over
 * the name, so it has no line saying whose it is.
 */
export function CommentContextCard({
  target,
  top,
  lang,
}: {
  target: CommentTarget;
  /** The public id of the conversation's first comment the reader can see. */
  top: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  return (
    <Link
      href={`/${lang}/${target.path}#comment-${top}`}
      className={commentContextCardClass}
      data-comment-context=""
      data-ui
    >
      <ContextPicture target={target} />
      <span className={commentContextTextClass}>
        <span className={commentContextEyebrowClass}>
          {commentContextEyebrow(target, lang)}
        </span>
        {target.title && (
          <span className={commentContextTitleClass}>{target.title}</span>
        )}
        {target.on !== "profile" && (
          <span className={commentContextBylineClass}>
            {t.by} @{target.author.username}
          </span>
        )}
      </span>
    </Link>
  );
}
