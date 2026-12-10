import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

/*
 * The product app's own date field and selector, for the athlete form, so
 * the form picks dates and options the way the app the athlete signs in to
 * does. Ported from Monetiseur Talent Management:
 *   - DateCalendar: frontend/src/components/shared/DateInput.tsx
 *   - the option rows: @mtm/ui patterns/select-options.tsx and its callers
 *   - BottomSheet: @mtm/ui patterns/mobile-bottom-sheet.tsx
 * The app builds its sheet on Radix Dialog, which this site doesn't carry,
 * so the sheet here does the same jobs by hand: portal, scroll lock, Escape,
 * focus kept inside and handed back to the field.
 *
 * Both fields keep the form's `mtm-field` box (src/styles/mtm-form.css):
 * the trigger is a button drawn as that box, the label inside it while
 * empty. On a phone the choices open in a bottom sheet; on a computer in a
 * white card under the field, portalled and fixed so nothing clips it.
 */

const NAVY = '#070233'
const BLUE = '#2F9BFF'
const BORDER = '#E4E9F1'
const HAIRLINE = 'rgba(7,2,51,0.08)'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

// True below the `sm` breakpoint (640px), following the window as it resizes.
const PHONE_QUERY = '(max-width: 639.98px)'
export function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches)
  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY)
    const update = () => setPhone(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return phone
}

// ── Dates ─────────────────────────────────────────────────────────────

const ISO = /^\d{4}-\d{2}-\d{2}$/

function toIso(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function fromIso(iso: string): Date | null {
  if (!ISO.test(iso))
    return null
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

interface FieldProps {
  label: string
  error?: string
  /** The id of the message under the field, for aria-describedby. */
  describedBy?: string
}

/** Where a desktop panel sits: under the field, or above it when there's no room below. */
function placeUnder(trigger: HTMLElement, height: number, width: number) {
  const r = trigger.getBoundingClientRect()
  const floor = document.querySelector('[data-form-footer]')?.getBoundingClientRect().top ?? window.innerHeight
  const below = r.bottom + 6
  const top = below + height > floor && r.top - 6 - height > 0
    ? r.top - 6 - height
    : below
  const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
  return { top, left }
}

/**
 * Where a desktop options list sits, as the app's SelectOptions places it:
 * under the field, as tall as the room down to the form's bottom bar allows
 * (up to 360px); above it instead when there is more room there.
 */
function placeList(trigger: HTMLElement) {
  const r = trigger.getBoundingClientRect()
  // The form's fixed bottom bar (progress and buttons) is off limits.
  const floor = document.querySelector('[data-form-footer]')?.getBoundingClientRect().top ?? window.innerHeight
  const gap = 4
  const edge = 12
  const below = floor - r.bottom - gap - edge
  const above = r.top - gap - edge
  const up = below < 200 && above > below
  const maxHeight = Math.min(360, Math.max(120, up ? above : below))
  const left = Math.max(edge, Math.min(r.left, window.innerWidth - r.width - edge))
  return up
    ? { bottom: window.innerHeight - r.top + gap, left, width: r.width, maxHeight }
    : { top: r.bottom + gap, left, width: r.width, maxHeight }
}

/**
 * Closes a desktop panel on a press outside it and its field, on Escape, and
 * when the page underneath scrolls or resizes (it would float off its field).
 */
function usePanelDismiss(open: boolean, refs: React.RefObject<HTMLElement | null>[], close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open)
      return
    const inside = (target: EventTarget | null) => refs.some(r => r.current?.contains(target as Node))
    const onDown = (e: PointerEvent) => {
      if (!inside(e.target))
        latest.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape')
        return
      e.preventDefault()
      e.stopPropagation()
      latest.current()
    }
    const onMove = (e: Event) => {
      if (!inside(e.target))
        latest.current()
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
    // The refs are stable objects; `latest` carries the newest close.
  }, [open])
}

/**
 * A date field with the app's calendar instead of the browser's. `value` and
 * `onValue` speak ISO (YYYY-MM-DD); clearing gives ''.
 */
