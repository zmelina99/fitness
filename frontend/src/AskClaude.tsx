import { useEffect, useRef, useState } from 'react'
import { buildContext, type AskData } from './askContext'
import { applyEdit, describe, type Edit } from './planEdit'
import { today, type Store } from './store'

type Msg = { role: 'user' | 'assistant'; content: string }
type Sample = ((input: Msg[] | string, opts?: { tools?: unknown[]; onText?: (e: { text: string }) => void; signal?: AbortSignal; modelTier?: string; cache?: boolean }) => Promise<{ text: string }>) | null

const SYSTEM = `You are the coach for one athlete who combines Olympic weightlifting with endurance training (target: a duathlon). Answer her question using ONLY the data briefing below. Be direct and concrete, plain words, under 150 words unless she asks for more. If the data does not answer the question, say what is missing instead of guessing. Pain and injury: be cautious; for anything that sounds serious, tell her to see her physio or doctor. You are not a doctor. Reply in the language she writes in.

You can propose changes to her training plan with the tools move_session, swap_sessions and edit_session. A tool only PROPOSES: she sees the change and taps Apply or Dismiss. So say "I've proposed", never "I've changed". Only propose a change when she asks for one or clearly agrees to your suggestion. Past days and days already marked done or missed cannot change. If a tool returns an error, tell her why and offer an alternative.`

const IDEAS = ['How did my week go?', 'Should I push or hold back tomorrow?', 'Is my running getting more efficient?', 'Any pattern in my pain?']

type Pending = { edit: Edit; text: string }

export function AskClaude({ data, store }: { data: AskData; store?: Store }) {
  const [sample, setSample] = useState<Sample>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const abort = useRef<AbortController>(undefined)
  const [pending, setPending] = useState<Pending[]>([])
  const [applied, setApplied] = useState('')
  const latest = useRef(data)
  latest.current = data

  // The plan as it would look with every pending change applied, so a second proposal sees the first.
  const preview = (extra: Edit[]) => {
    let plan = latest.current.plan
    for (const e of extra) {
      if (!plan) return { error: 'There is no plan yet.' }
      const r = applyEdit(plan, latest.current.status, e, today())
      if (r.error) return { error: r.error }
      plan = r.plan
    }
    return { plan }
  }
  const propose = (e: Edit) => {
    const r = preview([...pending.map((p) => p.edit), e])
    if (r.error) return { error: r.error }
    setPending((p) => [...p, { edit: e, text: describe(e) }]); setApplied('')
    return { ok: true, note: 'Proposed. Waiting for her to tap Apply.' }
  }
  const str = { type: 'string' }
  const tools = [
    { name: 'move_session', description: 'Propose moving a planned session to an empty day. Dates are YYYY-MM-DD.', inputSchema: { type: 'object', properties: { from: str, to: str }, required: ['from', 'to'] }, execute: (i: { from: string; to: string }) => propose({ op: 'move', from: i.from, to: i.to }) },
    { name: 'swap_sessions', description: 'Propose swapping the sessions on two days.', inputSchema: { type: 'object', properties: { a: str, b: str }, required: ['a', 'b'] }, execute: (i: { a: string; b: string }) => propose({ op: 'swap', a: i.a, b: i.b }) },
    { name: 'edit_session', description: 'Propose changing a session\'s title, detail or type (easy, quality, long, test, race, bike, travel).', inputSchema: { type: 'object', properties: { date: str, title: str, detail: str, type: str }, required: ['date'] }, execute: (i: { date: string; title?: string; detail?: string; type?: string }) => propose({ op: 'edit', date: i.date, title: i.title, detail: i.detail, type: i.type }) },
  ]
  async function apply() {
    const r = preview(pending.map((p) => p.edit))
    if (r.error || !r.plan || !store) { setErr(r.error ?? 'Could not save the plan.'); return }
    try { await store.savePlan(r.plan); setApplied(`Plan updated (${pending.length} change${pending.length > 1 ? 's' : ''}).`); setPending([]) }
    catch { setErr('Could not save the plan. Try again.') }
  }

  useEffect(() => {
    let live = true
    window.claude?.use('sample').then((s) => { if (live && s) setSample(() => s) }).catch(() => {})
    return () => { live = false; abort.current?.abort() }
  }, [])

  if (!sample) return null

  async function ask(text: string) {
    text = text.trim()
    if (!text || busy || !sample) return
    const history: Msg[] = [...msgs, { role: 'user', content: text }]
    setMsgs([...history, { role: 'assistant', content: '' }]); setQ(''); setErr(''); setBusy(true)
    abort.current = new AbortController()
    // Memoryless: every call carries the instructions, the data briefing and the conversation so far.
    const input: Msg[] = [{ role: 'user', content: `${SYSTEM}\n\nDATA BRIEFING\n${buildContext(data)}\n\nConversation follows.` }, { role: 'assistant', content: 'Understood. Ask me.' }, ...history]
    try {
      const r = await sample(input, { signal: abort.current.signal, cache: false, tools, onText: ({ text: t }) => setMsgs([...history, { role: 'assistant', content: t }]) })
      setMsgs([...history, { role: 'assistant', content: r.text }])
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code
      setMsgs(history)
      setErr(code === 'rate_limited' ? 'Too many questions in a row. Wait a minute and try again.' : code === 'not_granted' ? 'Claude is not allowed to answer here.' : 'Could not get an answer. Try again.')
    } finally { setBusy(false) }
  }

  return (
    <section className="card ask">
      <h2>Ask Claude</h2>
      {!msgs.length && <div className="chips">{IDEAS.map((i) => <button key={i} onClick={() => ask(i)} disabled={busy}>{i}</button>)}</div>}
      {msgs.map((m, i) => <p key={i} className={m.role === 'user' ? 'q' : 'a'}>{m.content || 'Thinking…'}</p>)}
      {err && <p className="note">{err}</p>}
      {!!pending.length && (
        <div className="proposal">
          <b>Proposed plan changes</b>
          <ul>{pending.map((p, i) => <li key={i}>{p.text}</li>)}</ul>
          <div><button type="button" onClick={apply}>Apply</button> <button type="button" className="ghost" onClick={() => setPending([])}>Dismiss</button></div>
        </div>
      )}
      {applied && <p className="note">{applied}</p>}
      <form onSubmit={(e) => { e.preventDefault(); ask(q) }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your training…" aria-label="Ask Claude" disabled={busy} />
        <button type="submit" disabled={busy || !q.trim()}>Ask</button>
      </form>
      {!!msgs.length && <button type="button" className="link" onClick={() => { abort.current?.abort(); setMsgs([]); setErr(''); setPending([]); setApplied('') }}>New conversation</button>}
      <small>Claude reads your last few weeks of plan, gym, runs, recovery and pain. Answers aren't saved. Plan changes only happen when you tap Apply.</small>
    </section>
  )
}
