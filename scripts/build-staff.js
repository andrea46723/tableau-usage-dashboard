/**
 * Build job_titles.json from the Workday Staff Directory Raw export.
 *
 * Roster records are source of truth. Legacy job_titles.json entries for emails
 * not in the roster are preserved as-is (is_active: false, source: legacy_job_titles)
 * so historical Tableau usage still enriches correctly.
 *
 * Usage: node scripts/build-staff.js
 * Input:  csv-exports/Staff Directory Raw.csv
 * Output: data/job_titles.json
 */

const fs   = require('fs');
const path = require('path');

const CSV_PATH    = path.join(__dirname, '../csv-exports/Staff Directory Raw.csv');
const LEGACY_PATH = path.join(__dirname, '../data/job_titles.json');
const OUT_PATH    = LEGACY_PATH;

// ── School → region map ───────────────────────────────────────────────────────
const SCHOOL_REGION = {
  RDCP: 'TN',   RUA:  'TN',   RNNE: 'TN',
  RSK:  'SJ&P', RRS:  'SJ&P', RSA:  'SJ&P', RMS:  'SJ&P', ROMO: 'SJ&P',
  RLS:  'SJ&P', RSSP: 'SJ&P', RDP:  'SJ&P', RBM:  'SJ&P', RFZ:  'SJ&P', RRWC: 'SJ&P',
  RFA:  'EB',   RDL:  'EB',
  RISE: 'DC',   RLP:  'DC',   RIC:  'DC',
  RSCP: 'WI',   RST:  'WI',   RTP:  'WI',
};
const SCHOOL_CODES = new Set(Object.keys(SCHOOL_REGION));

// NeST named locations → region
const NEST_REGION = {
  'San Jose NeST':  'SJ&P',
  'DC NeST':        'DC',
  'East Bay NeST':  'EB',
  'Milwaukee NeST': 'WI',
  'Nashville NeST': 'TN',
  'National':       '',
};

// Remote state codes that have unambiguous region mappings
const REMOTE_REGION = { WI: 'WI', TN: 'TN', DC: 'DC' };

// ── Work Location → { location_type, school, schoolregion } ──────────────────
function classifyWorkLocation(raw) {
  const loc = (raw || '').trim();

  if (SCHOOL_CODES.has(loc)) {
    return { location_type: 'School-Based', school: loc, schoolregion: SCHOOL_REGION[loc] };
  }

  if (Object.prototype.hasOwnProperty.call(NEST_REGION, loc)) {
    return { location_type: 'NeST', school: '', schoolregion: NEST_REGION[loc] };
  }

  const remote = loc.match(/^US ([A-Z]{2}) Remote$/);
  if (remote) {
    return { location_type: 'NeST', school: '', schoolregion: REMOTE_REGION[remote[1]] || '' };
  }

  return { location_type: 'Undecided', school: '', schoolregion: '', _unmapped: loc || null };
}

