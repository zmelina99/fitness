import { useMemo, useState } from 'react'
import { PainPicker, type Scores } from './PainPicker'
import { EffortPicker, effortWord } from './EffortPicker'
import { addDays } from './load'
import { bestSet, dur, e1rm, fmt, setsOf, summary, today, type Lift, type Routine, type RoutineLift, type SetLog, type Store, type StrengthSession, type Workout } from './store'

const KINDS = ['Lower', 'Upper', 'Rehab', 'Other']
const COMMON = ['Back squat', 'Front squat', 'Deadlift', 'Romanian deadlift', 'Snatch pull', 'Clean pull', 'Split squat', 'Hip thrust', 'Leg press']
type Draft = { name: string; log: SetLog[]; prev?: SetLog[]; rir?: number }
const blank = (): Draft => ({ name: '', log: [{ reps: 8, kg: 0 }] })
const signed = (n: number, unit: string) => `${n > 0 ? '+' : '−'}${Math.abs(n)}${unit}`

// How one exercise compares with the previous time it was logged.
function change(now: Lift, before?: Lift): { text: string; tone: string } | null {
  if (!before) return null
  const a = bestSet(now), b = bestSet(before)
  if (a.kg !== b.kg) return a.kg > b.kg ? { text: `↑ ${signed(a.kg - b.kg, ' kg')}`, tone: 'ok' } : { text: `↓ ${signed(a.kg - b.kg, ' kg')}`, tone: 'bad' }
  const ra = setsOf(now).reduce((t, x) => t + x.reps, 0), rb = setsOf(before).reduce((t, x) => t + x.reps, 0)
  if (ra !== rb) return ra > rb ? { text: `↑ ${signed(ra - rb, ' reps')}`, tone: 'ok' } : { text: `↓ ${signed(ra - rb, ' reps')}`, tone: 'bad' }
  return { text: '= same', tone: '' }
}

