#!/usr/bin/env node
/**
 * scripts/resolve-staging-deployment.mjs
 *
 * Decides which commit the staging tenancy harness may prove, before the harness creates any
 * client or fixture. Read-only: one `GET /api/health` per poll against the staging app, plus
 * local `git` reads. It never deploys, writes or calls a provider.
 *
 * WHY. The harness compares the staging app's self-reported commit with the commit it checked
 * out. Railway redeploys staging only when a push changes a file in `railway.app.json`
 * watchPatterns, so after any documentation-only merge staging runs an older commit than main
 * HEAD and an exact comparison can never pass on a schedule. Every nightly run from at least
 * 2026-09-14 to 2026-10-20 stopped there, so the On Call and Roster probes never ran (#3113).
 *
 * RELATIONS
 *   exact       — staging reports the checkout commit.
 *   equivalent  — staging reports an ancestor of the checkout and nothing between them changes a
 *                 file the app service watches, so the deployed app is built from the same inputs.
 *                 Only allowed with `--allow-equivalent` (the nightly and the main-push gate).
 *   stale       — an app-affecting change is waiting and staging has not deployed it. Polled
 *                 until `--wait-seconds` runs out, then reported as its own clear failure.
 *   superseded  — staging already runs a NEWER commit whose app files differ from the checkout's.
 *                 The nightly (`--superseded-ok`) records no proof and leaves the newer revision to its own run.
 *                 The main-push gate fails it at once, so this commit's live deploy is held until
 *                 the newer commit's own gate run passes; nothing is released unproven. (A newer
 *                 commit with the same app files is `equivalent`.) A strict proof fails.
 *   unrelated   — staging reports a commit on neither side of the checkout's history.
 *   unavailable — staging identity or its Git history could not be established before the deadline.
 *
 * A dispatched release proof stays strict (exact only), as docs/staging-tenancy-release-evidence.md
 * requires.
 *
 * Env: CROSS_TENANT_STAGING_APP_URL (https origin, never psychiatry.tools),
 *      CROSS_TENANT_CHECKOUT_COMMIT_SHA (full SHA). Writes `deployed_sha` and `relation` to
 *      $GITHUB_OUTPUT when set. Exit 0 on exact/equivalent (and superseded with --superseded-ok), 1 otherwise.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { isDirectEntrypoint } from "./lib/is-entrypoint.mjs";
import { deployTriggeringFiles } from "./lib/railway-watch-patterns.mjs";

const PRODUCTION_APP_HOST = "psychiatry.tools";
const SHA = /^[a-f0-9]{40}$/;
const PROBE_TIMEOUT_MS = 30_000;
const DEPLOYMENT_CONFIG = "railway.app.json";

function validWatchPatterns(patterns) {
  return (
    Array.isArray(patterns) &&
    patterns.some((p) => typeof p === "string" && !p.startsWith("!")) &&
    patterns.every(
      (p) =>
        typeof p === "string" &&
        p === p.trim() &&
        /^!?\/*[^!*?\[\]{}\\/\r\n\t]+(?:\/[^!*?\[\]{}\\/\r\n\t]+)*(?:\/\*\*)?$/u.test(p),
    )
  );
}

/**
 * @param {{
 *   deployedSha: string;
 *   checkoutSha: string;
 *   deployedIsAncestor: boolean;
 *   deployedIsDescendant?: boolean;
 *   changedFiles: readonly string[];
 *   watchPatterns: readonly string[];
 *   allowEquivalent: boolean;
 * }} input
 * @returns {{ relation: "exact" | "equivalent" | "stale" | "superseded" | "unrelated" | "invalid_watch_patterns"; waitingFiles: string[] }}
 */
export function classifyStagingDeployment(input) {
  if (input.deployedSha === input.checkoutSha) return { relation: "exact", waitingFiles: [] };
  if (!input.deployedIsAncestor && !input.deployedIsDescendant) return { relation: "unrelated", waitingFiles: [] };
  if (!validWatchPatterns(input.watchPatterns)) return { relation: "invalid_watch_patterns", waitingFiles: [] };
  // changedFiles is the diff between the two commits, whichever is older.
  const appFiles = deployTriggeringFiles([...input.watchPatterns, DEPLOYMENT_CONFIG], input.changedFiles);
  if (input.deployedIsAncestor) {
    if (appFiles.length === 0 && input.allowEquivalent) return { relation: "equivalent", waitingFiles: [] };
    return { relation: "stale", waitingFiles: appFiles };
  }
  if (appFiles.length === 0 && input.allowEquivalent) return { relation: "equivalent", waitingFiles: [] };
  return { relation: "superseded", waitingFiles: [] };
}

