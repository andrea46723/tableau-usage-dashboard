# Data Contracts

This document defines every input file the dashboard reads, including grain, required columns, data types, example rows, and notes on null/missing values. Use this reference when producing compatible data from your own systems.

See `ADAPTING_FOR_YOUR_ORG.md` for step-by-step porting guidance.  
See `METRICS.md` for how these files power each dashboard metric.

---

## Architecture at a glance

```
events.csv          → data/events.json       → Overview, Users, Roles tabs
item_usage.csv      → data/item_usage.json   → Workbooks, Pivot tabs  (preferred)
staff_roster.csv    → build-staff.js         → data/job_titles.json   → all tabs (filters + Verify)
                                                     ↑
                                    OR produce job_titles.json directly
```

The preferred architecture requires three input files. The fallback files (`items.json`, `items_by_location.json`, `items_by_role.json`) are documented at the bottom for completeness.

---

## events.json

**Purpose:** Records all significant Tableau platform events grouped by user + role + event type + month. This is the backbone of the dashboard — every Overview metric, the activity chart, the Users table, and the Roles chart derive from this file.

**Generated from:** `csv-exports/events.csv` → `node scripts/csv-to-data.js`

**Dashboard tabs powered:** Overview, Users, Roles

**Grain:** One row per `(user, role, event_name, month)` combination.

### Required columns

| Column | Type | Description | Example |
|---|---|---|---|
| `user` | string | Tableau user email, **lowercase** | `jsmith@example.org` |
| `role` | string | Tableau site role at time of event | `Viewer` |
| `event_name` | string | One of the three tracked event types (see below) | `Access View` |
| `month` | string | `YYYY-MM` format | `2025-01` |
| `count` | integer | Number of events of this type for this user in this month | `22` |

### Allowed `event_name` values

| Value | Meaning |
|---|---|
| `Login` | User authenticated and entered the Tableau site |
| `Access View` | User opened a workbook view or dashboard |
| `Redeem Refresh Token` | Server renewed an active session — proxy for sustained engagement without a new login |

Other event types are filtered out during export and ignored if present.

### Example rows

```csv
month,user,role,event_name,count
2025-01,jsmith@example.org,Viewer,Login,4
2025-01,jsmith@example.org,Viewer,Access View,22
2025-01,jsmith@example.org,Viewer,Redeem Refresh Token,18
2025-01,lchen@example.org,Site Administrator Creator,Login,10
2025-01,lchen@example.org,Site Administrator Creator,Access View,14
```

### Notes

- User emails must be **lowercase and trimmed**. The BigQuery query does this automatically with `LOWER(TRIM(actor_user_name))`; match this behavior if exporting from another source.
- A user can appear with multiple roles if their role changed during the export window. The role filter applies an exact match.
- Months outside the dashboard's selected time range are filtered server-side; include all months in the export.
- The `count` column is an aggregate — it is not a distinct-user count.
- If `count` is not a number, the server casts it with `Number(r.count)` and treats non-numeric values as 0.

### Common source systems

| Source | How to produce |
|---|---|
| **Tableau Server** | Query the `ts_events` table in the embedded PostgreSQL repository database |
| **Tableau Cloud** | Activity Log API (REST); export and group by the equivalent fields |
| **BigQuery / data warehouse** | See `queries.sql` — the first query produces this output directly |
| **Fivetran / Stitch Tableau connector** | Query the replicated events table with equivalent grouping |

---

## item_usage.json

**Purpose:** Records individual Tableau view-access events at user + item + month grain. This is the **preferred source** for the Workbooks and Pivot tabs because the server enriches each row with staff dimensions at query time, enabling the Staff Status filter and role filter to apply consistently with the rest of the dashboard.

**Generated from:** `csv-exports/item_usage.csv` → `node scripts/csv-to-data.js`

**Dashboard tabs powered:** Workbooks (item table, signal scores, usage bars), Pivot (cross-tab of views by workbook × group)

**Grain:** One row per `(user, role, item_name, workbook_name, project, month)` combination.

**Note:** If this file is absent the server falls back to `items_by_location.json` → `items_by_role.json` → `items.json`. The Staff Status filter is **not applied** in fallback mode. A warning appears in the Workbooks and Pivot tabs when fallback is active.

### Required columns

