import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { sendMagicLink, signInWithPassword } from "@/app/auth/actions";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; next?: string }> }) {
  const sp = await searchParams;
  return (
    <AuthShell title="Smart Assessment Feedback" subtitle="Sign in to view and manage assessment feedback">
      <Notice searchParams={sp} />
      <form action={signInWithPassword} className="space-y-4">
        <input type="hidden" name="next" value={sp.next ?? "/"} />
        <div>
          <label className="label" htmlFor="email">University email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <SubmitButton className="btn-primary w-full" pendingText="Signing in…">Sign in</SubmitButton>
      </form>
      <div className="relative text-center text-xs text-slate-400">
        <span className="bg-white px-2">or</span>
      </div>
      <form action={sendMagicLink} className="space-y-3">
        <p className="text-sm text-slate-600">
          <strong>Students:</strong> first time here, or forgot your password? We&apos;ll email you a secure sign-in link.
        </p>
        <input className="input" name="email" type="email" placeholder="you@university.edu" autoComplete="email" required />
        <SubmitButton className="btn-secondary w-full" pendingText="Sending…">Email me a sign-in link</SubmitButton>
      </form>
      <p className="text-center text-xs text-slate-500">
        Instructor without an account? <Link href="/signup" className="link">Register</Link>
      </p>
    </AuthShell>
  );
}
