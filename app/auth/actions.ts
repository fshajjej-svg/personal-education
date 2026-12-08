"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { audit } from "@/lib/audit";

const safeNext = (n: FormDataEntryValue | null) => {
  const v = typeof n === "string" ? n : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/";
};

export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(formData.get("next"));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    redirect(`/login?error=${encodeURIComponent("Invalid email or password.")}&next=${encodeURIComponent(next)}`);
  }
  await audit(supabase, data.user.id, "auth.login", "user", data.user.id);
  redirect(next);
}

export async function sendMagicLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) redirect(`/login?error=${encodeURIComponent("Enter a valid email address.")}`);
  const supabase = await createClient();
  // shouldCreateUser:false — only accounts created by an instructor (or registered instructors) can sign in.
  await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${siteUrl()}/auth/callback?next=/account` },
  });
  // Same message whether or not the account exists (prevents account enumeration).
  redirect(`/login?notice=${encodeURIComponent("If an account exists for that email, a sign-in link has been sent.")}`);
}

const SignupSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10, "Password must be at least 10 characters"),
  code: z.string(),
});

export async function registerInstructor(formData: FormData) {
  const required = process.env.INSTRUCTOR_SIGNUP_CODE;
  if (!required) redirect(`/signup?error=${encodeURIComponent("Instructor self-registration is disabled.")}`);
  const parsed = SignupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/signup?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  if (parsed.data.code !== required) redirect(`/signup?error=${encodeURIComponent("Invalid instructor registration code.")}`);

  const admin = createAdminClient();
  const { data: created, error } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: { full_name: parsed.data.full_name },
    app_metadata: { role: "instructor" },
  });
  if (error) redirect(`/signup?error=${encodeURIComponent(error.message)}`);

  // Supabase Auth inserts the user before it applies app_metadata, so the profile
  // trigger sees no role and defaults to "student". Set the profile role explicitly.
  const { error: roleError } = await admin.from("profiles").update({ role: "instructor" }).eq("id", created.user.id);
  if (roleError) redirect(`/signup?error=${encodeURIComponent("Account created, but setting the instructor role failed. Contact an administrator.")}`);

  const supabase = await createClient();
  await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  redirect("/instructor");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function updatePassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < 10) redirect(`/account?error=${encodeURIComponent("Password must be at least 10 characters.")}`);
  if (password !== confirm) redirect(`/account?error=${encodeURIComponent("Passwords do not match.")}`);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
  await audit(supabase, user.id, "auth.password_changed", "user", user.id);
  redirect(`/account?notice=${encodeURIComponent("Password updated.")}`);
}
