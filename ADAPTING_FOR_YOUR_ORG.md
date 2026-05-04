# Adapting for Your Organization

This guide explains how to replace Rocketship Education's organization-specific configuration and data with your own, so the dashboard reflects your Tableau instance, staff structure, and location taxonomy.

**No server or frontend logic needs to change to produce a working dashboard.** The core application is generic. The org-specific parts are the data files, a handful of maps and constants, and the HR enrichment script.

See `DATA_CONTRACTS.md` for full file schemas.  
See `METRICS.md` for metric definitions.

---

## What is organization-specific

The following items are Rocketship-specific and **must be replaced** for another organization:

| Item | File | What to change |
|---|---|---|
| BigQuery table reference | `queries.sql`, `.env` | Replace `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage` with your table |
| School code → region map | `scripts/build-staff.js` → `SCHOOL_REGION` | Your site codes and regional groupings |
| NeST / office location names | `scripts/build-staff.js` → `NEST_REGION` | Your office or district location strings |
| Remote worker state → region | `scripts/build-staff.js` → `REMOTE_REGION` | Your remote location conventions |
| Work location classifier | `scripts/build-staff.js` → `classifyWorkLocation()` | Your location string patterns |
| Bucket / role group taxonomy | `scripts/build-staff.js` → `classifyBucket()` | Your job title → group mapping |
| Contractor email pattern | `scripts/build-staff.js` | `/_independentcontractor|indepcontractor/@/` pattern |
| Workday column names | `scripts/build-staff.js` | HR export column headers |
| Location type filter options | `public/index.html` | `<select id="locationFilter">` options |
| Bucket lists by location | `public/js/app.js` → `BUCKETS_BY_LOCATION` | Your buckets grouped by location type |
| School picker | `public/js/app.js` → `SCHOOLS_BY_REGION`, `SCHOOL_NAMES` | Your schools/sites grouped by region |
| Email domain display | `public/js/app.js` → `displayName()` | `replace('@rsed.org', '')` |
| Role filter options | `public/index.html` | `<select id="roleFilter">` options |

Everything else — the server logic, API endpoints, filter architecture, chart rendering, pivot table, and Verify tab — works with any compatible input data.

---

## Prerequisites

- Node.js 18+ and npm
- A Tableau Server or Tableau Cloud instance with event logging enabled
- An HR system or staff directory you can export from
- Optional: Google BigQuery (or equivalent) for the recommended data pipeline

---

## Step 1 — Produce compatible event data (events.csv)

`events.json` is the only required file. Every other file is optional.

### What you need

A CSV with these columns, one row per `(user, role, event_name, month)` combination:

```
month, user, role, event_name, count
```

- `user`: lowercase email address
- `role`: Tableau site role string
- `event_name`: one of `Login`, `Access View`, `Redeem Refresh Token`
- `month`: `YYYY-MM` string
- `count`: integer aggregate event count

### From Tableau Cloud

Use the Tableau Cloud Activity Log REST API to export events, then aggregate to this grain. Filter to the three event names above.

### From Tableau Server

Query the repository PostgreSQL database:

```sql
SELECT
  TO_CHAR(created_at, 'YYYY-MM') AS month,
  LOWER(TRIM(user_name)) AS user,
  site_role AS role,
  action_type AS event_name,
  COUNT(*) AS count
FROM _workgroup.audit_events   -- table name varies by version
WHERE action_type IN ('login', 'access-view', 'redeem-refresh-token')
  AND created_at >= NOW() - INTERVAL '730 days'
GROUP BY month, user, role, event_name
ORDER BY month, user;
```

Adjust column and table names to match your Tableau Server version.

### From BigQuery

Replace the table reference in `queries.sql`:

```sql
-- Change this:
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`

