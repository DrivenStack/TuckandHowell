"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Check, LogOut, Monitor, Moon, ShieldCheck, Sun, UserRound } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";
import { fmtAgo, fmtTime } from "@/lib/time";
import { useAppStore, type ThemeChoice } from "@/store/app";
import { useLiveStore } from "@/store/live";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlays";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/primitives";
import { HOME, isActive, NAV } from "./nav";

interface Me {
  username: string;
  role: "superadmin" | "admin";
  roleLabel: string;
}

/** Who is signed in, asked once per sign-in so the shell can show the role */
function useMe(pathname: string): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  const signedOut = pathname === "/login";
  useEffect(() => {
    if (signedOut) return;
    let alive = true;
    fetch("/api/me", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .then((m) => alive && setMe(m))
      .catch(() => {});
    return () => {
      alive = false;
      // Signed out: forget the role, so the next login never shows the last one
      setMe(null);
    };
  }, [signedOut]);
  return signedOut ? null : me;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const me = useMe(pathname);
  // The login page stands on its own, without the menu and header
  if (pathname === "/login") return <>{children}</>;

  return (
    <div className="min-h-dvh overflow-x-clip lg:pl-[15.5rem]">
      <a
        href="#main"
        className="sr-only z-[60] rounded-md bg-ink px-3 py-2 text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Sidebar pathname={pathname} me={me} />
      <Header me={me} />
      <main id="main" className="mx-auto w-full min-w-0 max-w-[1240px] px-4 pt-5 pb-16 sm:px-6 lg:px-8 lg:pt-8">
        {children}
      </main>
    </div>
  );
}

function Wordmark({ className, me }: { className?: string; me?: Me | null }) {
  return (
    <Link href={HOME} className={cn("flex flex-col leading-none outline-none", className)} aria-label="Tuck & Howell Call Center, home">
      <span className="text-[1.0625rem] font-semibold tracking-[-0.01em] whitespace-nowrap">Tuck &amp; Howell</span>
      <span className="mt-1 flex items-center gap-1.5 text-caption whitespace-nowrap">
        <span className="opacity-70">Call Center</span>
        {/* Phones: the role sits under the name, where there is room */}
        {me ? <RoleBadge me={me} compact /> : null}
      </span>
    </Link>
  );
}

/** The signed-in role: a shield for Super Admin, a person for Admin */
function RoleBadge({ me, compact }: { me: Me; compact?: boolean }) {
  const Icon = me.role === "superadmin" ? ShieldCheck : UserRound;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap",
        compact ? "h-5 px-1.5 text-[0.6875rem]" : "h-6 px-2 text-caption",
        me.role === "superadmin" ? "bg-cool-tint text-cool" : "bg-subtle text-ink",
      )}
      title={`Signed in as ${me.username} (${me.roleLabel})`}
    >
      <Icon className={compact ? "size-3" : "size-3.5"} aria-hidden />
      {me.roleLabel}
    </span>
  );
}

/** Desktop: who is signed in and with which access, under the logo */
function Account({ me }: { me: Me }) {
  const Icon = me.role === "superadmin" ? ShieldCheck : UserRound;
  return (
    <div className="mx-3 mb-6 flex items-center gap-3 rounded-[12px] bg-white/[0.06] px-3 py-2.5" aria-label={`Signed in as ${me.username}, ${me.roleLabel} access`}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", me.role === "superadmin" ? "bg-[var(--cool)] text-white" : "bg-white/10 text-rail-active")}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-small font-medium text-rail-active">{me.roleLabel}</span>
        <span className="block truncate text-caption opacity-80">Signed in as {me.username}</span>
      </span>
    </div>
  );
}

/* ---------------- Sidebar (desktop) ---------------- */

