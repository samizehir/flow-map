#!/usr/bin/env node
/**
 * Flow Map - commodity price pipeline
 *
 * Reads data/prices/registry.json and the price-series CSVs it names, and
 * writes public/prices.json: one month-keyed lookup table per commodity, plus
 * the provenance the valuation engine cites in its calculation notes.
 *
 * Input CSVs are in FRED export format - a date column and a single value
 * column, monthly, dated to the first of the month:
 *
 *     observation_date,PALUMUSDM
 *     1992-01-01,1181.227294921880
 *
 * Blank values (FRED writes "." for missing observations) are skipped and
 * reported rather than interpolated - a gap in the source stays a gap here,
 * so the valuation engine can refuse rather than invent a price.
 *
 * Usage:  node scripts/build-prices.mjs     (or: npm run build:prices)
 *
 * This script is Node rather than Python, unlike convert_to_geojson.py, so
 * that it runs with the toolchain the app already needs.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PRICE_DIR = join(ROOT, 'data', 'prices')
const REGISTRY = join(PRICE_DIR, 'registry.json')
const OUT = join(ROOT, 'public', 'prices.json')

/** Prices are stored to 2dp. The unrounded source CSVs stay in data/prices/
 *  for audit; sub-cent precision on a per-tonne price changes nothing. */
const PRICE_DP = 2

function parseSeriesCsv(path) {
  const text = readFileSync(path, 'utf8')
  const lines = text.trim().split(/\r?\n/)
  const header = lines[0].split(',').map((h) => h.trim())
  if (header.length < 2) {
    throw new Error(`${path}: expected at least 2 columns, got ${header.length}`)
  }

  const observations = {}
  const skipped = []
  let min = Infinity
  let max = -Infinity

  for (const line of lines.slice(1)) {
    if (!line.trim()) continue
    const cells = line.split(',').map((c) => c.trim())
    const [rawDate, rawValue] = cells

    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(rawDate)
    if (!match) {
      skipped.push(`${rawDate} (unparseable date)`)
      continue
    }
    const month = `${match[1]}-${match[2]}`

    // FRED writes "." for a missing observation.
    if (rawValue === undefined || rawValue === '' || rawValue === '.') {
      skipped.push(`${month} (no value)`)
      continue
    }
    const value = Number(rawValue)
    if (!Number.isFinite(value)) {
      skipped.push(`${month} (value "${rawValue}" is not a number)`)
      continue
    }

    observations[month] = Number(value.toFixed(PRICE_DP))
    if (value < min) min = value
    if (value > max) max = value
  }

  const months = Object.keys(observations).sort()
  return {
    observations,
    months,
    skipped,
    min: Number(min.toFixed(PRICE_DP)),
    max: Number(max.toFixed(PRICE_DP)),
  }
}

/** Every month from first to last inclusive, to detect holes in the series. */
function expectedMonths(first, last) {
  const out = []
  let [y, m] = first.split('-').map(Number)
  const [ly, lm] = last.split('-').map(Number)
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

function main() {
  if (!existsSync(REGISTRY)) {
    console.error(`ERROR: registry not found at ${REGISTRY}`)
    process.exitCode = 1
    return
  }

  const registry = JSON.parse(readFileSync(REGISTRY, 'utf8'))
  const commodities = {}
  let autoCount = 0
  let manualCount = 0

  for (const entry of registry.commodities) {
    const base = {
      id: entry.id,
      label: entry.label,
      aliases: entry.aliases ?? [],
      valuation: entry.valuation,
    }

    if (entry.valuation !== 'auto') {
      commodities[entry.id] = {
        ...base,
        quantityUnit: entry.quantityUnit ?? null,
        manualReason: entry.manualReason ?? null,
      }
      manualCount += 1
      console.log(`  ${entry.id.padEnd(12)} manual   (${entry.manualReason ?? 'no reason given'})`)
      continue
    }

    const csvPath = join(PRICE_DIR, entry.file)
    if (!existsSync(csvPath)) {
      console.error(`ERROR: ${entry.id}: price file not found: ${entry.file}`)
      process.exitCode = 1
      return
    }

    const series = parseSeriesCsv(csvPath)
    if (series.months.length === 0) {
      console.error(`ERROR: ${entry.id}: no usable observations in ${entry.file}`)
      process.exitCode = 1
      return
    }

    const first = series.months[0]
    const last = series.months[series.months.length - 1]
    const gaps = expectedMonths(first, last).filter((m) => !(m in series.observations))

    commodities[entry.id] = {
      ...base,
      series: entry.series,
      seriesLabel: entry.seriesLabel,
      source: entry.source,
      sourceUrl: entry.sourceUrl,
      currency: entry.currency,
      priceUnit: entry.priceUnit,
      frequency: entry.frequency,
      first,
      last,
      min: series.min,
      max: series.max,
      gaps,
      observations: series.observations,
    }
    autoCount += 1

    console.log(
      `  ${entry.id.padEnd(12)} auto     ${series.months.length} months  ${first} to ${last}  ` +
        `${entry.currency} ${series.min}-${series.max}/${entry.priceUnit}`,
    )
    if (gaps.length) {
      console.log(`  ${''.padEnd(12)}          ! ${gaps.length} missing month(s): ${gaps.slice(0, 6).join(', ')}${gaps.length > 6 ? ' ...' : ''}`)
    }
    for (const note of series.skipped) {
      console.log(`  ${''.padEnd(12)}          ! skipped ${note}`)
    }
  }

  const payload = {
    generated: new Date().toISOString(),
    note: 'Generated by scripts/build-prices.mjs from data/prices/. Do not edit by hand.',
    commodities,
  }

  writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  console.log(`\nWrote ${OUT}`)
  console.log(`  ${autoCount} auto-priced commodit${autoCount === 1 ? 'y' : 'ies'}, ${manualCount} manual`)
}

main()
