# Metric Definitions

All dashboard metrics with calculation logic, source file, relevant filters, and caveats.

---

## Platform engagement metrics

These appear on the Overview tab KPI cards and drive the activity chart.

### Total Events

**Definition:** Count of all tracked Tableau events (Login + Access View + Redeem Refresh Token) in the selected time range, across all filtered users.

**Calculation:**
```
SUM(events.count) WHERE month >= cutoff AND filters match
```

**Source file:** `events.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School  
**Caveats:**
- Includes all three event types — not a deduplicated or per-user count.
- A single session can produce multiple Redeem Refresh Token events; this metric reflects raw event volume.

---

### Unique Users

**Definition:** Count of distinct email addresses appearing in the filtered event rows.

**Calculation:**
```
COUNT(DISTINCT events.user) WHERE month >= cutoff AND filters match
```

**Source file:** `events.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School  
**Caveats:**
- A user who appeared in multiple roles is still counted once per distinct email.
- Users with no matching `job_titles.json` record are excluded when any staff dimension filter is active (Location, Group, School, Staff Status ≠ All).

---

### Workbook Views

**Definition:** Total Access View events — the number of times a Tableau view or dashboard was opened.

**Calculation:**
```
SUM(events.count) WHERE event_name = 'Access View' AND month >= cutoff AND filters match
```

**Source file:** `events.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School  
**Caveats:**
- This counts page loads / opens, not unique sessions. A user refreshing a view counts as multiple events.
- Does not distinguish between different workbooks or views.

---

### Logins

**Definition:** Total Login events — the number of times users authenticated to the Tableau site.

**Calculation:**
```
SUM(events.count) WHERE event_name = 'Login' AND month >= cutoff AND filters match
```

**Source file:** `events.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School  
**Caveats:**
- SSO or token-based authentication may not produce a Login event for every session. Treat this as a lower bound on session starts.

---

### Refresh Tokens

**Definition:** Total Redeem Refresh Token events — a proxy for active ongoing sessions where the user stayed logged in across a token expiry boundary.

**Calculation:**
```
SUM(events.count) WHERE event_name = 'Redeem Refresh Token' AND month >= cutoff AND filters match
```

