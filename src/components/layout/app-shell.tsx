"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown, LogOut, Monitor, Moon, ShieldCheck, Sun, UserRound, UsersRound } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";
import { fmtAgo, fmtTime } from "@/lib/time";
import { useAppStore, type ReportView, type ThemeChoice } from "@/store/app";
import { useLiveStore } from "@/store/live";
import { useMeStore, type Me } from "@/store/me";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlays";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/primitives";
import { Logo } from "./logo";
import { allowed, HOME, isActive, NAV, NAV_GROUP, PROGRESS_ITEM, REVIEW_ITEM, SOON, type NavItem } from "./nav";

/** Who is signed in, asked once per sign-in so the shell can show the role (shared with the
 *  rest of the app through the me store) */
function useMe(pathname: string): Me | null {
  const me = useMeStore((s) => s.me);
  const setMe = useMeStore((s) => s.set);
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
  }, [signedOut, setMe]);
  return signedOut ? null : me;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const me = useMe(pathname);
  // The Call Center group: open unless the person closes it (kept while moving between pages)
  const [groupOpen, setGroupOpen] = useState(true);
  const toggleGroup = () => setGroupOpen((o) => !o);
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
      <Sidebar pathname={pathname} me={me} open={groupOpen} onToggle={toggleGroup} />
      <Header me={me} open={groupOpen} onToggle={toggleGroup} />
      <main id="main" className="mx-auto w-full min-w-0 max-w-[1240px] px-4 pt-5 pb-16 sm:px-6 lg:px-8 lg:pt-8">
        {children}
      </main>
    </div>
  );
}

/** Desktop menu: the logo */
function SidebarBrand({ me }: { me: Me | null }) {
  return (
    <Link href={me?.home ?? HOME} className="flex justify-center rounded-[12px] outline-none" aria-label="Tuck & Howell, home">
      <Logo className="w-[11.5rem]" sizes="184px" />
    </Link>
  );
}

/** Phones and tablets: a small logo, with the role beside it */
function HeaderBrand({ me }: { me: Me | null }) {
  return (
    <span className="flex shrink-0 items-center gap-2.5 lg:hidden">
      <Link href={me?.home ?? HOME} className="shrink-0 rounded-[8px] outline-none" aria-label="Tuck & Howell, home">
        <Logo className="w-[5.5rem] sm:w-[6.5rem]" sizes="(min-width: 640px) 104px, 88px" />
      </Link>
      {me ? <RoleBadge me={me} compact /> : null}
    </span>
  );
}

interface GroupProps {
  open: boolean;
  onToggle: () => void;
}

/** The "Call Center" heading: a button that shows or hides the tabs under it */
function GroupButton({ open, onToggle, controls, className }: GroupProps & { controls: string; className: string }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={controls} className={className}>
      <NAV_GROUP.icon className="size-[18px] shrink-0" aria-hidden />
      <span className="flex-1 text-left">{NAV_GROUP.label}</span>
      <ChevronDown className={cn("size-4 shrink-0 transition-transform", !open && "-rotate-90")} aria-hidden />
    </button>
  );
}

const ROLE_ICON: Record<string, typeof UserRound> = { superadmin: ShieldCheck, team: UsersRound, admin: UserRound };

