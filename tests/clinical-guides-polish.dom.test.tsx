// @vitest-environment jsdom
import "./setup/jsdom.setup";

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PatientSafetyPlan } from "@/components/patient-safety-plan";
import { TcProvider } from "@/components/therapy-compass/bindings";
import type { Therapy } from "@/components/therapy-compass/data/types";
import { SheetsScreen } from "@/components/therapy-compass/screens/sheets-screen";
import { WA_CRISIS_CONTACTS } from "@/lib/crisis-contacts";

const navigation = vi.hoisted(() => ({ pathname: "/therapy-compass/reviewed-act/sheet", search: "" }));
const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => router,
}));

vi.mock("@/components/account-data-provider", () => ({
  useAccountData: () => ({ isAuthenticated: false, isSaved: () => false, setFavourite: vi.fn(async () => true) }),
}));

const announceMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/live-announcer", async () => {
  const actual = await vi.importActual<typeof import("@/components/ui/live-announcer")>(
    "@/components/ui/live-announcer",
  );
  return { ...actual, announce: announceMock };
});

const makeTherapy = vi.hoisted(
  () =>
    (slug: string, name: string): Therapy => ({
      slug,
      name,
      category: "Cognitive and behavioural",
      clinicalSummary: `${name} summary`,
      bestUsedFor: "Anxiety",
      indications: "Anxiety",
      contraindicationsOrCautions: "Check acuity before use.",
      deliverySteps: "1. Orient the patient\n2. Practise the skill",
      patientExplanation: "A structured skill for managing anxiety.",
      sourceNotes: null,
      targetSymptoms: "Anxiety",
      patientPopulation: "Adults",
      setting: "Outpatient",
      sessionLength: "50 minutes",
      timeRequired: "5 minutes",
      complexity: "Low",
      mechanism: "Cognitive restructuring",
      briefVersion: "1. Orient the patient\n2. Practise the skill",
      fifteenMinuteVersion: "1. Orient\n2. Practise\n3. Review",
      fullSessionVersion: null,
      homework: "Practise daily.",
      materials: null,
      commonPitfalls: null,
      alternatives: null,
      relatedTherapies: null,
      evidenceLevel: "High",
      evidenceNotes: null,
      limitations: null,
      references: null,
      reviewStatus: "reviewed",
      confidenceLevel: null,
      contentOrigin: null,
      patientSheetAvailable: true,
      briefInterventionAvailable: true,
      sourceCompleteness: null,
      indexCompleteness: null,
      reviewCompleteness: null,
      tags: ["Anxiety"],
      warnings: [],
      aliases: [],
      sources: [],
      patientSheetTemplates: [],
      clinicianScripts: [{ scriptType: "Opening", title: "Intro", body: "Let us try a brief exercise." }],
      reviewChecklist: null,
    }),
);

