# Sample Data

Synthetic CSV files for testing the full data pipeline end-to-end without real staff or usage data.

**All emails, names, and workbook names are fictitious. Do not use these files in production.**

---

## Files

| File | Description | Rows |
|---|---|---|
| `events.csv` | Platform-level Tableau events grouped by user + role + event type + month | 98 |
| `item_usage.csv` | Individual view-access events at user + item + month grain | 47 |
| `staff_roster.csv` | Synthetic staff roster in Workday Staff Directory Raw format | 12 |

---

## What the sample covers

**Staff roster (`staff_roster.csv`):**

| Email | Role / Bucket | Location | Status |
|---|---|---|---|
| jsmith@example.org | Teacher | School-Based (RSK, SJ&P) | Active |
| amartinez@example.org | Analytics | NeST (San Jose, SJ&P) | Active |
| bwilliams@example.org | Teacher | School-Based (RDCP, TN) | **Terminated** 2024-08-15 |
| rjohnson@example.org | Principal | School-Based (RISE, DC) | Active |
| lchen@example.org | Analytics | NeST (San Jose, SJ&P) | Active — Admin role |
| kpatel@example.org | Operations Specialist | School-Based (RSCP, WI) | Active |
| dlee@example.org | HR / Talent | **Undecided** (blank work location) | Active |
| egarcia@example.org | HR / Talent | NeST (Nashville, TN) | Active — no Tableau events |
| mwong@example.org | Student Services / ISE | School-Based (RFA, EB) | Active |
| alopez@example.org | Finance | NeST (DC) | Active — no Tableau events |
| fbrown@example.org | Contractor | Contractor | Active (Contingent Worker) |
| ssanchez@example.org | Assistant Teacher | School-Based (RTP, WI) | **Terminated** 2024-06-01, no events |

`trodriguez@example.org` appears in events but is intentionally **absent from the staff roster** to test unmatched-user behavior with staff filters.

**Events (`events.csv`):** 9 distinct users, 6 months (2024-09 through 2025-02), all three event types (Login, Access View, Redeem Refresh Token), two Tableau site roles (Viewer and Site Administrator Creator).

**Item usage (`item_usage.csv`):** 5 fake workbooks across 3 projects, 8 fake views/items, 4 months of access, includes bwilliams (terminated) and trodriguez (unmatched) for filter testing.

---

## How to use

### Full pipeline test

```bash
# 1. Build job_titles.json from the sample staff roster
cp sample-data/staff_roster.csv "csv-exports/Staff Directory Raw.csv"
node scripts/build-staff.js

# 2. Convert event and item CSVs to JSON
cp sample-data/events.csv csv-exports/
cp sample-data/item_usage.csv csv-exports/
node scripts/csv-to-data.js

# 3. Clean up csv-exports (optional — gitignored anyway)
rm "csv-exports/Staff Directory Raw.csv" csv-exports/events.csv csv-exports/item_usage.csv

# 4. Start the server
npm start
```

### What to test

| Filter | What to look for |
|---|---|
| **Staff Status = Active** | bwilliams and ssanchez should drop out; trodriguez also excluded |
| **Staff Status = Inactive** | Only bwilliams (and legacy records if any) |
| **Location = School-Based** | jsmith, bwilliams, rjohnson, kpatel, mwong, ssanchez |
| **Location = NeST** | amartinez, lchen, egarcia, alopez |
| **Location = Undecided** | dlee only |
| **Location = Contractor** | fbrown only |
| **School filter (SJ&P region)** | jsmith (RSK), bwilliams (RDCP) |
| **Role = Site Administrator Creator** | lchen only |
| **Pivot tab** | Columns should show NeST/Analytics, School-Based/Teacher, etc. |
| **Verify tab** | All 12 sample staff; Active Status and Staff Source badges |

---

## Notes

- The school codes used in this sample (RSK, RDCP, RISE, RSCP, RFA, RTP) are from the default `SCHOOL_REGION` map in `build-staff.js`. Another organization will need to replace these with their own site codes.
- `trodriguez@example.org` is deliberately excluded from `staff_roster.csv` to demonstrate how the dashboard handles Tableau users who have no matching staff record.
- Legacy-preserved records (users in a previous `job_titles.json` but not in the current roster) are not demonstrated in this sample because they require two successive `build-staff.js` runs. See `ADAPTING_FOR_YOUR_ORG.md` for details.