// ── Bucket classification ─────────────────────────────────────────────────────
// Order mirrors the original BigQuery CASE WHEN logic from queries.sql.
// Job Level Group overrides only for CEO / Executive / VP.
// Department is used as fallback where title is ambiguous.
function classifyBucket(rawTitle, rawDept, rawLevel) {
  const title = (rawTitle || '').toLowerCase();
  const dept  = (rawDept  || '').toLowerCase();
  const level = (rawLevel || '').toLowerCase();

  const t = s => new RegExp(`\\b(${s})\\b`).test(title);
  const d = s => new RegExp(`\\b(${s})\\b`).test(dept);

  // ── Job Level Group override (CEO / Executive / VP only) ─────────────────
  if (['chief executive officer', 'executive', 'vice president'].includes(level)) return 'Executive';

  // ── Title-based classification (SQL order preserved) ─────────────────────
  if (t('ceo|chief'))                                          return 'Executive';
  if (t('sis|student information|powerschool'))               return 'SIS';
  if (t('data|analytics'))                                    return 'Analytics';
  if (t('assessment|assessments'))                            return 'Assessments';
  if (t('it support|information technology|technology solutions|director of technology')) return 'Tech';

  // Specific student-services roles before broad title matches
  if (t('school psychologist|psychologist intern'))           return 'Student Services / ISE';
  if (t('occupational therapist|physical therapist'))         return 'Student Services / ISE';
  if (t('speech.language patholog'))                          return 'Student Services / ISE';
  if (t('behavior intervention'))                             return 'Student Services / ISE';
  if (t('student support'))                                   return 'Student Services / ISE';

  // Specific school operations roles before the broad 'operations' catch
  if (t('business operations manager|school operations manager')) return 'Business Operations Manager';
  if (t('lead operations specialist|operations specialist'))   return 'Operations Specialist';
  if (t('office manager|office coordinator|front office|registrar|office assistant')) return 'Office Manager';

  // language & literacy handles both "and" and "&" spellings
  const programmingTitle = /\b(achievement|program|stem|humanities|language\s*(?:and|&)\s*literacy|personalized learning|curriculum|instruction|school communities|multilingual|early childhood|school support|rti|esl|ils coordinator)\b/.test(title);
  if (programmingTitle)                                        return 'Programming';

  if (t('talent|recruit|recruitment|human resources|people|benefits|credentialing|hrbp')) return 'HR / Talent';
  if (t('legal|compliance|governance|title ix|civil rights')) return 'Legal & Compliance';
  if (t('finance|payroll|accounting|controller|accounts payable|revenue|grants'))         return 'Finance';
  if (t('wellness|mtss|mental health|counselor|social worker|wellness teacher'))           return 'Wellness / MTSS';
  if (t('family|community|care corps|los dichos|external affairs|organizer|engagement|family advocacy|family recruitment')) return 'Family & Community';
  if (t('operations|facilities|maintenance|extended learning|food service|custodian|bus monitor|school custodian')) return 'Operations';
  if (t('communications|marketing|creative|digital media'))  return 'Communications / Marketing';
  if (t('development|strategic partnerships'))               return 'Development';

  // School roles — ordered from most-specific to least
  if (t('teacher resident|resident teacher'))                 return 'Rising / Resident Principal';
  if (t('principal in residence|rising principal|founding school leader fellow')) return 'Rising / Resident Principal';
  if (t('assistant principal'))                               return 'Assistant Principal';
  if (t('principal'))                                         return 'Principal';
  if (t('associate teacher|assistant teacher|teaching assistant|classroom assistant|classroom coordinator')) return 'Assistant Teacher';
  if (t('in.house substitute|substitute teacher|art teacher|music teacher|pe teacher|steam teacher|wellness teacher|teacher')) return 'Teacher';
  if (t('adapted physical education|education specialist|educational specialist|educational assistant')) return 'Education Specialist';
  if (t('senior ise|ise|sped|paraprofessional|para\\b'))     return 'ISE/SPED Paraprofessional';
  if (t('reading interventionist|interventionist|tutor|tutoring')) return 'Tutor / Interventionist';
  if (t('enrichment cross functional|enrichment center coordinator|enrichment coordinator|enrichment instructor')) return 'Enrichment Center Coordinator';
  if (t('school nurse|nurse'))                                return 'School Nurse';
  if (t('wellness counselor|school counselor'))               return 'Wellness / Counselor';
  if (t('rocket booster'))                                    return 'Rocket Booster';
  if (t('culture manager|culture specialist|culture lead|dean of culture|dean|regional director.*culture')) return 'Culture';
  if (t('kitchen manager|lead server|server\\b|food service|lunch lead')) return 'Food Service';

  // ── Department fallbacks ──────────────────────────────────────────────────
  if (d('analytics'))                                         return 'Analytics';
  if (d('assessments?'))                                      return 'Assessments';
  if (d('student information systems'))                       return 'SIS';
  if (d('ise|related service|national ise'))                  return 'Student Services / ISE';
  if (d('finance|financials|payroll|accounting'))             return 'Finance';
  if (d('talent|recruitment|hrbp|talent operations'))         return 'HR / Talent';
  if (d('legal|compliance'))                                  return 'Legal & Compliance';
  if (d('marcomm|communications'))                            return 'Communications / Marketing';
  if (d('development'))                                       return 'Development';
  if (d('technology solutions'))                              return 'Tech';
  if (d('program|achievement|stem|language|personalized|professional learning')) return 'Programming';
  if (d('community organiz|family'))                          return 'Family & Community';
  if (d('operations|facilities'))                             return 'Operations';
  if (d('dei'))                                               return 'Programming';

  return 'Review';
}

// ── CSV parser (handles quoted fields with embedded commas) ───────────────────
function parseRow(line) {
  const out = [];
  let cur = '', inQ = false;
  for (const ch of line) {
    if (ch === '"')              { inQ = !inQ; }
    else if (ch === ',' && !inQ) { out.push(cur); cur = ''; }
    else                         { cur += ch; }
  }
  out.push(cur);
  return out;
}

function parseCSV(text) {
  const lines = text.replace(/\r/g, '').trim().split('\n');
  const headers = parseRow(lines[0]);
  return lines.slice(1).filter(l => l.trim()).map(line => {
    const vals = parseRow(line);
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (vals[i] ?? '').trim(); });
    return obj;
  });
}

// ── Main ─────────────────────────────────────────────────────────────────────
if (!fs.existsSync(CSV_PATH)) {
  console.error(`\nERROR: ${CSV_PATH} not found.\nDrop "Staff Directory Raw.csv" into csv-exports/ and re-run.\n`);
  process.exit(1);
}

