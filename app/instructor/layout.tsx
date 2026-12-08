import { AppShell, type NavItem } from "@/components/app-shell";
import { requireInstructor } from "@/lib/auth";
import { signOut } from "@/app/auth/actions";

const NAV: NavItem[] = [
  { href: "/instructor", label: "Dashboard", icon: "▦", exact: true },
  { href: "/instructor/courses", label: "Courses", icon: "▤" },
  { href: "/instructor/assessments", label: "Assessments", icon: "✎" },
  { href: "/instructor/feedback", label: "Feedback", icon: "✉" },
  { href: "/instructor/analytics", label: "Analytics", icon: "▲" },
];

export default async function InstructorLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireInstructor();
  return (
    <AppShell nav={NAV} user={{ name: profile.full_name || "Instructor", email: profile.email }} roleLabel="Instructor" signOut={signOut}>
      {children}
    </AppShell>
  );
}
