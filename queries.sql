-- Tableau Usage Audit Queries
-- Table: kae-cloud-rocketship.prod_staging.stg_tableau_event_usage
-- Date filter pattern: event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
-- event_date is a DATE column. Use FORMAT_DATE, not FORMAT_TIMESTAMP.
-- Run in BigQuery Console > Save Results > CSV, drop in /csv-exports/,
-- then run: node scripts/csv-to-data.js

-- REQUIRED: events.json
-- Powers /api/summary, /api/activity, /api/users, and /api/roles in static mode.
-- Save result as events.csv and run: node scripts/csv-to-data.js
SELECT
  FORMAT_DATE('%Y-%m', event_date) AS month,
  LOWER(TRIM(actor_user_name)) AS user,
  actor_site_role AS role,
  event_name,
  COUNT(*) AS count
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 730 DAY)
  AND actor_user_name IS NOT NULL
  AND TRIM(actor_user_name) != ''
  AND event_name IN ('Login', 'Access View', 'Redeem Refresh Token')
GROUP BY month, user, role, event_name
ORDER BY month, user, role, event_name;


-- REQUIRED: items.json
-- Powers the Workbooks view base table through /api/items.
-- Save result as items.csv and run: node scripts/csv-to-data.js
SELECT
  item_name,
  workbook_name,
  item_project_name AS project,
  COUNT(*) AS views,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  MAX(event_date) AS last_seen
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_name = 'Access View'
  AND item_name IS NOT NULL AND item_name != ''
  AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
GROUP BY item_name, workbook_name, item_project_name
ORDER BY views DESC;


-- RECOMMENDED FOR DEMO: items_by_location.json
-- Enables location/school/group filtering on /api/items and powers /api/pivot.
-- Save result as items_by_location.csv and run: node scripts/csv-to-data.js
CREATE TEMP FUNCTION normalize_title(s STRING) AS (
  TRIM(REGEXP_REPLACE(LOWER(IFNULL(s, '')), r'[^a-z0-9]+', ' '))
);

WITH staff_base AS (
  SELECT DISTINCT
    LOWER(TRIM(staff.email)) AS email,
    wides.schoolregion,
    wides.SchoolName_Abbreviation AS school,
    normalize_title(staff.jobtitle) AS normalized_jobtitle
  FROM `kae-cloud-rocketship.pr_schoolzilla.DW_dimStaff` staff
  LEFT JOIN `kae-cloud-rocketship.pr_schoolzilla.DW_wideStaffSection` wides
    ON LOWER(TRIM(staff.email)) = LOWER(TRIM(wides.Email))
  WHERE staff.email IS NOT NULL AND TRIM(staff.email) != ''
),