vi.mock("@/components/therapy-compass/data/use-therapy-data", () => ({
  useTherapyData: () => ({
    data: {
      therapies: [makeTherapy("reviewed-act", "Reviewed ACT")],
      pathways: [],
      reference: { categories: [], tags: [], measures: [] },
    },
    loading: false,
    error: null,
    retry: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  navigation.pathname = "/therapy-compass/reviewed-act/sheet";
  navigation.search = "";
  announceMock.mockClear();
});

function contactById(id: (typeof WA_CRISIS_CONTACTS)[number]["id"]) {
  const contact = WA_CRISIS_CONTACTS.find((candidate) => candidate.id === id);
  if (!contact) throw new Error(`missing crisis contact ${id}`);
  return contact;
}

describe("PatientSafetyPlan secondary crisis tel: links (GUIDE-018)", () => {
  it("wraps Lifeline, SCBS, 13YARN and regional WA crisis numbers in tel: links while preserving 000 and caveats", () => {
    navigation.pathname = "/safety-plan";
    const { container } = render(<PatientSafetyPlan />);
    const preview = container.querySelector("[data-safety-plan-copy]");
    expect(preview).not.toBeNull();

    const primary = preview!.querySelector<HTMLAnchorElement>("[data-safety-plan-call-000]");
    expect(primary).toHaveAttribute("href", "tel:000");

    for (const id of [
      "SYN-CRISIS-CONTACT-002",
      "SYN-CRISIS-CONTACT-003",
      "SYN-CRISIS-CONTACT-004",
      "SYN-CRISIS-CONTACT-005",
      "SYN-CRISIS-CONTACT-006",
      "SYN-CRISIS-CONTACT-007",
    ] as const) {
      const contact = contactById(id);
      const link = preview!.querySelector<HTMLAnchorElement>(`a[href="tel:${contact.telephoneUri}"]`);
      expect(link, `${contact.name} must render as a tel: link`).not.toBeNull();
      expect(link).toHaveTextContent(contact.telephoneDisplay);
      if (contact.caveat !== null) {
        expect(preview!.textContent).toContain(contact.caveat);
      }
    }
  });
});

describe("Therapy SheetsScreen polish (GUIDE-022)", () => {
  it("populates Support contacts from @/lib/crisis-contacts and labels every contentEditable textbox", () => {
    render(h(TcProvider, null, h(SheetsScreen)));

    const emergency = contactById("SYN-CRISIS-CONTACT-001");
    const lifeline = contactById("SYN-CRISIS-CONTACT-005");
    const yarn = contactById("SYN-CRISIS-CONTACT-007");
    const supportBody = screen.getByRole("textbox", { name: "Edit Support contacts details" });
    expect(supportBody).toHaveTextContent("Your clinician: ______________________ · Phone: ______________");
    expect(supportBody).toHaveTextContent(emergency.telephoneDisplay);
    expect(supportBody).toHaveTextContent(lifeline.telephoneDisplay);
    expect(supportBody).toHaveTextContent(yarn.telephoneDisplay);

    const editableNodes = document.querySelectorAll('[contenteditable="true"]');
    expect(editableNodes.length).toBeGreaterThanOrEqual(10);
    for (const node of editableNodes) {
      expect(node).toHaveAttribute("role", "textbox");
      expect(node.getAttribute("aria-label")?.trim().length).toBeGreaterThan(0);
    }

    for (const label of [
      "Edit sheet title",
      "Edit sheet subtitle",
      "Edit Your plan heading",
      "Edit plan step 1",
      "Edit plan step 2",
      "Edit Practice at home heading",
      "Edit Practice at home body",
      "Edit Support contacts heading",
      "Edit Support contacts details",
      "Edit Clinician footer",
      "Edit Service footer",
      "Edit Reviewed date footer",
    ]) {
      const textbox = screen.getByRole("textbox", { name: label });
      expect(textbox).toBeInTheDocument();
      expect(textbox).toHaveClass("motion-reduce:transition-none");
    }

    for (const label of ["Edit Practice at home heading", "Edit Practice at home body"]) {
      const textbox = screen.getByRole("textbox", { name: label });
      expect(textbox).toHaveClass(
        "hover:bg-[color:var(--tc-paper-background)]",
        "focus-visible:bg-[color:var(--tc-paper-background)]",
      );
    }
  });

  it("resets contentEditable wording to defaults and announces the reset", async () => {
    const user = userEvent.setup();
    render(h(TcProvider, null, h(SheetsScreen)));

    const title = screen.getByRole("textbox", { name: "Edit sheet title" });
    title.textContent = "Custom edited title";
    expect(title).toHaveTextContent("Custom edited title");

    await user.click(screen.getByRole("button", { name: "Reset wording" }));

    const resetTitle = screen.getByRole("textbox", { name: "Edit sheet title" });
    expect(resetTitle).not.toBe(title);
    expect(resetTitle).toHaveTextContent("Reviewed ACT");
    expect(announceMock).toHaveBeenCalledWith("Patient sheet wording reset.");
  });
});