-- To your table:
FROM `your-project.your_dataset.your_events_table`
```

Make sure your table has these columns: `event_date` (DATE), `actor_user_name` (STRING), `actor_site_role` (STRING), `event_name` (STRING). Adjust column names in the query if yours differ.

### Convert to JSON

```bash
cp your-events-export.csv csv-exports/events.csv
node scripts/csv-to-data.js
```

---

## Step 2 — Produce item usage data (item_usage.csv) — recommended

Without this file the Staff Status filter does not apply to the Workbooks or Pivot tabs. This is the most valuable file to generate after `events.csv`.

### What you need

```
user, role, item_name, workbook_name, project, month, views
```

One row per `(user, role, item_name, workbook_name, project, month)`, Access View events only.

### From Tableau Server (PostgreSQL)

```sql
SELECT
  LOWER(TRIM(u.name)) AS user,
  u.site_role AS role,
  v.name AS item_name,
  w.name AS workbook_name,
  p.name AS project,
  TO_CHAR(a.created_at, 'YYYY-MM') AS month,
  COUNT(*) AS views
FROM _workgroup.audit_events a
JOIN _workgroup.users u ON a.user_id = u.id
JOIN _workgroup.views v ON a.view_id = v.id
JOIN _workgroup.workbooks w ON v.workbook_id = w.id
JOIN _workgroup.projects p ON w.project_id = p.id
WHERE a.action_type = 'access-view'
  AND a.created_at >= NOW() - INTERVAL '730 days'
  AND v.name IS NOT NULL
GROUP BY month, user, role, item_name, workbook_name, project
ORDER BY workbook_name, item_name, month;
```

Adjust for your schema version.

### From BigQuery

Use Query 11 from `queries.sql`, replacing the table reference as described in Step 1.

### Convert to JSON

```bash
cp your-item-usage-export.csv csv-exports/item_usage.csv
node scripts/csv-to-data.js
# Restart the server after this — item_usage.json is cached at startup
```

---

## Step 3 — Produce staff enrichment data

You have two options. Choose the one that fits your HR system.

---

### Option A — Produce job_titles.json directly (any HR system)

Skip `build-staff.js` entirely. Export your staff data and produce `data/job_titles.json` directly, matching the schema in `DATA_CONTRACTS.md`.

**Minimum required fields:**

```json
[
  {
    "email": "user@yourdomain.org",
    "location_type": "Office",
    "bucket": "Operations",
    "is_active": true
  }
]
```

**Recommended fields to add:** `full_name`, `jobtitle`, `school`, `schoolregion`, `source`

Your `location_type` values must exactly match the options in the Location filter dropdown in `public/index.html`. Update the dropdown to match your taxonomy (see Step 4).

---

### Option B — Adapt build-staff.js (Workday-based HR systems)

If your HRIS is Workday and you can export a staff directory, you can adapt `build-staff.js`.

**Step 1: Update Work Location classification**

Replace the `SCHOOL_REGION`, `NEST_REGION`, and `REMOTE_REGION` maps at the top of `build-staff.js`:

```javascript
// Replace with your site codes → region map
const SCHOOL_REGION = {
  'MAIN-CAMPUS': 'North',
  'DOWNTOWN-K8': 'South',
  // ...
};

