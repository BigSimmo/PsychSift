import { CatalogueSearchPageSkeleton } from "@/components/mode-home-page-skeleton";
import { ServicesCrisisStrip } from "@/components/services/services-crisis-strip";

export default function Loading() {
  return (
    <>
      <ServicesCrisisStrip />
      <CatalogueSearchPageSkeleton label="Loading clinical services" />
    </>
  );
}
