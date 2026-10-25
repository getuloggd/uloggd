import "server-only";
import { unstable_cache } from "next/cache";
import { apiReader, serverApiOrigins } from "@/server/api/api-server";
import { ApiError } from "@/shared/api/api-client";
import type {
  ProfileResponse,
  PublicProfile,
} from "@/features/profile/profile-types";

export const OG_CARD_SECONDS = 3600;

export type OgApi = ReturnType<typeof apiReader> & {
  optional: <T>(path: string) => Promise<T | null>;
};

async function cardApi(): Promise<OgApi> {
  // The addresses are resolved from the request. This used to take only the
  // first address and fetch it directly, which meant the one caller that
  // crawlers hit hardest was also the one with no fallback and with
  // redirects followed. That is how the TLS error survived its own fix.
  const origins = await serverApiOrigins();
  const client = apiReader(origins);
  return {
    ...client,
    async optional<T>(path: string) {
      try {
        return await client.get<T>(path);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  };
}

/**
 * A share card's reads, done now and kept nowhere.
 *
 * They were kept an hour in `unstable_cache`, which is the Next data cache,
 * which is this process's memory (src/server/cache/next-handler.js): every
 * worker held its own copy of every card's data, pictures inside as base64,
 * and a picture that failed once stayed missing for that hour. The finished
 * card is what is kept now, in Redis (share-image.ts), so a card's data is
 * read only when its card is drawn.
 */
export async function readCardData<T>(
  read: (api: OgApi) => Promise<T>,
): Promise<T> {
  return read(await cardApi());
}

/**
 * The sitemap's reader: the same reads, kept for an hour in the Next data
 * cache. The sitemap is not a card and was left as it was when the cards
 * moved to Redis.
 */
export async function cachedCardData<T>(
  key: readonly string[],
  read: (api: OgApi) => Promise<T>,
): Promise<T> {
  // Resolved out here because reading the addresses reads the request, and
  // `unstable_cache` forbids the dynamic APIs inside it. The address is not
  // part of the key: every candidate is this same process, so which one
  // answered says nothing about the answer.
  const api = await cardApi();
  return unstable_cache(() => read(api), ["og-api", ...key], {
    revalidate: OG_CARD_SECONDS,
  })();
}

/**
 * A person as a card may draw them: their public profile, or null when there
 * is none, or when the account is suspended. `/profiles/:u` still answers a
 * suspended account's row (its page needs it to say the account is
 * suspended), and every card that read it drew the account anyway; a card
 * shows nothing of an account its page does not.
 */
export async function readCardProfile(
  api: OgApi,
  username: string,
): Promise<PublicProfile | null> {
  const response = await api.optional<ProfileResponse>(
    `/profiles/${encodeURIComponent(username)}`,
  );
  if (!response?.data?.username || response.suspension?.length) return null;
  return response.data;
}
