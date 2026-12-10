import type { CSSProperties, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, ChevronLeft, Loader2, Mic, Plus, Square, Trash2, X } from 'lucide-react'
import { DateField, SelectPicker, usePhone } from '@/components/athlete-form/Pickers'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IMAGES } from '@/lib/assets'
import '@/styles/mtm-form.css'

// Unlisted athlete onboarding form. Not linked from the site and kept out of
// search engines (robots meta here + X-Robots-Tag in server.js).
//
// The steps follow the "TEMPLATE Athlete check | info, onboarding" Google
// Sheet: Personal info (steps 1–4), Injuries history, Goals, and Upcoming
// competitions & Results analysis. Each injury, goal and competition becomes
// its own row in that tab, keyed by the athlete's name. Submissions go to a
// Google Apps Script web app that appends the rows and emails the team: see
// integrations/athlete-form/.
//
// Drawn in the product app's design (Monetiseur Talent Management, @mtm/ui as
// the app skins it): the split sign-in shell (SplitAuthLayout), floating-label
// fields, navy pill buttons, the blue progress bar and hairline cards.
const ENDPOINT: string = import.meta.env.VITE_ATHLETE_FORM_ENDPOINT ?? ''

export const Route = createFileRoute('/athlete-form')({
  component: AthleteFormPage,
})

// Product tokens (@mtm/ui brand.css + the app's Monetiseur fork).
const C = {
  navy: '#070233',
  red: '#ff1700',
  coral: '#ff5a36',
  blue: '#2F9BFF',
  success: '#2F9A48',
} as const
const MUTED = 'rgba(7,2,51,0.6)'
const HAIRLINE = 'rgba(7,2,51,0.08)'
const SUPPORT_FONT: CSSProperties = { fontFamily: '\'Inter\', \'Montserrat\', ui-sans-serif, sans-serif' }
const DISPLAY_FONT: CSSProperties = { fontFamily: '\'Integral CF\', Montserrat, ui-sans-serif, sans-serif' }

// ── Data model: one field per template column ─────────────────────────

// Sheet "Personal info", columns B–O.
interface Personal {
  name: string
  birthDate: string // yyyy-mm-dd
  sport: string // one of SPORTS; 'Other' → sportOther
  sportOther: string
  experience: string // years in the sport
  height: string // cm
  weight: string // kg
  weightClass: string // a class from WEIGHT_CLASSES for the sport, else kg
  dominantSide: '' | 'Right' | 'Left' | 'Both'
  job: string // one of JOBS; 'Other' → jobOther
  jobOther: string
  jobHours: string // one of JOB_HOURS (hours per week)
  jobDays: string[] // which days in a week
  trainingHours: string // weekly volume, one of TRAINING_VOLUMES (hours)
  trainingLocations: string // one of TRAINING_PLACES
  travelDate: string // upcoming traveling: date…
  travelDuration: string // …and how long
}

// Not in the template: written to "Personal info" after the travel column (P–R).
interface Contact {
  email: string
  phone: string
  messengers: string[]
}
const MESSENGERS = ['WhatsApp', 'Telegram', 'Facebook Messenger', 'Viber', 'Signal', 'Instagram', 'WeChat', 'iMessage'] as const
// Messengers that find people by phone number.
const PHONE_MESSENGERS = new Set<string>(['WhatsApp', 'Telegram', 'Viber', 'Signal', 'iMessage'])

// Sheet "Injuries history", columns C–M.
const INJURY_TYPES = ['Burns', 'Cuts/Lacerations', 'Dislocations', 'Bone fractures', 'Tendinitis', 'Bursitis', 'Sprains/Strains', 'Golfer’s Elbow', 'Tennis Elbow', 'Shin Splints', 'Plantar Fasciitis', 'Nerve pain', 'Concussions', 'Other (describe)'] as const
interface Injury {
  status: '' | 'Injured' | 'Healed'
  type: string
  typeOther: string
  bodyPart: string
  cause: string
  painRest: number | null
  painUse: number | null
  injuredOn: string
  recoveredOn: string
  recoveredHow: string
  recurring: '' | 'yes' | 'no'
  recurredOn: string
  recurrence: string
}

// Sheet "Goals", columns C–E.
interface Goal {
  status: 'Active' | 'Completed' | 'Paused'
  description: string
  achieveBy: string
}

// Sheet "Upcoming competitions & Results analysis", columns C–N.
interface Competition {
  name: string
  date: string
  location: string
  durationDays: string
  matches: string
  goal: string
  outcome: string
  readiness: number | null
  injuryConcerns: string
  workedWell: string
  needsImproving: string
  recoveryDays: string
}

const EMPTY_PERSONAL: Personal = {
  name: '',
  birthDate: '',
  sport: '',
  sportOther: '',
  experience: '',
  height: '',
  weight: '',
  weightClass: '',
  dominantSide: '',
  job: '',
  jobOther: '',
  jobHours: '',
  jobDays: [],
  trainingHours: '',
  trainingLocations: '',
  travelDate: '',
  travelDuration: '',
}
const newInjury = (): Injury => ({ status: '', type: '', typeOther: '', bodyPart: '', cause: '', painRest: null, painUse: null, injuredOn: '', recoveredOn: '', recoveredHow: '', recurring: '', recurredOn: '', recurrence: '' })
const newGoal = (): Goal => ({ status: 'Active', description: '', achieveBy: '' })
const newCompetition = (): Competition => ({ name: '', date: '', location: '', durationDays: '', matches: '', goal: '', outcome: '', readiness: null, injuryConcerns: '', workedWell: '', needsImproving: '', recoveryDays: '' })

const MAX_ENTRIES = 20
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
// Sports, as the product lists them (Monetiseur Talent Management:
// backend …/2026_07_21_130000_create_sport_lookup.php), plus Other.
const SPORTS = ['Football', 'Basketball', 'Tennis', 'Judo', 'Karate', 'Boxing', 'MMA', 'Wrestling', 'Taekwondo', 'Swimming', 'Athletics', 'Volleyball', 'Handball', 'Cycling', 'Gymnastics', 'Weightlifting', 'Fencing', 'Archery', 'Shooting', 'Rugby', 'Hockey', 'Badminton', 'Table Tennis', 'Rowing', 'Sailing', 'Other'] as const
const JOBS = ['Student', 'Full-time job', 'Part-time job', 'Self-employed', 'Full-time athlete', 'Other'] as const
// Working or study hours per week; each range takes its lower bound.
const JOB_HOURS = ['Under 10', '10–20', '20–30', '30–40', '40+'] as const
// Senior weight classes (kg) of the sports that have one fixed set: IJF judo,
// World Taekwondo, WKF karate, IWF weightlifting (2025). Stored as "-73 (men)".
// Other sports type their class in kg.
const CLASS_SETS: Record<string, { women: string[], men: string[] }> = {
  Judo: { women: ['-48', '-52', '-57', '-63', '-70', '-78', '+78'], men: ['-60', '-66', '-73', '-81', '-90', '-100', '+100'] },
  Taekwondo: { women: ['-46', '-49', '-53', '-57', '-62', '-67', '-73', '+73'], men: ['-54', '-58', '-63', '-68', '-74', '-80', '-87', '+87'] },
  Karate: { women: ['-50', '-55', '-61', '-68', '+68'], men: ['-60', '-67', '-75', '-84', '+84'] },
  Weightlifting: { women: ['-48', '-53', '-58', '-63', '-69', '-77', '-86', '+86'], men: ['-60', '-65', '-71', '-79', '-88', '-94', '-110', '+110'] },
}
const weightClasses = (sport: string) => {
  const set = CLASS_SETS[sport]
  return set ? [...set.women.map(c => `${c} (women)`), ...set.men.map(c => `${c} (men)`)] : null
}
// Weekly training volume, in hours: each range takes its lower bound, so 10 h is "10–15".
const TRAINING_VOLUMES = ['Under 5', '5–10', '10–15', '15–20', '20–25', '25–30', '30+'] as const
// The main kind of place they train at.
const TRAINING_PLACES = ['Club', 'Gym', 'Training centre', 'School or university', 'Home', 'Outdoors', 'Other'] as const

type StepKey = 'about' | 'body' | 'work' | 'training' | 'injuries' | 'goals' | 'competitions' | 'contact' | 'review'
const STEPS: StepKey[] = ['about', 'body', 'work', 'training', 'injuries', 'goals', 'competitions', 'contact', 'review']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
// Loose on purpose: +, spaces, dashes, dots and brackets allowed; 7–15 digits.
function validPhone(v: string) {
  if (!/^\+?[\d\s().-]+$/.test(v))
    return false
  const digits = v.replace(/\D/g, '').length
  return digits >= 7 && digits <= 15
}

const TODAY = new Date().toISOString().slice(0, 10)

function formatDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return y && m && d ? `${d}.${m}.${y}` : ''
}

function inRange(v: string, min: number, max: number) {
  if (!v)
    return true
  const n = Number(v)
  return Number.isFinite(n) && n >= min && n <= max
}

function validDate(v: string, opts: { required?: boolean, notFuture?: boolean } = {}) {
  if (!v)
    return !opts.required
  return v >= '1900-01-01' && v <= '2100-12-31' && (!opts.notFuture || v <= TODAY)
}

