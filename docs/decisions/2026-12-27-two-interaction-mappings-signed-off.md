# Decision: Two interaction alerts narrowed to what their source says

- **Status:** decided 2026-12-27
- **Source:** the owner, in chat

The owner typed this in the project chat at 20:32 Perth time on 27 December 2026, after reading both alerts before and after:

> I give clinical sign-off for PsychSift PR 4053: the varenicline caution applies to nicotine patches only, and the allopurinol alert no longer applies to methotrexate. Release it.

- Varenicline with a nicotine patch keeps its caution. Varenicline with nicotine gum, inhalator, lozenge, mouth spray or sublingual tablet no longer shows it, and reads "Needs manual review".
- Allopurinol with methotrexate no longer shows the azathioprine and 6-mercaptopurine alert, and reads "Needs manual review". That warning stays on allopurinol's own page.
- The sign-off covers mappings hash `be64143c735128560de43d4927df95cd107b997e25aebedc0a8d92a1813927e9`, recorded in `docs/medication-interaction-lexicon-review.md`.

If this summary and the source ever differ, the source wins.
