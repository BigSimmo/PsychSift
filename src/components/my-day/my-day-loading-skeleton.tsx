import { ModeModuleSkeleton } from "@/components/mode-kit/module-skeleton";

/** The page's loading shape: grey blocks where the day's cards go. */
export function MyDayLoadingSkeleton() {
  return (
    <>
      <span role="status" className="sr-only">
        Loading My Day
      </span>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4" data-testid="my-day-loading" aria-hidden="true">
        <div className="col-span-2">
          <ModeModuleSkeleton rows={2} twoLine eyebrow />
        </div>
        <ModeModuleSkeleton rows={2} eyebrow />
        <ModeModuleSkeleton rows={2} eyebrow />
        <div className="col-span-2">
          <ModeModuleSkeleton rows={3} twoLine eyebrow />
        </div>
      </div>
    </>
  );
}

/** The cards still to come, under the ones already drawn in this column. */
export function MyDayRestSkeleton() {
  return (
    <div className="grid min-w-0 gap-2.5" data-testid="my-day-loading-rest" aria-hidden="true">
      <ModeModuleSkeleton rows={3} twoLine eyebrow />
      <ModeModuleSkeleton rows={2} twoLine eyebrow />
    </div>
  );
}
