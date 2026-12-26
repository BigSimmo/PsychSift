import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import FirstNationsError from "@/app/(search-app)/first-nations/error";

describe("FirstNationsError", () => {
  it("calls Next.js reset() when Try again is clicked and keeps crisis lines visible", () => {
    const reset = vi.fn();
    render(<FirstNationsError error={new Error("boom")} reset={reset} />);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("navigation", { name: "Crisis numbers" })).toBeInTheDocument();
  });
});
