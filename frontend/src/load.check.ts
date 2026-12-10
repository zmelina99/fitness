// Run: npm run check:load
import assert from 'node:assert/strict'
import { addDays, loadRatio, morning, painAfter, sessions } from './load'

const t = '2026-12-10'
const w = (date: string, extra = {}) => ({ id: date, date, kind: 'Upper', lifts: [], notes: '', saved: 0, ...extra })
const g = (date: string, min: number) => ({ id: 'g' + date, date, start: '10:00', duration_s: min * 60, avg_hr: 120, max_hr: 150, calories: 0, training_load: 30, aerobic_te: 2, anaerobic_te: 1, hr_zones_s: [], trimp: 40 })
const run = (date: string, min: number) => ({ id: 'r' + date, date, start: '17:00', sport: 'running', distance_m: 4000, moving_s: min * 60, avg_hr: 165, max_hr: 180, pace_s_km: 420, speed_kmh: null, cadence_spm: 160, laps: [], hr_bands: {}, pace_at_hr: null, drift_pct: null, hr_spikes: 0 })

// A logged workout and a Garmin strength session on the same day count once, with the Garmin minutes.
let s = sessions({ workouts: [w(t, { rpe: 7 })], garminStrength: [g(t, 50), g('2026-12-08', 40)], activities: [], efforts: [], status: {} })
assert.equal(s.length, 2)
assert.deepEqual(s.map((x) => [x.date, x.minutes, x.rpe, x.estimated, x.load]), [['2026-12-08', 40, 6, true, 240], [t, 50, 7, false, 350]])

// Her rating replaces the guess for a Garmin run.
s = sessions({ workouts: [], garminStrength: [], activities: [run(t, 30)], efforts: [{ id: `act-r${t}`, date: t, rpe: 8, saved: 0 }], status: {} })
assert.deepEqual([s[0].rpe, s[0].estimated, s[0].load], [8, false, 240])

// A ticked plan session without Garmin uses the minutes in its title.
s = sessions({ workouts: [], garminStrength: [], activities: [], efforts: [], status: { [t]: 'done' },
  plan: { race: { name: '', date: '', format: '', goal: '' }, weeks: [{ label: '', start: t, sessions: [{ date: t, type: 'easy', title: "Easy 30'", detail: '' }] }] } })
assert.deepEqual([s[0].minutes, s[0].rpe, s[0].load], [30, 5, 150])

// Ratio: 4 steady weeks → ~1.0; double the last week → above 1.3.
const steady = Array.from({ length: 28 }, (_, i) => g(addDays(t, -i), i % 2 ? 0 : 60)).filter((x) => x.duration_s)
const base = sessions({ workouts: [], garminStrength: steady, activities: [], efforts: [], status: {} })
const r1 = loadRatio(base, t)
assert.ok(r1.ratio! > 0.85 && r1.ratio! < 1.15 && r1.tone === 'ok', JSON.stringify(r1))
const spike = sessions({ workouts: [], garminStrength: steady, activities: [0, 1, 2, 3, 4, 5].map((i) => run(addDays(t, -i), 60)), efforts: [], status: {} })
assert.ok(loadRatio(spike, t).ratio! > 1.3)
// Too little history: no ratio.
assert.equal(loadRatio(base.filter((x) => x.date > addDays(t, -10)), t).ratio, null)

// Morning: HRV 20% under her week and resting HR +6 → two flags.
const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(t, -1 - i), hrv_last_night_ms: 70, resting_hr: 52, sleep_s: 27000 }))
const m = morning([...days, { date: t, hrv_last_night_ms: 56, resting_hr: 58, sleep_s: 27000, sleep_score: 80 }], t)!
assert.equal(m.flags, 2)

// Pain: knee 3 before Lower on the 8th, 5 on the 9th → flagged.
const p = (date: string, v: number) => ({ id: date, date, context: '', scores: { 'Left knee': v }, note: '', saved: 0 })
const pa = painAfter([p('2026-12-07', 3), p('2026-12-09', 5)], sessions({ workouts: [w('2026-12-08', { kind: 'Lower' })], garminStrength: [], activities: [], efforts: [], status: {} }), t)
assert.deepEqual(pa.map((x) => [x.area, x.before, x.after, x.date]), [['Left knee', 3, 5, '2026-12-08']])

// A cleared rating (saved as 0) falls back to the estimate, not to zero load.
s = sessions({ workouts: [], garminStrength: [], activities: [run(t, 30)], efforts: [{ id: `act-r${t}`, date: t, rpe: 0, saved: 0 }], status: {} })
assert.deepEqual([s[0].rpe, s[0].estimated, s[0].load], [6, true, 180])

console.log('load checks passed')