**Source file:** `events.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School  
**Caveats:**
- Token redemption frequency depends on token lifetime configuration. A high token count relative to logins suggests persistent, long-duration engagement; a low count may indicate short sessions or a long token lifetime.
- Not all Tableau configurations produce this event.

---

## Content engagement metrics

These appear in the Workbooks tab and power the Signal and Usage calculations.

### Item Views

**Definition:** Total view-access events for a specific Tableau view/dashboard item, aggregated across all filtered users and months.

**Calculation (item_usage.json present):**
```
SUM(item_usage.views) WHERE month >= cutoff AND filters match, grouped by item_name + workbook_name
```

**Calculation (fallback to items.json / items_by_location.json):**
```
SUM(views) from pre-aggregated file, filtered by cutoff and available dimensions
```

**Source file:** `item_usage.json` (preferred); fallback: `items_by_location.json`, `items_by_role.json`, `items.json`  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School, Workbook  
**Caveats:**
- Staff Status filter only applies when `item_usage.json` is the source.
- In fallback mode, `unique_users` comes from pre-aggregated counts and may overcount if the same user appears across multiple location/role buckets.

---

### Unique Viewers

**Definition:** Count of distinct users who accessed a specific item within the filtered scope.

**Calculation (item_usage.json present):**
```
COUNT(DISTINCT item_usage.user) WHERE month >= cutoff AND filters match, grouped by item_name + workbook_name
```

**Calculation (fallback):**
```
SUM(unique_users) from pre-aggregated file — may overcount (see caveat)
```

**Source file:** `item_usage.json` (preferred); fallback files  
**Relevant filters:** Time range, Role, Staff Status, Location, Group, School, Workbook  
**Caveats:**
- With `item_usage.json`, this is an exact distinct count. With fallback files it is the sum of pre-aggregated `unique_users` values across matched rows, which can overcount users who appear in multiple location/bucket combinations.

---

### Last Seen

**Definition:** The most recent month in which a user or item had activity, within the selected time range.

**Calculation for items (item_usage.json):**
```
MAX(item_usage.month) WHERE filters match, grouped by item_name + workbook_name
```

**Calculation for items (fallback):**
```
MAX(last_seen) from pre-aggregated file (a DATE string, not a month string)
```

**Calculation for users (events.json):**
```
MAX(events.month) WHERE filters match, grouped by user
```

**Source file:** `item_usage.json` or fallback for Workbooks tab; `events.json` for Users tab  
**Caveats:**
- `item_usage.json` reports `last_seen` as `YYYY-MM` (month precision). Fallback files report it as `YYYY-MM-DD` (date precision from `MAX(event_date)`). The display is truncated to 10 characters so both display as dates.

---

### Signal

**Definition:** A three-tier classification of an item's relative usage, used to guide keep/archive decisions.

**Tiers and thresholds:**

| Badge | Condition | Interpretation |
|---|---|---|
| **Keep** | ≥ 10% of the top item's views, OR ≥ 20 unique viewers | High usage — retain |
| **Monitor** | ≥ 2% of the top item's views, OR ≥ 5 unique viewers | Moderate usage — monitor before archiving |
| **Review** | Below both Monitor thresholds | Low usage — candidate for review or archiving |

**Calculation:**
```javascript
const pct = views / maxViews;          // maxViews = max views in current filtered result set
if (pct >= 0.10 || unique_users >= 20) → Keep
if (pct >= 0.02 || unique_users >= 5)  → Monitor
else                                   → Review
```

**Source file:** Derived from `item_usage.json` or fallback  
**Relevant filters:** All filters — thresholds are relative to the filtered result set, not the full dataset  
**Caveats:**
- Thresholds are relative to the current filter scope. An item with 5 views might be "Keep" if it's the most-viewed item in a narrow filter (e.g., one school), but "Review" in the unfiltered view.
- This metric is intended as a starting point for human review, not an automated archive trigger.

---

### Usage %

**Definition:** An item's views as a percentage of the maximum views for any item in the current filtered result set. Visualized as a horizontal bar in the Workbooks table.

**Calculation:**
```
views / MAX(views across all filtered items) × 100
```

**Source file:** Derived from `item_usage.json` or fallback  
**Caveats:** Same relative-scope caveat as Signal — the percentage is relative to the current filter set.

---

## Staff dimension metrics

These are properties of staff records in `job_titles.json`, not aggregated counts.

### Active Staff

**Definition:** A staff record with `is_active === true`. These are employees found in the most recent staff roster export with no termination date.

**Source field:** `job_titles.json → is_active`  
**Filter behavior:** When Staff Status = "Active staff", only users with `is_active: true` are included in all metrics. Users with no `job_titles.json` record are excluded.

---

### Inactive / Legacy Staff

**Definition:** A staff record with `is_active === false`. Covers two sub-cases:

| Sub-case | `source` value | Meaning |
|---|---|---|
| Terminated | `workday_roster` | Found in the roster with a non-empty Termination Date |
| Legacy-only | `legacy_job_titles` | In a previous `job_titles.json` but not in the current roster |

**Source field:** `job_titles.json → is_active, source`  
**Filter behavior:** When Staff Status = "Inactive / legacy", only `is_active: false` records are included.  
**Caveat:** A `legacy_job_titles` record with `is_active: false` does not confirm a verified termination — it only means the person was not found in the most recent roster export.

---

### Staff Source

**Definition:** How a `job_titles.json` record was created.

| Value | Source |
|---|---|
| `workday_roster` | Generated from the current Workday export by `build-staff.js` |
| `legacy_job_titles` | Preserved from a previous `job_titles.json` for historical enrichment |

Displayed as a badge in the Verify tab (Workday in blue, Legacy in yellow).

---

## Filter dimensions

### Location Type

**Definition:** Broad location category for a staff member, derived from their Work Location in the HR system.

**Values (default / Rocketship-specific):**

| Value | Description |
|---|---|
| `School-Based` | Assigned to a school site |
| `NeST` | At a regional support office or working remotely in a supported region |
| `Contractor` | Contingent worker or independent contractor |
| `Undecided` | Work location not recognized or not yet classified |

**Source field:** `job_titles.json → location_type`  
**Portability note:** These values are Rocketship-specific and must be updated in both `job_titles.json` and the Location filter dropdown in `public/index.html`.

---

### Bucket / Group

**Definition:** A functional role group derived from job title and department, used to segment staff for usage analysis.

**Examples (Rocketship-specific):** Teacher, Principal, Analytics, Finance, HR / Talent, Operations Specialist, Student Services / ISE, Contractor, etc.

**Source field:** `job_titles.json → bucket`  
**Portability note:** The full bucket taxonomy is defined in `classifyBucket()` in `build-staff.js` and mirrored in `BUCKETS_BY_LOCATION` in `public/js/app.js`. Both must be updated for another organization.

---

### School

**Definition:** The abbreviated site code for a school-based employee's assigned school.

**Examples (Rocketship-specific):** `RSK`, `RDCP`, `RISE`, `RSCP`, `RFA`, etc.

**Source field:** `job_titles.json → school`  
**Portability note:** School codes and their region mappings are defined in the `SCHOOL_REGION` map in `build-staff.js` and the `SCHOOLS_BY_REGION` / `SCHOOL_NAMES` maps in `public/js/app.js`.

---

### School Region

**Definition:** A regional grouping of school sites.

**Values (Rocketship-specific):** `TN` (Nashville), `SJ&P` (San Jose & Peninsula), `EB` (East Bay), `DC` (Washington DC), `WI` (Milwaukee)

**Source field:** `job_titles.json → schoolregion`  
**Note:** Used only within the School filter UI; not exposed as a standalone filter dropdown.

---

### Tableau Site Role

**Definition:** The Tableau-assigned role controlling a user's access level on the Tableau site. Comes directly from the Tableau event log.

**Common values:**

| Value | Description |
|---|---|
| `Viewer` | Read-only access to published content |
| `Explorer` | Can explore and edit within published views |
| `Creator` | Full authoring access |
| `Site Administrator Creator` | Site admin with full authoring rights |
| `Site Administrator Explorer` | Site admin with Explorer-level authoring |
| `Unlicensed` | Account exists but has no active license |

**Source field:** `events.json → role` (from `actor_site_role` in Tableau)  
**Note:** The Role filter dropdown in the UI only offers "Viewer" and "Site Administrator Creator" by default. Other roles in the data are visible in the Users by Role chart and the Users table even if not offered as filter options.