/** @param {string} value */
export function parseStagingAppOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("CROSS_TENANT_STAGING_APP_URL must use https.");
  const host = url.hostname.toLowerCase();
  if (host === PRODUCTION_APP_HOST || host.endsWith(`.${PRODUCTION_APP_HOST}`)) {
    throw new Error("Refusing to read the production application host as staging.");
  }
  return url.origin;
}

function git(args, remaining) {
  const timeout = remaining();
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout });
}

function ensureCommit(sha, remaining) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`], remaining);
  } catch (error) {
    if (error?.status !== 1 && error?.status !== 128) throw error;
    // A shallow checkout may not hold the deployed commit yet; fetch just that object.
    git(["fetch", "--quiet", "--no-tags", "origin", sha], remaining);
  }
}

function isAncestor(ancestor, descendant, remaining) {
  try {
    git(["merge-base", "--is-ancestor", ancestor, descendant], remaining);
    return true;
  } catch (error) {
    if (error?.status === 1) return false;
    throw error;
  }
}

async function readDeployedSha(origin, remaining) {
  const response = await fetch(`${origin}/api/health`, {
    redirect: "error",
    signal: AbortSignal.timeout(Math.min(PROBE_TIMEOUT_MS, remaining())),
  });
  if (!response.ok) throw new Error(`GET /api/health returned ${response.status}.`);
  const body = await response.json();
  const sha = typeof body?.deploymentCommitSha === "string" ? body.deploymentCommitSha.toLowerCase() : "";
  if (!SHA.test(sha)) throw new Error("GET /api/health did not report a full deploymentCommitSha.");
  return sha;
}

/**
 * What a `superseded` result means for this run: the nightly passes it, the main-push gate holds this
 * commit's live deploy (the newer commit's run cannot have finished yet), a strict proof fails it.
 * @param {{ allowEquivalent: boolean; supersededOk: boolean }} options
 * @returns {"pass" | "hold" | "fail"}
 */
export function supersededVerdict(options) {
  if (options.supersededOk) return "pass";
  return options.allowEquivalent ? "hold" : "fail";
}

function parseArgs(argv) {
  const options = { allowEquivalent: false, supersededOk: false, waitSeconds: 0, pollSeconds: 30 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--allow-equivalent") options.allowEquivalent = true;
    else if (arg === "--superseded-ok") options.supersededOk = true;
    else if (arg === "--wait-seconds") options.waitSeconds = Math.max(0, Number(argv[++index]) || 0);
    else if (arg === "--poll-seconds") options.pollSeconds = Math.max(5, Number(argv[++index]) || 30);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function writeOutputs(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")}\n`,
  );
}

export async function inspectStagingDeployment(origin, checkoutSha, allowEquivalent, remaining) {
  let deployedSha = "";
  try {
    deployedSha = await readDeployedSha(origin, remaining);
    ensureCommit(deployedSha, remaining);
    if (deployedSha === checkoutSha) return { deployedSha, relation: "exact", waitingFiles: [] };
    const deployedIsAncestor = isAncestor(deployedSha, checkoutSha, remaining);
    const deployedIsDescendant = !deployedIsAncestor && isAncestor(checkoutSha, deployedSha, remaining);
    if (!deployedIsAncestor && !deployedIsDescendant) {
      const shallow = git(["rev-parse", "--is-shallow-repository"], remaining).trim();
      if (shallow === "true") return { deployedSha, relation: "shallow_history" };
      if (shallow !== "false") return { deployedSha, relation: "unavailable" };
      return { deployedSha, relation: "unrelated", waitingFiles: [] };
    }
    let watchPatterns;
    try {
      const config = git(["cat-file", "blob", `${checkoutSha}:${DEPLOYMENT_CONFIG}`], remaining);
      watchPatterns = JSON.parse(config)?.build?.watchPatterns;
    } catch (error) {
      if (!(error instanceof SyntaxError) && error?.status !== 128) throw error;
    }
    if (!validWatchPatterns(watchPatterns)) return { deployedSha, relation: "invalid_watch_patterns" };
    // List both sides of a move and keep quoted/non-ASCII paths in their original form.
    const changedFiles = git(
      [
        "diff",
        "--name-only",
        "--no-renames",
        "-z",
        deployedIsAncestor ? `${deployedSha}..${checkoutSha}` : `${checkoutSha}..${deployedSha}`,
      ],
      remaining,
    ).split("\0");
    const result = classifyStagingDeployment({
      deployedSha,
      checkoutSha,
      deployedIsAncestor,
      deployedIsDescendant,
      changedFiles,
      watchPatterns,
      allowEquivalent,
    });
    return { deployedSha, ...result };
  } catch {
    return { deployedSha, relation: "unavailable" };
  }
}

