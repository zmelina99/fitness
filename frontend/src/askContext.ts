// Turns the app's data into a short text briefing for "Ask Claude". Claude has no memory between
// questions, so every question carries this briefing. Kept compact: recent weeks only.

import { addDays, loadRatio, sessions } from './load'
import { dur, pace, summary, today, type Activity, type CoachDay, type Effort, type Pain, type Plan, type Status, type StrengthSession, type Wellness, type Workout } from './store'

export type AskData = {
  plan?: Plan | null; status: Status; gym?: Workout[]; pain?: Pain[]; coach?: CoachDay[]
  runs: Activity[]; wellness: Wellness[]; strength: StrengthSession[]; efforts: Effort[]
}

const km = (m?: number | null) => (m ? (m / 1000).toFixed(1) + ' km' : '')

export function buildContext(d: AskData): string {
  const t = today()
  const from = (n: number) => addDays(t, -n)
  const L: string[] = [`Today is ${t}.`]

  if (d.plan) {
    L.push(`\nGOAL: ${d.plan.race.name} on ${d.plan.race.date} (${d.plan.race.format}). Target: ${d.plan.race.goal}`)
    L.push('PLAN, next 7 days:')
    for (const w of d.plan.weeks) for (const s of w.sessions)
      if (s.date >= t && s.date <= addDays(t, 7)) L.push(`- ${s.date} ${s.type}: ${s.title}${s.detail ? ' (' + s.detail + ')' : ''} [${d.status[s.date] ?? 'open'}]`)
    L.push('PLAN, last 14 days (status):')
    for (const w of d.plan.weeks) for (const s of w.sessions)
      if (s.date >= from(14) && s.date < t) L.push(`- ${s.date} ${s.type}: ${s.title} [${d.status[s.date] ?? 'no status'}]`)
  }

  L.push('\nCARDIO AND OTHER ACTIVITIES, last 28 days:')
  for (const a of [...d.runs].filter((a) => a.date >= from(28)).sort((x, y) => x.date.localeCompare(y.date)))
    L.push(`- ${a.date} ${a.sport}: ${km(a.distance_m)} in ${dur(a.moving_s)}${a.pace_s_km && a.sport === 'running' ? `, pace ${pace(a.pace_s_km)}/km` : ''}${a.avg_hr ? `, avg HR ${a.avg_hr}` : ''}${a.drift_pct != null ? `, HR drift ${a.drift_pct}%` : ''}`)

  L.push('\nGYM, last 21 days:')
  for (const w of [...(d.gym ?? [])].filter((w) => w.date >= from(21)).sort((x, y) => x.date.localeCompare(y.date)))
    L.push(`- ${w.date} ${w.kind}${w.rpe ? `, effort ${w.rpe}/10` : ''}${w.minutes ? `, ${w.minutes} min` : ''}: ` + w.lifts.map((l) => `${l.name} ${summary(l)}${l.rir != null ? ` RIR${l.rir}` : ''}`).join('; ') + (w.notes ? ` | note: ${w.notes}` : ''))
  for (const s of d.strength.filter((s) => s.date >= from(21)))
    L.push(`- ${s.date} Garmin strength session: ${dur(s.duration_s)}, avg HR ${s.avg_hr ?? '–'}, Garmin load ${s.training_load ?? '–'}`)

  L.push('\nRECOVERY (Garmin), last 10 days:')
  for (const w of [...d.wellness].filter((w) => w.date >= from(10)).sort((x, y) => x.date.localeCompare(y.date)))
    L.push(`- ${w.date}: resting HR ${w.resting_hr ?? '–'}, HRV ${w.hrv_last_night_ms ?? '–'} ms (${w.hrv_status ?? '–'}), sleep ${w.sleep_s ? (w.sleep_s / 3600).toFixed(1) + ' h' : '–'} score ${w.sleep_score ?? '–'}, body battery ${w.body_battery_low ?? '–'}–${w.body_battery_high ?? '–'}, readiness ${w.training_readiness ?? '–'}`)

  L.push('\nPAIN CHECK-INS (0 = none, 10 = worst), last 21 days:')
  for (const p of [...(d.pain ?? [])].filter((p) => p.date >= from(21)).sort((x, y) => x.date.localeCompare(y.date)))
    L.push(`- ${p.date} (${p.context}): ${Object.entries(p.scores).map(([k, v]) => `${k} ${v}`).join(', ')}${p.note ? ` | ${p.note}` : ''}`)

  const all = sessions({ workouts: d.gym ?? [], garminStrength: d.strength, activities: d.runs, efforts: d.efforts, plan: d.plan, status: d.status })
  const r = loadRatio(all, t)
  L.push(`\nTRAINING LOAD: this week ${r.acute}, usual week ${r.chronic}, ratio ${r.ratio ?? 'n/a'}. ${r.text}`)

  const last = [...(d.coach ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0]
  const note = last?.evening ?? last?.morning
  if (note) L.push(`\nLATEST COACH NOTE (${last!.date}): ${note.headline} ${note.coach}`)
  return L.join('\n')
}
