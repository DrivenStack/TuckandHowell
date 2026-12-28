import type { Board, Job, JobState } from "./types";

/**
 * The board the first time it is opened: the jobs and stops of the plan, nothing else.
 * Lines, asks, gaps and "finished" entries are added on the Review page and approved there.
 */
const job = (id: string, name: string, blurb: string, state: JobState, stops: string[], done: number): Job => ({
  id,
  name,
  blurb,
  state,
  stops: stops.map((s, i) => ({ id: `${id}-${i + 1}`, name: s, done: i < done, notes: [] })),
});

export function seedBoard(): Board {
  return {
    jobs: [
      job("call-center", "Call center", "Every call, call back and booking in one place.", "building", ["Call back list", "Team stats", "Hot leads", "Weekly scorecard", "A login for each role"], 3),
      job("marketing", "Marketing spend", "Know what every marketing dollar brings back.", "planning", ["Searchlight connected", "List every cost", "Match costs to campaigns", "Check against accounting", "Return on one page"], 1),
      job("service", "Service department", "Stop parts and materials slipping through.", "planning", ["Parts tracking", "Material checks", "Truck restock orders", "Warranty claims"], 1),
      job("leaderboards", "Team leaderboards", "Your own version of the TV screens and phone app.", "later", ["Review DataCube", "Agree the five numbers", "Try it with one team", "Live on the TVs"], 0),
    ],
    asks: [],
    finished: [],
    gaps: [],
    drafts: [],
    feedback: [],
    checked: null,
  };
}
