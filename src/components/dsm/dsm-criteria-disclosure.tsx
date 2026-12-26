"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { focusRing } from "@/components/card-recipes";
import { cn } from "@/components/ui-primitives";

const DISCLOSURE_THRESHOLD = 180;

export function DsmCriteriaDisclosure({ value }: { value: string }) {
  const [expanded, setExpanded] = useState(false);
  const textId = useId();

  if (value.length <= DISCLOSURE_THRESHOLD) {
    return <span className="min-w-0 break-words">{value}</span>;
  }

  return (
    <div className="min-w-0">
      <p id={textId} className={cn("min-w-0 break-words", !expanded && "line-clamp-4")}>
        {value}
      </p>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={textId}
        onClick={() => setExpanded((current) => !current)}
        className={cn(
          "mt-1 inline-flex min-h-tap items-center gap-1 rounded-md px-1 text-xs font-bold text-[color:var(--clinical-accent)] hover:underline",
          focusRing,
        )}
      >
        {expanded ? "Show less" : "Show full text"}
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition motion-reduce:transition-none", expanded && "rotate-180")}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}