function AthleteFormPage() {
  const { t } = useTranslation()

  const [step, setStep] = useState(0)
  // Phones open on a start screen with just the title and intro; the form
  // steps then use the whole sheet.
  const phone = usePhone()
  const [started, setStarted] = useState(false)
  const [p, setP] = useState<Personal>(EMPTY_PERSONAL)
  const [injuries, setInjuries] = useState<Injury[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [competitions, setCompetitions] = useState<Competition[]>([])
  const [contact, setContact] = useState<Contact>({ email: '', phone: '', messengers: [] })
  const [touched, setTouched] = useState(false)
  const [consent, setConsent] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [voiceNote, setVoiceNote] = useState<{ kind: 'filled' | 'nothing', heard: string } | null>(null)

  // Keep this page out of search results.
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    const prevTitle = document.title
    document.title = t('athleteForm.pageTitle', 'Athlete onboarding – Monetiseur')
    return () => {
      meta.remove()
      document.title = prevTitle
    }
  }, [t])

  // Scroll to the top of the form on every step change (long steps on phones).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    setVoiceOpen(false)
    setVoiceNote(null)
  }, [step])

  const setPersonal = <K extends keyof Personal>(key: K, value: Personal[K]) =>
    setP(d => ({ ...d, [key]: value }))
  const updateAt = <T,>(set: React.Dispatch<React.SetStateAction<T[]>>) =>
    <K extends keyof T>(i: number, key: K, value: T[K]) =>
      set(list => list.map((item, j) => (j === i ? { ...item, [key]: value } : item)))
  const setInjury = updateAt(setInjuries)
  const setGoal = updateAt(setGoals)
  const setCompetition = updateAt(setCompetitions)

  // What the step holds now, sent with a recording so speech can correct it.
  function currentValues(stepKey: StepKey): object {
    const pick = <K extends keyof Personal>(...keys: K[]) => Object.fromEntries(keys.map(k => [k, p[k]]))
    switch (stepKey) {
      case 'about': return pick('name', 'birthDate', 'sport', 'sportOther', 'experience')
      case 'body': return pick('height', 'weight', 'weightClass', 'dominantSide')
      case 'work': return pick('job', 'jobOther', 'jobHours', 'jobDays')
      case 'training': return pick('trainingHours', 'trainingLocations', 'travelDate', 'travelDuration')
      case 'injuries': return { entries: injuries.filter(i => JSON.stringify(i) !== JSON.stringify(newInjury())) }
      case 'goals': return { entries: goals.filter(g => JSON.stringify(g) !== JSON.stringify(newGoal())) }
      case 'competitions': return { entries: competitions.filter(c => JSON.stringify(c) !== JSON.stringify(newCompetition())) }
      case 'contact': return contact
      default: return {}
    }
  }

  // Write what the AI made of the athlete's words into the step. It starts
  // from the current values, so single fields are only overwritten with values
  // it returns, and list steps get the full updated list back. Returns how
  // many things were filled.
  function applyVoice(stepKey: StepKey, fields: Record<string, unknown>): number {
    let filled = 0
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v * 10) / 10) : null)
    const iso = (v: unknown) => (typeof v === 'string' && validDate(v, { required: true }) ? v : null)
    const rating = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 10 ? v : null)
    const oneOf = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? v as T : null)
    const someOf = <T extends string>(v: unknown, list: readonly T[]) =>
      (Array.isArray(v) ? list.filter(x => v.includes(x)) : [])
    const entries = (v: unknown) =>
      (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object').slice(0, MAX_ENTRIES) : [])
    // Copy the values that are present onto a blank entry.
    const fill = <T extends object>(base: T, values: Partial<Record<keyof T, unknown>>) => {
      const out = { ...base }
      for (const [k, v] of Object.entries(values) as [keyof T, unknown][]) {
        if (v !== null && v !== undefined)
          (out as Record<keyof T, unknown>)[k] = v
      }
      return out
    }

    if (stepKey === 'about' || stepKey === 'body' || stepKey === 'work' || stepKey === 'training') {
      const next: Partial<Personal> = {}
      const text = ['name', 'sportOther', 'jobOther', 'travelDuration'] as const
      const numbers = ['experience', 'height', 'weight'] as const
      for (const k of text) { const v = str(fields[k]); if (v) next[k] = v }
      for (const k of numbers) { const v = num(fields[k]); if (v) next[k] = v }
      for (const k of ['birthDate', 'travelDate'] as const) { const v = iso(fields[k]); if (v) next[k] = v }
      const sport = oneOf(fields.sport, SPORTS)
      if (sport) next.sport = sport
      const job = oneOf(fields.job, JOBS)
      if (job) next.job = job
      const hours = oneOf(fields.jobHours, JOB_HOURS)
      if (hours) next.jobHours = hours
      // A class as said ("-73", "+100"): matched to the sport's set by its
      // number, unique within each set; for other sports, the kg as a number.
      const said = str(fields.weightClass)
      if (said) {
        const classes = weightClasses(next.sport ?? p.sport)
        const kg = said.replace(/[^\d+.-]/g, '')
        const match = classes
          ? classes.find(c => c === said || c.startsWith(`${kg} (`)) ?? classes.find(c => c.startsWith(`-${kg.replace(/^[-+]/, '')} (`))
          : (Number(kg.replace(/^[-+]/, '')) > 0 ? kg.replace(/^[-+]/, '') : null)
        if (match) next.weightClass = match
      }
      const volume = oneOf(fields.trainingHours, TRAINING_VOLUMES)
      if (volume) next.trainingHours = volume
      const place = oneOf(fields.trainingLocations, TRAINING_PLACES)
      if (place) next.trainingLocations = place
      const side = oneOf(fields.dominantSide, ['Right', 'Left', 'Both'] as const)
      if (side) next.dominantSide = side
      const days = someOf(fields.jobDays, DAYS)
      if (days.length) next.jobDays = days
      filled = Object.keys(next).length
      setP(d => ({ ...d, ...next }))
    }
    if (stepKey === 'contact') {
      const next: Partial<Contact> = {}
      const email = str(fields.email)
      if (email) next.email = email.replace(/\s+/g, '').toLowerCase()
      const phone = str(fields.phone)
      if (phone) next.phone = phone
      const apps = someOf(fields.messengers, MESSENGERS)
      if (apps.length) next.messengers = apps
      filled = Object.keys(next).length
      setContact(c => ({ ...c, ...next }))
    }
    if (stepKey === 'injuries') {
      const added = entries(fields.entries).map((e) => {
        const type = oneOf(e.type, INJURY_TYPES)
        return fill(newInjury(), {
          status: oneOf(e.status, ['Injured', 'Healed'] as const),
          type,
          typeOther: type === 'Other (describe)' ? str(e.typeOther) : null,
          bodyPart: str(e.bodyPart),
          cause: str(e.cause),
          painRest: rating(e.painRest),
          painUse: rating(e.painUse),
          injuredOn: iso(e.injuredOn),
          recoveredOn: iso(e.recoveredOn),
          recoveredHow: str(e.recoveredHow),
          recurring: oneOf(e.recurring, ['yes', 'no'] as const),
          recurredOn: iso(e.recurredOn),
          recurrence: str(e.recurrence),
        })
      })
      filled = added.length
      if (Array.isArray(fields.entries))
        setInjuries(added)
    }
    if (stepKey === 'goals') {
      const added = entries(fields.entries).map(e => fill(newGoal(), {
        status: oneOf(e.status, ['Active', 'Completed', 'Paused'] as const),
        description: str(e.description),
        achieveBy: iso(e.achieveBy),
      }))
      filled = added.length
      if (Array.isArray(fields.entries))
        setGoals(added)
    }
    if (stepKey === 'competitions') {
      const added = entries(fields.entries).map(e => fill(newCompetition(), {
        name: str(e.name),
        date: iso(e.date),
        location: str(e.location),
        durationDays: num(e.durationDays),
        matches: num(e.matches),
        goal: str(e.goal),
        outcome: str(e.outcome),
        readiness: rating(e.readiness),
        injuryConcerns: str(e.injuryConcerns),
        workedWell: str(e.workedWell),
        needsImproving: str(e.needsImproving),
        recoveryDays: num(e.recoveryDays),
      }))
      filled = added.length
      if (Array.isArray(fields.entries))
        setCompetitions(added)
    }
    return filled
  }

  const key = STEPS[step]
  const msg = {
    required: t('athleteForm.errors.required', 'This field is required.'),
    choose: t('athleteForm.errors.choose', 'Please choose one.'),
    date: t('athleteForm.errors.date', 'Please enter a valid date.'),
    number: (min: number, max: number) => t('athleteForm.errors.range', 'Enter a number from {{min}} to {{max}}.', { min, max }),
  }

  // Per-step errors, keyed by field ("injuries.0.type" for list entries);
  // a step can only be left when it has none.
  const errors: Record<string, string> = {}
  if (key === 'about') {
    if (!p.name.trim())
      errors.name = t('athleteForm.errors.name', 'Please enter your full name.')
    if (!p.birthDate || !validDate(p.birthDate, { notFuture: true }))
      errors.birthDate = t('athleteForm.errors.birthDate', 'Please enter a valid date of birth.')
    if (!p.sport)
      errors.sport = t('athleteForm.errors.sport', 'Please choose your sport.')
    else if (p.sport === 'Other' && !p.sportOther.trim())
      errors.sportOther = t('athleteForm.errors.sportOther', 'Please enter your sport.')
    if (!inRange(p.experience, 0, 80))
      errors.experience = msg.number(0, 80)
  }
  if (key === 'body') {
    if (!inRange(p.height, 50, 250))
      errors.height = msg.number(50, 250)
    if (!inRange(p.weight, 15, 250))
      errors.weight = msg.number(15, 250)
    if (!weightClasses(p.sport) && !inRange(p.weightClass, 15, 250))
      errors.weightClass = msg.number(15, 250)
  }
  if (key === 'training') {
    if (!validDate(p.travelDate))
      errors.travelDate = msg.date
  }
  if (key === 'injuries') {
    injuries.forEach((inj, i) => {
      if (!inj.status)
        errors[`injuries.${i}.status`] = msg.choose
      if (!inj.type)
        errors[`injuries.${i}.type`] = msg.choose
      if (inj.type === 'Other (describe)' && !inj.typeOther.trim())
        errors[`injuries.${i}.typeOther`] = msg.required
      if (!inj.bodyPart.trim())
        errors[`injuries.${i}.bodyPart`] = msg.required
      for (const f of ['injuredOn', 'recoveredOn', 'recurredOn'] as const) {
        if (!validDate(inj[f], { notFuture: true }))
          errors[`injuries.${i}.${f}`] = msg.date
      }
      if (inj.injuredOn && inj.recoveredOn && inj.recoveredOn < inj.injuredOn)
        errors[`injuries.${i}.recoveredOn`] = t('athleteForm.errors.recoveredBeforeInjured', 'Recovery can’t be before the injury.')
    })
  }
  if (key === 'goals') {
    goals.forEach((g, i) => {
      if (!g.description.trim())
        errors[`goals.${i}.description`] = msg.required
      if (!validDate(g.achieveBy))
        errors[`goals.${i}.achieveBy`] = msg.date
    })
  }
  if (key === 'competitions') {
    competitions.forEach((c, i) => {
      if (!c.name.trim())
        errors[`competitions.${i}.name`] = msg.required
      if (!validDate(c.date, { required: true }))
        errors[`competitions.${i}.date`] = msg.date
      if (!inRange(c.durationDays, 0, 365))
        errors[`competitions.${i}.durationDays`] = msg.number(0, 365)
      if (!inRange(c.matches, 0, 500))
        errors[`competitions.${i}.matches`] = msg.number(0, 500)
      if (!inRange(c.recoveryDays, 0, 365))
        errors[`competitions.${i}.recoveryDays`] = msg.number(0, 365)
    })
  }
  if (key === 'contact') {
    if (!EMAIL_RE.test(contact.email.trim()))
      errors.email = t('athleteForm.errors.email', 'Please enter a valid email address.')
    if (contact.phone.trim() && !validPhone(contact.phone.trim()))
      errors.phone = t('athleteForm.errors.phone', 'Please enter a valid phone number, with the country code.')
    else if (!contact.phone.trim() && contact.messengers.some(m => PHONE_MESSENGERS.has(m)))
      errors.phone = t('athleteForm.errors.phoneForMessenger', 'Add your phone number so we can find you on the messengers you chose.')
  }
  if (key === 'review' && !consent)
    errors.consent = t('athleteForm.errors.consent', 'Please confirm to continue.')
  const hasErrors = Object.keys(errors).length > 0
  const err = (k: string) => (touched ? errors[k] : undefined)

  // Brings the first field that needs attention (on the review step, the
  // terms) to the middle of the screen and focuses it, once the errors show.
  const showFirstError = () => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('form [aria-invalid="true"]')
      if (!el)
        return
      el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      el.focus({ preventScroll: true })
    }))
  }

  const next = () => {
    setTouched(true)
    if (hasErrors) {
      showFirstError()
      return
    }
    setTouched(false)
    if (step < STEPS.length - 1) {
      setStep(s => s + 1)
      return
    }
    void submit()
  }

  const back = () => {
    setTouched(false)
    setStatus(s => (s === 'error' ? 'idle' : s))
    setStep(s => Math.max(0, s - 1))
  }

  const goTo = (target: StepKey) => {
    setTouched(false)
    setStep(STEPS.indexOf(target))
  }

  async function submit() {
    // text/plain body keeps this a "simple" request (no CORS preflight),
    // which Apps Script web apps require.
    const payload = JSON.stringify({
      personal: {
        ...p,
        sport: p.sport === 'Other' ? p.sportOther.trim() : p.sport,
        job: p.job === 'Other' ? (p.jobOther.trim() || 'Other') : p.job,
        jobDays: DAYS.filter(d => p.jobDays.includes(d)).join(', '),
      },
      injuries: injuries.map(inj => ({
        ...inj,
        type: inj.type === 'Other (describe)' ? `Other: ${inj.typeOther.trim()}` : inj.type,
        // Only a healed injury has a recovery; only a recurring one a recurrence.
        recoveredOn: inj.status === 'Healed' ? inj.recoveredOn : '',
        recoveredHow: inj.status === 'Healed' ? inj.recoveredHow : '',
        recurredOn: inj.recurring === 'yes' ? inj.recurredOn : '',
        recurrence: inj.recurring === 'yes' ? inj.recurrence : '',
      })),
      goals,
      competitions,
      contact: {
        email: contact.email.trim(),
        phone: contact.phone.trim(),
        messengers: MESSENGERS.filter(m => contact.messengers.includes(m)).join(', '),
      },
      website: honeypot,
    })

    if (!ENDPOINT) {
      // Local dev without the Apps Script deployed: pretend the send worked,
      // so the whole flow can be tested. A production build still fails.
      if (import.meta.env.DEV) {
        console.info('[athlete-form] VITE_ATHLETE_FORM_ENDPOINT is not set; test submission, nothing was sent:', JSON.parse(payload))
        setStatus('sending')
        await new Promise(r => setTimeout(r, 700))
        setStatus('done')
        return
      }
      console.error('VITE_ATHLETE_FORM_ENDPOINT is not set; see integrations/athlete-form/README.md')
      setStatus('error')
      return
    }
    setStatus('sending')
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', body: payload })
      const body = await res.json().catch(() => null) as { ok?: boolean, error?: string } | null
      if (!res.ok || !body?.ok)
        throw new Error(`Submission rejected: ${body?.error ?? `HTTP ${res.status}, no JSON reply`}`)
      setStatus('done')
    }
    catch (e) {
      console.error(e)
      setStatus('error')
    }
  }

  const stepTitles: Record<StepKey, string> = {
    about: t('athleteForm.steps.about', 'About you'),
    body: t('athleteForm.steps.body', 'Your body'),
    work: t('athleteForm.steps.work', 'Work'),
    training: t('athleteForm.steps.training', 'Training and travel'),
    injuries: t('athleteForm.steps.injuries', 'Injury history'),
    goals: t('athleteForm.steps.goals', 'Your goals'),
    competitions: t('athleteForm.steps.competitions', 'Competitions'),
    contact: t('athleteForm.steps.contact', 'How to reach you'),
    review: t('athleteForm.steps.review', 'Check your details'),
  }
  const stepIntros: Partial<Record<StepKey, string>> = {
    work: t('athleteForm.intros.work', 'If you have a job or study alongside your sport, tell us about it. Skip this step if not.'),
    injuries: t('athleteForm.intros.injuries', 'Add current injuries and past ones that still matter. If you have none, just continue.'),
    goals: t('athleteForm.intros.goals', 'What do you want to achieve? Add as many goals as you like.'),
    competitions: t('athleteForm.intros.competitions', 'Add upcoming competitions, and recent ones you want to analyse with your coach.'),
    contact: t('athleteForm.intros.contact', 'Your coach and the Monetiseur team will use these to get in touch.'),
  }

  const isLast = step === STEPS.length - 1
  const progress = ((step + 1) / STEPS.length) * 100

  if (status === 'done') {
    return (
      <SplitShell centered>
        <SuccessView
          // The display face (Integral CF demo) has no apostrophe glyph: keep its headings to plain letters.
          heading={<>{t('athleteForm.done.heading', 'Thank')}{' '}<span style={{ color: C.red }}>{t('athleteForm.done.headingAccent', 'you')}</span></>}
          body={t('athleteForm.done.body', 'Your details have been sent to your coach and the Monetiseur team. We will be in touch about the next steps.')}
          contactLine={t('athleteForm.done.contact', 'We will reach you at {{email}}.', { email: contact.email.trim() })}
        />
      </SplitShell>
    )
  }

  const optional = t('athleteForm.optional', 'Optional')
  const hPerWeek = t('athleteForm.units.hPerWeek', 'h/week')
  const painLow = t('athleteForm.scale.painLow', '1 = Minimal')
  const painHigh = t('athleteForm.scale.painHigh', '10 = Extreme')
  const volumeLabel = (v: string) => `${v} ${hPerWeek}`
  // Option labels from a fixed list, keyed by position (the values hold spaces).
  const listLabel = (list: readonly string[], key: string, v: string) => {
    const i = list.indexOf(v)
    return i >= 0 ? t(`athleteForm.${key}.${i}`, v) : v
  }
  const listOptions = (list: readonly string[], key: string) => list.map(v => ({ value: v, label: listLabel(list, key, v) }))
  // "-73 (men)" → "−73 kg · men"
  const classLabel = (v: string) => {
    const m = /^([-+]\d+) \((women|men)\)$/.exec(v)
    return m ? `${m[1].replace('-', '−')} kg · ${m[2] === 'women' ? t('athleteForm.sex.women', 'women') : t('athleteForm.sex.men', 'men')}` : v
  }
  // A new sport drops a weight class picked from the old one's set.
  const chooseSport = (v: string) => setP(d => (d.sport === v ? d : { ...d, sport: v, weightClass: '' }))
  // Keyed by position: the values themselves hold spaces.
  const placeLabel = (v: string) => {
    const i = (TRAINING_PLACES as readonly string[]).indexOf(v)
    return i >= 0 ? t(`athleteForm.trainingPlaces.${i}`, v) : v
  }
  const yesNo = [
    { value: 'yes', label: t('athleteForm.yes', 'Yes') },
    { value: 'no', label: t('athleteForm.no', 'No') },
  ]

  const pageHeading = <>{t('athleteForm.heading', 'Athlete')}{' '}<span style={{ color: C.red }}>{t('athleteForm.headingAccent', 'onboarding')}</span></>
  const pageIntro = t('athleteForm.intro', 'Tell your coach about yourself, your injuries, goals and competitions. It takes about five minutes.')

  if (phone && !started) {
    return (
      <WelcomeScreen
        heading={pageHeading}
        intro={t('athleteForm.welcome.intro', 'Tell your coach about yourself, your injuries, goals and competitions.')}
        start={t('athleteForm.start', 'Start')}
        note={t('athleteForm.welcome.note', 'It takes about five minutes. You can speak your answers instead of typing.')}
        onStart={() => { setStarted(true); window.scrollTo({ top: 0 }) }}
      />
    )
  }

  return (
    <SplitShell heading={phone ? undefined : pageHeading} intro={phone ? undefined : pageIntro}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); next() }} className="flex w-full flex-col">
        <h2 className="text-center text-[20px] leading-tight font-bold" style={{ color: C.navy }}>{stepTitles[key]}</h2>
        {stepIntros[key] && <p className="mx-auto mt-2 max-w-[440px] text-center text-[14px] leading-relaxed" style={{ color: `${C.navy}b3` }}>{stepIntros[key]}</p>}

        <AnimatePresence>
          {key !== 'review' && voiceOpen && (
            <VoiceRecorder
              key={key}
              step={key}
              example={t(`athleteForm.voice.examples.${key}`, VOICE_EXAMPLES[key])}
              current={currentValues(key)}
              onClose={() => setVoiceOpen(false)}
              onFilled={(fields, transcript) => {
                const n = applyVoice(key, fields)
                setVoiceOpen(false)
                setVoiceNote(n
                  ? { kind: 'filled', heard: transcript }
                  : { kind: 'nothing', heard: transcript })
              }}
            />
          )}
        </AnimatePresence>
        {voiceNote && key !== 'review' && (
          <div role="status" className="mt-4 rounded-[10px] px-4 py-3 text-[13px] leading-relaxed" style={{ backgroundColor: voiceNote.kind === 'filled' ? `${C.success}14` : `${C.coral}14`, color: C.navy }}>
            <p>
              {voiceNote.kind === 'filled'
                ? t('athleteForm.voice.filled', 'Filled in from what you said. Please check the fields below.')
                : t('athleteForm.voice.nothing', 'We couldn’t find anything for this step in what you said.')}
            </p>
            {voiceNote.heard && <p className="mt-1 italic" style={{ color: MUTED }}>“{voiceNote.heard}”</p>}
            <button
              type="button"
              onClick={() => { setVoiceOpen(true) }}
              className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold underline-offset-2 hover:underline"
              style={{ color: C.coral }}
            >
              <Mic className="size-3.5" />
              {voiceNote.kind === 'filled'
                ? t('athleteForm.voice.again', 'Change something by voice')
                : t('athleteForm.voice.tryAgain', 'Try again by voice')}
            </button>
          </div>
        )}

        {/* Honeypot for bots: hidden from people and screen readers. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={honeypot}
          onChange={e => setHoneypot(e.target.value)}
          className="absolute -left-[9999px] h-0 w-0 opacity-0"
        />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={key}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="mt-6 flex flex-col gap-5"
          >
            {key === 'about' && (
              <>
                <TextField label={t('athleteForm.fields.name', 'Full name')} error={err('name')} autoFocus autoComplete="name" value={p.name} onValue={v => setPersonal('name', v)} />
                <TextField label={t('athleteForm.fields.birthDate', 'Date of birth')} error={err('birthDate')} type="date" required autoComplete="bday" min="1900-01-01" max={TODAY} value={p.birthDate} onValue={v => setPersonal('birthDate', v)} />
                <SelectField label={t('athleteForm.fields.sport', 'Sport')} error={err('sport')} value={p.sport} onValue={chooseSport} options={listOptions(SPORTS, 'sports')} />
                {p.sport === 'Other' && (
                  <TextField label={t('athleteForm.fields.sportOther', 'Your sport')} error={err('sportOther')} value={p.sportOther} onValue={v => setPersonal('sportOther', v)} />
                )}
                <TextField label={t('athleteForm.fields.experience', 'Experience')} suffix={t('athleteForm.units.years', 'years')} optionalLabel={optional} hint={t('athleteForm.hints.experience', 'Years in the sport.')} error={err('experience')} type="number" inputMode="decimal" min={0} max={80} value={p.experience} onValue={v => setPersonal('experience', v)} />
              </>
            )}

            {key === 'body' && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <TextField label={t('athleteForm.fields.height', 'Height')} suffix="cm" optionalLabel={optional} error={err('height')} autoFocus type="number" inputMode="decimal" min={50} max={250} value={p.height} onValue={v => setPersonal('height', v)} />
                  <TextField label={t('athleteForm.fields.weight', 'Weight')} suffix="kg" optionalLabel={optional} error={err('weight')} type="number" inputMode="decimal" min={15} max={250} value={p.weight} onValue={v => setPersonal('weight', v)} />
                </div>
                {weightClasses(p.sport)
                  ? <SelectField label={t('athleteForm.fields.weightClass', 'Weight class')} optionalLabel={optional} value={p.weightClass} onValue={v => setPersonal('weightClass', v)} options={weightClasses(p.sport)!.map(v => ({ value: v, label: classLabel(v) }))} />
                  : <TextField label={t('athleteForm.fields.weightClass', 'Weight class')} suffix="kg" optionalLabel={optional} hint={t('athleteForm.hints.weightClass', 'If your sport has weight classes.')} error={err('weightClass')} type="number" inputMode="decimal" min={15} max={250} value={p.weightClass} onValue={v => setPersonal('weightClass', v)} />}
                <ChoiceGroup
                  label={t('athleteForm.fields.dominantSide', 'Dominant side')}
                  optionalLabel={optional}
                  columns={3}
                  value={p.dominantSide}
                  onValue={v => setPersonal('dominantSide', (v === p.dominantSide ? '' : v) as Personal['dominantSide'])}
                  options={[
                    { value: 'Right', label: t('athleteForm.side.right', 'Right') },
                    { value: 'Left', label: t('athleteForm.side.left', 'Left') },
                    { value: 'Both', label: t('athleteForm.side.both', 'Both') },
                  ]}
                />
              </>
            )}

            {key === 'work' && (
              <>
                <SelectField label={t('athleteForm.fields.job', 'Job')} optionalLabel={optional} value={p.job} onValue={v => setPersonal('job', v)} options={listOptions(JOBS, 'jobs')} />
                {p.job === 'Other' && (
                  <TextField label={t('athleteForm.fields.jobOther', 'What you do')} optionalLabel={optional} value={p.jobOther} onValue={v => setPersonal('jobOther', v)} />
                )}
                <SelectField label={t('athleteForm.fields.jobHours', 'Working hours')} optionalLabel={optional} value={p.jobHours} onValue={v => setPersonal('jobHours', v)} options={JOB_HOURS.map(v => ({ value: v, label: `${v} ${hPerWeek}` }))} />
                <DayPicker
                  label={t('athleteForm.fields.jobDays', 'Working days')}
                  optionalLabel={optional}
                  value={p.jobDays}
                  onValue={v => setPersonal('jobDays', v)}
                  dayLabel={d => t(`athleteForm.days.${d.toLowerCase()}`, d)}
                />
              </>
            )}

            {key === 'training' && (
              <>
                <SelectField label={t('athleteForm.fields.trainingHours', 'Current training volume')} optionalLabel={optional} value={p.trainingHours} onValue={v => setPersonal('trainingHours', v)} options={TRAINING_VOLUMES.map(v => ({ value: v, label: volumeLabel(v) }))} />
                <SelectField label={t('athleteForm.fields.trainingLocations', 'Where you train')} optionalLabel={optional} value={p.trainingLocations} onValue={v => setPersonal('trainingLocations', v)} options={TRAINING_PLACES.map(v => ({ value: v, label: placeLabel(v) }))} />
                <SectionLabel>{t('athleteForm.sections.travel', 'Upcoming travel')}</SectionLabel>
                <div className="-mt-2 grid grid-cols-2 gap-4">
                  <TextField label={t('athleteForm.fields.travelDate', 'Date')} optionalLabel={optional} error={err('travelDate')} type="date" required={false} min={TODAY} value={p.travelDate} onValue={v => setPersonal('travelDate', v)} />
                  <TextField label={t('athleteForm.fields.travelDuration', 'How long')} optionalLabel={optional} hint={t('athleteForm.hints.travelDuration', 'e.g. 2 weeks')} value={p.travelDuration} onValue={v => setPersonal('travelDuration', v)} />
                </div>
              </>
            )}

            {key === 'injuries' && (
              <EntryList
                items={injuries}
                addLabel={injuries.length ? t('athleteForm.add.anotherInjury', 'Add another injury') : t('athleteForm.add.injury', 'Add an injury')}
                emptyLabel={t('athleteForm.empty.injuries', 'No injuries added.')}
                onAdd={() => setInjuries(l => [...l, newInjury()])}
                onRemove={i => setInjuries(l => l.filter((_, j) => j !== i))}
                title={i => t('athleteForm.entry.injury', 'Injury {{n}}', { n: i + 1 })}
                removeLabel={t('athleteForm.remove', 'Remove')}
                render={(inj, i) => {
                  const e = (f: string) => err(`injuries.${i}.${f}`)
                  const set = <K extends keyof Injury>(f: K, v: Injury[K]) => setInjury(i, f, v)
                  return (
                    <>
                      <ChoiceGroup
                        label={t('athleteForm.fields.injuryStatus', 'Status')}
                        error={e('status')}
                        value={inj.status}
                        onValue={v => set('status', v as Injury['status'])}
                        options={[
                          { value: 'Injured', label: t('athleteForm.injuryStatus.injured', 'Still injured') },
                          { value: 'Healed', label: t('athleteForm.injuryStatus.healed', 'Healed') },
                        ]}
                      />
                      <SelectField label={t('athleteForm.fields.injuryType', 'Injury type')} error={e('type')} value={inj.type} onValue={v => set('type', v)} options={INJURY_TYPES.map(type => ({ value: type, label: t(`athleteForm.injuryTypes.${type}`, type) }))} />
                      {inj.type === 'Other (describe)' && (
                        <TextField label={t('athleteForm.fields.injuryTypeOther', 'Describe the injury')} error={e('typeOther')} value={inj.typeOther} onValue={v => set('typeOther', v)} />
                      )}
                      <TextField label={t('athleteForm.fields.bodyPart', 'Injured body part')} hint={t('athleteForm.hints.bodyPart', 'What exactly was injured, e.g. left knee ACL.')} error={e('bodyPart')} value={inj.bodyPart} onValue={v => set('bodyPart', v)} />
                      <TextField label={t('athleteForm.fields.cause', 'How it happened')} optionalLabel={optional} value={inj.cause} onValue={v => set('cause', v)} />
                      <Scale label={t('athleteForm.fields.painRest', 'Pain level while resting')} optionalLabel={optional} higherIsWorse low={painLow} high={painHigh} value={inj.painRest} onValue={v => set('painRest', v)} />
                      <Scale label={t('athleteForm.fields.painUse', 'Pain level while in use')} optionalLabel={optional} higherIsWorse low={painLow} high={painHigh} value={inj.painUse} onValue={v => set('painUse', v)} />
                      <TextField label={t('athleteForm.fields.injuredOn', 'Injured when')} optionalLabel={optional} error={e('injuredOn')} type="date" max={TODAY} value={inj.injuredOn} onValue={v => set('injuredOn', v)} />
                      {inj.status === 'Healed' && (
                        <>
                          <TextField label={t('athleteForm.fields.recoveredOn', 'Recovered when')} optionalLabel={optional} error={e('recoveredOn')} type="date" max={TODAY} value={inj.recoveredOn} onValue={v => set('recoveredOn', v)} />
                          <TextField label={t('athleteForm.fields.recoveredHow', 'How you healed')} optionalLabel={optional} hint={t('athleteForm.hints.recoveredHow', 'e.g. surgery, physio, rest.')} value={inj.recoveredHow} onValue={v => set('recoveredHow', v)} />
                        </>
                      )}
                      <ChoiceGroup
                        label={t('athleteForm.fields.recurring', 'Recurring injury?')}
                        optionalLabel={optional}
                        value={inj.recurring}
                        onValue={v => set('recurring', (v === inj.recurring ? '' : v) as Injury['recurring'])}
                        options={yesNo}
                      />
                      {inj.recurring === 'yes' && (
                        <div className="grid grid-cols-2 gap-4">
                          <TextField label={t('athleteForm.fields.recurredOn', 'Last time')} optionalLabel={optional} error={e('recurredOn')} type="date" max={TODAY} value={inj.recurredOn} onValue={v => set('recurredOn', v)} />
                          <TextField label={t('athleteForm.fields.recurrence', 'How often')} optionalLabel={optional} hint={t('athleteForm.hints.recurrence', 'e.g. every season')} value={inj.recurrence} onValue={v => set('recurrence', v)} />
                        </div>
                      )}
                    </>
                  )
                }}
              />
            )}

            {key === 'goals' && (
              <EntryList
                items={goals}
                addLabel={goals.length ? t('athleteForm.add.anotherGoal', 'Add another goal') : t('athleteForm.add.goal', 'Add a goal')}
                emptyLabel={t('athleteForm.empty.goals', 'No goals added.')}
                onAdd={() => setGoals(l => [...l, newGoal()])}
                onRemove={i => setGoals(l => l.filter((_, j) => j !== i))}
                title={i => t('athleteForm.entry.goal', 'Goal {{n}}', { n: i + 1 })}
                removeLabel={t('athleteForm.remove', 'Remove')}
                render={(g, i) => {
                  const e = (f: string) => err(`goals.${i}.${f}`)
                  return (
                    <>
                      <AreaField label={t('athleteForm.fields.goalDescription', 'Goal')} hint={t('athleteForm.hints.goalDescription', 'e.g. Qualify for the European Championships.')} error={e('description')} maxLength={1000} value={g.description} onValue={v => setGoal(i, 'description', v)} />
                      <TextField label={t('athleteForm.fields.achieveBy', 'Achieve by')} optionalLabel={optional} error={e('achieveBy')} type="date" value={g.achieveBy} onValue={v => setGoal(i, 'achieveBy', v)} />
                      <ChoiceGroup
                        label={t('athleteForm.fields.goalStatus', 'Status')}
                        columns={3}
                        value={g.status}
                        onValue={v => setGoal(i, 'status', v as Goal['status'])}
                        options={[
                          { value: 'Active', label: t('athleteForm.goalStatus.active', 'Active') },
                          { value: 'Completed', label: t('athleteForm.goalStatus.completed', 'Completed') },
                          { value: 'Paused', label: t('athleteForm.goalStatus.paused', 'Paused') },
                        ]}
                      />
                    </>
                  )
                }}
              />
            )}

            {key === 'competitions' && (
              <EntryList
                items={competitions}
                addLabel={competitions.length ? t('athleteForm.add.anotherCompetition', 'Add another competition') : t('athleteForm.add.competition', 'Add a competition')}
                emptyLabel={t('athleteForm.empty.competitions', 'No competitions added.')}
                onAdd={() => setCompetitions(l => [...l, newCompetition()])}
                onRemove={i => setCompetitions(l => l.filter((_, j) => j !== i))}
                title={i => t('athleteForm.entry.competition', 'Competition {{n}}', { n: i + 1 })}
                removeLabel={t('athleteForm.remove', 'Remove')}
                render={(c, i) => {
                  const e = (f: string) => err(`competitions.${i}.${f}`)
                  const set = <K extends keyof Competition>(f: K, v: Competition[K]) => setCompetition(i, f, v)
                  return (
                    <>
                      <TextField label={t('athleteForm.fields.competitionName', 'Competition name')} error={e('name')} value={c.name} onValue={v => set('name', v)} />
                      <TextField label={t('athleteForm.fields.competitionDate', 'Date')} error={e('date')} type="date" required value={c.date} onValue={v => set('date', v)} />
                      <TextField label={t('athleteForm.fields.location', 'Location')} optionalLabel={optional} value={c.location} onValue={v => set('location', v)} />
                      <div className="grid grid-cols-2 gap-4">
                        <TextField label={t('athleteForm.fields.durationDays', 'Duration')} suffix={t('athleteForm.units.days', 'days')} optionalLabel={optional} error={e('durationDays')} type="number" inputMode="numeric" min={0} max={365} value={c.durationDays} onValue={v => set('durationDays', v)} />
                        <TextField label={t('athleteForm.fields.matches', 'Matches')} optionalLabel={optional} error={e('matches')} type="number" inputMode="numeric" min={0} max={500} value={c.matches} onValue={v => set('matches', v)} />
                      </div>
                      <TextField label={t('athleteForm.fields.competitionGoal', 'Your goal')} optionalLabel={optional} hint={t('athleteForm.hints.competitionGoal', 'Result, performance or other.')} value={c.goal} onValue={v => set('goal', v)} />
                      <Scale label={t('athleteForm.fields.readiness', 'Readiness before the competition')} optionalLabel={optional} low={t('athleteForm.scale.readinessLow', '1 = Not ready')} high={t('athleteForm.scale.readinessHigh', '10 = Fully ready')} value={c.readiness} onValue={v => set('readiness', v)} />
                      <TextField label={t('athleteForm.fields.injuryConcerns', 'Injury concerns')} optionalLabel={optional} value={c.injuryConcerns} onValue={v => set('injuryConcerns', v)} />

                      <SectionLabel hint={t('athleteForm.hints.results', 'Fill in once the competition is over.')}>
                        {t('athleteForm.sections.results', 'Results analysis')}
                      </SectionLabel>
                      <TextField label={t('athleteForm.fields.outcome', 'Outcome')} optionalLabel={optional} value={c.outcome} onValue={v => set('outcome', v)} />
                      <AreaField label={t('athleteForm.fields.workedWell', 'What worked well')} optionalLabel={optional} maxLength={1000} value={c.workedWell} onValue={v => set('workedWell', v)} />
                      <AreaField label={t('athleteForm.fields.needsImproving', 'What needs improving')} optionalLabel={optional} maxLength={1000} value={c.needsImproving} onValue={v => set('needsImproving', v)} />
                      <TextField label={t('athleteForm.fields.recoveryDays', 'Recovery days required')} suffix={t('athleteForm.units.days', 'days')} optionalLabel={optional} error={e('recoveryDays')} type="number" inputMode="numeric" min={0} max={365} value={c.recoveryDays} onValue={v => set('recoveryDays', v)} />
                    </>
                  )
                }}
              />
            )}

            {key === 'contact' && (
              <>
                <TextField label={t('athleteForm.fields.email', 'Email')} error={err('email')} autoFocus type="email" inputMode="email" autoComplete="email" maxLength={200} value={contact.email} onValue={v => setContact(c => ({ ...c, email: v }))} />
                <TextField label={t('athleteForm.fields.phone', 'Phone')} optionalLabel={optional} hint={t('athleteForm.hints.phone', 'With the country code, e.g. +372 5123 4567.')} error={err('phone')} type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={contact.phone} onValue={v => setContact(c => ({ ...c, phone: v }))} />
                <MultiChoice
                  label={t('athleteForm.fields.messengers', 'Messengers you use')}
                  optionalLabel={optional}
                  options={MESSENGERS}
                  value={contact.messengers}
                  onValue={v => setContact(c => ({ ...c, messengers: v }))}
                />
              </>
            )}

            {key === 'review' && (
              <>
                <ReviewCard title={stepTitles.about} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('about')}>
                  <ReviewRow label={t('athleteForm.fields.name', 'Full name')} value={p.name} />
                  <ReviewRow label={t('athleteForm.fields.birthDate', 'Date of birth')} value={formatDate(p.birthDate)} />
                  <ReviewRow label={t('athleteForm.fields.sport', 'Sport')} value={p.sport === 'Other' ? p.sportOther : p.sport && listLabel(SPORTS, 'sports', p.sport)} />
                  <ReviewRow label={t('athleteForm.fields.experience', 'Experience')} value={p.experience && `${p.experience} ${t('athleteForm.units.years', 'years')}`} />
                </ReviewCard>
                <ReviewCard title={stepTitles.body} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('body')}>
                  <ReviewRow label={t('athleteForm.fields.height', 'Height')} value={p.height && `${p.height} cm`} />
                  <ReviewRow label={t('athleteForm.fields.weight', 'Weight')} value={p.weight && `${p.weight} kg`} />
                  <ReviewRow label={t('athleteForm.fields.weightClass', 'Weight class')} value={p.weightClass && (weightClasses(p.sport) ? classLabel(p.weightClass) : `${p.weightClass} kg`)} />
                  <ReviewRow label={t('athleteForm.fields.dominantSide', 'Dominant side')} value={p.dominantSide && t(`athleteForm.side.${p.dominantSide.toLowerCase()}`, p.dominantSide)} />
                </ReviewCard>
                <ReviewCard title={`${stepTitles.work} · ${stepTitles.training}`} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('work')}>
                  <ReviewRow label={t('athleteForm.fields.job', 'Job')} value={p.job === 'Other' ? p.jobOther : p.job && listLabel(JOBS, 'jobs', p.job)} />
                  <ReviewRow label={t('athleteForm.fields.jobHours', 'Working hours')} value={p.jobHours && `${p.jobHours} ${hPerWeek}`} />
                  <ReviewRow label={t('athleteForm.fields.jobDays', 'Working days')} value={DAYS.filter(d => p.jobDays.includes(d)).map(d => t(`athleteForm.days.${d.toLowerCase()}`, d)).join(', ')} />
                  <ReviewRow label={t('athleteForm.fields.trainingHours', 'Current training volume')} value={p.trainingHours && volumeLabel(p.trainingHours)} />
                  <ReviewRow label={t('athleteForm.fields.trainingLocations', 'Where you train')} value={p.trainingLocations && placeLabel(p.trainingLocations)} />
                  <ReviewRow label={t('athleteForm.sections.travel', 'Upcoming travel')} value={[formatDate(p.travelDate), p.travelDuration.trim()].filter(Boolean).join(', ')} />
                </ReviewCard>
                <ReviewCard title={stepTitles.injuries} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('injuries')}>
                  {injuries.length
                    ? injuries.map((inj, i) => (
                        <ReviewRow
                          key={i}
                          label={inj.status === 'Healed' ? t('athleteForm.injuryStatus.healed', 'Healed') : t('athleteForm.injuryStatus.injured', 'Still injured')}
                          value={[inj.type === 'Other (describe)' ? inj.typeOther : inj.type, inj.bodyPart].filter(Boolean).join(' · ')}
                        />
                      ))
                    : <ReviewEmpty>{t('athleteForm.empty.injuries', 'No injuries added.')}</ReviewEmpty>}
                </ReviewCard>
                <ReviewCard title={stepTitles.goals} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('goals')}>
                  {goals.length
                    ? goals.map((g, i) => <ReviewRow key={i} label={t(`athleteForm.goalStatus.${g.status.toLowerCase()}`, g.status)} value={[g.description, g.achieveBy && `${t('athleteForm.by', 'by')} ${formatDate(g.achieveBy)}`].filter(Boolean).join(' ')} />)
                    : <ReviewEmpty>{t('athleteForm.empty.goals', 'No goals added.')}</ReviewEmpty>}
                </ReviewCard>
                <ReviewCard title={stepTitles.competitions} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('competitions')}>
                  {competitions.length
                    ? competitions.map((c, i) => <ReviewRow key={i} label={formatDate(c.date)} value={[c.name, c.location].filter(Boolean).join(' · ')} />)
                    : <ReviewEmpty>{t('athleteForm.empty.competitions', 'No competitions added.')}</ReviewEmpty>}
                </ReviewCard>
                <ReviewCard title={stepTitles.contact} editLabel={t('athleteForm.edit', 'Edit')} onEdit={() => goTo('contact')}>
                  <ReviewRow label={t('athleteForm.fields.email', 'Email')} value={contact.email.trim()} />
                  <ReviewRow label={t('athleteForm.fields.phone', 'Phone')} value={contact.phone.trim()} />
                  <ReviewRow label={t('athleteForm.fields.messengers', 'Messengers you use')} value={MESSENGERS.filter(m => contact.messengers.includes(m)).join(', ')} />
                </ReviewCard>

                <div className="flex flex-col gap-1">
                  <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-relaxed" style={{ color: `${C.navy}cc` }}>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={e => setConsent(e.target.checked)}
                      aria-invalid={Boolean(err('consent'))}
                      className="mt-[3px] size-4 shrink-0 cursor-pointer"
                      style={{ accentColor: C.navy }}
                    />
                    <span>{t('athleteForm.consent', 'I agree that Monetiseur stores these details, including my injury history, and shares them with my coach to plan my training. If I am under 16, my parent or guardian agrees.')}</span>
                  </label>
                  {err('consent') && <p className="ps-7 text-sm" style={{ color: C.red }}>{errors.consent}</p>}
                </div>

                {status === 'error' && (
                  <p role="alert" className="rounded-[8px] px-4 py-3 text-center text-sm font-medium" style={{ backgroundColor: `${C.red}1a`, color: C.red }}>
                    {t('athleteForm.errors.submit', 'Something went wrong and your details were not sent. Please try again in a moment.')}
                  </p>
                )}
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {touched && hasErrors && key !== 'review' && (
          <p role="alert" className="mt-6 text-sm" style={{ color: C.red }}>
            {t('athleteForm.errors.fixAbove', 'Please fix the highlighted fields to continue.')}
          </p>
        )}

        {/* Controls: Monetiseur's pills. Back is the quiet outline control;
            the primary is navy, hovering to indigo, faded until the step is
            complete (as Log In is until both fields are filled). Pinned to
            the bottom of the screen so they stay in reach on long steps. */}
        <div data-form-footer className="fixed inset-x-0 bottom-0 z-20 bg-[#f8fafe]/90 px-5 pt-4 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md max-sm:bg-[#F3F2F6]/90 sm:px-10 sm:pt-5 sm:pb-4">
        {/* Progress: a full-width bar along the footer's top edge. */}
        <div
          role="progressbar"
          aria-label={t('athleteForm.progress', 'Form progress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-valuetext={t('athleteForm.stepOf', 'Step {{current}} of {{total}}', { current: step + 1, total: STEPS.length })}
          className="absolute inset-x-0 top-0 h-1"
          style={{ backgroundColor: 'rgba(7,2,51,0.1)' }}
        >
          <div className="h-full transition-[width] duration-300" style={{ width: `${progress}%`, backgroundColor: C.blue }} />
        </div>
        {/* Phones: one full-width row, Back and Continue sharing the space
            beside Voice equally.
            From `sm` up: Back on the left, Voice in the middle, Continue on
            the right; the empty cells keep Voice centred when Back is hidden. */}
        <div className="flex w-full items-center gap-3 sm:grid sm:grid-cols-[1fr_auto_1fr]">
          {step > 0 ? (
            <button
              type="button"
              onClick={back}
              disabled={status === 'sending'}
              className="flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 justify-self-start rounded-full bg-[#F8FAFD] px-4 sm:ps-4 sm:pe-6 text-base font-medium shadow-[inset_0_0_0_1px_rgba(7,2,51,0.2)] transition-colors hover:bg-[#eef2f8] disabled:cursor-not-allowed disabled:opacity-50"
              style={{ color: C.navy }}
            >
              <ChevronLeft className="size-4" />
              {t('athleteForm.back', 'Back')}
            </button>
          ) : <span className="max-sm:hidden" />}
          {key !== 'review' ? (
            <button
              type="button"
              onClick={() => { setVoiceOpen(true); setVoiceNote(null) }}
              disabled={status === 'sending'}
              aria-label={t('athleteForm.voice.open', 'Fill by voice')}
              title={t('athleteForm.voice.open', 'Fill by voice')}
              className="flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#fff1ec] text-base font-medium text-[#ff5a36] shadow-[inset_0_0_0_1px_#ff5a36] transition-colors hover:bg-[#ffe4da] max-sm:w-12 sm:ps-4 sm:pe-5"
            >
              <Mic className="size-5" />
              <span className="max-sm:hidden">{t('athleteForm.voice.short', 'Voice')}</span>
            </button>
          ) : <span className="max-sm:hidden" />}
          <button
            type="submit"
            disabled={status === 'sending'}
            className={`flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 justify-self-end rounded-full bg-[#070233] px-4 sm:w-auto sm:px-8 sm:min-w-[220px] text-base font-medium text-white transition-[background-color,opacity] hover:bg-[#170486] disabled:cursor-wait ${hasErrors && status !== 'sending' ? 'opacity-40' : 'opacity-100'}`}
          >
            {status === 'sending'
              ? <><Loader2 className="size-4 animate-spin" />{t('athleteForm.sending', 'Sending…')}</>
              : isLast
                ? t('athleteForm.submit', 'Submit')
                : t('athleteForm.next', 'Continue')}
          </button>
        </div>
        </div>
      </form>
    </SplitShell>
  )
}

