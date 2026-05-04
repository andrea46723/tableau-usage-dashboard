# Tableau Usage Audit Dashboard

Internal tool for auditing Tableau workbook and user activity to inform keep/deprecate decisions, license rightsizing, and role verification.

Built with Node.js + Express. Data from BigQuery. Deployable to Google Cloud Run.

> **Adapting for your organization?** See the companion docs:
> - [`DATA_CONTRACTS.md`](DATA_CONTRACTS.md) — full input file schemas, grain, required columns, and example rows
> - [`METRICS.md`](METRICS.md) — every dashboard metric defined with calculation logic and caveats
> - [`ADAPTING_FOR_YOUR_ORG.md`](ADAPTING_FOR_YOUR_ORG.md) — step-by-step porting guide and list of org-specific constants to change
> - [`sample-data/`](sample-data/) — synthetic CSVs for testing the pipeline end-to-end

---

## What it does

Five views, all driven by the same sidebar filters:

| View | Purpose |
|---|---|
| **Overview** | KPI metrics, activity-over-time chart, event breakdown, top users, users-by-role bar chart |
| **Workbooks** | Sortable item-level table with Signal (Keep / Monitor / Review) and Usage % bars |
| **Pivot** | Cross-tab of views by workbook x team/group, with columns sorted by total views |
| **Users** | Full user table with event counts, role badges, location, and group |
| **Verify** | Staff roster pulled from HR data, searchable and sortable by column |

### Filters

- **Time range**: 30 days, 90 days, 12 months, 2 years
- **Location**: NeST, School-Based, Contractor, Undecided
- **School**: hierarchical region to school checkboxes (School-Based only)
- **Group**: cascades from location/school selection
- **Role**: Viewer or Admin (Site Administrator Creator)
- **Staff status**: Active staff (default), Inactive / legacy, All staff — see note below
- **Workbook (pivot)**: text filter, applies client-side to Pivot
- **Sort workbooks by**: Views or Unique users

**Staff Status filter note:** The Staff Status filter is fully supported only when `data/item_usage.json` is present. This file stores Tableau Access View events at the individual user + item + month grain so the server can join against the current staff roster at query time. Without it, the Workbooks and Pivot views fall back to pre-aggregated files (`items_by_location.json`, `items_by_role.json`) that cannot be filtered by staff active/inactive status; a warning will appear in those views when the filter is active.

---

## How data flows

```text
BigQuery -> CSV export -> csv-exports/ -> node scripts/csv-to-data.js -> data/*.json -> server reads on request
```

The server runs in **static mode** by default (`DATA_MODE=static`), serving pre-generated JSON files. Static mode is the safest demo mode. Switch to `DATA_MODE=live` to query BigQuery in real time (requires credentials).

---

## Static Mode Data Contract

Current static mode is centered on `events.json` plus a small set of item/staff exports. Keep these files in `data/`; do not commit them because they contain PII.

| Status | File | Used by | Notes |
|---|---|---|---|
| **Required** | `events.json` | `/api/summary`, `/api/activity`, `/api/users`, `/api/roles` | Backbone of static mode. One row per month/user/role/event with a count. |
| **Optional fallback** | `items.json` | `/api/items` fallback | Base Workbooks view table when `item_usage.json` and more specific pre-aggregated files are absent. |
| **Recommended** | `job_titles.json` | All tabs, all filters | Staff enrichment source of truth. Rebuilt from Workday via `node scripts/build-staff.js`. Contains `is_active` and `source` fields. Needed for Verify tab, staff status filter, and all people-scoping filters. |
| **Recommended** | `item_usage.json` | `/api/items`, `/api/pivot` | **Preferred source for Workbooks and Pivot.** User-grain view events (user + item + month). Enables the Staff Status filter on Workbooks and Pivot. Generate from `queries.sql` Query 11. |
| **Optional fallback** | `items_by_location.json` | `/api/items`, `/api/pivot` | Used when `item_usage.json` is absent. Enables Pivot and location/school/group filtering in Workbooks; Staff Status filter not supported here. |
| **Optional fallback** | `items_by_role.json` | `/api/items` | Used when `item_usage.json` is absent and a role filter is active. |
| **Legacy/debug** | `summary.json`, `activity.json`, `activity_by_role.json`, `users.json`, `roles.json` | None in current static frontend flow | Older pre-aggregated outputs. Current static mode derives these from `events.json`. |
| **Legacy/unused by current frontend** | `workbooks.json`, `workbooks_by_role.json` | `/api/workbooks` only | Endpoint remains for compatibility/debugging, but the current frontend uses `/api/items`. |

