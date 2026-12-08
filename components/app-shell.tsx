"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  exact?: boolean;
}

export function AppShell({
  nav,
  user,
  roleLabel,
  signOut,
  children,
}: {
  nav: NavItem[];
  user: { name: string; email: string };
  roleLabel: string;
  signOut: () => Promise<void>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (n: NavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(n.href + "/"));

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-4">
      <Link href="/" className="mb-6 flex items-center gap-2 px-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">SF</span>
        <span>
          <span className="block text-sm font-semibold text-slate-900">Smart Feedback</span>
          <span className="block text-xs text-slate-500">{roleLabel}</span>
        </span>
      </Link>
      {nav.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          onClick={() => setOpen(false)}
          className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
            isActive(n) ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <span aria-hidden className="w-5 text-center">{n.icon}</span>
          {n.label}
        </Link>
      ))}
      <div className="mt-auto border-t border-slate-200 pt-4">
        <p className="truncate px-2 text-sm font-medium text-slate-900">{user.name}</p>
        <p className="truncate px-2 text-xs text-slate-500">{user.email}</p>
        <div className="mt-3 flex gap-2 px-2">
          <Link href="/account" className="text-xs font-medium text-slate-500 hover:text-brand-600">Account</Link>
          <form action={signOut}>
            <button className="text-xs font-medium text-slate-500 hover:text-red-600">Sign out</button>
          </form>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <span className="font-semibold text-slate-900">Smart Feedback</span>
        <button className="btn-secondary btn-sm" onClick={() => setOpen(true)} aria-label="Open menu">☰ Menu</button>
      </header>
      {open && (
        <div className="fixed inset-0 z-30 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-xl">{sidebar}</aside>
        </div>
      )}
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">{children}</main>
    </div>
  );
}
