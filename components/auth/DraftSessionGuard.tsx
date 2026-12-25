"use client";

import { useLayoutEffect } from "react";
import { useSession } from "next-auth/react";
import { useDraftStore } from "@/lib/stores/draftStore";

/** Open only the unsaved edits that the active account wrote. */
export function DraftSessionGuard() {
  const { data: session, status } = useSession();
  const accountId = session?.user?.id ?? session?.user?.email ?? null;

  useLayoutEffect(() => {
    if (status !== "loading") useDraftStore.getState().setOwner(accountId);
  }, [accountId, status]);

  return null;
}
