import { useEffect, useRef, useState } from 'react'
import { PainPicker, type Scores } from './PainPicker'
import { EffortPicker } from './EffortPicker'
import { day, dur, fmt, isBike, pace, today, type Activity, type Plan, type Session, type Status, type Store } from './store'

const KIND: Record<string, string> = {
  quality: 'Intervals', easy: 'Easy', long: 'Long', bike: 'Bike', test: 'Test', race: 'Race', travel: 'Away',
}
const NEXT: Record<string, 'done' | 'missed' | null> = { none: 'done', done: 'missed', missed: null }

export function PlanView({ plan, status, areas, store, activities = [] }: { plan: Plan | null | undefined; status: Status; areas: string[]; store?: Store; activities?: Activity[] }) {
  const now = useRef<HTMLElement>(null)
  useEffect(() => { now.current?.scrollIntoView({ block: 'start' }) }, [plan])

  if (plan === undefined) return <p className="note">Loading your plan…</p>
  if (plan === null) return <p className="note">No plan yet. Ask Claude to load your run plan.</p>

  const t = today()
  const all = plan.weeks.flatMap((w) => w.sessions)
  const next = all.find((s) => s.date >= t && !status[s.date] && s.type !== 'travel')
  const daysLeft = Math.ceil((day(plan.race.date).getTime() - day(t).getTime()) / 86_400_000)
  const runs = all.filter((s) => s.date < t && s.type !== 'travel')
  const done = runs.filter((s) => status[s.date] === 'done').length

  return (
    <>
      <header className="hero">
        <p className="eyebrow">{plan.race.name} · {fmt(plan.race.date, { weekday: 'short', day: 'numeric', month: 'short' })}</p>
        <h1><span className="big">{daysLeft}</span> days to go</h1>
        <p>{plan.race.format} · goal <strong>{plan.race.goal}</strong></p>
        {runs.length > 0 && <p>{done} of {runs.length} sessions done so far</p>}
        {next && (
          <div className={`next ${next.type}`}>
            <small>{next.date === t ? 'Today' : fmt(next.date, { weekday: 'long', day: 'numeric', month: 'short' })}</small>
            <b>{next.title}</b>
            {next.detail && <span>{next.detail}</span>}
          </div>
        )}
      </header>

      {plan.weeks.map((w) => {
        const end = new Date(day(w.start).getTime() + 6 * 86_400_000)
        const current = day(w.start) <= day(t) && day(t) <= end
        const past = end < day(t)
        return (
          <section key={w.start} ref={current ? now : undefined} className={`week${past ? ' past' : ''}`}>
            <h2>
              {w.label} <span>{fmt(w.start, { day: 'numeric', month: 'short' })}</span>
              {w.light && <em>lighter</em>}{current && <em className="now">this week</em>}
            </h2>
            <ul>{w.sessions.map((s) => <Row key={s.date} s={s} state={status[s.date]} isToday={s.date === t} areas={areas} store={store} actual={actualFor(s, activities)} />)}</ul>
          </section>
        )
      })}
    </>
  )
}

// The Garmin activities on a session's day: bikes for bike sessions, runs for the rest.
function actualFor(s: Session, runs: Activity[]) {
  return runs.filter((a) => a.date === s.date && (s.type === 'travel' || (s.type === 'bike' ? isBike(a) : a.sport === 'running')))
}

function Actual({ a }: { a: Activity }) {
  const km = a.distance_m ? `${(a.distance_m / 1000).toFixed(2)} km` : ''
  const speed = isBike(a) ? (a.speed_kmh ? `${a.speed_kmh} km/h` : '') : a.pace_s_km ? `${pace(a.pace_s_km)}/km` : ''
  const hr = a.avg_hr ? `HR ${a.avg_hr}${a.max_hr ? `/${a.max_hr}` : ''}` : ''
  return <span className="actual">Garmin: {[km, dur(a.moving_s), speed, hr].filter(Boolean).join(' · ')}</span>
}

function Row({ s, state, isToday, areas, store, actual = [] }: { s: Session; state?: string; isToday: boolean; areas: string[]; store?: Store; actual?: Activity[] }) {
  const [asking, setAsking] = useState(false)
  const [pain, setPain] = useState<Scores>({})
  const [rpe, setRpe] = useState<number>()
  const next = NEXT[state ?? 'none']
  async function savePain() {
    if (Object.keys(pain).length) await store?.savePain({ id: `run-${s.date}`, date: s.date, context: `Run · ${s.title}`, scores: pain, note: '', saved: Date.now() })
    // Rated on the Garmin activity when there is one, so the load uses its real minutes.
    if (rpe) await store?.saveEffort({ id: actual[0] ? `act-${actual[0].id}` : `plan-${s.date}`, date: s.date, rpe, saved: Date.now() })
    setAsking(false); setPain({}); setRpe(undefined)
  }
  const label = state === 'done' ? '✓' : state === 'missed' ? '✕' : ''
  return (
    <>
    <li className={`row ${s.type}${isToday ? ' today' : ''}${state ? ' ' + state : ''}`}>
      <time>
        <b>{fmt(s.date, { day: 'numeric' })}</b>
        <small>{fmt(s.date, { weekday: 'short' })}</small>
      </time>
      <div>
        <small className="kind">{KIND[s.type] ?? s.type}</small>
        <b>{s.title}</b>
        {s.detail && <span>{s.detail}</span>}
        {actual.map((a) => <Actual key={a.id} a={a} />)}
      </div>
      {s.type !== 'travel' && (
        <button
          aria-label={`Mark ${s.title}: ${state ?? 'not done'}. Tap to change.`}
          onClick={() => { store?.setStatus(s.date, next); setAsking(next === 'done') }}
        >{label}</button>
      )}
    </li>
    {asking && (
      <li className="card painbox">
        <EffortPicker value={rpe} onChange={setRpe} />
        <b>Any pain? (optional)</b>
        <PainPicker areas={areas} value={pain} onChange={setPain} />
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setAsking(false)}>Skip</button>
          <button type="button" className="primary" onClick={savePain}>Save</button>
        </div>
      </li>
    )}
    </>
  )
}
