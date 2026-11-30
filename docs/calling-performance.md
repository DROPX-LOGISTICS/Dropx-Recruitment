# Calling Performance

The existing Workforce performance menu is now labelled Calling Performance.
Its permission key (`Recruiter Performance`) and URL (`/workforce/telecaller-performance`)
remain compatible with existing role grants and bookmarks.

The default report is today in Asia/Kolkata. One row per person expands into
day, station, candidate role/designation, attended leads, update count and latest
recorded statuses. Lead details are available within each group. Date range,
search and dependent multi-select people/station/role filters apply to all totals.

Calling activity uses the explicit history editor, regardless of recruitment
function, current activation or current assignment. Legacy attribution is used
only when unambiguous; referral ownership never overrides an explicit actor.
Status changes, repeat contact attempts, joining records and manual notes/status/
follow-up changes count. Imports, assignment-only edits and automated messages
do not. Each lead counts once per person in the selected period. Overall unique
leads are deduplicated across people. Updates remain separate from unique leads.
Daily breakdowns retain the latest status recorded by that person on that day;
they never substitute the lead's current status. Station/role use the current
lead mapping because historical events do not reliably snapshot these fields.

Company, workforce stream, location, designation, menu and personal-view
restrictions are applied server-side. View-as-user headers are retained on
refresh. The endpoint fetches dated history and only the touched scoped leads;
it does not query onboarding or operations retention data for this calling view.
Combined recruitment and influencer performance retain their existing sources.

Verification: calling attribution/date/deduplication/filter unit tests, endpoint
scope/auth tests, DOM expansion/filter/preview/cancellation checks, and replay
against 30 November 2026 recorded activity (187 updates, 171 leads, 3 people).