export function GymView({ workouts, routine, areas, store, garmin = [] }: { workouts?: Workout[]; routine: Routine | null; areas: string[]; store?: Store; garmin?: StrengthSession[] }) {
  const garminOn = useMemo(() => { const m = new Map<string, StrengthSession>(); for (const g of garmin) if (!m.has(g.date)) m.set(g.date, g); return m }, [garmin])
  const [open, setOpen] = useState<string | null>(null)
  const sorted = useMemo(() => [...(workouts ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.saved - a.saved), [workouts])
  // Most recent logged version of each exercise, used to pre-fill and to suggest the next step.
  const last = useMemo(() => {
    const m = new Map<string, Lift>()
    for (const w of sorted) for (const l of w.lifts) if (!m.has(l.name)) m.set(l.name, l)
    return m
  }, [sorted])
  // For each workout id + exercise: the same exercise's previous log, to show what changed.
  const previous = useMemo(() => {
    const seen = new Map<string, Lift>(), out = new Map<string, Lift>()
    for (const w of [...sorted].reverse()) for (const l of w.lifts) {
      const p = seen.get(l.name)
      if (p) out.set(`${w.id}|${l.name}`, p)
      seen.set(l.name, l)
    }
    return out
  }, [sorted])
  const targets = useMemo(() => new Map((routine?.sessions ?? []).flatMap((s) => s.lifts.map((l) => [l.name, l] as const))), [routine])
  const names = useMemo(() => [...new Set([...sorted.flatMap((w) => w.lifts.map((l) => l.name)), ...COMMON])], [sorted])

  if (workouts === undefined) return <p className="note">Loading your workouts…</p>

  return (
    <>
      <header className="hero">
        <p className="eyebrow">Gym log</p>
        <h1><span className="big">{sorted.filter((w) => within(w.date, 7)).length}</span> sessions this week</h1>
        {open === null && (
          <div className="starts">
            {routine?.sessions.map((s) => <button key={s.name} className="primary" onClick={() => setOpen(s.name)}>Log {s.name.toLowerCase()}</button>)}
            <button className="ghost" onClick={() => setOpen('')}>Other workout</button>
          </div>
        )}
        {open !== null && store && (
          <Form
            key={open}
            names={names}
            areas={areas}
            store={store}
            kind={open || 'Other'}
            start={routine?.sessions.find((s) => s.name === open)?.lifts.map((r) => {
              const prev = last.get(r.name)
              return { name: r.name, log: setsOf(prev ?? r).map((x) => ({ ...x })), prev: prev && setsOf(prev) }
            })}
            last={last}
            garminOn={garminOn}
            hint={(n) => hint(targets.get(n), last.get(n))}
            onDone={() => setOpen(null)}
          />
        )}
      </header>
      {open === null && routine && <RoutineCards routine={routine} last={last} />}
      <Weekly workouts={sorted} garmin={garmin} />
      <Records workouts={sorted} />
      <section className="week">
        <h2>History</h2>
        {sorted.length === 0 && <p className="note">No workouts yet. Your first one will show up here.</p>}
        <ul>{sorted.map((w) => <Entry key={w.id} w={w} prev={(n) => previous.get(`${w.id}|${n}`)} store={store} garmin={garminOn.get(w.date)} />)}</ul>
      </section>
    </>
  )
}

const within = (date: string, days: number) => (Date.now() - new Date(date + 'T00:00:00').getTime()) / 86_400_000 < days

type FormProps = { names: string[]; areas: string[]; store: Store; kind: string; start?: Draft[]; last: Map<string, Lift>; garminOn: Map<string, StrengthSession>; hint: (name: string) => string; onDone: () => void }
function Form({ names, areas, store, kind: startKind, start, last, garminOn, hint, onDone }: FormProps) {
  const [date, setDate] = useState(today())
  const [kind, setKind] = useState(startKind)
  const [lifts, setLifts] = useState<Draft[]>(start ?? [blank()])
  const [notes, setNotes] = useState('')
  const [rpe, setRpe] = useState<number>()
  const [minutes, setMinutes] = useState<number | ''>('')
  const g = garminOn.get(date)
  const [pain, setPain] = useState<Scores>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const edit = (i: number, patch: Partial<Draft>) => setLifts(lifts.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const editSet = (i: number, k: number, patch: Partial<SetLog>) => edit(i, { log: lifts[i].log.map((x, j) => (j === k ? { ...x, ...patch } : x)) })
  const valid = lifts.filter((l) => l.name.trim() && l.log.some((x) => x.reps > 0))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!valid.length) return setErr('Add at least one exercise with a name.')
    setBusy(true)
    try {
      const id = crypto.randomUUID()
      const out: Lift[] = valid.map((l) => {
        const log = l.log.filter((x) => x.reps > 0)
        const top = log.reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a))
        return { name: l.name.trim(), sets: log.length, reps: top.reps, kg: top.kg, log, ...(l.rir != null ? { rir: l.rir } : {}) }
      })
      const mins = minutes || (g?.duration_s ? Math.round(g.duration_s / 60) : undefined)
      await store.saveWorkout({ id, date, kind, lifts: out, notes: notes.trim(), saved: Date.now(), ...(rpe ? { rpe } : {}), ...(mins ? { minutes: mins } : {}) })
      if (Object.keys(pain).length) await store.savePain({ id, date, context: `Gym · ${kind}`, scores: pain, note: '', saved: Date.now() })
      onDone()
    } catch { setErr('Could not save. Try again.'); setBusy(false) }
  }

  return (
    <form className="card" onSubmit={save}>
      <div className="two">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <label>Session<select value={kind} onChange={(e) => setKind(e.target.value)}>{[...new Set([kind, ...KINDS])].map((k) => <option key={k}>{k}</option>)}</select></label>
      </div>
      <datalist id="lift-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      {lifts.map((l, i) => {
        const prev = l.prev ?? (last.get(l.name) ? setsOf(last.get(l.name)!) : undefined)
        return (
          <fieldset key={i} className="lift">
            <div className="lifthead">
              <input list="lift-names" placeholder="Exercise" aria-label="Exercise" value={l.name} onChange={(e) => edit(i, { name: e.target.value })} />
              {lifts.length > 1 && <button type="button" className="x" aria-label="Remove exercise" onClick={() => setLifts(lifts.filter((_, j) => j !== i))}>✕</button>}
            </div>
            {hint(l.name) && <small className="hint">{hint(l.name)}</small>}
            <div className="sets">
              <span className="sh">Set</span><span className="sh">Reps</span><span className="sh">kg</span><span className="sh">vs last</span><span />
              {l.log.map((x, k) => {
                const p = prev?.[k]
                const d = p ? (x.kg !== p.kg ? { t: signed(x.kg - p.kg, ' kg'), c: x.kg > p.kg ? 'ok' : 'bad' } : x.reps !== p.reps ? { t: signed(x.reps - p.reps, x.reps - p.reps === 1 || x.reps - p.reps === -1 ? ' rep' : ' reps'), c: x.reps > p.reps ? 'ok' : 'bad' } : { t: '=', c: '' }) : null
                return (
                  <div className="setrow" key={k}>
                    <b>{k + 1}</b>
                    <input type="number" inputMode="numeric" min={0} aria-label={`Set ${k + 1} reps`} value={x.reps} onChange={(e) => editSet(i, k, { reps: +e.target.value })} />
                    <input type="number" inputMode="decimal" min={0} step={0.5} aria-label={`Set ${k + 1} kg`} value={x.kg} onChange={(e) => editSet(i, k, { kg: +e.target.value })} />
                    <small className={d?.c}>{d ? d.t : 'new'}</small>
                    {l.log.length > 1
                      ? <button type="button" className="x" aria-label={`Remove set ${k + 1}`} onClick={() => edit(i, { log: l.log.filter((_, j) => j !== k) })}>✕</button>
                      : <span />}
                  </div>
                )
              })}
            </div>
            <div className="liftfoot">
              <button type="button" className="ghost addset" onClick={() => edit(i, { log: [...l.log, { ...l.log[l.log.length - 1] }] })}>+ Set</button>
              <label className="rir">Reps left, last set
                <select value={l.rir ?? ''} onChange={(e) => edit(i, { rir: e.target.value === '' ? undefined : +e.target.value })}>
                  <option value="">–</option>{[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 5 ? '5+' : n}</option>)}
                </select>
              </label>
            </div>
          </fieldset>
        )
      })}
      <button type="button" className="ghost" onClick={() => setLifts([...lifts, blank()])}>+ Add exercise</button>
      <EffortPicker value={rpe} onChange={setRpe} label="How hard was the session?" />
      <label>Minutes<input type="number" inputMode="numeric" min={0} value={minutes} placeholder={g?.duration_s ? `${Math.round(g.duration_s / 60)} (from Garmin)` : 'e.g. 60'} onChange={(e) => setMinutes(e.target.value === '' ? '' : +e.target.value)} /></label>
      <label>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How it felt, shoulder, anything else" /></label>
      <fieldset className="painbox"><legend>Pain (optional): tap an area</legend><PainPicker areas={areas} value={pain} onChange={setPain} /></fieldset>
      {err && <p className="err">{err}</p>}
      <div className="actions">
        <button type="button" className="ghost" onClick={onDone}>Cancel</button>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save workout'}</button>
      </div>
    </form>
  )
}

