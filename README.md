# Tuck & Howell Call Center

A mobile-first web app for Tuck & Howell's call center, running on **live ServiceTitan data**. It has three tabs:

- **Stats**: a dashboard for any date range (up to 62 days). It answers: did we call them back and how fast, did they call us back, which call backs are still open, which campaigns bring calls and booked jobs, what each lead was invoiced and paid, whether faster call backs book more jobs, and how each agent performs (green to red). To hide it, set `SHOW_STATS = false` in `src/components/layout/nav.ts`; `/` then opens Callbacks.
- **Callbacks:** a live table of every missed and abandoned call. Every count on it is of open calls only. It opens on **Callback needed**: only the calls nobody has called back yet (the red rows). Choose Done to see the finished ones; when someone calls a customer back, the row turns done and leaves the Callback needed list. New calls appear on their own. A second view, **Hot leads**, lists callers who asked for new work and did not book (link: `/callbacks#hot-leads`), with 3 follow-up tries to tick per lead.
- **Scorecard**: a weekly scorecard (Monday to Sunday): missed calls, declined calls, cancellation rate and cancellation reasons, next to the week before. The week is kept in the address (`/scorecard?week=2026-12-14`), so a reload shows the same week.

There is no dummy data. Every number comes from ServiceTitan's Telecom API.

## Run it

Requires Node 20 or newer.

1. Put the ServiceTitan credentials in `.env` at the project root (it is ignored by Git, never commit it):

   ```
   service_titan_client_id=...
   service_titan_secret=...
   service_titan_app_key=...
   service_titan_tenant_id=...
   ```

   The tenant id is optional; if it is missing the app reads it from the access token.

2. Start the app:

   ```bash
   npm install
   npm run dev        # http://localhost:3000
   ```

Other scripts:

```bash
npm run lint       # ESLint
npm run typecheck  # TypeScript, strict
npm test           # Vitest: call back rules
npm run build      # production build
```

## Sign in

Every page and the API need a signed-in user; anyone else lands on `/login`. Logins and what each person can see live in **Supabase**:

| Table | What it holds |
|---|---|
| `app_users` | each login: username, display name ("Checked by" on Progress), role, `is_active`, scrypt password hash (never the password) |
| `roles` | superadmin (Super Admin), admin (Admin), team (DrivenStack), and any role you add |
| `permissions` / `role_permissions` | what each role can open and do, e.g. `page.callbacks`, `proof.view`, `progress.edit` |
| `user_permission_overrides` | give or take one permission for one person |
| `login_attempts`, `audit_log` | wrong passwords (5 in 15 minutes pauses sign-in, across every server) and who changed what |

The menu, the pages and the APIs all follow the permissions (`src/lib/auth/access.ts`; `src/proxy.ts` checks every request). Users and permissions are read at most once a minute, so a new user, a changed role or `is_active = false` takes effect within a minute with no code change or redeploy. Each person lands on their first page after signing in.

```
SUPABASE_URL=https://<project id>.supabase.co   # the API address (Project Settings > API), not the dashboard link
SUPABASE_SECRET_KEY=sb_secret_...              # the secret key: server only, never NEXT_PUBLIC_
app_session_secret=...                         # signs the session cookie
```

Logins (prints the password once; stores only the hash):

```bash
node scripts/users.mjs add <username> <role> ["Display name"]   # a new login, e.g. add sami admin "Sami"
node scripts/users.mjs password <username>                     # a new password
node scripts/users.mjs list                                     # everyone, with role and last sign-in
node scripts/users.mjs import                                   # copy the .env logins into Supabase (done once)
```

To switch a login off, set `is_active` to false in the Supabase Table Editor. Without the Supabase settings (or while `app_users` is empty) the app falls back to the three logins in `.env` (`app_login_*`, `app_superadmin_*`, `app_team_*`, made with `scripts/make-login.mjs`) and the same permissions built in. Sessions last 7 days (an httpOnly cookie, HTTPS-only when the site runs on HTTPS). To sign everyone out, change `app_session_secret`.

## Proof for every number (Super Admin)

Signed in as Super Admin, a small check-mark button sits next to each number and percentage on Callcenter Stats, the Weekly Scorecard and the Hot leads tiles. It opens a panel with:

