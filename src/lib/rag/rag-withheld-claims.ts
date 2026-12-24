import type { SupportedClaim } from "@/lib/types";

/**
 * Lets the answer test see the sentences the claim check removed.
 *
 * Removed text is never attached to the answer, cached, logged or sent to a client, so a release
 * test that found a shortened answer could not say what had gone. Only an evaluation script opens a
 * capture; with none open this is a no-op, which is always the case in the running app.
 */
export type WithheldClaim = Pick<SupportedClaim, "text" | "riskClass" | "supportStatus">;

let openCapture: Map<string, WithheldClaim> | null = null;

/** Runs `work` and passes back what the claim check removed meanwhile. Captures must not overlap. */
export async function captureWithheldClaims<T>(
  work: () => Promise<T>,
): Promise<{ result: T; withheldClaims: WithheldClaim[] }> {
  if (openCapture) throw new Error("A withheld-claim capture is already open.");
  const capture = new Map<string, WithheldClaim>();
  openCapture = capture;
  try {
    const result = await work();
    return { result, withheldClaims: [...capture.values()] };
  } finally {
    openCapture = null;
  }
}

export function reportWithheldClaims(claims: SupportedClaim[]) {
  if (!openCapture) return;
  for (const { text, riskClass, supportStatus } of claims) {
    openCapture.set(text, { text, riskClass, supportStatus });
  }
}
