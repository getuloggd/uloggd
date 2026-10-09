import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { serverApi, settleServer } from "@/server/api/api-server";
import type { DeveloperAppDetail } from "@/features/developers/app-types";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * One of the signed-in account's apps, with its keys, for the portal's app
 * pages. Read once per request (the layout and the page both ask); not the
 * account's, or not an id at all, is a 404, never a hint that it exists.
 */
export const readPortalApp = cache(async (id: string) => {
  if (!UUID.test(id)) notFound();
  const { data } = await settleServer(
    serverApi.get<{ data: DeveloperAppDetail }>(`/account/apps/${id}`),
  );
  if (!data) notFound();
  return data.data;
});
