import { useState } from 'react'

export type Scores = Record<string, number>
const tone = (v: number) => (v <= 2 ? 'ok' : v <= 5 ? 'mid' : 'bad')

// Tap an area to rate it 0–10. Untouched areas aren't recorded.
export function PainPicker({ areas, value, onChange }: { areas: string[]; value: Scores; onChange: (v: Scores) => void }) {
  const [extra, setExtra] = useState<string[]>([])
  const [other, setOther] = useState('')
  const all = [...new Set([...areas, ...extra, ...Object.keys(value)])]
  const toggle = (a: string) => {
    const next = { ...value }
    if (a in next) delete next[a]; else next[a] = 0
    onChange(next)
  }
  const add = () => {
    const a = other.trim()
    if (!a) return
    setExtra([...extra, a]); onChange({ ...value, [a]: 0 }); setOther('')
  }
  return (
    <div className="pain">
      <div className="chips">
        {all.map((a) => (
          <button type="button" key={a} aria-pressed={a in value} onClick={() => toggle(a)}>{a}</button>
        ))}
      </div>
      {Object.entries(value).map(([a, v]) => (
        <label key={a} className="slider">
          <span>{a}</span>
          <input type="range" min={0} max={10} value={v} onChange={(e) => onChange({ ...value, [a]: +e.target.value })} />
          <b className={tone(v)}>{v}</b>
        </label>
      ))}
      <div className="other">
        <input placeholder="Other area" aria-label="Other area" value={other} onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
        <button type="button" className="ghost" onClick={add}>Add</button>
      </div>
    </div>
  )
}
