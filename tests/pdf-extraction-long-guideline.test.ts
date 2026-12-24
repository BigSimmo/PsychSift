/**
 * The page budget the app hands to the PDF readers must admit a long guideline, well past 100 pages.
 * The page-by-page reading itself is covered in worker/python/test_extract_pdf_assets_long_document.py.
 */
import { describe, expect, it } from "vitest";
import { PDF_EXTRACTION_BUDGET, PdfExtractionBudgetTracker } from "@/lib/extractors/pdf-extraction-budget";

describe("long guideline page budget", () => {
  it("accepts every page of a 600-page guideline", () => {
    const budget = new PdfExtractionBudgetTracker(PDF_EXTRACTION_BUDGET);

    expect(() => {
      for (let page = 1; page <= 600; page += 1) budget.addPage(`Synthetic guideline page ${page}.`);
    }).not.toThrow();
  });
});
