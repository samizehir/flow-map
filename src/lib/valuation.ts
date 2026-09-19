/**
 * Commodity valuation engine.
 *
 *     financial value = quantity (converted to the price's unit) x unit price
 *
 * The unit price comes from a monthly series in public/prices.json, built by
 * scripts/build-prices.mjs from the CSVs in data/prices/.
 *
 * Three rules shape this module, all of them about research integrity rather
 * than convenience:
 *
 *  1. It never invents a price. Out-of-range dates, gaps in the series and
 *     unrecognised units all return a failure the caller must handle, rather
 *     than a plausible-looking zero.
 *  2. It never silently picks a pricing date. Which date you value at moves the
 *     answer materially - the demo aluminium flow is worth USD 969.1M at the
 *     2022 annual average and USD 894.1M at its June 2024 submission month, an
 *     8.4% spread - so the mode and date are always explicit inputs and always
 *     come back in the result.
 *  3. Every result carries a citation string good enough to paste into a
 *     references field, naming the series, the source and the months averaged.
 */

export type PricingMode = 'month' | 'year' | 'range'

export interface PriceCommodity {
  id: string
  label: string
  aliases: string[]
  valuation: 'auto' | 'manual'
  /** Present only when valuation === 'manual'. */
  quantityUnit?: string | null
  manualReason?: string | null
  /** The rest are present only when valuation === 'auto'. */
  series?: string
  seriesLabel?: string
  source?: string
  sourceUrl?: string
  currency?: string
  priceUnit?: string
  frequency?: string
  first?: string
  last?: string
  min?: number
  max?: number
  gaps?: string[]
  observations?: Record<string, number>
}

export interface PriceBook {
  generated: string
  commodities: Record<string, PriceCommodity>
}

export const EMPTY_PRICE_BOOK: PriceBook = { generated: '', commodities: {} }

// --- units ----------------------------------------------------------------

/**
 * Multipliers into metric tons. Unknown units are refused rather than assumed,
 * because silently treating pounds as tonnes would be wrong by 2000x and would
 * look entirely plausible in the output.
 */
const TO_METRIC_TON: Record<string, number> = {
  mt: 1,
  t: 1,
  ton: 1,
  tons: 1,
  tonne: 1,
  tonnes: 1,
  metricton: 1,
  metrictons: 1,
  kg: 0.001,
  kilogram: 0.001,
  kilograms: 0.001,
  kt: 1000,
  kilotonne: 1000,
  kilotonnes: 1000,
  thousandmetrictons: 1000,
  shortton: 0.90718474,
  shorttons: 0.90718474,
  longton: 1.0160469088,
  longtons: 1.0160469088,
  lb: 0.00045359237,
  lbs: 0.00045359237,
  pound: 0.00045359237,
  pounds: 0.00045359237,
}