export async function pollStagingDeployment(
  probe,
  { waitSeconds, pollSeconds },
  now = () => performance.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const deadline = now() + (waitSeconds ? waitSeconds * 1000 : PROBE_TIMEOUT_MS);
  const remaining = () => {
    const ms = deadline - now();
    if (ms <= 0) throw new Error("Staging comparison deadline reached.");
    return Math.min(PROBE_TIMEOUT_MS, Math.ceil(ms));
  };
  let result;
  do {
    result = await probe(remaining);
    if (!waitSeconds) return result;
    if (!["stale", "unrelated", "unavailable"].includes(result.relation)) return result;
    const pause = Math.min(pollSeconds * 1000, deadline - now());
    if (pause <= 0) return result;
    await sleep(pause);
  } while (now() < deadline);
  return result;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const origin = parseStagingAppOrigin(process.env.CROSS_TENANT_STAGING_APP_URL ?? "");
  const checkoutSha = (process.env.CROSS_TENANT_CHECKOUT_COMMIT_SHA ?? "").toLowerCase();
  if (!SHA.test(checkoutSha)) throw new Error("CROSS_TENANT_CHECKOUT_COMMIT_SHA must be a full commit SHA.");
  const { deployedSha, ...result } = await pollStagingDeployment(
    (remaining) => inspectStagingDeployment(origin, checkoutSha, options.allowEquivalent, remaining),
    options,
  );
  if (result.relation === "exact" || result.relation === "equivalent") {
    console.log(`Staging runs ${deployedSha} (${result.relation} to checkout ${checkoutSha}).`);
    writeOutputs({ deployed_sha: deployedSha, relation: result.relation });
    return 0;
  }
  if (result.relation === "superseded" && supersededVerdict(options) === "pass") {
    // The nightly records no proof for a superseded revision.
    console.log(
      `STAGING_SUPERSEDED: staging already runs ${deployedSha}, newer than ${checkoutSha} with different app files; ` +
        "Separation was not tested in this run. Check the newer revision's harness outcome separately.",
    );
    writeOutputs({ deployed_sha: deployedSha, relation: result.relation });
    return 0;
  }
  writeOutputs({ deployed_sha: deployedSha, relation: result.relation });
  if (result.relation === "unavailable") {
    console.error(
      "STAGING_UNAVAILABLE: could not establish the staging revision and its Git history. Separation was NOT tested.",
    );
  } else if (result.relation === "invalid_watch_patterns") {
    console.error("STAGING_INVALID_WATCH_PATTERNS: app inputs cannot be compared. Separation was NOT tested.");
  } else if (result.relation === "shallow_history") {
    console.error(
      "STAGING_SHALLOW_HISTORY: the checkout cannot establish the staging revision's ancestry. Separation was NOT tested.",
    );
  } else if (result.relation === "unrelated") {
    console.error(`STAGING_UNRELATED: staging runs ${deployedSha}, which is not on the history of ${checkoutSha}.`);
  } else if (result.relation === "superseded" && supersededVerdict(options) === "hold") {
    // The gate cannot infer a proof from the newer commit, so hold this release.
    console.error(
      `STAGING_SUPERSEDED_HELD: staging already runs ${deployedSha}, newer than ${checkoutSha} with different ` +
        "app files. Separation was not tested for this commit, so its live deploy is held; " +
        "the newer commit's own run decides.",
    );
  } else if (result.relation === "superseded") {
    console.error(
      `STAGING_NOT_EXACT: staging runs ${deployedSha}, newer than the exact checkout ${checkoutSha}. ` +
        "Separation was NOT tested.",
    );
  } else if (result.waitingFiles.length === 0) {
    console.error(
      `STAGING_NOT_EXACT: staging runs ${deployedSha}, an earlier commit with the same app inputs. ` +
        `This run requires the exact checkout ${checkoutSha}. Separation was NOT tested.`,
    );
  } else {
    const shown = result.waitingFiles.slice(0, 10).join(", ");
    console.error(
      `STAGING_STALE: staging still runs ${deployedSha}; ${result.waitingFiles.length} watched app file(s) differ ` +
        `from the checkout (${shown}${result.waitingFiles.length > 10 ? ", ..." : ""}). ` +
        "Separation was NOT tested. Check the staging deployments in Railway.",
    );
  }
  return 1;
}

if (isDirectEntrypoint(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
