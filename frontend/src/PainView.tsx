import { useMemo, useState } from 'react'
import { PainPicker, type Scores } from './PainPicker'
import { day, fmt, today, type Pain, type Store } from './store'

const tone = (v: number) => (v <= 2 ? 'ok' : v <= 5 ? 'mid' : 'bad')
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export function PainView({ entries, areas, store }: { entries?: Pain[]; areas: string[]; store?: Store }) {
  const [open, setOpen] = useState(false)
  const sorted = useMemo(() => [...(entries ?? [])].sort((a, b) => a.date.localeCompare(b.date) || a.saved - b.saved), [entries])

  // Per area: the worst score of each day, oldest first.
  const series = useMemo(() => {
    const m = new Map<string, Map<string, number>>()
    for (const e of sorted) for (const [a, v] of Object.entries(e.scores)) {
      const d = m.get(a) ?? new Map<string, number>()
      d.set(e.date, Math.max(d.get(e.date) ?? 0, v))
      m.set(a, d)
    }
    return [...m.entries()].map(([area, d]) => ({ area, points: [...d.entries()] }))
  }, [sorted])

  if (entries === undefined) return <p className="note">Loading…</p>
  const first = sorted[0]?.date, last = sorted.at(-1)?.date

  return (
    <>
      <header className="hero">
        <p className="eyebrow">Pain</p>
        <h1>{series.length ? 'How each area is trending' : 'Track pain as you train'}</h1>
        <p>0 = none · 3 = fine to train · 6+ = back off. Rate it after a session, or any day.</p>
        {!open && <button className="primary" onClick={() => setOpen(true)}>Quick check-in</button>}
        {open && store && <CheckIn areas={areas} store={store} onDone={() => setOpen(false)} />}
      </header>

      {series.map(({ area, points }) => {
        const vals = points.map(([, v]) => v)
        const now = vals.at(-1)!
        const start = avg(vals.slice(0, 3))
        const change = Math.round((now - start) * 10) / 10
        return (
          <section key={area} className="week trend">
            <h2>{area} <span>{points.length} check-in{points.length > 1 ? 's' : ''}</span></h2>
            <div className="card">
              <div className="trendhead">
                <strong className={tone(now)}>{now}<small>/10 latest</small></strong>
                {points.length > 3 && (
                  <span className={change < 0 ? 'ok' : change > 0 ? 'bad' : ''}>
                    {change < 0 ? `↓ ${-change} since the start` : change > 0 ? `↑ ${change} since the start` : 'No change since the start'}
                  </span>
                )}
              </div>
              <Chart points={points} from={first!} to={last!} />
              <div className="axis"><span>{fmt(first!, { day: 'numeric', month: 'short' })}</span><span>{fmt(last!, { day: 'numeric', month: 'short' })}</span></div>
            </div>
          </section>
        )
      })}

      <section className="week">
        <h2>Check-ins</h2>
        {!sorted.length && <p className="note">Nothing yet. Rate pain when you log a gym session, tick a run done, or use Quick check-in.</p>}
        <ul>{[...sorted].reverse().map((e) => <Entry key={e.id} e={e} store={store} />)}</ul>
      </section>
    </>
  )
}

// Dates map to x so gaps between check-ins show as gaps in time; dashed line marks 3/10.
function Chart({ points, from, to }: { points: [string, number][]; from: string; to: string }) {
  const t0 = day(from).getTime(), span = day(to).getTime() - t0 || 1
  const xy = points.map(([d, v]) => [((day(d).getTime() - t0) / span) * 100, 40 - v * 4] as const)
  return (
    <svg className="chart" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Pain over time, 0 to 10">
      <line x1="0" x2="100" y1="28" y2="28" className="limit" />
      {xy.length > 1 && <polyline points={xy.map(([x, y]) => `${x},${y}`).join(' ')} />}
      {xy.map(([x, y], i) => <line key={i} x1={x} x2={x} y1={y} y2={y} className="dot" />)}
    </svg>
  )
}

function CheckIn({ areas, store, onDone }: { areas: string[]; store: Store; onDone: () => void }) {
  const [date, setDate] = useState(today())
  const [scores, setScores] = useState<Scores>({})
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!Object.keys(scores).length) return setErr('Tap at least one area.')
    try {
      await store.savePain({ id: crypto.randomUUID(), date, context: 'Check-in', scores, note: note.trim(), saved: Date.now() })
      onDone()
    } catch { setErr('Could not save. Try again.') }
  }
  return (
    <form className="card" onSubmit={save}>
      <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      <PainPicker areas={areas} value={scores} onChange={setScores} />
      <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What made it better or worse" /></label>
      {err && <p className="err">{err}</p>}
      <div className="actions">
        <button type="button" className="ghost" onClick={onDone}>Cancel</button>
        <button className="primary">Save</button>
      </div>
    </form>
  )
}

function Entry({ e, store }: { e: Pain; store?: Store }) {
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="row entry">
      <time><b>{fmt(e.date, { day: 'numeric' })}</b><small>{fmt(e.date, { month: 'short' })}</small></time>
      <div>
        <small className="kind">{e.context}</small>
        <span className="scores">{Object.entries(e.scores).map(([a, v]) => <span key={a}>{a} <b className={tone(v)}>{v}</b></span>)}</span>
        {e.note && <span className="notes">{e.note}</span>}
      </div>
      {confirm
        ? <span className="confirm"><button className="danger" onClick={() => store?.deletePain(e.id)}>Delete</button><button className="ghost" onClick={() => setConfirm(false)}>Keep</button></span>
        : <button className="ghost small" aria-label="Delete check-in" onClick={() => setConfirm(true)}>✕</button>}
    </li>
  )
}
