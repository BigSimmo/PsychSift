"""A long guideline is read to its last page, not only the first 100.

Synthetic text only. Each page carries its own page number so a dropped, repeated
or reordered page shows up.
"""

from __future__ import annotations

import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import extract_pdf_assets as extractor

fitz = extractor.fitz
PAGE_COUNT = 130


def page_marker(number):
    return f"Synthetic guideline page number {number}: review the monitoring plan."


class LongDocumentTests(unittest.TestCase):
    def test_every_page_past_100_is_read(self):
        with tempfile.TemporaryDirectory() as temp:
            path = os.path.join(temp, "long.pdf")
            with fitz.open() as document:
                for number in range(1, PAGE_COUNT + 1):
                    page = document.new_page(width=595, height=842)
                    page.insert_text((40, 100), page_marker(number), fontsize=11)
                document.save(path)

            result = extractor.extract(path, os.path.join(temp, "out"), extractor.ExtractionBudget())

            pages = result["pages"]
            self.assertEqual([page["pageNumber"] for page in pages], list(range(1, PAGE_COUNT + 1)))
            for page in pages:
                self.assertIn(page_marker(page["pageNumber"]), page["text"])


if __name__ == "__main__":
    unittest.main()
