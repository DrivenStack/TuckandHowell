import { ListChecks, type LucideIcon, PieChart } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** The Stats tab is switched off for now. Set to true to bring it back (menu and the "/" page). */
export const SHOW_STATS = false;

export const NAV: NavItem[] = [
  ...(SHOW_STATS ? [{ href: "/", label: "Stats", icon: PieChart }] : []),
  { href: "/callbacks", label: "Callbacks", icon: ListChecks },
];

/** Where the logo and "/" take you */
export const HOME = NAV[0].href;

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
