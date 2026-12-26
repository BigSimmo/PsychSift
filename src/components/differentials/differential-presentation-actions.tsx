"use client";

import { useState } from "react";
import { ClipboardCopy } from "lucide-react";

import { focusRing } from "@/components/card-recipes";
import { cn } from "@/components/ui-primitives";
import { announce } from "@/components/ui/live-announcer";
import { useCopyToast, useOptionalToast } from "@/components/ui/toast";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";

export function CopyAfterReviewButton({
  text,
  className,
  label = "Copy after review",
}: {
  text: string;
  className?: string;
  label?: string;
}) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const showToast = useCopyToast();
  const toast = useOptionalToast();

  async function handleCopy() {
    try {
      await copyTextToClipboard(text);
      setCopyStatus("copied");
      showToast("Copied presentation");
      window.setTimeout(() => setCopyStatus((current) => (current === "copied" ? "idle" : current)), 1800);
    } catch {
      const message = "Couldn't copy presentation. Copy it by hand.";
      setCopyStatus("failed");
      announce(message);
      toast?.push({ tone: "danger", title: "Not copied", body: message, duration: 5000 });
      window.setTimeout(() => setCopyStatus((current) => (current === "failed" ? "idle" : current)), 4000);
    }
  }

  return (
    <div className="contents">
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copyStatus === "failed" ? "Not copied" : copyStatus === "copied" ? "Copied" : label}
        className={cn(
          "inline-flex min-h-tap items-center justify-center gap-2 rounded-lg border border-[color:var(--clinical-accent-border)] bg-[color:var(--clinical-accent)] px-4 text-sm font-bold text-[color:var(--clinical-accent-contrast)] shadow-[var(--e2)] hover:bg-[color:var(--primary-strong)]",
          focusRing,
          className,
        )}
      >
        <ClipboardCopy className="h-4 w-4" aria-hidden />
        {copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Not copied" : label}
      </button>
      {copyStatus === "failed" ? (
        <p role="status" className="col-span-full mt-2 text-xs font-semibold text-[color:var(--danger-text)]">
          Couldn&apos;t copy. Copy the comparison summary by hand.
        </p>
      ) : null}
    </div>
  );
}
