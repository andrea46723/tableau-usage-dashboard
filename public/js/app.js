/* ── Config ───────────────────────────────────────────────────────────────── */
const API = '';  // same origin; change to 'http://localhost:3000' for local dev with separate frontend

/* ── State ────────────────────────────────────────────────────────────────── */
let charts = {};
let currentView = 'overview';
let activeEventName = null;
let userSort = 'views';
let userSortDir = 'desc';
let usersAll = [];
let wbSort = 'views';
let wbSortDir = 'desc';
let dataFiles = { item_usage: false, workbooks_by_role: false, items_by_role: false, items_by_location: false };
let staffAll = [];
let staffSort = 'name';
let staffSortDir = 'asc';

async function checkDataFiles() {
  try { dataFiles = await fetchJson('/api/data-files'); } catch {}
}

/* ── Bucket lists by location (for cascading dropdown) ───────────────────── */
const BUCKETS_BY_LOCATION = {
  'NeST':         ['Analytics','Assessments','Communications / Marketing','Development','Executive','Family & Community','Finance','HR / Talent','Legal & Compliance','Operations','Programming','SIS','Tech'],
  'School-Based': ['Assistant Teacher','Culture','Education Specialist','Enrichment Center Coordinator','Food Service','ISE/SPED Paraprofessional','Office Manager','Principal','Review','Rising / Resident Principal','Rocket Booster','School Nurse','Student Services / ISE','Teacher','Tutor / Interventionist','Wellness / Counselor','Wellness / MTSS'],
  'Contractor':   ['Contractor','Finance','HR / Talent','Student Services / ISE'],
  'Undecided':    ['Assistant Principal','Assistant Teacher','Business Operations Manager','Communications / Marketing','Development','Education Specialist','Enrichment Center Coordinator','Family & Community','Office Manager','Operations','Operations Specialist','Review','School Nurse','Student Services / ISE','Wellness / MTSS'],
};

function buildBucketCheckboxes(container, buckets, checkedFn = () => true) {
  container.innerHTML = '';
  if (!buckets.length) { container.style.display = 'none'; return; }
  container.style.display = 'flex';

  const ctrl = document.createElement('div');
  ctrl.className = 'bucket-select-ctrl';
  const allLink = document.createElement('span');
  allLink.className = 'bucket-ctrl-link';
  allLink.textContent = 'All';
  allLink.addEventListener('click', () => container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true));
  const noneLink = document.createElement('span');
  noneLink.className = 'bucket-ctrl-link';
  noneLink.textContent = 'None';
  noneLink.addEventListener('click', () => container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false));
  ctrl.appendChild(allLink);
  ctrl.appendChild(document.createTextNode(' · '));
  ctrl.appendChild(noneLink);
  container.appendChild(ctrl);

  buckets.forEach(b => {
    const lbl = document.createElement('label');
    lbl.className = 'bucket-checkbox-item';
    lbl.innerHTML = `<input type="checkbox" value="${b}"${checkedFn(b) ? ' checked' : ''}><span>${b}</span>`;
    container.appendChild(lbl);
  });
}

function updateBucketDropdown() {
  const loc = document.getElementById('locationFilter').value;
  const container = document.getElementById('bucketFilter');
  if (!loc) { container.innerHTML = ''; container.style.display = 'none'; return; }
  buildBucketCheckboxes(container, BUCKETS_BY_LOCATION[loc] || []);
}

/* ── School picker ────────────────────────────────────────────────────────── */
const SCHOOLS_BY_REGION = {
  'TN':   ['RDCP','RUA','RNNE'],
  'SJ&P': ['RSK','RRS','RSA','RMS','ROMO','RLS','RSSP','RDP','RBM','RFZ','RRWC'],
  'EB':   ['RFA','RDL'],
  'DC':   ['RISE','RLP','RIC'],
  'WI':   ['RSCP','RST','RTP'],
};

const SCHOOL_NAMES = {
  'RDCP': 'Rocketship Dream',
  'RUA':  'Rocketship United Academy',
  'RNNE': 'Rocketship Nashville Northeast Elementary',
  'RSK':  'Rocketship Spark Academy',
  'RRS':  'Rocketship Rising Stars Academy',
  'RSA':  'Rocketship Alma Academy',
  'RMS':  'Rocketship Mateo Sheedy Elementary',
  'ROMO': 'Rocketship Mosaic Elementary',
  'RLS':  'Rocketship Los Suenos Academy',
  'RSSP': 'Rocketship Si Se Puede',
  'RDP':  'Rocketship Discovery Prep',
  'RBM':  'Rocketship Brilliant Minds',
  'RFZ':  'Rocketship Fuerza Community Prep',
  'RRWC': 'Rocketship Redwood City Prep',
  'RFA':  'Rocketship Futuro Academy',
  'RDL':  'Rocketship Delta Prep',
  'RISE': 'Rocketship Rise Academy',
  'RLP':  'Rocketship Legacy Prep',
  'RIC':  'Rocketship Infinity Community Prep',
  'RSCP': 'Rocketship Southside Community Prep',
  'RST':  'Rocketship Stellar Elementary',
  'RTP':  'Rocketship Transformation Prep',
};

