import { useMemo, useState } from 'react'
import { addDays } from './load'
import { fmt, iso, pace, today, type Activity } from './store'

// Progress per activity over a week, month, 3 months, 6 months or a year.
// Week = this Monday–Sunday, by day; month to 6 months = Monday–Sunday weeks ending with this one; year = calendar months.

type Group = 'running' | 'cycling' | 'swimming' | 'hiking' | 'walking' | 'other'
const GROUPS: { id: Group; label: string }[] = [
  { id: 'running', label: 'Run' }, { id: 'cycling', label: 'Bike' }, { id: 'swimming', label: 'Swim' },
  { id: 'hiking', label: 'Hike' }, { id: 'walking', label: 'Walk' }, { id: 'other', label: 'Other' },
]
const groupOf = (a: Activity): Group => (['running', 'cycling', 'swimming', 'hiking', 'walking'].includes(a.sport) ? (a.sport as Group) : 'other')

const PERIODS = [
  { id: 'week', label: 'Week', days: 7 },
  { id: 'month', label: 'Month', days: 28 },
  { id: '3m', label: '3 months', days: 91 },
  { id: '6m', label: '6 months', days: 182 },
  { id: 'year', label: 'Year', days: 365 },
] as const
type PeriodId = (typeof PERIODS)[number]['id']

type Bucket = { from: string; to: string; label: string; acts: Activity[] }

const monday = (s: string) => addDays(s, -((new Date(s + 'T00:00:00').getDay() + 6) % 7))
const monthStart = (s: string) => s.slice(0, 7) + '-01'
const addMonths = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setMonth(d.getMonth() + n, 1); return iso(d) }

// Buckets covering the period that ends on `end`, oldest first.
function buckets(period: PeriodId, end: string): Bucket[] {
  if (period === 'week') {
    return Array.from({ length: 7 }, (_, i) => { const d = addDays(monday(end), i); return { from: d, to: d, label: fmt(d, { weekday: 'narrow' }), acts: [] } })
  }
  if (period === 'year') {
    const first = addMonths(monthStart(end), -11)
    return Array.from({ length: 12 }, (_, i) => {
      const from = addMonths(first, i)
      return { from, to: addDays(addMonths(from, 1), -1), label: fmt(from, { month: 'narrow' }), acts: [] }
    })
  }
  const n = PERIODS.find((p) => p.id === period)!.days / 7
  return Array.from({ length: n }, (_, i) => {
    const from = addDays(monday(end), -7 * (n - 1 - i)), to = addDays(from, 6)
    return { from, to, label: fmt(from, { day: 'numeric', month: 'short' }), acts: [] }
  })
}

const sum = (xs: Activity[], f: (a: Activity) => number | null | undefined) => xs.reduce((t, a) => t + (f(a) ?? 0), 0)
const km = (xs: Activity[]) => sum(xs, (a) => a.distance_m) / 1000
const hours = (s: number) => (s >= 5400 ? `${Math.floor(s / 3600)}h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}` : `${Math.round(s / 60)} min`)

// Average pace (run) or speed (bike) over a set of activities, weighted by distance, or null without distance.
function speed(xs: Activity[], g: Group) {
  const d = sum(xs, (a) => (a.distance_m && a.moving_s ? a.distance_m : 0)), t = sum(xs, (a) => (a.distance_m && a.moving_s ? a.moving_s : 0))
  if (!d || !t) return null
  return g === 'running' ? (t / d) * 1000 : g === 'swimming' ? (t / d) * 100 : (d / t) * 3.6
}
const speedLabel = (g: Group) => (g === 'running' ? 'Average pace' : g === 'swimming' ? 'Average pace per 100 m' : 'Average speed')
const speedText = (v: number | null, g: Group) => (v == null ? '–' : g === 'running' ? `${pace(v)}/km` : g === 'swimming' ? `${pace(v)}/100 m` : `${v.toFixed(1)} km/h`)