export function DateField({ label, error, describedBy, value, onValue, min, max }: FieldProps & {
  value: string
  onValue: (v: string) => void
  min?: string
  max?: string
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [openCount, setOpenCount] = useState(0)
  const [pos, setPos] = useState<{ top: number, left: number } | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }, [])
  usePanelDismiss(open && !phone, [panelRef, triggerRef], close)

  const selected = fromIso(value)
  const pick = (iso: string) => {
    onValue(iso)
    close()
  }

  const toggle = () => {
    // A fresh calendar each time it opens, on the field's month.
    setOpenCount(n => n + 1)
    if (!open && triggerRef.current)
      setPos(placeUnder(triggerRef.current, 380, 304))
    setOpen(o => !o)
  }

  const shown = selected
    ? selected.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })
    : ''
  const title = t('athleteForm.picker.chooseDate', 'Choose a date')

  const calendar = <DateCalendar key={openCount} value={value} min={min} max={max} onPick={pick} autoFocus />

  return (
    <div className="mtm-field" data-empty={selected ? 'false' : 'true'}>
      <label id={`${id}-label`} htmlFor={id}>{label}</label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={describedBy}
        className="mtm-picker"
      >
        <span id={`${id}-value`} className="truncate">{shown}</span>
        <CalendarDays className="size-[18px] shrink-0" style={{ color: NAVY }} aria-hidden="true" />
      </button>

      {phone
        ? (
            <BottomSheet open={open} onClose={close} title={title}>
              <div className="px-6 pt-1 pb-6 [&_.cal-day]:size-10 [&_.cal-day]:text-[15px]" style={{ color: NAVY }}>
                {calendar}
              </div>
            </BottomSheet>
          )
        : open && pos && createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={title}
            className="fixed z-[9999] w-[304px] rounded-[16px] border bg-white p-4 shadow-[0_16px_40px_rgba(7,2,51,0.18)]"
            style={{ top: pos.top, left: pos.left, borderColor: HAIRLINE, color: NAVY }}
          >
            {calendar}
          </div>,
          document.body,
        )}
    </div>
  )
}

/**
 * The calendar on its own: the month with its arrows and a year pill that
 * opens the years, Monday-first day discs, today ringed in blue, the chosen
 * day in navy, out-of-range days faded, and Clear / Today at the foot.
 *
 * The days are a roving-tabindex grid: the arrows move a day / a week, Home /
 * End to the week's ends, PageUp / PageDown a month (with Shift, a year), and
 * Enter / Space pick.
 */
