"use client";

import { useSyncExternalStore } from "react";

import { useRosterSignedOutSample } from "@/components/roster/roster-sample-context";
import { useAuthSession } from "@/lib/supabase/client";
import { hasSupabaseAuthSession } from "@/lib/supabase/session-hint";

/**
 * Whether a Roster read should be sent:
 * - `wait`: not known yet (the server's copy of the page, its first render in the browser, or sign-in still
 *   settling), so draw loading.
 * - `read`: send it.
 * - `skip`: nobody is signed in, so the server would only answer 401. Draw signed out without asking.
 */
export type GuestRosterRead = "wait" | "read" | "skip";

const subscribeNever = () => () => undefined;
const unknownOnServer = () => null;

/** The session when an `AuthProvider` is mounted; null in a bare render (unit tests). */
function useAuthStatusIfAvailable(): string | null {
  try {
    return useAuthSession().status;
  } catch (error) {
    if (error instanceof Error && error.message === "useAuthSession must be used within AuthProvider.") return null;
    throw error;
  }
}

/**
 * Saves a signed-out visitor reads that can only fail. Never skips inside the
 * sample gate, which answers the same reads from example data
 * (docs/decisions/2026-10-27-signed-out-examples-on-every-work-page.md), nor in
 * demo mode or a build with no accounts, where the server answers without one.
 * `enabled` false always reads.
 */
export function useGuestRosterRead(enabled = true): GuestRosterRead {
  const insideSample = useRosterSignedOutSample();
  const status = useAuthStatusIfAvailable();
  // Null on the server and while hydrating, so both draw the same thing; the browser's answer follows at once.
  const hasSession = useSyncExternalStore<boolean | null>(subscribeNever, hasSupabaseAuthSession, unknownOnServer);
  if (!enabled || insideSample) return "read";
  if (hasSession === null) return "wait";
  const answersWithoutSession =
    status === "unconfigured" ||
    process.env.NEXT_PUBLIC_DEMO_MODE === "true" ||
    (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_LOCAL_NO_AUTH === "true");
  if (hasSession || answersWithoutSession) return "read";
  // The example takes over once sign-in settles, so a sign-in card here would only flash.
  return status === "loading" ? "wait" : "skip";
}
