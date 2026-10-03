import "server-only";
import { cache } from "react";
import { serverApi, settleServer } from "@/server/api/api-server";
import type { ProfileResponse } from "@/features/profile/profile-types";

// Metadata and the page share one read within this request, never across viewers.
export const getPublicProfile = cache(async (username: string) => {
  const { data } = await settleServer(
    serverApi.get<ProfileResponse>(`/profiles/${encodeURIComponent(username)}`),
  );
  return data;
});
