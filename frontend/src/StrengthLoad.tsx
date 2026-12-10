import { useMemo, useState } from 'react'
import { dur, fmt, type StrengthSession } from './store'

// Garmin logs her gym sessions with heart rate but no exercises or weights, so load is
// Garmin's training load (EPOC) per month, with session count and time alongside.
const MONTHS = 12

const monthKey = (d: string) => d.slice(0, 7)
const label = (k: string) => fmt(`${k}-01`, { month: 'short' })

export function StrengthLoad({ sessions }: { sessions: StrengthSession[] }) {
  const [active, setActive] = useState<number | null>(null)
  const months = useMemo(() => {
    const now = new Date()
    return Array.from({ length: MONTHS }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - i), 1)
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const xs = sessions.filter((s) => monthKey(s.date) === k)
      return {
        k, n: xs.length,
        load: Math.round(xs.reduce((a, s) => a + (s.training_load ?? 0), 0)),
        trimp: Math.round(xs.reduce((a, s) => a + (s.trimp ?? 0), 0)),
        min: Math.round(xs.reduce((a, s) => a + (s.duration_s ?? 0), 0) / 60),
      }
    })
  }, [sessions])
  if (!sessions.length) return null

  const max = Math.max(1, ...months.map((m) => m.load))
  const cur = months[active ?? months.length - 1]
  const recent = [...sessions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4)
  return (
    <section className="week">
      <h2>Gym load from your watch <span>Garmin training load per month</span></h2>
      <p className="readout"><b>{cur.load}</b> · {label(cur.k)} · {cur.n} sessions · {Math.round(cur.min / 60 * 10) / 10} h · heart-rate score {cur.trimp}</p>
      <div className="bars months" onPointerLeave={() => setActive(null)}>
        {months.map((m, i) => (
          <div key={m.k} className={`bar${i === months.length - 1 ? ' current' : ''}`} onPointerEnter={() => setActive(i)} onClick={() => setActive(i)}
            title={`${label(m.k)}: load ${m.load}, ${m.n} sessions`}>
            <div className="stack" style={{ height: `${(m.load / max) * 100}%` }}><i className="gymseg" style={{ flex: 1 }} /></div>
            <b>{m.n || ''}</b>
            <small>{label(m.k)}</small>
          </div>
        ))}
      </div>
      <p className="note">Numbers under the bars are sessions. Your watch records heart rate but not weights, so this shows how hard the sessions were on your body, not how much you lifted. Your logged sets live in the Gym tab.</p>
      <ul>
        {recent.map((s) => (
          <li key={s.id} className="row long">
            <time><b>{fmt(s.date, { day: 'numeric' })}</b><small>{fmt(s.date, { month: 'short' })}</small></time>
            <div>
              <small className="kind">Strength · {s.start}</small>
              <b>{dur(s.duration_s)} · load {s.training_load ?? '–'}</b>
              <span>{[s.avg_hr && `HR ${s.avg_hr}/${s.max_hr ?? '–'}`, s.trimp != null && `HR score ${s.trimp}`, s.calories && `${s.calories} kcal`].filter(Boolean).join(' · ')}</span>
            </div>
            <span />
          </li>
        ))}
      </ul>
    </section>
  )
}
