import { useMemo } from 'react'
import { RunningFitness } from './RunningFitness'
import { ProgressChart } from './ProgressChart'
import { TrainingLoad } from './TrainingLoad'
import { loadRatio, morning, painAfter, sessions as loadSessions } from './load'
import { StrengthLoad } from './StrengthLoad'
import { bestSet, day, e1rm, fmt, iso, setsOf, today, type Activity, type CoachNote, type Effort, type Store, type StrengthSession, type SyncInfo, type Wellness, type Pain, type Plan, type Status, type Workout } from './store'

const GYM_TARGET = 4 // 2 lower + 2 upper a week
const WEEKS = 8
const DAY = 86_400_000

const monday = (s: string) => { const d = day(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d) }
const addDays = (s: string, n: number) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d) }
const tonnage = (w: Workout) => w.lifts.reduce((t, l) => t + setsOf(l).reduce((a, x) => a + x.kg * x.reps, 0), 0)
const tone = (v: number) => (v <= 2 ? 'ok' : v <= 5 ? 'mid' : 'bad')

type Props = { plan: Plan | null | undefined; status: Status; workouts?: Workout[]; pain?: Pain[]; coach?: { note: CoachNote; slot: string }; runs?: Activity[]; wellness?: Wellness[]; sync?: SyncInfo | null; garminStrength?: StrengthSession[]; efforts?: Effort[]; store?: Store }

