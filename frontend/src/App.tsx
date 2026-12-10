import { useEffect, useState } from 'react'
import { openStore, type Activity, type CoachDay, type Effort, type StrengthSession, type SyncInfo, type Wellness, type Pain, type Plan, type Routine, type Status, type Store, type Workout } from './store'
import { PlanView } from './PlanView'
import { GymView } from './GymView'
import { PainView } from './PainView'
import { OverviewView } from './OverviewView'
import { CoachView, latestNote } from './CoachView'

const TABS = { overview: 'Overview', coach: 'Coach', plan: 'Plan', gym: 'Gym', pain: 'Pain' } as const
type Tab = keyof typeof TABS
const tabFromHash = (): Tab => (location.hash.slice(1) in TABS ? (location.hash.slice(1) as Tab) : 'overview')

export function App() {
  const [store, setStore] = useState<Store>()
  const [plan, setPlan] = useState<Plan | null>()
  const [status, setStatus] = useState<Status>({})
  const [gym, setGym] = useState<Workout[]>()
  const [routine, setRoutine] = useState<Routine | null>(null)
  const [areas, setAreas] = useState<string[]>([])
  const [pain, setPain] = useState<Pain[]>()
  const [coach, setCoach] = useState<CoachDay[]>()
  const [runs, setRuns] = useState<Activity[]>([])
  const [wellness, setWellness] = useState<Wellness[]>([])
  const [strength, setStrength] = useState<StrengthSession[]>([])
  const [efforts, setEfforts] = useState<Effort[]>([])
  const [sync, setSync] = useState<SyncInfo | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>(tabFromHash)

  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let unsubs: (() => void)[] = []
    const timer = setTimeout(() => setError('The database is taking too long to answer. Check your connection.'), 10_000)
    const fail = () => { clearTimeout(timer); setError('Could not load your data.') }
    openStore().then((s) => {
      setStore(s)
      unsubs = [
        s.watchPlan((p) => { clearTimeout(timer); setPlan(p) }, fail),
        s.watchStatus(setStatus),
        s.watchRoutine(setRoutine),
        s.watchAreas(setAreas),
        s.watchPain(setPain),
        s.watchCoach(setCoach),
        s.watchRuns(setRuns),
        s.watchWellness(setWellness),
        s.watchStrength(setStrength),
        s.watchEffort(setEfforts),
        s.watchSync(setSync),
        s.watchGym(setGym, fail),
      ]
    })
    return () => { clearTimeout(timer); unsubs.forEach((u) => u()) }
  }, [])

  return (
    <>
      <main>
        {error && plan === undefined && <p className="note">{error}</p>}
        {store && !store.live && <p className="note">Preview mode: sample plan, data saved in this browser only.</p>}
        {tab === 'overview' && <OverviewView plan={plan} status={status} workouts={gym} pain={pain} coach={latestNote(coach)} runs={runs} wellness={wellness} sync={sync} garminStrength={strength} efforts={efforts} store={store} />}
        {tab === 'coach' && <CoachView days={coach} ask={{ plan, status, gym, pain, coach, runs, wellness, strength, efforts }} store={store} />}
        {tab === 'plan' && <PlanView plan={plan} status={status} areas={areas} store={store} activities={runs} />}
        {tab === 'gym' && <GymView workouts={gym} routine={routine} areas={areas} store={store} garmin={strength} />}
        {tab === 'pain' && <PainView entries={pain} areas={areas} store={store} />}
      </main>
      <nav>
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <a key={t} href={`#${t}`} aria-current={t === tab ? 'page' : undefined}>{TABS[t]}</a>
        ))}
      </nav>
    </>
  )
}