/** The signed-in role: a shield for Super Admin, two people for DrivenStack, a person for Admin */
function RoleBadge({ me, compact }: { me: Me; compact?: boolean }) {
  const Icon = ROLE_ICON[me.role] ?? UserRound;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-medium whitespace-nowrap",
        compact ? "h-5 px-1.5 text-[0.6875rem]" : "h-6 px-2 text-caption",
        me.role === "superadmin" ? "bg-cool-tint text-cool" : me.role === "team" ? "bg-warm-tint text-warm-text" : "bg-subtle text-ink",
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
  const Icon = ROLE_ICON[me.role] ?? UserRound;
  return (
    <div className="mx-3 mb-6 flex items-center gap-3 rounded-[12px] bg-white/[0.06] px-3 py-2.5" aria-label={`Signed in as ${me.username}, ${me.roleLabel} access`}>
      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", me.role === "superadmin" ? "bg-teal text-[#293745]" : me.role === "team" ? "bg-warm text-white" : "bg-white/10 text-rail-active")}>
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-small font-medium text-rail-active">{me.roleLabel}</span>
        <span className="block truncate text-caption opacity-80">{me.displayName !== me.roleLabel ? me.displayName : `Signed in as ${me.username}`}</span>
      </span>
    </div>
  );
}

/* ---------------- Menu contents ---------------- */

/** What the menu shows this person, from their permissions (the server checks them again) */
function menuFor(me: Me | null) {
  const p = me?.permissions;
  const top: { item: NavItem; note: string }[] = [];
  if (allowed(REVIEW_ITEM, p)) top.push({ item: REVIEW_ITEM, note: "Approve lines before they go live" });
  if (allowed(PROGRESS_ITEM, p)) top.push({ item: PROGRESS_ITEM, note: p?.includes("page.progress") ? "What DrivenStack is building" : "What the owner sees" });
  return { top, callCenter: NAV.filter((i) => allowed(i, p)), soon: !!p?.includes("menu.soon_departments") };
}

/* ---------------- Sidebar (desktop) ---------------- */

function SideLink({ item, pathname, note }: { item: NavItem; pathname: string; note?: string }) {
  const active = isActive(pathname, item.href);
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "relative flex min-h-10 items-center gap-3 rounded-[10px] px-3 py-2 text-small transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--teal)]",
          // The open page: an orange marker on the left
          active
            ? "bg-white/[0.09] font-medium text-rail-active before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full before:bg-warm"
            : "hover:bg-white/[0.05] hover:text-rail-active",
        )}
      >
        <item.icon className={cn("size-[18px] shrink-0 self-start mt-px", active ? "text-warm" : "opacity-70")} aria-hidden />
        <span className="min-w-0">
          <span className="block">{item.label}</span>
          {note ? <span className="block text-caption font-normal opacity-75">{note}</span> : null}
        </span>
      </Link>
    </li>
  );
}

