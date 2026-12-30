# Decisions

_Updated 2026-12-05 — generated list of every entry; Knowledge owns._

This folder is the one place to look for what the owner has decided. Each decision gets one short
file that says what was decided, when, and exactly where the repository records it.

**This is an index, not a new home for the text.** Every entry points at its source and quotes a
phrase to find it by; the source stays where it is and stays the authority. That is deliberate:
several `AGENTS.md` sections are read word for word by gates, the issue ledger's rows may only
change through its own reconcile step, and code comments sit beside the code they govern. Moving
any of that text here would break a check or separate a rule from what it controls. So every
entry ends with the same sentence: _If this summary and the source ever differ, the source wins._

## What is in here

- **Index entries**, one per decision, named `YYYY-MM-DD-<slug>.md`. The date comes first so the
  folder lists in time order, and there are no sequence numbers, so two pull requests adding
  decisions at the same time never collide.
- **Full decision records** that carry their own analysis, kept under their own names, such as
  [`ccz4hb-review-coverage.md`](ccz4hb-review-coverage.md). An index entry points at the rule
  such a record produced; the record keeps the reasoning.

Decisions are indexed once they are written down in this repository, or when the owner gives them in
chat (see "A decision given in chat" below). The written sources are the rules layer, the docs, the
issue ledger and its inbox, and code comments. Three kinds are left out on purpose:

- one-off approvals of a single action, such as one provider run or one migration apply (the older
  ones are in [`../archive/operator-decisions-2026-07-04.md`](../archive/operator-decisions-2026-07-04.md)
  and [`../archive/operator-decisions-2026-07-06.md`](../archive/operator-decisions-2026-07-06.md));
- questions still waiting for a decision, which live in [`../outstanding-issues.md`](../outstanding-issues.md)
  until the owner answers;
- Ward Flow and Caring Contacts, which were retired and removed from the project (see
  [`2026-09-26-remove-ward-flow-and-caring-contacts.md`](2026-09-26-remove-ward-flow-and-caring-contacts.md)).

Related records that are not owner rulings: architecture decision records in [`../adr/`](../adr/),
and the design-engineering log in [`../redesign/03-decision-log.md`](../redesign/03-decision-log.md).

## The entry format

```markdown
# Decision: <what was decided, as a short title>

- **Status:** decided YYYY-MM-DD
- **Source:** `<repository-relative path>`, find "<a short phrase copied exactly from the source>"

<The decision in one or two plain sentences.>

If this summary and the source ever differ, the source wins.
```

- **Date.** The date the decision was made. When the source gives none, use the date it was first
  written into the repository and add `(the source gives no date; this is when it was first recorded)`
  after the date. The date in the file name and the Status line must match.
- **Source.** A path from the repository root, and a phrase copied from that file. Pick a phrase
  that sits on one line of the source, with no double quotes or backticks in it. A pending issue
  inbox request may be cited by its pending path; it is found automatically once reconciled into
  `applied/`.
- **Summary.** Plain words, for a reader who has not seen the source. Say "the owner", as the rest of
  the repository does. Leave out anything the source does not support.
- **A decision given in chat.** When the owner decided in a conversation and no repository file
  records it yet, write `- **Source:** the owner, in chat` instead of a path and phrase. The entry
  is then the only record, so keep the summary to what the owner actually said. Point it at the real
  source in the pull request that does the work.
- **Retires** (optional). When the decision drops or reverses a rule, add
  ``- **Retires:** `<rule id>` `` naming its entry in
  [`../organisation/retired-rules.json`](../organisation/retired-rules.json), and give that rule a
  `decision` field pointing back at this entry.

## Adding or changing a decision

The whole procedure, including finding and fixing every other file that still states the old rule,
is in [When the owner makes a decision](../agents/native-startup/recording-decisions.md). In short:

1. Record the decision where it belongs first: the rule, doc, ledger row or code it governs.
2. Fix or link every other live copy of the old wording, and add a retired rule when one is dropped.
3. Add one file here in the format above, named for the decision's date and a short slug.
4. Run `npm run check:decisions` and `npm run check:instructions`. The first prints `0 errors` when
   every entry is well formed and its links resolve, warns when a source has moved or its phrase is
   no longer found, and lists the entries still cited from chat.
5. When a decision is replaced, add a new entry for the new decision, and append
   `; superseded by <new file name>` to the old entry's Status line. Do not delete the old entry.

## What the check does and does not do

`node scripts/organisation/decisions.mjs` (tested by `tests/organisation-decisions.test.ts`) fails
only when an entry is malformed (a bad file name, a missing field, or a date that disagrees with
its name) or a link is broken (a `superseded by` file, a `Retires` id, or a retired rule's
`decision` that does not exist). A source that has moved, or a phrase that is no longer found, is a **warning**, never a
failure, because the sources are ordinary documents other work edits and moves. Fix a warning by
re-reading the source and updating the entry.

It never checks that a summary is right. A passing check means each entry is well formed and, where
there are no warnings, that its phrase can still be found. It is not a review of the decision.

## All entries (generated)

<!-- BEGIN:generated-decision-entries -->

_Generated by `npm run docs:update`: 283 entries, newest first. Do not edit between the markers._

