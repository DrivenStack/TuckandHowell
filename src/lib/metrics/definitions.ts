/**
 * Every metric shown in the app. Names are written the way the owner would say them.
 * Components look metrics up here so name, explanation and source are identical everywhere.
 */
export type MetricSource = "ServiceTitan" | "Dialpad" | "ServiceTitan and Dialpad";

export type MetricFormat = "count" | "percent" | "currency" | "minutes" | "duration";

export interface MetricDefinition {
  id: MetricId;
  name: string;
  explanation: string;
  formula: string;
  source: MetricSource;
  format: MetricFormat;
  /** Whether a higher value is good. Drives the better / worse color. */
  higherIsBetter: boolean;
  group: "Calls" | "Callbacks" | "Bookings" | "Revenue" | "Team" | "AI Voice Agent" | "Leads" | "Marketing";
}

export const METRIC_IDS = [
  "callbacks_total",
  "callbacks_called_back",
  "callbacks_still_open",
  "callbacks_called_back_rate",
  "callbacks_speed",
] as const;

export type MetricId = (typeof METRIC_IDS)[number];

const defs: Omit<MetricDefinition, "id">[] = [
  {
    name: "Call backs owed",
    explanation: "Inbound calls nobody answered (Abandoned, Missed), plus calls where the caller asked to be called back (tagged Callback by Broccoli AI).",
    formula:
      "Inbound calls marked Abandoned with no agent on them, plus other inbound calls with no agent, plus inbound calls tagged Callback that were not booked (calls typed Not a lead are left out)",
    source: "ServiceTitan",
    format: "count",
    higherIsBetter: false,
    group: "Callbacks",
  },
  {
    name: "Got called back",
    explanation:
      "Call backs owed that are sorted: someone called the number back within 3 days, or the caller called us again (any time later) and a CSR answered.",
    formula: "Calls followed by an outbound call to the caller's number, or an answered inbound call from it",
    source: "ServiceTitan",
    format: "count",
    higherIsBetter: true,
    group: "Callbacks",
  },
  {
    name: "Call backs still open",
    explanation: "Callers we owe a call back that nobody has called back yet.",
    formula: "Call backs owed − got called back",
    source: "ServiceTitan",
    format: "count",
    higherIsBetter: false,
    group: "Callbacks",
  },
  {
    name: "Called back rate",
    explanation: "Out of every call back owed, the share we have called back.",
    formula: "Got called back ÷ call backs owed",
    source: "ServiceTitan",
    format: "percent",
    higherIsBetter: true,
    group: "Callbacks",
  },
  {
    name: "Typical callback speed",
    explanation:
      "How long a customer usually waits for our first call back, counted from when we open (7 am to 7 pm). Half wait less than this. Calls the customer sorted by calling us again are left out.",
    formula: "Median of (first call back − request time during open hours)",
    source: "ServiceTitan",
    format: "minutes",
    higherIsBetter: false,
    group: "Callbacks",
  },
];

export const METRICS: Record<MetricId, MetricDefinition> = Object.fromEntries(
  METRIC_IDS.map((id, i) => [id, { id, ...defs[i] }]),
) as Record<MetricId, MetricDefinition>;

export const metric = (id: MetricId) => METRICS[id];
