"use client";

import { focusRing } from "@/components/card-recipes";
import { spokenModeNumber } from "@/components/mode-kit/dates";
import { cn } from "@/components/ui-primitives";
import { WA_CRISIS_CONTACTS } from "@/lib/crisis-contacts";

// Numbers come from the one shared list, looked up by id, so they can never drift from it.
const STRIP_LINES = [
  { id: "SYN-CRISIS-CONTACT-001", label: "Emergency" },
  { id: "SYN-CRISIS-CONTACT-002", label: "MHERL Perth" },
  { id: "SYN-CRISIS-CONTACT-005", label: "Lifeline" },
].map(({ id, label }) => {
  const contact = WA_CRISIS_CONTACTS.find((candidate) => candidate.id === id);
  if (!contact) throw new Error(`missing crisis contact ${id}`);
  return { contact, label };
});

/**
 * 000, MHERL and Lifeline at the top of Services results, whatever was typed and whether or not
 * the list loaded. No word list catches every way of saying it, so these never depend on one
 * (owner choice 2, 22 Dec 2026; approved 23 Dec 2026).
 */
export function ServicesCrisisStrip() {
  return (
    <section
      aria-label="Crisis numbers"
      data-testid="services-crisis-strip"
      className="flex flex-wrap gap-px overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--border)]"
    >
      {STRIP_LINES.map(({ contact, label }) => (
        <a
          key={contact.id}
          href={`tel:${contact.telephoneUri}`}
          aria-label={`${label} ${contact.telephoneDisplay} — Call ${contact.name} (${spokenModeNumber(contact.telephoneDisplay)})`}
          className={cn(
            focusRing,
            "grid min-h-12 min-w-[7.25rem] flex-1 content-center justify-items-center bg-[color:var(--surface)] px-2 py-1.5 text-center hover:bg-[color:var(--surface-subtle)] focus-visible:relative focus-visible:z-10",
          )}
        >
          <span className="text-xs leading-4 text-[color:var(--text-muted)]">{label}</span>{" "}
          <span className="nums whitespace-nowrap text-sm font-semibold leading-5 text-[color:var(--text-heading)]">
            {contact.telephoneDisplay}
          </span>
        </a>
      ))}
    </section>
  );
}
