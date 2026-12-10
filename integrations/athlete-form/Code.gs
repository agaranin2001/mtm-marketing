/**
 * Athlete onboarding form backend: Google Apps Script web app.
 *
 * Receives a submission from the /athlete-form page on monetiseur.pro and
 * appends it to the "TEMPLATE Athlete check | info, onboarding" Google Sheet:
 *   - Personal info                              one row
 *   - Injuries history                           one row per injury
 *   - Goals                                      one row per goal
 *   - Upcoming competitions & Results analysis   one row per competition
 * Every row starts with the athlete's name (column B), as in the template.
 * Contact details (email, phone, messengers) aren't in the template: they go
 * in Personal info after the travel column (P–R), headed "Email", "Phone" and
 * "Messengers" (the script writes those headers if the cells are empty).
 * Then it emails a copy of the whole submission.
 * Setup steps: see README.md next to this file.
 */

const SHEET_ID = '1o2wjXxnmoXmBwgFKetsOn_w3pEZtep6cnGnIKTsdZz0'
const NOTIFY_EMAIL = 'mihhail@monetiseur.pro'

// Tabs are found by name prefix, so a small rename ("… & Results" vs
// "… & Results analysis") doesn't break the form.
const TABS = {
  personal: 'Personal info',
  injuries: 'Injuries history',
  goals: 'Goals',
  competitions: 'Upcoming competitions',
}

const FIRST_COL = 2 // column B; A is the template's empty margin
const FIRST_DATA_ROW = 4 // rows 2–3 are the two header rows
const MAX_ENTRIES = 20

const INJURY_STATUSES = ['Injured', 'Healed']
const GOAL_STATUSES = ['Active', 'Completed', 'Paused']
const SIDES = ['Right', 'Left', 'Both']
// Working and training hours per week as ranges, and the main kind of place
// they train at;
// the form offers exactly these (src/routes/athlete-form.tsx).
const JOB_HOURS = ['Under 10', '10–20', '20–30', '30–40', '40+']
const TRAINING_VOLUMES = ['Under 5', '5–10', '10–15', '15–20', '20–25', '25–30', '30+']
const TRAINING_PLACES = ['Club', 'Gym', 'Training centre', 'School or university', 'Home', 'Outdoors', 'Other']
const CONTACT_HEADERS = ['Email', 'Phone', 'Messengers']
const CONTACT_COL = 16 // column P, right after travel (O)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}')

    // Honeypot: real users never see or fill this field.
    if (data.website)
      return json({ ok: true })

    const p = data.personal || {}
    const contact = data.contact || {}
    const name = clean(p.name, 120)
    const email = clean(contact.email, 200)
    if (!name || !EMAIL_RE.test(email))
      return json({ ok: false, error: 'invalid' })

    // ── Rows, column by column as in the template ─────────────────────
    const personalRow = [
      name,
      date(p.birthDate),
      clean(p.sport, 120),
      num(p.experience),
      num(p.height),
      num(p.weight),
      clean(p.weightClass, 20),
      oneOf(p.dominantSide, SIDES),
      clean(p.job, 200),
      oneOf(p.jobHours, JOB_HOURS),
      clean(p.jobDays, 60),
      oneOf(p.trainingHours, TRAINING_VOLUMES),
      someOf(p.trainingLocations, TRAINING_PLACES).replace('Other', clean(p.trainingPlaceOther, 100) || 'Other'),
      [p.travelDate ? formatDate(date(p.travelDate)) : '', clean(p.travelDuration, 100)].filter(String).join(', '),
      email,
      clean(contact.phone, 30),
      clean(contact.messengers, 200),
    ]
    const personalDates = [1] // indexes (0-based, from column B) holding dates

    const injuryRows = list(data.injuries).map(i => [
      name,
      oneOf(i.status, INJURY_STATUSES),
      clean(i.type, 200),
      clean(i.bodyPart, 200),
      clean(i.cause, 500),
      scale(i.painRest),
      scale(i.painUse),
      date(i.injuredOn),
      date(i.recoveredOn),
      clean(i.recoveredHow, 500),
      date(i.recurredOn),
      clean(i.recurrence, 200),
    ])
    const injuryDates = [7, 8, 10]

    const goalRows = list(data.goals).map(g => [
      name,
      oneOf(g.status, GOAL_STATUSES) || 'Active',
      clean(g.description, 1000),
      date(g.achieveBy),
    ])
    const goalDates = [3]

    const competitionRows = list(data.competitions).map(c => [
      name,
      clean(c.name, 200),
      date(c.date),
      clean(c.location, 200),
      num(c.durationDays),
      num(c.matches),
      clean(c.goal, 500),
      clean(c.outcome, 500),
      scale(c.readiness),
      clean(c.injuryConcerns, 500),
      clean(c.workedWell, 1000),
      clean(c.needsImproving, 1000),
      num(c.recoveryDays),
    ])
    const competitionDates = [2]

    // ── Write ─────────────────────────────────────────────────────────
    const ss = SpreadsheetApp.openById(SHEET_ID)
    const lock = LockService.getScriptLock()
    lock.waitLock(20000)
    try {
      const personalSheet = tab(ss, TABS.personal)
      ensureHeaders(personalSheet, CONTACT_COL, CONTACT_HEADERS)
      appendRows(personalSheet, [personalRow], personalDates)
      appendRows(tab(ss, TABS.injuries), injuryRows, injuryDates)
      appendRows(tab(ss, TABS.goals), goalRows, goalDates)
      appendRows(tab(ss, TABS.competitions), competitionRows, competitionDates)
      SpreadsheetApp.flush()
    }
    finally {
      lock.releaseLock()
    }

    // The submission is saved at this point. If the email can't be sent
    // (authorization, daily quota), still report success: an error here
    // would make the athlete send it again and duplicate the rows.
    try {
      sendEmail({ name, email, personalRow, injuryRows, goalRows, competitionRows })
    }
    catch (err) {
      console.error('Saved, but the notification email failed: ' + err)
      return json({ ok: true, emailed: false })
    }
    return json({ ok: true })
  }
  catch (err) {
    console.error('Submission failed: ' + err)
    return json({ ok: false, error: 'server' })
  }
}

