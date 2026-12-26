import Link from "next/link";

import { focusRing } from "@/components/card-recipes";
import { PasswordRecoveryForm } from "@/components/clinical-dashboard/password-recovery-form";
import { cn, searchPageCanvas, searchPageShellStandalone } from "@/components/ui-primitives";

export const metadata = { title: "Reset your password | PsychSift", robots: { index: false, follow: false } };

export default function ResetPasswordPage() {
  return (
    <main id="main-content" tabIndex={-1} className={cn(searchPageCanvas, focusRing)}>
      <div className={cn(searchPageShellStandalone, "mx-auto w-full max-w-lg py-12")}>
        <h1 className="text-2xl font-semibold text-[color:var(--text-heading)]">Reset your password</h1>
        <PasswordRecoveryForm />
        <Link
          href="/"
          className={cn("mt-6 inline-flex min-h-tap items-center rounded text-sm underline", focusRing)}
        >
          Back to PsychSift
        </Link>
      </div>
    </main>
  );
}
