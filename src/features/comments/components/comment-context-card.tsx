import {
  Clapperboard,
  EyeOff,
  Gamepad2,
  Grid3x3,
  Images,
  Layers3,
  LayoutGrid,
  MessageCircleOff,
  ShieldAlert,
  Trophy,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Avatar } from "@/components/shared/avatar";
import { IconTile } from "@/components/shared/page-sections";
import { getMediaUrl } from "@/features/media/media-url";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { isCommentScope } from "@/features/privacy/comment-scope";
import type { CommentTarget } from "@/features/comments/comment-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  commentContextAuthorClass,
  commentContextBylineClass,
  commentContextCardClass,
  commentContextCoverClass,
  commentContextEyebrowClass,
  commentContextFactsClass,
  commentContextFrameThumbClass,
  commentContextTextClass,
  commentContextTitleClass,
  commentContextWideClass,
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
      return target.variant === "tierlist"
        ? "Tier list"
        : target.variant === "bingo"
          ? "Bingo"
          : t.list;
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
 * Whether the card is led by a shot's or a clip's own frame, which the
 * rail's card draws across its top. A shot or clip marked as a spoiler or
 * as sensitive shows nothing of itself before it is opened.
 */
function framed(target: CommentTarget) {
  return (
    target.on === "screenshot" &&
    Boolean(getMediaUrl(target.thumbnail_url)) &&
    !target.contains_spoilers &&
    !target.sensitive
  );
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
      return (
        <Avatar
          person={target.author}
          size="lg"
          className="lg:size-14 lg:text-18"
        />
      );
    case "review":
    case "diary":
      return (
        <span className={commentContextCoverClass}>
          {picture ? (
            <Image
              src={picture}
              alt=""
              fill
              sizes="64px"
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
      if (!picture || !framed(target))
        return <IconTile icon={clip ? Clapperboard : Images} />;
      return (
        <span className={commentContextFrameThumbClass}>
          <Image
            src={picture}
            alt=""
            fill
            sizes="(min-width: 1024px) 336px, 72px"
            unoptimized
            className="object-cover"
          />
        </span>
      );
    }
    case "list":
      return (
        <IconTile
          icon={
            target.variant === "tierlist"
              ? LayoutGrid
              : target.variant === "bingo"
                ? Grid3x3
                : Layers3
          }
        />
      );
    case "award":
      return <IconTile icon={Trophy} />;
  }
}

/**
 * The item's facts the rail's card has room for, each a word with its
 * icon, only the ones that hold: marked as a spoiler or as sensitive, who
 * may comment when that is not everybody (the stricter of the author's
 * setting and the item's own, as the reply box reads them), and whether
 * the reader follows its author.
 */
function contextFacts(target: CommentTarget, lang: UiLang) {
  const facts: { icon: LucideIcon; words: string }[] = [];
  if (target.contains_spoilers)
    facts.push({
      icon: EyeOff,
      words: tri(lang, "Contém spoilers", "Contains spoilers", "Con spoilers"),
    });
  if (target.sensitive)
    facts.push({
      icon: ShieldAlert,
      words: tri(
        lang,
        "Conteúdo sensível",
        "Sensitive content",
        "Contenido sensible",
      ),
    });
  const scopes = [
    target.author.comment_scope,
    ...(target.on === "profile" ? [] : [target.comments_scope]),
  ].filter(isCommentScope);
  if (scopes.includes("NOBODY"))
    facts.push({
      icon: MessageCircleOff,
      words: tri(
        lang,
        "Comentários desativados",
        "Comments turned off",
        "Comentarios desactivados",
      ),
    });
  else if (scopes.includes("FOLLOWERS"))
    facts.push({
      icon: Users,
      words: tri(
        lang,
        "Só seguidores comentam",
        "Only followers comment",
        "Solo comentan seguidores",
      ),
    });
  if (target.viewer_follows_author)
    facts.push({
      icon: UserCheck,
      words: tri(
        lang,
        `Você segue @${target.author.username}`,
        `You follow @${target.author.username}`,
        `Sigues a @${target.author.username}`,
      ),
    });
  return facts;
}

/**
 * What the conversation is about: the item, as one link to it, landing on
 * the conversation's first comment the reader can see (`top`) in the item's
 * thread. Not a way back (no arrow, no "Voltar"): it says where the comment
 * was written and opens it there.
 *
 * On a phone it comes first and stays compact: its picture, then what it
 * is ("Avaliação de Hades"), its own name or its game's, and whose it is.
 * From 1024px it is the rail's card beside the conversation: a larger
 * picture (a shot's or a clip's frame across its top), the name on two
 * lines, whose it is with their picture and verified mark, and its facts.
 * A wall's card names its owner in the line over the name and in its
 * picture, so it has no line saying whose it is.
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
  const wall = target.on === "profile";
  const author = target.author;
  const facts = contextFacts(target, lang);
  return (
    <Link
      href={`/${lang}/${target.path}#comment-${top}`}
      className={cn(
        commentContextCardClass,
        framed(target) && commentContextWideClass,
      )}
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
        {!wall && (
          <span className={commentContextBylineClass}>
            {t.by} @{author.username}
          </span>
        )}
      </span>
      {/* The mark is a picture here, not the badge's button: the card is a
          link, and a button inside a link is neither. */}
      {!wall && (
        <span className={commentContextAuthorClass}>
          <Avatar person={author} size="sm" />
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-12 font-semibold text-fg">
              {author.display_name || `@${author.username}`}
            </span>
            {author.verified && <VerifiedMark size={13} />}
          </span>
          {author.display_name && (
            <span className="min-w-0 truncate text-11 text-muted">
              @{author.username}
            </span>
          )}
        </span>
      )}
      {facts.length > 0 && (
        <span className={commentContextFactsClass}>
          {facts.map(({ icon: Icon, words }) => (
            <span
              key={words}
              className="inline-flex min-w-0 items-center gap-1.5"
            >
              <Icon size={13} aria-hidden />
              <span className="truncate">{words}</span>
            </span>
          ))}
        </span>
      )}
    </Link>
  );
}
