import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { CommentContextCard } from "@/features/comments/components/comment-context-card";
import { CommentPage } from "@/features/comments/components/comment-page";
import {
  commentLayoutClass,
  commentMainClass,
  commentPageClass,
} from "@/features/comments/components/comment-page-classes";
import { commentPath } from "@/features/comments/comment-paths";
import { commentFirstLine } from "@/features/comments/comment-text";
import type { CommentConversation } from "@/features/comments/comment-types";
import { getComment } from "@/features/comments/server/comment-page";
import { getAuthUser, getNavigationAccount } from "@/server/auth/session";
import { socialMetadata } from "@/server/seo/seo";
import { hasLocale, type Locale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { contentKey } from "@/shared/utils/public-id";

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * "Comentário de @ana", the page's title and its hidden heading. A removed
 * comment no longer says whose it was, as its tombstone does not.
 */
function commentTitle({ data }: CommentConversation, lang: Locale) {
  if (data.deleted_at)
    return tri(
      lang,
      "Comentário excluído",
      "Deleted comment",
      "Comentario eliminado",
    );
  return tri(
    lang,
    `Comentário de @${data.username}`,
    `Comment by @${data.username}`,
    `Comentario de @${data.username}`,
  );
}

/**
 * The comment's first line in words, unless there are none to give: a
 * removed comment, one marked as a spoiler (a preview would give away what
 * the page covers), or a GIF alone.
 */
function commentDescription({ data }: CommentConversation, lang: Locale) {
  if (data.deleted_at)
    return tri(
      lang,
      "Um comentário excluído e as respostas a ele.",
      "A deleted comment and the replies to it.",
      "Un comentario eliminado y las respuestas a él.",
    );
  const words = data.contains_spoilers ? "" : commentFirstLine(data.body);
  if (words) return words;
  return data.contains_spoilers
    ? tri(
        lang,
        `Comentário com spoilers de @${data.username}.`,
        `A spoiler comment by @${data.username}.`,
        `Comentario con spoilers de @${data.username}.`,
      )
    : tri(
        lang,
        `Um comentário de @${data.username}.`,
        `A comment by @${data.username}.`,
        `Un comentario de @${data.username}.`,
      );
}

/**
 * A comment's page is a view of a conversation that lives on its item's
 * page, so it is followed but not indexed: a search engine finds the
 * conversation where it was written. The card is the site's own (no
 * `opengraph-image` here yet).
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang) || !contentKey(id)) return {};
  const conversation = await getComment(id);
  if (!conversation) return {};
  const title = commentTitle(conversation, lang);
  const description = commentDescription(conversation, lang);
  return {
    title,
    description,
    robots: { index: false, follow: true },
    ...socialMetadata({
      lang,
      path: `/${commentPath(conversation.data.public_id)}`,
      title,
      description,
      type: "article",
    }),
  };
}

/**
 * One comment on a page of its own (`/{lang}/comment/<public id>`), where a
 * notification, a report, a "Continuar conversa" and the time in a thread
 * lead: its item's card (first on a phone, the rail's card from 1024px), the
 * conversation above it, the comment, the reply box and its replies. Read
 * as the reader, so a comment or an item they may not see answers 404 like
 * an address that names nothing; a uuid goes to the public id for good.
 *
 * The reader's name and picture, for the reply box, come from the read the
 * platform's frame makes for its sidebar (`getNavigationAccount`, cached for
 * the request), so the page asks nothing more for them.
 */
export default async function CommentRoute({ params }: Props) {
  const { lang, id } = await params;
  const key = contentKey(id);
  if (!hasLocale(lang) || !key) notFound();
  const [conversation, user, account] = await Promise.all([
    getComment(id),
    getAuthUser(),
    getNavigationAccount(),
  ]);
  if (!conversation) notFound();
  const { data, target, ancestors } = conversation;
  if (key[0] === "id")
    permanentRedirect(`/${lang}/${commentPath(data.public_id)}`);

  return (
    <main className={commentPageClass}>
      <h1 className="sr-only">{commentTitle(conversation, lang)}</h1>
      <div className={commentLayoutClass}>
        <CommentContextCard
          target={target}
          top={(ancestors[0] ?? data).public_id}
          lang={lang}
        />
        <div className={commentMainClass}>
          <CommentPage
            key={data.id}
            lang={lang}
            viewerId={user?.id ?? null}
            viewer={
              account
                ? {
                    username: account.username,
                    display_name: account.displayName,
                    avatar_url: account.avatarUrl,
                  }
                : null
            }
            initial={conversation}
          />
        </div>
      </div>
    </main>
  );
}