// Lets you open the web-app URL in a browser to check the deployment is live.
function doGet() {
  return json({ ok: true, service: 'athlete-form' })
}

function tab(ss, prefix) {
  const sheet = ss.getSheets().find(s => s.getName().indexOf(prefix) === 0)
  if (!sheet)
    throw new Error('Tab not found: ' + prefix)
  return sheet
}

// Below everything already in the tab. The Injuries and Goals tabs keep
// their dropdown option lists in the first data rows, so "last row with a
// name" is not enough: that would write over them.
function appendRows(sheet, rows, dateCols) {
  if (!rows.length)
    return
  const start = Math.max(sheet.getLastRow() + 1, FIRST_DATA_ROW)
  const values = rows.map(r => r.map(v => (v === null || v === undefined ? '' : typeof v === 'string' ? safe(v) : v)))
  sheet.getRange(start, FIRST_COL, values.length, values[0].length).setValues(values)
  dateCols.forEach(c => sheet.getRange(start, FIRST_COL + c, values.length, 1).setNumberFormat('dd.mm.yyyy'))
}

// Column titles for fields the template doesn't have, in header row 2; a
// cell that already has a title is left alone.
function ensureHeaders(sheet, col, titles) {
  const range = sheet.getRange(FIRST_DATA_ROW - 2, col, 1, titles.length)
  const current = range.getValues()[0]
  if (current.some(v => v === '' || v === null))
    range.setValues([titles.map((t, i) => current[i] || t)])
}