export function ProgressChart({ activities }: { activities: Activity[] }) {
  const present = useMemo(() => new Set(activities.map(groupOf)), [activities])
  const groups = GROUPS.filter((g) => present.has(g.id))
  const [pick, setPick] = useState<Group>('running')
  const [period, setPeriod] = useState<PeriodId>('3m')
  const [metric, setMetric] = useState<'distance' | 'time'>('distance')
  const [hover, setHover] = useState<number | null>(null)
  const group = present.has(pick) ? pick : groups[0]?.id
  const mine = useMemo(() => activities.filter((a) => groupOf(a) === group), [activities, group])

  const end = today()
  const rows = useMemo(() => {
    const bs = buckets(period, end)
    for (const b of bs) b.acts = mine.filter((a) => a.date >= b.from && a.date <= b.to)
    return bs
  }, [mine, period, end])
  if (!groups.length || !group) return null

  const days = PERIODS.find((p) => p.id === period)!.days
  const from = rows[0].from
  const now = mine.filter((a) => a.date >= from && a.date <= end)
  // The period just before, same length, to show whether this one is up or down.
  const prevFrom = period === 'year' ? addMonths(from, -12) : addDays(from, -days)
  const before = mine.filter((a) => a.date >= prevFrom && a.date < from)
  const hasBefore = mine.some((a) => a.date < from) && before.length > 0

  const val = (xs: Activity[]) => (metric === 'distance' ? km(xs) : sum(xs, (a) => a.moving_s) / 60)
  const vals = rows.map((r) => val(r.acts))
  const max = Math.max(1, ...vals)
  const showValues = rows.length <= 13
  const every = rows.length > 13 ? 4 : 1
  const current = rows.findIndex((r) => r.from <= end && end <= r.to)
  const active = hover ?? (current >= 0 ? current : rows.length - 1)
  const fmtVal = (v: number) => (metric === 'distance' ? (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' km' : hours(v * 60))

  const delta = (a: number, b: number, unit: string, lowerBetter = false) => {
    if (!hasBefore || !b) return ''
    const d = a - b
    const arrow = d === 0 ? '=' : (d > 0) !== lowerBetter ? '▲' : '▼'
    return `${arrow} ${Math.abs(d) < 10 ? Math.abs(d).toFixed(1) : Math.round(Math.abs(d))}${unit} vs before`
  }
  const sp = speed(now, group), spBefore = speed(before, group)
  const trend = rows.map((r) => speed(r.acts, group))
  const showSpeed = ['running', 'cycling', 'swimming'].includes(group) && trend.some((v) => v != null)
  const ascent = sum(now, (a) => a.ascent_m)

  return (
    <section className="week progress">
      <h2>Progress <span>{GROUPS.find((g) => g.id === group)!.label.toLowerCase()}</span></h2>
      <div className="chips" role="group" aria-label="Activity">
        {groups.map((g) => <button key={g.id} type="button" aria-pressed={g.id === group} onClick={() => { setPick(g.id); setHover(null) }}>{g.label}</button>)}
      </div>
      <div className="chips" role="group" aria-label="Period">
        {PERIODS.map((p) => <button key={p.id} type="button" aria-pressed={p.id === period} onClick={() => { setPeriod(p.id); setHover(null) }}>{p.label}</button>)}
      </div>

      <div className="tiles">
        <Tile label="Distance" value={`${km(now) >= 100 ? Math.round(km(now)) : km(now).toFixed(1)} km`} sub={delta(km(now), km(before), ' km') || `${now.length} session${now.length === 1 ? '' : 's'}`} />
        <Tile label="Time" value={hours(sum(now, (a) => a.moving_s))} sub={delta(sum(now, (a) => a.moving_s) / 60, sum(before, (a) => a.moving_s) / 60, ' min') || `${now.length} session${now.length === 1 ? '' : 's'}`} />
        {showSpeed && <Tile label={speedLabel(group)} value={speedText(sp, group)} sub={sp != null && spBefore != null && hasBefore ? (group === 'cycling' ? delta(sp, spBefore, ' km/h') : delta(sp, spBefore, ' s', true)) : ' '} />}
        {ascent > 0 && <Tile label="Climbing" value={`${Math.round(ascent)} m`} sub={delta(ascent, sum(before, (a) => a.ascent_m), ' m')} />}
      </div>

      <div className="chips" role="group" aria-label="Metric">
        <button type="button" aria-pressed={metric === 'distance'} onClick={() => setMetric('distance')}>Distance</button>
        <button type="button" aria-pressed={metric === 'time'} onClick={() => setMetric('time')}>Time</button>
      </div>
      <p className="readout"><b>{fmtVal(vals[active])}</b> · {rows[active].from === rows[active].to ? fmt(rows[active].from, { weekday: 'short', day: 'numeric', month: 'short' }) : period === 'year' ? fmt(rows[active].from, { month: 'long', year: 'numeric' }) : `${fmt(rows[active].from, { day: 'numeric', month: 'short' })} – ${fmt(rows[active].to, { day: 'numeric', month: 'short' })}`} · {rows[active].acts.length} session{rows[active].acts.length === 1 ? '' : 's'}</p>
      <div className="bars pbars" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }} onPointerLeave={() => setHover(null)}>
        {rows.map((r, i) => (
          <button type="button" key={r.from} className={`bar${i === active ? ' current' : ''}`} aria-label={`${r.label}: ${fmtVal(vals[i])}`} onPointerEnter={() => setHover(i)} onClick={() => setHover(i)}>
            <div className="stack" style={{ height: `${(vals[i] / max) * 100}%` }}><i className={`${group === 'cycling' ? 'bikeseg' : group === 'running' ? 'cardioseg' : 'otherseg'}`} style={{ flex: 1 }} /></div>
            <b>{showValues && vals[i] ? Math.round(vals[i]) : ''}</b>
            <small>{i % every === 0 || i === rows.length - 1 ? r.label : ''}</small>
          </button>
        ))}
      </div>
      {showSpeed && <SpeedLine unit={period === 'week' ? 'day' : period === 'year' ? 'month' : 'week'} rows={rows} trend={trend} group={group} active={active} onHover={setHover} />}
      {!now.length && <p className="note">No {GROUPS.find((g) => g.id === group)!.label.toLowerCase()} in this period.</p>}
    </section>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="tile"><small>{label}</small><b>{value}</b><span>{sub || ' '}</span></div>
}

