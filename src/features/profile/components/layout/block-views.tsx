import type { ComponentType } from "react";
import type {
  BlockOf,
  BlockType,
} from "@/features/profile/layout/layout-blocks";
import type { BlockDataMap } from "@/features/profile/layout/block-data";
import type { BlockViewProps } from "./block-types";
import {
  CommentsBlock,
  DividerBlock,
  HeadingBlock,
  ShowcaseBlock,
  SpacerBlock,
  TextBlock,
} from "./blocks/content-blocks";
import { BadgesBlock } from "./blocks/badges-block";
import { GenresBlock, HeatmapBlock } from "./blocks/chart-blocks";
import { ActivityBlock, ListsBlock, ReviewsBlock } from "./blocks/feed-blocks";
import { GamesBlock } from "./blocks/games-block";
import { IdentityBlock } from "./blocks/identity-block";
import { ImageBlock, ScreenshotsBlock } from "./blocks/media-blocks";
import { SocialBlock, StatsBlock } from "./blocks/profile-blocks";
import { ShortcutsBlock } from "./blocks/shortcuts-block";

/**
 * How each block type is drawn, from data that has already been read.
 *
 * Views fetch nothing and import nothing server-only, so the Studio's canvas
 * (a client component) renders exactly what the public page does. Typed as a
 * record over every type: a type added to the registry does not compile until
 * it has a view here and a loader in `block-data.ts`.
 */
export const BLOCK_VIEWS: {
  [T in BlockType]: ComponentType<BlockViewProps<T>>;
} = {
  identity: IdentityBlock,
  shortcuts: ShortcutsBlock,
  social: SocialBlock,
  stats: StatsBlock,
  showcase: ShowcaseBlock,
  games: GamesBlock,
  reviews: ReviewsBlock,
  activity: ActivityBlock,
  lists: ListsBlock,
  screenshots: ScreenshotsBlock,
  image: ImageBlock,
  comments: CommentsBlock,
  heatmap: HeatmapBlock,
  genres: GenresBlock,
  badges: BadgesBlock,
  text: TextBlock,
  heading: HeadingBlock,
  divider: DividerBlock,
  spacer: SpacerBlock,
};

/** One block's view, chosen by its type. */
export function BlockView<T extends BlockType>(
  props: Omit<BlockViewProps<T>, "block" | "data"> & {
    block: BlockOf<T>;
    data: BlockDataMap[T];
  },
) {
  const View = BLOCK_VIEWS[props.block.type as T] as ComponentType<
    BlockViewProps<T>
  >;
  return <View {...props} />;
}