// ── Shell ─────────────────────────────────────────────────────────────
// The product's sign-in shell (SplitAuthLayout) without its photo panel: one
// centred column under the red mark. On a phone, the navy band with the red
// glow and the mark, and the form on the grey sheet laid over it, rounded at
// the top; from `sm` up, the pale page with the mark centred above the form.

const LOGO_MASK = `url(${IMAGES.auth.logoWhite}) center / contain no-repeat`

// ── Voice fill ────────────────────────────────────────────────────────
// The browser records the athlete; the server (server/voice-fill.js) has
// OpenAI transcribe it, in whatever language they speak, and update the
// step's fields from it, starting from what's already filled in.

const VOICE_FILL_URL = '/api/athlete-form/voice-fill'

const VOICE_EXAMPLES: Record<Exclude<StepKey, 'review'>, string> = {
  about: '“I’m Jaan Tamm, born 14 March 2005. I do judo, for eight years now.”',
  body: '“I’m 1.78 metres and 73 kilos, I fight in the under-73 class, and I’m right-handed.”',
  work: '“I study at university, about 25 hours a week, Monday to Thursday.”',
  training: '“I train 12 hours a week at Kalev club in Tallinn. I fly to a camp in Japan on 5 January for two weeks.”',
  injuries: '“I sprained my left ankle last March landing a throw. It healed after six weeks of physio. My right shoulder still hurts when I lift, about 4 out of 10.”',
  goals: '“I want to win the national championship by June, and make the national team this year.”',
  competitions: '“Estonian Open on 10 February in Tallinn, two days. I want a medal and feel about 7 out of 10 ready.”',
  contact: '“My email is jaan dot tamm at gmail dot com, phone plus 372 5123 4567. I use WhatsApp and Telegram.”',
}

