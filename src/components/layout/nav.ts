import { ClipboardList, Headset, ListChecks, type LucideIcon, PieChart } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** Shorter label for the phone tab bar, where there is less room */
  short?: string;
  icon: LucideIcon;
}

/** Show the Stats tab (menu and the "/" page). Set to false to hide it; "/" then opens Callbacks. */
export const SHOW_STATS = true;

export const NAV: NavItem[] = [
  ...(SHOW_STATS ? [{ href: "/", label: "Callcenter Stats", short: "Stats", icon: PieChart }] : []),
  { href: "/callbacks", label: "Callbacks", icon: ListChecks },
  { href: "/scorecard", label: "Weekly Scorecard", short: "Scorecard", icon: ClipboardList },
];

/** The menu heading the tabs sit under; click it to show or hide them */
export const NAV_GROUP = { label: "Call Center", icon: Headset };

/** Where the logo and "/" take you */
export const HOME = NAV[0].href;

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
