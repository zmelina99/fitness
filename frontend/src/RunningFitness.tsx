import { useMemo, useState } from 'react'
import { dur, fmt, isBike, isRun, pace, sportLabel, today, type Activity, type Effort, type Store, type SyncInfo, type Wellness } from './store'
import { addDays } from './load'
import { EffortPicker } from './EffortPicker'

type Props = { runs: Activity[]; wellness: Wellness[]; sync: SyncInfo | null; weeks: string[]; efforts?: Effort[]; store?: Store }

const short = (s: string) => fmt(s, { day: 'numeric', month: 'short' })

export function RunningFitness({ runs, wellness, sync, weeks, efforts = [], store }: Props) {
  const sorted = useMemo(() => [...runs].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), [runs])
  if (!runs.length && !wellness.length) {
    return (
      <section className="week">
        <h2>Running fitness</h2>
        <p className="note">Pace at the same heart rate, weekly cardio time and recovery appear here once Garmin is connected.</p>
        <SyncLine sync={sync} />
      </section>
    )
  }
  return (
    <>
      <Recovery wellness={wellness} />
      <Efficiency runs={sorted.filter((a) => a.pace_at_hr)} />
      <WeeklyTime runs={sorted} weeks={weeks} />
      <Recent runs={[...sorted].reverse()} efforts={efforts} store={store} />
      <SyncLine sync={sync} />
    </>
  )
}

function Recovery({ wellness }: { wellness: Wellness[] }) {
  const last = [...wellness].sort((a, b) => b.date.localeCompare(a.date))[0]
  if (!last) return null
  const week = wellness.filter((w) => w.date > addDays(last.date, -7))
  const avg = (k: keyof Wellness) => {
    const xs = week.map((w) => w[k]).filter((x): x is number => typeof x === 'number')
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null
  }
  const vs = (v: number | null | undefined, a: number | null) => (v != null && a != null ? `7-day avg ${a}` : '')
  return (
    <section className="week">
      <h2>Recovery <span>{last.date === today() ? 'last night' : short(last.date)}</span></h2>
      <div className="tiles">
        <Tile label="Sleep" value={last.sleep_s ? dur(last.sleep_s).replace(/:\d\d$/, 'h') : '–'} sub={last.sleep_score ? `score ${last.sleep_score}` : ''} />
        <Tile label="HRV" value={last.hrv_last_night_ms ? `${Math.round(last.hrv_last_night_ms)}` : '–'} sub={[last.hrv_status?.toLowerCase(), last.hrv_weekly_avg_ms ? `week ${Math.round(last.hrv_weekly_avg_ms)} ms` : ''].filter(Boolean).join(' · ')} />
        <Tile label="Resting HR" value={last.resting_hr ? `${last.resting_hr}` : '–'} sub={vs(last.resting_hr, avg('resting_hr'))} />
        <Tile label="Body Battery" value={last.body_battery_high != null ? `${last.body_battery_high}` : '–'} sub={last.training_readiness != null ? `readiness ${last.training_readiness}` : 'peak today'} />
      </div>
    </section>
  )
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="tile"><small>{label}</small><b>{value}</b><span>{sub || ' '}</span></div>
}