const BARS = 44 // bars in the equalizer
const BAR_MS = 70 // a new bar every…
const SPEECH_LEVEL = 0.035 // loudness that counts as talking (RMS, 0–1)
const SILENCE_MS = 3000 // stop this long after they stop talking
const MAX_RECORDING_MS = 120_000

// What the browser can record, in order of preference (Safari only does mp4).
function recorderType() {
  if (typeof MediaRecorder === 'undefined')
    return null
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type)) ?? ''
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

type VoicePhase = 'starting' | 'listening' | 'working' | 'error'

function VoiceRecorder({ step, example, current, onClose, onFilled }: {
  step: StepKey
  example: string
  current: object
  onClose: () => void
  onFilled: (fields: Record<string, unknown>, transcript: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const reduce = useReducedMotion()
  const [phase, setPhase] = useState<VoicePhase>('starting')
  const [error, setError] = useState<string | null>(null)
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: BARS }, () => 0))
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const dialog = useRef<HTMLDivElement>(null)
  const session = useRef<{ stop: (send: boolean) => void } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = () => { session.current?.stop(false); onClose() }
  // The latest props for the async recording code.
  const latest = useRef({ step, current, onFilled })
  latest.current = { step, current, onFilled }
  // Each recording gets a number; closing the dialog (or starting again) moves
  // it on, so a recording that's still starting or being filled in is dropped.
  const run = useRef(0)

  async function send(blob: Blob, type: string, mine: number) {
    setPhase('working')
    try {
      const res = await fetch(VOICE_FILL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: latest.current.step, audio: await toBase64(blob), mime: type, current: latest.current.current, today: TODAY }),
      })
      const body = await res.json().catch(() => null) as { ok?: boolean, error?: string, transcript?: string, fields?: Record<string, unknown> } | null
      if (mine !== run.current)
        return
      if (res.ok && body?.ok && body.fields) {
        latest.current.onFilled(body.fields, body.transcript ?? '')
        return
      }
      const code = body?.error
      setError(code === 'no_speech'
        ? t('athleteForm.voice.errors.noSpeech', 'We didn’t catch anything. Try again, a little closer to the microphone.')
        : code === 'rate_limited' || code === 'busy'
          ? t('athleteForm.voice.errors.busy', 'Too many requests right now. Wait a minute and try again.')
          : code === 'not_configured'
            ? t('athleteForm.voice.errors.off', 'Voice fill isn’t available right now. Please fill the fields in yourself.')
            : t('athleteForm.voice.errors.failed', 'We couldn’t process that. Try again, or fill the fields in yourself.'))
    }
    catch {
      setError(t('athleteForm.voice.errors.offline', 'No connection. Check your internet and try again.'))
    }
    setPhase('error')
  }

  async function record() {
    const mine = ++run.current
    setError(null)
    setPhase('starting')
    setBars(Array.from({ length: BARS }, () => 0))
    setElapsed(0)
    const type = recorderType()
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      setError(t('athleteForm.voice.errors.unsupported', 'Voice recording isn’t supported in this browser. Please fill the fields in yourself.'))
      setPhase('error')
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    }
    catch {
      setError(t('athleteForm.voice.errors.mic', 'Microphone access is blocked. Allow it in your browser settings and try again.'))
      setPhase('error')
      return
    }
    if (mine !== run.current) {
      stream.getTracks().forEach(track => track.stop())
      return
    }

    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }

    // Loudness for the equalizer and for noticing when they've finished.
    const audio = new AudioContext()
    const analyser = audio.createAnalyser()
    analyser.fftSize = 1024
    audio.createMediaStreamSource(stream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)

    const started = performance.now()
    let spoke = false
    let lastSound = started
    let lastBar = 0
    let peak = 0
    let frame = 0
    let done = false

    const stop = (sendIt: boolean) => {
      if (done)
        return
      done = true
      cancelAnimationFrame(frame)
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop())
        void audio.close()
        session.current = null
        if (sendIt && spoke)
          void send(new Blob(chunks, { type: recorder.mimeType || type }), recorder.mimeType || type, mine)
        else if (sendIt) {
          setError(t('athleteForm.voice.errors.noSpeech', 'We didn’t catch anything. Try again, a little closer to the microphone.'))
          setPhase('error')
        }
      }
      if (recorder.state !== 'inactive')
        recorder.stop()
      else
        recorder.onstop(new Event('stop'))
    }
    session.current = { stop }

    const tick = (now: number) => {
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const v of samples) sum += ((v - 128) / 128) ** 2
      const rms = Math.sqrt(sum / samples.length)
      peak = Math.max(peak, rms)
      if (rms > SPEECH_LEVEL) {
        spoke = true
        lastSound = now
      }
      if (now - lastBar >= BAR_MS) {
        const height = Math.min(1, peak * 6)
        setBars(list => [...list.slice(1), height])
        setLevel(height)
        setElapsed(now - started)
        peak = 0
        lastBar = now
      }
      if ((spoke && now - lastSound > SILENCE_MS) || now - started > MAX_RECORDING_MS)
        stop(true)
      else
        frame = requestAnimationFrame(tick)
    }

    recorder.start(250)
    setPhase('listening')
    frame = requestAnimationFrame(tick)
  }

  // Start listening as soon as the dialog opens; let go of the mic on close.
  useEffect(() => {
    void record()
    return () => {
      run.current++
      session.current?.stop(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Modal behaviour: lock page scroll, close on Escape, keep Tab inside, and
  // put focus back where it was afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape')
        closeRef.current()
      if (e.key === 'Tab' && dialog.current) {
        const items = [...dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled)')]
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [])

  const listening = phase === 'listening'
  const working = phase === 'working'
  const label = phase === 'starting'
    ? t('athleteForm.voice.starting', 'Starting the microphone')
    : listening
      ? t('athleteForm.voice.listening', 'AI listening')
      : working
        ? t('athleteForm.voice.working', 'Filling in your answers')
        : t('athleteForm.voice.stopped', 'Stopped')
  const glow = listening ? level : 0

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-6">
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-[#070233]/45 backdrop-blur-[2px]"
        onClick={() => { if (!working) closeRef.current() }}
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      />
      <motion.div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-hint`}
        // Phones: the whole screen. From `sm` up: a centred card.
        className="relative flex h-dvh w-full flex-col items-center overflow-y-auto px-6 pt-[max(64px,calc(env(safe-area-inset-top)+56px))] pb-[max(24px,env(safe-area-inset-bottom))] text-center sm:h-auto sm:max-h-[94dvh] sm:max-w-[460px] sm:rounded-[28px] sm:px-10 sm:pt-14 sm:pb-8 sm:shadow-[0_24px_64px_rgba(7,2,51,0.25)]"
        style={{ background: 'radial-gradient(120% 70% at 50% 52%, #ffe3d8 0%, #fff4ef 45%, #fffaf8 100%)' }}
        initial={reduce ? false : { opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: 40 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        {/* The product's close button: on phones its full-screen views' pale
            disc (SidePanelClose), from `sm` up its dialogs' bare cross that
            gets a ground on hover (ModalClose). */}
        <button
          type="button"
          onClick={() => closeRef.current()}
          aria-label={t('athleteForm.voice.close', 'Close')}
          className="absolute end-4 top-[max(16px,calc(env(safe-area-inset-top)+8px))] flex size-10 cursor-pointer items-center justify-center rounded-full bg-[#f4f5fa] transition-colors active:bg-[#e9eaf2] sm:end-5 sm:top-5 sm:size-9 sm:bg-transparent sm:hover:bg-[#070233]/5"
          style={{ color: C.navy }}
        >
          <X className="size-5 sm:size-6" />
        </button>

        <h2 id={`${id}-title`} className="text-[24px] leading-tight font-bold sm:text-[26px]" style={{ color: C.navy }}>
          {t('athleteForm.voice.title', 'Tell us in your own words')}
        </h2>
        <p id={`${id}-hint`} className="mt-3 max-w-[340px] text-[14px] leading-relaxed" style={{ color: MUTED }}>
          {t('athleteForm.voice.hint', 'Speak freely, in any language. When you stop talking, we fill in this step for you to check. For example:')}
          {' '}<span className="italic">{example}</span>
        </p>

        {/* The microphone, glowing with their voice. */}
        <div className="relative mt-6 flex size-[260px] shrink-0 items-center justify-center max-sm:mt-auto" aria-hidden="true">
          {[1, 0.78, 0.58].map((size, i) => (
            <motion.span
              key={size}
              className="absolute rounded-full"
              style={{ width: `${size * 100}%`, height: `${size * 100}%`, background: `radial-gradient(circle, rgba(255,90,54,${0.1 + i * 0.07}) 0%, rgba(255,90,54,${0.04 + i * 0.04}) 70%, transparent 100%)` }}
              animate={reduce
                ? undefined
                : working
                  ? { scale: [1, 1.05, 1], opacity: [0.7, 1, 0.7] }
                  : { scale: 1 + glow * (0.18 - i * 0.04), opacity: listening ? 0.75 + glow * 0.25 : 0.6 }}
              transition={working ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 } : { type: 'spring', stiffness: 260, damping: 18 }}
            />
          ))}
          <span
            className="absolute top-[18%] text-[12px] font-semibold tracking-[0.18em] uppercase"
            style={{ color: phase === 'error' ? C.red : MUTED }}
          >
            {label}{phase !== 'error' && <AnimatedDots />}
          </span>
          <motion.span
            className="relative flex size-[92px] items-center justify-center rounded-full text-white shadow-[0_12px_32px_rgba(255,90,54,0.45)]"
            style={{ background: 'linear-gradient(160deg, #ff9a6b 0%, #ff5a36 70%)' }}
            animate={reduce ? undefined : { scale: 1 + glow * 0.12 }}
            transition={{ type: 'spring', stiffness: 300, damping: 15 }}
          >
            {working ? <Loader2 className="size-9 animate-spin" /> : <Mic className="size-10" strokeWidth={2.2} />}
          </motion.span>
        </div>

        {/* Timer and equalizer: newest sound on the right. */}
        <span
          className="-mt-4 rounded-full px-5 py-1.5 text-[20px] font-medium tabular-nums"
          style={{ backgroundColor: 'rgba(7,2,51,0.06)', color: C.navy, ...SUPPORT_FONT }}
          aria-hidden="true"
        >
          {clock(elapsed)}
        </span>
        <div className="mt-5 flex h-16 w-full items-center justify-center gap-[3px]" aria-hidden="true">
          {bars.map((h, i) => (
            <span
              key={i}
              className="w-[3px] shrink-0 rounded-full transition-[height] duration-75"
              style={{
                height: `${Math.max(3, h * 64)}px`,
                backgroundColor: h === 0 ? 'rgba(7,2,51,0.25)' : i >= BARS - 10 && listening ? C.coral : 'rgba(7,2,51,0.55)',
              }}
            />
          ))}
        </div>

        <div className="mt-6 flex min-h-[92px] flex-col items-center justify-start" aria-live="polite">
          {phase === 'error'
            ? (
                <>
                  <p role="alert" className="max-w-[320px] text-[14px] leading-snug" style={{ color: C.red }}>{error}</p>
                  <button
                    type="button"
                    onClick={() => void record()}
                    data-autofocus
                    className="mt-4 flex h-11 cursor-pointer items-center gap-2 rounded-full bg-[#070233] px-6 text-[14px] font-medium text-white transition-colors hover:bg-[#170486]"
                  >
                    <Mic className="size-4" />
                    {t('athleteForm.voice.retry', 'Try again')}
                  </button>
                </>
              )
            : (
                <>
                  <button
                    type="button"
                    onClick={() => session.current?.stop(true)}
                    disabled={!listening}
                    data-autofocus
                    aria-label={t('athleteForm.voice.done', 'I’m done')}
                    className="flex size-14 cursor-pointer items-center justify-center rounded-full bg-[#070233]/8 transition-colors hover:bg-[#070233]/12 disabled:cursor-default disabled:opacity-40"
                    style={{ color: C.navy }}
                  >
                    <Square className="size-5 fill-current" />
                  </button>
                  <span className="mt-2 text-[13px]" style={{ color: MUTED }}>
                    {working
                      ? t('athleteForm.voice.wait', 'One moment…')
                      : t('athleteForm.voice.doneHint', 'Tap when you’re done, or just stop talking')}
                  </span>
                </>
              )}
        </div>

        <p className="mt-4 max-w-[340px] text-[11px] leading-snug max-sm:mt-auto max-sm:pt-4" style={{ color: MUTED }}>
          {t('athleteForm.voice.privacy', 'Your recording is processed by an AI service (OpenAI) to fill in this step. Nothing is saved until you submit the form.')}
        </p>
      </motion.div>
    </div>
  )
}

// “…” that fills in one dot at a time.
function AnimatedDots() {
  const reduce = useReducedMotion()
  if (reduce)
    return <>…</>
  return (
    <span className="inline-flex">
      {[0, 1, 2].map(i => (
        <motion.span key={i} animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}>.</motion.span>
      ))}
    </span>
  )
}

const HEADING_CLASS = 'text-center text-[30px] leading-[0.92] font-bold tracking-[-0.01em] uppercase sm:text-[38px]'

// The last view, after a successful submission: a success badge that pops in
// with two ripples and draws its tick, then the text rises in after it.
function SuccessView({ heading, body, contactLine }: { heading: ReactNode, body: string, contactLine: string }) {
  const reduce = useReducedMotion()
  const ease = [0.22, 1, 0.36, 1] as const
  const rise = (delay: number) => reduce
    ? {}
    : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, delay, ease } }
  return (
    <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
      <div className="relative flex size-28 items-center justify-center">
        {!reduce && [0, 1].map(i => (
          <motion.span
            key={i}
            aria-hidden="true"
            className="absolute inset-0 rounded-full"
            style={{ backgroundColor: C.success }}
            initial={{ scale: 0.6, opacity: 0.35 }}
            animate={{ scale: 1.9, opacity: 0 }}
            transition={{ duration: 1.6, delay: 0.35 + i * 0.45, ease: 'easeOut' }}
          />
        ))}
        <motion.span
          className="relative flex size-28 items-center justify-center rounded-full"
          style={{ backgroundColor: `${C.success}1a` }}
          initial={reduce ? false : { scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        >
          <motion.span
            className="flex size-[72px] items-center justify-center rounded-full"
            style={{ backgroundColor: C.success }}
            initial={reduce ? false : { scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.12 }}
          >
            <svg viewBox="0 0 24 24" className="size-9" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <motion.path
                d="M5 12.5l4.5 4.5L19 7.5"
                initial={reduce ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.45, delay: 0.4, ease: 'easeOut' }}
              />
            </svg>
          </motion.span>
        </motion.span>
      </div>

      <motion.h1 className={`mt-10 ${HEADING_CLASS}`} style={{ ...DISPLAY_FONT, color: C.navy }} {...rise(0.55)}>
        {heading}
      </motion.h1>
      <motion.p className="mt-5 max-w-[400px] text-[15px] leading-relaxed" style={{ color: `${C.navy}cc` }} {...rise(0.7)}>
        {body}
      </motion.p>
      {contactLine && (
        <motion.p className="mt-3 text-[13px]" style={{ color: `${C.navy}99` }} {...rise(0.82)}>
          {contactLine}
        </motion.p>
      )}
    </div>
  )
}

function SplitShell({ heading, intro, centered = false, children }: { heading?: ReactNode, intro?: ReactNode, centered?: boolean, children: ReactNode }) {
  return (
    <div
      className="flex min-h-dvh w-full flex-col bg-[#f8fafe] max-sm:bg-[#070233] max-sm:bg-[radial-gradient(ellipse_at_100%_0%,rgba(255,23,0,0.35),#170486_30%,transparent_70%)] max-sm:bg-[length:100%_140px] max-sm:bg-no-repeat"
      style={{ fontFamily: '\'Montserrat\', ui-sans-serif, system-ui, sans-serif' }}
    >
      {/* The mark, centred in the header in the brand red. The SVG is drawn
          white, so it is a mask over the red rather than a second file. */}
      <header className="flex justify-center pt-7 sm:pt-10">
        <a href="/" aria-label="Monetiseur" className="block">
          <span className="block aspect-[174/14] h-4 sm:h-5" style={{ backgroundColor: C.red, WebkitMask: LOGO_MASK, mask: LOGO_MASK }} />
        </a>
      </header>

      {/* The wizard keeps room at the bottom for its fixed button bar; the
          centred variant (success) has no bar, so it centres in the space. */}
      <main className={`flex flex-1 flex-col px-5 max-sm:mt-[33px] max-sm:rounded-t-[24px] max-sm:bg-[#F3F2F6] sm:px-10 ${centered ? 'justify-center py-12 sm:pb-24' : 'max-sm:pt-8 max-sm:pb-32 sm:pt-14 sm:pb-36'}`}>
        <div className="mx-auto flex w-full max-w-[520px] flex-col">
          {heading && <h1 className={HEADING_CLASS} style={{ ...DISPLAY_FONT, color: C.navy }}>{heading}</h1>}
          {intro && <p className="mx-auto mt-4 max-w-[420px] text-center text-[14px]" style={{ color: `${C.navy}cc` }}>{intro}</p>}
          <div className={heading ? 'mt-12' : ''}>{children}</div>
        </div>
      </main>
    </div>
  )
}

// Phones open on this: the product's hero banner, upright, under a navy veil, the
// mark at the top, the title centred on the screen, and Start at the bottom.
function WelcomeScreen({ heading, intro, start, note, onStart }: { heading: ReactNode, intro: string, start: string, note: string, onStart: () => void }) {
  const reduce = useReducedMotion()
  const rise = (delay: number) => (reduce
    ? {}
    : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] as const } })
  return (
    <div
      className="relative flex min-h-dvh w-full flex-col overflow-hidden bg-[#070233] px-6 pt-[max(32px,calc(env(safe-area-inset-top)+20px))] pb-[max(24px,env(safe-area-inset-bottom))] text-white"
      style={{ fontFamily: '\'Montserrat\', ui-sans-serif, system-ui, sans-serif' }}
    >
      <img alt="" src={IMAGES.auth.welcomeBg} className="absolute inset-0 size-full object-cover" />
      {/* A light veil: a touch darker at the top for the mark, and at the
          bottom so the note under Start reads on the pink. */}
      <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(7,2,51,0.35)_0%,rgba(7,2,51,0.1)_40%,rgba(7,2,51,0.1)_70%,rgba(7,2,51,0.45)_100%)]" />

      <div className="relative flex flex-1 flex-col">
        <motion.a href="/" aria-label="Monetiseur" className="block self-center" {...rise(0)}>
          <span className="block aspect-[174/14] h-4" style={{ backgroundColor: C.red, WebkitMask: LOGO_MASK, mask: LOGO_MASK }} />
        </motion.a>

        {/* The title and intro, centred in the space between the mark and Start. */}
        <div className="flex flex-1 flex-col justify-center py-10">
        <motion.h1 className="text-center text-[min(44px,calc((100vw-48px)/7.6))] leading-[0.95] [text-shadow:0_2px_24px_rgba(7,2,51,0.6)] font-bold tracking-[-0.01em] uppercase" style={DISPLAY_FONT} {...rise(0.1)}>
          {heading}
        </motion.h1>
        <motion.p className="mx-auto mt-5 max-w-[320px] text-center text-[16px] leading-relaxed text-white/90 [text-shadow:0_1px_12px_rgba(7,2,51,0.8)]" {...rise(0.2)}>
          {intro}
        </motion.p>
        </div>

        <motion.div {...rise(0.3)}>
          <button
            type="button"
            onClick={onStart}
            className="flex h-14 w-full cursor-pointer items-center justify-center rounded-full bg-white px-8 text-base font-semibold transition-colors active:bg-white/85"
            style={{ color: C.navy }}
          >
            {start}
          </button>
          <p className="mx-auto mt-4 max-w-[300px] text-center text-[13px] leading-snug text-white/70">{note}</p>
        </motion.div>
      </div>
    </div>
  )
}

