# Decision: Refuse half answers and altered instructions

- **Status:** decided 2026-12-24
- **Source:** the owner, in chat

The owner typed this in the project's main chat at 23:10 Perth time on 24 December 2026:

> I have reviewed PsychSift half-answer fix 665f7d4c and altered-instruction fix 1aed06ed and approve both. I have re-reviewed hazards H1 and H4, clinical truth authority and external risk acceptance; the last two stay open. Use the H1 and H4 wording in the altered-instruction pack, with today as the review date and 23 March 2027 as the expiry. I have not re-reviewed the other hazards. I also approve the ED search wording 0d8e1900. You may run the before-and-after tests within the standing weekly budget and publish each once its checks pass.

The before-and-after test can only run on `main`, so the owner then typed at 23:13:

> Yes, for PsychSift 665f7d4c, 1aed06ed and 0d8e1900: run the after test straight after each goes live, and undo it if results get worse.

- **Half answers.** When unsupported sentences are removed and what a high-risk question asked for has gone with them, the leftover answer is refused instead of shown as if complete.
- **Altered instructions.** A sentence is refused when it names a different person, condition or order from its source, or adds "only" without backing. The check can only refuse; it never makes a sentence supported.
- The owner accepted that some correct answers will be refused when they use a different word from the source, such as "high temperature" for "fever".
- The owner accepted that some altered instructions still pass. The approved H4 wording in [the hazard register](../clinical-hazard-controls.json) lists the kinds that do.
- The emergency department search wording is released separately, so that a search change can be told apart from an answer change.

The two new code files behind these checks are not named under H4, because every file named there must exist at the register's one shared review commit, and moving that commit would imply a fresh review of the other hazards. Add them at the next full re-review.

Hazards H2, H3, H5 and H6 and the other three assurance items were not re-reviewed.

If this summary and the source ever differ, the source wins.
