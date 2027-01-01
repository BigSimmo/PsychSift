import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, test, vi } from "vitest";
import { removePathSync } from "../scripts/retryable-fs.mjs";

import {
  inspectStagingDeployment,
  pollStagingDeployment,
  supersededVerdict,
} from "../scripts/resolve-staging-deployment.mjs";

const scriptDirectory = new URL("../scripts/", import.meta.url);
const resolverSource = new URL("resolve-staging-deployment.mjs", scriptDirectory);

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: vi.fn(),
}));
vi.mock("../scripts/lib/is-entrypoint.mjs", () => ({ isDirectEntrypoint: () => false }));

afterEach(() => {
  vi.mocked(execFileSync).mockReset();
  vi.unstubAllGlobals();
});

const checkout = "1".repeat(40);
const deployed = "2".repeat(40);
const origin = "https://staging.example.invalid";
const appPath = "src/example.mjs";
const railwayConfig = JSON.stringify({ build: { watchPatterns: ["src/**", "!railway.app.json"] } });
const failGit = (status: number | null) => {
  throw Object.assign(new Error("synthetic Git failure"), { status });
};
const health = (sha = deployed) => ({ ok: true, json: async () => ({ deploymentCommitSha: sha }) });

type Fixture = {
  fetch?: (url: string) => Promise<ReturnType<typeof health>>;
  git?: (name: string, args: readonly string[], options: { timeout?: number }) => string;
};

function fixture({ fetch = async () => health(), git = () => "" }: Fixture = {}) {
  vi.stubGlobal("fetch", fetch);
  vi.mocked(execFileSync).mockImplementation((name, args, options) => {
    assert.ok(Array.isArray(args));
    if (args[0] === "cat-file" && args[1] === "blob") {
      assert.equal(args[2], `${checkout}:railway.app.json`);
      return railwayConfig;
    }
    return git(name, args, options ?? {});
  });
}

function inspect(remaining: () => number, allowEquivalent = true) {
  return inspectStagingDeployment(origin, checkout, allowEquivalent, remaining);
}

test("only the normal Git no-ancestor exit establishes an unrelated revision", async () => {
  for (const [status, expected] of [
    [1, "unrelated"],
    [128, "unavailable"],
    [null, "unavailable"],
  ] as const) {
    let checks = 0;
    fixture({
      git: (name, [subcommand]) => {
        assert.equal(name, "git");
        if (subcommand === "merge-base") {
          checks++;
          failGit(status);
        }
        if (subcommand === "rev-parse") return "false\n";
        return "";
      },
    });
    assert.equal((await inspect(() => 250)).relation, expected);
    assert.equal(checks, status === 1 ? 2 : 1);
  }
});

test("a transient health failure and a Git error can recover before the same deadline", async () => {
  let time = 0;
  let polls = 0;
  const gitBudgets: number[] = [];
  fixture({
    fetch: async (url) => {
      assert.equal(url, `${origin}/api/health`);
      polls++;
      if (polls === 1) throw new Error("synthetic transient failure");
      return health(polls === 2 ? deployed : checkout);
    },
    git: (_name, [subcommand], { timeout }) => {
      assert.ok(typeof timeout === "number");
      gitBudgets.push(timeout);
      if (polls === 2 && subcommand === "merge-base") failGit(128);
      return "";
    },
  });
  const result = await pollStagingDeployment(
    inspect,
    { waitSeconds: 3, pollSeconds: 1 },
    () => time,
    async (ms) => {
      time += ms;
    },
  );
  assert.equal(result.relation, "exact");
  assert.equal(polls, 3);
  assert.ok(gitBudgets.every((ms) => ms > 0 && ms <= 2000));
});

test("persistent malformed health stays unavailable and does not initiate a late poll", async () => {
  let time = 0;
  let polls = 0;
  fixture({
    fetch: async () => {
      polls++;
      return health("malformed");
    },
  });
  const result = await pollStagingDeployment(
    inspect,
    { waitSeconds: 2.5, pollSeconds: 1 },
    () => time,
    async (ms) => {
      time += ms;
    },
  );
  assert.deepEqual(result, { deployedSha: "", relation: "unavailable" });
  assert.equal(time, 2500);
  assert.equal(polls, 3);
});

