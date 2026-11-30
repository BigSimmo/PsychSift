/**
 * daily-health-summary — one rolling GitHub issue, refreshed at 7 am Perth time every day, with
 * one @mention, in place of separate phone alerts from every monitor (owner decision 2026-10-21,
 * docs/decisions/2026-10-21-one-daily-health-summary.md).
 *
 * The monitors keep running and keep their own labelled issue for detail. This module only reads
 * them: the latest run of each workflow and whether its labelled issue is open or recently
 * updated. It never reruns a check and never calls a provider.
 *
 * The repository is public, so the summary holds statuses, counts, dates and links only. It never
 * copies an issue title, an issue body or error text, apart from the ops digest's two status words,
 * which are read through an allow-list.
 */

export const SUMMARY_LABEL = "daily-health-summary";
export const SUMMARY_TITLE = "Daily health summary";
export const SUMMARY_MARKER = "<!-- daily-health-summary:v1 -->";
export const PERTH_TIME_ZONE = "Australia/Perth";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * Every check the summary reports, in the order it prints them.
 *
 * `issue` says how the check's labelled issue signals trouble:
 * - `open`: the workflow closes its issue on the next green run, so an open issue is a live failure.
 * - `recent`: the issue is reused and never closed by the workflow, so the workflow's own
 *   activity inside `recentHours` is the signal: the bot opening the issue or commenting on it.
 *   Not the issue's `updated_at`, which any comment moves in this public repository.
 *   With `clearedBySuccess`, the workflow only posts when its run fails, so a later successful
 *   run clears the trouble rather than leaving it standing for the whole window. Only a run from
 *   one of the `clearedBy` triggers counts: those are the runs that would have posted had they
 *   failed, so a dry run or a manual run cannot hide a standing alert.
 * - `digest`: the ops digest's rolling issue, whose body carries the service status and alert state.
 *
 * `maxAgeHours` is how long the workflow may go without a completed run before the summary calls
 * it stale. A monitor that has stopped running must never read as healthy. `null` means the
 * workflow runs on events rather than a schedule, or ships switched off, so silence is normal.
 */
