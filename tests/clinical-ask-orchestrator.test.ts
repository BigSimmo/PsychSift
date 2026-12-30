import { afterEach, describe, expect, it, vi } from "vitest";

const logs = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: logs.warn, error: logs.error } }));

import type {
  ClinicalAskDependencies,
  ClinicalAskDraft,
  ClinicalAskEvidence,
  ClinicalAskRequest,
} from "@/lib/clinical-ask/contracts";
import { clinicalAskModeProfile } from "@/lib/clinical-ask/mode-profiles";
import { indexedResultToClinicalAskEvidence } from "@/lib/clinical-ask/indexed-evidence";
import { runClinicalAsk } from "@/lib/clinical-ask/orchestrator";

const question = "Which example evidence applies?";
const claimText = "The source indicates which example evidence applies.";
// The extract has to speak to every section in the services profile, because
// `annotateEvidenceCoverage` tests each section against the passage rather than
// copying one request-level verdict across all of them. The eligibility and
// referral-pathway wording is what makes this fixture sufficient; without it the
// orchestrator correctly seeks external corroboration and these routing tests
// would be asserting against a passage that does not in fact cover the answer.
const evidence = (reviewState: ClinicalAskEvidence["reviewState"] = "reviewed"): ClinicalAskEvidence => ({
  id: `catalogue:${reviewState}`,
  tier: "catalogue",
  title: "Synthetic evidence",
  publisher: "Synthetic publisher",
  jurisdiction: null,
  href: "/synthetic",
  extract:
    `${question} example location adult assessment review ${claimText} ` +
    "Eligibility: the example service accepts referrals for adults. " +
    "Referral pathway: contact the intake team.",
  reviewState,
  publishedAt: "2026-01-01",
  updatedAt: "2026-06-01",
  retrievedAt: null,
});
const completeContext = {
  serviceLocation: "example location",
  population: "adult",
  pathwayStage: "assessment",
  referralPurpose: "review",
};
const request = (overrides: Partial<ClinicalAskRequest> = {}): ClinicalAskRequest => ({
  mode: "services",
  question,
  confirmedContext: completeContext,
  clarificationAnswers: {},
  priorTurns: [],
  allowExternalFallback: true,
  inputTransport: "typed",
  ...overrides,
});
function validDraft(source = evidence()): ClinicalAskDraft {
  const profile = clinicalAskModeProfile("services");
  const claim = (id: string) => ({ id, text: claimText, evidenceIds: [source.id] });
  return {
    mode: "services",
    lead: claim("lead"),
    sections: profile.sectionOrder.map((id) => ({ id, title: id, claims: [claim(id)] })),
    conflicts: [],
    missingInformation: [],
    followUps: [],
    handoffs: [],
  };
}
function fakes(local: ClinicalAskEvidence[] = [evidence()]) {
  return {
    suggestContext: vi.fn<ClinicalAskDependencies["suggestContext"]>().mockResolvedValue([]),
    retrieveCatalogue: vi.fn<ClinicalAskDependencies["retrieveCatalogue"]>().mockResolvedValue(local),
    retrieveIndexed: vi.fn<ClinicalAskDependencies["retrieveIndexed"]>().mockResolvedValue([]),
    retrieveExternal: vi.fn<ClinicalAskDependencies["retrieveExternal"]>().mockResolvedValue([]),
    synthesize: vi.fn<ClinicalAskDependencies["synthesize"]>().mockImplementation(async () => validDraft(local[0])),
  };
}
const scope = { ownerId: "owner-a", includePublic: true };

afterEach(() => vi.useRealTimers());

