import { ClipboardCheck, ClipboardList, Flag, Headset, ListChecks, type LucideIcon, Megaphone, PieChart, Wrench } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar, where there is less room */
  short?: string;
  icon: LucideIcon;
  /** Shown to people with any of these permissions (see lib/auth/access.ts) */
  perms: string[];
}

/** Show the Stats tab (menu and the "/" page). Set to false to hide it; "/" then opens Callbacks. */
export const SHOW_STATS = true;

export const NAV: NavItem[] = [
  ...(SHOW_STATS ? [{ href: "/", label: "Callcenter Stats", short: "Stats", icon: PieChart, perms: ["page.callcenter_stats"] }] : []),
  { href: "/callbacks", label: "Callbacks", icon: ListChecks, perms: ["page.callbacks"] },
  { href: "/scorecard", label: "Weekly Scorecard", short: "Scorecard", icon: ClipboardList, perms: ["page.scorecard"] },
];

/** The menu heading the tabs sit under; click it to show or hide them */
export const NAV_GROUP = { label: "Call Center", icon: Headset };

/** What DrivenStack is building (the DrivenStack team sees it as a preview) */
export const PROGRESS_ITEM: NavItem = { href: "/progress", label: "Progress", icon: Flag, perms: ["page.progress", "progress.preview"] };

/** menu.soon_departments: departments coming to the platform later, shown as "Soon" (not links yet) */
export const SOON: { label: string; icon: LucideIcon }[] = [
  { label: "Marketing", icon: Megaphone },
  { label: "Service", icon: Wrench },
];

/** Approve lines before they go on Progress */
export const REVIEW_ITEM: NavItem = { href: "/review", label: "Review", icon: ClipboardCheck, perms: ["page.review"] };

/** Where the logo and "/" take you */
export const HOME = NAV[0].href;

/** Can someone with these permissions see this item? */
export const allowed = (item: Pick<NavItem, "perms">, permissions: string[] | undefined) => !!permissions && item.perms.some((p) => permissions.includes(p));

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
