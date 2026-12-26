/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/tools",
  useSearchParams: () => new URLSearchParams(),
}));

import CalculatorsErrorBoundary from "@/app/(search-app)/calculators/error";
import { CompareCatalogPicker } from "@/components/compare/compare-catalog-picker";
import { DsmCriteriaDisclosure } from "@/components/dsm/dsm-criteria-disclosure";
import { CopyAfterReviewButton } from "@/components/differentials/differential-presentation-actions";
import { ResetButton } from "@/components/calculators/calculator-ui";
import { FormulationBuilderPage } from "@/components/formulation/formulation-builder-page";
import { SpecifierBuilderPage } from "@/components/specifiers/specifier-builder-page";
import { builderCatalogGroups, catalogDiagnosisId } from "@/lib/specifier-builder-diagnoses";

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalExecCommand = document.execCommand;

afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  document.execCommand = originalExecCommand;
});

describe("clinical-tools UX audit fixes", () => {
  it("TOOLS-002: DsmCriteriaDisclosure toggles long criteria via keyboard/touch button without title tooltip", () => {
    const longText = "A".repeat(220);
    render(<DsmCriteriaDisclosure value={longText} />);

    const paragraph = screen.getByText(longText);
    expect(paragraph.getAttribute("title")).toBeNull();
    expect(paragraph.className).toContain("line-clamp-4");

    const toggle = screen.getByRole("button", { name: "Show full text" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
    expect(paragraph.className).not.toContain("line-clamp-4");
  });

  it("TOOLS-004 & TOOLS-010: ResetButton uses aria-disabled when empty and confirms before clearing", () => {
    const onReset = vi.fn();
    const { rerender } = render(<ResetButton onReset={onReset} disabled />);

    const disabledBtn = screen.getByRole("button", { name: "Clear" });
    expect(disabledBtn).toHaveAttribute("aria-disabled", "true");
    expect(disabledBtn).not.toBeDisabled();
    expect(disabledBtn.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(disabledBtn);
    expect(onReset).not.toHaveBeenCalled();

    rerender(<ResetButton onReset={onReset} disabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("Clear answers?")).toBeInTheDocument();
    expect(onReset).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Clear answers" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("TOOLS-004: FormulationBuilderPage Continue uses aria-disabled + reason when no mechanism is selected", () => {
    render(<FormulationBuilderPage />);

    const continueBtn = screen.getByRole("button", { name: /Continue to framework/i });
    expect(continueBtn).toHaveAttribute("aria-disabled", "true");
    expect(continueBtn).not.toBeDisabled();
    const describedBy = continueBtn.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toContain("Select at least one mechanism");
  });

  it("TOOLS-007: CopyAfterReviewButton surfaces visible failure message when clipboard rejects", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    document.execCommand = vi.fn(() => false);

    render(<CopyAfterReviewButton text="Sample summary" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy after review" }));
    });

    expect(screen.getByRole("button", { name: "Not copied" })).toBeInTheDocument();
    expect(screen.getByRole("status").textContent).toContain("Couldn't copy");
  });

  it("TOOLS-010: SpecifierBuilderPage resetBuilder clears relaxed groups after confirmation", async () => {
    const user = userEvent.setup();
    render(<SpecifierBuilderPage />);

    const asdId = catalogDiagnosisId("ndv", "Autism Spectrum Disorder");
    await user.selectOptions(screen.getByRole("combobox", { name: "Diagnostic phrase" }), asdId);
    const group = builderCatalogGroups(asdId).find((candidate) => candidate.selection === "single")!;
    await user.click(screen.getByRole("button", { name: new RegExp(`Step \\d+ of \\d+: ${group.label}`) }));
    await user.click(screen.getByTestId("specifier-builder-relax-group"));
    expect(screen.queryByTestId("specifier-builder-relax-group")).toBeNull();

    // Open review step and Start over -> confirm
    await user.click(screen.getByRole("button", { name: /Review wording/i }));
    await user.click(screen.getByRole("button", { name: /Start over/i }));
    await user.click(screen.getByTestId("confirm-dialog-confirm"));

    // Re-select ASD and verify single-select group is locked again
    await user.selectOptions(screen.getByRole("combobox", { name: "Diagnostic phrase" }), asdId);
    await user.click(screen.getByRole("button", { name: new RegExp(`Step \\d+ of \\d+: ${group.label}`) }));
    expect(screen.getByTestId("specifier-builder-relax-group")).toBeInTheDocument();
  });

  it("TOOLS-011 & TOOLS-004: CompareCatalogPicker shows cap hint and uses aria-disabled on duplicates", () => {
    const items = Array.from({ length: 15 }, (_, index) => ({
      id: `item-${index + 1}`,
      title: `Item ${index + 1}`,
      snippet: `Snippet ${index + 1}`,
    }));
    const onChoose = vi.fn();
    render(
      <CompareCatalogPicker
        items={items}
        query=""
        onQueryChange={vi.fn()}
        selectedIds={["item-1", null]}
        maxCount={2}
        activeSlot={1}
        onChoose={onChoose}
        searchPlaceholder="Search items"
      />,
    );

    expect(screen.getByTestId("compare-catalog-picker-cap-hint")).toHaveTextContent(
      "Showing 12 of 15 — type to narrow.",
    );

    const dupOption = screen.getByRole("option", { name: /Item 1\b/i });
    expect(dupOption).toHaveAttribute("aria-disabled", "true");
    expect(dupOption).not.toBeDisabled();
    fireEvent.click(dupOption);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("TOOLS-015: calculators error boundary accepts Next.js { error, reset }", () => {
    const reset = vi.fn();
    render(<CalculatorsErrorBoundary error={new Error("boom")} reset={reset} />);
    expect(screen.getByText("Failed to load calculators")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