function updateSchoolPicker() {
  const loc = document.getElementById('locationFilter').value;
  const group = document.getElementById('schoolFilterGroup');
  group.style.display = loc === 'School-Based' ? '' : 'none';
  if (loc !== 'School-Based') return;

  const container = document.getElementById('schoolFilter');
  container.innerHTML = '';

  const ctrl = document.createElement('div');
  ctrl.className = 'bucket-select-ctrl';
  const allLink = document.createElement('span');
  allLink.className = 'bucket-ctrl-link';
  allLink.textContent = 'All';
  allLink.addEventListener('click', () => {
    container.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = true; cb.indeterminate = false; });
  });
  const noneLink = document.createElement('span');
  noneLink.className = 'bucket-ctrl-link';
  noneLink.textContent = 'None';
  noneLink.addEventListener('click', () => {
    container.querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = false; cb.indeterminate = false; });
  });
  ctrl.appendChild(allLink);
  ctrl.appendChild(document.createTextNode(' · '));
  ctrl.appendChild(noneLink);
  container.appendChild(ctrl);

  for (const [region, abbrevs] of Object.entries(SCHOOLS_BY_REGION)) {
    const regionRow = document.createElement('div');
    regionRow.className = 'school-region-header';

    const regionCheck = document.createElement('input');
    regionCheck.type = 'checkbox';
    regionCheck.className = 'region-check';
    regionCheck.dataset.region = region;
    regionCheck.checked = true;
    const regionLabel = document.createElement('span');
    regionLabel.textContent = region;
    regionRow.appendChild(regionCheck);
    regionRow.appendChild(regionLabel);
    container.appendChild(regionRow);

    regionRow.addEventListener('click', () => {
      const schoolCbs = abbrevs.map(a => container.querySelector(`.school-check[value="${a}"]`));
      const allChecked = schoolCbs.every(cb => cb && cb.checked);
      const newState = !allChecked;
      regionCheck.checked = newState;
      regionCheck.indeterminate = false;
      schoolCbs.forEach(cb => { if (cb) cb.checked = newState; });
    });

    for (const abbrev of abbrevs) {
      const schoolRow = document.createElement('label');
      schoolRow.className = 'school-row';

      const schoolCheck = document.createElement('input');
      schoolCheck.type = 'checkbox';
      schoolCheck.className = 'school-check';
      schoolCheck.value = abbrev;
      schoolCheck.checked = true;
      schoolCheck.addEventListener('change', updateRegionStates);

      const schoolLabel = document.createElement('span');
      schoolLabel.textContent = `${abbrev} — ${SCHOOL_NAMES[abbrev]}`;
      schoolRow.appendChild(schoolCheck);
      schoolRow.appendChild(schoolLabel);
      container.appendChild(schoolRow);
    }
  }
}

function updateRegionStates() {
  for (const [region, abbrevs] of Object.entries(SCHOOLS_BY_REGION)) {
    const regionCheck = document.querySelector(`.region-check[data-region="${region}"]`);
    if (!regionCheck) continue;
    const total = abbrevs.length;
    const checked = abbrevs.filter(a => {
      const cb = document.querySelector(`.school-check[value="${a}"]`);
      return cb && cb.checked;
    }).length;
    regionCheck.checked = checked === total;
    regionCheck.indeterminate = checked > 0 && checked < total;
  }
}

function getSelectedSchools() {
  if (document.getElementById('locationFilter').value !== 'School-Based') return '';
  const allAbbrevs = Object.values(SCHOOLS_BY_REGION).flat();
  const checked = Array.from(document.querySelectorAll('#schoolFilter .school-check:checked')).map(cb => cb.value);
  return checked.length === allAbbrevs.length ? '' : checked.join(',');
}

async function rebuildBucketCheckboxes() {
  const prevInputs = Array.from(document.querySelectorAll('#bucketFilter input'));
  const allWereChecked = prevInputs.length === 0 || prevInputs.every(i => i.checked);
  const prevChecked = new Set(prevInputs.filter(i => i.checked).map(i => i.value));

  const schoolParam = getSelectedSchools();
  const qs = 'location_type=School-Based' + (schoolParam ? '&school=' + encodeURIComponent(schoolParam) : '');

  try {
    const { buckets } = await fetchJson('/api/filter-options?' + qs);
    buildBucketCheckboxes(
      document.getElementById('bucketFilter'),
      buckets,
      b => allWereChecked || prevChecked.has(b)
    );
  } catch (e) {
    console.error('Failed to load filter options', e);
  }
}