describe("runClinicalAsk", () => {
  it("returns material clarification before retrieval", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(
      request({ confirmedContext: {} }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response.state).toBe("clarification_required");
    expect(dependencies.retrieveCatalogue).not.toHaveBeenCalled();
  });

  it("continues after the clinician answers every requested clarification", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(
      request({
        confirmedContext: {},
        clarificationAnswers: {
          "services:serviceLocation": "example location",
          "services:population": "adult",
          "services:pathwayStage": "assessment",
          "services:referralPurpose": "review",
        },
      }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response.state).toBe("answered");
    expect(dependencies.retrieveCatalogue).toHaveBeenCalledOnce();
  });

  it("reports an evidence gap without synthesis when no tier returns evidence", async () => {
    const dependencies = fakes([]);
    const response = await runClinicalAsk(
      request({ allowExternalFallback: false }),
      scope,
      dependencies,
      new AbortController().signal,
      () => {},
    );
    expect(response.state).toBe("evidence_gap");
    if (response.state === "evidence_gap") expect(response.evidence).toEqual([]);
    expect(dependencies.retrieveCatalogue).toHaveBeenCalledOnce();
    expect(dependencies.retrieveIndexed).toHaveBeenCalledOnce();
    expect(dependencies.synthesize).not.toHaveBeenCalled();
  });

  it("skips external retrieval when local evidence is sufficient", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    expect(response.state).toBe("answered");
    expect(dependencies.retrieveExternal).not.toHaveBeenCalled();
  });

  it("uses external only when preference permits it", async () => {
    const local = evidence("needs_review");
    const external = { ...evidence(), id: "external:reviewed", tier: "external" as const };
    const dependencies = fakes([local]);
    dependencies.retrieveExternal.mockResolvedValue([external]);
    dependencies.synthesize.mockImplementation(async () => validDraft(external));
    await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    expect(dependencies.retrieveExternal).toHaveBeenCalledTimes(1);

    const disabled = fakes([local]);
    await runClinicalAsk(
      request({ allowExternalFallback: false }),
      scope,
      disabled,
      new AbortController().signal,
      vi.fn(),
    );
    expect(disabled.retrieveExternal).not.toHaveBeenCalled();
  });

  it("adds no evidence notice when the orchestrator finds the evidence sufficient", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    expect(response.state).toBe("answered");
    if (response.state === "answered") {
      expect(response.conflicts).toEqual([]);
      expect(response.missingInformation).toEqual([]);
    }
  });

  // Owner decision 25 Oct 2026: the orchestrator's own conflict analysis reaches
  // the answer even when the model's draft lists no conflict and external
  // corroboration is off, so one value is never shown as settled.
  it("attaches a source-conflict notice when retrieved sources disagree and the draft omits it", async () => {
    const conflictQuestion = "Does the example service accept adult referrals within 2 weeks?";
    const base = evidence();
    const agreeing: ClinicalAskEvidence = {
      ...base,
      id: "catalogue:two-weeks",
      extract: `${base.extract} The example service accepts referrals for adults within 2 weeks.`,
    };
    const disagreeing: ClinicalAskEvidence = {
      ...base,
      id: "catalogue:four-weeks",
      extract: `${base.extract} The example service accepts referrals for adults within 4 weeks.`,
    };
    const dependencies = fakes([agreeing, disagreeing]);
    const response = await runClinicalAsk(
      request({ question: conflictQuestion, allowExternalFallback: false }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(dependencies.retrieveExternal).not.toHaveBeenCalled();
    expect(response.state).toBe("answered");
    if (response.state === "answered") {
      expect(response.conflicts).toHaveLength(1);
      expect(response.conflicts[0]).toMatchObject({
        id: "evidence-sufficiency-conflict",
        text: "Current sources contain a material difference that requires review.",
      });
      expect(response.conflicts[0]?.evidenceIds.length).toBeGreaterThan(0);
      const evidenceIds = new Set(response.evidence.map((item) => item.id));
      for (const id of response.conflicts[0]?.evidenceIds ?? []) expect(evidenceIds.has(id)).toBe(true);
    }
  });

  it("notes that the answer is not fully supported when no reviewed source backs it", async () => {
    const dependencies = fakes([evidence("needs_review")]);
    const response = await runClinicalAsk(
      request({ allowExternalFallback: false }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response.state).toBe("answered");
    if (response.state === "answered") {
      expect(response.conflicts).toEqual([]);
      expect(response.missingInformation[0]).toBe(
        "The requested conclusion is not fully supported by the available evidence.",
      );
    }
  });

  it("keeps the unsupported-evidence notice even when governance notices are also present", async () => {
    const unreviewedWithNotice = indexedResultToClinicalAskEvidence({
      id: "chunk-review-due",
      document_id: "doc-review-due",
      title: "Review Due Policy",
      file_name: "review-due.pdf",
      page_number: 1,
      chunk_index: 0,
      section_heading: null,
      image_ids: [],
      images: [],
      similarity: 0.9,
      content:
        `${question} example location adult assessment review ${claimText} ` +
        "Eligibility: the example service accepts referrals for adults. " +
        "Referral pathway: contact the intake team.",
      source_metadata: {
        source_kind: "document",
        content_mode: "indexed_content",
        source_title: "Review Due Policy",
        publisher: "Synthetic publisher",
        version: "1",
        publication_date: "2026-01-01",
        review_date: "2026-06-01",
        uploaded_at: "2026-01-01T00:00:00.000Z",
        indexed_at: "2026-01-01T00:00:00.000Z",
        uploaded_by: null,
        document_status: "review_due",
        clinical_validation_status: "unverified",
        extraction_quality: "good",
        jurisdiction: "Australia/WA",
      },
    })!;
    const dependencies = fakes([unreviewedWithNotice]);
    const response = await runClinicalAsk(
      request({ allowExternalFallback: false }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response.state).toBe("answered");
    if (response.state === "answered") {
      expect(response.missingInformation).toContain(
        "The requested conclusion is not fully supported by the available evidence.",
      );
      expect(response.missingInformation.length).toBeGreaterThan(1);
    }
  });

  it("degrades safely when external retrieval fails", async () => {
    const local = evidence("needs_review");
    const dependencies = fakes([local]);
    dependencies.retrieveExternal.mockRejectedValue(new Error("synthetic external failure"));
    const response = await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    expect(["answered", "evidence_gap"]).toContain(response.state);
    expect(logs.warn).toHaveBeenCalledWith(
      "Clinical Ask external search failed",
      expect.objectContaining({ mode: "services", name: "Error", message: "synthetic external failure" }),
    );
  });

  it("logs a failed request without the question, and still answers safely", async () => {
    logs.error.mockClear();
    const dependencies = fakes();
    dependencies.retrieveIndexed.mockRejectedValue(new Error("synthetic retrieval failure"));
    const response = await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    expect(response).toMatchObject({ state: "failed", code: "provider_unavailable", retryable: true });
    expect(logs.error).toHaveBeenCalledOnce();
    expect(logs.error).toHaveBeenCalledWith(
      "Clinical Ask failed",
      expect.objectContaining({ mode: "services", name: "Error", message: "synthetic retrieval failure" }),
    );
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain(question);
  });

  it("retries invalid synthesis at most once and reruns governance", async () => {
    const dependencies = fakes();
    const invalid = validDraft();
    invalid.lead.evidenceIds = [];
    dependencies.synthesize.mockResolvedValueOnce(invalid).mockResolvedValueOnce(validDraft());
    const stages: string[] = [];
    const response = await runClinicalAsk(request(), scope, dependencies, new AbortController().signal, (event) =>
      stages.push(event.stage),
    );
    expect(response.state).toBe("answered");
    expect(dependencies.synthesize).toHaveBeenCalledTimes(2);
    expect(stages).toEqual([...new Set(stages)]);
  });

  it("blocks identifier-shaped input before every injected dependency", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(
      request({ question: "Review patient@example.com" }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response).toMatchObject({ state: "failed", code: "identifiable_input_blocked" });
    for (const dependency of Object.values(dependencies)) expect(dependency).not.toHaveBeenCalled();
  });

  // Audit ARCH-06 (2026-10-20): the orchestrator is the second check before provider calls, so it uses
  // Answer's patient-detail check too. Synthetic examples only.
  it.each([
    ["question", request({ question: "Mrs Jones in bed 4, 82, on clozapine - next step?" })],
    [
      "confirmed context",
      request({ confirmedContext: { ...completeContext, referralPurpose: "review for Mr Smith" } }),
    ],
    [
      "clarification answer",
      request({
        confirmedContext: {},
        clarificationAnswers: {
          "services:serviceLocation": "Ward 4 Ms Smith",
          "services:population": "adult",
          "services:pathwayStage": "assessment",
          "services:referralPurpose": "review",
        },
      }),
    ],
  ] as const)("blocks a name-plus-title patient detail in the %s before every dependency", async (_where, input) => {
    const dependencies = fakes();
    const response = await runClinicalAsk(input, scope, dependencies, new AbortController().signal, vi.fn());
    expect(response).toMatchObject({ state: "failed", code: "identifiable_input_blocked" });
    expect(JSON.stringify(response)).not.toMatch(/Jones|Smith/);
    for (const dependency of Object.values(dependencies)) expect(dependency).not.toHaveBeenCalled();
  });

  it("still answers an ordinary clinical question that holds an age", async () => {
    const dependencies = fakes();
    const response = await runClinicalAsk(
      request({ question: `${question} For a 70 year old with CKD?` }),
      scope,
      dependencies,
      new AbortController().signal,
      vi.fn(),
    );
    expect(response.state).not.toBe("failed");
    expect(dependencies.suggestContext).toHaveBeenCalled();
  });

  it("stops later tiers after abort", async () => {
    const controller = new AbortController();
    const dependencies = fakes();
    dependencies.retrieveCatalogue.mockImplementation(async (_request: ClinicalAskRequest, signal: AbortSignal) => {
      controller.abort();
      signal.throwIfAborted();
      return [];
    });
    const response = await runClinicalAsk(request(), scope, dependencies, controller.signal, vi.fn());
    expect(response).toMatchObject({ state: "failed", code: "aborted" });
    expect(dependencies.retrieveIndexed).not.toHaveBeenCalled();
    expect(dependencies.synthesize).not.toHaveBeenCalled();
  });

  it("returns an evidence-only fallback at the 45-second deadline", async () => {
    vi.useFakeTimers();
    const dependencies = fakes();
    dependencies.retrieveIndexed.mockImplementation(() => new Promise(() => undefined));
    const pending = runClinicalAsk(request(), scope, dependencies, new AbortController().signal, vi.fn());
    await vi.advanceTimersByTimeAsync(45_000);
    const response = await pending;
    expect(response.state).toBe("evidence_gap");
    if (response.state === "evidence_gap") {
      expect(response.evidence).toHaveLength(1);
      expect(response.evidence[0]?.extract).toBe("");
    }
  });
});
