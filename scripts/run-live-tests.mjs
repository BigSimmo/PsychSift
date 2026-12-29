#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";
import { childProcessExitCode } from "./child-process-result.mjs";
import { providerFreeCloudLiveTestGap, requireProviderTestPermission } from "./test-environment.mjs";
import { acquireHeavyRunLock } from "./test-run-lock.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vitestBin = path.join(projectRoot, "node_modules", "vitest", "vitest.mjs");
const { loadEnvConfig } = nextEnv;
const providerTestPermission = process.env.ALLOW_PROVIDER_TESTS;
// Select .env.test before Next resolves the environment for this process.
process.env.NODE_ENV = "test";
loadEnvConfig(projectRoot);

try {
  requireProviderTestPermission({ ALLOW_PROVIDER_TESTS: providerTestPermission });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const providerCapabilityGap = providerFreeCloudLiveTestGap(process.env);
if (providerCapabilityGap) {
  console.error(providerCapabilityGap);
  process.exit(2);
}

// Explicit process variables outrank .env.test. Never let a production
// database inherited from the launching shell become a test target.
const databaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (databaseUrl) {
  let hostname;
  try {
    hostname = new URL(databaseUrl).hostname;
  } catch {
    console.error("Invalid test database target.");
    process.exit(2);
  }
  if (hostname === "sjrfecxgysukkwxsowpy.supabase.co") {
    console.error("Use an isolated test database. The production project is not a live-test target.");
    process.exit(2);
  }
}

const lock = acquireHeavyRunLock({ projectRoot, command: "vitest live provider tests" });
let exitCode = 1;
try {
  const result = spawnSync(process.execPath, [vitestBin, "run", ...process.argv.slice(2)], {
    cwd: projectRoot,
    env: { ...lock.environment, NODE_ENV: "test" },
    stdio: "inherit",
  });
  exitCode = childProcessExitCode(result);
} finally {
  lock.release();
}
process.exit(exitCode);
