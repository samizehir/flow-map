import type { FieldValue, FlowProperties } from '../types'

export const EM_DASH = '—'

/** A field counts as empty when it is null, undefined, or blank/whitespace. */
export function isEmpty(value: FieldValue | undefined): boolean {
  return value === null || value === undefined || String(value).trim() === ''
}

export function asText(value: FieldValue | undefined): string {
  return isEmpty(value) ? '' : String(value).trim()
}

/** Text for display, falling back to an em dash for empty single fields. */
export function orDash(value: FieldValue | undefined): string {
  return isEmpty(value) ? EM_DASH : String(value).trim()
}

/**
 * Survey123 pairs several dropdowns with a free-text "Other - ..." column. When
 * the respondent picked "other", the real answer lives in the companion column.
 * This resolves the pair down to the single value worth displaying.
 */
export function resolveOther(value: FieldValue, other: FieldValue): string {
  const main = asText(value)
  const fallback = asText(other)
  if (fallback && (main === '' || main.toLowerCase() === 'other')) return fallback
  return main
}

/** Numeric coercion that tolerates the pipeline emitting numbers or strings. */
export function toNumber(value: FieldValue | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const cleaned = value.replace(/[,\s]/g, '').replace(/%$/, '')
  if (cleaned === '') return null
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

export function formatNumber(value: FieldValue | undefined): string {
  const numeric = toNumber(value)
  if (numeric === null) return asText(value)
  return numeric.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

/** Short form for legend scale labels: 1.5M, 51B. */
export function formatCompact(value: number): string {
  return value.toLocaleString(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  })
}

/**
 * The survey records currency as free text like "$AUD" or "$USD" rather than an
 * ISO 4217 code, so peel off the symbol and use Intl only when what remains
 * looks like a real code. Anything else is appended verbatim.
 */
export function formatCurrency(value: FieldValue, currency: FieldValue): string {
  const numeric = toNumber(value)
  const raw = asText(currency)
  if (numeric === null) return asText(value) || EM_DASH

  const code = raw.replace(/[^A-Za-z]/g, '').toUpperCase()
  if (code.length === 3) {
    try {
      return numeric.toLocaleString(undefined, {
        style: 'currency',
        currency: code,
        maximumFractionDigits: 0,
      })
    } catch {
      // Unknown code - fall through to the plain rendering below.
    }
  }
  const amount = formatNumber(numeric)
  return raw ? `${amount} ${raw}` : amount
}

/** Value plus its unit, e.g. "358,000 Metric Tons (Mt)". */
export function formatWithUnit(value: FieldValue, unit: string): string {
  if (isEmpty(value)) return EM_DASH
  const amount = formatNumber(value)
  return unit ? `${amount} ${unit}` : amount
}

const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/

/**
 * Survey123 CSV exports use US M/D/YYYY with a 12-hour clock. Date.parse handles
 * that in V8 but not reliably elsewhere, so parse it explicitly and only fall
 * back to the engine for ISO and other shapes. Returns null when unparseable so
 * callers can show the raw string instead of crashing.
 */
export function parseFlexibleDate(value: FieldValue): Date | null {
  const text = asText(value)
  if (!text) return null

  const match = US_DATE.exec(text)
  if (match) {
    const [, m, d, y, hh, mm, ss, meridiem] = match
    let hours = hh ? Number(hh) : 0
    if (meridiem) {
      const isPm = meridiem.toLowerCase() === 'pm'
      if (isPm && hours < 12) hours += 12
      if (!isPm && hours === 12) hours = 0
    }
    const date = new Date(
      Number(y), Number(m) - 1, Number(d),
      hours, mm ? Number(mm) : 0, ss ? Number(ss) : 0,
    )
    return Number.isNaN(date.getTime()) ? null : date
  }

  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** "24 Jun 2024" */
export function formatDate(value: FieldValue): string {
  const date = parseFlexibleDate(value)
  if (!date) return asText(value) || EM_DASH
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/** "18 years", "7 months", "12 days" - used for timeline duration hints. */
export function formatDuration(from: Date, to: Date): string {
  const ms = to.getTime() - from.getTime()
  if (ms <= 0) return ''
  const days = Math.round(ms / 86_400_000)
  if (days >= 730) return `${Math.round(days / 365.25)} years`
  if (days >= 60) return `${Math.round(days / 30.44)} months`
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'}`
  return ''
}

export function formatPercent(value: FieldValue): string {
  if (isEmpty(value)) return EM_DASH
  const numeric = toNumber(value)
  if (numeric === null) return asText(value)
  return `${formatNumber(numeric)}%`
}

// --- derived labels -------------------------------------------------------

export function flowTypeLabel(properties: FlowProperties): string {
  return resolveOther(properties.nature_of_flow, properties.nature_of_flow_other)
}

export function resourceTypeLabel(properties: FlowProperties): string {
  return resolveOther(properties.resource_type, properties.resource_type_other)
}

export function quantitativeUnit(properties: FlowProperties): string {
  return resolveOther(properties.quantitative_unit, properties.quantitative_unit_other)
}

export function periodUnit(properties: FlowProperties): string {
  return resolveOther(
    properties.quantitative_period_unit,
    properties.quantitative_period_unit_other,
  )
}

/** "Aluminium: Portland → Asian customers" - hover tooltip and sidebar route. */
export function routeLabel(properties: FlowProperties): string {
  const origin = asText(properties.origin) || 'Unknown origin'
  const destination = asText(properties.destination) || 'Unknown destination'
  return `${origin} → ${destination}`
}
