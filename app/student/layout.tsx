import { AppShell, type NavItem } from "@/components/app-shell";
import { requireStudent } from "@/lib/auth";
import { signOut } from "@/app/auth/actions";

const NAV: NavItem[] = [
  { href: "/student", label: "My dashboard", icon: "▦", exact: true },
  { href: "/student/feedback", label: "Feedback history", icon: "✉" },
];

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireStudent();
  return (
    <AppShell nav={NAV} user={{ name: profile.full_name || "Student", email: profile.email }} roleLabel="Student" signOut={signOut}>
      {children}
    </AppShell>
  );
}