export function OverviewView({ plan, status, workouts = [], pain = [], coach, runs = [], wellness = [], sync = null, garminStrength = [], efforts = [], store }: Props) {
  const t = today()
  const thisWeek = monday(t)
  const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(thisWeek, (i - WEEKS + 1) * 7))
  const sessions = useMemo(() => (plan?.weeks.flatMap((w) => w.sessions) ?? []).filter((s) => s.type !== 'travel'), [plan])

  // Per week: planned and done cardio, gym sessions and gym tonnage.
  const rows = useMemo(() => weeks.map((w) => {
    const end = addDays(w, 6)
    const inWeek = (d: string) => d >= w && d <= end
    const planned = sessions.filter((s) => inWeek(s.date))
    const gym = workouts.filter((x) => inWeek(x.date))
    return {
      w,
      planned: planned.length,
      cardio: planned.filter((s) => status[s.date] === 'done').length,
      missed: planned.filter((s) => status[s.date] === 'missed').length,
      gym: gym.length,
      kg: Math.round(gym.reduce((a, x) => a + tonnage(x), 0)),
    }
  }), [weeks.join(), sessions, status, workouts])

  const now = rows.at(-1)!
  const prev4 = rows.slice(-5, -1).filter((r) => r.kg > 0)
  const avg4 = prev4.length ? prev4.reduce((a, r) => a + r.kg, 0) / prev4.length : 0
  const ratio = avg4 ? now.kg / avg4 : 0

  const past = sessions.filter((s) => s.date <= t)
  const done = past.filter((s) => status[s.date] === 'done').length
  const daysLeft = plan ? Math.ceil((day(plan.race.date).getTime() - day(t).getTime()) / DAY) : null
  const nextTest = sessions.find((s) => s.type === 'test' && s.date >= t)

  const lifts = useMemo(() => strength(workouts), [workouts])
  const load = useMemo(() => loadSessions({ workouts, garminStrength, activities: runs, efforts, plan, status }), [workouts, garminStrength, runs, efforts, plan, status])
  const loadR = useMemo(() => loadRatio(load, t), [load, t])
  const body = useMemo(() => morning(wellness, t), [wellness, t])
  const after = useMemo(() => painAfter(pain, load, t), [pain, load, t])
  const areas = useMemo(() => painTrends(pain, t), [pain, t])
  const flags = [
    ...(ratio > 1.3 ? [`Gym load this week is ${Math.round((ratio - 1) * 100)}% above your 4-week average. Fine once, not two weeks in a row.`] : []),
    ...areas.filter((a) => a.latest >= 4).map((a) => `${a.area} is at ${a.latest}/10. Repeat last week's loads instead of progressing.`),
    ...areas.filter((a) => a.delta !== null && a.delta >= 1.5).map((a) => `${a.area} pain is rising (+${a.delta} this week vs last).`),
    ...(loadR.ratio != null && loadR.ratio > 1.3 ? [`Total training load is ${loadR.ratio}× your usual week. Hold here before adding more.`] : []),
    ...(body && body.flags >= 2 && body.date === t ? ['Sleep, HRV or resting heart rate are off this morning. Keep today easy.'] : []),
    ...after.map((p) => `${p.area} was worse the day after ${p.session} (${p.before}→${p.after}). Repeat those loads next time.`),
    ...(now.missed >= 2 ? ['Two or more sessions missed this week. Check sleep and recovery before adding anything.'] : []),
  ]
  const max = Math.max(1, ...rows.map((r) => r.kg))
  const maxS = Math.max(1, ...rows.map((r) => Math.max(r.planned, r.cardio) + r.gym))

  return (
    <>
      <header className="hero">
        <p className="eyebrow">Week of {fmt(thisWeek, { day: 'numeric', month: 'short' })}</p>
        <h1>{daysLeft !== null && <><span className="big">{daysLeft}</span> days to race day</>}</h1>
        <div className="tiles">
          <Tile label="Cardio this week" value={`${now.cardio}/${now.planned}`} sub="planned sessions done" />
          <Tile label="Gym this week" value={`${now.gym}/${GYM_TARGET}`} sub="2 lower + 2 upper" />
          <Tile label="Plan so far" value={past.length ? `${Math.round((done / past.length) * 100)}%` : '–'} sub={`${done} of ${past.length} sessions done`} />
          <Tile label="Next test" value={nextTest ? fmt(nextTest.date, { day: 'numeric', month: 'short' }) : '–'} sub={nextTest?.title ?? 'none planned'} />
        </div>
      </header>

      {coach && (
        <a className="card coachcard" href="#coach">
          <small>Coach · {coach.slot}</small>
          <b>{coach.note.headline}</b>
          {coach.note.plan.length > 0 && <span>{coach.slot === 'Evening' ? 'Tomorrow' : 'Today'}: {coach.note.plan.join(' · ')}</span>}
        </a>
      )}

      <section className="week">
        <h2>Keep an eye on</h2>
        {flags.length
          ? <ul>{flags.map((f) => <li key={f} className="flag">{f}</li>)}</ul>
          : <p className="note good">Nothing to flag: load is steady and no area is above 3/10.</p>}
      </section>

      <TrainingLoad ratio={loadR} all={load} weeks={weeks} body={body} painAfter={after} />

      <section className="week">
        <h2>Sessions per week <span>cardio + gym</span></h2>
        <div className="bars">
          {rows.map((r) => (
            <div key={r.w} className="bar" title={`${r.cardio} cardio, ${r.gym} gym`}>
              <div className="stack" style={{ height: `${((r.cardio + r.gym) / maxS) * 100}%` }}>
                <i className="gymseg" style={{ flex: r.gym }} /><i className="cardioseg" style={{ flex: r.cardio }} />
              </div>
              <b>{r.cardio + r.gym || ''}</b>
              <small>{fmt(r.w, { day: 'numeric', month: 'short' })}</small>
            </div>
          ))}
        </div>
        <p className="legendline"><i className="cardioseg" /> cardio <i className="gymseg" /> gym</p>
      </section>

      <section className="week">
        <h2>Gym load <span>kg lifted per week (weight × reps)</span></h2>
        <div className="bars">
          {rows.map((r, i) => (
            <div key={r.w} className={`bar${i === rows.length - 1 ? ' current' : ''}`}>
              <div className="stack" style={{ height: `${(r.kg / max) * 100}%` }}><i className="gymseg" style={{ flex: 1 }} /></div>
              <b>{r.kg ? (r.kg >= 1000 ? `${(r.kg / 1000).toFixed(1)}t` : r.kg) : ''}</b>
              <small>{fmt(r.w, { day: 'numeric', month: 'short' })}</small>
            </div>
          ))}
        </div>
        {avg4 > 0 && <p className="note">This week so far: {now.kg.toLocaleString('en-GB')} kg · 4-week average {Math.round(avg4).toLocaleString('en-GB')} kg</p>}
      </section>

      <StrengthLoad sessions={garminStrength} />

      <section className="week">
        <h2>Strength <span>estimated 1-rep max, first log → now</span></h2>
        {!lifts.length && <p className="note">Log a few gym sessions and your progress shows up here.</p>}
        <ul>
          {lifts.map((l) => (
            <li key={l.name} className="row pr">
              <div><b>{l.name}</b><span>{l.first} → {l.now} kg · {l.sessions} sessions</span></div>
              <span />
              <strong className={l.now > l.first ? 'ok' : l.now < l.first ? 'bad' : ''}>{l.now >= l.first ? '+' : '−'}{Math.abs(l.now - l.first)}<small> kg</small></strong>
            </li>
          ))}
        </ul>
      </section>

      <section className="week">
        <h2>Pain <span>last 7 days vs the 7 before</span></h2>
        {!areas.length && <p className="note">No check-ins yet.</p>}
        <ul>
          {areas.map((a) => (
            <li key={a.area} className="row pr">
              <div><b>{a.area}</b><span>{a.avg7 !== null ? `7-day average ${a.avg7}` : 'No check-in this week'}{a.delta !== null ? ` · ${a.delta > 0 ? '+' : ''}${a.delta} vs last week` : ''}</span></div>
              <span />
              <strong className={tone(a.latest)}>{a.latest}<small>/10</small></strong>
            </li>
          ))}
        </ul>
      </section>

      <ProgressChart activities={runs} />

      <RunningFitness runs={runs} wellness={wellness} sync={sync} weeks={weeks} efforts={efforts} store={store} />
    </>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="tile"><small>{label}</small><b>{value}</b><span>{sub}</span></div>
}

