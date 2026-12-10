import { fmt, type CoachDay, type CoachNote, type Store } from './store'
import { AskClaude } from './AskClaude'
import type { AskData } from './askContext'

const SLOTS = [['evening', 'Evening'], ['morning', 'Morning']] as const

// The newest note: tonight's if written, else this morning's, else the last day with one.
export function latestNote(days?: CoachDay[]) {
  const d = [...(days ?? [])].sort((a, b) => b.date.localeCompare(a.date))[0]
  if (!d) return undefined
  if (d.evening) return { note: d.evening, slot: 'Evening' }
  if (d.morning) return { note: d.morning, slot: 'Morning' }
}

export function CoachView({ days, ask, store }: { days?: CoachDay[]; ask: AskData; store?: Store }) {
  if (!days) return <p className="note">Loading…</p>
  const sorted = [...days].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14)
  return (
    <>
      <header className="hero">
        <p className="eyebrow">Your coach</p>
        <h1>Daily check-ins</h1>
        <p>A plan for the day at 9:00 and a review at 22:00, from your plan, gym log, pain check-ins and Garmin runs.</p>
      </header>
      <AskClaude data={ask} store={store} />
      {!sorted.length && <p className="note">No notes yet. The first one arrives at the next 9:00 or 22:00 run.</p>}
      {sorted.map((d) => (
        <section key={d.date} className="week">
          <h2>{fmt(d.date, { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
          {SLOTS.map(([k, label]) => d[k] && <Note key={k} note={d[k]!} label={label} />)}
        </section>
      ))}
    </>
  )
}

function Note({ note, label }: { note: CoachNote; label: string }) {
  const time = new Date(note.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return (
    <article className="card coach">
      <small>{label} · {time}</small>
      <b className="headline">{note.headline}</b>
      <List title={label === 'Evening' ? 'Tomorrow' : 'Today'} items={note.plan} />
      <List title="Done" items={note.done} cls="tick-ok" />
      <List title="Missing" items={note.missing} cls="tick-bad" />
      <Para title="Pain" text={note.pain} />
      <Para title="Runs & bikes" text={note.cardio} />
      <Para title="Coach's note" text={note.coach} />
    </article>
  )
}

function List({ title, items, cls }: { title: string; items: string[]; cls?: string }) {
  if (!items?.length) return null
  return <div><h3>{title}</h3><ul className={cls}>{items.map((x) => <li key={x}>{x}</li>)}</ul></div>
}

function Para({ title, text }: { title: string; text: string }) {
  if (!text) return null
  return <div><h3>{title}</h3><p>{text}</p></div>
}
