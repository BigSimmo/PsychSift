# Decision: Wider crisis wording in Services search and the Answer crisis card

- **Status:** decided 2026-12-23
- **Source:** the owner, in chat

The owner typed this in the project's main chat at 00:33 Perth time on 23 December 2026:

> I have reviewed PsychSift crisis draft ef29b608 and approve it, including the Answer page card. I have re-reviewed hazard H8, the main hazard register, clinical truth authority and external risk acceptance; the last two stay open. Use the H8 wording in the pack, with today as the review date and 23 March 2027 as the expiry. I have not re-reviewed the other hazards. You may publish it once the checks pass.

- Services search recognises wider crisis wording: tenses, other people, misspellings, slang, methods, overdose and threats to others. The Answer page crisis card uses the same wording.
- 000, MHERL and Lifeline always show at the top of Services results.
- A country crisis search in clinic hours lists 000 before the local clinic.
- Crisis lines still show for past or denied risk, training searches and "wants to die at home".

The approved H8 wording is in [the hazard analysis](../clinical-hazard-analysis.md), and the review dates are in [the hazard register](../clinical-hazard-controls.json). Hazards H1 to H6 and the other three assurance items were not re-reviewed.

If this summary and the source ever differ, the source wins.

## Hazard tests follow the 26 September rule

Approved by the owner in chat on 23 December 2026, in these words: "I approve changing the PsychSift hazard test to follow my 26 September rule, so expired reviews this change doesn't touch only warn. The nine expired reviews stay expired."

The register's tests now warn for an expired entry that the latest review did not touch. An entry reviewed in that latest review still blocks if it has expired, and strict and release checks still block on every expired entry.