test("stale remains distinct when the deadline ends with a readable older revision", async () => {
  let time = 0;
  fixture({ git: (_name, [subcommand]) => (subcommand === "diff" ? appPath : "") });
  const result = await pollStagingDeployment(
    inspect,
    { waitSeconds: 1, pollSeconds: 5 },
    () => time,
    async (ms) => {
      time += ms;
    },
  );
  assert.deepEqual(result, { deployedSha: deployed, relation: "stale", waitingFiles: [appPath] });
  assert.equal(time, 1000);
});

test("strict proof still attempts once and never accepts an equivalent older revision", async () => {
  let polls = 0;
  fixture();
  const result = await pollStagingDeployment(
    (remaining: () => number) => {
      polls++;
      return inspect(remaining, false);
    },
    { waitSeconds: 0, pollSeconds: 30 },
    () => 0,
    () => assert.fail("strict proof waited"),
  );
  assert.equal(result.relation, "stale");
  assert.equal(polls, 1);
  assert.equal((await inspect(() => 30_000)).relation, "equivalent");
  assert.deepEqual(
    [
      supersededVerdict({ allowEquivalent: true, supersededOk: true }),
      supersededVerdict({ allowEquivalent: true, supersededOk: false }),
      supersededVerdict({ allowEquivalent: false, supersededOk: false }),
    ],
    ["pass", "hold", "fail"],
  );
  assert.doesNotMatch(readFileSync(resolverSource, "utf8"), /run (?:for that commit|for the newer commit) proves it/);
});

type CliCase = {
  checkedOut?: string;
  serving?: string;
  flags?: string[];
  status: number;
  relation: string;
  diagnostic?: RegExp;
};