export function normaliseKey(text: string): string {
  return (text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Survey unit labels routinely carry a parenthetical abbreviation -
 * "Metric Tons (Mt)", "Kilotonnes (kt)" - so try the whole string, then the
 * part before the bracket, then the abbreviation inside it, rather than
 * enumerating every spelling in the table above.
 */
export function unitToMetricTons(unit: string): number | null {
  const text = (unit ?? '').trim()
  if (!text) return null

  const candidates = [text]
  const bracket = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(text)
  if (bracket) candidates.push(bracket[1], bracket[2])

  for (const candidate of candidates) {
    const key = normaliseKey(candidate)
    if (key && key in TO_METRIC_TON) return TO_METRIC_TON[key]
  }
  return null
}

/** Units this build can convert, for a data-entry dropdown. */
export function supportedQuantityUnits(): string[] {
  return ['Metric Tons (Mt)', 'Kilotonnes (kt)', 'Kilograms (kg)', 'Short tons', 'Long tons', 'Pounds (lb)']
}

// --- commodity matching ---------------------------------------------------

/**
 * Resolves free-text resource names against the registry's alias lists. The
 * aliases include misspellings that appear in the survey data, so the existing
 * "Alumium" record matches without editing the source data.
 */
export function findCommodity(
  book: PriceBook,
  resourceText: string | null | undefined,
): PriceCommodity | null {
  const key = normaliseKey(resourceText ?? '')
  if (!key) return null

  for (const commodity of Object.values(book.commodities)) {
    if (normaliseKey(commodity.id) === key) return commodity
    if (normaliseKey(commodity.label) === key) return commodity
    if (commodity.aliases.some((alias) => normaliseKey(alias) === key)) return commodity
  }
  return null
}

export function autoPricedCommodities(book: PriceBook): PriceCommodity[] {
  return Object.values(book.commodities)
    .filter((c) => c.valuation === 'auto')
    .sort((a, b) => a.label.localeCompare(b.label))
}

// --- price lookup ---------------------------------------------------------

/** Accepts "2022-06-01", "2022-06", "6/24/2024" or a Date; yields "2022-06". */
export function toMonthKey(value: string | Date | null | undefined): string | null {
  if (value == null) return null
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`
  }

  const text = String(value).trim()
  if (!text) return null

  const iso = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(text)
  if (iso) return `${iso[1]}-${iso[2]}`

  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text)
  if (us) return `${us[3]}-${String(Number(us[1])).padStart(2, '0')}`

  const parsed = new Date(text)
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`
  }
  return null
}

function monthsInRange(first: string, last: string): string[] {
  const out: string[] = []
  let [y, m] = first.split('-').map(Number)
  const [ly, lm] = last.split('-').map(Number)
  if (y > ly || (y === ly && m > lm)) return out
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

export interface PriceBasis {
  mode: PricingMode
  /** Human label, e.g. "2022 calendar-year average" or "June 2024". */
  label: string
  unitPrice: number
  currency: string
  priceUnit: string
  monthsUsed: number
  firstMonth: string
  lastMonth: string
  /** True when a year or range was only partly covered by the series. */
  partial: boolean
  /** Months requested but absent from the series. */
  missing: string[]
}

export type PriceLookup =
  | { ok: true; basis: PriceBasis }
  | { ok: false; reason: string }

export function lookupPrice(
  commodity: PriceCommodity,
  mode: PricingMode,
  from: string | Date | null | undefined,
  to?: string | Date | null,
): PriceLookup {
  if (commodity.valuation !== 'auto' || !commodity.observations) {
    return {
      ok: false,
      reason: `${commodity.label} has no price series - its financial value must be entered by hand.`,
    }
  }

  const observations = commodity.observations
  const currency = commodity.currency ?? 'USD'
  const priceUnit = commodity.priceUnit ?? 'Metric Ton'

  const startKey = toMonthKey(from)
  if (!startKey) return { ok: false, reason: `Could not read a date from "${String(from ?? '')}".` }

  let wanted: string[]
  let label: string

  if (mode === 'month') {
    wanted = [startKey]
    label = formatMonthLabel(startKey)
  } else if (mode === 'year') {
    const year = startKey.slice(0, 4)
    wanted = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    label = `${year} calendar-year average`
  } else {
    const endKey = toMonthKey(to)
    if (!endKey) return { ok: false, reason: `Could not read an end date from "${String(to ?? '')}".` }
    if (endKey < startKey) return { ok: false, reason: 'End date is before the start date.' }
    wanted = monthsInRange(startKey, endKey)
    label = `${formatMonthLabel(startKey)} to ${formatMonthLabel(endKey)} average`
  }

  const found = wanted.filter((m) => m in observations)
  const missing = wanted.filter((m) => !(m in observations))

  if (found.length === 0) {
    return {
      ok: false,
      reason:
        `No ${commodity.label} price for ${label}. The series covers ` +
        `${formatMonthLabel(commodity.first!)} to ${formatMonthLabel(commodity.last!)}.`,
    }
  }

  const unitPrice = found.reduce((sum, m) => sum + observations[m], 0) / found.length

  return {
    ok: true,
    basis: {
      mode,
      label,
      unitPrice,
      currency,
      priceUnit,
      monthsUsed: found.length,
      firstMonth: found[0],
      lastMonth: found[found.length - 1],
      partial: missing.length > 0,
      missing,
    },
  }
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return name
}

// --- valuation ------------------------------------------------------------

export interface ValuationRequest {
  commodity: PriceCommodity
  quantity: number
  quantityUnit: string
  mode: PricingMode
  /** Pricing date (mode 'month'/'year') or range start (mode 'range'). */
  date: string | Date | null | undefined
  /** Range end, mode 'range' only. */
  endDate?: string | Date | null
}

export interface Valuation {
  value: number
  currency: string
  quantityInPriceUnits: number
  basis: PriceBasis
  /** Citation good enough to paste straight into a references field. */
  note: string
}

export type ValuationResult = { ok: true } & Valuation | { ok: false; reason: string }

export function valuate(request: ValuationRequest): ValuationResult {
  const { commodity, quantity, quantityUnit, mode, date, endDate } = request

  // Checked before anything else so a manual commodity reports why it cannot be
  // priced, rather than complaining that "Jobs" is not convertible to tonnes.
  if (commodity.valuation !== 'auto') {
    return {
      ok: false,
      reason:
        `${commodity.label} has no price series - enter its financial value by hand.` +
        (commodity.manualReason ? ` ${commodity.manualReason}` : ''),
    }
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, reason: 'Quantity must be a positive number.' }
  }

  const factor = unitToMetricTons(quantityUnit)
  if (factor === null) {
    return {
      ok: false,
      reason:
        `"${quantityUnit}" is not a unit this build can convert to metric tons. ` +
        `Supported: ${supportedQuantityUnits().join(', ')}.`,
    }
  }

  const lookup = lookupPrice(commodity, mode, date, endDate)
  if (!lookup.ok) return lookup

  const { basis } = lookup
  const quantityInPriceUnits = quantity * factor
  const value = quantityInPriceUnits * basis.unitPrice

  return {
    ok: true,
    value,
    currency: basis.currency,
    quantityInPriceUnits,
    basis,
    note: buildNote(commodity, quantity, quantityUnit, quantityInPriceUnits, basis, value),
  }
}

/** Citations spell the currency out as a code - "$" alone is ambiguous across
 *  the USD/AUD/CAD figures this dataset mixes. */
function money(value: number, currency: string, dp = 0): string {
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })
}

