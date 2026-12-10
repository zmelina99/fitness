import { fmt } from './store'
import { type LoadSession, type PainAfter, type Ratio, type Signal, weeklyLoad } from './load'

const ICON = { ok: '✓', mid: '!', bad: '▲' } as const
const short = (s: string) => fmt(s, { day: 'numeric', month: 'short' })

type Props = { ratio: Ratio; all: LoadSession[]; weeks: string[]; body: { date: string; signals: Signal[]; flags: number } | null; painAfter: PainAfter[] }

export function TrainingLoad({ ratio, all, weeks, body, painAfter }: Props) {
  const rows = weeklyLoad(all, weeks)
  const max = Math.max(1, ...rows.map((r) => r.gym + r.cardio))
  const week = all.filter((s) => s.date >= weeks.at(-1)!).length
  return (
    <>
      <section className="week">
        <h2>Training load <span>last 7 days vs your 4-week average</span></h2>
        <div className="card">
          <div className="signal">
            <span className="ratio">{ratio.ratio != null ? `${ratio.ratio}×` : '–'}</span>
            <span className={`status ${ratio.tone}`}><span aria-hidden="true">{ICON[ratio.tone]}</span>{ratio.ratio == null ? 'Not enough data' : ratio.tone === 'ok' ? 'Safe range' : ratio.tone === 'bad' ? 'Too much' : ratio.ratio < 0.8 ? 'Light' : 'Big jump'}</span>
          </div>
          <p>{ratio.text}</p>
          <small className="hint">Load = how hard each session felt (1–10) × minutes. {ratio.acute} this week, {ratio.chronic} a usual week. {ratio.estimatedShare > 0 && `${Math.round(ratio.estimatedShare * 100)}% of this week's sessions aren't rated yet, so their effort is estimated: rate them in the Plan tab, the Gym form or under Activities.`}</small>
        </div>
        <div className="bars">
          {rows.map((r, i) => (
            <div key={r.w} className={`bar${i === rows.length - 1 ? ' current' : ''}`} title={`Week of ${short(r.w)}: gym ${r.gym}, cardio ${r.cardio}`}>
              <div className="stack" style={{ height: `${((r.gym + r.cardio) / max) * 100}%` }}>
                <i className="cardioseg" style={{ flex: r.cardio }} /><i className="gymseg" style={{ flex: r.gym }} />
              </div>
              <b>{r.gym + r.cardio || ''}</b>
              <small>{short(r.w)}</small>
            </div>
          ))}
        </div>
        <p className="legendline"><i className="cardioseg" /> cardio <i className="gymseg" /> gym{week ? '' : ' · nothing logged yet this week'}</p>
      </section>

      {body && body.signals.length > 0 && (
        <section className="week">
          <h2>Your body this morning <span>{short(body.date)} vs your last 7 nights</span></h2>
          <p className={`status ${body.flags === 0 ? 'ok' : 'mid'}`}><span aria-hidden="true">{body.flags === 0 ? '✓' : '!'}</span>
            {body.flags === 0 ? 'Recovered: train as planned' : body.flags === 1 ? 'One sign of fatigue: keep today easy to moderate' : 'Several signs of fatigue: take it easy today'}</p>
          <div className="tiles">
            {body.signals.map((s) => (
              <div key={s.label} className="tile"><small>{s.label} {s.tone === 'mid' && <span className="status mid" aria-label="worse than usual">!</span>}</small><b>{s.value}</b><span>{s.note}</span></div>
            ))}
          </div>
          {painAfter.length > 0 && (
            <ul className="painafter">
              {painAfter.map((p) => <li key={p.area + p.date} className="flag">{p.area} went from {p.before} to {p.after}/10 the day after {p.session} ({short(p.date)}). Repeat that session's loads next time, don't progress.</li>)}
            </ul>
          )}
        </section>
      )}
    </>
  )
}
