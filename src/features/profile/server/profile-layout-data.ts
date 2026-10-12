import "server-only";
import { cache } from "react";
import {
  captureApiRequest,
  serverApi,
  settleServer,
} from "@/server/api/api-server";
import { reachApi } from "@/server/api/api-origin";
import { defaultLayout } from "@/features/profile/layout/default-layout";
import type {
  BlockOf,
  BlockType,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { readStoredLayout } from "@/features/profile/layout/layout-validation";
import {
  loadBlockData,
  loadElementData,
  type BlockRequest,
  type LayoutMediaMap,
  type ProfileBundle,
} from "@/features/profile/layout/block-data";
import type { CanvasElement } from "@/features/profile/layout/layout-blocks";

/**
 * The public profile's reads for a layout, on the server.
 *
 * Block requests go through one cached reader, so two blocks asking the same
 * question (two stats blocks, the viewer's cover preference for two game
 * shelves) ask it once per render. React's `cache` is per request, so nothing
 * here is shared between viewers.
 */

const readSite = async (path: string) => {
  const { cookie, origins } = await captureApiRequest();
  const response = await reachApi(origins, path, {
    headers: cookie ? { cookie } : {},
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
};

const readOnce = cache((base: BlockRequest["base"], path: string) =>
  base === "v1" ? serverApi.get<unknown>(path) : readSite(path),
);

export function readBlockRequest(request: BlockRequest) {
  return readOnce(request.base, request.path);
}

export function readBlock<T extends BlockType>(
  block: BlockOf<T>,
  bundle: ProfileBundle,
) {
  return loadBlockData(block, bundle, readBlockRequest);
}

export function readElement<T extends CanvasElement["type"]>(
  element: Extract<CanvasElement, { type: T }>,
  bundle: ProfileBundle,
) {
  return loadElementData(element, bundle, readBlockRequest);
}

/**
 * The layout the profile is drawn with: the published one or the default,
 * as the API answers it (already validated there), with the layout media it
 * names resolved to URLs. It is read again here because a replica on an
 * older build may be answering, and a layout this build cannot read is
 * drawn as the default rather than not at all.
 */
export async function readProfileLayout(username: string): Promise<{
  layout: ProfileLayout;
  customized: boolean;
  media: LayoutMediaMap;
}> {
  const { data } = await settleServer(
    serverApi.get<{
      data: { layout: unknown; customized: boolean; media?: LayoutMediaMap };
    }>(`/profiles/${encodeURIComponent(username)}/layout`),
  );
  const layout = data ? readStoredLayout(data.data.layout) : null;
  return layout
    ? {
        layout,
        customized: data!.data.customized,
        media: data!.data.media ?? {},
      }
    : { layout: defaultLayout(), customized: false, media: {} };
}