/* ── Colors ───────────────────────────────────────────────────────────────── */
const EVENT_COLORS = {
  'Login':                 '#523096',  // rps-purple
  'Access View':           '#01C5C3',  // rps-teal
  'Redeem Refresh Token':  '#F87D06',  // rps-orange
};

function eventColor(name) {
  const base = EVENT_COLORS[name] || '#888';
  if (!activeEventName || activeEventName === name) return base;
  return base + '44';
}

/* ── Helpers ──────────────────────────────────────────────────────────────── */
function params(overrides = {}) {
  const p = {
    days:          document.getElementById('daysFilter').value,
    role:          document.getElementById('roleFilter').value,
    sort:          document.getElementById('sortFilter').value,
    staff_status:  document.getElementById('staffStatusFilter').value,
    location_type: document.getElementById('locationFilter').value,
    bucket:        Array.from(document.querySelectorAll('#bucketFilter input:checked')).map(i => i.value).join(','),
    school:        getSelectedSchools(),
  };
  if (activeEventName) p.event_name = activeEventName;
  return new URLSearchParams(Object.assign(p, overrides)).toString();
}

async function fetchJson(url) {
  const res = await fetch(API + url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

function displayName(r) {
  if (!r.full_name) return r.user.replace('@rsed.org', '');
  const parts = r.full_name.split(',');
  return parts.length === 2 ? `${parts[1].trim()} ${parts[0].trim()}` : r.full_name;
}

function fmt(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString();
}

function fmtDate(d) {
  if (!d) return '—';
  const s = typeof d === 'object' && d.value ? d.value : String(d);
  return s.slice(0, 10);
}

function signal(views, users, maxViews) {
  const pct = maxViews > 0 ? views / maxViews : 0;
  if (pct >= 0.10 || users >= 20) return '<span class="badge badge-keep">Keep</span>';
  if (pct >= 0.02 || users >= 5)  return '<span class="badge badge-monitor">Monitor</span>';
  return '<span class="badge badge-review">Review</span>';
}

function roleBadge(role) {
  const isAdmin = role && (role.includes('Administrator') || role === 'Creator');
  return `<span class="badge ${isAdmin ? 'badge-role-admin' : 'badge-role-viewer'}">${isAdmin ? 'admin' : 'viewer'}</span>`;
}

function activeBadge(isActive) {
  if (isActive === true)  return '<span class="badge badge-active">Active</span>';
  if (isActive === false) return '<span class="badge badge-inactive">Inactive</span>';
  return '<span class="badge">Unknown</span>';
}

function sourceBadge(source) {
  if (source === 'workday_roster')    return '<span class="badge badge-source-roster">Workday</span>';
  if (source === 'legacy_job_titles') return '<span class="badge badge-source-legacy">Legacy</span>';
  return `<span class="badge">${source || '—'}</span>`;
}

function setStatus(state, label) {
  const dot = document.getElementById('statusDot');
  dot.className = 'status-dot ' + (state === 'ok' ? 'ok' : state === 'err' ? 'err' : '');
  document.getElementById('statusLabel').textContent = label;
}

function destroyChart(id) {
  if (charts[id]) { charts[id].destroy(); delete charts[id]; }
}

function showError(msg) {
  const existing = document.querySelector('.error-banner');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.className = 'error-banner';
  el.textContent = '⚠ ' + msg;
  document.querySelector('.main').insertBefore(el, document.querySelector('.view.active'));
}

function updateActiveFilter() {
  const el = document.getElementById('activeFilterNote');
  if (!el) return;
  const wbQ = (document.getElementById('pivotWbFilter').value || '').trim();
  const parts = [];
  if (activeEventName) parts.push(`event: ${activeEventName}`);
  if (wbQ) parts.push(`workbook: "${wbQ}"`);
  el.textContent = parts.length ? `Filtering by: ${parts.join(' · ')} — click the bar or Reset all to clear` : '';
}

function updateStaffStatusNote() {
  const el = document.getElementById('staffStatusNote');
  if (!el) return;
  const val = document.getElementById('staffStatusFilter').value;
  if (val === 'inactive')    el.textContent = 'Includes legacy-only users not in current roster.';
  else if (val === 'all')    el.textContent = 'Includes active, terminated, and legacy users.';
  else                       el.textContent = 'Tableau users not in the staff directory are excluded.';
}

function wbFilterNote() {
  return (document.getElementById('pivotWbFilter').value || '').trim();
}

/* ── Staff / Verify ───────────────────────────────────────────────────────── */
async function loadStaff() {
  setStatus('loading', 'Loading…');
  try {
    const status = document.getElementById('staffStatusFilter').value;
    staffAll = await fetchJson(`/api/staff?staff_status=${encodeURIComponent(status)}`);
    renderStaff(document.getElementById('staffSearch').value);
    setStatus('ok', `${staffAll.length} staff`);
  } catch (err) {
    setStatus('err', 'Error');
    showError(err.message);
  }
}

function renderStaff(query) {
  const q = (query || '').toLowerCase().trim();
  let rows = q
    ? staffAll.filter(r =>
        [r.full_name, r.email, r.jobtitle, r.location_type, r.bucket, r.school, r.schoolregion, String(r.is_active ?? ''), r.source]
          .some(v => v && String(v).toLowerCase().includes(q))
      )
    : staffAll;

  const staffStrVal = (r, key) => {
    if (key === 'name')     return (r.full_name || r.email || '').toLowerCase();
    if (key === 'email')    return (r.email || '').toLowerCase();
    if (key === 'location') return (r.location_type || '').toLowerCase();
    if (key === 'bucket')   return (r.bucket || '').toLowerCase();
    if (key === 'school')   return (r.school || '').toLowerCase();
    if (key === 'jobtitle') return (r.jobtitle || '').toLowerCase();
    if (key === 'status')   return String(r.is_active ?? '');
    if (key === 'source')   return (r.source || '').toLowerCase();
    return '';
  };
  rows = [...rows].sort((a, b) => {
    const cmp = staffStrVal(a, staffSort).localeCompare(staffStrVal(b, staffSort));
    return staffSortDir === 'asc' ? cmp : -cmp;
  });

  const formatName = r => {
    if (!r.full_name) return r.email.replace('@rsed.org', '');
    const parts = r.full_name.split(',');
    return parts.length === 2 ? `${parts[1].trim()} ${parts[0].trim()}` : r.full_name;
  };

  document.getElementById('staffBody').innerHTML = rows.length
    ? rows.map((r, i) => `
      <tr>
        <td class="muted">${i + 1}</td>
        <td style="font-weight:500">${formatName(r)}</td>
        <td class="muted">${r.email || '—'}</td>
        <td class="muted">${r.location_type || '—'}</td>
        <td class="muted">${r.bucket || '—'}</td>
        <td class="muted">${r.school || '—'}</td>
        <td class="muted">${r.jobtitle || '—'}</td>
        <td>${activeBadge(r.is_active)}</td>
        <td>${sourceBadge(r.source)}</td>
      </tr>`).join('')
    : '<tr><td colspan="9" style="text-align:center;padding:24px;color:#a0a09c;">No matches found</td></tr>';

  document.querySelectorAll('#staffTable th[data-sort]').forEach(th => {
    const active = th.dataset.sort === staffSort;
    th.classList.toggle('sort-active', active);
    th.classList.toggle('sort-asc', active && staffSortDir === 'asc');
  });
}

/* ── Navigation ───────────────────────────────────────────────────────────── */
document.querySelectorAll('.nav-item').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    const view = a.dataset.view;
    document.querySelectorAll('.nav-item').forEach(x => x.classList.remove('active'));
    a.classList.add('active');
    document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
    document.getElementById('view-' + view).classList.add('active');
    currentView = view;
    loadView(view);
  });
});