export const SUMMARY_SOURCES = [
  {
    key: "live-site",
    name: "Live site",
    workflow: "live-domain-monitor.yml",
    label: "live-monitor-failure",
    issue: "open",
    onTrouble: "red",
    trouble: "is failing its checks",
    maxAgeHours: 13,
  },
  {
    key: "answers",
    name: "Answer health",
    workflow: "ops-digest.yml",
    label: "ops-digest",
    issue: "digest",
    maxAgeHours: 25,
  },
  {
    key: "errors",
    name: "New errors (Sentry)",
    workflow: "sentry-alerts.yml",
    label: "sentry-production-alert",
    issue: "recent",
    recentHours: 24,
    onTrouble: "amber",
    trouble: "new error types in the last 24 hours",
    maxAgeHours: 3,
  },
  {
    key: "data-separation",
    name: "Staging data separation",
    workflow: "staging-tenancy.yml",
    label: "staging-tenancy-failure",
    issue: "open",
    onTrouble: "red",
    trouble: "the two-user separation test is failing",
    maxAgeHours: 26,
  },
  {
    key: "database",
    name: "Live database drift",
    workflow: "live-drift.yml",
    label: "live-drift-failure",
    issue: "open",
    onTrouble: "red",
    trouble: "the live database does not match the repository",
    maxAgeHours: 8 * 24 + 2,
  },
  {
    key: "uploads",
    name: "Upload queue",
    workflow: "ingestion-autopilot.yml",
    label: "ingestion-autopilot",
    issue: "recent",
    recentHours: 24,
    onTrouble: "amber",
    trouble: "stuck or recoverable uploads were found",
    maxAgeHours: 13,
  },
  {
    key: "ci-main",
    name: "CI on main",
    workflow: "ci.yml",
    label: "main-ci-failure",
    issue: "open",
    onTrouble: "red",
    trouble: "checks on main are failing",
    // Amber, not red, when the only outstanding checks are the cross-browser legs or the advisory
    // visual baselines (readMainCiOutstanding). Those legs are continue-on-error on main and
    // block nothing. Before this, one flaky Safari tablet leg kept the summary red for days
    // (22-24 Oct 2026) while every required check passed, which teaches the reader to skip red.
    advisory: {
      when: (issue) => readMainCiOutstanding(issue).advisoryOnly,
      onTrouble: "amber",
      trouble: "only the extra browser tests or the advisory screenshot checks are failing; the required checks pass",
    },
    maxAgeHours: null,
  },
  {
    key: "canary",
    name: "Weekly answer canary",
    workflow: "eval-canary.yml",
    label: "eval-canary",
    issue: "recent",
    recentHours: 8 * 24,
    clearedBySuccess: true,
    clearedBy: ["schedule", "repository_dispatch"],
    onTrouble: "red",
    trouble: "the last weekly canary failed",
    maxAgeHours: 8 * 24 + 2,
  },
  {
    // Ships inert behind REINDEX_REAPER_ENABLED, so a missing run is not stale. Once armed, its
    // weekly scheduled probe posts here when it finds abandoned rows or cannot run.
    key: "reindex",
    name: "Reindex clean-up probe",
    workflow: "reindex-reaper.yml",
    label: "reindex-reaper",
    issue: "recent",
    recentHours: 8 * 24,
    clearedBySuccess: true,
    clearedBy: ["schedule"],
    onTrouble: "amber",
    trouble: "the weekly probe found abandoned reindex rows or could not run",
    maxAgeHours: null,
  },
  {
    key: "docker-image",
    name: "Docker images & Trivy",
    workflow: "docker-image.yml",
    branch: "main",
    label: null,
    issue: "run",
    onTrouble: "red",
    trouble: "the daily Docker image build or Trivy scan failed",
    maxAgeHours: 26,
  },
  {
    key: "learning-directory",
    name: "WA learning directory",
    workflow: "learning-directory-weekly.yml",
    branch: "main",
    label: "learning-directory-weekly",
    issue: "run",
    onTrouble: "amber",
    trouble: "the weekly WA learning directory report failed",
    maxAgeHours: 8 * 24 + 2,
  },
  {
    key: "source-watch",
    name: "Clinical source watch",
    workflow: "source-watch.yml",
    branch: "main",
    label: "source-watch",
    issue: "run",
    onTrouble: "amber",
    trouble: "the weekly clinical source watch failed",
    maxAgeHours: 8 * 24 + 2,
  },
];

/** Weekly reports linked on Mondays. Report-only: none of them changes the day's status. */
export const MONDAY_REPORTS = [
  { name: "Dependency report", label: "dependency-report" },
  { name: "Bundle size report", label: "bundle-budget-refresh" },
  { name: "Organisation report", label: "organisation-weekly" },
  { name: "Answer feedback counts", workflow: "answer-feedback-weekly.yml" },
  { name: "WA learning directory", label: "learning-directory-weekly" },
  { name: "Clinical source watch", label: "source-watch" },
];

const STATUS_RANK = { green: 0, amber: 1, red: 2 };
const STATUS_WORD = { green: "🟢 Green", amber: "🟠 Amber", red: "🔴 Red" };
const DIGEST_STATUS = new Set(["ok", "degraded", "unreachable", "unknown"]);
const DIGEST_SEVERITY = new Set(["none", "unknown", "warning", "page"]);
const FAILED_RUN_CONCLUSIONS = new Set(["failure", "timed_out", "action_required", "cancelled", "startup_failure"]);

function time(value) {
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : null;
}

function issueLink(issue) {
  return Number.isInteger(issue?.number) && typeof issue?.html_url === "string"
    ? `[#${issue.number}](${issue.html_url})`
    : "";
}

