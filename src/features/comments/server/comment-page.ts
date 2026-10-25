import "server-only";
import { cache } from "react";
import { serverApi } from "@/server/api/api-server";
import { ApiError } from "@/shared/api/api-client";
import type { CommentConversation } from "@/features/comments/comment-types";

/**
 * Whether a removed comment still has anything to show under it: a reply
 * that is not removed too. One that has keeps its page, as it keeps its
 * place in a thread; one with nothing left is gone from both.
 */
function stillSaid(conversation: CommentConversation) {
  return (
    !conversation.data.deleted_at ||
    conversation.replies.some((reply) => !reply.deleted_at)
  );
}

/**
 * A comment's page, read once per request (its metadata and the page share
 * the read): the comment, the chain above it, its replies and its item, as
 * the reader may see them (`GET /api/v1/comments/{id}`). Null when there is
 * nothing to show: a comment, or the item it sits under, that the reader
 * cannot see (the API answers 404 rather than saying it exists), an address
 * that names no comment, or a removed comment nobody answered.
 */
export const getComment = cache(
  async (id: string): Promise<CommentConversation | null> => {
    try {
      const conversation = await serverApi.get<CommentConversation>(
        `/comments/${encodeURIComponent(id)}`,
      );
      return stillSaid(conversation) ? conversation : null;
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 404 || error.status === 400)
      )
        return null;
      throw error;
    }
  },
);
