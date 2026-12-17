# Decision: Ignore the PyMuPDF major until the worker moves to Python 3.12

- **Status:** decided 2026-12-09
- **Source:** `.github/dependabot.yml`, find "Ignore the PyMuPDF major until the worker moves to Python 3.12."

The owner decided to ignore PyMuPDF major updates. PyMuPDF 2.x pulls networkx 3.7, which needs Python 3.12, and the ingestion worker runs Python 3.11.

If this summary and the source ever differ, the source wins.