function Sidebar({ pathname, me, open, onToggle }: { pathname: string; me: Me | null } & GroupProps) {
  const status = useLiveStore((s) => s.status);
  const m = menuFor(me);
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[15.5rem] flex-col bg-rail text-rail-text lg:flex">
      <div className={cn("px-6 pt-6", me ? "pb-5" : "pb-8")}>
        <SidebarBrand me={me} />
      </div>
      {me ? <Account me={me} /> : null}
      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3">
        {m.top.length ? (
          <ul className={cn("space-y-0.5", m.callCenter.length && "mb-3")}>
            {m.top.map(({ item, note }) => (
              <SideLink key={item.href} item={item} pathname={pathname} note={note} />
            ))}
          </ul>
        ) : null}
        {m.callCenter.length ? (
          <>
            <GroupButton
              open={open}
              onToggle={onToggle}
              controls="menu-call-center"
              className="flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-small font-semibold text-rail-active transition-colors hover:bg-white/[0.05] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--teal)]"
            />
            <ul id="menu-call-center" hidden={!open} className="mt-0.5 space-y-0.5 pl-4">
              {m.callCenter.map((item) => (
                <SideLink key={item.href} item={item} pathname={pathname} />
              ))}
            </ul>
          </>
        ) : null}
        {m.soon ? (
          <ul className="mt-3 space-y-0.5" aria-label="Coming soon">
            {SOON.map((d) => (
              <li key={d.label}>
                <span className="flex h-10 cursor-default items-center gap-3 rounded-[10px] px-3 text-small font-semibold text-rail-text" aria-label={`${d.label}, coming soon`}>
                  <d.icon className="size-[18px] shrink-0 opacity-60" aria-hidden />
                  <span className="flex-1 opacity-80">{d.label}</span>
                  <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-caption font-medium text-teal">Soon</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </nav>
      <div hidden={!m.callCenter.length || pathname === "/progress" || pathname === "/review"} className="space-y-1 px-6 pt-4 pb-6 text-caption">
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

/** Phones: a tab in the full-width switch */
function PhoneTab({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center justify-center gap-1.5 rounded-[9px] px-1 text-[0.8125rem] font-medium whitespace-nowrap transition-colors",
        active ? "bg-panel text-ink shadow-sm" : "text-muted-foreground hover:text-ink",
      )}
    >
      <item.icon className={cn("size-4 shrink-0", active && "text-warm")} aria-hidden />
      {item.label}
    </Link>
  );
}

/** Phones: the departments coming later, under the Call Center tabs */
function SoonRow() {
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-2" aria-label="Coming soon">
      {SOON.map((d) => (
        <li key={d.label} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-[0.8125rem] font-medium text-muted-foreground" aria-label={`${d.label}, coming soon`}>
          <d.icon className="size-4 opacity-70" aria-hidden />
          {d.label}
          <span className="rounded-full bg-warm-tint px-1.5 text-caption text-warm-text">Soon</span>
        </li>
      ))}
    </ul>
  );
}

/** Phones: Progress (or Review) beside the Call Center heading */
function TopPill({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[0.8125rem] font-medium transition-colors",
        active ? "border-warm bg-warm text-white" : "border-line-strong bg-panel text-ink hover:bg-subtle",
      )}
    >
      <item.icon className="size-4" aria-hidden />
      {item.label}
    </Link>
  );
}

/** White header with the brand orange stripe on top */
function Header({ me, open, onToggle }: { me: Me | null } & GroupProps) {
  const pathname = usePathname();
  const m = menuFor(me);
  return (
    <header className="sticky top-0 z-20 border-t-[3px] border-b border-t-warm border-b-line bg-panel/95 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-panel/85">
      <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center gap-1 px-4 sm:px-6 lg:h-16 lg:px-8">
        <HeaderBrand me={me} />
        <div className="flex-1" />
        {/* ServiceTitan freshness: only on the call center pages, where the data is loaded */}
        {!m.callCenter.length || pathname === "/progress" || pathname === "/review" ? null : (
          <>
            <Freshness />
            <ViewToggle className="max-lg:hidden" />
          </>
        )}
        <ThemeToggle />
        <SignOut />
      </div>
      {/* Phones and tablets: the Call Center heading, with its tabs as a full-width switch under it */}
      {!m.callCenter.length && m.top.length > 1 ? (
        <nav aria-label="Main" className="px-4 pb-3 sm:px-6 lg:hidden">
          <div className="grid gap-1 rounded-[12px] bg-ground p-1" style={{ gridTemplateColumns: `repeat(${m.top.length}, minmax(0, 1fr))` }}>
            {m.top.map(({ item }) => (
              <PhoneTab key={item.href} item={item} pathname={pathname} />
            ))}
          </div>
        </nav>
      ) : m.callCenter.length ? (
        <nav aria-label="Main" className="px-4 pb-3 sm:px-6 lg:hidden">
          <div className="mb-1.5 flex items-center gap-2">
            <GroupButton
              open={open}
              onToggle={onToggle}
              controls="tabs-call-center"
              className="-ml-1 flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[8px] px-1 text-small font-semibold text-ink outline-none hover:bg-subtle focus-visible:ring-2 focus-visible:ring-[var(--cool)]"
            />
            {m.top.map(({ item }) => (
              <TopPill key={item.href} item={item} pathname={pathname} />
            ))}
          </div>
          <div id="tabs-call-center" hidden={!open} className="grid gap-1 rounded-[12px] bg-ground p-1" style={{ gridTemplateColumns: `repeat(${m.callCenter.length}, minmax(0, 1fr))` }}>
            {m.callCenter.map((item) => {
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
                  <item.icon className={cn("hidden size-4 shrink-0 min-[400px]:block", active && "text-warm")} aria-hidden />
                  {item.short ? (
                    <>
                      <span className="sm:hidden">{item.short}</span>
                      <span className="hidden sm:inline">{item.label}</span>
                    </>
                  ) : (
                    item.label
                  )}
                </Link>
              );
            })}
          </div>
          {pathname === "/progress" || pathname === "/review" ? null : <ViewToggle full className="mt-2" />}
          {m.soon ? <SoonRow /> : null}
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
  if (!last) return <span className="mr-2 h-4 w-10 shrink animate-pulse rounded bg-subtle sm:w-24" aria-hidden />;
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

const VIEWS: { value: ReportView; label: string; tip: string }[] = [
  { value: "activity", label: "Activity", tip: "Everything that happened in the dates picked" },
  { value: "cohort", label: "Cohort", tip: "What became of the calls that came in during the dates picked: their jobs, cancellations and money, whenever they happened" },
];

/** Activity View or Cohort View, for every call center page. `full`: the full-width row on phones and tablets. */
function ViewToggle({ full, className }: { full?: boolean; className?: string }) {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  return (
    <div className={cn("flex shrink-0 rounded-[10px] border border-line-strong p-0.5", full ? "grid grid-cols-2 bg-panel" : "ml-1", className)} role="radiogroup" aria-label="Report view">
      {VIEWS.map((v) => (
        <Tooltip key={v.value}>
          <TooltipTrigger asChild>
            <button
              type="button"
              role="radio"
              aria-checked={view === v.value}
              onClick={() => setView(v.value)}
              className={cn("rounded-[8px] px-2.5 text-caption font-medium whitespace-nowrap", full ? "h-9" : "h-8", view === v.value ? "bg-ink text-on-ink" : "text-muted-foreground hover:text-ink")}
            >
              {v.label} View
            </button>
          </TooltipTrigger>
          <TooltipContent>{v.tip}</TooltipContent>
        </Tooltip>
      ))}
    </div>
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
