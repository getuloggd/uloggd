import type { ReactNode } from "react";
import type {
  BlockOf,
  BlockType,
} from "@/features/profile/layout/layout-blocks";
import type { UiLang } from "@/shared/i18n/ui-text";
import type {
  BlockDataMap,
  ProfileBundle,
} from "@/features/profile/layout/block-data";

/** Where a block sits, for the views whose look depends on it. */
export type BlockPlacement = {
  /** Its column is the whole width on every device. */
  fullWidth: boolean;
  /**
   * The first block of the first full-width section: the header that owns the
   * page's banner, drawn behind the top of the page as it always was.
   */
  pageBanner: boolean;
  /**
   * In a canvas element's box, which it must fit: nothing in it may scroll
   * sideways, since the box hugs what is laid out and scales as a picture.
   */
  embedded?: boolean;
};

/**
 * Pieces only the server can draw, handed to the views that show them. Live
 * presence asks Twitch and Steam from the server; the editor's canvas leaves
 * these out and the header draws without them.
 */
export type BlockSlots = {
  steam?: ReactNode;
  twitch?: ReactNode;
};

export type BlockViewProps<T extends BlockType> = {
  block: BlockOf<T>;
  /** Already shaped and never null: a block with nothing to show is not drawn. */
  data: BlockDataMap[T];
  bundle: ProfileBundle;
  lang: UiLang;
  placement: BlockPlacement;
  slots?: BlockSlots;
};
