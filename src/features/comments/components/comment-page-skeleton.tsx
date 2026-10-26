import { cn } from "@/shared/utils/utils";
import {
  commentContextAuthorClass,
  commentContextFrameClass,
  commentContextTextClass,
  commentCountsClass,
  commentEarlierClass,
  commentFocusBarsClass,
  commentIncomingClass,
  commentLayoutClass,
  commentMainClass,
  commentPageClass,
  commentPanelClass,
  commentRepliesHeaderClass,
  commentRepliesSectionClass,
  commentReplyAvatarClass,
  commentReplyFormClass,
  commentReplyRowClass,
  commentClosedClass,
} from "./comment-page-classes";
import {
  commentAvatarBoxClass,
  commentComposerClass,
  commentFocusActionsClass,
  commentFrameClass,
  commentListClass,
  commentTrunkClass,
} from "./comment-thread-classes";

/**
 * A comment's page while it is on its way, in the page's own frames
 * (`comment-page-classes.ts`, `comment-thread-classes.ts`): the item's card
 * (first on a phone, the rail's card from 1024px), and in the panel one
 * earlier comment joined to the opened one by the chain's line, the opened
 * comment with its date, counts and actions, the reply box; then the
 * replies' header and two replies. Drawn still, as a page never fades in;
 * the blocks' pulse is the only motion, and it holds still when motion is
 * unwelcome.
 *
 * `signedIn` is the route's guess (`useSignedInSkeleton`): a reader who is
 * signed in gets the reply box with their picture, anybody else the notice
 * saying why there is none.
 */

/** A button in a comment's actions row, at its 32px. */
function Action({ wide = false }: { wide?: boolean }) {
  return (
    <span
      className={cn(
        "skeleton-block h-8 flex-none rounded-8",
        wide ? "w-12" : "w-8",
      )}
    />
  );
}

/** A comment in a thread's shape: its 32px avatar, a name, a line, actions. */
function ThreadComment({ trunk = false }: { trunk?: boolean }) {
  return (
    <div className={commentFrameClass.md}>
      {trunk && <span className={commentTrunkClass.md} />}
      <span
        className={cn(
          "skeleton-block relative z-1 rounded-full",
          commentAvatarBoxClass.md,
        )}
      />
      <div className="grid min-w-0 content-start">
        <span className="mt-1 skeleton-block h-2.5 w-[min(150px,50%)] rounded-4" />
        <span className="mt-3.5 skeleton-block h-3 w-[min(420px,88%)] rounded-4" />
        <span className="mt-3.5 flex gap-2">
          <Action wide />
          <Action />
          <Action />
        </span>
      </div>
    </div>
  );
}

/**
 * Everything in the conversation's column: the panel and the replies. Also
 * what the page draws while the comments' renderer is on its way.
 */
export function CommentConversationSkeleton({
  signedIn,
}: {
  signedIn: boolean;
}) {
  return (
    <>
      <div className={commentPanelClass} aria-hidden>
        <div className={commentEarlierClass}>
          <ThreadComment trunk />
        </div>
        <div className="relative min-w-0">
          <span className={commentIncomingClass} />
          <div className={commentFrameClass.lg}>
            <span
              className={cn(
                "relative z-1 skeleton-block rounded-full",
                commentAvatarBoxClass.lg,
              )}
            />
            <span className="grid min-w-0 gap-2">
              <span className="skeleton-block h-3.5 w-[min(180px,60%)] rounded-4" />
              <span className="skeleton-block h-3 w-[min(120px,45%)] rounded-4" />
            </span>
            <div className="col-span-full min-w-0">
              <span className="skeleton-block h-4.5 w-[min(560px,96%)] rounded-4" />
              <span className="mt-2 skeleton-block h-4.5 w-[min(340px,64%)] rounded-4" />
              <span className="mt-4.5 skeleton-block h-3 w-40 rounded-4" />
              <div className={commentFocusBarsClass}>
                <div className={commentCountsClass}>
                  <span className="my-0.75 skeleton-block h-3 w-36 rounded-4" />
                </div>
                <div className={commentFocusActionsClass}>
                  <Action wide />
                  <Action wide />
                  <Action wide />
                </div>
              </div>
            </div>
          </div>
        </div>
        {signedIn ? (
          <div className={commentReplyRowClass}>
            <span
              className={cn(
                "skeleton-block size-10 rounded-full",
                commentReplyAvatarClass,
              )}
            />
            <div className={cn(commentComposerClass, commentReplyFormClass)}>
              <span className="my-0.5 skeleton-block h-3 w-28 rounded-4" />
              <span className="skeleton-block h-15.5 w-full rounded-8" />
              <span className="flex items-center gap-3">
                <span className="skeleton-block h-5 w-24 rounded-5" />
                <span className="ml-auto skeleton-block h-9 w-28 rounded-8" />
              </span>
            </div>
          </div>
        ) : (
          <div className={commentClosedClass}>
            <span className="my-1 skeleton-block h-3 w-[min(240px,70%)] rounded-4" />
          </div>
        )}
      </div>
      <div className={commentRepliesSectionClass} aria-hidden>
        <div className={commentRepliesHeaderClass}>
          <span className="flex items-center gap-2.5">
            <span className="skeleton-block h-4 w-24 rounded-4" />
            <span className="skeleton-block size-7 rounded-7" />
          </span>
        </div>
        <div className={commentListClass}>
          {[0, 1].map((index) => (
            <div key={index} data-thread-root="">
              <ThreadComment />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * The item's card: on a phone a review's, the card most comments are
 * under (its cover, then three lines); from 1024px the rail's, with its
 * larger cover, a title of two lines and the author's row.
 */
function ContextCardSkeleton() {
  return (
    <div className={commentContextFrameClass} aria-hidden>
      <span className="skeleton-block aspect-3/4 w-10 flex-none rounded-8 lg:w-16" />
      <span className={commentContextTextClass}>
        <span className="my-0.5 skeleton-block h-3 w-[min(200px,60%)] rounded-4" />
        <span className="my-0.5 skeleton-block h-3.5 w-[min(260px,75%)] rounded-4 lg:h-4" />
        <span className="my-0.5 skeleton-block h-3 w-[min(110px,40%)] rounded-4 lg:hidden" />
      </span>
      <span className={commentContextAuthorClass}>
        <span className="skeleton-block size-6 flex-none rounded-full" />
        <span className="skeleton-block h-3 w-28 rounded-4" />
      </span>
    </div>
  );
}

/** The whole route, for its `loading.tsx`. */
export function CommentPageSkeleton({ signedIn }: { signedIn: boolean }) {
  return (
    <main className={commentPageClass} aria-busy="true">
      <div className={commentLayoutClass}>
        <ContextCardSkeleton />
        <div className={commentMainClass}>
          <CommentConversationSkeleton signedIn={signedIn} />
        </div>
      </div>
    </main>
  );
}
