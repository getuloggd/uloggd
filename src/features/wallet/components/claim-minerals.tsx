"use client";

import { api, settle } from "@/shared/api/api-client";

import { useEffect } from "react";
import {
  announceMinerals,
  type PaidMineral,
} from "@/features/wallet/mineral-check";

/**
 * Collects any draw still owed, on your own profile, and says nothing
 * unless one was.
 *
 * The database draws a mineral when an activity is written, so this almost
 * always answers with nothing. It stays as the quiet fallback for what that
 * left behind: a draw from before the database paid on its own, or the
 * rest of a gap too long for one write to settle (it pays at most fifty at
 * a time). Your own profile is the page where finding that out makes sense.
 *
 * What it paid is told by the shell's mineral notice (`mineral-notices.tsx`,
 * `announceMinerals`), in its corner on the toast layer, never a dialog, so
 * nothing has to be dismissed to keep reading. On a hard load the answer
 * can arrive before that notice listens, so the batch waits for it as well
 * as travelling on the event. It had a notice of its own until the levels
 * left (2026-10-21), the same news drawn twice.
 *
 * Safe to call whenever it mounts. The ledger has one row per draw with a
 * unique key, so a second call pays nothing and returns nothing. Renders
 * nothing, on the server too.
 */
export function ClaimMinerals() {
  useEffect(() => {
    let active = true;
    void settle(api.post<{ data: PaidMineral[] }>("/minerals")).then(
      ({ data }) => {
        if (active && data?.length) announceMinerals(data);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return null;
}
