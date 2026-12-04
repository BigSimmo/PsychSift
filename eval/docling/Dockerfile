# syntax=docker/dockerfile:1
# Docling lab sandbox image (docs/rag-improvement/README.md §B3).
#
# Build stage has network (hash-verified installs + model prefetch); the benchmark
# itself runs with `--network=none` (see eval/docling/run-lab.sh), so everything the
# run needs — both venvs, tesseract, and the docling models — is baked in here.
# The repository is NOT baked in: run-lab.sh bind-mounts it read-only at /repo.
#
# Same digest-pinned base as Dockerfile / Dockerfile.worker (Debian bookworm:
# python3 is 3.11, matching both hashed locks consumed below).
FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20

# libglib2.0-0 stays for headless OpenCV and tesseract-ocr. libgl1 is no longer
# installed: the lab lock pins opencv-python-headless (rapidocr 3.10.0), which
# does not need libGL.so.1. X11/Xrender remain via tesseract-ocr -> libcairo2.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    tesseract-ocr \
    fonts-dejavu-core \
    ca-certificates \
    libglib2.0-0 \
  && rm -rf /var/lib/apt/lists/*

# Legacy comparator venv: read-only consumption of the worker's production hashed
# lock (the file is never modified — hard boundary in HANDOVER S6).
#
# BuildKit pip cache mount (local lab image only): wheels such as CPU torch are
# reused across lab rebuilds without being written into an image layer, and
# --require-hashes still verifies every cached artifact. The Railway images
# (Dockerfile / Dockerfile.worker) deliberately keep cache mounts out; see
# tests/container-ci-contract.test.ts.
COPY worker/python/requirements.txt /tmp/legacy-requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
  python3 -m venv /opt/legacy-venv \
  && /opt/legacy-venv/bin/pip install --require-hashes -r /tmp/legacy-requirements.txt \
  && /opt/legacy-venv/bin/pip check \
  && rm /tmp/legacy-requirements.txt

# Docling venv from the lab's own hashed lock (CPU-only torch).
COPY eval/docling/requirements.txt /tmp/docling-requirements.txt
RUN --mount=type=cache,target=/root/.cache/pip \
  python3 -m venv /opt/docling-venv \
  && /opt/docling-venv/bin/pip install --require-hashes -r /tmp/docling-requirements.txt \
  && /opt/docling-venv/bin/pip check \
  && rm /tmp/docling-requirements.txt

# Prefetch docling's models now: the egress-blocked run cannot reach HuggingFace,
# so a missing model at run time would fail every docling conversion.
#
# The model weights are NOT pinned by the hash-locked docling== requirement —
# that lock pins the Python client only. `docling-tools models download` takes no
# version argument of any kind (there is no --revision flag), so it fetches whatever
# the HuggingFace repositories hold on build day. This comment previously claimed the
# opposite, which mattered: it is exactly the belief that would let an upstream weight
# change pass unexamined, and it contradicted the accurate note in Dockerfile.worker.
#
# What does pin them is the digest check below, in this same layer: it fails the build
# when the download differs from eval/docling/model-artifacts.json. While that manifest
# records no digest yet it reports the one the download produced instead of failing.
COPY eval/docling/verify-model-artifacts.mjs eval/docling/model-artifacts.json /tmp/docling-verify/
RUN /opt/docling-venv/bin/docling-tools models download --output-dir /opt/docling-models \
  && node /tmp/docling-verify/verify-model-artifacts.mjs \
    --models-dir /opt/docling-models \
    --manifest /tmp/docling-verify/model-artifacts.json \
  && chmod -R a+rX /opt/docling-models \
  && rm -rf /tmp/docling-verify

RUN useradd --create-home --shell /usr/sbin/nologin lab
USER lab
WORKDIR /repo