// Biggest estimated-max changes, from the first logged session of each lift to the latest.
function strength(workouts: Workout[]) {
  const by = new Map<string, { first: number; now: number; sessions: number }>()
  for (const w of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) for (const l of w.lifts) {
    const v = e1rm(bestSet(l))
    if (!v) continue
    const r = by.get(l.name)
    by.set(l.name, r ? { ...r, now: v, sessions: r.sessions + 1 } : { first: v, now: v, sessions: 1 })
  }
  return [...by.entries()].map(([name, r]) => ({ name, ...r }))
    .filter((r) => r.sessions > 1)
    .sort((a, b) => (b.now - b.first) / b.first - (a.now - a.first) / a.first)
    .slice(0, 5)
}

function painTrends(pain: Pain[], t: string) {
  const from7 = addDays(t, -6), from14 = addDays(t, -13)
  const by = new Map<string, { date: string; v: number }[]>()
  for (const p of pain) for (const [a, v] of Object.entries(p.scores)) by.set(a, [...(by.get(a) ?? []), { date: p.date, v }])
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)
  return [...by.entries()].map(([area, xs]) => {
    xs.sort((a, b) => a.date.localeCompare(b.date))
    const avg7 = mean(xs.filter((x) => x.date >= from7 && x.date <= t).map((x) => x.v))
    const avgPrev = mean(xs.filter((x) => x.date >= from14 && x.date < from7).map((x) => x.v))
    return { area, latest: xs.at(-1)!.v, avg7, delta: avg7 !== null && avgPrev !== null ? Math.round((avg7 - avgPrev) * 10) / 10 : null }
  }).sort((a, b) => b.latest - a.latest)
}