function age(ms) {
  if (ms < HOUR) return "under an hour";
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} hours`;
  return `${Math.round(ms / DAY)} days`;
}

const MAIN_CI_PENDING_PATTERN = /<!-- main-ci-pending:v1:([^\s]*) -->/;
// Named matrix legs only, such as "release-browser-matrix (webkit, tablet, 3, 4)". The bare aggregate and
// "release-browser-matrix (unidentified checks; manual review required)" do not match, so they stay red.
const ADVISORY_MAIN_CI_JOB = /^(?:release-browser-matrix \([\w-]+(?:, [\w-]+)*\)|Visual baselines \(advisory\))$/;

/**
 * Reads the outstanding-check list that `ci.yml` writes into the main-failure issue as a
 * `main-ci-pending:v1` marker, and says whether every outstanding check is advisory: a
 * cross-browser matrix leg or the advisory visual baselines. Fails closed: an issue the workflow
 * bot did not write, a missing or unreadable marker, an empty list, or any other job name means
 * not advisory, so the check stays red. Only job names are read; nothing is copied out.
 *
 * @param {LabelledIssue | null | undefined} issue
 */
export function readMainCiOutstanding(issue) {
  if (issue?.user?.login !== WORKFLOW_BOT) return { advisoryOnly: false };
  const match = MAIN_CI_PENDING_PATTERN.exec(String(issue.body ?? ""));
  if (!match) return { advisoryOnly: false };
  let entries;
  try {
    entries = JSON.parse(decodeURIComponent(match[1]));
  } catch {
    return { advisoryOnly: false };
  }
  if (!Array.isArray(entries) || entries.length === 0) return { advisoryOnly: false };
  const advisoryOnly = entries.every(
    (entry) => typeof entry?.name === "string" && ADVISORY_MAIN_CI_JOB.test(entry.name.trim()),
  );
  return { advisoryOnly };
}

/** Reads the two status words the ops digest writes into its rolling issue, through allow-lists. */
export function readDigestState(body) {
  const text = String(body ?? "");
  const statusMatch = text.match(/\*\*Service readiness:\*\*\s*\S+\s+([a-z]+)/);
  const severityMatch = text.match(/\*\*Alert state:\*\*\s*([a-z]+)\s*\((\d+)\)/);
  const status = DIGEST_STATUS.has(statusMatch?.[1]) ? statusMatch[1] : "unknown";
  const severity = DIGEST_SEVERITY.has(severityMatch?.[1]) ? severityMatch[1] : "unknown";
  const count = severityMatch ? Number(severityMatch[2]) : null;
  // The digest's low-volume note (scripts/ops-digest.mjs renderAnswerWindow): too few answers for
  // the rate rules to run.
  const lowVolume = /Fewer than \d+ answers: [^\n]*not judged/.test(text);
  return { status, severity, count, lowVolume };
}

/**
 * @typedef {{ updated_at?: string, run_started_at?: string, created_at?: string, html_url?: string, conclusion?: string | null, event?: string }} WorkflowRun
 * @typedef {{ number?: number, html_url?: string, state?: string, updated_at?: string, created_at?: string, user?: { login?: string } | null, body?: string | null }} LabelledIssue
 * @typedef {{ key: string, name: string, status: "green" | "amber" | "red", detail: string, link: string }} Assessment
 */

/**
 * One line for one check. `latestRun` is the newest completed run of its workflow (or null),
 * `issue` the newest issue carrying its label (open first, or null), `recentMarkers` how many
 * report markers the workflow's bot posted inside the recent window (Sentry only), and
 * `botActivityAt` when the bot last opened or commented on the issue (`recent` checks only), and
 * `clearingRun` the newest completed run from one of the source's `clearedBy` triggers (or null).
 * A later run from any other trigger neither clears an alert nor brings a cleared one back.
 *
 * @param {(typeof SUMMARY_SOURCES)[number]} source
 * @param {{ latestRun?: WorkflowRun | null, issue?: LabelledIssue | null, recentMarkers?: number | null, botActivityAt?: string | null, clearingRun?: WorkflowRun | null, now: string }} inputs
 * @returns {Assessment}
 */
export function assessSource(
  source,
  { latestRun = null, issue = null, recentMarkers = null, botActivityAt = null, clearingRun = null, now },
) {
  const nowMs = time(now) ?? Date.now();
  const link = issueLink(issue);
  const runAt = time(latestRun?.updated_at ?? latestRun?.run_started_at ?? latestRun?.created_at);
  const stale = source.maxAgeHours !== null && (runAt === null || nowMs - runAt > source.maxAgeHours * HOUR);
  const staleText =
    runAt === null
      ? "has no completed run on record, so it cannot be called healthy"
      : `has not run for ${age(nowMs - runAt)}, so it cannot be called healthy`;

  let status = "green";
  let detail = "all clear";

  if (source.issue === "open" && issue?.state === "open") {
    const advisory = source.advisory?.when(issue) === true;
    status = advisory ? source.advisory.onTrouble : source.onTrouble;
    detail = advisory ? source.advisory.trouble : source.trouble;
  } else if (source.issue === "recent" && issue) {
    const active = time(botActivityAt);
    const clearedAt = time(clearingRun?.updated_at ?? clearingRun?.run_started_at ?? clearingRun?.created_at);
    const cleared =
      source.clearedBySuccess === true &&
      clearingRun?.conclusion === "success" &&
      (source.clearedBy ?? []).includes(clearingRun?.event ?? "") &&
      active !== null &&
      clearedAt !== null &&
      clearedAt > active;
    const recent = !cleared && active !== null && nowMs - active <= source.recentHours * HOUR && issue.state === "open";
    if (recent) {
      status = source.onTrouble;
      detail =
        Number.isInteger(recentMarkers) && recentMarkers > 0 ? `${recentMarkers} ${source.trouble}` : source.trouble;
    }
  } else if (source.issue === "digest") {
    const digest = readDigestState(issue?.body);
    if (!issue) {
      status = "red";
      detail = "no digest has been published";
    } else if (digest.severity === "page") {
      status = "red";
      detail = `answers at page level (${digest.count ?? "?"} alerts), service ${digest.status}`;
    } else if (digest.status !== "ok" || digest.severity === "warning") {
      status = "amber";
      detail = `service ${digest.status}, alert state ${digest.severity}`;
    } else if (digest.severity === "unknown") {
      detail = "service ok, no answered queries to judge";
    } else if (digest.lowVolume) {
      // Under the minimum count the rate rules do not run, so "within limits" would overstate it
      // (audit EM-N2, 24 Oct 2026).
      detail = "service ok, too few answers to judge quality";
    } else {
      detail = "service ok, answers within limits";
    }
  } else if (source.issue === "run") {
    if (latestRun && FAILED_RUN_CONCLUSIONS.has(latestRun.conclusion ?? "")) {
      status = source.onTrouble;
      detail = `${source.trouble} (${latestRun.conclusion})`;
    }
  }

  if (stale) {
    detail = status === "green" ? staleText : `${staleText}; last known: ${detail}`;
    status = "red";
  }
  const runLink = !link && latestRun?.html_url && status !== "green" ? `[latest run](${latestRun.html_url})` : link;
  return /** @type {Assessment} */ ({ key: source.key, name: source.name, status, detail, link: runLink });
}

/** Worst status across the checks. */
export function overallStatus(assessments) {
  return assessments.reduce(
    (worst, item) => (STATUS_RANK[item.status] > STATUS_RANK[worst] ? item.status : worst),
    "green",
  );
}

/** "Wednesday 22 October 2026" and the weekday, in Perth time. */
export function perthDate(now) {
  const date = new Date(time(now) ?? Date.now());
  const label = new Intl.DateTimeFormat("en-AU", {
    timeZone: PERTH_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
  const weekday = new Intl.DateTimeFormat("en-AU", { timeZone: PERTH_TIME_ZONE, weekday: "long" }).format(date);
  return { label: label.replace(",", ""), weekday };
}

function safeLine(value) {
  if (typeof value !== "string") return null;
  const line = value.replace(/[\r\n]+/g, " ").trim();
  return line ? line.slice(0, 300) : null;
}

/**
 * The summary as Markdown. `answerLines` are the answer quality and answer speed lines that the
 * answer quality work fills in (scripts/lib/daily-health-summary-answer-lines.mjs); a missing line
 * prints "Not measured yet". `mondayReports` are `{ name, link }` pairs, shown on Mondays only.
 *
 * @param {{
 *   now: string,
 *   assessments: Assessment[],
 *   answerLines?: { quality?: string | null, speed?: string | null },
 *   mondayReports?: Array<{ name: string, link: string }>,
 *   runUrl?: string,
 * }} inputs
 */
export function renderDailyHealthSummary({ now, assessments, answerLines = {}, mondayReports = [], runUrl = "" }) {
  const { label, weekday } = perthDate(now);
  const overall = overallStatus(assessments);
  const needsYou = assessments.filter((item) => item.status !== "green");
  const lines = [];
  lines.push(`## ${STATUS_WORD[overall]}: ${label}`, "");
  if (needsYou.length === 0) {
    lines.push("Nothing needs you today.");
  } else {
    lines.push(`${needsYou.length === 1 ? "One thing needs" : `${needsYou.length} things need`} a look today:`, "");
    for (const item of needsYou) lines.push(`- **${item.name}:** ${item.detail}${item.link ? ` (${item.link})` : ""}`);
  }
  lines.push("", "### Every check", "", "| Check | Status | Detail |", "| --- | --- | --- |");
  for (const item of assessments) {
    lines.push(`| ${item.name} | ${STATUS_WORD[item.status]} | ${item.detail}${item.link ? ` ${item.link}` : ""} |`);
  }
  lines.push(
    "",
    "### Answers",
    "",
    `- **Answer quality:** ${safeLine(answerLines.quality) ?? "Not measured yet"}`,
    `- **Answer speed:** ${safeLine(answerLines.speed) ?? "Not measured yet"}`,
  );
  if (weekday === "Monday" && mondayReports.length > 0) {
    lines.push("", "### Monday reports", "");
    for (const report of mondayReports) lines.push(`- ${report.name}: ${report.link || "no report found"}`);
  }
  lines.push(
    "",
    "Only two things still push to your phone straight away: the live site going down, and answers failing",
    "at page level. Everything else waits for this summary.",
  );
  if (runUrl) lines.push("", `Run: ${runUrl}`);
  lines.push(SUMMARY_MARKER);
  return { overall, body: lines.join("\n") };
}

