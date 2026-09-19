#!/usr/bin/env node
/**
 * Verification harness for src/lib/valuation.ts.
 *
 * The point of this file is that the money calculation is the part of Flow Map
 * most likely to be quietly wrong and most damaging if it is, so its behaviour
 * on the real price series - including every way it is meant to refuse - is
 * checked rather than assumed.
 *
 * Usage:  node scripts/check-valuation.mjs     (or: npm run check:valuation)
 *
 * Runs on Node's native TypeScript type stripping (Node 22.6+).
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { findCommodity, valuate, lookupPrice } from '../src/lib/valuation.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const book = JSON.parse(readFileSync(join(ROOT, 'public', 'prices.json'), 'utf8'))

let passed = 0
let failed = 0

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  PASS  ${name}${detail ? `  ${detail}` : ''}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${detail ? `  ${detail}` : ''}`)
  }
}

const aluminium = findCommodity(book, 'Alumium') // the typo in the survey data
const employment = findCommodity(book, 'Employment Flow')

console.log('\n--- commodity matching ---')
check('misspelled "Alumium" resolves', aluminium?.id === 'aluminium')
check('correct "Aluminium" resolves', findCommodity(book, 'Aluminium')?.id === 'aluminium')
check('US "Aluminum" resolves', findCommodity(book, 'Aluminum')?.id === 'aluminium')
check('"Employment Flow" resolves to a manual commodity', employment?.valuation === 'manual')
check('unknown resource does not resolve', findCommodity(book, 'Unobtainium') === null)

console.log('\n--- reproducing the hand calculation ---')
const RECORDED = 968_390_000
const annual = valuate({
  commodity: aluminium,
  quantity: 358000,
  quantityUnit: 'Metric Tons (Mt)',
  mode: 'year',
  date: '2022-06-24',
})
check('2022 annual average succeeds', annual.ok)
if (annual.ok) {
  const drift = Math.abs(annual.value - RECORDED) / RECORDED
  check(
    'within 0.5% of the recorded figure',
    drift < 0.005,
    `computed ${Math.round(annual.value).toLocaleString('en-US')} vs recorded ${RECORDED.toLocaleString('en-US')} (${(drift * 100).toFixed(3)}%)`,
  )
  check('used 12 monthly observations', annual.basis.monthsUsed === 12)
  check('not flagged partial', annual.basis.partial === false)
}

console.log('\n--- pricing mode changes the answer ---')
const single = valuate({
  commodity: aluminium,
  quantity: 358000,
  quantityUnit: 'Metric Tons (Mt)',
  mode: 'month',
  date: '6/24/2024', // the US-format submission date straight from Survey123
})
check('single-month lookup succeeds', single.ok)
if (single.ok && annual.ok) {
  check('single month uses 1 observation', single.basis.monthsUsed === 1)
  check(
    'month and year modes differ materially',
    Math.abs(single.value - annual.value) / annual.value > 0.05,
    `${Math.round(single.value).toLocaleString('en-US')} vs ${Math.round(annual.value).toLocaleString('en-US')}`,
  )
}

const range = valuate({
  commodity: aluminium,
  quantity: 358000,
  quantityUnit: 'Metric Tons (Mt)',
  mode: 'range',
  date: '2022-01',
  endDate: '2022-12',
})
check('range Jan-Dec 2022 succeeds', range.ok)
if (range.ok && annual.ok) {
  check(
    'range over a full year equals the year average',
    Math.abs(range.value - annual.value) < 0.01,
  )
}

console.log('\n--- unit conversion ---')
const inKg = valuate({
  commodity: aluminium,
  quantity: 358_000_000,
  quantityUnit: 'kg',
  mode: 'year',
  date: '2022',
})
check('kilograms accepted', inKg.ok)
if (inKg.ok && annual.ok) {
  check('358,000,000 kg == 358,000 Mt', Math.abs(inKg.value - annual.value) < 0.01)
}
const inKt = valuate({
  commodity: aluminium,
  quantity: 358,
  quantityUnit: 'Kilotonnes (kt)',
  mode: 'year',
  date: '2022',
})
check('kilotonnes accepted', inKt.ok)
if (inKt.ok && annual.ok) {
  check('358 kt == 358,000 Mt', Math.abs(inKt.value - annual.value) < 0.01)
}

console.log('\n--- refusals (must not invent a number) ---')
const badUnit = valuate({
  commodity: aluminium,
  quantity: 100,
  quantityUnit: 'barrels',
  mode: 'year',
  date: '2022',
})
check('unknown unit refused', !badUnit.ok, badUnit.ok ? '' : `"${badUnit.reason.slice(0, 60)}..."`)

const tooEarly = valuate({
  commodity: aluminium,
  quantity: 100,
  quantityUnit: 'Mt',
  mode: 'month',
  date: '1988-01-01', // the demo flow's origin_start_date, before the series begins
})
check('date before series start refused', !tooEarly.ok, tooEarly.ok ? '' : `"${tooEarly.reason.slice(0, 70)}..."`)

const manual = valuate({
  commodity: employment,
  quantity: 760,
  quantityUnit: 'Jobs',
  mode: 'year',
  date: '2024',
})
check('manual commodity refused', !manual.ok)
check(
  'refusal explains the commodity, not the unit',
  !manual.ok && /no price series/.test(manual.reason) && !/not a unit/.test(manual.reason),
  manual.ok ? '' : `"${manual.reason.slice(0, 66)}..."`,
)

const zero = valuate({
  commodity: aluminium,
  quantity: 0,
  quantityUnit: 'Mt',
  mode: 'year',
  date: '2022',
})
check('zero quantity refused', !zero.ok)

const backwards = lookupPrice(aluminium, 'range', '2022-12', '2022-01')
check('reversed range refused', !backwards.ok)

console.log('\n--- partial period is flagged, not hidden ---')
const partial = valuate({
  commodity: aluminium,
  quantity: 1000,
  quantityUnit: 'Mt',
  mode: 'year',
  date: '2026',
})
check('partial year still returns a value', partial.ok)
if (partial.ok) {
  check('partial flag set', partial.basis.partial === true)
  check(
    'only the months that exist are averaged',
    partial.basis.monthsUsed < 12,
    `${partial.basis.monthsUsed} of 12 months`,
  )
}

console.log('\n--- citation note ---')
if (annual.ok) {
  console.log(
    annual.note
      .split('\n')
      .map((l) => `  | ${l}`)
      .join('\n'),
  )
}

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exitCode = failed === 0 ? 0 : 1