// ── Repeating entries (injuries, goals, competitions) ─────────────────
// Each entry is a content card: 10px corners, the navy hairline, no shadow.

function EntryList<T>({ items, render, title, onAdd, onRemove, addLabel, emptyLabel, removeLabel }: {
  items: T[]
  render: (item: T, i: number) => ReactNode
  title: (i: number) => string
  onAdd: () => void
  onRemove: (i: number) => void
  addLabel: string
  emptyLabel: string
  removeLabel: string
}) {
  return (
    <>
      {items.length === 0 && (
        <p className="rounded-[10px] border border-dashed px-4 py-6 text-center text-[14px]" style={{ borderColor: 'rgba(7,2,51,0.2)', color: MUTED }}>
          {emptyLabel}
        </p>
      )}
      {items.map((item, i) => (
        <section key={i} className="flex flex-col gap-5 rounded-[10px] border bg-white p-4 sm:p-5" style={{ borderColor: HAIRLINE }} aria-label={title(i)}>
          <div className="flex items-center justify-between">
            <h3 className="text-[16px] font-bold" style={{ color: C.navy }}>{title(i)}</h3>
            <button
              type="button"
              onClick={() => onRemove(i)}
              className="flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-[rgba(7,2,51,0.05)]"
              style={{ color: MUTED }}
            >
              <Trash2 className="size-3.5" />
              {removeLabel}
            </button>
          </div>
          {render(item, i)}
        </section>
      ))}
      {items.length < MAX_ENTRIES && (
        <button
          type="button"
          onClick={onAdd}
          className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#2F9BFF]/10 px-6 text-[15px] font-semibold transition-colors hover:bg-[#2F9BFF]/[0.16]"
          style={{ color: C.blue }}
        >
          <Plus className="size-4" />
          {addLabel}
        </button>
      )}
    </>
  )
}