test("the CLI preserves exit and output contracts against a synthetic Git repository", () => {
  const scope = fileURLToPath(new URL(".", import.meta.url));
  const root = mkdtempSync(path.join(scope, "cli-fixture-"));
  assert.equal(path.dirname(root) + path.sep, scope);
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT)$/i.test(key)),
    ),
    NODE_ENV: "test",
    HOME: root,
    USERPROFILE: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    TEMP: root,
    TMP: root,
    GIT_ALLOW_PROTOCOL: "",
    GIT_NO_LAZY_FETCH: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: path.join(root, "empty-git-config"),
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  function git(...args: string[]) {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8", timeout: 3000 });
    assert.equal(result.status, 0, result.stderr || String(result.error));
    return result.stdout.trim();
  }
  try {
    git("init", "--quiet", "--template=");
    mkdirSync(path.join(root, "lib"));
    mkdirSync(path.join(root, "src"));
    mkdirSync(path.join(root, "docs"));
    for (const name of ["is-entrypoint.mjs", "railway-watch-patterns.mjs"]) {
      copyFileSync(new URL(`lib/${name}`, scriptDirectory), path.join(root, "lib", name));
    }
    copyFileSync(resolverSource, path.join(root, "resolver.mjs"));
    const preload = pathToFileURL(path.join(root, "preload.mjs"));
    writeFileSync(
      preload,
      `
      globalThis.fetch = async (url) => {
        if (url !== '${origin}/api/health') throw new Error('Unexpected fixture URL');
        return { ok: true, json: async () => ({ deploymentCommitSha: process.env.STAGING_FIXTURE_SHA }) };
      };
    `,
    );
    const config = path.join(root, "railway.app.json");
    writeFileSync(config, railwayConfig);
    writeFileSync(path.join(root, "src", "exämple.mjs"), "// synthetic source\n");
    git("add", "src/exämple.mjs", "railway.app.json");
    git("commit", "--quiet", "-m", "Initial fixture");
    const older = git("rev-parse", "HEAD");
    writeFileSync(path.join(root, "docs", "test.md"), "Synthetic docs\n");
    git("add", "docs/test.md");
    git("commit", "--quiet", "-m", "Documentation only");
    const docs = git("rev-parse", "HEAD");
    git("mv", "src/exämple.mjs", "docs/exämple.mjs");
    git("commit", "--quiet", "-m", "Move watched file out of subtree");
    const renamed = git("rev-parse", "HEAD");
    const output = path.join(root, "step-output.txt");

    function check({ checkedOut = renamed, serving = older, flags = [], status, relation, diagnostic }: CliCase) {
      writeFileSync(output, "");
      const result = spawnSync(process.execPath, ["--import", preload.href, "./resolver.mjs", ...flags], {
        cwd: root,
        encoding: "utf8",
        timeout: 3000,
        env: {
          ...env,
          STAGING_FIXTURE_SHA: serving,
          CROSS_TENANT_STAGING_APP_URL: origin,
          CROSS_TENANT_CHECKOUT_COMMIT_SHA: checkedOut,
          GITHUB_OUTPUT: output,
        },
      });
      assert.equal(result.status, status, result.stderr || String(result.error));
      assert.equal(readFileSync(output, "utf8"), `deployed_sha=${serving}\nrelation=${relation}\n`);
      if (diagnostic) assert.match(result.stdout + result.stderr, diagnostic);
    }

    check({ serving: renamed, status: 0, relation: "exact" });
    writeFileSync(config, '{"build":{"watchPatterns":["docs/**"]}}');
    check({ checkedOut: docs, flags: ["--allow-equivalent"], status: 0, relation: "equivalent" });
    check({ checkedOut: older, serving: docs, flags: ["--allow-equivalent"], status: 0, relation: "equivalent" });
    check({ checkedOut: docs, status: 1, relation: "stale", diagnostic: /STAGING_NOT_EXACT/ });
    check({ flags: ["--allow-equivalent"], status: 1, relation: "stale", diagnostic: /src\/exämple\.mjs/ });
    check({
      checkedOut: docs,
      serving: renamed,
      flags: ["--allow-equivalent", "--superseded-ok"],
      status: 0,
      relation: "superseded",
      diagnostic: /Separation was not tested/,
    });
    check({
      checkedOut: docs,
      serving: renamed,
      flags: ["--allow-equivalent"],
      status: 1,
      relation: "superseded",
      diagnostic: /STAGING_SUPERSEDED_HELD/,
    });
    check({ checkedOut: docs, serving: renamed, status: 1, relation: "superseded", diagnostic: /STAGING_NOT_EXACT/ });

    writeFileSync(config, '{"build":{"buildCommand":"echo fixture","watchPatterns":["src/**","!railway.app.json"]}}');
    git("add", "railway.app.json");
    git("commit", "--quiet", "-m", "Change build configuration only");
    const buildChanged = git("rev-parse", "HEAD");
    check({
      checkedOut: buildChanged,
      serving: renamed,
      flags: ["--allow-equivalent"],
      status: 1,
      relation: "stale",
      diagnostic: /railway\.app\.json/,
    });
    check({
      checkedOut: renamed,
      serving: buildChanged,
      flags: ["--allow-equivalent", "--superseded-ok"],
      status: 0,
      relation: "superseded",
      diagnostic: /Separation was not tested/,
    });

    for (const invalid of [
      "{",
      "{}",
      '{"build":{"watchPatterns":[]}}',
      '{"build":{"watchPatterns":["!src/**"]}}',
      '{"build":{"watchPatterns":["src/*.mjs"]}}',
    ]) {
      writeFileSync(config, invalid);
      git("add", "railway.app.json");
      git("commit", "--quiet", "-m", "Invalid tracked configuration");
      const invalidCommit = git("rev-parse", "HEAD");
      writeFileSync(config, railwayConfig);
      check({
        checkedOut: invalidCommit,
        flags: ["--allow-equivalent"],
        status: 1,
        relation: "invalid_watch_patterns",
      });
      check({ checkedOut: invalidCommit, serving: invalidCommit, status: 0, relation: "exact" });
    }
    git("rm", "--force", "railway.app.json");
    git("commit", "--quiet", "-m", "No tracked configuration");
    const noConfig = git("rev-parse", "HEAD");
    writeFileSync(config, railwayConfig);
    check({ checkedOut: noConfig, flags: ["--allow-equivalent"], status: 1, relation: "invalid_watch_patterns" });
    check({ checkedOut: noConfig, serving: noConfig, status: 0, relation: "exact" });

    writeFileSync(path.join(root, ".git", "shallow"), `${renamed}\n`);
    check({ flags: ["--allow-equivalent"], status: 1, relation: "shallow_history" });
    check({ serving: renamed, status: 0, relation: "exact" });
  } finally {
    removePathSync(root, { recursive: true, force: false });
  }
}, 35_000);
