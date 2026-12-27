import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { buildAnswerClipboardText } from "@/components/clinical-dashboard/answer-copy-payload";
import { StagedAnswerResultSurface } from "@/components/clinical-dashboard/answer-result-surface";
import { PriorAnswerTurnSurface } from "@/components/clinical-dashboard/answer-thread-turn";
import type { AnswerPayload } from "@/components/clinical-dashboard/search-utils";
import { GeneratedSummaryPanel } from "@/components/document-viewer/generated-summary-panel";
import { buildAnswerRenderModel } from "@/lib/answer-render-policy";
import type { ClientRagAnswerPayload, ClientSearchResult } from "@/lib/answer-client-payload";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const notice = "Some sources could not be searched, so this answer may be incomplete.";

// Synthetic source and answer.
const source: ClientSearchResult = {
  id: "chunk-1",
  document_id: "doc-1",
  title: "Synthetic observation guideline",
  file_name: "synthetic.pdf",
  page_number: 4,
  chunk_index: 0,
  section_heading: null,
  content: "Review observations every three months.",
  image_ids: [],
  similarity: 0.92,
};
const complete: ClientRagAnswerPayload = {
  answer: "Review observations every three months.",
  grounded: true,
  confidence: "high",
  citations: [
    {
      chunk_id: source.id,
      document_id: source.document_id,
      title: source.title,
      file_name: source.file_name,
      page_number: source.page_number,
      chunk_index: source.chunk_index,
    },
  ],
  sources: [source],
};
const partial: ClientRagAnswerPayload = { ...complete, retrievalIncomplete: true };
const couldNotCheck: ClientRagAnswerPayload = {
  answer: "This question could not be checked because the source search did not finish.",
  grounded: false,
  confidence: "unsupported",
  citations: [],
  sources: [],
  fallbackReasonCode: "retrieval_degraded",
  degradedMode: { active: true, reason: null },
  retrievalIncomplete: true,
};

function renderAnswer(answer: ClientRagAnswerPayload) {
  render(
    <StagedAnswerResultSurface
      answer={answer}
      query="How often are observations reviewed?"
      bestSource={null}
      renderModel={buildAnswerRenderModel(answer, { sources: answer.sources })}
      weakEvidence={false}
      sources={answer.sources}
      demoMode={false}
      safetyFindings={[]}
      copiedAnswer={false}
      pendingFeedback={null}
      onCopyAnswer={vi.fn()}
      onSubmitFeedback={vi.fn()}
    />,
  );
}

function renderPriorTurn(answer: ClientRagAnswerPayload, collapsed: boolean) {
  render(
    <PriorAnswerTurnSurface
      turn={{ id: "turn-1", query: "Earlier question", answer: answer as AnswerPayload, sources: answer.sources }}
      copied={false}
      collapsed={collapsed}
      onToggleCollapsed={vi.fn()}
      onCopy={vi.fn()}
    />,
  );
}

function renderDocumentAnswer(answer: ClientRagAnswerPayload) {
  render(
    <GeneratedSummaryPanel
      loadingSummary={false}
      summary={answer as AnswerPayload}
      summaryError={null}
      summaryProgressStartedAt={null}
      summaryProgressEvents={[]}
      stopSummary={() => undefined}
      generatedSummaryRef={createRef<HTMLElement>()}
      generatedAnswerIsSummary={false}
      generatedSummaryText={answer.answer}
    />,
  );
}

const surfaces: Array<[string, (answer: ClientRagAnswerPayload) => void]> = [
  ["the current answer", renderAnswer],
  ["an earlier answer, open", (answer) => renderPriorTurn(answer, false)],
  ["an earlier answer, collapsed", (answer) => renderPriorTurn(answer, true)],
  ["an answer about one document", renderDocumentAnswer],
];

describe("incomplete search notice", () => {
  it.each(surfaces)("is shown on %s, and only once", (_label, renderSurface) => {
    renderSurface(partial);
    const shown = screen.getAllByTestId("answer-retrieval-incomplete");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveTextContent(notice);
    expect(shown[0]).toHaveAttribute("role", "note");
  });

  it.each(surfaces)("is absent from %s when every search worked", (_label, renderSurface) => {
    renderSurface(complete);
    expect(screen.queryByTestId("answer-retrieval-incomplete")).not.toBeInTheDocument();
  });

  it("does not say the library lacks an answer it never finished looking for", () => {
    renderAnswer(couldNotCheck);
    expect(screen.getByTestId("answer-retrieval-incomplete")).toHaveTextContent(notice);
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/don.t cover|matched this question|was found/i);
  });

  it("goes with a copied answer, at the head where a trimmed paste keeps it", () => {
    const copy = (answer: ClientRagAnswerPayload) =>
      buildAnswerClipboardText({ answer, sources: answer.sources, renderCopyText: answer.answer });
    expect(copy(partial).startsWith(`Caveat: ${notice}`)).toBe(true);
    expect(copy(complete)).not.toContain(notice);
  });
});