// ── Review ────────────────────────────────────────────────────────────

function ReviewCard({ title, editLabel, onEdit, children }: { title: string, editLabel: string, onEdit: () => void, children: ReactNode }) {
  return (
    <section className="rounded-[10px] border bg-white p-2" style={{ borderColor: HAIRLINE }}>
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <h3 className="text-[14px] font-bold" style={{ color: C.navy }}>{title}</h3>
        <button type="button" onClick={onEdit} className="cursor-pointer text-[13px] font-medium transition-colors hover:text-[#2088EC]" style={{ color: C.blue }}>
          {editLabel}
        </button>
      </div>
      <dl>{children}</dl>
    </section>
  )
}

function ReviewRow({ label, value }: { label: string, value: string }) {
  return (
    <div className="flex items-start gap-3 rounded-[8px] px-3 py-2">
      <dt className="w-[112px] shrink-0 pt-px text-[12px] font-semibold" style={{ ...SUPPORT_FONT, color: MUTED }}>{label}</dt>
      <dd className="min-w-0 flex-1 text-[14px] break-words whitespace-pre-line" style={{ color: C.navy }}>{value.trim() || '—'}</dd>
    </div>
  )
}

function ReviewEmpty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-[14px]" style={{ color: MUTED }}>{children}</p>
}