document.getElementById('applyBtn').addEventListener('click', async () => {
  if (document.getElementById('locationFilter').value === 'School-Based') {
    await rebuildBucketCheckboxes();
  }
  loadView(currentView);
});

document.getElementById('resetBtn').addEventListener('click', () => {
  activeEventName = null;
  userSort = 'views';
  userSortDir = 'desc';
  staffSort = 'name';
  staffSortDir = 'asc';
  wbSort = 'views';
  wbSortDir = 'desc';
  document.getElementById('daysFilter').value = '365';
  document.getElementById('roleFilter').value = '';
  document.getElementById('staffStatusFilter').value = 'active';
  document.getElementById('sortFilter').value = 'views';
  document.getElementById('pivotWbFilter').value = '';
  document.getElementById('locationFilter').value = '';
  updateBucketDropdown();
  updateSchoolPicker();
  updateActiveFilter();
  updateStaffStatusNote();
  loadView(currentView);
});

/* Users table sort */
document.getElementById('usersTable').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const col = th.dataset.sort;
  if (col === userSort) {
    userSortDir = userSortDir === 'desc' ? 'asc' : 'desc';
  } else {
    userSort = col;
    userSortDir = col === 'name' || col === 'location' || col === 'bucket' || col === 'role' ? 'asc' : 'desc';
  }
  if (usersAll.length) renderUsers();
  else loadUsers();
});