// Replace with your office/district location strings → region
const NEST_REGION = {
  'Downtown Office':  'South',
  'North Campus NeST': 'North',
  // ...
};
```

**Step 2: Update classifyWorkLocation()**

The current logic matches Rocketship's exact Workday location strings. Update the pattern matching to reflect your organization's location naming conventions.

**Step 3: Update classifyBucket()**

Replace the job title → group taxonomy with your own. The current implementation maps ~40 title patterns to ~30 buckets using ordered regex checks. Adapt the structure to your role taxonomy:

```javascript
function classifyBucket(rawTitle, rawDept, rawLevel) {
  const title = (rawTitle || '').toLowerCase();
  const dept  = (rawDept  || '').toLowerCase();
  const t = s => new RegExp(`\\b(${s})\\b`).test(title);
  const d = s => new RegExp(`\\b(${s})\\b`).test(dept);

  // Add your classification logic here
  if (t('teacher|instructor'))           return 'Instruction';
  if (t('principal|director'))           return 'School Leadership';
  if (t('data|analytics|analyst'))       return 'Data & Analytics';
  // ... etc
  return 'Review';   // catch-all for unclassified titles
}
```

**Step 4: Update Workday column names if different**

If your Workday export uses different column headers, update the field references in `build-staff.js`:

```javascript
// Current Workday column names — update if yours differ
const email   = (r['Email'] || '').toLowerCase().trim();
const termDate = (r['Termination Date'] || '').trim();
const preferredFirst = (r['Preferred First Name'] || r['First Name'] || '').trim();
// ...
```

**Step 5: Update the contractor detection pattern**

The current pattern `/_independentcontractor|indepcontractor/@/` matches Rocketship's email convention for contractors. Replace with your org's pattern, or remove it if not applicable:

```javascript
const isContractorEmail = /your_contractor_pattern@/.test(email);
```

**Step 6: Run build-staff.js**

```bash
cp "your-workday-export.csv" "csv-exports/Staff Directory Raw.csv"
node scripts/build-staff.js
```

---

## Step 4 — Update org-specific constants

### 4a. Location type filter dropdown (public/index.html)

Replace the Location filter options with your organization's location categories:

```html
<!-- Find this element in public/index.html -->
<select id="locationFilter">
  <option value="">Everyone</option>
  <option value="Office">Office</option>         <!-- your values -->
  <option value="School-Based">School-Based</option>
  <option value="Remote">Remote</option>
  <option value="Contractor">Contractor</option>
</select>
```

The values here must match the `location_type` values in `job_titles.json`.

### 4b. Bucket lists by location (public/js/app.js)

Update `BUCKETS_BY_LOCATION` to map your location types to your role groups:

```javascript
const BUCKETS_BY_LOCATION = {
  'Office':       ['Analytics', 'Finance', 'HR', 'Operations', ...],
  'School-Based': ['Teacher', 'Principal', 'Counselor', ...],
  'Remote':       ['Analytics', 'Programming', ...],
  'Contractor':   ['Contractor'],
};
```

This controls what appears in the Group checkbox filter when a Location is selected. If you remove the cascading filter behavior, this can be left empty.

### 4c. School / site picker (public/js/app.js)

Replace `SCHOOLS_BY_REGION` and `SCHOOL_NAMES` with your own sites and regions:

```javascript
const SCHOOLS_BY_REGION = {
  'North':  ['MAIN', 'NORTH-K8'],
  'South':  ['DOWNTOWN', 'SOUTHSIDE'],
};

const SCHOOL_NAMES = {
  'MAIN':      'Main Campus',
  'NORTH-K8':  'North K-8 Campus',
  'DOWNTOWN':  'Downtown Academy',
  'SOUTHSIDE': 'Southside Elementary',
};
```

If your organization does not have schools, you can hide the school picker by removing the `School-Based` option from the Location dropdown.

### 4d. Email domain in display (public/js/app.js)

The `displayName()` function strips the `@rsed.org` domain to shorten names in the UI. Update this to your domain:

```javascript
function displayName(r) {
  if (!r.full_name) return r.user.replace('@yourdomain.org', '');
  // ...
}
```

### 4e. Role filter options (public/index.html)

The Role filter dropdown only shows Viewer and Site Administrator Creator by default. If your Tableau instance uses different role names, update the options:

```html
<select id="roleFilter">
  <option value="">All roles</option>
  <option value="Viewer">Viewer</option>
  <option value="Explorer">Explorer</option>
  <option value="Site Administrator Creator">Admin</option>
</select>
```

### 4f. BigQuery table reference (.env)

If running in live mode, update `.env`:

```env
GCP_PROJECT_ID=your-gcp-project
BQ_DATASET=your_dataset
BQ_TABLE=your_events_table
```

---

## Step 5 — Test with sample data first

Before using real data, run the included sample to verify your setup:

```bash
# Build job_titles.json from sample staff
cp sample-data/staff_roster.csv "csv-exports/Staff Directory Raw.csv"
node scripts/build-staff.js

# Convert sample event and item CSVs to JSON
cp sample-data/events.csv csv-exports/
cp sample-data/item_usage.csv csv-exports/
node scripts/csv-to-data.js