- [Decision: restoring automated review coverage (#CCZ4HB)](ccz4hb-review-coverage.md)
- [Decision: RAG evals, PR policy, CI scope, and workflow hardening approved](2026-12-28-rag-evals-and-ci-scope-approved.md)
- [Decision: PsychSift PR #4071 safety, PHI, governance, and UI fixes and hazard reseal approved](2026-12-28-psychsift-4071-hazard-reseal.md)
- [Decision: PsychSift PR #4068 verification, synthesis, Option A synopsis, and hazard reseal approved](2026-12-28-psychsift-4068-hazard-reseal.md)
- [Decision: Two interaction alerts narrowed to what their source says](2026-12-27-two-interaction-mappings-signed-off.md)
- [Decision: Use the stricter sign-off tools](2026-12-24-stricter-sign-off-tools.md)
- [Decision: Six clearer medicine wordings](2026-12-24-six-medicine-wordings-approved.md)
- [Decision: Crisis wording for means in hand, and a crisis card that stays on the Answer page](2026-12-24-services-crisis-means-in-hand-approved.md)
- [Decision: Renew the 30 worker-image scan exemptions to 1 February 2027](2026-12-24-renew-worker-image-scan-exemptions.md)
- [Decision: Remove the My Day block from the home screen](2026-12-24-remove-my-day-block-from-home.md)
- [Decision: A public release needs an outside privacy review](2026-12-24-public-release-needs-outside-privacy-review.md)
- [Decision: Say when part of a search failed](2026-12-24-partial-search-warning-approved.md)
- [Decision: Medicine page wording, 18 rows and four lorazepam changes](2026-12-24-medicine-page-approved.md)
- [Decision: Lorazepam, WA prescribing code, On Call and Perth date changes](2026-12-24-medicine-on-call-and-perth-date-changes-approved.md)
- [Decision: Clearer lorazepam injection volume wording](2026-12-24-lorazepam-injection-volume-wording-approved.md)
- [Decision: Refuse half answers and altered instructions](2026-12-24-half-and-altered-instruction-fixes-approved.md)
- [Decision: Search the emergency department wording that guideline titles use](2026-12-24-ed-search-wording-approved.md)
- [Decision: A second, stricter reading of doses in answers](2026-12-24-dose-check-approved.md)
- [Decision: Accept 16 more unfixed worker-image findings and renew the app libc6 row to 1 February 2027](2026-12-24-accept-16-more-worker-image-findings.md)
- [Decision: Wider crisis wording in Services search and the Answer crisis card](2026-12-23-services-crisis-wording-approved.md)
- [Decision: one issue with a count for failures on main](2026-12-23-one-main-failure-issue-with-a-count.md)
- [Decision: a slow runner's Lighthouse misses are checked against the current site](2026-12-23-lighthouse-slow-machine-comparison.md)
- [Decision: Accept the unfixed app-image libc6 finding until 3 January 2027](2026-12-23-accept-unfixed-app-image-libc.md)
- [Decision: Retire the former hosted PsychSift staging environment](2026-12-22-retire-hosted-staging.md)
- [Decision: Normal GitHub work needs no confirmation; RAG notice only when results change; eval-canary budget](2026-12-21-psychsift-github-work-and-canary-budget.md)
- [Decision: The privacy page contact moves to the owner's stoicable.com address](2026-12-15-privacy-contact-stoicable.md)
- [Decision: Lighthouse grades blocking time adjusted for machine speed](2026-12-15-lighthouse-tbt-machine-speed.md)
- [Decision: No standing auto-merge on PsychSift pull requests](2026-12-12-no-standing-auto-merge.md)
- [Decision: Ignore the PyMuPDF major until the worker moves to Python 3.12](2026-12-09-ignore-pymupdf-major.md)
- [Decision: Switch the worker to opencv-python-headless and drop libgl1](2026-12-04-worker-opencv-python-headless.md)
- [Decision: Accept remaining unfixed worker-image Debian findings until 3 January 2027](2026-12-04-accept-unfixed-worker-image-cves.md)
- [Decision: Scope agent startup and publication work to the task](2026-12-03-scope-agent-startup-and-publication.md)
- [Decision: Worker image scan findings stay advisory until 2 January 2027](2026-11-30-worker-scan-advisory-until-2027-01-02.md)
- [Decision: Defer suppressing indexed clock details on Forms 3A, 4A and 7A](2026-11-06-defer-form-clock-detail-suppression.md)
- [Decision: Clarify remembered-email wording and keep sign-out clearing](2026-11-05-remembered-email-clearing-and-label.md)
- [Decision: Copy-first document editing and routine handoffs](2026-11-04-copy-first-document-handoffs.md)
- [Decision: Defer legal review as an internal-build prerequisite](2026-11-03-defer-legal-review-for-internal-build.md)
- [Decision: Prepare ingestion improvements; execution still needs permission](2026-11-01-ingestion-preparation-only.md)
- [Decision: Implement a source-scoped administrator-only unscanned exception locally](2026-11-01-administrator-source-unscanned-exception.md)
- [Decision: Medical Workforce can name roster managers for their own hospital, and a blocked account is told so](2026-10-27-workforce-names-roster-managers.md)
- [Decision: Work mode layout fixes from the 26 Oct audit](2026-10-27-work-mode-layout-fixes.md)
- [Decision: Prepare Sol 6.1 for all generated answers](2026-10-27-sol61-answer-candidate.md)
- [Decision: Say why a page opened signed out when sign-in was too slow](2026-10-27-slow-sign-in-note.md)
- [Decision: example content on every Work mode page when signed out](2026-10-27-signed-out-examples-on-every-work-page.md)
- [Decision: The privacy page gains contact, automated-decision, rights and complaint sections](2026-10-27-privacy-page-app1-sections-built.md)
- [Decision: People and roles is the one supervisor list for a hospital team](2026-10-27-one-supervisor-list.md)
- [Decision: Defer the ingestion worker's malware scanner](2026-10-27-defer-worker-malware-scanner.md)
- [Decision: Report phone and browser errors through our own server](2026-10-27-browser-error-reports.md)
- [Decision: Only admins download original third-party PDFs until each has a licence entry](2026-10-26-third-party-pdfs-admin-only.md)
- [Decision: One Supermemory route per environment, limited by the owner's credits](2026-10-26-supermemory-route-per-environment.md)
- [Decision: Signing in asks before clearing this shift's signed-out work, and closing the question keeps it](2026-10-26-sign-in-keeps-signed-out-shift-work.md)
- [Decision: The Terms save error, declaration card and privacy sign-in note use the approved wording](2026-10-26-sign-in-and-declaration-card-wording-approved.md)
- [Decision: Sign in and Create account are separate, and the email is remembered](2026-10-26-sign-in-and-create-account-separated.md)
- [Decision: Only admins publish shared On Call entries](2026-10-26-shared-on-call-entries-admin-only.md)
- [Decision: Roster managers see their team's planned leave by name](2026-10-26-roster-managers-see-named-leave.md)
- [Decision: Remove the unwired MHA Form 6A and 6B print layout](2026-10-26-remove-form-6a-6b-print-layout.md)
- [Decision: Earlier relayed approvals are treated as unconfirmed](2026-10-26-relayed-approvals-unconfirmed.md)
- [Decision: Answered questions stay out of the web address and browser history](2026-10-26-questions-stay-out-of-the-address-bar.md)
- [Decision: privacy page names the owner as operator, with a dedicated privacy address](2026-10-26-privacy-page-operator-and-contact.md)
- [Decision: OpenAI spending is held to US$30 a month](2026-10-26-openai-monthly-budget.md)
- [Decision: The no identifiable patient data rule continues until the privacy page is live](2026-10-26-no-patient-data-rule-extended.md)
- [Decision: Keep #3797 live](2026-10-26-keep-unreviewed-interaction-warning-live.md)
- [Decision: The health professional declaration moves to first open, before any clinical tool](2026-10-26-health-professional-declaration-at-first-open.md)
- [Decision: Gentle accessibility fixes only, default look unchanged](2026-10-26-gentle-accessibility-options.md)
- [Decision: answer-feedback notes are deleted after 30 days](2026-10-26-feedback-notes-deleted-after-30-days.md)
- [Decision: Document results no longer jump while a search loads](2026-10-26-document-results-stop-jumping.md)
- [Decision: Turn Railway Wait for CI back on after the WebKit flake is fixed, and rebuild staging after the p...](2026-10-26-deploy-gating-and-staging-order.md)
- [Decision: Under-18 and youth crises pin 000 after CAMHS Crisis Connect, and Kids Helpline is approved for y...](2026-10-26-crisis-routing-under-18-youth-and-000.md)
- [Decision: Clinical sign-off uses one review sheet per batch](2026-10-26-clinical-sign-off-sheets.md)
- [Decision: Wrong quoted answers go to review, and the crisis banner catches two more phrasings](2026-10-26-answer-safety-reaudit-fixes.md)
- [Decision: AI answers need the health professional declaration, checked on the server](2026-10-26-ai-answers-need-the-declaration.md)
- [Decision: Adopt the frozen 24 Aug catalogue](2026-10-26-adopt-frozen-24-aug-catalogue.md)
- [Decision: Deleting an account deletes that person's questions, answers, search logs and feedback notes](2026-10-26-account-deletion-removes-question-text.md)
- [Decision: Accept the held-back agitation dosing answer in the eval](2026-10-26-accept-agitation-dose-review.md)
- [Decision: An unverified document summary is replaced, not shown](2026-10-25-unsupported-summary-wording.md)
- [Decision: Each signed-in account may make 250 answer requests a day](2026-10-25-signed-in-daily-answer-cap.md)
- [Decision: Only administrators create, edit or verify shared On Call entries](2026-10-25-only-administrators-share-on-call-entries.md)
- [Decision: A document whose licence stops permitting indexing leaves answers at once](2026-10-25-licence-withdrawal-leaves-answers.md)
- [Decision: Delete the unused surfaces the 25 Oct audit found, with the tests that only kept them alive](2026-10-25-delete-unused-surfaces-from-audit.md)
- [Decision: The Clinical question check holds back bare names and street addresses](2026-10-25-clinical-question-holds-back-bare-names-and-addresses.md)
- [Decision: Clinical displays say when a check is incomplete or a review date is unknown](2026-10-25-clinical-displays-show-gaps-honestly.md)
- [Decision: Audit database fixes, including account erasure and EPA link retention](2026-10-25-audit-database-fixes.md)
- [Decision: Audit check-rule changes, clinical fixes and hazard reseal approved](2026-10-25-audit-check-rules-and-clinical-sign-off.md)
- [Decision: Worker image scan findings stay advisory until 2 December 2026](2026-10-24-worker-scan-advisory-until-2-dec.md)
- [Decision: Superseded sources stay out of answer evidence](2026-10-24-superseded-sources-stay-out-of-answers.md)
- [Decision: Alerts go red only for real problems, and the medicines import cannot undo corrections](2026-10-24-honest-alerts-and-medication-import-guard.md)
- [Decision: A three-document re-index pilot may run; the full library re-index stays stopped](2026-10-23-reindex-pilot-approved.md)
- [Decision: WA-endorsed, not-reviewed-here sources are gated on their own line in the release check](2026-10-22-wa-endorsed-review-gate.md)
- [Decision: A medication's TGA Product Information source is the live TGA search, signed with no fixed version](2026-10-22-tga-pi-live-search-source.md)
- [Decision: CI routing follows the shared publication modules](2026-10-22-publication-ci-routing-approved.md)
- [Decision: Library document text needs sign-in](2026-10-22-library-document-text-needs-sign-in.md)
- [Decision: Allow scoped development while retaining production requirements](2026-10-22-development-governance-scope.md)
- [Decision: Widen the desktop home page Lighthouse limit instead of removing its loading skeleton](2026-10-22-desktop-home-lighthouse-floor.md)
- [Decision: Adopt the sources the medication pages link to, then sign them again](2026-10-22-adopt-medication-page-sources.md)
- [Decision: Worker image scan findings are advisory until 4 November 2026](2026-10-21-worker-scan-advisory-until-4-nov.md)
- [Decision: Two-doctor separation is proven on staging before a change goes live, behind a switch the owner t...](2026-10-21-staging-gate-before-live.md)
- [Decision: Retire the Care Plan prototype and 74 mockup design studies](2026-10-21-retire-care-plan-and-design-studies.md)
- [Decision: The sign-offs recorded in #3562 and #3571 go back to awaiting review, and the owner's 2 Oct lithi...](2026-10-21-psych-sift-sign-offs-in-3562-and-3571-reset.md)
- [Decision: Open shifts is a tab inside Roster, not a separate menu entry](2026-10-21-open-shifts-inside-roster.md)
- [Decision: One daily health summary at 7 am Perth replaces the separate phone alerts](2026-10-21-one-daily-health-summary.md)
- [Decision: Align maintained guidance with the owner's normal-merge default](2026-10-21-normal-merge-documentation-alignment.md)
- [Decision: no malware scan before uploads are stored, for now](2026-10-21-no-malware-scan-before-upload-storage.md)
- [Decision: Every mode names its side, and Work is one list in one order](2026-10-21-mode-sides-and-one-work-list.md)
- [Decision: The Mental Health Act is its own door in the Clinical menu](2026-10-21-mental-health-act-door.md)
- [Decision: The owner has clinically reviewed all six emergency cards](2026-10-21-emergency-cards-owner-review.md)
- [Decision: Clear stored titles of deleted documents from the cleanup ledger (irreversible)](2026-10-21-deleted-document-title-backfill.md)
- [Decision: Reference content is reviewed every 12 or 24 months, and at once when a guideline changes](2026-10-21-content-review-intervals.md)
- [Decision: CI failure alerts on main @mention the owner](2026-10-21-ci-failure-alerts-mention-owner.md)
- [Decision: Answers leave the diagnosis and treatment decision to the clinician](2026-10-21-answers-leave-diagnosis-to-clinician.md)
- [Decision: Pass marks for the answer safety test set](2026-10-21-answer-safety-pass-marks.md)
- [Decision: Psych Sift is one app for clinical reference and work, with nothing cut](2026-10-21-all-in-one-clinical-and-work.md)
- [Decision: The Terms step at the first Ask uses the signed-off wording](2026-10-20-terms-step-wording-signed-off.md)
- [Decision: Review records are pull request comments, and the old record files are archived](2026-10-20-review-records-now-pr-comments.md)
- [Decision: On Call has four places: Now, Call, Shift and Handbook](2026-10-20-on-call-four-tabs.md)
- [Decision: The MHA clock refuses a made-at time more than 7 days ago or in the future](2026-10-20-mha-clock-made-at-window.md)
- [Decision: The always-loaded instructions keep only the core rules and one index](2026-10-20-instruction-tidy-up.md)
- [Decision: Database pull requests merge by hand, and relayed rulings are not owner approval](2026-10-20-database-prs-merge-by-hand.md)
- [Decision: Answer and the patient-tailored tools need sign-in before 1 November 2026](2026-10-20-clinical-decision-tools-need-sign-in.md)
- [Decision: The production service-role key moves into a main-only GitHub environment](2026-10-19-service-role-key-in-production-secrets-environment.md)
- [Decision: Say when an ended sign-in cleared this device's private notes](2026-10-19-say-when-an-ended-sign-in-cleared-the-device.md)
- [Decision: Splitting the main answer function is deferred until after launch](2026-10-19-rag-ts-split-deferred-until-after-launch.md)
- [Decision: Production alerts reach the owner by phone notification](2026-10-19-production-alerts-by-phone.md)
- [Decision: On Call example rows stay on the shared read](2026-10-19-on-call-example-rows-stay-shared.md)
- [Decision: The offline page waits for a slow page while the browser is online](2026-10-19-offline-page-waits-for-slow-pages.md)
- [Decision: No patient details is the firm rule for any rollout while privacy items are open](2026-10-19-no-patient-details-rollout-rule.md)
- [Decision: Sign-up is invite-only until launch, with a hard OpenAI spending limit](2026-10-19-invite-only-sign-up-until-launch.md)
- [Decision: Citations keep opening the PDF at the cited page](2026-10-19-citations-stay-pdf-first.md)
- [Decision: Answer stays open to signed-out visitors for now](2026-10-19-answer-stays-open-to-signed-out-visitors.md)
- [Decision: Unsigned therapy and specifier text is not answer evidence or site content](2026-10-18-unsigned-clinical-text-withheld-from-site-content.md)
- [Decision: Normal merges and unconditional push safety](2026-10-18-normal-merges-and-push-safety.md)
- [Decision: National youth crisis lines are not pinned for CAMHS crisis searches until the owner approves the...](2026-10-18-no-national-youth-crisis-line-pinning-yet.md)
- [Decision: Migration pull requests may auto-merge once all required checks pass](2026-10-18-migration-prs-may-auto-merge.md)
- [Decision: Merge commits are the only merge method](2026-10-18-merge-commits-only.md)
- [Decision: Cursor cloud agents are prohibited](2026-10-18-cursor-cloud-agents-prohibited.md)
- [Decision: Clinical sign-off is owner-only](2026-10-18-clinical-sign-off-owner-only.md)
- [Decision: Bot-authored commits may not change Supabase, infra SQL or clinical paths](2026-10-18-bot-authored-sensitive-commits-blocked.md)
- [Decision: The WA MHA Form 6A/6B statutory-text issue stays open until owner, legal and clinical sign-off](2026-10-17-wfydv6-stays-open-until-sign-off.md)
- [Decision: The owner can sign sources reviewed only in prose](2026-10-17-sign-prose-only-source-reviews.md)
- [Decision: Populate governed references and complete sign-off for the remaining 26 Therapy Compass records](2026-10-17-remaining-therapy-compass-sign-offs.md)
- [Decision: The overseas AI line stays on the Answer home, centred like the line under each answer](2026-10-17-overseas-line-centred-on-answer-home.md)
- [Decision: The overseas AI line comes off the home pages](2026-10-17-no-overseas-line-on-home-pages.md)
- [Decision: The library re-index is stopped](2026-10-17-library-reindex-stopped.md)
- [Decision: Resolve the design audit with persistent notices and shared action roles](2026-10-17-design-audit-resolution.md)
- [Decision: repair Cloud setup and remove obsolete imported prompts](2026-10-17-cloud-setup-repair-and-prompt-cleanup.md)
- [Decision: Cloud installs preserve ownership and current-host verification](2026-10-17-cloud-installed-guidance-ownership.md)
- [Decision: The bedside calculator panel is hidden from /calculators until clinician verification](2026-10-17-clinical-math-panel-hidden-until-clinician-verification.md)
- [Decision: Answer sources stay a swipe row of small cards on phones](2026-10-17-answer-sources-stay-a-swipe-row.md)
- [Decision: Answer page tidy-up and a shorter overseas notice](2026-10-17-answer-page-tidy-up.md)
- [Decision: The 26 Therapy Compass sign-offs and the DID possession-form sign-off recorded on 17 Oct go back...](2026-10-17-agent-recorded-therapy-and-did-sign-offs-reset.md)
- [Decision: respect the reasoning picker and ordinary-language confirmation](2026-10-16-user-controlled-reasoning-effort.md)
- [Decision: Teaching admins may export named attendance](2026-10-16-teaching-admins-export-named-attendance.md)
- [Decision: An upload stuck on its final attempt is cleared by the existing recovery, not a new database fix](2026-10-16-stuck-final-attempt-uses-existing-recovery.md)
- [Decision: Clinical sign-off pins cover the reviewed source record, not the published copy](2026-10-16-sign-off-pins-cover-source-records.md)
- [Decision: remove obsolete Cloud startup instructions from active guidance](2026-10-16-remove-obsolete-cloud-startup-instructions.md)
- [Decision: Retire the general Cloud xhigh prompt marker gate and allow local policy repair when raw-env chec...](2026-10-16-remove-cloud-xhigh-marker-gate.md)
- [Decision: Two-word "Psych Sift" display name is accepted for owner clinical sign-offs](2026-10-16-psych-sift-display-name-sign-off.md)
- [Decision: The OpenAI and Railway agreement items are verified for the first-release scope only](2026-10-16-provider-agreements-verified-for-first-release.md)
- [Decision: Original-section delivery degrades to a normal answer and only it bypasses the caches](2026-10-16-original-section-delivery-scope.md)
- [Decision: Keep the full database migration history instead of folding it into one snapshot](2026-10-16-keep-migration-history.md)
- [Decision: The indexing repair job keeps its provider calls off until the safety scanner is connected](2026-10-16-indexing-repair-provider-calls-stay-off.md)
- [Decision: The two import loops added by PR 3546 are fixed inside PR 3546](2026-10-16-import-loops-fixed-in-3546.md)
- [Decision: A repeat sighting of the same passage with less detail does not block a summary answer](2026-10-16-duplicate-sighting-receipt-merge.md)
- [Decision: deep-memory-preparation.ts is a protected ranking surface](2026-10-16-deep-memory-preparation-is-protected.md)
- [Decision: permit bounded local policy repair after a failed environment probe](2026-10-16-cloud-policy-repair-boundary.md)
- [Decision: consolidate Cloud instructions and prevent stale launch rules returning](2026-10-16-cloud-operating-policy-overhaul.md)
- [Decision: make the older Cloud bootstrap an explicitly selected setup](2026-10-16-cloud-legacy-profile-scope.md)
- [Decision: An admitted upload is kept when the client cancels afterwards](2026-10-16-admitted-upload-survives-client-cancel.md)
- [Decision: Admin shows the date line over its title, like the other Work pages](2026-10-16-admin-shows-the-date-line.md)
- [Decision: Work mode is the employee section and needs no extra protection](2026-10-15-work-mode-is-the-employee-section.md)
- [Decision: Weekly health summary on Monday at 7 am Perth time, daily while anything is red](2026-10-15-weekly-health-summary.md)
- [Decision: DSM specifiers count as signed off only under a named clinician](2026-10-15-specifiers-need-a-named-sign-off.md)
- [Decision: Remove the CodSpeed speed check](2026-10-15-remove-codspeed-check.md)
- [Decision: AI tools keep working under the owner's GitHub account, with the current approval rules](2026-10-15-no-separate-github-account-for-ai-tools.md)
- [Decision: No single default AI coding tool](2026-10-15-no-default-ai-coding-tool.md)
- [Decision: Keep the live database changes of 13 October and fix the code to match](2026-10-15-live-database-keep-and-fix.md)
- [Decision: No database change without the owner's explicit permission](2026-10-15-database-changes-need-owner-permission.md)
- [Decision: Keep CodeRabbit, but its reviews must not block a merge](2026-10-15-coderabbit-stays-but-does-not-block-merges.md)
- [Decision: New job progress reaches Medical Workforce only when the doctor opts in](2026-10-10-new-job-progress-shared-only-by-opt-in.md)
- [Decision: Four rules for the app-wide alerts system](2026-10-05-alerts-agreed-decisions.md)
- [Decision: Per-patient Mental Health Act countdowns are covered by the 25 September ruling](2026-10-04-mha-countdowns-covered-by-samd-ruling.md)
- [Decision: Ward Flow and Caring Contacts are retired](2026-09-26-remove-ward-flow-and-caring-contacts.md)
- [Decision: Four WA service issuers are registered as publishers](2026-09-26-register-wa-service-issuers.md)
- [Decision: Five crisis and support lines are registered as publishers](2026-09-26-register-crisis-line-publishers.md)
- [Decision: The organisation check warns, rather than fails, on unplaced and moved files](2026-09-26-organisation-check-warns-on-moves.md)
- [Decision: The organisation map stays loose around pages and modes](2026-09-26-loose-around-pages-and-modes.md)
- [Decision: Extended answer telemetry stays off](2026-09-26-leave-extended-rag-telemetry-off.md)
- [Decision: The source register may record a "last updated" date](2026-09-26-last-updated-date-model.md)
- [Decision: A lapsed review date blocks only a change that edits that item](2026-09-26-lapsed-review-date-blocks-only-its-own-edit.md)
- [Decision: Search over locally uploaded documents stays switched off](2026-09-26-keep-uploaded-local-retrieval-fail-closed.md)
- [Decision: An abstaining answer's review fallback keeps its citations](2026-09-26-keep-review-fallback-citations.md)
- [Decision: A family-violence search shows WA's own helpline first](2026-09-26-family-violence-helpline-leads.md)
- [Decision: Doppler is not part of the stack](2026-09-26-doppler-is-not-used.md)
- [Decision: A youth crisis search shows both the child and adult crisis lines](2026-09-25-youth-crisis-wording-shows-both-lines.md)
- [Decision: The tablet's cross-mode search behaviour is intended](2026-09-25-tablet-cross-mode-search-is-intended.md)
- [Decision: "Strong support" needs every claim directly supported](2026-09-25-strong-support-label-needs-every-claim.md)
- [Decision: The source priority order is confirmed, with two additions](2026-09-25-source-tier-order-confirmed.md)
- [Decision: The site catalogue goes public by first publication, not adoption](2026-09-25-site-catalogue-first-publication.md)
- [Decision: The safety chips widen their urgent words but skip drug-passage wording](2026-09-25-safety-chip-urgent-words-and-drug-passages.md)
- [Decision: The Rockingham Peel clozapine guideline is kept, checked and kept off the WA panel](2026-09-25-rkpg-clozapine-guideline-handling.md)
- [Decision: The unreachable answer support card was deleted](2026-09-25-retire-answer-support-card.md)
- [Decision: A re-index is approved once the worker is confirmed up to date](2026-09-25-reindex-approved-after-worker-check.md)
- [Decision: Every clinical record sign-off asks the same three questions](2026-09-25-record-sign-off-questions.md)
- [Decision: Railway will wait for CI, but only once that cannot freeze deploys](2026-09-25-railway-waits-for-ci-once-safe.md)
- [Decision: The offline page may hold only public, non-patient information](2026-09-25-offline-pocket-pack.md)
- [Decision: No identifiable patient information until the privacy approvals close](2026-09-25-no-identifiable-patient-information.md)
- [Decision: Instruments are named, never scored; the Act timeline is the one exception](2026-09-25-name-instruments-never-score-them.md)
- [Decision: The Mental Health Act timeline is outside the medical-device note](2026-09-25-mha-timeline-outside-samd-note.md)
- [Decision: Each medication's default source is its TGA Product Information](2026-09-25-medication-default-sources.md)
- [Decision: The app-update notice stays where it is](2026-09-25-leave-the-app-update-notice.md)
- [Decision: Production failure alerts reach the owner's phone](2026-09-25-failure-alerts-reach-the-owners-phone.md)
- [Decision: Document results state their relevance in words](2026-09-25-document-results-show-verdict-words.md)
- [Decision: Differential badges say what they count](2026-09-25-differential-badges-name-what-they-count.md)
- [Decision: Twenty high-risk evaluation cases are added after owner review](2026-09-25-clinical-eval-battery-additions.md)
- [Decision: A calculator's governance reference is named, not linked](2026-09-25-calculator-governance-reference-not-linked.md)
- [Decision: Closing a CME year freezes a snapshot that can be amended](2026-09-23-cme-year-close-snapshot.md)
- [Decision: CME activities are captured explicitly, never automatically](2026-09-23-cme-explicit-capture-only.md)
- [Decision: The CME reflection box asks no guided question](2026-09-20-cme-no-guided-reflection.md)
- [Decision: The registry records module counts as clinical-risk](2026-09-19-registry-records-is-clinical-risk.md)
- [Decision: The safety chips recognise escalation and monitoring word families](2026-09-19-escalation-and-monitoring-chip-words.md)
- [Decision: The brand sheet loads its fonts from the repository](2026-09-19-brand-sheet-self-hosts-fonts.md)
- [Decision: How specifier definitions are signed off](2026-09-18-specifier-sign-off-rules.md)
- [Decision: The quick local check was split from the full one](2026-09-17-split-quick-and-full-local-checks.md)
- [Decision: Automations that were already switched off were removed](2026-09-17-remove-switched-off-automations.md)
- [Decision: Pull request description checks warn instead of blocking](2026-09-17-pr-description-checks-are-advisory.md)
- [Decision: The source acquisition ledger stays one file, ordered to avoid conflicts](2026-09-17-disperse-source-acquisition-records.md)
- [Decision: All differential-diagnosis code counts as clinical-risk](2026-09-17-differential-code-is-clinical-risk.md)
- [Decision: Database client and On Call privacy code count as clinical-risk](2026-09-17-clinical-risk-covers-database-clients.md)
- [Decision: A differential body known to be wrong is withheld, not caveated](2026-09-16-withhold-unreliable-differential-bodies.md)
- [Decision: Squash is the preferred merge method](2026-09-16-squash-is-the-preferred-merge-method.md)
- [Decision: Review and sweep records will move to pull request comments](2026-09-16-review-records-move-to-pr-comments.md)
- [Decision: Overdue On Call entries are reported in the developer hub, not the front end](2026-09-16-on-call-overdue-entries-in-developer-hub.md)
- [Decision: The differentials handover's sources stay held and unverified](2026-09-16-differentials-sources-stay-held.md)
- [Decision: Agents may arm auto-merge when they open an ordinary pull request](2026-09-16-arm-auto-merge-when-opening-a-pr.md)
- [Decision: On Call section pages show their groups as a visible bar](2026-09-13-on-call-section-pages-show-their-groups.md)
- [Decision: On Call section headers show the page's groups and no back arrow](2026-09-13-on-call-section-header-row.md)
- [Decision: Mode identity colours get their own token family](2026-09-13-mode-identity-colours.md)
- [Decision: A mode's pill opens that mode's own pages first](2026-09-12-mode-pill-opens-the-modes-pages-first.md)
- [Decision: The line of related matches under an answer starts open](2026-09-07-answer-matches-line-rests-open.md)
- [Decision: On Call entries are readable by every visitor, except personal numbers](2026-09-04-on-call-readable-by-every-visitor.md)
- [Decision: On Call: where its content lives and what it will not do](2026-09-04-on-call-design-choices.md)
- [Decision: The Source-only pill is folded into the answer limitations](2026-09-03-source-only-pill-folded-into-limitations.md)
- [Decision: Safety findings show below the answer's prose](2026-09-03-safety-findings-below-the-prose.md)
- [Decision: The evidence preview leaves out a risky document, not the whole preview](2026-09-03-evidence-preview-excludes-per-document.md)
- [Decision: The list of overdue sources sits inside the evidence-gaps disclosure](2026-09-01-overdue-sources-inside-evidence-gaps.md)
- [Decision: The source drawer opens on the cited passage](2026-08-31-source-drawer-opens-on-the-passage.md)
- [Decision: The governed caution sits below the answer's prose](2026-08-31-governed-caution-below-the-prose.md)
- [Decision: Two phrases were added for values that are missing only for now](2026-08-29-missing-values-two-new-phrases.md)
- [Decision: Named compact controls may be 40px tall](2026-08-29-compact-roles-tap-floor-40px.md)
- [Decision: The logo's tails end in a clean angled cut](2026-08-28-logo-tail-tips-clean-cut.md)
- [Decision: The logo mark is a single colour](2026-08-28-logo-single-colour.md)
- [Decision: The sidebar's Documents entry points at the shared home](2026-08-27-sidebar-documents-points-at-shared-home.md)
- [Decision: The phone Favourites design keeps both Continue and Recent cards](2026-08-27-favourites-phone-keeps-both-cards.md)
- [Decision: The evidence preview shows by default while an answer is written](2026-08-27-evidence-preview-on-by-default.md)
- [Decision: Each prototype is its own sandbox](2026-08-26-prototypes-are-standalone-sandboxes.md)
- [Decision: The hazard register lives in the developer hub](2026-08-26-hazard-register-in-developer-hub.md)
- [Decision: Follow-up questions as rows, other matches on one line](2026-08-26-answer-page-direction-b.md)
- [Decision: An unsupported claim carries no mark and no tag](2026-08-25-unsupported-claims-carry-no-mark.md)
- [Decision: The Care Plan's printed footer is shortened](2026-08-25-care-plan-shorter-confidential-footer.md)
- [Decision: The Personal Safety Plan records when the patient's part was recorded](2026-08-25-care-plan-records-when-patient-part-recorded.md)
- [Decision: The Patient Plan never claims the person helped write it when they did not](2026-08-25-care-plan-no-false-joint-authorship.md)
- [Decision: An answer's provenance line reads "AI-generated from N cited sources"](2026-08-25-answer-provenance-line.md)
- [Decision: Answers use numbered marks and one source drawer](2026-08-25-answer-page-direction-a.md)
- [Decision: The compact citations preference is kept, retargeted at the source rail](2026-08-24-compact-citations-kept-for-the-rail.md)
- [Decision: The clinical-notes sheet is removed from the answer page](2026-08-24-clinical-notes-sheet-removed.md)
- [Decision: Tables on a cited page fold into the source drawer](2026-08-24-answer-tables-fold-into-drawer.md)
- [Decision: Answer citation marks stay one colour](2026-08-24-answer-citation-marks-one-colour.md)
- [Decision: Favourites keeps two purpose-built surfaces](2026-08-23-two-favourites-surfaces.md)
- [Decision: The developer hub shows review state from the repository's own records](2026-08-22-developer-hub-review-state-panel.md)
- [Decision: Automated review coverage: keep the review-bot spending cap](2026-08-22-automated-review-coverage.md)
- [Decision: Point-in-time recovery stays off; a recovery point of about 24 hours is accepted](2026-08-22-accept-24-hour-recovery-point.md)
- [Decision: The developer hub is read-only, snapshot-based and for deciding what next](2026-08-21-developer-hub-first-design.md)
- [Decision: Mode-aware Clinical Ask uses one shared local-first orchestrator](2026-08-21-clinical-ask-shared-local-first-orchestrator.md)
- [Decision: The Care Plan prototype stays memory-only, shaped for later storage](2026-08-21-care-plan-memory-only-with-storage-seam.md)
- [Decision: Therapy is available with its review state disclosed](2026-08-19-therapy-ships-with-review-state-disclosed.md)
- [Decision: Docling shadow extraction starts at 2 percent of documents](2026-08-19-docling-shadow-cohort-starts-at-2-percent.md)
- [Decision: Replies to the owner are short and plain, and lead with what to do](2026-08-18-plain-brief-replies.md)
- [Decision: The live search functions' memory settings are kept as they are](2026-08-18-keep-live-search-memory-settings.md)
- [Decision: The Docling trial's table target is parity with the current extractor](2026-08-18-gate-b-table-target-is-parity.md)
- [Decision: The RAG programme fixes dosing routing before answer length](2026-08-17-rag-programme-routing-before-length.md)
- [Decision: Document-summary rows get their own provenance tag](2026-08-17-document-summary-rows-get-their-own-provenance.md)
- [Decision: The visual baseline job stays off pull requests](2026-08-09-visual-baseline-off-pull-requests.md)
- [Decision: The weak-evidence banner shows only when it adds something](2026-08-07-weak-evidence-banner-only-when-it-adds.md)
- [Decision: The phone-chrome physical-device check is not pursued](2026-07-30-phone-chrome-device-acceptance-not-pursued.md)

<!-- END:generated-decision-entries -->
