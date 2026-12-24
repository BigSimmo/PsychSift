/**
 * What the sign-off tools can honestly say about WHO signed, shared by `clinical:review`,
 * `therapy:review` and `rules:sign`.
 *
 * None of them can prove identity. The confirmation code is a check that the signer is on the
 * right text (and that the text has not changed); it is printed for whoever is at the prompt, so
 * it says nothing about who that is. Two things follow:
 *
 * - `assertNotAgentSession` refuses to write when the environment says an AI agent or a CI job
 *   started the shell. It catches an agent working normally. It is not a security boundary: a
 *   process that sets out to clear its own environment gets past it. There is no override flag.
 * - every sign-off made with any of the three adds a line to SIGN_OFF_LOG_PATH that binds the typed name to
 *   the exact content hash and states that the identity was not proven.
 *
 * Only the owner signs clinical content: docs/agents/clinical-sign-off.md.
 */
import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Variables that agent hosts and CI runners set in the shells they start. Settings a person may
 * export in their own terminal (CODEX_HOME, ANTHROPIC_API_KEY, TERM_PROGRAM) are left out.
 */
export const AGENT_ENVIRONMENT_MARKERS = Object.freeze([
  "AI_AGENT",
  "ANTIGRAVITY_AGENT",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_REMOTE",
  "CLAUDE_CODE_SESSION_ID",
  "CODEX_CI",
  "CODEX_CLOUD",
  "CODEX_SANDBOX",
  "CODEX_SANDBOX_NETWORK_DISABLED",
  "CODEX_THREAD_ID",
  "CURSOR_AGENT",
  "GEMINI_CLI",
  "CI",
  "GITHUB_ACTIONS",
]);

const isSet = (value) => typeof value === "string" && !["", "0", "false"].includes(value.trim().toLowerCase());

/** @param {Record<string, string | undefined>} [env] */
export function agentEnvironmentMarkers(env = process.env) {
  return AGENT_ENVIRONMENT_MARKERS.filter((name) => isSet(env[name]));
}

/** @param {Record<string, string | undefined>} [env] */
export function assertNotAgentSession(env = process.env) {
  const found = agentEnvironmentMarkers(env);
  if (found.length === 0) return;
  throw new Error(
    `This terminal was started by an AI agent or an automated job (${found.join(", ")} is set), so sign-off is refused. ` +
      "Only the clinical owner may sign. Owner: open your own terminal window, outside any AI tool, and run the command there.",
  );
}

/** Shown before the first question, so the signer knows what the record will and will not prove. */
export const IDENTITY_NOTICE =
  "IDENTITY: this tool cannot check who is typing. The sign-off is recorded as a typed name, identity not proven.";

export const SIGN_OFF_LOG_PATH = "data/clinical-sign-off-log.jsonl";

/**
 * @param {string} kind
 * @param {string} code
 * @param {{ reviewedBy: string, reviewedAt: string, reviewedContentSha256: string }} reviewed
 * @param {"single" | "walk" | "batch" | "rules"} mode
 */
export function signOffLogEntry(kind, code, reviewed, mode) {
  return {
    kind,
    code,
    contentSha256: reviewed.reviewedContentSha256,
    typedName: reviewed.reviewedBy,
    signedAt: reviewed.reviewedAt,
    mode,
    identityProven: false,
    identityNote: "Name typed at an interactive terminal. The tool did not and cannot verify who typed it.",
  };
}

/** Append-only: earlier lines are never rewritten. */
export function appendSignOffLog(root, entries) {
  if (entries.length === 0) return;
  const path = join(root, SIGN_OFF_LOG_PATH);
  mkdirSync(dirname(path), { recursive: true });
  const joiner = existsSync(path) && !/(^|\n)$/.test(readFileSync(path, "utf8")) ? "\n" : "";
  const descriptor = openSync(path, "a");
  try {
    appendFileSync(descriptor, `${joiner}${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Logs sign-offs that are already saved, so a log that cannot be written is reported, never thrown.
 *
 * @param {string} root
 * @param {ReturnType<typeof signOffLogEntry>[]} entries
 * @param {(message: string) => void} warn
 */
export function logSavedSignOffs(root, entries, warn) {
  try {
    appendSignOffLog(root, entries);
  } catch {
    warn(`Warning: the sign-off was saved, but ${SIGN_OFF_LOG_PATH} could not be updated. Tell Claude.`);
  }
}
