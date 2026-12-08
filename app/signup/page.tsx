import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { registerInstructor } from "@/app/auth/actions";

export const metadata = { title: "Instructor registration" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const sp = await searchParams;
  const enabled = Boolean(process.env.INSTRUCTOR_SIGNUP_CODE);
  return (
    <AuthShell title="Instructor registration" subtitle="Students receive their accounts from their instructor">
      <Notice searchParams={sp} />
      {enabled ? (
        <form action={registerInstructor} className="space-y-4">
          <div>
            <label className="label" htmlFor="full_name">Full name</label>
            <input className="input" id="full_name" name="full_name" required minLength={2} />
          </div>
          <div>
            <label className="label" htmlFor="email">University email</label>
            <input className="input" id="email" name="email" type="email" required />
          </div>
          <div>
            <label className="label" htmlFor="password">Password (min. 10 characters)</label>
            <input className="input" id="password" name="password" type="password" minLength={10} autoComplete="new-password" required />
          </div>
          <div>
            <label className="label" htmlFor="code">Instructor registration code</label>
            <input className="input" id="code" name="code" required />
            <p className="mt-1 text-xs text-slate-500">Provided by your department administrator.</p>
          </div>
          <SubmitButton className="btn-primary w-full" pendingText="Creating account…">Create instructor account</SubmitButton>
        </form>
      ) : (
        <p className="text-sm text-slate-600">Instructor self-registration is disabled. Contact your administrator.</p>
      )}
      <p className="text-center text-xs text-slate-500">
        Already registered? <Link href="/login" className="link">Sign in</Link>
      </p>
    </AuthShell>
  );
}
