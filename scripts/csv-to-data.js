/**
 * Drop any BigQuery CSV export into csv-exports/ then run:
 *   node scripts/csv-to-data.js
 *
 * The script auto-detects which endpoint the file belongs to
 * (summary, activity, workbooks, users, roles, items) from the column headers
 * and writes the result to data/<type>.json.
 */

const fs   = require('fs');
const path = require('path');

const CSV_DIR  = path.join(__dirname, '../csv-exports');
const DATA_DIR = path.join(__dirname, '../data');

// ── CSV parser (handles quoted fields with embedded commas) ───────────────────
function parseRow(line) {
  const result = [];
  let cur = '';
  let inQ = false;
  for (const ch of line) {
    if (ch === '"')      { inQ = !inQ; }
    else if (ch === ',' && !inQ) { result.push(cur); cur = ''; }
    else                 { cur += ch; }
  }
  result.push(cur);
  return result;
}

function parseCSV(text) {
  const lines = text.replace(/\r/g, '').trim().split('\n');
  const headers = parseRow(lines[0]);
  return lines.slice(1).filter(l => l.trim()).map(line => {
    const vals = parseRow(line);
    const obj = {};
    headers.forEach((h, i) => {
      const v = (vals[i] ?? '').trim();
      obj[h] = v !== '' && !isNaN(v) ? Number(v) : v;
    });
    return obj;
  });
}

// ── Type detection from column headers ───────────────────────────────────────
function detectType(headers) {
  const h = new Set(headers);
  if (h.has('item_name') && h.has('location_type'))              return 'items_by_location';
  if (h.has('item_name') && h.has('user') && h.has('month'))    return 'item_usage';
  if (h.has('item_name') && h.has('role'))                       return 'items_by_role';
  if (h.has('item_name'))                                        return 'items';
  if (h.has('workbook_name') && h.has('role'))                   return 'workbooks_by_role';
  if (h.has('workbook_name'))                                    return 'workbooks';
  if (h.has('month') && h.has('user') && h.has('role'))         return 'events';
  if (h.has('month') && h.has('event_name') && h.has('role'))   return 'activity_by_role';
  if (h.has('month') && h.has('event_name'))                    return 'activity';
  if (h.has('last_active'))                                      return 'users';
  if (h.has('role') && h.has('unique_users'))                    return 'roles';
  if (h.has('total_events') && h.has('workbook_views'))          return 'summary';
  if (h.has('email') && h.has('role_location_type'))             return 'job_titles';
  return null;
}

// ── Main ──────────────────────────────────────────────────────────────────────
if (!fs.existsSync(CSV_DIR)) {
  fs.mkdirSync(CSV_DIR, { recursive: true });
  console.log('Created csv-exports/ — drop your BigQuery CSV exports there and re-run.');
  process.exit(0);
}

const files = fs.readdirSync(CSV_DIR).filter(f => f.endsWith('.csv'));

if (files.length === 0) {
  console.log('No CSV files in csv-exports/ — nothing to do.');
  process.exit(0);
}

for (const file of files) {
  const text = fs.readFileSync(path.join(CSV_DIR, file), 'utf8');
  const rows = parseCSV(text);

  if (rows.length === 0) {
    console.log(`  SKIP  ${file} — empty`);
    continue;
  }

  const type = detectType(Object.keys(rows[0]));
  if (!type) {
    console.log(`  SKIP  ${file} — unrecognized columns: ${Object.keys(rows[0]).join(', ')}`);
    continue;
  }

  const data    = type === 'summary'    ? rows[0]
                : type === 'item_usage' ? rows.map(r => ({
                    user:          (r.user || '').toLowerCase().trim(),
                    role:          r.role          || '',
                    item_name:     r.item_name     || '',
                    workbook_name: r.workbook_name || '',
                    project:       r.project       || '',
                    month:         r.month         || '',
                    views:         Number(r.views) || 0,
                  })).filter(r => r.user && r.item_name)
                : type === 'job_titles' ? rows.map(r => ({
                    email:         (r.email || '').toLowerCase(),
                    full_name:     r.FullName_Staff || '',
                    jobtitle:      r.jobtitle || '',
                    location_type: r.role_location_type || '',
                    bucket:        r.role_bucket_or_normalized_role || '',
                    schoolregion:  r.schoolregion || '',
                    school:        r.SchoolName_Abbreviation || '',
                  })).filter(r => r.email)
                : rows;
  const outPath = path.join(DATA_DIR, `${type}.json`);
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2));

  const count = type === 'summary' ? '1 object' : `${rows.length} rows`;
  console.log(`  OK    ${file} → data/${type}.json  (${count})`);
}
