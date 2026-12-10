import sample from '../sample-plan.json'
import sampleRoutine from '../sample-routine.json'

export type Session = { date: string; type: string; title: string; detail: string }
export type Week = { label: string; start: string; light?: boolean; sessions: Session[] }
export type Plan = { race: { name: string; date: string; format: string; goal: string }; weeks: Week[] }
export type SetLog = { reps: number; kg: number }
// sets/reps/kg summarise the exercise; log (added 2026-12-10) holds each set. Older workouts have no log.
// rir = reps left in the tank on the last set (optional, added 2026-12-10).
export type Lift = { name: string; sets: number; reps: number; kg: number; log?: SetLog[]; rir?: number }
export const setsOf = (l: Lift): SetLog[] => l.log?.length ? l.log : Array.from({ length: Math.max(1, l.sets) }, () => ({ reps: l.reps, kg: l.kg }))
// Epley estimate of a one-rep max.
export const e1rm = (s: SetLog) => (s.reps <= 1 ? s.kg : Math.round(s.kg * (1 + s.reps / 30)))
export const bestSet = (l: Lift) => setsOf(l).reduce((a, b) => (e1rm(b) > e1rm(a) ? b : a))
export function summary(l: Lift): string {
  const sets = setsOf(l)
  const same = sets.every((x) => x.reps === sets[0].reps && x.kg === sets[0].kg)
  if (same) return `${sets.length}×${sets[0].reps}${sets[0].kg ? ` @ ${sets[0].kg} kg` : ''}`
  return sets.map((x) => (x.kg ? `${x.kg}×${x.reps}` : `${x.reps}`)).join(' · ') + (sets.some((x) => x.kg) ? ' (kg×reps)' : ' reps')
}
// rpe = how hard the session felt, 1–10; minutes = session length. Both optional (added 2026-12-10).
export type Workout = { id: string; date: string; kind: string; lifts: Lift[]; notes: string; saved: number; rpe?: number; minutes?: number }
// How hard a run, ride or other cardio felt: effort/act-<garmin id>, or effort/plan-<date> for a ticked plan session with no Garmin activity.
export type Effort = { id: string; date: string; rpe: number; minutes?: number; saved: number }
export type Status = Record<string, 'done' | 'missed'>
// lo–hi is the rep range for double progression: add reps up to hi, then add weight and drop to lo.
export type RoutineLift = { name: string; sets: number; reps: number; kg: number; lo: number; hi: number; note?: string }
export type Routine = { sessions: { name: string; lifts: RoutineLift[] }[]; rules?: string }
// A pain check-in: 0–10 per body area, attached to a session (or on its own).
export type Pain = { id: string; date: string; context: string; scores: Record<string, number>; note: string; saved: number }