// Pace while heart rate sits in a fixed band, on steady stretches only (see backend export.steady).
// Faster at the same HR = a bigger aerobic base.
function Efficiency({ runs }: { runs: Activity[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const band = runs[0]?.pace_at_hr
  if (!runs.length) {
    return (
      <section className="week">
        <h2>Aerobic efficiency</h2>
        <p className="note">Shows up after a run with at least 2 minutes of steady pace at heart rate 140–150. Intervals don't count: heart rate lags behind the pace. Keep an easy block at one pace and let your heart rate settle there.</p>
      </section>
    )
  }
  const W = 320, H = 150, P = { l: 40, r: 10, t: 12, b: 22 }
  const ys = runs.map((r) => r.pace_at_hr!.pace_s_km)
  const lo = Math.min(...ys) - 10, hi = Math.max(...ys) + 10
  const x = (i: number) => P.l + (runs.length === 1 ? (W - P.l - P.r) / 2 : (i / (runs.length - 1)) * (W - P.l - P.r))
  const y = (v: number) => P.t + ((v - lo) / (hi - lo)) * (H - P.t - P.b) // faster pace = higher on the chart
  const ticks = [lo + 10, Math.round((lo + hi) / 2), hi - 10]
  const active = hover ?? runs.length - 1
  const a = runs[active]
  const first = ys[0], last = ys.at(-1)!
  return (
    <section className="week">
      <h2>Aerobic efficiency <span>pace at HR {band!.lo}–{band!.hi}</span></h2>
      <p className="readout"><b>{pace(a.pace_at_hr!.pace_s_km)}/km</b> · {short(a.date)} · {Math.round(a.pace_at_hr!.seconds / 60)} min in the band</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Pace at heart rate ${band!.lo} to ${band!.hi}, ${runs.length} runs, from ${pace(first)} to ${pace(last)} per km`} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} className="grid" /><text x={P.l - 6} y={y(t) + 4} textAnchor="end" className="axis">{pace(t)}</text></g>
        ))}
        <polyline points={runs.map((r, i) => `${x(i)},${y(r.pace_at_hr!.pace_s_km)}`).join(' ')} className="line" />
        {runs.map((r, i) => (
          <g key={r.id} onPointerEnter={() => setHover(i)} onClick={() => setHover(i)}>
            <circle cx={x(i)} cy={y(r.pace_at_hr!.pace_s_km)} r={16} className="hit" />
            <circle cx={x(i)} cy={y(r.pace_at_hr!.pace_s_km)} r={i === active ? 6 : 4} className="dot" />
          </g>
        ))}
        <text x={P.l} y={H - 4} className="axis">{short(runs[0].date)}</text>
        {runs.length > 1 && <text x={W - P.r} y={H - 4} textAnchor="end" className="axis">{short(runs.at(-1)!.date)}</text>}
      </svg>
      {runs.length > 1 && <p className="note">{last < first ? `${first - last} s/km faster at the same heart rate since ${short(runs[0].date)}.` : last > first ? `${last - first} s/km slower than on ${short(runs[0].date)}. Heat, fatigue and a wrist sensor can all do this; watch the trend over weeks.` : 'Same pace as your first run in the band.'}</p>}
    </section>
  )
}

function WeeklyTime({ runs, weeks }: { runs: Activity[]; weeks: string[] }) {
  const rows = weeks.map((w) => {
    const end = addDays(w, 6)
    const inWeek = runs.filter((a) => a.date >= w && a.date <= end)
    const min = (f: (a: Activity) => boolean) => Math.round(inWeek.filter(f).reduce((t, a) => t + (a.moving_s ?? 0), 0) / 60)
    return { w, run: min(isRun), bike: min(isBike), other: min((a) => !isRun(a) && !isBike(a)) }
  })
  const max = Math.max(1, ...rows.map((r) => r.run + r.bike + r.other))
  return (
    <section className="week">
      <h2>Activity time <span>minutes per week, gym not included</span></h2>
      <div className="bars">
        {rows.map((r, i) => (
          <div key={r.w} className={`bar${i === rows.length - 1 ? ' current' : ''}`} title={`${r.run} min run, ${r.bike} min bike, ${r.other} min other`}>
            <div className="stack" style={{ height: `${((r.run + r.bike + r.other) / max) * 100}%` }}>
              <i className="bikeseg" style={{ flex: r.bike }} /><i className="otherseg" style={{ flex: r.other }} /><i className="cardioseg" style={{ flex: r.run }} />
            </div>
            <b>{r.run + r.bike + r.other || ''}</b>
            <small>{short(r.w)}</small>
          </div>
        ))}
      </div>
      <p className="legendline"><i className="cardioseg" /> run <i className="otherseg" /> swim, hike, other <i className="bikeseg" /> bike</p>
    </section>
  )
}

function Recent({ runs, efforts, store }: { runs: Activity[]; efforts: Effort[]; store?: Store }) {
  const rated = new Map(efforts.map((e) => [e.id, e.rpe]))
  const [all, setAll] = useState(false)
  if (!runs.length) return null
  return (
    <section className="week">
      <h2>Activities <span>{runs.length} in the last year</span></h2>
      <ul>
        {(all ? runs : runs.slice(0, 6)).map((a) => (
          <li key={a.id}>
            <details className={`row act ${isBike(a) ? 'bike' : isRun(a) ? 'easy' : 'other'}`}>
              <summary>
                <time><b>{fmt(a.date, { day: 'numeric' })}</b><small>{fmt(a.date, { weekday: 'short' })}</small></time>
                <div>
                  <small className="kind">{sportLabel(a)} · {a.start}</small>
                  <b>{a.distance_m ? (a.sport === 'swimming' ? `${Math.round(a.distance_m)} m` : `${(a.distance_m / 1000).toFixed(2)} km`) : dur(a.moving_s)} {speedText(a)}</b>
                  <span>{[dur(a.moving_s), a.avg_hr && `HR ${a.avg_hr}/${a.max_hr ?? '–'}`, a.cadence_spm && isRun(a) && `${a.cadence_spm} spm`, rated.get(`act-${a.id}`) && `effort ${rated.get(`act-${a.id}`)}/10`].filter(Boolean).join(' · ')}</span>
                </div>
              </summary>
              <Detail a={a} rpe={rated.get(`act-${a.id}`)} onRate={store ? (rpe) => store.saveEffort({ id: `act-${a.id}`, date: a.date, rpe: rpe ?? 0, saved: Date.now() }) : undefined} />
            </details>
          </li>
        ))}
      </ul>
      {runs.length > 6 && <button type="button" className="ghost more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${runs.length}`}</button>}
    </section>
  )
}