# Clean up csv-exports
rm "csv-exports/Staff Directory Raw.csv" csv-exports/events.csv csv-exports/item_usage.csv

# Start the server
npm start
```

Open `http://localhost:3000` and verify:
- Overview tab shows metrics (9 users, multiple months of activity)
- Staff Status filter changes user counts
- Location filter narrows results by location type
- Pivot tab shows columns by location_type and bucket
- Verify tab shows the 12 sample staff with Active Status and Staff Source badges

---

## Known portability limitations

The following are hard-coded or tightly coupled to Rocketship's specific setup. Each item lists what must change.

| Limitation | Location | Fix |
|---|---|---|
| **Email domain display** | `public/js/app.js` → `displayName()` | Change `replace('@rsed.org', '')` to your domain |
| **Location filter options** | `public/index.html` → `#locationFilter` | Replace with your organization's location categories |
| **Bucket taxonomy** | `scripts/build-staff.js` → `classifyBucket()`; `public/js/app.js` → `BUCKETS_BY_LOCATION` | Replace with your role group taxonomy; update both files |
| **School codes and regions** | `scripts/build-staff.js` → `SCHOOL_REGION`; `public/js/app.js` → `SCHOOLS_BY_REGION`, `SCHOOL_NAMES` | Replace all 22 school codes with your site codes |
| **NeST and remote location names** | `scripts/build-staff.js` → `NEST_REGION`, `REMOTE_REGION`, `classifyWorkLocation()` | Replace with your office and remote location naming conventions |
| **Workday column names** | `scripts/build-staff.js` | Update field references if your export uses different headers |
| **Contractor detection pattern** | `scripts/build-staff.js` | `/_independentcontractor|indepcontractor/@/` is Rocketship-specific |
| **BigQuery project/dataset/table** | `queries.sql`, `.env`, `server/index.js` defaults | Replace with your GCP project and event table |
| **Role filter defaults** | `public/index.html` → `#roleFilter` | Add or change Tableau site role options to match your instance |

---

## Frequently asked questions

**Can I use this without BigQuery?**  
Yes. The dashboard's static mode reads from `data/*.json`. You can produce those JSON files from any source — a direct Tableau Server database query, a CSV export from Tableau Cloud, or any custom ETL. The BigQuery queries in `queries.sql` are examples, not requirements.

**Do I need the Workday integration?**  
No. `build-staff.js` is optional. Produce `data/job_titles.json` directly from any HR export using the schema in `DATA_CONTRACTS.md`. The only requirements are that `email`, `location_type`, `bucket`, and `is_active` are present and consistent with the HTML filter options.

**What happens to users in Tableau who are not in my staff file?**  
They are treated as "Unmatched". When any staff dimension filter is active (Staff Status, Location, Group, School), unmatched users are excluded from results. When Staff Status is "All" with no other staff filters, unmatched users are included and appear under `Unmatched` in the Pivot tab.

**Can I add new tabs or metrics?**  
Yes, within the existing Express + static JSON architecture. Add a new API endpoint in `server/index.js`, add a view section in `public/index.html`, and wire it up in `public/js/app.js`. Follow the existing patterns in `filterEvents()` and `filterItemUsage()` to apply consistent filtering.

**The School filter only shows when Location = School-Based. How do I change that?**  
The school picker visibility is controlled in `updateSchoolPicker()` in `app.js`: `group.style.display = loc === 'School-Based' ? '' : 'none';`. Change `'School-Based'` to your location type name, or modify the logic to always show the picker.

**What is the "legacy" staff source?**  
When `build-staff.js` runs and finds a previous `data/job_titles.json`, any email in that file that is not in the new roster is preserved with `is_active: false` and `source: "legacy_job_titles"`. This ensures that historical Tableau usage for former staff can still be enriched with location/bucket data. On the first run (no prior file), there are no legacy records.

**How do I refresh data?**  
Re-run your export queries, drop new CSVs into `csv-exports/`, run `node scripts/csv-to-data.js` (and `node scripts/build-staff.js` for staff), then restart the server. The server caches `item_usage.json` at startup — a restart is required after that file is regenerated.