function Records({ workouts }: { workouts: Workout[] }) {
  const lifts = useMemo(() => {
    const by = new Map<string, { best: SetLog; date: string; series: Map<string, number>; history: { date: string; lift: Lift }[] }>()
    for (const w of [...workouts].reverse()) for (const l of w.lifts) {
      const top = bestSet(l)
      if (!top.kg) continue
      const r = by.get(l.name) ?? { best: top, date: w.date, series: new Map<string, number>(), history: [] as { date: string; lift: Lift }[] }
      if (e1rm(top) > e1rm(r.best)) { r.best = top; r.date = w.date }
      r.series.set(w.date, Math.max(r.series.get(w.date) ?? 0, e1rm(top)))
      r.history.push({ date: w.date, lift: l })
      by.set(l.name, r)
    }
    return [...by.entries()].sort((a, b) => e1rm(b[1].best) - e1rm(a[1].best))
  }, [workouts])
  if (!lifts.length) return null
  return (
    <section className="week">
      <h2>Best lifts <span>estimated 1-rep max · tap for history</span></h2>
      <ul>
        {lifts.map(([name, r]) => (
          <li key={name}>
            <details className="row pr liftrow">
              <summary>
                <div><b>{name}</b><span>best set {r.best.kg} kg × {r.best.reps} · {fmt(r.date, { day: 'numeric', month: 'short' })}</span></div>
                <Spark values={[...r.series.values()]} />
                <strong>{e1rm(r.best)}<small> kg</small></strong>
              </summary>
              <table className="laps">
                <thead><tr><th>Date</th><th>Sets</th><th>Est. max</th><th>Left</th></tr></thead>
                <tbody>{[...r.history].reverse().map((h) => (
                  <tr key={h.date + summary(h.lift)}><td>{fmt(h.date, { day: 'numeric', month: 'short' })}</td><td>{summary(h.lift)}</td><td>{e1rm(bestSet(h.lift))} kg</td><td>{h.lift.rir ?? '–'}</td></tr>
                ))}</tbody>
              </table>
            </details>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Two separate charts, each on its own scale: what she lifted (from her logs) and how hard
// the sessions were on her body (Garmin's training load, from heart rate).
const tonnage = (w: Workout) => w.lifts.reduce((t, l) => t + setsOf(l).reduce((a, x) => a + x.kg * x.reps, 0), 0)
function Weekly({ workouts, garmin }: { workouts: Workout[]; garmin: StrengthSession[] }) {
  const t = today()
  const d = new Date(t + 'T00:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  const mon = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(mon, (i - 7) * 7))
  const rows = weeks.map((w) => {
    const inWeek = (x: string) => x >= w && x <= addDays(w, 6)
    return { w, kg: Math.round(workouts.filter((x) => inWeek(x.date)).reduce((a, x) => a + tonnage(x), 0)),
      load: Math.round(garmin.filter((g) => inWeek(g.date)).reduce((a, g) => a + (g.training_load ?? 0), 0)) }
  })
  if (!rows.some((r) => r.kg || r.load)) return null
  return (
    <section className="week">
      <h2>Week by week</h2>
      <Bars title="Kilos lifted" sub="weight × reps, from your log" rows={rows.map((r) => ({ w: r.w, v: r.kg, label: r.kg >= 1000 ? `${(r.kg / 1000).toFixed(1)}t` : r.kg ? `${r.kg}` : '' }))} cls="gymseg" />
      <Bars title="Garmin load" sub="how hard the sessions were on your body" rows={rows.map((r) => ({ w: r.w, v: r.load, label: r.load ? `${r.load}` : '' }))} cls="loadseg" />
    </section>
  )
}

function Bars({ title, sub, rows, cls }: { title: string; sub: string; rows: { w: string; v: number; label: string }[]; cls: string }) {
  const max = Math.max(1, ...rows.map((r) => r.v))
  return (
    <>
      <h3 className="charth">{title} <span>{sub}</span></h3>
      <div className="bars short">
        {rows.map((r, i) => (
          <div key={r.w} className={`bar${i === rows.length - 1 ? ' current' : ''}`} title={`Week of ${fmt(r.w, { day: 'numeric', month: 'short' })}: ${r.label || 0}`}>
            <div className="stack" style={{ height: `${(r.v / max) * 100}%` }}><i className={cls} style={{ flex: 1 }} /></div>
            <b>{r.label}</b>
            <small>{fmt(r.w, { day: 'numeric', month: 'short' })}</small>
          </div>
        ))}
      </div>
    </>
  )
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <svg className="spark" aria-hidden="true" />
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - lo) / span) * 24}`).join(' ')
  return <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points={pts} /></svg>
}

function Entry({ w, prev, store, garmin }: { w: Workout; prev: (name: string) => Lift | undefined; store?: Store; garmin?: StrengthSession }) {
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="row entry">
      <time><b>{fmt(w.date, { day: 'numeric' })}</b><small>{fmt(w.date, { month: 'short' })}</small></time>
      <div>
        <small className="kind">{w.kind}{w.rpe ? ` · effort ${w.rpe}/10 (${effortWord(w.rpe).toLowerCase()})` : ''}{w.minutes ? ` · ${w.minutes} min` : ''}</small>
        {w.lifts.map((l, i) => {
          const c = change(l, prev(l.name))
          return <span key={i}>{l.name} · {summary(l)}{l.rir != null && ` · ${l.rir} left`}{c && <> <b className={`tag ${c.tone}`}>{c.text}</b></>}</span>
        })}
        {garmin && <span className="actual">Garmin: {[dur(garmin.duration_s), garmin.training_load != null && `load ${Math.round(garmin.training_load)}`, garmin.avg_hr && `HR ${garmin.avg_hr}/${garmin.max_hr ?? '–'}`].filter(Boolean).join(' · ')}</span>}
        {w.notes && <span className="notes">{w.notes}</span>}
      </div>
      {confirm
        ? <span className="confirm"><button className="danger" onClick={() => store?.deleteWorkout(w.id)}>Delete</button><button className="ghost" onClick={() => setConfirm(false)}>Keep</button></span>
        : <button className="ghost small" aria-label="Delete workout" onClick={() => setConfirm(true)}>✕</button>}
    </li>
  )
}

// Double progression: add reps up to the top of the range, then add weight and go back to the bottom.
function hint(t?: RoutineLift, l?: Lift): string {
  if (!t) return ''
  const note = t.note ? ` ${t.note}` : ''
  if (!l) return `Range ${t.lo}–${t.hi} reps.${note}`
  const sets = setsOf(l)
  const left = l.rir != null ? ` (${l.rir} left)` : ''
  if (l.rir != null && l.rir <= 1) return `Last: ${summary(l)}${left}. That was close to your limit: repeat it before adding anything.${note}`
  if (sets.every((x) => x.reps >= t.hi)) return `Last: ${summary(l)}${left}. All sets at the top: add a little weight, back to ${t.lo} reps.${note}`
  if (l.rir != null && l.rir >= 4) return `Last: ${summary(l)}${left}. Plenty left: add a rep to every set (top: ${t.hi}).${note}`
  return `Last: ${summary(l)}${left}. Add a rep to a set if it feels easy (top: ${t.hi}).${note}`
}

function RoutineCards({ routine, last }: { routine: Routine; last: Map<string, Lift> }) {
  return (
    <section className="week">
      <h2>Routine <span>reps range · current</span></h2>
      {routine.rules && <p className="note rules">{routine.rules}</p>}
      {routine.sessions.map((s) => (
        <div key={s.name} className="routine">
          <h3>{s.name}</h3>
          <ul>
            {s.lifts.map((t) => {
              const l = last.get(t.name) ?? t
              return (
                <li key={t.name} className="row pr">
                  <div><b>{t.name}</b><span>{t.lo}–{t.hi} reps{t.note ? ` · ${t.note}` : ''}</span></div>
                  <span />
                  <strong className="sum">{summary(l)}</strong>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}
