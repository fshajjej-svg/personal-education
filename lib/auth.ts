import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export async function getSessionProfile(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  return (data as Profile) ?? null;
}

/** Verifies the caller is a signed-in instructor (role is re-read from the database). */
export async function requireInstructor() {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "instructor") redirect("/student");
  const supabase = await createClient();
  return { profile, supabase };
}

export async function requireStudent() {
  const profile = await getSessionProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "student") redirect("/instructor");
  const supabase = await createClient();
  return { profile, supabase };
}