Minimum files for a basic static run: `events.json` and `items.json`.

Recommended files for a full-featured run with Staff Status filtering: `events.json`, `item_usage.json`, and `job_titles.json`.

---

## Local setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# DATA_MODE=static is the default; no credentials needed for local dev
```

### 3. Generate data

**Option A — Use synthetic sample data (no BigQuery required)**

```bash
cp sample-data/staff_roster.csv "csv-exports/Staff Directory Raw.csv"
node scripts/build-staff.js
cp sample-data/events.csv sample-data/item_usage.csv csv-exports/
node scripts/csv-to-data.js
rm "csv-exports/Staff Directory Raw.csv" csv-exports/events.csv csv-exports/item_usage.csv
```

**Option B — Use real BigQuery exports**

Run the needed queries in `queries.sql` in the BigQuery console, export each result as CSV, drop the CSV files into `csv-exports/`, then run:

```bash
node scripts/csv-to-data.js
```

The script auto-detects which JSON file each CSV belongs to from its column headers and writes to `data/`. See `DATA_CONTRACTS.md` for full column schemas.

### 4. Run locally

```bash
npm run dev
# or
npm start
```

Open [http://localhost:3000](http://localhost:3000).

To stop the server: Ctrl+C in the terminal, or find the PID with `netstat -ano | grep :3000` and kill it.

---

## Queries

> **Note for external users:** The queries in `queries.sql` reference Rocketship Education's BigQuery project and table (`kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`). Replace this reference with your own event source. The output column names and grains must match the schemas in `DATA_CONTRACTS.md`. See `ADAPTING_FOR_YOUR_ORG.md` → Step 1 for guidance on producing compatible CSV exports from Tableau Server, Tableau Cloud, or another data warehouse.

All queries live in `queries.sql`. Run the needed query in BigQuery, export as CSV, drop in `csv-exports/`, then run `node scripts/csv-to-data.js`.

| Status | Output file | Enables |
|---|---|---|
| Required | `events.json` | Overview KPIs, activity chart, Users table, users-by-role chart |
| Fallback | `items.json` | Workbooks view base table when `item_usage.json` absent |
| **Recommended** | **`item_usage.json`** | **Workbooks and Pivot with full Staff Status filtering** |
| Recommended | `job_titles.json` | Verify tab, staff names, Staff Status filter, location/school/group filter allowlists |
| Optional fallback | `items_by_location.json` | Pivot view (when `item_usage.json` absent) and location/school/group filtering in Workbooks |
| Optional fallback | `items_by_role.json` | Role filtering in Workbooks when neither `item_usage.json` nor `items_by_location.json` is available |
| Legacy/debug | `summary.json`, `activity.json`, `users.json`, `roles.json`, `activity_by_role.json` | Older pre-aggregated outputs; current static mode derives these from `events.json` |
| Legacy/unused | `workbooks.json`, `workbooks_by_role.json` | Still readable by `/api/workbooks`, but the frontend uses `/api/items` |

### Staff enrichment — Workday roster (build-staff.js)

`job_titles.json` is now rebuilt from the Workday Staff Directory export rather than BigQuery:

```bash
# Drop "Staff Directory Raw.csv" into csv-exports/ then run:
node scripts/build-staff.js
```

`build-staff.js` classifies every employee by work location (School-Based / NeST / Contractor / Undecided) and role bucket (Teacher, Analytics, Finance, etc.), then merges with the previous `job_titles.json` to preserve legacy users for historical Tableau usage enrichment. The output schema is:

```text
{ email, full_name, jobtitle, location_type, bucket, schoolregion, school, is_active, source }
```

- `is_active: true` — found in the current Workday roster with no termination date
- `is_active: false` — terminated in Workday, or a legacy user not in the current roster
- `source: "workday_roster"` vs `source: "legacy_job_titles"`

The Staff Status sidebar filter (Active staff / Inactive/legacy / All staff) uses these fields to scope all six API endpoints (`/api/summary`, `/api/activity`, `/api/users`, `/api/roles`, `/api/items`, `/api/pivot`). For `/api/items` and `/api/pivot`, full staff status filtering requires `item_usage.json` at user grain.

### item_usage.json — user-grain view events

Run Query 11 from `queries.sql` in BigQuery and export the result as CSV to `csv-exports/`, then:

```bash
node scripts/csv-to-data.js
```

The CSV is auto-detected by the `item_name + user + month` column combination. Output grain: `user, role, item_name, workbook_name, project, month, views`. The server caches this file at startup (`itemUsageRows`); restart the server after regenerating it.

---

## Project structure

```text
tableau-audit/
|-- server/
|   `-- index.js              # Express server, all API endpoints, filter logic
|-- public/
|   |-- index.html            # Single-page app shell and view markup
|   |-- css/style.css         # Styles
|   `-- js/app.js             # Frontend fetch, Chart.js, tables, sort, filter state
|-- scripts/
|   |-- csv-to-data.js        # CSV to JSON converter (BigQuery exports)
|   `-- build-staff.js        # Workday Staff Directory → job_titles.json
|-- data/
|   `-- .gitkeep              # Directory tracked; *.json files are gitignored
|-- csv-exports/
|   `-- HOW-TO-USE.txt        # Instructions for contributors
|-- queries.sql               # BigQuery export queries
|-- .env.example              # Copy to .env
|-- .gitignore                # Keeps secrets, data, and CSVs out of git
|-- Dockerfile
`-- package.json
```

---

## API endpoints

| Endpoint | Params | Description |
|---|---|---|
| `GET /api/summary` | `days, role, staff_status, location_type, bucket, school` | KPI totals from `events.json` in static mode |
| `GET /api/activity` | `days, role, staff_status, location_type, bucket, school` | Monthly event counts from `events.json` in static mode |
| `GET /api/users` | `days, role, sort, limit, staff_status, location_type, bucket, school` | User activity from `events.json` plus `job_titles.json` enrichment |
| `GET /api/roles` | `days, staff_status, location_type, bucket, school` | Users per site role from `events.json` |
| `GET /api/items` | `days, sort, dir, role, staff_status, location_type, bucket, school, workbook` | Item-level drill-down; uses `item_usage.json` when present (all filters), otherwise falls back to `items_by_location.json` → `items_by_role.json` → `items.json` |
| `GET /api/pivot` | `days, role, staff_status, location_type, bucket, school` | Pivot table; uses `item_usage.json` when present (staff_status and role applied), otherwise uses `items_by_location.json` |
| `GET /api/staff` | `staff_status` | Staff roster from `job_titles.json`, filtered by active status |
| `GET /api/filter-options` | `staff_status, location_type, school` | Available group buckets from `job_titles.json` respecting staff status |
| `GET /api/data-files` | none | Which optional JSON files exist (includes `item_usage` flag) |
| `GET /api/workbooks` | `days, sort, role` | Legacy/debug endpoint. Current frontend does not call it. |

All people-scoping filters in static mode work by email allowlist. `buildAllowedEmails()` derives a `Set` of allowed emails from `job_titles.json` matching `staff_status`, `location_type`, `bucket`, and `school`. A `null` set means no email-level filter (everyone included). Emails not in `job_titles.json` are excluded whenever any staff dimension filter is active.

---

## Deploy to Cloud Run

### Option A: gcloud CLI

> Replace `kae-cloud-rocketship`, `prod_staging`, `stg_tableau_event_usage`, and the service account email with your own GCP project and table values.

```bash
gcloud auth login
gcloud config set project YOUR_GCP_PROJECT