function buildNote(
  commodity: PriceCommodity,
  quantity: number,
  quantityUnit: string,
  quantityInPriceUnits: number,
  basis: PriceBasis,
  value: number,
): string {
  const converted =
    Math.abs(quantityInPriceUnits - quantity) < 1e-9
      ? ''
      : ` (= ${quantityInPriceUnits.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${basis.priceUnit}s)`

  const lines = [
    `${quantity.toLocaleString('en-US')} ${quantityUnit}${converted} ` +
      `x ${money(basis.unitPrice, basis.currency, 2)} per ${basis.priceUnit} ` +
      `= ${money(value, basis.currency)}`,
    `Price basis: ${basis.label}` +
      (basis.monthsUsed > 1 ? ` (${basis.monthsUsed} monthly observations)` : ''),
    `Source: ${commodity.seriesLabel}, ${commodity.source}` +
      (commodity.series ? ` (series ${commodity.series})` : '') +
      (commodity.sourceUrl ? `. ${commodity.sourceUrl}` : ''),
  ]

  if (basis.partial) {
    lines.push(
      `Note: ${basis.missing.length} month(s) in the requested period are absent ` +
        `from the series and were excluded from the average.`,
    )
  }

  lines.push('Calculated automatically by Flow Map.')
  return lines.join('\n')
}
