import { useEffect, useRef, useState } from 'react'
import { buildContext, type AskData } from './askContext'

type Msg = { role: 'user' | 'assistant'; content: string }
type Sample = ((input: Msg[] | string, opts?: { onText?: (e: { text: string }) => void; signal?: AbortSignal; modelTier?: string; cache?: boolean }) => Promise<{ text: string }>) | null

const SYSTEM = `You are the coach for one athlete who combines Olympic weightlifting with endurance training (target: a duathlon). Answer her question using ONLY the data briefing below. Be direct and concrete, plain words, under 150 words unless she asks for more. If the data does not answer the question, say what is missing instead of guessing. Pain and injury: be cautious; for anything that sounds serious, tell her to see her physio or doctor. You are not a doctor. Reply in the language she writes in.`

const IDEAS = ['How did my week go?', 'Should I push or hold back tomorrow?', 'Is my running getting more efficient?', 'Any pattern in my pain?']

export function AskClaude({ data }: { data: AskData }) {
  const [sample, setSample] = useState<Sample>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const abort = useRef<AbortController>(undefined)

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
      const r = await sample(input, { signal: abort.current.signal, cache: false, onText: ({ text: t }) => setMsgs([...history, { role: 'assistant', content: t }]) })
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
      <form onSubmit={(e) => { e.preventDefault(); ask(q) }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your training…" aria-label="Ask Claude" disabled={busy} />
        <button type="submit" disabled={busy || !q.trim()}>Ask</button>
      </form>
      {!!msgs.length && <button type="button" className="link" onClick={() => { abort.current?.abort(); setMsgs([]); setErr('') }}>New conversation</button>}
      <small>Claude reads your last few weeks of plan, gym, runs, recovery and pain. Answers aren't saved.</small>
    </section>
  )
}
