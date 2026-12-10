# Decision: Switch the worker to opencv-python-headless and drop libgl1

- **Status:** decided 2026-12-04
- **Source:** `Dockerfile.worker`, find "The worker installs opencv-python-headless and no longer needs libgl1"

The owner asked to switch the worker OpenCV dependency to the matching headless package and to remove apt packages that only the GUI wheel needed. The worker now pins opencv-python-headless and rapidocr 3.10.0, and does not install libgl1. X11 and Xrender stay because tesseract-ocr still needs libcairo2.

If this summary and the source ever differ, the source wins.