| Column | Type | Description | Example |
|---|---|---|---|
| `user` | string | Tableau user email, lowercase | `jsmith@example.org` |
| `role` | string | Tableau site role | `Viewer` |
| `item_name` | string | Name of the Tableau view/dashboard | `Overview` |
| `workbook_name` | string | Name of the parent workbook | `Student Progress Dashboard` |
| `project` | string | Tableau project or folder containing the workbook | `Academics` |
| `month` | string | `YYYY-MM` format | `2025-01` |
| `views` | integer | Number of `Access View` events | `8` |

### Example rows

```csv
user,role,item_name,workbook_name,project,month,views
jsmith@example.org,Viewer,Overview,Student Progress Dashboard,Academics,2025-01,9
amartinez@example.org,Viewer,District Summary,Assessment Results,Academics,2025-01,12
lchen@example.org,Site Administrator Creator,All Staff,Staff Directory Viewer,HR,2025-01,8
```

### Notes

- Only `Access View` events are included — filter to this event type during export.
- The server caches this file once at startup in `itemUsageRows`. Regenerating the file requires a server restart to take effect.
- Rows with an empty `user` or `item_name` are filtered out during conversion (`csv-to-data.js`).
- In the Pivot tab, the server enriches each row by looking up `user` in `job_titles.json` to get `location_type` and `bucket`. Users not found in `job_titles.json` appear under the `Unmatched` column when no staff filter is active.
- `project` is optional for filtering but should be included so the Pivot tab can group items correctly by workbook.

### Detection logic in csv-to-data.js

The converter auto-detects this file type by checking for columns `item_name + user + month` — this pattern must appear before `items_by_role` in the detection order. If your CSV has these columns, it will be treated as `item_usage`.

---

## job_titles.json

**Purpose:** Maps every email address to staff classification fields. The server loads this file once at startup and uses it to enrich Tableau event data with staff dimensions on every request. This file drives the Location, Group, School, and Staff Status filters on all six API endpoints, and powers the Verify tab.

**Generated by:** `node scripts/build-staff.js` (from Workday Staff Directory Raw CSV)  
**OR produced directly** from your HRIS using the schema below — `build-staff.js` is optional.

**Dashboard tabs powered:** All tabs (via filters), Verify tab (roster display)

**Grain:** One row per email address. Emails must be unique; `build-staff.js` deduplicates with a precedence rule favoring non-Undecided records.

### Required fields

| Field | Type | Allowed values | Description |
|---|---|---|---|
| `email` | string | lowercase | Work email address; used as the join key against Tableau event data |
| `location_type` | string | Must match Location filter options in `index.html` | Broad location category |
| `bucket` | string | Must match `BUCKETS_BY_LOCATION` entries in `app.js` | Role/function group |
| `is_active` | boolean | `true` or `false` | Whether the person is a current active employee |

### Recommended fields

| Field | Type | Description | Example |
|---|---|---|---|
| `full_name` | string | `"Last, First"` format — used in display name logic | `Smith, Jordan` |
| `jobtitle` | string | Raw job title from HR system | `Teacher` |
| `school` | string | Site code (School-Based records only) | `RSK` |
| `schoolregion` | string | Regional grouping of sites | `SJ&P` |
| `source` | string | Origin of this record; used for badges in Verify tab | `workday_roster` |

### Allowed values — location_type

The `location_type` values must exactly match the `<option>` values in the Location filter dropdown (`public/index.html`). The default values are Rocketship-specific:

| Value | Meaning |
|---|---|
| `School-Based` | Employee assigned to a school site |
| `NeST` | Employee at a regional support office or remote |
| `Contractor` | Contingent worker / independent contractor |
| `Undecided` | Work location not recognized or not yet classified |

**Portability note:** Replace these values in both `job_titles.json` and the HTML dropdown if your organization uses different location categories.

### Allowed values — source

| Value | Meaning |
|---|---|
| `workday_roster` | Generated from the current Workday export by `build-staff.js` |
| `legacy_job_titles` | Preserved from a previous `job_titles.json` run; user not in current roster |

Any string is valid; these two are used for badge display in the Verify tab.

### is_active semantics

| `is_active` | Meaning |
|---|---|
| `true` | Active employee — found in current roster with no termination date |
| `false` | Either: (a) in the roster with a termination date, or (b) not in the current roster (legacy record preserved for historical enrichment) |

A `false` value does **not** guarantee a verified termination date — it means the record was not found as active in the most recent roster export.

### Example records