async function newestCompletedRun(github, owner, repo, workflow, branch) {
  try {
    const { data } = await github.rest.actions.listWorkflowRuns({
      owner,
      repo,
      workflow_id: workflow,
      status: "completed",
      per_page: 1,
      ...(branch ? { branch } : {}),
    });
    return data.workflow_runs?.[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Run titles that mark a shortened or experimental run (eval-canary.yml's run-name). Such a run
 * can pass without testing what the weekly run tests, so it never clears an alert (audit EM-N3).
 */
const TRIAL_RUN_TITLE = /\btrial run\b/i;

/** The newest completed, non-trial run from one of `events`, looking back over the last 20 runs. */
async function newestCompletedRunFrom(github, owner, repo, workflow, events) {
  try {
    const { data } = await github.rest.actions.listWorkflowRuns({
      owner,
      repo,
      workflow_id: workflow,
      status: "completed",
      per_page: 20,
    });
    return (
      data.workflow_runs?.find(
        (run) => events.includes(run.event) && !TRIAL_RUN_TITLE.test(String(run.display_title ?? "")),
      ) ?? null
    );
  } catch {
    return null;
  }
}

/** Open issues carrying `label`, newest first (a workflow may keep more than one alert thread). */
async function openIssues(github, owner, repo, label) {
  const { data } = await github.rest.issues.listForRepo({
    owner,
    repo,
    labels: label,
    state: "open",
    sort: "updated",
    direction: "desc",
    per_page: 10,
  });
  return data;
}

/**
 * For a `recent` check, the open issue the workflow's bot posted on most recently. The canary
 * keeps two alert threads (a missed threshold and a run that did not finish), so reading only the
 * newest-updated one could hide the other (audit EM-N5, 24 Oct 2026). Falls back to the newest
 * issue, open or closed, when no open one has bot activity in the window.
 */
async function mostRecentlyAlertedIssue(github, owner, repo, label, sinceMs) {
  let best = { issue: null, activity: { botActivityAt: null, markers: null } };
  for (const candidate of await openIssues(github, owner, repo, label)) {
    const activity = await botActivitySince(github, owner, repo, candidate, sinceMs);
    if (activity.botActivityAt !== null && (best.activity.botActivityAt ?? "") < activity.botActivityAt) {
      best = { issue: candidate, activity };
    }
  }
  if (best.issue) return best;
  const issue = await newestIssue(github, owner, repo, label);
  return { issue, activity: await botActivitySince(github, owner, repo, issue, sinceMs) };
}

async function newestIssue(github, owner, repo, label) {
  for (const state of ["open", "closed"]) {
    const { data } = await github.rest.issues.listForRepo({
      owner,
      repo,
      labels: label,
      state,
      sort: "updated",
      direction: "desc",
      per_page: 1,
    });
    if (data.length > 0) return data[0];
  }
  return null;
}

/** The account the monitor workflows post as. Only its activity counts, as in sentry-alerts.yml. */
const WORKFLOW_BOT = "github-actions[bot]";

/**
 * The workflow's own activity on an open `recent` issue inside the window: when it last opened or
 * commented on the issue, and how many Sentry report markers its comments carry. Anyone can
 * comment on these issues in a public repository, so other comments neither make a quiet check
 * amber nor add to the count.
 */
async function botActivitySince(github, owner, repo, issue, sinceMs) {
  if (!issue || issue.state !== "open") return { botActivityAt: null, markers: null };
  const { data } = await github.rest.issues.listComments({
    owner,
    repo,
    issue_number: issue.number,
    since: new Date(sinceMs).toISOString(),
    per_page: 100,
  });
  const ours = data.filter(
    (comment) => comment.user?.login === WORKFLOW_BOT && (time(comment.created_at) ?? -Infinity) >= sinceMs,
  );
  const times = ours.map((comment) => time(comment.created_at)).filter((value) => value !== null);
  if (issue.user?.login === WORKFLOW_BOT && time(issue.created_at) !== null) times.push(time(issue.created_at));
  let markers = 0;
  for (const comment of ours) markers += String(comment.body ?? "").match(/<!-- sentry-issue:\d+ -->/g)?.length ?? 0;
  const latest = times.length > 0 ? Math.max(...times) : null;
  return { botActivityAt: latest === null ? null : new Date(latest).toISOString(), markers };
}

/**
 * Reads every check through the GitHub REST client that actions/github-script provides.
 *
 * @param {{ github: any, owner: string, repo: string, now: string }} inputs
 * @returns {Promise<Assessment[]>}
 */
export async function collectAssessments({ github, owner, repo, now }) {
  const nowMs = time(now) ?? Date.now();
  /** @type {Assessment[]} */
  const assessments = [];
  for (const source of SUMMARY_SOURCES) {
    try {
      const [latestRun, { issue, activity }] = await Promise.all([
        newestCompletedRun(github, owner, repo, source.workflow, source.branch),
        !source.label
          ? Promise.resolve({ issue: null, activity: { botActivityAt: null, markers: null } })
          : source.issue === "recent"
            ? mostRecentlyAlertedIssue(github, owner, repo, source.label, nowMs - source.recentHours * HOUR)
            : newestIssue(github, owner, repo, source.label).then((found) => ({
                issue: found,
                activity: { botActivityAt: null, markers: null },
              })),
      ]);
      const recentMarkers = source.key === "errors" ? activity.markers : null;
      const clearingRun = source.clearedBySuccess
        ? await newestCompletedRunFrom(github, owner, repo, source.workflow, source.clearedBy ?? [])
        : null;
      assessments.push(
        assessSource(source, {
          latestRun,
          issue,
          recentMarkers,
          botActivityAt: activity.botActivityAt,
          clearingRun,
          now,
        }),
      );
    } catch {
      assessments.push({ key: source.key, name: source.name, status: "red", detail: "could not be read", link: "" });
    }
  }
  return assessments;
}

/** Monday report links: the newest labelled issue, or the newest run for a workflow-only report. */
export async function collectMondayReports({ github, owner, repo }) {
  const reports = [];
  for (const report of MONDAY_REPORTS) {
    try {
      if (report.label) {
        const issue = await newestIssue(github, owner, repo, report.label);
        reports.push({ name: report.name, link: issueLink(issue) });
      } else {
        const run = await newestCompletedRun(github, owner, repo, report.workflow);
        reports.push({ name: report.name, link: run?.html_url ? `[latest run](${run.html_url})` : "" });
      }
    } catch {
      reports.push({ name: report.name, link: "" });
    }
  }
  return reports;
}
