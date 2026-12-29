import type { Metadata } from "next";
import { DifferentialStreamPage } from "@/components/differentials/differential-stream-page";
import { ClinicalPageSignInNotice } from "@/components/mode-kit/clinical-page-sign-in-notice";
import { clinicalPageSignInRequired } from "@/lib/clinical-page-access";
import { differentialQueryFromSearchParams } from "@/lib/differentials-navigation";
import { CLINICAL_SIGN_IN_COPY } from "@/lib/front-door-content";

export const metadata: Metadata = {
  title: "Diagnoses | Differentials | PsychSift",
  description: "Browse diagnoses and the presentations they are considered in.",
};

type DifferentialDiagnosesRouteProps = {
  searchParams?: Promise<{
    query?: string | string[];
    q?: string | string[];
    focus?: string | string[];
  }>;
};

function firstSearchParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DifferentialDiagnosesRoute({ searchParams }: DifferentialDiagnosesRouteProps) {
  // #3738: no record content in a signed-out server response.
  if (await clinicalPageSignInRequired()) {
    return <ClinicalPageSignInNotice copy={CLINICAL_SIGN_IN_COPY.differentials} testId="differentials-sign-in" />;
  }
  const params = searchParams ? await searchParams : {};
  const query = differentialQueryFromSearchParams(params);
  const focus = firstSearchParam(params.focus)?.trim() ?? "";

  return <DifferentialStreamPage stream="diagnoses" query={query} focus={focus} />;
}