// ── Fields ────────────────────────────────────────────────────────────
// The product's floating-label field (styles/mtm-form.css). The optional tag
// and hint sit under the box in the support face, as small muted text.

interface FieldMeta {
  label: string
  error?: string
  hint?: string
  optionalLabel?: string
}

function FieldFoot({ id, error, hint, optionalLabel }: Omit<FieldMeta, 'label'> & { id: string }) {
  if (error)
    return <p id={`${id}-msg`} role="alert" className="mt-1 text-sm" style={{ color: C.red }}>{error}</p>
  if (!hint && !optionalLabel)
    return null
  return (
    <p id={`${id}-msg`} className="mt-1.5 px-1 text-[12px]" style={{ ...SUPPORT_FONT, color: MUTED }}>
      {optionalLabel && <span className="font-semibold">{optionalLabel}</span>}
      {optionalLabel && hint && ' · '}
      {hint}
    </p>
  )
}

function describedBy(id: string, { error, hint, optionalLabel }: Omit<FieldMeta, 'label'>) {
  return error || hint || optionalLabel ? `${id}-msg` : undefined
}

function TextField({ label, error, hint, optionalLabel, suffix, onValue, ...props }: FieldMeta & { suffix?: string, onValue: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  const id = useId()
  // Dates get the app's own calendar rather than the browser's.
  if (props.type === 'date') {
    return (
      <div>
        <DateField
          label={label}
          error={error}
          describedBy={describedBy(id, { error, hint, optionalLabel })}
          value={String(props.value ?? '')}
          onValue={onValue}
          min={typeof props.min === 'string' ? props.min : undefined}
          max={typeof props.max === 'string' ? props.max : undefined}
        />
        <FieldFoot id={id} error={error} hint={hint} optionalLabel={optionalLabel} />
      </div>
    )
  }
  return (
    <div>
      <div className="mtm-field">
        <label htmlFor={id}>{label}</label>
        <input id={id} placeholder=" " aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { error, hint, optionalLabel })} {...props} onChange={e => onValue(e.target.value)} />
        {suffix && <span className="mtm-field-suffix" aria-hidden="true">{suffix}</span>}
      </div>
      <FieldFoot id={id} error={error} hint={hint} optionalLabel={optionalLabel} />
    </div>
  )
}

