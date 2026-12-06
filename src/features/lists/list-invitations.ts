/**
 * Invitations to edit a list with its owner (migration 0155), as the API
 * answers them and the interface reads them.
 *
 * Being invited is a request: the person becomes a collaborator only when
 * they accept, and only then does the list reach their profile. A pending
 * invitation counts towards the list's people, expires after
 * LIST_INVITATION_DAYS and is never shown to anybody but the owner and the
 * invitee.
 */

/**
 * What a collaborator may do (0159). A CONTRIBUTOR adds games and looks after
 * the ones they added; an EDITOR also sets the order, moves a card's cells
 * and looks after every game. Everything else about the list stays the
 * owner's, and every collaborator arranges a tier list's board.
 */
export const LIST_ROLES = ["CONTRIBUTOR", "EDITOR"] as const;
export type ListRole = (typeof LIST_ROLES)[number];

/** Owner and collaborators together never pass this, invitations included. */
export const LIST_PEOPLE_LIMIT = 20;
export const LIST_INVITATION_DAYS = 30;

export type InvitationPerson = {
  profile_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
};

/** One the owner sent and is waiting on: GET /api/v1/lists/{id}/invitations. */
export type PendingListInvitation = InvitationPerson & {
  role: ListRole;
  created_at: string;
  expires_at: string;
};

/** One waiting on the reader: GET /api/v1/lists/invitations. */
export type ReceivedListInvitation = {
  list_id: string;
  list_public_id: string;
  list_name: string;
  list_kind: string;
  invited_by: InvitationPerson;
  /** What accepting makes the reader. */
  role: ListRole;
  created_at: string;
  expires_at: string;
};

/** What answering one answers: POST /api/v1/lists/invitations/{list_id}. */
export type AcceptedListInvitation = {
  list_id: string;
  public_id: string | null;
  accepted_at: string | null;
};

/**
 * The reader's own invitation to the list they are looking at, in GET
 * /api/v1/lists/{id} as `invitation`: null without one.
 */
export type ListViewerInvitation = {
  invited_by: Omit<InvitationPerson, "profile_id">;
  /** Optional because a replica running the build before roles (0159) answers without it. */
  role?: ListRole;
  expires_at: string;
};

/**
 * Why an invitation, or an answer to one, was refused, from the API's error:
 * the code it gave and the database's words it carried. The interface turns
 * each into its own sentence.
 */
export type InvitationRefusal =
  "limit" | "already" | "not_found" | "rate_limited" | "other";

export function invitationRefusal(error: unknown): InvitationRefusal {
  const { code = "", message = "" } = (error ?? {}) as {
    code?: string;
    message?: string;
  };
  if (code === "rate_limited") return "rate_limited";
  if (/too many/i.test(message)) return "limit";
  if (code === "conflict" || /already collaborates/i.test(message))
    return "already";
  if (code === "not_found" || /not found/i.test(message)) return "not_found";
  return "other";
}

/** Whole days left before an invitation lapses, never below zero. */
export function invitationDaysLeft(expiresAt: string, now = Date.now()) {
  const left = Date.parse(expiresAt) - now;
  if (!Number.isFinite(left) || left <= 0) return 0;
  return Math.ceil(left / 86_400_000);
}
