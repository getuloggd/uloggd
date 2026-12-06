import { createBlock, type ProfileLayout } from "./layout-blocks";
import { DEFAULT_PAGE, DEFAULT_SECTION, LAYOUT_SCHEMA } from "./profile-layout";

/**
 * The profile as it was before anybody customised it: the header with its
 * banner, the shortcuts, the showcase, recent games, the badges earned,
 * activity, lists and the comment wall, one under the other. The badges
 * joined on 2026-12-05; a profile that never saved a layout draws this, so
 * every one of them gained the block, and a profile with no badge (and no
 * mission streak shown) draws nothing in its place.
 *
 * A profile without a stored layout is drawn from this, so the default has to
 * stay the page people already know. The ids are fixed rather than random
 * because each profile's document is its own namespace and a fixed default
 * renders the same on every request.
 */
export function defaultLayout(): ProfileLayout {
  return {
    schema: LAYOUT_SCHEMA,
    page: { ...DEFAULT_PAGE },
    sections: [
      {
        id: "headersection",
        ...DEFAULT_SECTION,
        columns: [
          {
            id: "headercolumn",
            span: 12,
            blocks: [
              createBlock("identity", "identity"),
              createBlock("shortcuts", "shortcuts"),
            ],
          },
        ],
      },
      {
        id: "mainsection",
        ...DEFAULT_SECTION,
        gap: "lg",
        columns: [
          {
            id: "maincolumn",
            span: 12,
            blocks: [
              createBlock("showcase", "showcase"),
              createBlock("games", "recentgames"),
              createBlock("badges", "badges"),
              createBlock("activity", "activity"),
              createBlock("lists", "recentlists"),
              createBlock("comments", "comments"),
            ],
          },
        ],
      },
    ],
  };
}
