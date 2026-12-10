// Training load and recovery signals, from what she logs plus what Garmin records.
// Pure functions only, so they can be checked without the app (see load.check.ts).

import type { Activity, Effort, Pain, Plan, Status, StrengthSession, Wellness, Workout } from './store'

// Session load = effort (1–10) × minutes ("session RPE", Foster 2001). It works for the gym,
// where heart rate barely rises during heavy sets, and for cardio alike, so everything adds up.
export type LoadSession = { date: string; kind: string; label: string; minutes: number; rpe: number; estimated: boolean; load: number; ref: string }

// Used only when she hasn't rated a session, so the history from Garmin still counts.
const GUESS: Record<string, number> = { gym: 6, running: 6, cycling: 4, swimming: 5, hiking: 3, walking: 2, quality: 7, test: 7, race: 9, easy: 5, long: 5, bike: 4 }
const guess = (k: string) => GUESS[k] ?? 5

export const addDays = (s: string, n: number) => {
  const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const planMinutes = (title: string) => { const m = title.match(/(\d+)\s*['′]/); return m ? +m[1] : 30 }

type Inputs = { workouts: Workout[]; garminStrength: StrengthSession[]; activities: Activity[]; efforts: Effort[]; plan?: Plan | null; status: Status }

export function sessions({ workouts, garminStrength, activities, efforts, plan, status }: Inputs): LoadSession[] {
  const effort = new Map(efforts.map((e) => [e.id, e]))
  const out: LoadSession[] = []
  const add = (s: Omit<LoadSession, 'load' | 'estimated' | 'rpe'> & { rpe?: number }) => {
    const rpe = s.rpe ?? guess(s.kind)
    out.push({ ...s, rpe, estimated: s.rpe == null, load: Math.round(rpe * s.minutes) })
  }

  // Gym: the logged workout wins; a Garmin strength session only counts on days with no log.
  const gymDays = new Set(workouts.map((w) => w.date))
  const garminByDay = new Map<string, StrengthSession[]>()
  for (const g of garminStrength) garminByDay.set(g.date, [...(garminByDay.get(g.date) ?? []), g])
  for (const w of workouts) {
    const g = garminByDay.get(w.date)?.[0]
    const minutes = w.minutes ?? (g?.duration_s ? Math.round(g.duration_s / 60) : 60)
    add({ date: w.date, kind: "gym", label: w.kind, minutes, rpe: w.rpe || undefined, ref: `gym-${w.id}` })
  }
  for (const g of garminStrength) {
    if (gymDays.has(g.date) || !g.duration_s) continue
    add({ date: g.date, kind: 'gym', label: 'Gym (Garmin)', minutes: Math.round(g.duration_s / 60), ref: `garmin-${g.id}` })
  }

  // Cardio from Garmin, rated in effort/act-<id>.
  const cardioDays = new Set<string>()
  for (const a of activities) {
    if (!a.moving_s) continue
    cardioDays.add(a.date)
    const e = effort.get(`act-${a.id}`)
    add({ date: a.date, kind: a.sport, label: a.name ?? a.sport, minutes: e?.minutes ?? Math.round(a.moving_s / 60), rpe: e?.rpe || undefined, ref: `act-${a.id}` })
  }
  // Planned sessions ticked done that Garmin didn't record (watch left at home, treadmill...).
  for (const s of plan?.weeks.flatMap((w) => w.sessions) ?? []) {
    if (status[s.date] !== 'done' || cardioDays.has(s.date) || s.type === 'travel') continue
    const e = effort.get(`plan-${s.date}`)
    add({ date: s.date, kind: s.type, label: s.title, minutes: e?.minutes ?? planMinutes(s.title), rpe: e?.rpe || undefined, ref: `plan-${s.date}` })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

// This week (last 7 days) vs the weekly average of the last 4 weeks ("acute:chronic", Gabbett 2016).
// Above 1.3 injury risk climbs; below 0.8 fitness starts to slip.
export type Ratio = { acute: number; chronic: number; ratio: number | null; estimatedShare: number; tone: 'ok' | 'mid' | 'bad'; text: string }

export function loadRatio(all: LoadSession[], t: string): Ratio {
  const inRange = (from: string) => all.filter((s) => s.date > from && s.date <= t)
  const week = inRange(addDays(t, -7)), month = inRange(addDays(t, -28))
  const acute = week.reduce((a, s) => a + s.load, 0)
  const chronic = Math.round(month.reduce((a, s) => a + s.load, 0) / 4)
  const first = all[0]?.date
  const enough = !!first && first <= addDays(t, -21) && chronic > 0
  const ratio = enough ? Math.round((acute / chronic) * 100) / 100 : null
  const estimatedShare = week.length ? week.filter((s) => s.estimated).length / week.length : 0
  if (ratio === null) return { acute, chronic, ratio, estimatedShare, tone: 'mid', text: 'Needs 3 weeks of sessions before the ratio means anything.' }
  if (ratio > 1.5) return { acute, chronic, ratio, estimatedShare, tone: 'bad', text: 'Much more than you are used to. Make the next sessions easy or rest.' }
  if (ratio > 1.3) return { acute, chronic, ratio, estimatedShare, tone: 'mid', text: 'A big jump on your usual week. Fine once; hold here, don\'t add more.' }
  if (ratio < 0.8) return { acute, chronic, ratio, estimatedShare, tone: 'mid', text: 'Lighter than usual. Good for a recovery week; two in a row and fitness starts to slip.' }
  return { acute, chronic, ratio, estimatedShare, tone: 'ok', text: 'In the safe range: enough to improve, not a sudden jump.' }
}

export function weeklyLoad(all: LoadSession[], weeks: string[]) {
  return weeks.map((w) => {
    const xs = all.filter((s) => s.date >= w && s.date <= addDays(w, 6))
    const sum = (f: (s: LoadSession) => boolean) => xs.filter(f).reduce((a, s) => a + s.load, 0)
    return { w, gym: sum((s) => s.kind === 'gym'), cardio: sum((s) => s.kind !== 'gym'), estimated: xs.some((s) => s.estimated) }
  })
}

// Next-morning response: last night vs her own previous 7 nights, not population norms.
export type Signal = { label: string; value: string; note: string; tone: 'ok' | 'mid' }
export function morning(wellness: Wellness[], t: string): { date: string; signals: Signal[]; flags: number } | null {
  const days = [...wellness].sort((a, b) => a.date.localeCompare(b.date)).filter((w) => w.date <= t)
  const last = days.at(-1)
  if (!last) return null
  const prev = days.filter((w) => w.date < last.date && w.date >= addDays(last.date, -7))
  const mean = (k: keyof Wellness) => {
    const xs = prev.map((w) => w[k]).filter((x): x is number => typeof x === 'number')
    return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null
  }
  const signals: Signal[] = []
  const hrv = last.hrv_last_night_ms, hrvBase = mean('hrv_last_night_ms')
  if (hrv != null && hrvBase) {
    const pct = Math.round(((hrv - hrvBase) / hrvBase) * 100)
    signals.push({ label: 'HRV', value: `${Math.round(hrv)} ms`, note: `${pct >= 0 ? '+' : ''}${pct}% vs your week`, tone: pct <= -10 ? 'mid' : 'ok' })
  }
  const rhr = last.resting_hr, rhrBase = mean('resting_hr')
  if (rhr != null && rhrBase) {
    const d = Math.round(rhr - rhrBase)
    signals.push({ label: 'Resting HR', value: `${rhr}`, note: `${d >= 0 ? '+' : ''}${d} vs your week`, tone: d >= 5 ? 'mid' : 'ok' })
  }
  if (last.sleep_s) {
    const h = last.sleep_s / 3600
    signals.push({ label: 'Sleep', value: `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`, note: last.sleep_score ? `score ${last.sleep_score}` : '', tone: h < 6 || (last.sleep_score ?? 100) < 60 ? 'mid' : 'ok' })
  }
  return { date: last.date, signals, flags: signals.filter((s) => s.tone === 'mid').length }
}

// "Pain worse the next morning → repeat, don't progress" (her routine's rule), checked for her:
// a check-in the day after a session that is higher than the last one before it.
export type PainAfter = { area: string; before: number; after: number; date: string; session: string }
export function painAfter(pain: Pain[], all: LoadSession[], t: string, days = 14): PainAfter[] {
  const byDate = [...pain].sort((a, b) => a.date.localeCompare(b.date) || a.saved - b.saved)
  const out: PainAfter[] = []
  const trained = [...new Map(all.filter((s) => s.date > addDays(t, -days)).map((s) => [s.date, s])).values()]
  for (const s of trained) {
    const next = byDate.filter((p) => p.date === addDays(s.date, 1))
    if (!next.length) continue
    for (const [area, after] of Object.entries(Object.assign({}, ...next.map((p) => p.scores)) as Record<string, number>)) {
      const before = [...byDate].reverse().find((p) => p.date <= s.date && area in p.scores)?.scores[area]
      if (before != null && after - before >= 1) out.push({ area, before, after, date: s.date, session: s.label })
    }
  }
  return out
}