gcloud run deploy tableau-audit \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars DATA_MODE=static,GCP_PROJECT_ID=YOUR_GCP_PROJECT,BQ_DATASET=YOUR_DATASET,BQ_TABLE=YOUR_TABLE
```

For live BigQuery mode, assign the service account directly so no key file is needed:

```bash
gcloud run deploy tableau-audit \
  --service-account YOUR_SERVICE_ACCOUNT@YOUR_GCP_PROJECT.iam.gserviceaccount.com \
  --set-env-vars DATA_MODE=live,...
```

### Option B: Docker

```bash
docker build -t tableau-audit .
docker run -p 3000:3000 \
  -e DATA_MODE=static \
  -v $(pwd)/data:/app/data \
  tableau-audit
```

---

## Security notes

- **Never commit real data files.** `data/*.json` and `csv-exports/*.csv` contain real staff PII and Tableau usage data. Both paths are in `.gitignore`.
- **Never commit credentials.** `.env` and `service-account-key.json` (or any `*-key.json`) are gitignored. Use `.env.example` as a template.
- **Verify before pushing.** Run `git status` and review any untracked files before a `git push`. Real data files should never appear as untracked — if they do, confirm your `.gitignore` is correct.
- The `sample-data/` directory contains only synthetic data and is safe to commit.
- On Cloud Run, use Workload Identity with an attached service account instead of key files.
- Consider adding Google IAP in front of the Cloud Run service for internal-only access.
- `data/*.json` files in a deployed container are baked into the image at build time. Never build from a working directory that contains real data unless the image is kept private.

---

## Build notes

### Data pipeline

- Static mode is the right default for demos. BigQuery cold-query latency can make live mode frustrating for an audit workflow.
- `events.json` is the source for Overview, activity, Users, and roles in current static mode.
- `items_by_location.json` is the fallback for Pivot and location/school/group filtering in Workbooks when `item_usage.json` is absent.
- CSV auto-detection by column headers is fragile if order matters. `detectType()` in `csv-to-data.js` checks for the most specific column combinations first.
- BigQuery date filters should use `DATE_SUB(CURRENT_DATE(), ...)`, and month formatting on `event_date` should use `FORMAT_DATE('%Y-%m', event_date)`.

### Filter architecture

- All people-scoping filters use an email allowlist derived from `job_titles.json` via `buildAllowedEmails()`.
- `matchesStaffStatus()` checks `jt.is_active` against the `staff_status` param (`active` | `inactive` | `all`).
- School to Group cascade requires a round-trip through `/api/filter-options` after school selection changes.
- The Workbooks view uses `/api/items`, not `/api/workbooks`. Keep `/api/workbooks` for now as a legacy/debug endpoint.
- When `item_usage.json` is present, `/api/items` and `/api/pivot` use it and support all filters including `staff_status`. When absent, they fall back to pre-aggregated files where `staff_status` is not supported.
- `item_usage.json` is cached in `itemUsageRows` at server startup. Regenerate the file and restart the server to pick up new data.

### Frontend patterns

- Filter changes wait for Apply to avoid confusing mid-interaction refetches.
- Sort state lives in JavaScript variables (`wbSort`, `wbSortDir`, `userSort`, `userSortDir`, `staffSort`, `staffSortDir`).
- Client-side re-sort is fine for the current table sizes.
- Pivot sticky columns require `border-collapse: separate`, not `collapse`.

### BigQuery classification

- The staff classification CASE statement order matters; more specific titles must come before broad ones.
- `normalize_title()` is essential before regex matching because source job titles are inconsistent.
- Undecided is a valid classification. Surface it in Verify rather than forcing a bucket.