- the number on the page next to the same number worked out again from the records (they should match; if ServiceTitan changed since the page loaded, it says so),
- how the number is counted, and how to find it in ServiceTitan,
- every ServiceTitan record behind it: Call ID, job number (links to the job), customer (link), agent, call type, and why it counts; for a share, which records are in the top part; for money, each job's invoices,
- a CSV of the list.

The list comes from the same calculation as the page (`computeStats` and `scoreWeek` report each record they count), so it always adds up to the number. `GET /api/proof` answers the Super Admin only (403 for Admin), and reads only. Call back and hot lead lists also show each call's ServiceTitan Call ID (and in their CSV) to the Super Admin. ServiceTitan page links are in `src/lib/proof/links.ts`; the code is in `src/lib/proof/` and `src/components/proof/`.

## Progress and Review

**Progress** (`/progress`, Super Admin only) shows what DrivenStack is building on the platform, in plain English: what needs the owner (with **Mark as done**), each job as a row of stops with a van at the stop we are at now (tap a stop for its updates and a **Question or feedback?** box), what was finished lately, and gaps found in the data.

**Review** (`/review`, DrivenStack login only) is where those lines are written and approved. Nothing reaches Progress until it is approved:

- **Draft lines**: an update on a stop, a stop finished (approving it ticks the stop and lists it under Finished lately), something the owner needs to do, or a gap found. Edit a line, then **Approve** or **Leave out**. "Checked by" on Progress shows the approver's display name.
- **Questions from the owner**: what the Super Admin sent from Progress; mark each answered (they see it on Progress).
- **Jobs and stops**: add, rename, reorder or remove jobs and stops, set where each job sits (Building now, Planning, Later, Done), tick stops done.
- **Live on Progress**: remove an approved item from the owner's page.

The DrivenStack login sees only these two pages (the call center pages and their data are refused), the Admin sees neither, and the Super Admin cannot see Review (all set by permissions). The board is saved in the `progress_*` tables in Supabase. Reviewed drafts are kept with their status (approved or left out), and items taken off the page keep a `removed_at` date, so nothing is lost.

Without Supabase the board is kept in memory and lost on restart (the Review page warns). Nothing is written to ServiceTitan. Code: `src/lib/progress/` (the rules are in `actions.ts`), `src/app/api/progress/`, `src/components/views/progress.tsx` and `review.tsx`.

## How live updates work

- The browser never sees the credentials. It calls the app's own endpoint, `GET /api/callbacks?from=<ms>&to=<ms>`, which talks to ServiceTitan on the server.
- The server signs in with the client credentials (token cached until it expires) and keeps an in-memory copy of the calls. The first request for a date range downloads every call in it. After that, each sync asks ServiceTitan only for calls **modified since the last sync** (`modifiedOnOrAfter`), at most every 8 seconds, so it is fast and light.
- Call memos come from ServiceTitan's calls export (the only API that has them). It is read from the start of the date range once, then continued from its own bookmark, so each sync only gets memos added or changed since. If it fails, calls still load and memos catch up on the next sync.
- The Callbacks page asks the endpoint every **15 seconds** (and right away when the tab becomes visible again). A new abandoned or missed call, or a call back, shows up within about 15 seconds, with a notification.
- ServiceTitan does not push call events, so this is polling. For instant updates, ServiceTitan webhooks or Dialpad events could replace it later without changing the pages.

## Stats

`GET /api/stats?from=<ms>&to=<ms>` (server, signed in only) reads calls, jobs, invoices, campaigns and employees from ServiceTitan (read only) and works out every number in `src/lib/stats/compute.ts` (tested in `compute.test.ts`). The page refreshes it every minute. The first load of a new date range can take about 20 seconds; after that it is near instant.

The top tiles: **Calls in**, **Open call backs**, **Booked calls** (inbound calls the CSR typed Booked; the number Lace AI reports as booked), **Jobs created** (every job created in the dates, from calls, the web scheduler, the office and recalls), **Invoiced** and **Paid**.

