import type { Metadata } from "next";
import { DifferentialStreamPage } from "@/components/differentials/differential-stream-page";
import { ClinicalPageSignInNotice } from "@/components/mode-kit/clinical-page-sign-in-notice";
import { clinicalPageSignInRequired } from "@/lib/clinical-page-access";
import { differentialQueryFromSearchParams } from "@/lib/differentials-navigation";
import { CLINICAL_SIGN_IN_COPY } from "@/lib/front-door-content";

export const metadata: Metadata = {
  title: "Presentations | Differentials | PsychSift",
  description: "Browse presentations and the diagnoses to consider for each.",
};

type DifferentialPresentationsRouteProps = {
  searchParams?: Promise<{ query?: string | string[]; q?: string | string[] }>;
};

export default async function DifferentialPresentationsRoute({ searchParams }: DifferentialPresentationsRouteProps) {
  // #3738: no record content in a signed-out server response.
  if (await clinicalPageSignInRequired()) {
    return <ClinicalPageSignInNotice copy={CLINICAL_SIGN_IN_COPY.differentials} testId="differentials-sign-in" />;
  }
  const params = searchParams ? await searchParams : {};
  const query = differentialQueryFromSearchParams(params);

  return <DifferentialStreamPage stream="presentations" query={query} />;
}