/* Staff / Verify table sort */
document.getElementById('staffTable').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const col = th.dataset.sort;
  if (col === staffSort) {
    staffSortDir = staffSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    staffSort = col;
    staffSortDir = 'asc';
  }
  renderStaff(document.getElementById('staffSearch').value);
});

/* ── Load dispatcher ──────────────────────────────────────────────────────── */
function loadView(view) {
  const existing = document.querySelector('.error-banner');
  if (existing) existing.remove();
  if (view === 'overview')       loadOverview();
  else if (view === 'workbooks') loadWorkbooks();
  else if (view === 'pivot')     loadPivot();
  else if (view === 'users')     loadUsers();
  else if (view === 'verify')    loadStaff();
}

/* ── Pivot workbook filter (client-side) ──────────────────────────────────── */
document.getElementById('pivotWbFilter').addEventListener('input', () => {
  if (currentView === 'pivot') loadPivot();
});

/* ── Overview ─────────────────────────────────────────────────────────────── */
async function loadOverview() {
  setStatus('loading', 'Loading…');

  try {
    const [summary, activity, users, roles] = await Promise.all([
      fetchJson(`/api/summary?${params()}`),
      fetchJson(`/api/activity?${params()}`),
      fetchJson(`/api/users?${params({ sort: 'views', limit: 10 })}`),
      fetchJson(`/api/roles?${params()}`),
    ]);

    renderMetrics(summary);
    renderTimeChart(activity);
    renderEventChart(summary);
    renderRoleChart(roles);
    renderUserListOverview(users);
    updateActiveFilter();
    setStatus('ok', 'Live data');
  } catch (err) {
    setStatus('err', 'Error loading data');
    showError(err.message);
  }
}

function renderMetrics(s) {
  document.getElementById('metrics').innerHTML = `
    <div class="metric">
      <div class="metric-label">Total events</div>
      <div class="metric-value">${fmt(s.total_events)}</div>
      <div class="metric-sub">in selected range</div>
    </div>
    <div class="metric">
      <div class="metric-label">Unique users</div>
      <div class="metric-value">${fmt(s.unique_users)}</div>
      <div class="metric-sub">distinct accounts</div>
    </div>
    <div class="metric">
      <div class="metric-label">Workbook views</div>
      <div class="metric-value">${fmt(s.workbook_views)}</div>
      <div class="metric-sub">Access View events</div>
    </div>
    <div class="metric">
      <div class="metric-label">Logins</div>
      <div class="metric-value">${fmt(s.logins)}</div>
      <div class="metric-sub">site-level auth</div>
    </div>
  `;
}

function renderTimeChart(rows) {
  const monthMap = {};
  rows.forEach(r => {
    if (!monthMap[r.month]) monthMap[r.month] = { Login: 0, 'Access View': 0, 'Redeem Refresh Token': 0 };
    monthMap[r.month][r.event_name] = Number(r.count);
  });
  const months = Object.keys(monthMap).sort();
  const labels = months.map(m => {
    const [y, mo] = m.split('-');
    return new Date(y, mo - 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  });

  destroyChart('time');
  document.getElementById('timeLegend').innerHTML = `
    <div class="legend-item"><div class="legend-dot" style="background:${eventColor('Login')}"></div>Logins</div>
    <div class="legend-item"><div class="legend-dot" style="background:${eventColor('Access View')}"></div>Views</div>
    <div class="legend-item"><div class="legend-dot" style="background:${eventColor('Redeem Refresh Token')}"></div>Tokens</div>
  `;

  charts.time = new Chart(document.getElementById('timeChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Login', data: months.map(m => monthMap[m].Login), backgroundColor: eventColor('Login'), borderRadius: 3 },
        { label: 'Access View', data: months.map(m => monthMap[m]['Access View']), backgroundColor: eventColor('Access View'), borderRadius: 3 },
        { label: 'Redeem Refresh Token', data: months.map(m => monthMap[m]['Redeem Refresh Token']), backgroundColor: eventColor('Redeem Refresh Token'), borderRadius: 3 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { stacked: true, ticks: { font: { size: 11 }, maxRotation: 45 } },
        y: { stacked: true, ticks: { font: { size: 11 } } }
      },
      onClick: (evt, elements) => {
        if (!elements.length) return;
        const label = charts.time.data.datasets[elements[0].datasetIndex].label;
        activeEventName = activeEventName === label ? null : label;
        updateActiveFilter();
        loadOverview();
      }
    }
  });
}

