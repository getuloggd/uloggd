import { jsonBody } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { sameOrigin } from "@/server/api/same-origin";
import { declaresBodyOver } from "@/server/api/upload-size";
import { CONTACT_BODY_MAX_BYTES } from "@/features/contact/contact-message";
import {
  contactClientKey,
  contactRefusal,
  readContactBody,
  readOwnUsername,
  submitContactMessage,
} from "@/features/contact/server/contact-message";
import { sendContactMail } from "@/features/contact/server/contact-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A message to the team, from the contact page, signed in or not.
 *
 * The first write in v1 that a visitor with no account can make, so it is
 * the website's form and nothing else:
 *
 * - A key is refused. A message is a person writing with the address they
 *   typed, and an integration has no reason to write to the team in its
 *   owner's name; there is no scope for it, as there is none for comments.
 * - A request a browser says came from another site is refused, signed in
 *   or not. A cookie from elsewhere is already nobody (`identifyRequest`),
 *   but nobody may write here, so without this any page could make its
 *   visitors' browsers send messages from their own addresses.
 *
 * The database checks every input, counts the limits per account or, signed
 * out, per address (as `contactClientKey` hashes it), and stores the message.
 * The email to the team goes after the commit, without waiting for it: the
 * message is kept either way, and a mail failure is only logged.
 */
export const POST = apiRoute({
  public: true,
  bucket: "write",
  status: 201,
  refusal: contactRefusal,
  handle: async ({ request, identity, db }) => {
    if (identity?.kind === "key")
      throw new ApiFailure(
        "forbidden",
        "The contact form takes no key: it is sent from the website.",
      );
    if (!sameOrigin(request))
      throw new ApiFailure(
        "forbidden",
        "The contact form is only accepted from the website itself.",
      );

    // Nobody needs an account to write here, so a body that says it is
    // larger than any message can be is refused before it is read: the
    // proxy would otherwise buffer and parse up to 16 MiB of it.
    if (declaresBodyOver(request, CONTACT_BODY_MAX_BYTES))
      throw new ApiFailure(
        "invalid_request",
        `The body must be at most ${CONTACT_BODY_MAX_BYTES / 1024} KiB.`,
        { reason: "too_large" },
      );
    const input = readContactBody(await jsonBody(request));
    // Signed in, the account is the sender and the database ignores the key.
    const clientKey = identity ? null : contactClientKey(request);
    const id = await db((client) =>
      submitContactMessage(client, input, clientKey),
    );

    const profileId = identity?.profileId ?? null;
    void sendContactMail(
      { ...input, id, profileId },
      profileId
        ? () => db((client) => readOwnUsername(client, profileId))
        : undefined,
    );
    return { data: { id } };
  },
});
