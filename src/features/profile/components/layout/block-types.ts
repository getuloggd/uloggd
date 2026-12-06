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
};

/**
 * Pieces read apart from the block, handed to the views that show them, so
 * the header never waits on them. Live presence asks Twitch and Steam from
 * the server; the editor's canvas leaves these out and the header draws
 * without them. The achievements strip is the one the canvas fills too,
 * from its own answers (`CanvasAchievements`).
 */
export type BlockSlots = {
  steam?: ReactNode;
  xbox?: ReactNode;
  twitch?: ReactNode;
  achievements?: ReactNode;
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