| Section | How it is worked out |
|---|---|
| Call backs | Only call backs that are **still open** are counted, with the same rules as the Callbacks page, so the number always equals Callback needed for the same date range. How fast we call back is shown as shares, not counts. |
| Call back time vs booking rate | Calls we called back, grouped by how fast. Booked means a job for that customer, or a Booked call with that number, within 3 days of the call back. Groups with fewer than 5 calls are left out of the headline and flagged in the tooltip. |
| Campaigns | The call's campaign in ServiceTitan, or else the campaign that owns the dialed tracking number. Jobs, invoiced and paid come from the job's campaign. |
| Lead to invoice | A lead is a Booked or Unbooked lead call, or a call back needed. Its job is the job ServiceTitan links to the call, or else the customer's first job within 3 days. Paid = invoice total minus balance. |
| Team performance | Each agent's booking rate: calls booked ÷ calls where the caller wanted work (ServiceTitan lead calls, typed Booked or Unbooked). Colored green to red: 85%+ Excellent, 75–84% Good, 65–74% OK, 50–64% Low, under 50% Needs attention; fewer than 5 such calls is not rated. Cut-offs in `src/lib/stats/performance.ts`. People who are not in the call center are left out (`NOT_CALL_CENTER` in `src/lib/stats/compute.ts`); their calls still count in the company totals. On a computer, **Convert to table view** swaps the bars for a table with every number (by month for longer ranges). On a phone, tap a person to see their own numbers. |

## The rules

All in `src/lib/callbacks/live.ts`, tested in `live.test.ts`:

| Rule | Detail |
|---|---|
| Abandoned | Inbound call with ServiceTitan call type **Abandoned** (the caller hung up before anyone answered). Calls typed Abandoned that have an agent on them are left out, matching the team's report. |
| Missed | Any other inbound call with **no agent** on it |
| Callback request | Inbound call tagged **Callback** in ServiceTitan (Broccoli AI adds it when the caller asks to be called back), unless the call is **Booked**: a booked call needs no call back. Same done rules: once we call back or the caller gets through to a CSR, the tag no longer matters. |
| Not a lead | Calls ServiceTitan types **Not a lead** (spam, vendors, hidden voicemails) are left out completely |
| Call back | Any outbound call to the caller's number within 3 days. It marks the row **done** and moves it down. |
| Customer called us | No call back from us, but the caller called again later (any time) and a CSR answered. The row is **done**, marked "no call back from us", and left out of our callback speed. |
| Attempt | Our outbound calls to that number, up to the one that reached them |
| Reached CSR? | A call back of 20 seconds or more, or the caller reaching a CSR |
| Callback speed | From the missed call to the first call back. Overnight calls are timed from 7 am. |
| Picked up by | Who answered the call: **Broccoli AI** (agent "Broccoli" in ServiceTitan), a **CSR** (with their name), or **nobody**. Shown above the memo, and in the CSV. |
| What happened | The call's **Call Memo** in ServiceTitan (Broccoli AI's summary or the CSR's note). ServiceTitan's automatic job notes ("Booked", "Added note"...) are left out; with no memo, the call reason is shown. |
| Done? | Ticked automatically by a call back. To tick it by hand you write a short reason. The app adds one line to the call's **Call Memo** in ServiceTitan, such as `Call back done (12/15/2026 10:40 am, lindsey): Spoke by text`, and reads it back on every sync, so it is done for everyone. Unticking adds `Call back reopened (...)`; the call is then open until there is new contact. The last line wins. The call type and everything else on the call stay as they are. Code: `src/lib/callbacks/done-note.ts` and `markCallback` in `src/lib/servicetitan/calls.ts`. Done notes and hot lead tries are the only things the app writes to ServiceTitan: one line added to a call memo (needs the calls write permission). |

Phone numbers are matched on their last 10 digits, so `+18645550101` and `(864) 555-0101` are the same caller.

The table fits the page with no sideways scrolling: When, Caller (name, phone, type, length), What happened, Action needed (with attempts and whether a CSR reached them) and Done?. **Export to CSV** still gives one column per detail.

ServiceTitan does not record whose line rang when nobody picked up. Dialpad has that, and can add an "Assigned to" column once it is connected.

## Hot leads