classified AS (
  SELECT
    email, schoolregion, school,
    CASE
      WHEN REGEXP_CONTAINS(email, r'_(independentcontractor|indepcontractor)@') THEN 'Contractor'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(ceo|chief|chief financial officer|chief communications officer|chief academic officer|chief people officer|chief legal officer|chief of staff|executive director|executive assistant to the ceo)\b') THEN 'NeST'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(sis|student information|powerschool|data|analytics|assessment|assessments|it|technology|tech|talent|recruit|recruitment|hr|human resources|people|benefits|legal|compliance|governance|title ix|civil rights|finance|payroll|accounting|controller|accounts payable|revenue|grants|achievement|program|stem|humanities|language and literacy|personalized learning|curriculum|instruction|school communities|external affairs|family recruitment|care corps|los dichos|communications|marketing|development|operations|facilities|maintenance|extended learning)\b') THEN 'NeST'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(teacher|principal|assistant principal|office manager|business operations manager|operations specialist|education specialist|educational specialist|paraprofessional|para|tutor|interventionist|enrichment|counselor|school nurse|registrar|assistant teacher|classroom assistant|rocket booster|culture manager|culture specialist|dean|kitchen manager|server|lunch lead|social worker)\b') THEN 'School-Based'
      ELSE 'Undecided'
    END AS location_type,
    CASE
      WHEN REGEXP_CONTAINS(email, r'_(independentcontractor|indepcontractor)@') THEN 'Contractor'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(ceo|chief|chief financial officer|chief communications officer|chief academic officer|chief people officer|chief legal officer|chief of staff|executive director|executive assistant to the ceo)\b') THEN 'Executive'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(sis|student information|powerschool)\b') THEN 'SIS'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(data|analytics)\b') THEN 'Analytics'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(assessment|assessments)\b') THEN 'Assessments'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(it|technology|tech)\b') THEN 'Tech'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(achievement|program|stem|humanities|language and literacy|personalized learning|curriculum|instruction|school communities)\b') THEN 'Programming'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(talent|recruit|recruitment|hr|human resources|people|benefits)\b') THEN 'HR / Talent'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(legal|compliance|governance|title ix|civil rights)\b') THEN 'Legal & Compliance'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(finance|payroll|accounting|controller|accounts payable|revenue|grants)\b') THEN 'Finance'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(wellness|mtss|mental health|counselor)\b') THEN 'Wellness / MTSS'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(family|community|care corps|los dichos|external affairs|organizer|engagement)\b') THEN 'Family & Community'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(operations|facilities|maintenance|extended learning|food service)\b') THEN 'Operations'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(communications|marketing|creative|digital media)\b') THEN 'Communications / Marketing'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(development|strategic partnerships)\b') THEN 'Development'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(teacher|math teacher|science teacher|literacy teacher|ela teacher|steam teacher|resident teacher|teacher resident)\b') THEN 'Teacher'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(assistant teacher|associate teacher|teaching assistant|classroom assistant|classroom coordinator)\b') THEN 'Assistant Teacher'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(principal in residence|rising principal)\b') THEN 'Rising / Resident Principal'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(assistant principal)\b') THEN 'Assistant Principal'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(principal)\b') THEN 'Principal'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(office manager|office coordinator|front office|registrar)\b') OR normalized_jobtitle IN ('om', 'oa', 'admin', 'administrator') THEN 'Office Manager'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(business operations manager|operations manager)\b') OR normalized_jobtitle = 'bom' THEN 'Business Operations Manager'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(operations specialist)\b') OR normalized_jobtitle = 'ops' THEN 'Operations Specialist'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(education specialist|educational specialist)\b') THEN 'Education Specialist'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(ise|sped|paraprofessional|para)\b') THEN 'ISE/SPED Paraprofessional'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(tutor|interventionist)\b') THEN 'Tutor / Interventionist'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(enrichment center coordinator|enrichment coordinator|enrichment instructor)\b') OR normalized_jobtitle IN ('ecc', 'ec') THEN 'Enrichment Center Coordinator'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(school nurse|nurse)\b') THEN 'School Nurse'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(wellness counselor|school counselor|social worker|mental health provider)\b') THEN 'Wellness / Counselor'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(rocket booster)\b') THEN 'Rocket Booster'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(culture manager|culture specialist|dean)\b') THEN 'Culture'
      WHEN REGEXP_CONTAINS(normalized_jobtitle, r'\b(kitchen manager|food service|lunch lead)\b') THEN 'Food Service'
      ELSE 'Review'
    END AS bucket
  FROM staff_base
),

user_classification AS (
  SELECT email, location_type, bucket, schoolregion, school
  FROM classified
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY email
    ORDER BY
      (location_type NOT IN ('Undecided', 'Review')) DESC,
      (school IS NOT NULL AND school != '') DESC
  ) = 1
),

tableau_emails AS (
  SELECT DISTINCT LOWER(TRIM(actor_user_name)) AS email
  FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
  WHERE actor_user_name IS NOT NULL AND TRIM(actor_user_name) != ''
),

all_users AS (
  SELECT
    t.email,
    COALESCE(u.location_type,
      CASE WHEN REGEXP_CONTAINS(t.email, r'_(independentcontractor|indepcontractor)@')
        THEN 'Contractor' ELSE 'Undecided' END) AS location_type,
    COALESCE(u.bucket,
      CASE WHEN REGEXP_CONTAINS(t.email, r'_(independentcontractor|indepcontractor)@')
        THEN 'Contractor' ELSE 'Review' END) AS bucket,
    u.schoolregion,
    u.school
  FROM tableau_emails t
  LEFT JOIN user_classification u ON t.email = u.email
)

