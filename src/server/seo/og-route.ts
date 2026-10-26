import { CARD_IMAGE_ID } from "./card-design";
import { OG_CONTENT_TYPE, OG_SIZE } from "./og-card";

/**
 * What a card route tells the page about its picture, through
 * `generateImageMetadata`: its size, its type, and its `alt` in the page's
 * language, naming the subject when the address does (a username, a game's
 * slug). A route's static `alt` export is one string for every locale and
 * every subject; this is called with the route's parameters.
 *
 * It reads nothing. Next calls it for the page, and again on every request
 * for the card itself, before the card is looked up in Redis, so a read here
 * would be paid by every unfurl, cached or not. That is why a card for
 * something addressed by an id (a review, a list) names its kind and not its
 * title.
 *
 * One picture per route, under the id `card-<design>` (card-design.ts),
 * which Next puts in the address
 * (`.../opengraph-image-<hash>/card-<design>`, the hash only under a route
 * group). Next fills `twitter:image` from it, so a page's card is one address
 * and one entry in Redis, and a new design is a new address, which a chat app
 * has never seen. Every card route answers through this, the site's and the
 * documentation's included.
 */
export function cardImageMetadata(alt: string) {
  return [
    { id: CARD_IMAGE_ID, alt, size: OG_SIZE, contentType: OG_CONTENT_TYPE },
  ];
}