function renderEventChart(s) {
  const logins = Number(s.logins);
  const views = Number(s.workbook_views);
  const tokens = Number(s.tokens);

  document.getElementById('eventPills').innerHTML = `
    <div class="event-pill"><div class="event-pill-num">${fmt(logins)}</div><div class="event-pill-lbl">Logins</div></div>
    <div class="event-pill"><div class="event-pill-num">${fmt(views)}</div><div class="event-pill-lbl">Views</div></div>
    <div class="event-pill"><div class="event-pill-num">${fmt(tokens)}</div><div class="event-pill-lbl">Tokens</div></div>
  `;

  destroyChart('event');
  charts.event = new Chart(document.getElementById('eventChart'), {
    type: 'bar',
    data: {
      labels: [''],
      datasets: [
        { label: 'Logins',  data: [logins], backgroundColor: '#523096', borderWidth: 0 },
        { label: 'Views',   data: [views],  backgroundColor: '#01C5C3', borderWidth: 0 },
        { label: 'Tokens',  data: [tokens], backgroundColor: '#F87D06', borderWidth: 0 }
      ]
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { stacked: true, display: false },
        y: { stacked: true, display: false }
      },
      plugins: { legend: { display: false }, tooltip: {
        callbacks: { label: ctx => ` ${ctx.dataset.label}: ${fmt(ctx.raw)}` }
      }}
    }
  });
}

function renderRoleChart(rows) {
  destroyChart('role');
  const selectedRole = document.getElementById('roleFilter').value;
  const labels = rows.map(r => r.role || 'Unknown');
  const counts = rows.map(r => Number(r.unique_users));
  const colors = rows.map(r =>
    !selectedRole || r.role === selectedRole ? '#523096' : '#52309644'
  );
  const wrapH = Math.max(180, labels.length * 42 + 40);
  document.getElementById('roleChart').parentElement.style.height = wrapH + 'px';

  charts.role = new Chart(document.getElementById('roleChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: 'Unique users', data: counts, backgroundColor: colors, borderRadius: 4 }]
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { font: { size: 11 } } },
        y: { ticks: { font: { size: 11 } } }
      }
    }
  });
}

function renderUserListOverview(rows) {
  document.getElementById('userListOverview').innerHTML = rows.map(r => `
    <div class="user-row">
      <span class="user-name">
        ${displayName(r)}
        ${roleBadge(r.role)}
      </span>
      <span class="user-count">${fmt(r.views)}</span>
    </div>
  `).join('');
}