// Written twice a day by the scheduled coach task (9:00 and 22:00) into coach/<date>.
export type CoachNote = {
  at: number; headline: string
  plan: string[]      // morning: today's sessions; evening: tomorrow's
  done: string[]; missing: string[]
  pain: string; cardio: string; coach: string
}
// Copied from the local Garmin database by the coach task (`fitness export`): runs/<id>, wellness/<date>, sync/status.
export type Lap = { distance_m: number | null; moving_s: number | null; avg_hr: number | null; max_hr: number | null; pace_s_km: number | null }
export type Activity = {
  id: string; date: string; start: string; sport: string; sub_sport?: string | null; name?: string | null
  distance_m: number | null; moving_s: number | null; avg_hr: number | null; max_hr: number | null
  pace_s_km: number | null; speed_kmh: number | null; pace_s_100m?: number | null; cadence_spm: number | null; ascent_m?: number | null
  laps: Lap[]; hr_bands: Record<string, number>
  pace_at_hr: { lo: number; hi: number; pace_s_km: number; seconds: number } | null
  drift_pct: number | null; hr_spikes: number
}
export type Wellness = {
  date: string; resting_hr?: number | null; hrv_last_night_ms?: number | null; hrv_weekly_avg_ms?: number | null; hrv_status?: string | null
  sleep_s?: number | null; sleep_score?: number | null; body_battery_high?: number | null; body_battery_low?: number | null
  training_readiness?: number | null; stress_avg?: number | null; steps?: number | null
}
export type SyncInfo = { at: string; status: string; errors?: string[]; pushed?: number }
export const pace = (s?: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '–')
export const dur = (s?: number | null) => {
  if (!s) return '–'
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.round(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`
}
export const isBike = (a: Activity) => a.sport === 'cycling'
export const isRun = (a: Activity) => a.sport === 'running'
const SPORT: Record<string, string> = { running: 'Run', cycling: 'Bike', swimming: 'Swim', hiking: 'Hike', walking: 'Walk', generic: 'Other' }
export const sportLabel = (a: Activity) => (a.sub_sport === 'open_water' ? 'Open-water swim' : SPORT[a.sport] ?? a.sport.replace(/_/g, ' '))
// A Garmin strength session: no exercises or weights, so load comes from HR zones and Garmin's score.
export type StrengthSession = {
  id: string; date: string; start: string; name?: string | null; duration_s: number | null
  avg_hr: number | null; max_hr: number | null; calories: number | null
  training_load: number | null; aerobic_te: number | null; anaerobic_te: number | null
  hr_zones_s: number[]; trimp: number | null
}

export type CoachDay = { date: string; morning?: CoachNote; evening?: CoachNote }

type Unsub = () => void
export interface Store {
  live: boolean
  watchPlan(cb: (p: Plan | null) => void, err: (e: unknown) => void): Unsub
  watchStatus(cb: (s: Status) => void): Unsub
  savePlan(p: Plan): Promise<void>
  watchRoutine(cb: (r: Routine | null) => void): Unsub
  watchAreas(cb: (a: string[]) => void): Unsub
  watchPain(cb: (p: Pain[]) => void): Unsub
  watchCoach(cb: (c: CoachDay[]) => void): Unsub
  watchRuns(cb: (a: Activity[]) => void): Unsub
  watchEffort(cb: (e: Effort[]) => void): Unsub
  saveEffort(e: Effort): Promise<void>
  watchStrength(cb: (s: StrengthSession[]) => void): Unsub
  watchWellness(cb: (w: Wellness[]) => void): Unsub
  watchSync(cb: (s: SyncInfo | null) => void): Unsub
  savePain(p: Pain): Promise<void>
  deletePain(id: string): Promise<void>
  setStatus(date: string, state: 'done' | 'missed' | null): Promise<void>
  watchGym(cb: (w: Workout[]) => void, err: (e: unknown) => void): Unsub
  saveWorkout(w: Workout): Promise<void>
  deleteWorkout(id: string): Promise<void>
}

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { claude?: { use(name: string): Promise<any> } } }

// The artifact's database: plan/current (written by Claude), status/<date>, gym/<id>.
function cloud(db: any): Store {
  return {
    live: true,
    watchPlan: (cb, err) => db.doc('plan/current').onSnapshot((s: any) => cb(s.exists ? (s.data() as Plan) : null), err),
    savePlan: (p) => db.doc('plan/current').set(p),
    watchRoutine: (cb) => db.doc('routine/current').onSnapshot((s: any) => cb(s.exists ? (s.data() as Routine) : null), () => cb(null)),
    watchAreas: (cb) => db.doc('settings/pain').onSnapshot((s: any) => cb(s.exists ? s.data().areas ?? [] : []), () => cb([])),
    watchPain: (cb) => db.collection('pain').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as Pain)), () => cb([])),
    watchCoach: (cb) => db.collection('coach').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as CoachDay)), () => cb([])),
    watchEffort: (cb) => db.collection('effort').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as Effort)), () => cb([])),
    saveEffort: (e) => db.doc(`effort/${e.id}`).set(e),
    watchRuns: (cb) => db.collection('runs').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as Activity)), () => cb([])),
    watchStrength: (cb) => db.collection('strength').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as StrengthSession)), () => cb([])),
    watchWellness: (cb) => db.collection('wellness').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as Wellness)), () => cb([])),
    watchSync: (cb) => db.doc('sync/status').onSnapshot((s: any) => cb(s.exists ? (s.data() as SyncInfo) : null), () => cb(null)),
    savePain: (p) => db.doc(`pain/${p.id}`).set(p),
    deletePain: (id) => db.doc(`pain/${id}`).delete(),
    watchStatus: (cb) => db.collection('status').onSnapshot((q: any) => {
      const out: Status = {}
      for (const d of q.docs) out[d.id ?? d.data().date] = d.data().state
      cb(out)
    }),
    setStatus: (date, state) => state ? db.doc(`status/${date}`).set({ date, state }) : db.doc(`status/${date}`).delete(),
    watchGym: (cb, err) => db.collection('gym').onSnapshot((q: any) => cb(q.docs.map((d: any) => d.data() as Workout)), err),
    saveWorkout: (w) => db.doc(`gym/${w.id}`).set(w),
    deleteWorkout: (id) => db.doc(`gym/${id}`).delete(),
  }
}

// Outside claude.ai (local `npm run dev`): sample plan + this browser's storage.
function local(): Store {
  const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') } catch { return d } }
  const subs = new Set<() => void>()
  const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } subs.forEach((f) => f()) }
  const watch = <T,>(k: string, d: T, cb: (v: T) => void) => { const f = () => cb(read(k, d)); subs.add(f); f(); return () => { subs.delete(f) } }
  return {
    live: false,
    watchPlan: (cb) => watch<Plan>('plan', sample as Plan, cb),
    savePlan: async (p) => write('plan', p),
    watchRoutine: (cb) => { cb(sampleRoutine as Routine); return () => {} },
    watchAreas: (cb) => { cb(['Knee', 'Lower back', 'Shoulder']); return () => {} },
    watchPain: (cb) => watch<Pain[]>('pain', [], cb),
    watchCoach: (cb) => watch<CoachDay[]>('coach', [], cb),
    watchRuns: (cb) => watch<Activity[]>('runs', [], cb),
    watchEffort: (cb) => watch<Effort[]>('effort', [], cb),
    saveEffort: async (e) => write('effort', [...read<Effort[]>('effort', []).filter((x) => x.id !== e.id), e]),
    watchWellness: (cb) => watch<Wellness[]>('wellness', [], cb),
    watchStrength: (cb) => watch<StrengthSession[]>('strength', [], cb),
    watchSync: (cb) => watch<SyncInfo | null>('sync', null, cb),
    savePain: async (p) => write('pain', [...read<Pain[]>('pain', []).filter((x) => x.id !== p.id), p]),
    deletePain: async (id) => write('pain', read<Pain[]>('pain', []).filter((x) => x.id !== id)),
    watchStatus: (cb) => watch<Status>('status', {}, cb),
    setStatus: async (date, state) => { const s = read<Status>('status', {}); if (state) s[date] = state; else delete s[date]; write('status', s) },
    watchGym: (cb) => watch<Workout[]>('gym', [], cb),
    saveWorkout: async (w) => write('gym', [...read<Workout[]>('gym', []).filter((x) => x.id !== w.id), w]),
    deleteWorkout: async (id) => write('gym', read<Workout[]>('gym', []).filter((x) => x.id !== id)),
  }
}

export async function openStore(): Promise<Store> {
  if (!window.claude?.use) return local()
  const db = await window.claude.use('db')
  return db ? cloud(db) : local()
}

export const today = () => { const d = new Date(); return iso(d) }
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const day = (s: string) => new Date(s + 'T00:00:00')
export const fmt = (s: string, o: Intl.DateTimeFormatOptions) => day(s).toLocaleDateString('en-GB', o)
