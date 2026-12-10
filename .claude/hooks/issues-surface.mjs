import { readFileSync } from "node:fs";

const ledger = new URL("../../docs/outstanding-issues.md", import.meta.url);

function countLedgerRows(markdown) {
  let section = "";
  let open = 0;
  let recommended = 0;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("## ")) section = line;
    if (section === "## Open items" && /^\|\s*#[0-9A-HJKMNP-TV-Z]+\b/.test(line)) open++;
    if (section === "## Recommended execution queue" && /^\|\s*\d+\s*\|/.test(line)) recommended++;
  }
  return { open, recommended };
}

try {
  const payload = JSON.parse(readFileSync(0, "utf8"));
  if (payload?.source === "startup") {
    const { open, recommended } = countLedgerRows(readFileSync(ledger, "utf8"));
    if (open || recommended) {
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: "SessionStart",
            additionalContext: `[issues] ${open} open, ${recommended} recommended locally. Use /issues for the queue.`,
          },
        }),
      );
    }
  }
} catch {
  // Missing ledger or malformed hook payload: stay silent and let the session start.
}
