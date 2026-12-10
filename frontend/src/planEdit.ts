// Plan changes proposed by "Ask Claude". Pure functions: each returns a new plan or an error,
// never touches the database. The app applies one only after she taps Apply.

import type { Plan, Session, Status } from './store'

export type Edit =
  | { op: 'move'; from: string; to: string }
  | { op: 'swap'; a: string; b: string }
  | { op: 'edit'; date: string; title?: string; detail?: string; type?: string }

export type Result = { plan: Plan; error?: undefined } | { plan?: undefined; error: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const find = (p: Plan, date: string) => {
  for (let w = 0; w < p.weeks.length; w++) {
    const i = p.weeks[w].sessions.findIndex((s) => s.date === date)
    if (i >= 0) return { w, i, s: p.weeks[w].sessions[i] }
  }
}
// The week a date falls in: the last week starting on or before it.
const weekFor = (p: Plan, date: string) => {
  let hit = -1
  p.weeks.forEach((w, i) => { if (w.start <= date) hit = i })
  return hit
}
const clone = (p: Plan): Plan => JSON.parse(JSON.stringify(p))
const sortWeeks = (p: Plan) => p.weeks.forEach((w) => w.sessions.sort((x, y) => x.date.localeCompare(y.date)))

export function applyEdit(plan: Plan, status: Status, e: Edit, today: string): Result {
  const dates = e.op === 'move' ? [e.from, e.to] : e.op === 'swap' ? [e.a, e.b] : [e.date]
  if (!dates.every((d) => DATE.test(d))) return { error: 'Dates must look like 2027-01-15.' }
  const p = clone(plan)

  if (e.op === 'edit') {
    const f = find(p, e.date)
    if (!f) return { error: `No session on ${e.date}.` }
    if (status[e.date]) return { error: `${e.date} is already marked ${status[e.date]}.` }
    if (e.title === undefined && e.detail === undefined && e.type === undefined) return { error: 'Nothing to change.' }
    if (e.title !== undefined) f.s.title = e.title
    if (e.detail !== undefined) f.s.detail = e.detail
    if (e.type !== undefined) f.s.type = e.type
    return { plan: p }
  }

  const [d1, d2] = e.op === 'move' ? [e.from, e.to] : [e.a, e.b]
  if (d1 === d2) return { error: 'Those are the same day.' }
  if (d1 < today || d2 < today) return { error: 'Past days are history; the plan can only change from today on.' }
  const f1 = find(p, d1)
  if (!f1) return { error: `No session on ${d1}.` }
  if (status[d1] || status[d2]) return { error: 'One of those days is already marked done or missed.' }
  const f2 = find(p, d2)

  if (e.op === 'move') {
    if (f2) return { error: `${d2} already has a session. Use swap instead.` }
    if (weekFor(p, d2) < 0) return { error: `${d2} is before the plan starts.` }
    const race = p.race.date
    if (d2 > race) return { error: `${d2} is after the race (${race}).` }
    const [s] = p.weeks[f1.w].sessions.splice(f1.i, 1)
    s.date = d2
    p.weeks[weekFor(p, d2)].sessions.push(s)
    sortWeeks(p)
    return { plan: p }
  }
  if (!f2) return { error: `No session on ${d2}. Use move instead.` }
  const a: Session = f1.s, b: Session = f2.s
  ;[a.date, b.date] = [b.date, a.date]
  // Put each session in the week its new date belongs to.
  for (const w of p.weeks) w.sessions = w.sessions.filter((x) => x !== a && x !== b)
  p.weeks[weekFor(p, a.date)].sessions.push(a)
  p.weeks[weekFor(p, b.date)].sessions.push(b)
  sortWeeks(p)
  return { plan: p }
}

export function describe(e: Edit): string {
  if (e.op === 'move') return `Move ${e.from} → ${e.to}`
  if (e.op === 'swap') return `Swap ${e.a} and ${e.b}`
  const bits = [e.title !== undefined && `title "${e.title}"`, e.detail !== undefined && `detail "${e.detail}"`, e.type !== undefined && `type ${e.type}`].filter(Boolean)
  return `Change ${e.date}: ${bits.join(', ')}`
}
