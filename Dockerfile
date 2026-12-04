# syntax=docker/dockerfile:1
# PsychSift app tier (Next.js). See docs/deployment-architecture.md.
#
# The repo is engine-strict (Node 24.x / npm 11.x via .npmrc + preinstall
# guard), so every stage pins Node 24. Build stages retain Bookworm; the
# app runner copies a pinned Node binary onto the minimal GNU runtime. The build stage
# runs the repo's own `npm run build` (guard-next-build + next build) so the
# image build fails exactly where a local build would.
#
# NEXT_PUBLIC_* values are inlined into the client bundle at build time.
# The publishable key is public by design; pass the real one for a
# production image:
#   docker build \
#     --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co \
#     --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
#     --build-arg MAX_UPLOAD_MB=150 \
#     --build-arg NEXT_PUBLIC_MAX_UPLOAD_MB=150 \
#     -t clinical-kb-app .
# Server-side secrets (SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY, ...) are
# NEVER baked into the image — inject them at run time from the host's
# secret store.

FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS node-base
FROM node:24-trixie-slim@sha256:af02d57b57719b9657a45199a79264a9437940cd55b3c7b3fc99615654f124a0 AS app-node-runtime-base
# Keep the command-string shell used by Railway pre-deploy hooks, without
# inheriting the donor's package manager or unrelated operating-system tools.
# Also fetch the Debian 13 libzstd1 security update (CVE-2026-124851) and
# OpenSSL 3.5.10 (CVE-2026-107494, CVE-2026-124709) so they can replace the
# unfixed copies in the distroless runtime below. openssl-provider-legacy is
# installed with libssl3t64 because libssl3t64 depends on it; the openssl CLI
# is not added to the app image. Remove these overlays once the pinned
# distroless digest ships the fixed packages.
RUN test "$(id -u node)" = 1000 && test "$(id -g node)" = 1000 \
  && mkdir -p /tmp/app-runtime-home \
  && chown 1000:1000 /tmp/app-runtime-home \
  && dpkg-query --status dash > /tmp/app-runtime-dash.status \
  && apt-get update \
  && apt-get install -y --no-install-recommends \
    libzstd1=1.5.7+dfsg-1+deb13u1 \
    libssl3t64=3.5.10-1~deb13u1 \
    openssl-provider-legacy=3.5.10-1~deb13u1 \
  && test "$(dpkg-query --show --showformat='${Version}' libzstd1)" = "1.5.7+dfsg-1+deb13u1" \
  && test "$(dpkg-query --show --showformat='${Version}' libssl3t64)" = "3.5.10-1~deb13u1" \
  && test "$(dpkg-query --show --showformat='${Version}' openssl-provider-legacy)" = "3.5.10-1~deb13u1" \
  && dpkg-query --status libzstd1 > /tmp/app-runtime-libzstd1.status \
  && dpkg-query --status libssl3t64 > /tmp/app-runtime-libssl3t64.status \
  && dpkg-query --status openssl-provider-legacy > /tmp/app-runtime-openssl-provider-legacy.status \
  && rm -rf /var/lib/apt/lists/*
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:532c7a94f9e96ba9db75eb9388f4227751131c7cb0a411d1a8521af4096135de AS app-runtime-base

FROM node-base AS deps
WORKDIR /app
# check-node-engine.cjs runs as the npm preinstall hook and
# install-git-hooks.mjs as the postinstall hook, so both must be in place
# before `npm ci`.
COPY package.json package-lock.json .npmrc ./
COPY scripts/check-node-engine.cjs scripts/check-node-engine.cjs
COPY scripts/install-git-hooks.mjs scripts/install-git-hooks.mjs
COPY scripts/check-installed-lock-parity.mjs scripts/check-installed-lock-parity.mjs
COPY scripts/lib/is-entrypoint.mjs scripts/lib/is-entrypoint.mjs
# Registry blips (ECONNRESET) have failed CI app-image builds mid-install; retry
# the whole `npm ci` rather than relying only on per-request fetch retries.
RUN for attempt in 1 2 3; do \
      npm ci --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 && break; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      sleep $((attempt * 10)); \
    done

FROM node-base AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# supabase/migrations is only present in the build context, not the slim
# runtime image, so the deploy pre-deploy gate's manifest of migration
# versions this build expects is baked in now and copied into the runner
# below (see scripts/deploy/write-migration-manifest.mjs).
RUN node scripts/deploy/write-migration-manifest.mjs
# No default: Next inlines this into the client bundle, so a bare `docker build`
# must not silently bake in the production project. Railway passes it from the
# service variable; CI and scripts/build-multiplatform.sh pass it explicitly.
ARG NEXT_PUBLIC_SUPABASE_URL
RUN if [ -z "${NEXT_PUBLIC_SUPABASE_URL}" ]; then \
      echo "ERROR: build arg NEXT_PUBLIC_SUPABASE_URL is required (e.g. --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co)" >&2; \
      exit 1; \
    fi
# No default either: a missing key would otherwise inline a placeholder that
# every browser sign-in call is rejected with, while the build still passes.
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
RUN if [ -z "${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}" ]; then \
      echo "ERROR: build arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required (e.g. --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...)" >&2; \
      exit 1; \
    fi
# Non-secret identity metadata lets the browser-side project guard explicitly
# accept staging instead of treating its URL as an accidental production mismatch.
ARG NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_REF=
ARG NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_NAME=
# The server value is also exposed to the build so the parity guard can compare
# the runtime configuration Railway supplies with the public value Next inlines.
ARG NEXT_PUBLIC_MAX_UPLOAD_MB=
ARG MAX_UPLOAD_MB=
# Railway exposes reference variables to Docker builds only when the Dockerfile
# declares the matching build argument. This non-secret SHA keeps build-time
# source maps and runtime Sentry events on the same release identity.
ARG RAILWAY_GIT_COMMIT_SHA=
ARG GITHUB_SHA=
ARG SOURCE_COMMIT_SHA=
ARG COMMIT_SHA=
ARG SENTRY_RELEASE=
# Next reads this during the build to stamp navigation and static asset URLs with
# the operator-selected release identity instead of the commit SHA fallback.
ARG NEXT_DEPLOYMENT_ID=
# Same trap as above: `sitemap.ts`/`robots.ts` read these to build the
# canonical origin they advertise, and an undeclared ARG means Railway's
# service-level value never reaches this `npm run build`, silently baking an
# empty origin into any prerendered output. Both routes also re-read
# `process.env` at request time (see src/lib/crawler-policy.ts), so a
# runtime-only Railway value still works even if these build args are unset.
ARG NEXT_PUBLIC_SITE_URL=
ARG RAILWAY_PUBLIC_DOMAIN=
# Sentry source maps: with SENTRY_ORG and SENTRY_PROJECT set, next.config.ts builds browser source
# maps and lets the Sentry plugin inject debug ids, but this build NEVER uploads. Both stay declared
# because a build argument the Dockerfile does not declare never reaches next.config.ts.
#
# There is deliberately no SENTRY_AUTH_TOKEN build argument. An ARG is in the environment of every
# script `npm run build` runs, and Railway's Dockerfile builder rejects BuildKit secret mounts
# (`--mount=type=secret`; only cache mounts are supported), so there is no narrower way to hand it
# to this stage. The upload instead runs in .github/workflows/sentry-sourcemaps.yml, which rebuilds
# the same commit with the same release identity and reads the token from a GitHub secret. See
# docs/error-tracking.md ("Source-map upload") for the token scope and rotation runbook.
ARG SENTRY_ORG=
ARG SENTRY_PROJECT=
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
ENV NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_REF=${NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_REF}
ENV NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_NAME=${NEXT_PUBLIC_SUPABASE_STAGING_PROJECT_NAME}
ENV NEXT_PUBLIC_MAX_UPLOAD_MB=${NEXT_PUBLIC_MAX_UPLOAD_MB}
ENV RAILWAY_GIT_COMMIT_SHA=${RAILWAY_GIT_COMMIT_SHA}
ENV GITHUB_SHA=${GITHUB_SHA}
ENV SOURCE_COMMIT_SHA=${SOURCE_COMMIT_SHA}
ENV COMMIT_SHA=${COMMIT_SHA}
ENV SENTRY_RELEASE=${SENTRY_RELEASE}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV RAILWAY_PUBLIC_DOMAIN=${RAILWAY_PUBLIC_DOMAIN}
RUN node scripts/deploy/write-release-manifest.mjs
# The repo build script allocates an 8 GiB heap. Prefer builders with >= 10 GiB
# locally (Docker Desktop hard-fails under the RAM guard by default). CI image
# builds pass ALLOW_LOW_RAM_BUILD=1 because GitHub buildx runners report ~7–8 GiB
# while still completing this Next build.
ARG ALLOW_LOW_RAM_BUILD=0
ENV ALLOW_LOW_RAM_BUILD=${ALLOW_LOW_RAM_BUILD}
# MAX_UPLOAD_MB remains a runtime-only server variable. Copy its build argument
# into the parity guard's checker-only name, then remove MAX_UPLOAD_MB from the
# Next build process so application env validation cannot mistake an empty
# build argument for a runtime value.
RUN UPLOAD_LIMIT_PARITY_SERVER_MB="${MAX_UPLOAD_MB}" env -u MAX_UPLOAD_MB npm run build
# Nothing uploads here, so browser maps (only built when SENTRY_ORG/SENTRY_PROJECT are set) must
# not reach the runner stage, which copies .next and would serve them publicly. A separate RUN
# keeps the build line exactly as scripts/check-upload-limit-parity.mjs expects; the build stage
# is never published, and the runner stage only copies the pruned .next.
RUN find .next/static -name '*.map' -delete

FROM node-base AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY scripts/check-node-engine.cjs scripts/check-node-engine.cjs
COPY scripts/install-git-hooks.mjs scripts/install-git-hooks.mjs
COPY scripts/check-installed-lock-parity.mjs scripts/check-installed-lock-parity.mjs
RUN for attempt in 1 2 3; do \
      npm ci --omit=dev --ignore-scripts --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 && break; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      sleep $((attempt * 10)); \
    done

FROM app-runtime-base AS runner
COPY --from=app-node-runtime-base /usr/local/bin/node /usr/local/bin/node
COPY --from=app-node-runtime-base /usr/bin/dash /bin/sh
COPY --from=app-node-runtime-base /tmp/app-runtime-dash.status /var/lib/dpkg/status.d/dash
COPY --from=app-node-runtime-base /usr/share/doc/dash/copyright /usr/share/doc/dash/copyright
# Overlay the Debian-fixed libzstd1 and OpenSSL libraries onto distroless and
# replace their package inventory so Trivy sees the patched versions
# (CVE-2026-124851, CVE-2026-107494, CVE-2026-124709).
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/libzstd.so.1.5.7 /usr/lib/x86_64-linux-gnu/libzstd.so.1.5.7
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/libzstd.so.1 /usr/lib/x86_64-linux-gnu/libzstd.so.1
COPY --from=app-node-runtime-base /tmp/app-runtime-libzstd1.status /var/lib/dpkg/status.d/libzstd1
COPY --from=app-node-runtime-base /usr/share/doc/libzstd1/copyright /usr/share/doc/libzstd1/copyright
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/libssl.so.3
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /usr/lib/x86_64-linux-gnu/libcrypto.so.3
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/engines-3/ /usr/lib/x86_64-linux-gnu/engines-3/
COPY --from=app-node-runtime-base /tmp/app-runtime-libssl3t64.status /var/lib/dpkg/status.d/libssl3t64
COPY --from=app-node-runtime-base /usr/share/doc/libssl3t64/copyright /usr/share/doc/libssl3t64/copyright
COPY --from=app-node-runtime-base /usr/lib/x86_64-linux-gnu/ossl-modules/legacy.so /usr/lib/x86_64-linux-gnu/ossl-modules/legacy.so
COPY --from=app-node-runtime-base /tmp/app-runtime-openssl-provider-legacy.status /var/lib/dpkg/status.d/openssl-provider-legacy
COPY --from=app-node-runtime-base /usr/share/doc/openssl-provider-legacy/copyright /usr/share/doc/openssl-provider-legacy/copyright
COPY --from=app-node-runtime-base /etc/passwd /etc/passwd
COPY --from=app-node-runtime-base /etc/group /etc/group
COPY --from=app-node-runtime-base --chown=1000:1000 /tmp/app-runtime-home/ /home/node/
WORKDIR /app
ARG RAILWAY_GIT_COMMIT_SHA=
ARG GITHUB_SHA=
ARG SOURCE_COMMIT_SHA=
ARG COMMIT_SHA=
ARG SENTRY_RELEASE=
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOME=/home/node
ENV RAILWAY_GIT_COMMIT_SHA=${RAILWAY_GIT_COMMIT_SHA}
ENV COMMIT_SHA=${COMMIT_SHA}
ENV SENTRY_RELEASE=${SENTRY_RELEASE}
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
# From the build stage, not the build context: `stamp-service-worker.mjs` rewrites
# public/sw.js during the build so the file's bytes differ per release, and a plain
# `COPY public` would take the unstamped original straight from the context and silently
# undo it. The runtime image must carry the artifact the build actually produced.
COPY --from=build /app/public ./public
COPY --from=build /app/src/lib/security-headers.ts ./src/lib/security-headers.ts
COPY --from=build /app/src/lib/observability/sentry-release.ts ./src/lib/observability/sentry-release.ts
COPY --from=build /app/src/lib/supabase/project.ts ./src/lib/supabase/project.ts
COPY --from=build /app/src/components/therapy-compass/data/generated-assets.ts ./src/components/therapy-compass/data/generated-assets.ts
COPY --from=build /app/src/data/therapy-catalogue-assets.ts ./src/data/therapy-catalogue-assets.ts
# Railway deploy pre-deploy gate (docs/worker-deploy-runbook.md §0): blocks/
# observes this service's deploy until migrations this build expects are live.
COPY --from=build /app/deploy/expected-migrations.json ./deploy/expected-migrations.json
COPY --from=build /app/deploy/release-identity.json ./deploy/release-identity.json
COPY --from=build /app/scripts/deploy/await-migrations.mjs ./scripts/deploy/await-migrations.mjs
COPY --from=build /app/scripts/deploy/migration-versions.mjs ./scripts/deploy/migration-versions.mjs
COPY package.json next.config.ts ./
USER node
EXPOSE 3000
LABEL org.opencontainers.image.source="https://github.com/BigSimmo/PsychSift"
LABEL org.opencontainers.image.title="PsychSift app tier"
LABEL org.opencontainers.image.description="Next.js 16 app tier for the PsychSift medical guideline RAG knowledge base"
LABEL org.opencontainers.image.licenses="UNLICENSED"
STOPSIGNAL SIGTERM
# /api/health is the app's own ops health route.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Bypass scripts/dev-free-port.mjs (a local-dev port picker): a container has
# exactly one app, so bind 0.0.0.0 on $PORT directly.
# Next's production CLI reads PORT itself (default 3000), preserving Railway's
# selected port while making Node PID 1 without a shell wrapper.
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