All in `src/lib/callbacks/hot-leads.ts`, tested in `hot-leads.test.ts`. Served by `GET /api/hot-leads?from=<ms>&to=<ms>` (calls plus ServiceTitan's jobs export), refreshed every 30 seconds.

| Rule | Detail |
|---|---|
| Hot lead | Inbound call ServiceTitan types **Unbooked** (a lead call that was not booked), picked up by a CSR or Broccoli AI |
| Left out | Call reason **Wrong Number** or **Don't Provide Service Needed**. Every other reason is kept (Membership inquires, Didn't Want To Pay Dispatch Fee, Price Shopping...). |
| Hot | Not booked, and the call was less than **7 days** ago |
| Booked | A job created for that customer after the call (or linked to the call), or a **Booked** call with that number after it, ours or theirs. Also when it happens after the lead was lost. A new caller who gets a customer record on a later call is matched through that record. |
| Lost | Not booked within 7 days of the call |
| One lead per number | Several Unbooked calls from one number in the range are one lead, shown at the latest call with "Called N times" |
| Follow-up calls | Our outbound calls to the number after the lead call; reached means one lasted 20 seconds or more |
| Follow-up tries | 3 boxes per lead. Ticking the next box asks what happened (No answer, Talked still deciding, Declined) and an optional note, and adds a line to the lead call's **Call Memo** in ServiceTitan, such as `Hot lead try 1 (12/22/2026 10:40 am, lindsey): No answer - left a voicemail`. Only the last try can be unticked (adds `Hot lead try 1 undone (...)`). Code: `src/lib/callbacks/lead-touches.ts` and `markLeadTry` in `src/lib/servicetitan/calls.ts`. |
| Done | All 3 tries ticked, or the customer Declined on any try. A Done lead leaves the Hot list. Booked still wins over Done. A new Unbooked call from the same number starts a new lead with fresh tries. |

The Stats page has a Hot leads panel with the same numbers: booked, still hot, done, lost, and hot leads nobody has called yet (no follow-up call and no try ticked).

## Weekly scorecard

`GET /api/scorecard?week=<ms>` (server, signed in only) reads calls, jobs and job cancellations from ServiceTitan (read only), for the chosen week and the week before, up to 12 weeks back. Rules in `src/lib/stats/scorecard.ts`, tested in `scorecard.test.ts`. Refreshed every minute.

| Number | How it is worked out |
|---|---|
| Missed calls | The same calls as the Callbacks page, typed Abandoned or Missed, received that week. Still open: nobody has called back and they have not got through since. |
| Declined calls | Inbound lead calls typed **Unbooked**: the caller wanted work and did not book. Shown as a share of all lead calls (Booked + Unbooked), with the call reasons. Hot leads marked Declined on a follow-up try that week are counted beside it. |
| Cancellation rate | Of the jobs created that week, the share now **Canceled** in ServiceTitan. A job canceled later still counts against the week it was booked, so a recent week can go up. |
| Cancellation reasons | The cancel reason (and note) picked in ServiceTitan for those canceled jobs (job cancel logs export). Old reasons renamed "...deactivated" show their plain name. |

## Folder structure

```
src/
  app/
    page.tsx                  Stats
    callbacks/page.tsx        Callbacks
    scorecard/page.tsx        Weekly scorecard
    api/callbacks/route.ts    Live call backs endpoint (server)
    api/callbacks/done/route.ts  Marks a call back done, with a reason (server)
    api/stats/route.ts        Stats endpoint (server)
    api/hot-leads/route.ts    Hot leads endpoint (server)
    api/hot-leads/try/route.ts  Saves a hot lead follow-up try (server)
    api/scorecard/route.ts    Weekly scorecard endpoint (server)
  components/
    app/                      Providers (theme) and hooks (clock, live polling, layout)
    layout/                   App shell: sidebar, header with live status
    charts/                   Recharts kit and the small line graph
    common/                   Page header, date range picker, sortable paged table (TanStack), empty states
    ui/                       shadcn/ui primitives (Radix), styled to DESIGN.md
    stats/                    Stats dashboard sections
    views/                    stats.tsx, callbacks.tsx, hot-leads.tsx, scorecard.tsx, done and try dialogs
  lib/
    servicetitan/
      client.ts               Sign-in, token cache, paged GETs, one PUT (server only)
      calls.ts                Live call cache with incremental sync, done notes and hot lead tries (server only)
      business.ts             Jobs, invoices, job cancellations, campaigns and employees (server only)
    callbacks/live.ts         Call back rules, speed groups, time bins (shared)
    callbacks/done-note.ts    The "Call back done" line in a call's memo (shared)
    callbacks/hot-leads.ts    Hot lead rules (shared)
    callbacks/lead-touches.ts The "Hot lead try" lines in a call's memo (shared)
    stats/compute.ts          Every Stats number (shared)
    stats/scorecard.ts        Every weekly scorecard number (shared)
    metrics/definitions.ts    Name, plain explanation, formula and source of every number
    range.ts, format.ts, time.ts
  store/                      Zustand: theme (saved), live connection status
DESIGN.md                     Design tokens, layout, principles
```
