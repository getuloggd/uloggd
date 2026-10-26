/**
 * The share cards' design version, in the two places a card drawn by an
 * older design can still be found: the Redis namespace the finished cards
 * are kept in (`{uloggd:og:<design>}`, redis-share-image-store.ts) and the
 * id of every card route's picture, which is part of the address a page
 * names (`.../opengraph-image/card-<design>`, og-route.ts).
 *
 * Both have to change with the design. Redis would serve the old drawing
 * until its keys expired, and a chat app keeps a preview by its picture's
 * address: the site's card kept `/pt-BR/opengraph-image` through the
 * editorial redesign, so uloggd.com went on unfurling the old card where it
 * had been shared before, while `/en`, never shared, showed the new one.
 *
 * Bump it with any change in how a card looks (share-images.md, "Changing
 * the design"). Nothing else names the version.
 */
export const CARD_DESIGN = "v4";

/** The id every card route gives its one picture, in the picture's address. */
export const CARD_IMAGE_ID = `card-${CARD_DESIGN}`;