/* ── Workbooks ────────────────────────────────────────────────────────────── */
async function loadWorkbooks() {
  setStatus('loading', 'Loading…');

  // Sync sidebar sort dropdown to wbSort (only for options it knows about)
  if (wbSort === 'views' || wbSort === 'users') {
    document.getElementById('sortFilter').value = wbSort;
  }

  // Update sort indicators on column headers
  document.querySelectorAll('#wbTable th[data-sort]').forEach(th => {
    const active = th.dataset.sort === wbSort;
    th.classList.toggle('sort-active', active);
    th.classList.toggle('sort-asc', active && wbSortDir === 'asc');
  });

  const wbNote = document.getElementById('wbFilterNote');
  if (dataFiles.item_usage) {
    wbNote.textContent = '';
  } else {
    const ssVal   = document.getElementById('staffStatusFilter').value;
    const roleVal = document.getElementById('roleFilter').value;
    const locVal  = document.getElementById('locationFilter').value;
    const warnings = [
      ssVal !== 'all'                               && 'Staff Status',
      roleVal && !dataFiles.items_by_role           && 'Role',
      locVal  && !dataFiles.items_by_location       && 'Location',
    ].filter(Boolean);
    wbNote.textContent = warnings.length
      ? `⚠ ${warnings.join(', ')} filter${warnings.length > 1 ? 's' : ''} not applied (run item_usage query)`
      : '';
  }

  try {
    let rows = await fetchJson(`/api/items?${params({ sort: wbSort, dir: wbSortDir })}`);
    const wbQ = wbFilterNote();
    if (wbQ) rows = rows.filter(r => (r.workbook_name || '').toLowerCase().includes(wbQ.toLowerCase()));
    const maxViews = rows.reduce((max, r) => Math.max(max, Number(r.views)), 1);

    document.getElementById('wbBody').innerHTML = rows.map((r, i) => {
      const views = Number(r.views);
      const users = Number(r.unique_users);
      const pct = Math.round(views / maxViews * 100);
      return `
        <tr>
          <td class="muted">${i + 1}</td>
          <td style="font-weight:500">${r.workbook_name}</td>
          <td class="muted">${r.item_name || '—'}</td>
          <td class="num">${fmt(views)}</td>
          <td class="num">${fmt(users)}</td>
          <td class="muted">${fmtDate(r.last_seen)}</td>
          <td>${signal(views, users, maxViews)}</td>
          <td style="min-width:100px">
            <div class="bar-cell">
              <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
              <span class="muted">${pct}%</span>
            </div>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="8" style="text-align:center;padding:24px;color:#a0a09c;">No data found for this filter</td></tr>';

    setStatus('ok', `${rows.length} items`);
  } catch (err) {
    setStatus('err', 'Error');
    showError(err.message);
  }
}

/* ── Users ────────────────────────────────────────────────────────────────── */
async function loadUsers() {
  setStatus('loading', 'Loading…');
  const note = document.getElementById('usersFilterNote');
  if (note) note.textContent = wbFilterNote() ? `⚠ Workbook filter not applied here` : '';
  try {
    usersAll = await fetchJson(`/api/users?${params({ limit: 200 })}`);
    renderUsers();
    setStatus('ok', `${usersAll.length} users`);
  } catch (err) {
    setStatus('err', 'Error');
    showError(err.message);
  }
}

function renderUsers() {
  const strVal = (r, key) => {
    if (key === 'name')     return displayName(r).toLowerCase();
    if (key === 'location') return (r.location_type || '').toLowerCase();
    if (key === 'bucket')   return (r.bucket || '').toLowerCase();
    if (key === 'role')     return (r.role || '').toLowerCase();
    if (key === 'last')     return r.last_active || r.last_month || '';
    return null;
  };
  const numKey = { views: 'views', logins: 'logins', tokens: 'tokens', events: 'total_events' }[userSort];

  const sorted = [...usersAll].sort((a, b) => {
    const sv = strVal(a, userSort);
    if (sv !== null) {
      const cmp = sv.localeCompare(strVal(b, userSort));
      return userSortDir === 'asc' ? cmp : -cmp;
    }
    const cmp = Number(a[numKey] ?? 0) - Number(b[numKey] ?? 0);
    return userSortDir === 'asc' ? cmp : -cmp;
  });

  document.getElementById('usersBody').innerHTML = sorted.map((r, i) => `
    <tr>
      <td class="muted">${i + 1}</td>
      <td style="font-weight:500">${displayName(r)}</td>
      <td class="muted">${r.location_type || '—'}</td>
      <td class="muted">${r.bucket || '—'}</td>
      <td>${roleBadge(r.role)} <span class="muted" style="font-size:11px">${r.role || '—'}</span></td>
      <td class="num">${fmt(r.views)}</td>
      <td class="num">${fmt(r.logins)}</td>
      <td class="num">${fmt(r.tokens)}</td>
      <td class="num">${fmt(r.total_events)}</td>
      <td class="muted">${fmtDate(r.last_active || r.last_month)}</td>
    </tr>
  `).join('');

  document.querySelectorAll('#usersTable th[data-sort]').forEach(th => {
    const active = th.dataset.sort === userSort;
    th.classList.toggle('sort-active', active);
    th.classList.toggle('sort-asc', active && userSortDir === 'asc');
  });
}

/* ── Pivot ────────────────────────────────────────────────────────────────── */
async function loadPivot() {
  setStatus('loading', 'Loading…');
  const pivotNoteEl = document.getElementById('pivotNote');
  if (dataFiles.item_usage) {
    pivotNoteEl.textContent = '';
  } else {
    const roleVal = document.getElementById('roleFilter').value;
    const ssVal   = document.getElementById('staffStatusFilter').value;
    const warnings = [
      roleVal           && 'Role',
      ssVal !== 'all'   && 'Staff Status',
    ].filter(Boolean);
    pivotNoteEl.textContent = warnings.length
      ? `⚠ ${warnings.join(', ')} filter${warnings.length > 1 ? 's' : ''} not applied here`
      : '';
  }

  try {
    const data = await fetchJson(`/api/pivot?${params()}`);

    if (data.missing) {
      document.getElementById('pivotHead').innerHTML = '';
      document.getElementById('pivotBody').innerHTML =
        `<tr><td colspan="3" style="padding:32px;text-align:center;color:var(--text-tertiary)">Run Query 10 (items_by_location) in BigQuery first.</td></tr>`;
      setStatus('err', 'Data missing');
      return;
    }

    let { columns, rows } = data;

    // Apply client-side workbook filter
    const wbQ = (document.getElementById('pivotWbFilter').value || '').toLowerCase().trim();
    if (wbQ) rows = rows.filter(r => (r.workbook_name || '').toLowerCase().includes(wbQ));

    if (!columns.length) {
      document.getElementById('pivotHead').innerHTML = '';
      document.getElementById('pivotBody').innerHTML =
        `<tr><td colspan="3" style="padding:32px;text-align:center;color:var(--text-tertiary)">No data for current filters.</td></tr>`;
      document.getElementById('pivotFoot').innerHTML = '';
      setStatus('ok', '0 rows');
      return;
    }

    // Group columns by location_type (preserving sorted order)
    const locGroups = {};
    const locOrder = [];
    columns.forEach(col => {
      if (!locGroups[col.location_type]) { locGroups[col.location_type] = []; locOrder.push(col.location_type); }
      locGroups[col.location_type].push(col.key);
    });

    // Header row 1 — location spans + fixed cols
    let h1 = '<tr>';
    h1 += '<th class="pivot-th-wb" rowspan="2">Workbook</th>';
    h1 += '<th class="pivot-th-item" rowspan="2">Item / View</th>';
    for (const loc of locOrder) {
      h1 += `<th class="pivot-loc-hd" colspan="${locGroups[loc].length}">${loc}</th>`;
    }
    h1 += '<th class="pivot-total-hd" rowspan="2">Total</th></tr>';

    // Header row 2 — individual bucket names
    let h2 = '<tr>';
    columns.forEach(col => {
      h2 += `<th class="pivot-bucket-hd pivot-row-2">${col.bucket}</th>`;
    });
    h2 += '</tr>';

    document.getElementById('pivotHead').innerHTML = h1 + h2;

    // Compute column totals
    const colTotals = {};
    let grandTotal = 0;
    rows.forEach(r => {
      columns.forEach(col => {
        const v = r.by_bucket[col.key] || 0;
        colTotals[col.key] = (colTotals[col.key] || 0) + v;
        grandTotal += v;
      });
    });

    // Body rows
    const emptyMsg = `<tr><td colspan="${columns.length + 3}" style="padding:32px;text-align:center;color:var(--text-tertiary)">No data.</td></tr>`;
    document.getElementById('pivotBody').innerHTML = rows.length
      ? rows.map(r => {
          const cells = columns.map(col => {
            const v = r.by_bucket[col.key] || 0;
            return `<td class="pivot-td-num${v === 0 ? ' pivot-td-zero' : ''}">${v === 0 ? '—' : fmt(v)}</td>`;
          }).join('');
          return `<tr>
            <td class="pivot-td-wb" title="${r.workbook_name}">${r.workbook_name}</td>
            <td class="pivot-td-item" title="${r.item_name}">${r.item_name || '—'}</td>
            ${cells}
            <td class="pivot-td-total">${fmt(r.total)}</td>
          </tr>`;
        }).join('')
      : emptyMsg;

    // Totals footer
    const footCells = columns.map(col => {
      const v = colTotals[col.key] || 0;
      return `<td class="pivot-td-num pivot-foot-cell">${fmt(v)}</td>`;
    }).join('');
    document.getElementById('pivotFoot').innerHTML = rows.length ? `
      <tr>
        <td class="pivot-td-wb pivot-foot-label">Total</td>
        <td class="pivot-td-item pivot-foot-cell"></td>
        ${footCells}
        <td class="pivot-td-total pivot-foot-cell">${fmt(grandTotal)}</td>
      </tr>` : '';

    setStatus('ok', `${rows.length} rows`);
  } catch (err) {
    setStatus('err', 'Error');
    showError(err.message);
  }
}

/* ── Init ─────────────────────────────────────────────────────────────────── */
// Keep wbSort in sync when in-tab sort dropdown changes
document.getElementById('sortFilter').addEventListener('change', () => {
  wbSort = document.getElementById('sortFilter').value;
  wbSortDir = 'desc';
  loadWorkbooks();
});

// Cascade: rebuild bucket + school pickers when location changes
document.getElementById('locationFilter').addEventListener('change', () => {
  updateBucketDropdown();
  updateSchoolPicker();
});

// Workbooks column sort — click same column to flip direction
document.getElementById('wbTable').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const col = th.dataset.sort;
  if (col === wbSort) {
    wbSortDir = wbSortDir === 'desc' ? 'asc' : 'desc';
  } else {
    wbSort = col;
    wbSortDir = 'desc';
  }
  loadWorkbooks();
});

document.getElementById('staffSearch').addEventListener('input', e => renderStaff(e.target.value));

document.getElementById('staffStatusFilter').addEventListener('change', updateStaffStatusNote);

updateStaffStatusNote();
checkDataFiles().then(() => loadOverview());