```json
[
  {
    "email": "jsmith@example.org",
    "full_name": "Smith, Jordan",
    "jobtitle": "Teacher",
    "location_type": "School-Based",
    "bucket": "Teacher",
    "schoolregion": "SJ&P",
    "school": "RSK",
    "is_active": true,
    "source": "workday_roster"
  },
  {
    "email": "bwilliams@example.org",
    "full_name": "Williams, Blake",
    "jobtitle": "Teacher",
    "location_type": "School-Based",
    "bucket": "Teacher",
    "schoolregion": "TN",
    "school": "RDCP",
    "is_active": false,
    "source": "workday_roster"
  },
  {
    "email": "formerstaff@example.org",
    "full_name": "Former, Staff",
    "jobtitle": "Analyst",
    "location_type": "NeST",
    "bucket": "Analytics",
    "schoolregion": "",
    "school": "",
    "is_active": false,
    "source": "legacy_job_titles"
  }
]
```

### Notes on null / missing values

- Records with empty `email` are ignored during `buildJobTitleMap()`.
- Users in Tableau event data with no matching `job_titles.json` record are treated as **unmatched**: excluded when any staff dimension filter is active; included (under `Unmatched` bucket) in the Pivot when staff_status is `all`.
- `school` and `schoolregion` may be blank for NeST, Contractor, and Undecided records.
- A missing or `null` `bucket` causes the user to not appear in bucket-filter results.
- `is_active` must be a JSON boolean (`true`/`false`), not the string `"true"`.

---

## Staff Roster CSV — input to build-staff.js

`build-staff.js` is **optional**. You can skip it and produce `job_titles.json` directly from your own HRIS using the schema above. Use `build-staff.js` if your HR system is Workday and you can export the Staff Directory Raw report.

**Input:** `csv-exports/Staff Directory Raw.csv`  
**Output:** `data/job_titles.json`  
**Command:** `node scripts/build-staff.js`

### Expected column names (Workday Staff Directory Raw format)

| Column | Required | Description | Example |
|---|---|---|---|
| `Email` | Yes | Work email address | `jsmith@example.org` |
| `First Name` | Yes | Legal first name | `Jordan` |
| `Last Name` | Yes | Last name | `Smith` |
| `Preferred First Name` | No | Used instead of First Name if present | `Jo` |
| `Job Title` | Yes | Job title — primary input to bucket classification | `Teacher` |
| `Department` | No | Department — fallback input to bucket classification | `School Programs` |
| `Job Level Group` | No | Workday job level; overrides title classification for CEO/Executive/VP | _(blank for most)_ |
| `Work Location` | Yes | Work location string — input to `classifyWorkLocation()` | `RSK` |
| `Worker Type` | No | `Contingent Worker` → Contractor classification | `Employee` |
| `Termination Date` | No | Non-empty → `is_active: false` | `2024-08-15` |

### Work Location values recognized by default classification

| Pattern | Output location_type | Notes |
|---|---|---|
| School code (e.g. `RSK`, `RDCP`, `RISE`) | `School-Based` | Must be in the `SCHOOL_REGION` map |
| Named NeST office (e.g. `San Jose NeST`, `Nashville NeST`) | `NeST` | Must be in the `NEST_REGION` map |
| `US WI Remote`, `US TN Remote`, `US DC Remote` | `NeST` | Only WI, TN, DC are mapped by default |
| Blank or unrecognized string | `Undecided` | Logged as unmapped in build stats |

**Portability note:** These maps are Rocketship-specific. See `ADAPTING_FOR_YOUR_ORG.md` for how to replace them.

### Legacy record preservation

When `data/job_titles.json` already exists before `build-staff.js` runs, records in the existing file that are **not** present in the new roster are preserved with `is_active: false` and `source: "legacy_job_titles"`. This keeps historical Tableau usage enrichment intact for former staff.

On the first run (no prior `job_titles.json`), no legacy records are preserved.

---

## Fallback files (items_by_location, items_by_role, items.json)

These files power the Workbooks view and Pivot tab when `item_usage.json` is absent. They are pre-aggregated snapshots and **do not support the Staff Status filter**. Prefer `item_usage.json` for all new deploys.

### items_by_location.json

Used by Pivot tab and location/school/group filtering in Workbooks when `item_usage.json` is absent.

Columns: `item_name, workbook_name, project, location_type, bucket, schoolregion, school, views, unique_users, last_seen`

### items_by_role.json

Used by Workbooks role filter when neither `item_usage.json` nor `items_by_location.json` is available.

Columns: `item_name, workbook_name, project, role, views, unique_users, last_seen`

### items.json

Base fallback — no enrichment, no staff filters.

Columns: `item_name, workbook_name, project, views, unique_users, last_seen`

All three are generated from `queries.sql` (Queries 2, 3, 4) and converted via `csv-to-data.js`.
