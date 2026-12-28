/**
 * The Progress board: what DrivenStack is building on this platform, shown to the Super Admin.
 * The DrivenStack team writes draft lines and approves them on the Review page; only approved
 * lines reach the Progress page.
 */

/** Where a job sits in the plan */
export type JobState = "building" | "planning" | "later" | "done";

export interface Note {
  id: string;
  text: string;
  at: number;
  by: string;
}

/** One step of a job. The first stop not done is where "we are now" */
export interface Stop {
  id: string;
  name: string;
  done: boolean;
  /** Approved lines about this stop, oldest first */
  notes: Note[];
}

export interface Job {
  id: string;
  name: string;
  /** One line: what the job is for */
  blurb: string;
  state: JobState;
  stops: Stop[];
}

/** Something the Super Admin needs to do */
export interface Ask {
  id: string;
  title: string;
  why: string;
  at: number;
  doneAt: number | null;
  doneBy: string | null;
}

/** A line under "Finished lately" */
export interface Finished {
  id: string;
  text: string;
  at: number;
}

/** A gap found in the data, and what it is worth */
export interface Gap {
  id: string;
  title: string;
  detail: string;
  /** e.g. "$6,968", or "Working out value" */
  value: string;
  at: number;
}

/** What a draft becomes once approved */
export type DraftKind = "update" | "finished" | "ask" | "gap";

export interface Draft {
  id: string;
  kind: DraftKind;
  /** update / finished: the job and stop it is about */
  jobId: string | null;
  stopId: string | null;
  /** The line itself (for ask and gap: the title) */
  text: string;
  /** ask: why it matters; gap: what was found and the next step */
  detail: string;
  /** gap: what it is worth */
  value: string;
  /** Where the line came from, e.g. "#tuckandhowell-callcenter" */
  source: string;
  by: string;
  at: number;
}

/** A question or comment the Super Admin sent from a job */
export interface Feedback {
  id: string;
  jobId: string;
  stopId: string | null;
  text: string;
  by: string;
  at: number;
  answeredAt: number | null;
  answeredBy: string | null;
}

export interface Board {
  jobs: Job[];
  asks: Ask[];
  finished: Finished[];
  gaps: Gap[];
  drafts: Draft[];
  feedback: Feedback[];
  /** The last approval: "Checked by Bilal on Wed, Dec 23" */
  checked: { by: string; at: number } | null;
}

/** What the Super Admin's Progress page gets: approved work only, no drafts */
export interface ProgressView {
  jobs: Job[];
  asks: Ask[];
  finished: Finished[];
  gaps: Gap[];
  checked: Board["checked"];
  /** Questions this person sent and when they were answered */
  feedback: Feedback[];
}

/** What the DrivenStack team's Review page gets: everything */
export interface ReviewView extends Board {
  /** Where the board is saved: "memory" means it is lost when the server restarts */
  storage: "supabase" | "memory";
}
