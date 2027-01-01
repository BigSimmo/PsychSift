import { InformationPageShell } from "@/components/information-page-shell";
import { OnCallCrisisLines } from "@/components/on-call/call/external-line-rows";
import { ModeHomeRouteLoading } from "@/components/mode-home-page-skeleton";

export default function Loading() {
  return (
    <InformationPageShell as="div" width="narrow" testId="on-call-route-loading">
      <div className="grid min-w-0 gap-3">
        <p role="status" className="text-sm text-[color:var(--text-muted)]">
          Loading this On Call page…
        </p>
        <OnCallCrisisLines />
        <ModeHomeRouteLoading />
      </div>
    </InformationPageShell>
  );
}
