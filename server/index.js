require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_MODE = process.env.DATA_MODE || 'static';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const DATA_DIR = path.join(__dirname, '../data');

function staticJson(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

function cutoffMonth(days) {
  const d = new Date();
  d.setDate(d.getDate() - parseInt(days));
  return d.toISOString().slice(0, 7);
}

// Job title lookup map (email → {location_type, bucket})
function buildJobTitleMap() {
  const p = path.join(DATA_DIR, 'job_titles.json');
  if (!fs.existsSync(p)) return {};
  const rows = JSON.parse(fs.readFileSync(p, 'utf8'));
  const map = {};
  for (const r of rows) {
    if (!r.email) continue;
    const existing = map[r.email];
    // Prefer any entry over nothing, and a classified entry over Undecided
    if (!existing || (existing.location_type === 'Undecided' && r.location_type !== 'Undecided')) {
      map[r.email] = r;
    }
  }
  return map;
}
const jobTitleMap = buildJobTitleMap();

// ── Staff status helpers ──────────────────────────────────────────────────────
function matchesStaffStatus(jt, status) {
  if (!status || status === 'all') return true;
  if (status === 'active')         return jt != null && jt.is_active === true;
  if (status === 'inactive')       return jt != null && jt.is_active === false;
  return true;
}

// Returns a Set of allowed emails, or null (= no email-level filter needed).
// Emails not in jobTitleMap are excluded whenever any staff dimension is active.
function buildAllowedEmails(staffStatus, locationType, bucket, school) {
  const needsFilter = (staffStatus && staffStatus !== 'all') || locationType || bucket || school;
  if (!needsFilter) return null;
  const buckets = bucket ? bucket.split(',').filter(Boolean) : [];
  const schools = school ? new Set(school.split(',').filter(Boolean)) : null;
  return new Set(
    Object.entries(jobTitleMap)
      .filter(([, jt]) =>
        matchesStaffStatus(jt, staffStatus) &&
        (!locationType        || jt.location_type === locationType) &&
        (buckets.length === 0 || buckets.includes(jt.bucket)) &&
        (!schools             || schools.has(jt.school))
      )
      .map(([email]) => email)
  );
}

// ── item_usage cache (loaded once at startup) ─────────────────────────────────
function loadItemUsage() {
  const p = path.join(DATA_DIR, 'item_usage.json');
  if (!fs.existsSync(p)) {
    console.log('  item_usage.json  not found — /api/items and /api/pivot will use legacy files');
    return [];
  }
  const rows = JSON.parse(fs.readFileSync(p, 'utf8'));
  console.log(`  item_usage.json  loaded ${rows.length} rows`);
  return rows;
}
const itemUsageRows = loadItemUsage();

// Filter events.json by time, role, event type, and/or staff dimensions
function filterEvents({ days = 365, role = null, eventName = null, staffStatus = null, locationType = null, bucket = null, school = null } = {}) {
  const cutoff  = cutoffMonth(days);
  const allowed = buildAllowedEmails(staffStatus, locationType, bucket, school);
  return staticJson('events.json').filter(r =>
    r.month >= cutoff &&
    (!role      || r.role       === role) &&
    (!eventName || r.event_name === eventName) &&
    (allowed === null || allowed.has(r.user))
  );
}

// Filter cached item_usage rows; returns rows ready for aggregation.
// Unmatched users (not in jobTitleMap) are excluded when any staff filter is active.
function filterItemUsage({ days = 365, role = null, staffStatus = null, locationType = null, bucket = null, school = null, workbook = null } = {}) {
  const cutoff  = cutoffMonth(days);
  const allowed = buildAllowedEmails(staffStatus, locationType, bucket, school);
  return itemUsageRows.filter(r =>
    r.month >= cutoff &&
    (!role     || r.role          === role) &&
    (!workbook || r.workbook_name === workbook) &&
    (allowed === null || allowed.has(r.user))
  );
}

// ── BigQuery (live mode only) ─────────────────────────────────────────────────
let bq, FULL_TABLE;
if (DATA_MODE === 'live') {
  const { BigQuery } = require('@google-cloud/bigquery');
  bq = new BigQuery({
    projectId: process.env.GCP_PROJECT_ID,
    keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  });
  const DATASET = process.env.BQ_DATASET || 'prod_staging';
  const TABLE   = process.env.BQ_TABLE   || 'stg_tableau_event_usage';
  FULL_TABLE = `\`${process.env.GCP_PROJECT_ID}.${DATASET}.${TABLE}\``;
}

async function query(sql, params = {}) {
  const [rows] = await bq.query({ query: sql, params, location: 'US' });
  return rows;
}

console.log(`Starting in ${DATA_MODE.toUpperCase()} mode`);

// ── GET /api/summary ──────────────────────────────────────────────────────────
app.get('/api/summary', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { days = 365, role = null, event_name = null, staff_status = null, location_type = null, bucket = null, school = null } = req.query;
    const rows = filterEvents({ days, role, eventName: event_name, staffStatus: staff_status, locationType: location_type, bucket, school });
    const unique_users   = new Set(rows.map(r => r.user)).size;
    const total_events   = rows.reduce((s, r) => s + Number(r.count), 0);
    const workbook_views = rows.filter(r => r.event_name === 'Access View').reduce((s, r) => s + Number(r.count), 0);
    const logins         = rows.filter(r => r.event_name === 'Login').reduce((s, r) => s + Number(r.count), 0);
    const tokens         = rows.filter(r => r.event_name === 'Redeem Refresh Token').reduce((s, r) => s + Number(r.count), 0);
    return res.json({ total_events, unique_users, workbook_views, logins, tokens });
  }

  const { days = 365, role = null, event_name = null } = req.query;
  let filters = `WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)`;
  if (role)       filters += ` AND actor_site_role = '${role}'`;
  if (event_name) filters += ` AND event_name = '${event_name}'`;

  try {
    const rows = await query(`
      SELECT
        COUNT(*)                                               AS total_events,
        COUNT(DISTINCT actor_user_name)                        AS unique_users,
        COUNTIF(event_name = 'Access View')                    AS workbook_views,
        COUNTIF(event_name = 'Login')                          AS logins,
        COUNTIF(event_name = 'Redeem Refresh Token')           AS tokens
      FROM ${FULL_TABLE} ${filters}
    `);
    res.json(rows[0]);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/activity ─────────────────────────────────────────────────────────
app.get('/api/activity', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { days = 365, role = null, staff_status = null, location_type = null, bucket = null, school = null } = req.query;
    const rows = filterEvents({ days, role, staffStatus: staff_status, locationType: location_type, bucket, school });
    const map = {};
    for (const r of rows) {
      const k = `${r.month}|${r.event_name}`;
      if (!map[k]) map[k] = { month: r.month, event_name: r.event_name, count: 0 };
      map[k].count += Number(r.count);
    }
    return res.json(Object.values(map).sort((a, b) => a.month.localeCompare(b.month)));
  }

  const { days = 365, role = null } = req.query;
  let filters = `WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)
    AND event_name IN ('Login', 'Access View', 'Redeem Refresh Token')`;
  if (role) filters += ` AND actor_site_role = '${role}'`;

  try {
    const rows = await query(`
      SELECT FORMAT_DATE('%Y-%m', event_date) AS month, event_name, COUNT(*) AS count
      FROM ${FULL_TABLE} ${filters}
      GROUP BY month, event_name ORDER BY month ASC
    `);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/users ────────────────────────────────────────────────────────────
app.get('/api/users', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { days = 365, role = null, limit = 100, sort = 'views', event_name = null, staff_status = null, location_type = null, bucket = null, school = null } = req.query;
    const rows = filterEvents({ days, role, eventName: event_name, staffStatus: staff_status, locationType: location_type, bucket, school });
    const userMap = {};
    for (const r of rows) {
      if (!userMap[r.user]) {
        const jt = jobTitleMap[r.user] || {};
        userMap[r.user] = { user: r.user, full_name: jt.full_name || '', role: r.role, location_type: jt.location_type || '', bucket: jt.bucket || '', total_events: 0, views: 0, logins: 0, tokens: 0, last_month: '' };
      }
      const u = userMap[r.user];
      u.total_events += Number(r.count);
      if (r.event_name === 'Access View')          u.views  += Number(r.count);
      if (r.event_name === 'Login')                u.logins += Number(r.count);
      if (r.event_name === 'Redeem Refresh Token') u.tokens += Number(r.count);
      if (r.month > u.last_month) u.last_month = r.month;
    }
    const sortKey = { views: 'views', logins: 'logins', tokens: 'tokens', events: 'total_events' }[sort] || 'views';
    return res.json(
      Object.values(userMap)
        .sort((a, b) => b[sortKey] - a[sortKey])
        .slice(0, parseInt(limit))
    );
  }

  const { days = 365, role = null, limit = 15 } = req.query;
  let filters = `WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)`;
  if (role) filters += ` AND actor_site_role = '${role}'`;

  try {
    const rows = await query(`
      SELECT actor_user_name AS user, actor_site_role AS role,
        COUNT(*) AS total_events,
        COUNTIF(event_name = 'Access View') AS views,
        COUNTIF(event_name = 'Login') AS logins,
        COUNTIF(event_name = 'Redeem Refresh Token') AS tokens,
        MAX(event_date) AS last_active
      FROM ${FULL_TABLE} ${filters}
      GROUP BY actor_user_name, actor_site_role
      ORDER BY views DESC LIMIT ${parseInt(limit)}
    `);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/roles ────────────────────────────────────────────────────────────
app.get('/api/roles', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { days = 365, staff_status = null, location_type = null, bucket = null, school = null } = req.query;
    const rows = filterEvents({ days, staffStatus: staff_status, locationType: location_type, bucket, school });
    const roleMap = {};
    for (const r of rows) {
      if (!roleMap[r.role]) roleMap[r.role] = { role: r.role, _users: new Set(), total_events: 0 };
      roleMap[r.role]._users.add(r.user);
      roleMap[r.role].total_events += Number(r.count);
    }
    return res.json(
      Object.values(roleMap)
        .map(({ _users, ...rest }) => ({ ...rest, unique_users: _users.size }))
        .sort((a, b) => b.unique_users - a.unique_users)
    );
  }

  const { days = 365 } = req.query;
  try {
    const rows = await query(`
      SELECT actor_site_role AS role, COUNT(DISTINCT actor_user_name) AS unique_users, COUNT(*) AS total_events
      FROM ${FULL_TABLE}
      WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)
      GROUP BY actor_site_role ORDER BY unique_users DESC
    `);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/workbooks ────────────────────────────────────────────────────────
app.get('/api/workbooks', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { days = 365, sort = 'views', role = null } = req.query;
    const cutoff = cutoffMonth(days);
    const key = sort === 'users' ? 'unique_users' : 'views';

    if (role) {
      const byRolePath = path.join(DATA_DIR, 'workbooks_by_role.json');
      if (fs.existsSync(byRolePath)) {
        const rows = JSON.parse(fs.readFileSync(byRolePath, 'utf8'))
          .filter(r => r.role === role && r.last_seen >= cutoff);
        return res.json(rows.sort((a, b) => Number(b[key]) - Number(a[key])));
      }
    }

    let rows = staticJson('workbooks.json').filter(r => r.last_seen >= cutoff);
    return res.json(rows.sort((a, b) => Number(b[key]) - Number(a[key])));
  }

  const { days = 365, role = null, sort = 'views' } = req.query;
  let filters = `WHERE event_name = 'Access View' AND workbook_name IS NOT NULL AND workbook_name != ''
    AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)`;
  if (role) filters += ` AND actor_site_role = '${role}'`;
  const orderBy = sort === 'users' ? 'unique_users DESC' : 'views DESC';

  try {
    const rows = await query(`
      SELECT workbook_name, item_project_name AS project,
        COUNT(*) AS views, COUNT(DISTINCT actor_user_name) AS unique_users,
        MIN(event_date) AS first_seen, MAX(event_date) AS last_seen
      FROM ${FULL_TABLE} ${filters}
      GROUP BY workbook_name, item_project_name ORDER BY ${orderBy} LIMIT 50
    `);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/items ────────────────────────────────────────────────────────────
app.get('/api/items', async (req, res) => {
  if (DATA_MODE === 'static') {
    const { workbook = null, days = 365, sort = 'views', dir = 'desc', role = null, staff_status = null, location_type = null, bucket = null, school = null } = req.query;
    const cutoff = cutoffMonth(days);

    let all;

    if (itemUsageRows.length > 0) {
      // Preferred path: item_usage.json supports all filters including staff_status
      const rows = filterItemUsage({ days, role, staffStatus: staff_status, locationType: location_type, bucket, school, workbook });
      const map = {};
      for (const r of rows) {
        const k = `${r.item_name}|||${r.workbook_name}`;
        if (!map[k]) map[k] = { item_name: r.item_name, workbook_name: r.workbook_name || '', project: r.project || '', views: 0, _users: new Set(), last_seen: '' };
        map[k].views += Number(r.views) || 0;
        map[k]._users.add(r.user);
        if (r.month > map[k].last_seen) map[k].last_seen = r.month;
      }
      all = Object.values(map).map(({ _users, ...rest }) => ({ ...rest, unique_users: _users.size }));
    } else {
      // Fallback: pre-aggregated files (staff_status not supported here)
      const hasLocation = location_type || bucket || school;
      const iblPath = path.join(DATA_DIR, 'items_by_location.json');
      const ibrPath = path.join(DATA_DIR, 'items_by_role.json');

      if (hasLocation && fs.existsSync(iblPath)) {
        const schools = school ? new Set(school.split(',').filter(Boolean)) : null;
        const buckets = bucket ? bucket.split(',').filter(Boolean) : [];
        const rows = staticJson('items_by_location.json').filter(r =>
          r.last_seen >= cutoff &&
          (!location_type || r.location_type === location_type) &&
          (buckets.length === 0 || buckets.includes(r.bucket)) &&
          (!schools || schools.has(r.school))
        );
        const map = {};
        for (const r of rows) {
          const k = `${r.item_name}|||${r.workbook_name}`;
          if (!map[k]) map[k] = { item_name: r.item_name, workbook_name: r.workbook_name, project: r.project, views: 0, unique_users: 0, last_seen: '' };
          map[k].views        += Number(r.views);
          map[k].unique_users += Number(r.unique_users);
          if (r.last_seen > map[k].last_seen) map[k].last_seen = r.last_seen;
        }
        all = Object.values(map);
      } else if (role && fs.existsSync(ibrPath)) {
        const rows = staticJson('items_by_role.json').filter(r => r.last_seen >= cutoff && r.role === role);
        const map = {};
        for (const r of rows) {
          const k = `${r.item_name}|||${r.workbook_name}`;
          if (!map[k]) map[k] = { item_name: r.item_name, workbook_name: r.workbook_name, project: r.project, views: 0, unique_users: 0, last_seen: '' };
          map[k].views        += Number(r.views);
          map[k].unique_users += Number(r.unique_users);
          if (r.last_seen > map[k].last_seen) map[k].last_seen = r.last_seen;
        }
        all = Object.values(map);
      } else {
        all = staticJson('items.json').filter(r => r.last_seen >= cutoff);
      }

      if (workbook) all = all.filter(r => r.workbook_name === workbook);
    }

    if (sort === 'last_seen') {
      all.sort((a, b) => String(a.last_seen).localeCompare(String(b.last_seen)));
    } else if (sort === 'workbook') {
      all.sort((a, b) => (a.workbook_name || '').toLowerCase().localeCompare((b.workbook_name || '').toLowerCase()));
    } else if (sort === 'item') {
      all.sort((a, b) => (a.item_name || '').toLowerCase().localeCompare((b.item_name || '').toLowerCase()));
    } else if (sort === 'signal') {
      const maxV = all.reduce((m, r) => Math.max(m, Number(r.views)), 1);
      const sigVal = r => {
        const pct = Number(r.views) / maxV;
        const u = Number(r.unique_users);
        if (pct >= 0.10 || u >= 20) return 2;
        if (pct >= 0.02 || u >= 5)  return 1;
        return 0;
      };
      all.sort((a, b) => sigVal(a) - sigVal(b));
    } else {
      const key = sort === 'users' ? 'unique_users' : 'views'; // covers 'views' and 'usage'
      all.sort((a, b) => Number(a[key]) - Number(b[key]));
    }
    if (dir === 'desc') all.reverse();
    return res.json(all);
  }

  const { days = 365, workbook = null, role = null, sort = 'views' } = req.query;
  const orderBy = sort === 'users' ? 'unique_users DESC' : 'views DESC';
  let filters = `WHERE event_name = 'Access View' AND item_name IS NOT NULL AND item_name != ''
    AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL ${parseInt(days)} DAY)`;
  if (workbook) filters += ` AND workbook_name = '${workbook.replace(/'/g, "\\'")}'`;
  if (role)     filters += ` AND actor_site_role = '${role}'`;

  try {
    const rows = await query(`
      SELECT item_name, workbook_name, item_project_name AS project,
        COUNT(*) AS views, COUNT(DISTINCT actor_user_name) AS unique_users, MAX(event_date) AS last_seen
      FROM ${FULL_TABLE} ${filters}
      GROUP BY item_name, workbook_name, item_project_name ORDER BY ${orderBy} LIMIT 100
    `);
    res.json(rows);
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
});

// ── GET /api/filter-options ───────────────────────────────────────────────────
app.get('/api/filter-options', (req, res) => {
  const { staff_status = null, location_type = null, school = null } = req.query;
  const schools = school ? new Set(school.split(',').filter(Boolean)) : null;
  const buckets = new Set();
  for (const jt of Object.values(jobTitleMap)) {
    if (!matchesStaffStatus(jt, staff_status)) continue;
    if (location_type && jt.location_type !== location_type) continue;
    if (schools && !schools.has(jt.school)) continue;
    if (jt.bucket) buckets.add(jt.bucket);
  }
  res.json({ buckets: [...buckets].sort() });
});

// ── GET /api/pivot ────────────────────────────────────────────────────────────
app.get('/api/pivot', (req, res) => {
  if (DATA_MODE !== 'static') return res.json({ columns: [], rows: [] });

  const { days = 365, role = null, staff_status = null, location_type = null, bucket = null, school = null } = req.query;

  let data; // normalised to { workbook_name, item_name, location_type, bucket, views }

  if (itemUsageRows.length > 0) {
    const rows = filterItemUsage({ days, role, staffStatus: staff_status, locationType: location_type, bucket, school });
    data = rows.map(r => {
      const jt = jobTitleMap[r.user] || {};
      return {
        workbook_name: r.workbook_name || '',
        item_name:     r.item_name     || '',
        location_type: jt.location_type || 'Unmatched',
        bucket:        jt.bucket        || 'Unmatched',
        views:         Number(r.views)  || 0,
      };
    });
  } else {
    const iblPath = path.join(DATA_DIR, 'items_by_location.json');
    if (!fs.existsSync(iblPath)) return res.json({ columns: [], rows: [], missing: true });

    const cutoff  = cutoffMonth(days);
    const schools = school ? new Set(school.split(',').filter(Boolean)) : null;
    const buckets = bucket ? bucket.split(',').filter(Boolean) : [];

    data = JSON.parse(fs.readFileSync(iblPath, 'utf8'))
      .filter(r =>
        r.last_seen >= cutoff &&
        (!location_type || r.location_type === location_type) &&
        (buckets.length === 0 || buckets.includes(r.bucket)) &&
        (!schools || schools.has(r.school))
      )
      .map(r => ({
        workbook_name: r.workbook_name,
        item_name:     r.item_name || '',
        location_type: r.location_type,
        bucket:        r.bucket,
        views:         Number(r.views),
      }));
  }

  // Build column list sorted by total views descending
  const colSet = new Map();
  data.forEach(r => {
    const key = `${r.location_type}|||${r.bucket}`;
    if (!colSet.has(key)) colSet.set(key, { key, location_type: r.location_type, bucket: r.bucket, _total: 0 });
    colSet.get(key)._total += r.views;
  });
  const columns = [...colSet.values()]
    .sort((a, b) => b._total - a._total)
    .map(({ _total, ...col }) => col);

  // Pivot rows
  const pivotMap = new Map();
  data.forEach(r => {
    const key = `${r.workbook_name}|||${r.item_name}`;
    if (!pivotMap.has(key)) pivotMap.set(key, { workbook_name: r.workbook_name, item_name: r.item_name, by_bucket: {}, total: 0 });
    const row = pivotMap.get(key);
    const bucketKey = `${r.location_type}|||${r.bucket}`;
    row.by_bucket[bucketKey] = (row.by_bucket[bucketKey] || 0) + r.views;
    row.total += r.views;
  });

  const rows = [...pivotMap.values()].sort((a, b) => b.total - a.total);
  res.json({ columns, rows });
});

// ── GET /api/staff ────────────────────────────────────────────────────────────
app.get('/api/staff', (req, res) => {
  const { staff_status = null } = req.query;
  const staff = Object.values(jobTitleMap)
    .filter(r => (r.full_name || r.email) && matchesStaffStatus(r, staff_status))
    .sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email));
  res.json(staff);
});

// ── GET /api/data-files ───────────────────────────────────────────────────────
app.get('/api/data-files', (req, res) => {
  res.json({
    item_usage:          itemUsageRows.length > 0,
    workbooks_by_role:   fs.existsSync(path.join(DATA_DIR, 'workbooks_by_role.json')),
    items_by_role:       fs.existsSync(path.join(DATA_DIR, 'items_by_role.json')),
    items_by_location:   fs.existsSync(path.join(DATA_DIR, 'items_by_location.json')),
  });
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));

app.listen(PORT, () => console.log(`Tableau Audit Dashboard running at http://localhost:${PORT}`));