// Load legacy map (email → record) — read BEFORE we overwrite
const legacyRows = fs.existsSync(LEGACY_PATH) ? JSON.parse(fs.readFileSync(LEGACY_PATH, 'utf8')) : [];
const legacyMap  = {};
for (const r of legacyRows) {
  const email = (r.email || '').toLowerCase().trim();
  if (email && !legacyMap[email]) legacyMap[email] = r;
}

// ── Process roster ────────────────────────────────────────────────────────────
const rosterRows  = parseCSV(fs.readFileSync(CSV_PATH, 'utf8'));
const output      = [];
const rosterSeen  = new Set();

const stats = {
  rosterTotal:       0,
  rosterActive:      0,
  rosterTerminated:  0,
  overlapWon:        0,
  legacyPreserved:   0,
  reviewBuckets:     0,
  unmappedLocations: new Map(), // location string → count
};

for (const r of rosterRows) {
  const email = (r['Email'] || '').toLowerCase().trim();
  if (!email) continue;

  const isContingent = r['Worker Type'] === 'Contingent Worker';
  const isContractorEmail = /_(independentcontractor|indepcontractor)@/.test(email);
  const isContractor = isContingent || isContractorEmail;

  const termDate = (r['Termination Date'] || '').trim();
  const is_active = termDate === '';

  const preferredFirst = (r['Preferred First Name'] || r['First Name'] || '').trim();
  const lastName       = (r['Last Name'] || '').trim();
  const full_name      = lastName && preferredFirst ? `${lastName}, ${preferredFirst}` : (lastName || preferredFirst);

  let location_type, school, schoolregion, bucket;

  if (isContractor) {
    location_type = 'Contractor';
    school        = '';
    schoolregion  = '';
    bucket        = 'Contractor';
  } else {
    const loc = classifyWorkLocation(r['Work Location']);
    location_type = loc.location_type;
    school        = loc.school;
    schoolregion  = loc.schoolregion;

    if (loc._unmapped) {
      stats.unmappedLocations.set(loc._unmapped, (stats.unmappedLocations.get(loc._unmapped) || 0) + 1);
    }

    bucket = classifyBucket(r['Job Title'], r['Department'], r['Job Level Group']);
  }

  if (bucket === 'Review') stats.reviewBuckets++;
  if (email in legacyMap)  stats.overlapWon++;
  if (is_active) stats.rosterActive++; else stats.rosterTerminated++;
  stats.rosterTotal++;
  rosterSeen.add(email);

  output.push({
    email,
    full_name,
    jobtitle:      r['Job Title'] || '',
    location_type,
    bucket,
    schoolregion,
    school,
    is_active,
    source: 'workday_roster',
  });
}

// ── Preserve legacy-only records (not in current roster) ─────────────────────
// These keep historical Tableau usage enrichment working.
// is_active: false means "not found in current Workday roster" — not a verified termination.
for (const [email, r] of Object.entries(legacyMap)) {
  if (!rosterSeen.has(email)) {
    stats.legacyPreserved++;
    output.push({
      email,
      full_name:     r.full_name     || '',
      jobtitle:      r.jobtitle      || '',
      location_type: r.location_type || 'Undecided',
      bucket:        r.bucket        || 'Review',
      schoolregion:  r.schoolregion  || '',
      school:        r.school        || '',
      is_active:     false,
      source:        'legacy_job_titles',
    });
  }
}

fs.writeFileSync(OUT_PATH, JSON.stringify(output, null, 2));

// ── Stats report ─────────────────────────────────────────────────────────────
const totalActive   = stats.rosterActive;
const totalInactive = stats.rosterTerminated + stats.legacyPreserved;

console.log('\n── Build Stats ──────────────────────────────────────────────────────');
console.log(`  Workday roster records written:      ${stats.rosterTotal}`);
console.log(`    ↳ Active (no termination date):    ${stats.rosterActive}`);
console.log(`    ↳ Terminated (has term. date):     ${stats.rosterTerminated}`);
console.log(`    ↳ Overlapped legacy (roster won):  ${stats.overlapWon}`);
console.log(`  Legacy records preserved:            ${stats.legacyPreserved}`);
console.log(`  Total output records:                ${output.length}`);
console.log(`  Active / Inactive:                   ${totalActive} / ${totalInactive}`);
console.log(`  Bucket = "Review" (unclassified):    ${stats.reviewBuckets}`);

if (stats.unmappedLocations.size > 0) {
  console.log('\n  Unmapped Work Locations:');
  for (const [loc, n] of [...stats.unmappedLocations.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${n}x  "${loc}"`);
  }
} else {
  console.log('  Unmapped Work Locations:             none');
}

console.log(`\n  Output → data/job_titles.json  (${output.length} total records)`);
console.log('────────────────────────────────────────────────────────────────────\n');
