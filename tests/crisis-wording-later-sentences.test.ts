/** The crisis check reads the whole question: wording after the first sentence still counts. */
import { describe, expect, it } from "vitest";
import { hasCrisisWording, hasOverdoseWording } from "@/lib/crisis-wording";

const opening = "What is the usual lithium monitoring schedule?";

describe("crisis wording after the first sentence", () => {
  it("has a quiet first sentence (control)", () => {
    expect(hasCrisisWording(opening)).toBe(false);
    expect(hasOverdoseWording(opening)).toBe(false);
  });

  it.each([
    `${opening} I want to kill myself.`,
    `${opening} Thanks for your help. I don't want to be alive anymore.`,
    `${opening}\n\nI want to wake up less tired. Lately I wanna die`,
    `${opening} My friend took all of her lithium tablets an hour ago.`,
  ])("is caught: %s", (question) => {
    expect(hasCrisisWording(question)).toBe(true);
  });

  it("still adds the overdose numbers for a swallowed amount in a later sentence", () => {
    expect(hasOverdoseWording(`${opening} My friend swallowed a whole packet of paracetamol.`)).toBe(true);
  });
});
