import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { updatePassword } from "@/app/auth/actions";
import { getSessionProfile } from "@/lib/auth";

export const metadata = { title: "Account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  const sp = await searchParams;
  return (
    <AuthShell title="Your account" subtitle={`${profile.full_name} · ${profile.email}`}>
      <Notice searchParams={sp} />
      <form action={updatePassword} className="space-y-4">
        <p className="text-sm text-slate-600">Set a password so you can sign in directly next time.</p>
        <div>
          <label className="label" htmlFor="password">New password (min. 10 characters)</label>
          <input className="input" id="password" name="password" type="password" minLength={10} autoComplete="new-password" required />
        </div>
        <div>
          <label className="label" htmlFor="confirm">Confirm password</label>
          <input className="input" id="confirm" name="confirm" type="password" minLength={10} autoComplete="new-password" required />
        </div>
        <SubmitButton className="btn-primary w-full">Save password</SubmitButton>
      </form>
      <Link href="/" className="btn-secondary w-full">Continue to dashboard →</Link>
    </AuthShell>
  );
}
