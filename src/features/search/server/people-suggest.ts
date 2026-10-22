import "server-only";
import type { PoolClient } from "pg";

/** The most people one `@` offers at a time. */
export const SUGGESTED_PEOPLE = 8;

/**
 * How many of the best matches are checked for a block before the eight are
 * taken. `viewer_blocked_with` is a definer function, so it runs once per row
 * it is asked about; asking it about every account whose name starts with
 * one letter would be thousands of calls per keystroke. Ranking first and
 * checking only the head keeps it at a few dozen. The price is that a reader
 * who has blocked (or been blocked by) more than 24 of the best matches for a
 * prefix sees fewer than eight, which the next letter typed undoes.
 */
const CHECKED = 32;

/** Longer than any display name (80) or username (32): it matches nobody. */
const LONGEST = 80;

export type PersonSuggestion = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
};

/**
 * What was typed after the `@`, or null when nothing was, or when it is too
 * long to be anybody's name. Normalised as the header search normalises its
 * people query, so a full-width or decomposed letter reads as the plain one.
 */
export function suggestionTerm(request: Request): string | null {
  const term = (new URL(request.url).searchParams.get("q") ?? "")
    .normalize("NFKC")
    .trim();
  return term && [...term].length <= LONGEST ? term : null;
}

/**
 * The people an `@` in a text field offers for `term`, best first.
 *
 * Who matches: a username starting with the term, or a display name whose
 * first letters, or the first letters of any word in it, are the term. The
 * order: the exact username first (typing a whole name means that person),
 * then the people the viewer follows, then username matches before display
 * name matches, then verified accounts, then the shortest username, then
 * alphabetical.
 *
 * Who never appears is the database's own rule, read as the viewer: suspended
 * accounts through `hidden_suspended_profiles()`, the list the v1 people
 * search uses, and anyone the viewer has blocked or is blocked by through
 * `viewer_blocked_with`, the function the content policies use. The term's
 * own `%`, `_` and `\` are matched literally: an underscore is part of many
 * usernames, and must not stand for any character.
 */
export async function suggestPeople(
  client: Pick<PoolClient, "query">,
  viewerId: string,
  term: string,
): Promise<PersonSuggestion[]> {
  const literal = term.replace(/[\\%_]/g, "\\$&");
  const { rows } = await client.query<{
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  }>(
    `with matching as materialized (
   select id, username, display_name, avatar_url, verified,
          username = $2 as exact,
          username ilike $3 as by_username,
          id in (select following_id from public.follows where follower_id = $1) as followed
     from public.profiles
    where username is not null
      and (username ilike $3 or display_name ilike $3 or display_name ilike $4)
      and not exists (select 1 from public.hidden_suspended_profiles() hidden(id) where hidden.id = profiles.id)
 ), best as materialized (
   select * from matching
    order by exact desc, followed desc, by_username desc, verified desc, char_length(username), username, id
    limit $5
 )
 select id, username, display_name, avatar_url, verified
   from best
  where not public.viewer_blocked_with(id)
  order by exact desc, followed desc, by_username desc, verified desc, char_length(username), username, id
  limit $6`,
    [
      viewerId,
      term.toLowerCase(),
      `${literal}%`,
      `% ${literal}%`,
      CHECKED,
      SUGGESTED_PEOPLE,
    ],
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    verified: Boolean(row.verified),
  }));
}