function Sidebar({ pathname, me }: { pathname: string; me: Me | null }) {
  const status = useLiveStore((s) => s.status);
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[15.5rem] flex-col bg-rail text-rail-text lg:flex">
      <div className={cn("px-6 pt-7 text-rail-active", me ? "pb-5" : "pb-8")}>
        <Wordmark />
      </div>
      {me ? <Account me={me} /> : null}
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-0.5">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 items-center gap-3 rounded-[10px] px-3 text-small transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--cool)]",
                    active ? "bg-white/[0.08] font-medium text-rail-active" : "hover:bg-white/[0.04] hover:text-rail-active",
                  )}
                >
                  <item.icon className={cn("size-[18px]", active ? "opacity-100" : "opacity-70")} aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="space-y-1 px-6 pt-4 pb-6 text-caption">
        <p className="flex items-center gap-2">
          <span className={cn("size-1.5 rounded-full", status === "live" ? "bg-[#7cc4a0]" : status === "error" ? "bg-[#e2726a]" : "bg-rail-text/50")} aria-hidden />
          {status === "live" ? "Live from ServiceTitan" : status === "error" ? "ServiceTitan not reachable" : "Connecting to ServiceTitan"}
        </p>
        <p className="opacity-70">Checks for new calls every 15 seconds</p>
      </div>
    </aside>
  );
}

/* ---------------- Header ---------------- */

function Header({ me }: { me: Me | null }) {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ground/90 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-ground/75">
      <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center gap-1 px-4 sm:px-6 lg:h-16 lg:px-8">
        <Wordmark className="text-ink lg:hidden" me={me} />
        <div className="flex-1" />
        <Freshness />
        <ThemeToggle />
        <SignOut />
      </div>
      {/* Tabs on phones and tablets: a full-width switch under the header (only when there is more than one tab) */}
      {NAV.length > 1 ? (
        <nav aria-label="Main" className="px-4 pb-3 sm:px-6 lg:hidden">
          <div className="grid gap-1 rounded-[12px] bg-subtle p-1" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
            {NAV.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 items-center justify-center gap-1.5 rounded-[9px] px-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors",
                    active ? "bg-panel text-ink shadow-sm" : "text-muted-foreground hover:text-ink",
                  )}
                >
                  <item.icon className={cn("hidden size-4 shrink-0 min-[400px]:block", active && "text-cool")} aria-hidden />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      ) : null}
    </header>
  );
}

function Freshness() {
  const last = useLiveStore((s) => s.syncedAt);
  const status = useLiveStore((s) => s.status);
  const error = useLiveStore((s) => s.error);
  const [clock, setClock] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  if (!last) return <span className="mr-2 h-4 w-24 animate-pulse rounded bg-subtle" aria-hidden />;
  const ref = Math.max(last, clock);
  const ago = fmtAgo(last, ref);
  const fresh = status === "live" && ref - last < 2 * 60_000;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="mr-1 flex h-11 shrink-0 items-center gap-2 rounded-[10px] px-2 text-caption text-muted-foreground hover:bg-subtle sm:text-small"
          aria-label={`ServiceTitan data updated ${ago}.${status === "error" ? " Connection problem." : ""}`}
        >
          <span className={cn("size-2 rounded-full", status === "error" ? "bg-alarm" : fresh ? "bg-success" : "bg-warm")} aria-hidden />
          <span className="hidden sm:inline">Updated {ago}</span>
          <span className="num whitespace-nowrap sm:hidden">{ago.replace(" ago", "")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="w-64">
        <p className="font-medium">Live from ServiceTitan</p>
        <p className="mt-1 opacity-80">Last sync {fmtTime(last)}. New calls and call backs are checked every 15 seconds.</p>
        {status === "error" && error ? <p className="mt-2 opacity-80">Last attempt failed: {error}</p> : null}
      </TooltipContent>
    </Tooltip>
  );
}

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

function ThemeToggle() {
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Change appearance">
          <Sun className="size-5 dark:hidden" aria-hidden />
          <Moon className="hidden size-5 dark:block" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {THEMES.map((t) => (
          <DropdownMenuItem key={t.value} onSelect={() => setTheme(t.value)}>
            <t.icon aria-hidden />
            <span className="flex-1">{t.label}</span>
            {theme === t.value ? <Check className="text-cool" aria-label="Selected" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SignOut() {
  return (
    <form action={logout}>
      <Button type="submit" variant="ghost" className="h-11 gap-2 px-2.5 text-muted-foreground hover:text-ink" aria-label="Sign out">
        <LogOut className="size-5" aria-hidden />
        <span className="hidden text-small sm:inline">Sign out</span>
      </Button>
    </form>
  );
}
