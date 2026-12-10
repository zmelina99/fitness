// "How hard was it?" on a 1–10 scale (session RPE). One tap; tap again to clear.
const WORDS = ['', 'Very easy', 'Very easy', 'Easy', 'Easy', 'Moderate', 'Moderate', 'Hard', 'Hard', 'Very hard', 'Max effort']

export function EffortPicker({ value, onChange, label = 'How hard was it?' }: { value?: number; onChange: (v?: number) => void; label?: string }) {
  return (
    <fieldset className="effort">
      <legend>{label} <b>{value ? `${value} · ${WORDS[value]}` : ''}</b></legend>
      <div role="radiogroup" aria-label={label}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}: ${WORDS[n]}`}
            className={value === n ? 'on' : value && n < value ? 'under' : ''} onClick={() => onChange(value === n ? undefined : n)}>{n}</button>
        ))}
      </div>
    </fieldset>
  )
}

export const effortWord = (n?: number) => (n ? WORDS[n] : '')
