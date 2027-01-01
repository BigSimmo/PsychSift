import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { getDescendantPids, terminateOwnedProcessTree, isWindows } from "../scripts/run-eval-safe.mjs";

// Windows stop requests are inspected without starting PowerShell.
vi.mock("node:child_process", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:child_process")>();
  return {
    ...original,
    spawnSync: vi.fn(),
  };
});

describe("run-eval-safe process ownership safety", () => {
  const mockSnapshot = [
    // Our spawned child process tree
    { pid: 1000, parentPid: 999, createdAtMs: 2000 },
    { pid: 1001, parentPid: 1000, createdAtMs: 2000 },
    { pid: 1002, parentPid: 1001, createdAtMs: 2000 },

    // Unrelated processes running in the repository
    { pid: 2000, parentPid: 500, createdAtMs: 2000 },
    { pid: 2001, parentPid: 2000, createdAtMs: 2000 },
    { pid: 3000, parentPid: 1, createdAtMs: 2000 },
  ];

  it("correctly maps descendant PIDs including the root PID", () => {
    const descendants = getDescendantPids(1000, mockSnapshot, 2000);
    expect(descendants).toContain(1000);
    expect(descendants).toContain(1001);
    expect(descendants).toContain(1002);
    expect(descendants.length).toBe(3);

    expect(descendants).not.toContain(2000);
    expect(descendants).not.toContain(2001);
    expect(descendants).not.toContain(3000);
  });

  it("returns only the root PID if no descendants exist", () => {
    const descendants = getDescendantPids(1002, mockSnapshot, 2000);
    expect(descendants).toEqual([1002]);
  });

  it("does not target a missing or recycled root PID", () => {
    const root = { pid: 1000, parentPid: 999, createdAtMs: 2000 };
    const descendant = { pid: 1001, parentPid: 1000, createdAtMs: 3000 };

    expect(getDescendantPids(1000, [], 2000)).toEqual([]);
    expect(getDescendantPids(1000, [descendant], 2000)).toEqual([]);
    expect(getDescendantPids(1000, [{ ...root, createdAtMs: 4000 }, descendant], 2000)).toEqual([]);
    expect(getDescendantPids(1000, [root, { ...descendant, createdAtMs: 1000 }], 2000)).toEqual([1000]);
    expect(getDescendantPids(1000, [root, descendant], 2000)).toEqual([1000, 1001]);
  });

  it("does not target unrelated processes for termination", () => {
    if (!isWindows) {
      return;
    }

    const mockedSpawnSync = vi.mocked(spawnSync);
    mockedSpawnSync.mockClear();
    mockedSpawnSync.mockReturnValue({ status: 0, stdout: "3", stderr: "", pid: 123, output: [], signal: null });

    expect(terminateOwnedProcessTree(1000, 9999, mockSnapshot)).toBe(0);
    expect(mockedSpawnSync).not.toHaveBeenCalled();

    expect(terminateOwnedProcessTree(1000, 2000, mockSnapshot)).toBe(3);
    const [command, args, options] = mockedSpawnSync.mock.calls[0];
    expect(command).toBe("powershell.exe");
    expect(args?.at(-1)).toContain("$process.Handle");
    expect(options?.env?.RUN_EVAL_GUARD_STOP_TARGETS).toBe(JSON.stringify(mockSnapshot.slice(0, 3).reverse()));
  });

  it("filters by command line without serializing command-line values", () => {
    const source = readFileSync(new URL("../scripts/run-eval-safe.mjs", import.meta.url), "utf8");

    expect(source).toContain("RUN_EVAL_GUARD_REPO_ROOTS_JSON");
    expect(source).toContain("$commandLine.Contains($root)");
    expect(source).toContain("Select-Object ProcessId, ParentProcessId, CreationDate");
    expect(source).not.toContain("Select-Object ProcessId, ParentProcessId, CommandLine");
    expect(source).not.toContain("commandLine: String(item?.CommandLine");
  });
});
