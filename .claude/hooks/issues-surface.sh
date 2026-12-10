#!/usr/bin/env bash
# Claude uses the same portable, read-only SessionStart summary as Codex.
exec node "$(dirname "$0")/issues-surface.mjs"
