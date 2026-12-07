"use client";

import {
  BarChart3,
  Building2,
  CalendarDays,
  Clock,
  FileClock,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  UserCog,
  Users,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ComponentType, type ReactNode, useSyncExternalStore } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { api, ROLE_LABELS } from "@/lib/api";
import { useAuth } from "@/providers/auth";
import { cn } from "@/lib/utils";
import { Avatar, Loading } from "./bits";

type NavItem = { label: string; href: string; icon: ComponentType<{ className?: string }>; soon?: boolean; badge?: "pending_leave_hr" | "pending_profile_changes" };

const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", href: "/", icon: LayoutDashboard }],
  },
  {
    label: "People",
    items: [
      { label: "Employees", href: "/employees", icon: Users },
      { label: "Staff requests", href: "/requests", icon: UserCog, badge: "pending_profile_changes" },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Leave", href: "/leave", icon: CalendarDays, badge: "pending_leave_hr" },
      { label: "Attendance", href: "/attendance", icon: Clock, soon: true },
      { label: "Announcements", href: "/announcements", icon: Megaphone, soon: true },
    ],
  },
  {
    label: "Company",
    items: [
      { label: "Organisation", href: "/organisation", icon: Building2, soon: true },
      { label: "Roles and access", href: "/roles", icon: ShieldCheck, soon: true },
      { label: "Reports", href: "/reports", icon: BarChart3, soon: true },
      { label: "Audit log", href: "/audit", icon: FileClock, soon: true },
    ],
  },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-2">
      <span className="relative inline-flex size-9 items-center justify-center rounded-[10px] bg-primary text-[17px] font-bold text-primary-foreground shadow-[var(--shadow-button)]">
        F<span className="absolute right-[7px] bottom-[7px] size-1.5 rounded-full bg-[#E2862F]" />
      </span>
      <span className="text-[19px] font-semibold tracking-tight text-primary">FinchHR</span>
    </Link>
  );
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  // Same query as the dashboard, so the counts come from one cached call.
  const counts = useQuery({ queryKey: ["dashboard"], queryFn: api.dashboard, staleTime: 60_000, refetchInterval: 60_000 });
  return (
    <nav className="flex flex-col gap-5">
      {NAV.map((group) => (
        <div key={group.label} className="flex flex-col gap-1">
          <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</span>
          {group.items.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            if (item.soon) {
              return (
                <span key={item.href} className="flex cursor-default items-center gap-3 rounded-[10px] px-3 py-2 text-sm text-muted-foreground/70">
                  <Icon className="size-[18px]" />
                  <span className="flex-1">{item.label}</span>
                  <span className="rounded-full bg-muted px-1.5 py-px text-[10px] font-medium">Soon</span>
                </span>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-3 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-foreground/80 hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-[18px]" />
                <span className="flex-1">{item.label}</span>
                {item.badge && counts.data?.[item.badge] ? (
                  <span className="tabular min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] font-semibold leading-5 text-primary-foreground">
                    {counts.data[item.badge]}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function subscribeTheme(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}
const readDark = () => document.documentElement.classList.contains("dark");

/** The saved theme is applied before paint by a script in the root layout. */
function useTheme() {
  const dark = useSyncExternalStore(subscribeTheme, readDark, () => false);
  const toggle = () => {
    const next = !readDark();
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem("finchhr-console-theme", next ? "dark" : "light");
    } catch {}
  };
  return { dark, toggle };
}

export function Shell({ children }: { children: ReactNode }) {
  const { status, me, signOut } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { dark, toggle } = useTheme();

  useEffect(() => {
    if (status === "signed_out" || status === "no_access") router.replace("/login");
  }, [status, router]);

  if (status !== "ready" || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loading label="Opening FinchHR" />
      </div>
    );
  }

  const name = `${me.preferred_name || me.first_name} ${me.last_name}`;
  const roleLabel = me.roles.map((r) => ROLE_LABELS[r]).filter(Boolean)[0] ?? "Staff";

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col gap-6 border-r border-sidebar-border bg-sidebar px-3 py-5 lg:flex">
        <Logo />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Nav />
        </div>
        <div className="rounded-[12px] border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
          Phase 1 build. More modules are switching on as they&apos;re finished.
        </div>
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[280px] p-4">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="mb-6">
            <Logo />
          </div>
          <Nav onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6">
          <button className="icon-btn lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="flex-1" />
          <button className="icon-btn" onClick={toggle} aria-label={dark ? "Light mode" : "Dark mode"}>
            {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-[12px] py-1 pr-2 pl-1 hover:bg-muted">
              <Avatar text={`${me.first_name[0]}${me.last_name[0]}`} size={34} />
              <span className="hidden text-left sm:block">
                <span className="block text-sm font-medium leading-tight">{name}</span>
                <span className="block text-xs text-muted-foreground">{roleLabel}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                <span className="block">{name}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {me.staff_id} · {me.company.name}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => signOut()}>
                <LogOut className="size-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="page-enter mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