SELECT
  e.item_name,
  e.workbook_name,
  e.item_project_name AS project,
  c.location_type,
  c.bucket,
  c.schoolregion,
  c.school,
  COUNT(*) AS views,
  COUNT(DISTINCT e.actor_user_name) AS unique_users,
  MAX(e.event_date) AS last_seen
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage` e
LEFT JOIN all_users c ON LOWER(TRIM(e.actor_user_name)) = c.email
WHERE e.event_name = 'Access View'
  AND e.item_name IS NOT NULL AND e.item_name != ''
  AND e.event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 730 DAY)
GROUP BY
  e.item_name, e.workbook_name, e.item_project_name,
  c.location_type, c.bucket, c.schoolregion, c.school
ORDER BY views DESC;


-- OPTIONAL: items_by_role.json
-- Enables role filtering on /api/items when no location/school/group filter is active.
-- The app still runs without it, but warns that the role filter is not applied
-- in the Workbooks view.
-- Save result as items_by_role.csv and run: node scripts/csv-to-data.js
SELECT
  item_name,
  workbook_name,
  item_project_name AS project,
  actor_site_role AS role,
  COUNT(*) AS views,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  MAX(event_date) AS last_seen
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_name = 'Access View'
  AND item_name IS NOT NULL AND item_name != ''
  AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 730 DAY)
GROUP BY item_name, workbook_name, item_project_name, actor_site_role
ORDER BY views DESC;


-- LEGACY/DEBUG: summary.json
-- Current static mode derives summary metrics from events.json.
SELECT
  COUNT(*) AS total_events,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  COUNTIF(event_name = 'Access View') AS workbook_views,
  COUNTIF(event_name = 'Login') AS logins,
  COUNTIF(event_name = 'Redeem Refresh Token') AS tokens
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY);


-- LEGACY/DEBUG: activity.json
-- Current static mode derives activity metrics from events.json.
SELECT
  FORMAT_DATE('%Y-%m', event_date) AS month,
  event_name,
  COUNT(*) AS count
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
  AND event_name IN ('Login', 'Access View', 'Redeem Refresh Token')
GROUP BY month, event_name
ORDER BY month ASC;


-- LEGACY/DEBUG: users.json
-- Current static mode derives users from events.json and job_titles.json.
SELECT
  actor_user_name AS user,
  actor_site_role AS role,
  COUNT(*) AS total_events,
  COUNTIF(event_name = 'Access View') AS views,
  MAX(event_date) AS last_active
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
GROUP BY actor_user_name, actor_site_role
ORDER BY total_events DESC
LIMIT 100;


-- LEGACY/DEBUG: roles.json
-- Current static mode derives roles from events.json.
SELECT
  actor_site_role AS role,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  COUNT(*) AS total_events
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
GROUP BY actor_site_role
ORDER BY unique_users DESC;


-- LEGACY/DEBUG: activity_by_role.json
-- Role filtering on the time chart is now derived from events.json.
-- Save result as activity_by_role.csv and run: node scripts/csv-to-data.js
SELECT
  FORMAT_DATE('%Y-%m', event_date) AS month,
  actor_site_role AS role,
  event_name,
  COUNT(*) AS count
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
  AND event_name IN ('Login', 'Access View', 'Redeem Refresh Token')
GROUP BY month, role, event_name
ORDER BY month ASC, role, event_name;


-- LEGACY/UNUSED BY CURRENT FRONTEND: workbooks.json
-- /api/workbooks can still read this file, but public/js/app.js currently uses
-- /api/items for the Workbooks view.
SELECT
  workbook_name,
  item_project_name AS project,
  COUNT(*) AS views,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  MIN(event_date) AS first_seen,
  MAX(event_date) AS last_seen
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_name = 'Access View'
  AND workbook_name IS NOT NULL AND workbook_name != ''
  AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
GROUP BY workbook_name, item_project_name
ORDER BY views DESC
LIMIT 50;


-- LEGACY/UNUSED BY CURRENT FRONTEND: workbooks_by_role.json
-- /api/workbooks can still read this file for role-filtered workbook rankings,
-- but public/js/app.js currently uses /api/items for the Workbooks view.
-- Save result as workbooks_by_role.csv and run: node scripts/csv-to-data.js
SELECT
  workbook_name,
  item_project_name AS project,
  actor_site_role AS role,
  COUNT(*) AS views,
  COUNT(DISTINCT actor_user_name) AS unique_users,
  MIN(event_date) AS first_seen,
  MAX(event_date) AS last_seen
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_name = 'Access View'
  AND workbook_name IS NOT NULL AND workbook_name != ''
  AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 365 DAY)
GROUP BY workbook_name, item_project_name, actor_site_role
ORDER BY workbook_name, role;


-- ── PREFERRED: item_usage.json ────────────────────────────────────────────────
-- Replaces items_by_location.json as the preferred source for /api/items and
-- /api/pivot. The server joins this against job_titles.json at query time so
-- staff_status, location_type, bucket, and school filters apply consistently
-- across all dashboard tabs (Overview, Workbooks, Pivot, Users).
--
-- Once this export is in place, items_by_location.json is used only as fallback.
-- Save result as item_usage.csv → run: node scripts/csv-to-data.js
SELECT
  LOWER(TRIM(actor_user_name))      AS user,
  actor_site_role                   AS role,
  item_name,
  workbook_name,
  item_project_name                 AS project,
  FORMAT_DATE('%Y-%m', event_date)  AS month,
  COUNT(*)                          AS views
FROM `kae-cloud-rocketship.prod_staging.stg_tableau_event_usage`
WHERE event_name = 'Access View'
  AND item_name    IS NOT NULL AND item_name    != ''
  AND workbook_name IS NOT NULL AND workbook_name != ''
  AND event_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 730 DAY)
GROUP BY user, role, item_name, workbook_name, project, month
ORDER BY workbook_name, item_name, month;