function sendEmail(s) {
  const P = ['Name', 'Date of birth', 'Sport', 'Experience (years)', 'Height (cm)', 'Weight (kg)', 'Weight class (kg)', 'Dominant side', 'Job', 'Job hours / week', 'Job days', 'Training (h / week)', 'Training locations', 'Upcoming travel', 'Email', 'Phone', 'Messengers']
  const I = ['Name', 'Status', 'Type', 'Body part', 'How', 'Pain resting', 'Pain in use', 'Injured', 'Recovered', 'Recovered how', 'Recurred', 'How often']
  const G = ['Name', 'Status', 'Goal', 'Achieve by']
  const K = ['Name', 'Competition', 'Date', 'Location', 'Days', 'Matches', 'Goal', 'Outcome', 'Readiness', 'Injury concerns', 'Worked well', 'Needs improving', 'Recovery days']

  const html = '<div style="font-family:sans-serif;font-size:14px;color:#070233">'
    + '<h2>New athlete onboarding: ' + esc(s.name) + '</h2>'
    + section('Personal info', [kv(P, s.personalRow)])
    + section('Injuries', s.injuryRows.map(r => kv(I, r)), 'No injuries')
    + section('Goals', s.goalRows.map(r => kv(G, r)), 'No goals')
    + section('Competitions', s.competitionRows.map(r => kv(K, r)), 'No competitions')
    + '<p><a href="https://docs.google.com/spreadsheets/d/' + SHEET_ID + '">Open the onboarding sheet</a></p></div>'

  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: 'Athlete onboarding: ' + s.name + (s.personalRow[2] ? ' (' + s.personalRow[2] + ')' : ''),
    htmlBody: html,
    replyTo: s.email,
    name: 'Monetiseur athlete form',
  })
}

// One entry as a two-column table, skipping the name and empty values.
function kv(labels, row) {
  const cells = labels.map((l, i) => [l, row[i]]).slice(1).filter(c => c[1] !== '' && c[1] !== null)
  return '<table cellpadding="4" style="border-collapse:collapse;margin-bottom:12px">'
    + cells.map(c => '<tr><td style="color:#666;vertical-align:top;padding-right:16px">' + esc(c[0]) + '</td><td>'
      + esc(c[1] instanceof Date ? formatDate(c[1]) : c[1]).replace(/\n/g, '<br>') + '</td></tr>').join('')
    + '</table>'
}

function section(title, parts, empty) {
  return '<h3 style="margin:20px 0 8px">' + esc(title) + '</h3>'
    + (parts.length ? parts.join('') : '<p style="color:#666">' + esc(empty || '—') + '</p>')
}

// ── Value helpers ─────────────────────────────────────────────────────

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}

function list(v) {
  return Array.isArray(v) ? v.slice(0, MAX_ENTRIES).filter(x => x && typeof x === 'object') : []
}

// A comma-separated list from the form, kept to the allowed values in their order.
function someOf(v, allowed) {
  const given = typeof v === 'string' ? v.split(',').map(x => x.trim()) : []
  return allowed.filter(a => given.includes(a)).join(', ')
}

function clean(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function oneOf(v, allowed) {
  return allowed.indexOf(v) >= 0 ? v : ''
}

// Stop a value that starts with = + - @ from being read as a sheet formula.
function safe(v) {
  return /^[=+\-@]/.test(v) ? '\'' + v : v
}

function num(v) {
  if (v === '' || v === null || v === undefined)
    return ''
  const n = Number(v)
  return isFinite(n) && n >= 0 && n <= 10000 ? n : ''
}

function scale(v) {
  const n = Number(v)
  return v !== null && v !== '' && Number.isInteger(n) && n >= 1 && n <= 10 ? n : ''
}

// yyyy-mm-dd → a Date at noon UTC, so no sheet time zone shifts the day.
function date(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v : '')
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : ''
}

function formatDate(d) {
  return d instanceof Date ? Utilities.formatDate(d, 'UTC', 'dd.MM.yyyy') : ''
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
