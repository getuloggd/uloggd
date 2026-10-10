"use client";

import { api } from "@/shared/api/api-client";
import type { BlockRequest } from "@/features/profile/layout/block-data";

/**
 * The browser's half of `block-data.ts`, for the Studio's canvas: one of the
 * requests the public page makes, sent through `api.get`, which shares a read
 * already in flight. `site` routes are outside `/api/v1`.
 */
export async function readBlockRequestInBrowser(request: BlockRequest) {
  if (request.base === "v1") return api.get<unknown>(request.path);
  const response = await fetch(request.path);
  if (!response.ok)
    throw new Error(`${request.path} answered ${response.status}`);
  return response.json() as Promise<unknown>;
}