function speedText(a: Activity) {
  if (isRun(a)) return a.pace_s_km ? `· ${pace(a.pace_s_km)}/km` : ''
  if (a.sport === 'swimming') return a.pace_s_100m ? `· ${pace(a.pace_s_100m)}/100 m` : ''
  return a.speed_kmh && a.distance_m ? `· ${a.speed_kmh} km/h` : ''
}

function Detail({ a, rpe, onRate }: { a: Activity; rpe?: number; onRate?: (rpe?: number) => void }) {
  const total = Object.values(a.hr_bands).reduce((x, y) => x + y, 0)
  return (
    <div className="detail">
      {onRate && <EffortPicker value={rpe || undefined} onChange={onRate} />}
      {a.drift_pct != null && <p>Heart-rate drift: <b>{a.drift_pct}%</b> {a.drift_pct <= 5 ? '(steady, well paced)' : '(HR climbed at the same pace: the effort was above easy)'}</p>}
      {a.hr_spikes > 0 && <p>{a.hr_spikes} sudden HR jump{a.hr_spikes > 1 ? 's' : ''} at a steady pace: likely the wrist sensor, not you.</p>}
      {total > 0 && (
        <div className="bands" aria-label="Time per heart-rate band">
          {Object.entries(a.hr_bands).filter(([, s]) => s / total >= 0.02).map(([k, s]) => (
            <div key={k}><small>{k}–{+k + 9}</small><i style={{ width: `${(s / total) * 100}%` }} /><span>{Math.round(s / 60)}′</span></div>
          ))}
        </div>
      )}
      {a.laps.length > 1 && (
        <table className="laps">
          <thead><tr><th>Lap</th><th>Dist</th><th>Time</th><th>{isRun(a) ? 'Pace' : ''}</th><th>HR</th></tr></thead>
          <tbody>{a.laps.map((l, i) => (
            <tr key={i}><td>{i + 1}</td><td>{l.distance_m ? `${(l.distance_m / 1000).toFixed(2)}` : '–'}</td><td>{dur(l.moving_s)}</td><td>{isRun(a) ? pace(l.pace_s_km) : ''}</td><td>{l.avg_hr ?? '–'}/{l.max_hr ?? '–'}</td></tr>
          ))}</tbody>
        </table>
      )}
    </div>
  )
}

function SyncLine({ sync }: { sync: SyncInfo | null }) {
  if (!sync) return null
  const when = new Date(sync.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const bad = sync.status === 'failed'
  return <p className={`note${bad ? ' err' : ''}`}>{bad ? `Garmin sync failed (${when}). ${sync.errors?.[0] ?? ''}` : `Garmin synced ${when}${sync.status === 'partial' ? ', some data missing' : ''}.`}</p>
}