export function DateCalendar({ value, min, max, onPick, autoFocus = false }: {
  value: string
  min?: string
  max?: string
  onPick: (iso: string) => void
  autoFocus?: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const minDate = min ? fromIso(min) : null
  const maxDate = max ? fromIso(max) : null
  // Opens on the chosen day's month; with none, on today's, kept inside the bounds.
  const [month, setMonth] = useState<Date>(() => {
    const start = fromIso(value) ?? (maxDate && maxDate < new Date() ? maxDate : minDate && minDate > new Date() ? minDate : new Date())
    return new Date(start.getFullYear(), start.getMonth(), 1)
  })
  const [view, setView] = useState<'days' | 'years'>('days')
  const yearsRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  // Set by a key press, so only keyboard moves pull the focus along.
  const moveFocus = useRef(autoFocus)
  const todayIso = toIso(new Date())

  const weekdays = useMemo(() => {
    // 2024-01-01 was a Monday.
    return Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2))
  }, [locale])

  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const offset = (first.getDay() + 6) % 7 // Monday-first
    return Array.from({ length: 42 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i))
  }, [month])

  // Years on offer: the field's bounds, else a century back to a decade ahead.
  const thisYear = new Date().getFullYear()
  const firstYear = Math.min(minDate?.getFullYear() ?? thisYear - 100, month.getFullYear())
  const lastYear = Math.max(maxDate?.getFullYear() ?? thisYear + 10, month.getFullYear())
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i)

  // The years open on the one on show, centred in their own scroll.
  useEffect(() => {
    if (view !== 'years')
      return
    const box = yearsRef.current
    const chosen = box?.querySelector<HTMLElement>('[data-year-current="true"]')
    if (box && chosen)
      box.scrollTop = chosen.offsetTop - box.clientHeight / 2 + chosen.offsetHeight / 2
  }, [view])

  const outOfRange = (d: Date) => (minDate !== null && d < minDate) || (maxDate !== null && d > maxDate)
  const inMonth = (d: Date) => d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth()

  // The grid's one tab stop: the day the keyboard is on, else the chosen day,
  // today, or the month's first pickable day.
  const tabStop = (() => {
    const usable = (d: Date | null) => d !== null && inMonth(d) && !outOfRange(d)
    const hit = [focused ? fromIso(focused) : null, fromIso(value), fromIso(todayIso)].find(usable)
    if (hit)
      return toIso(hit)
    const first = days.find(d => inMonth(d) && !outOfRange(d))
    return first ? toIso(first) : null
  })()

  useEffect(() => {
    if (!moveFocus.current || view !== 'days')
      return
    moveFocus.current = false
    if (tabStop)
      gridRef.current?.querySelector<HTMLElement>(`[data-day="${tabStop}"]`)?.focus({ preventScroll: true })
  }, [tabStop, view])

  const onGridKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const from = tabStop ? fromIso(tabStop) : null
    if (!from)
      return
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const y = from.getFullYear()
    const m = from.getMonth()
    const d = from.getDate()
    const weekday = (from.getDay() + 6) % 7
    // A month or a year on keeps the day, short of the month's end.
    const monthsOn = (n: number) => new Date(y, m + n, Math.min(d, new Date(y, m + n + 1, 0).getDate()))
    const dir = rtl ? -1 : 1
    const months = e.shiftKey ? 12 : 1
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => new Date(y, m, d - dir),
      ArrowRight: () => new Date(y, m, d + dir),
      ArrowUp: () => new Date(y, m, d - 7),
      ArrowDown: () => new Date(y, m, d + 7),
      Home: () => new Date(y, m, d - weekday),
      End: () => new Date(y, m, d + 6 - weekday),
      PageUp: () => monthsOn(-months),
      PageDown: () => monthsOn(months),
    }
    if (!(e.key in moves))
      return
    let to = moves[e.key]()
    e.preventDefault()
    if (minDate && to < minDate)
      to = minDate
    if (maxDate && to > maxDate)
      to = maxDate
    if (toIso(to) === tabStop)
      return
    moveFocus.current = true
    setFocused(toIso(to))
    if (!inMonth(to))
      setMonth(new Date(to.getFullYear(), to.getMonth(), 1))
  }

  const roundBtn = 'flex size-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-[#ebf0f8]'

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <p className="text-[15px] font-bold capitalize">{month.toLocaleDateString(locale, { month: 'long' })}</p>
          <button
            type="button"
            onClick={() => setView(v => (v === 'years' ? 'days' : 'years'))}
            aria-expanded={view === 'years'}
            aria-label={t('athleteForm.picker.chooseYear', 'Choose a year')}
            className="flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-[14px] font-bold tabular-nums transition-colors"
            style={view === 'years'
              ? { borderColor: NAVY, backgroundColor: NAVY, color: '#fff' }
              : { borderColor: BORDER }}
          >
            {month.getFullYear()}
            <ChevronDown className={cx('size-3.5 transition-transform', view === 'years' && 'rotate-180')} />
          </button>
        </div>
        <div className={cx('flex items-center gap-1', view === 'years' && 'invisible')}>
          <button type="button" aria-label={t('athleteForm.picker.previous', 'Previous month')} onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className={roundBtn} style={{ borderColor: BORDER }}>
            <ChevronLeft className="size-4 rtl:rotate-180" />
          </button>
          <button type="button" aria-label={t('athleteForm.picker.next', 'Next month')} onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className={roundBtn} style={{ borderColor: BORDER }}>
            <ChevronRight className="size-4 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {view === 'years' && (
        <div ref={yearsRef} className="relative grid h-[264px] grid-cols-4 content-start gap-1.5 overflow-y-auto" style={{ overscrollBehavior: 'contain' }}>
          {years.map((y) => {
            const isCurrent = y === month.getFullYear()
            const blocked = (minDate !== null && y < minDate.getFullYear()) || (maxDate !== null && y > maxDate.getFullYear())
            return (
              <button
                key={y}
                type="button"
                disabled={blocked}
                data-year-current={isCurrent}
                onClick={() => {
                  setMonth(m => new Date(y, m.getMonth(), 1))
                  setView('days')
                }}
                className={cx(
                  'h-10 cursor-pointer rounded-full text-[14px] tabular-nums transition-colors',
                  isCurrent ? 'font-semibold text-white' : 'hover:bg-[#ebf0f8]',
                  !isCurrent && y === thisYear && 'font-semibold ring-1 ring-inset',
                  blocked && 'cursor-not-allowed opacity-30 hover:bg-transparent',
                )}
                style={isCurrent
                  ? { backgroundColor: NAVY }
                  : y === thisYear ? { color: BLUE, ['--tw-ring-color' as string]: BLUE } : undefined}
              >
                {y}
              </button>
            )
          })}
        </div>
      )}

      {/* Rows are `contents`, so the cells stay items of the one 7-column grid. */}
      <div
        ref={gridRef}
        role="grid"
        aria-label={month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
        onKeyDown={onGridKey}
        className={cx('grid grid-cols-7 gap-1 text-center', view === 'years' && 'hidden')}
      >
        <div role="row" className="contents">
          {weekdays.map(w => (
            <span key={w} role="columnheader" className="py-1 font-[Inter] text-[11px] font-semibold uppercase" style={{ color: 'rgba(7,2,51,0.6)' }}>{w}</span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, row) => days.slice(row * 7, row * 7 + 7)).map(week => (
          <div key={toIso(week[0])} role="row" className="contents">
            {week.map((d) => {
              const iso = toIso(d)
              const isSelected = iso === value
              const isToday = iso === todayIso
              const blocked = outOfRange(d)
              return (
                <div key={iso} role="gridcell" aria-selected={isSelected} aria-disabled={blocked || undefined} aria-label={d.toLocaleDateString(locale, { dateStyle: 'full' })}>
                  <button
                    type="button"
                    data-day={iso}
                    disabled={blocked}
                    tabIndex={iso === tabStop ? 0 : -1}
                    onClick={() => {
                      setFocused(iso)
                      onPick(iso)
                    }}
                    aria-pressed={isSelected}
                    aria-current={isToday ? 'date' : undefined}
                    className={cx(
                      'cal-day mx-auto flex size-9 cursor-pointer items-center justify-center rounded-full text-[13px] transition-colors',
                      isSelected ? 'font-semibold text-white' : 'hover:bg-[#ebf0f8]',
                      !isSelected && isToday && 'font-semibold ring-1 ring-inset',
                      blocked && 'cursor-not-allowed opacity-30 hover:bg-transparent',
                    )}
                    style={isSelected
                      ? { backgroundColor: NAVY }
                      : isToday
                        ? { color: BLUE, ['--tw-ring-color' as string]: BLUE }
                        : { color: inMonth(d) ? NAVY : 'rgba(7,2,51,0.35)' }}
                  >
                    {d.getDate()}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between border-t pt-3" style={{ borderColor: HAIRLINE }}>
        <button type="button" onClick={() => onPick('')} className="cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[#ebf0f8]" style={{ color: 'rgba(7,2,51,0.6)' }}>
          {t('athleteForm.picker.clear', 'Clear')}
        </button>
        <button type="button" disabled={outOfRange(new Date(new Date().setHours(0, 0, 0, 0)))} onClick={() => onPick(todayIso)} className="cursor-pointer rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors hover:bg-[#2F9BFF]/10 disabled:cursor-not-allowed disabled:opacity-40" style={{ color: BLUE }}>
          {t('athleteForm.picker.today', 'Today')}
        </button>
      </div>
    </>
  )
}

// ── Selector ──────────────────────────────────────────────────────────

export interface Option {
  value: string
  label: string
}

/**
 * A selector drawn as the form's field box with a chevron; its options open
 * as the app's list: 8px rows, a faint navy hover, the chosen one coral on
 * peach. As the app's selectors, it carries no label tag — the label is the
 * placeholder while empty, and stays for screen readers.
 */
type SelectValue =
  | { multiple?: false, value: string, onValue: (v: string) => void }
  | { multiple: true, value: string[], onValue: (v: string[]) => void }

/**
 * One option, or with `multiple` any number: then each row carries a
 * checkbox, a tap ticks or unticks it and the list stays open, and the
 * field shows the picked ones in the options' order.
 */
export function SelectPicker(props: FieldProps & SelectValue & { options: Option[] }) {
  const { label, error, describedBy, options } = props
  const { t } = useTranslation()
  const isSelected = (v: string) => (props.multiple ? props.value.includes(v) : props.value === v)
  const phone = usePhone()
  const id = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top?: number, bottom?: number, left: number, width: number, maxHeight: number } | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }, [])
  usePanelDismiss(open && !phone, [panelRef, triggerRef], close)

  // The chosen option in view and focused, or the first one, when it opens.
  useEffect(() => {
    if (!open)
      return
    const frame = requestAnimationFrame(() => {
      const list = listRef.current
      const target = list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]')
      target?.scrollIntoView({ block: 'center' })
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [open])

  const chosen = options.filter(o => isSelected(o.value))
  const pick = (v: string) => {
    if (props.multiple) {
      props.onValue(options.filter(o => isSelected(o.value) !== (o.value === v)).map(o => o.value))
      return
    }
    props.onValue(v)
    close()
  }

  // Up / Down move between options, Home / End to the ends.
  const onListKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key]
    if (next === undefined)
      return
    e.preventDefault()
    items[Math.max(0, Math.min(items.length - 1, next))]?.focus()
  }

  const list = (
    <div ref={listRef} role="listbox" aria-label={label} aria-multiselectable={props.multiple || undefined} onKeyDown={onListKey} className="flex flex-col">
      {options.map((o) => {
        const on = isSelected(o.value)
        return (
          <button
            key={o.value}
            type="button"
            role="option"
            aria-selected={on}
            onClick={() => pick(o.value)}
            className={cx(
              'flex w-full cursor-pointer items-center gap-3 rounded-[8px] px-3 py-2.5 text-start text-[14px] font-normal transition-colors hover:bg-[rgba(7,2,51,0.05)] focus-visible:bg-[rgba(7,2,51,0.05)] focus-visible:outline-none',
              on ? 'bg-[#FFF1EC] font-semibold text-[#FF5A36] hover:bg-[#FFE4DA] focus-visible:bg-[#FFE4DA]' : 'text-[#070233]',
            )}
          >
            {props.multiple && (
              <span aria-hidden="true" className={cx('flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-[#FF5A36] bg-[#FF5A36] text-white' : 'border-[rgba(7,2,51,0.3)] bg-white')}>
                {on && <Check className="size-3" strokeWidth={3} />}
              </span>
            )}
            {o.label}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="mtm-field mtm-field-select" data-empty={chosen.length ? 'false' : 'true'}>
      <label id={`${id}-label`} htmlFor={id}>{label}</label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => {
          if (!open && triggerRef.current)
            setPos(placeList(triggerRef.current))
          setOpen(o => !o)
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={describedBy}
        className="mtm-picker"
      >
        <span id={`${id}-value`} className="truncate">{chosen.length ? chosen.map(o => o.label).join(', ') : label}</span>
        <ChevronDown className={cx('size-4 shrink-0 transition-transform', open && 'rotate-180')} style={{ color: NAVY }} aria-hidden="true" />
      </button>

      {phone
        ? (
            <BottomSheet open={open} onClose={close} title={label}>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4" style={{ overscrollBehavior: 'contain' }}>{list}</div>
              {props.multiple && (
                <div className="px-6 pt-1 pb-6">
                  <button type="button" onClick={close} className="h-12 w-full cursor-pointer rounded-full text-[15px] font-semibold text-white" style={{ background: NAVY }}>
                    {t('athleteForm.done', 'Done')}
                  </button>
                </div>
              )}
            </BottomSheet>
          )
        : open && pos && createPortal(
          <div
            ref={panelRef}
            className="fixed z-[9999] flex flex-col overflow-y-auto rounded-[16px] border bg-white p-2 shadow-[0_16px_40px_rgba(7,2,51,0.18)]"
            style={{ ...pos, borderColor: HAIRLINE, overscrollBehavior: 'contain' }}
          >
            {list}
          </div>,
          document.body,
        )}
    </div>
  )
}

// ── Bottom sheet ──────────────────────────────────────────────────────

/**
 * The app's phone sheet: a blurred dark backdrop, a round close button over
 * the free area, and a white panel with 28px top corners pinned to the
 * bottom, its heading at the top. Tapping the free area, the close button or
 * Escape closes it; Tab stays inside while it's open.
 */
export function BottomSheet({ open, onClose, title, children }: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const latest = useRef(onClose)
  latest.current = onClose

  useEffect(() => {
    if (!open)
      return
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        latest.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current)
        return
      const items = [...panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')]
      if (items.length === 0)
        return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      }
      else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  if (!open)
    return null

  return createPortal(
    <div className="fixed inset-0 z-[300] flex flex-col bg-black/50 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="flex flex-1 items-start justify-end p-5 pt-[max(20px,env(safe-area-inset-top))]"
        onClick={(e) => {
          if (e.target === e.currentTarget)
            onClose()
        }}
      >
        <button type="button" onClick={onClose} aria-label={t('athleteForm.picker.close', 'Close')} className="flex size-9 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white">
          <X className="size-5" />
        </button>
      </div>
      <div ref={panelRef} className="flex max-h-[90dvh] flex-col rounded-t-[28px] bg-white pb-[env(safe-area-inset-bottom)]" style={{ color: NAVY }}>
        <h2 className="shrink-0 px-6 pt-6 pb-3 text-[20px] leading-tight font-bold">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}
