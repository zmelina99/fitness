import assert from 'node:assert'
import sample from '../sample-plan.json'
import { applyEdit } from './planEdit'
import type { Plan } from './store'

const plan = sample as Plan
const T = '2027-03-01'
const dates = (p: Plan) => p.weeks.flatMap((w) => w.sessions.map((s) => s.date))

let r = applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-03-04' }, T)
assert(r.plan && dates(r.plan).includes('2027-03-04') && !dates(r.plan).includes('2027-03-03'), 'move works')
assert(dates(plan).includes('2027-03-03'), 'original untouched')

r = applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-03-16' }, T)
assert(r.plan && r.plan.weeks[1].sessions.some((s) => s.date === '2027-03-16'), 'move crosses weeks')
assert(!r.plan.weeks[0].sessions.some((s) => s.date === '2027-03-16'))

assert(applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-03-06' }, T).error, 'occupied target refused')
assert(applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-03-21' }, T).error, 'after race refused')
assert(applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-02-20' }, '2027-02-01').error, 'before plan refused')
assert(applyEdit(plan, {}, { op: 'move', from: '2027-03-03', to: '2027-03-04' }, '2027-03-05').error, 'past refused')
assert(applyEdit(plan, { '2027-03-03': 'done' }, { op: 'move', from: '2027-03-03', to: '2027-03-04' }, T).error, 'done refused')
assert(applyEdit(plan, {}, { op: 'move', from: '2027-03-09', to: '2027-03-10' }, T).error, 'missing session refused')

r = applyEdit(plan, {}, { op: 'swap', a: '2027-03-03', b: '2027-03-17' }, T)
assert(r.plan && r.plan.weeks[1].sessions.some((s) => s.date === '2027-03-17' && s.title === 'Easy 30\'') && r.plan.weeks[0].sessions.some((s) => s.date === '2027-03-03' && s.title === 'Easy 20\''), 'swap crosses weeks')

r = applyEdit(plan, {}, { op: 'edit', date: '2027-03-03', title: 'Easy 25\'' }, T)
assert(r.plan?.weeks[0].sessions[1].title === 'Easy 25\'' && r.plan.weeks[0].sessions[1].detail === '', 'edit title only')
assert(applyEdit(plan, {}, { op: 'edit', date: '2027-03-03' }, T).error, 'empty edit refused')
assert(applyEdit(plan, {}, { op: 'move', from: '3 March', to: '4 March' }, T).error, 'bad date refused')
console.log('planEdit checks passed')