// Average pace or speed per bucket. Faster is higher on the chart for both.
function SpeedLine({ unit, rows, trend, group, active, onHover }: { unit: string; rows: Bucket[]; trend: (number | null)[]; group: Group; active: number; onHover: (i: number | null) => void }) {
  const W = 320, H = 110, P = { l: 44, r: 10, t: 10, b: 8 }
  const pts = trend.map((v, i) => (v == null ? null : { i, v })).filter((p): p is { i: number; v: number } => p !== null)
  if (pts.length < 2) return <p className="note">{speedLabel(group)} needs two buckets with distance to draw a trend.</p>
  const vs = pts.map((p) => p.v)
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || 1) * 0.15
  const slowIsHigh = group !== 'cycling' // pace: smaller number = faster = should sit higher
  const y = (v: number) => P.t + (slowIsHigh ? (v - (lo - pad)) / (hi - lo + 2 * pad) : 1 - (v - (lo - pad)) / (hi - lo + 2 * pad)) * (H - P.t - P.b)
  const x = (i: number) => P.l + (rows.length === 1 ? 0 : (i / (rows.length - 1)) * (W - P.l - P.r))
  const tick = (v: number) => (slowIsHigh ? pace(v) : v.toFixed(1))
  return (
    <>
      <p className="readout">{speedLabel(group)} per {unit}</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`${speedLabel(group)} from ${tick(pts[0].v)} to ${tick(pts.at(-1)!.v)}`}>
        {[hi, (hi + lo) / 2, lo].map((t) => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" /><text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="axis">{tick(t)}</text></g>)}
        <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} className="line" />
        {pts.map((p) => (
          <g key={p.i} onPointerEnter={() => onHover(p.i)} onClick={() => onHover(p.i)}>
            <circle cx={x(p.i)} cy={y(p.v)} r={14} className="hit" />
            <circle cx={x(p.i)} cy={y(p.v)} r={p.i === active ? 5 : 3} className="dot" />
          </g>
        ))}
      </svg>
    </>
  )
}
