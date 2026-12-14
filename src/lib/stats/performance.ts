/**
 * Green-to-red performance colors for agents.
 *
 * Measured on lead calls: of the callers who wanted work (calls typed Booked or Unbooked), how many
 * did the agent book? Calls that are not leads (existing jobs, billing, spam) do not count against
 * anyone. Cut-offs are set around the team's usual rate (about 78% over the last 30 days); change
 * them here.
 */
import { ratio } from "@/lib/format";

/** Fewer lead calls than this is too few to judge: shown gray */
export const MIN_LEAD_CALLS = 5;

export type Level = 1 | 2 | 3 | 4 | 5;

export const PERFORMANCE_BANDS: { level: Level; min: number; label: string; word: string }[] = [
  { level: 1, min: 0.85, label: "85% or more", word: "Excellent" },
  { level: 2, min: 0.75, label: "75–84%", word: "Good" },
  { level: 3, min: 0.65, label: "65–74%", word: "OK" },
  { level: 4, min: 0.5, label: "50–64%", word: "Low" },
  { level: 5, min: 0, label: "Under 50%", word: "Needs attention" },
];

/** 1 (green, best) to 5 (red); null when there are too few lead calls to judge */
export function performanceLevel(booked: number, leadCalls: number): Level | null {
  if (leadCalls < MIN_LEAD_CALLS) return null;
  const rate = ratio(booked, leadCalls);
  return (PERFORMANCE_BANDS.find((b) => rate >= b.min) ?? PERFORMANCE_BANDS[PERFORMANCE_BANDS.length - 1]).level;
}