function AreaField({ label, error, hint, optionalLabel, onValue, ...props }: FieldMeta & { onValue: (v: string) => void } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'>) {
  const id = useId()
  return (
    <div>
      <div className="mtm-field">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} placeholder=" " aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { error, hint, optionalLabel })} {...props} onChange={e => onValue(e.target.value)} />
      </div>
      <FieldFoot id={id} error={error} hint={hint} optionalLabel={optionalLabel} />
    </div>
  )
}

function SelectField({ label, error, hint, optionalLabel, value, onValue, options }: FieldMeta & { value: string, onValue: (v: string) => void, options: { value: string, label: string }[] }) {
  const id = useId()
  return (
    <div>
      <SelectPicker label={label} error={error} describedBy={describedBy(id, { error, hint, optionalLabel })} value={value} onValue={onValue} options={options} />
      <FieldFoot id={id} error={error} hint={hint} optionalLabel={optionalLabel} />
    </div>
  )
}

// A bold-ish label above a custom control, as the app's custom dropdowns and
// date field keep theirs.
function GroupLabel({ id, label, optionalLabel }: { id: string, label: string, optionalLabel?: string }) {
  return (
    <span id={id} className="mb-2 block px-1 text-[12px]" style={{ color: 'rgba(7,2,51,0.7)' }}>
      {label}
      {optionalLabel && <span className="ms-1.5" style={{ ...SUPPORT_FONT, color: MUTED }}>· {optionalLabel}</span>}
    </span>
  )
}

function SectionLabel({ children, hint }: { children: ReactNode, hint?: string }) {
  return (
    <div className="border-t pt-4" style={{ borderColor: HAIRLINE }}>
      <h3 className="text-[14px] font-bold" style={{ color: C.navy }}>{children}</h3>
      {hint && <p className="mt-0.5 text-[12px]" style={{ ...SUPPORT_FONT, color: MUTED }}>{hint}</p>}
    </div>
  )
}

const TILE_BASE = 'flex cursor-pointer items-center justify-center gap-2 border text-[14px] transition-colors'
const tileState = (selected: boolean, error?: boolean) => selected
  ? 'border-[#ff5a36] bg-[#fff1ec] font-semibold text-[#ff5a36]'
  : `bg-white font-medium text-[#070233] hover:border-[rgba(7,2,51,0.4)] ${error ? 'border-[#ff1700]' : 'border-[rgba(7,2,51,0.15)]'}`

// A single choice drawn as the product's option rows: white boxes with the
// field hairline; the chosen one in the coral accent on its pale coral
// ground, semibold, with a check.
function ChoiceGroup({ label, error, optionalLabel, value, onValue, options, columns = 2 }: {
  label: string
  error?: string
  optionalLabel?: string
  value: string
  onValue: (v: string) => void
  options: { value: string, label: string }[]
  columns?: 2 | 3
}) {
  const id = useId()
  return (
    <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-msg` : undefined}>
      <GroupLabel id={`${id}-label`} label={label} optionalLabel={optionalLabel} />
      <div className={`grid gap-3 ${columns === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {options.map((opt) => {
          const selected = value === opt.value
          return (
            <button key={opt.value} type="button" role="radio" aria-checked={selected} onClick={() => onValue(opt.value)} className={`${TILE_BASE} h-[53px] justify-start rounded-[8px] px-4 text-start ${tileState(selected, Boolean(error))}`}>
              {/* A round mark, as one choice of several: empty until picked. */}
              <span aria-hidden="true" className={`flex size-[18px] shrink-0 items-center justify-center rounded-full border ${selected ? 'border-[#ff5a36] bg-[#ff5a36] text-white' : 'border-[rgba(7,2,51,0.3)] bg-white'}`}>
                {selected && <Check className="size-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 truncate">{opt.label}</span>
            </button>
          )
        })}
      </div>
      {error && <p id={`${id}-msg`} role="alert" className="mt-1 text-sm" style={{ color: C.red }}>{error}</p>}
    </div>
  )
}

// Several choices from a list, as checkable option tiles, one per row.
function MultiChoice({ label, optionalLabel, options, value, onValue }: {
  label: string
  optionalLabel?: string
  options: readonly string[]
  value: string[]
  onValue: (v: string[]) => void
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <GroupLabel id={`${id}-label`} label={label} optionalLabel={optionalLabel} />
      <div className="grid grid-cols-1 gap-3">
        {options.map((opt) => {
          const selected = value.includes(opt)
          return (
            <button
              key={opt}
              type="button"
              role="checkbox"
              aria-checked={selected}
              onClick={() => onValue(selected ? value.filter(x => x !== opt) : [...value, opt])}
              className={`${TILE_BASE} h-[53px] justify-start rounded-[8px] px-4 text-start ${tileState(selected)}`}
            >
              <span aria-hidden="true" className={`flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border ${selected ? 'border-[#ff5a36] bg-[#ff5a36] text-white' : 'border-[rgba(7,2,51,0.3)] bg-white'}`}>
                {selected && <Check className="size-3" strokeWidth={3} />}
              </span>
              {opt}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Days of the week as pill toggles (multi-select).
function DayPicker({ label, optionalLabel, value, onValue, dayLabel }: {
  label: string
  optionalLabel?: string
  value: string[]
  onValue: (v: string[]) => void
  dayLabel: (d: string) => string
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <GroupLabel id={`${id}-label`} label={label} optionalLabel={optionalLabel} />
      <div className="grid grid-cols-7 gap-1.5">
        {DAYS.map((d) => {
          const selected = value.includes(d)
          return (
            <button
              key={d}
              type="button"
              aria-pressed={selected}
              onClick={() => onValue(selected ? value.filter(x => x !== d) : [...value, d])}
              className={`${TILE_BASE} h-11 rounded-full px-0 text-[13px] ${tileState(selected)}`}
            >
              {dayLabel(d)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// A 1–10 rating (pain, readiness), as the product's daily report draws one
// (Monetiseur Talent Management: components/recovery/DailyReportForm.tsx,
// ScaleInput): the label with the value read out beside it, and
// - phones: a gradient track with a thumb to drag, red always at the worse
//   end, and the two ends' meanings under it;
// - computers: a row of number buttons, the chosen one blue.
// Optional, so the chosen value can be taken back: Clear on a phone,
// clicking it again on a computer.
const SCALE_THUMB_PX = 20

function scaleGradient(higherIsWorse: boolean) {
  const stops = higherIsWorse
    ? '#10b981 0%, #f59e0b 50%, #ef4444 100%'
    : '#ef4444 0%, #f59e0b 50%, #10b981 100%'
  return `linear-gradient(90deg, ${stops})`
}

function Scale({ label, optionalLabel, value, onValue, low, high, higherIsWorse = false }: {
  label: string
  optionalLabel?: string
  value: number | null
  onValue: (v: number | null) => void
  /** What 1 and 10 mean, e.g. "1 = None" / "10 = Extreme". */
  low: string
  high: string
  /** True when 10 is the bad end (pain), so the track runs green → red. */
  higherIsWorse?: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const answered = value !== null
  const pct = answered ? ((value - 1) / 9) * 100 : 0
  // Nudged inward so the thumb stays wholly on the track at both ends.
  const thumbLeft = `calc(${pct}% + ${(0.5 - pct / 100) * SCALE_THUMB_PX}px)`

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
        <span id={`${id}-label`} className="text-[14px] font-semibold" style={{ color: C.navy }}>
          {label}
          {optionalLabel && <span className="ms-1.5 text-[12px] font-normal" style={{ ...SUPPORT_FONT, color: MUTED }}>· {optionalLabel}</span>}
        </span>
        <span className="flex shrink-0 items-baseline gap-2 sm:hidden">
          {answered && (
            <button type="button" onClick={() => onValue(null)} className="cursor-pointer text-[12px] font-medium underline-offset-2 hover:underline" style={{ color: MUTED }}>
              {t('athleteForm.picker.clear', 'Clear')}
            </button>
          )}
          <span className="text-[14px] font-bold tabular-nums" style={{ color: C.navy }}>{value ?? '–'}/10</span>
        </span>
      </div>

      {/* Phones: drag the thumb along the gradient. */}
      <div className="sm:hidden">
        <div className="relative flex h-10 items-center">
          <div className="h-2 w-full rounded-full" style={{ background: scaleGradient(higherIsWorse) }} />
          {/* Always drawn so there is a thumb to grab; faded while unanswered,
              so resting at 1 doesn't read as an answer of 1. */}
          <span
            className={`pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(7,2,51,0.35)] ${answered ? '' : 'opacity-30'}`}
            style={{ left: thumbLeft, backgroundColor: C.navy }}
          />
          {/* The real control, transparent over the drawn track: dragging,
              arrow keys and the slider role come from the native input. */}
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={value ?? 1}
            aria-labelledby={`${id}-label`}
            aria-valuetext={answered ? `${value}/10` : t('athleteForm.notAnswered', 'Not answered')}
            onChange={e => onValue(Number(e.target.value))}
            // A tap at 1 on an unanswered track changes nothing, so no change
            // event fires: record the tapped value here.
            onClick={(e) => {
              if (!answered)
                onValue(Number(e.currentTarget.value))
            }}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
        <div className="flex justify-between gap-2 px-0.5 text-[12px]" style={{ ...SUPPORT_FONT, color: MUTED }}>
          <span>{low}</span>
          <span className="text-end">{high}</span>
        </div>
      </div>

      {/* Computers: the row of buttons, precise enough for a pointer. */}
      <div role="radiogroup" aria-labelledby={`${id}-label`} className="flex gap-1 max-sm:hidden">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
          const selected = value === n
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`${n} / 10`}
              onClick={() => onValue(selected ? null : n)}
              className={`flex h-[38px] min-w-0 flex-1 cursor-pointer items-center justify-center rounded-[8px] border text-[13px] font-medium transition-colors ${selected ? 'text-white' : 'border-[#e5e7eb] bg-white hover:border-[#2F9BFF]/50'}`}
              style={selected ? { borderColor: C.blue, backgroundColor: C.blue } : { color: C.navy }}
            >
              {n}
            </button>
          )
        })}
      </div>
      <p className="mt-1 px-1 text-[12px] max-sm:hidden" style={{ ...SUPPORT_FONT, color: MUTED }}>{low}, {high}</p>
    </div>
  )
}
