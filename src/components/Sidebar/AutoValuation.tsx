import { memo, useMemo, useState } from 'react'

import type { FlowProperties } from '../../types'
import { asText, resourceTypeLabel, toNumber } from '../../lib/format'
import {
  findCommodity,
  toMonthKey,
  valuate,
  type PriceBook,
  type PricingMode,
} from '../../lib/valuation'
import { quantitativeUnit } from '../../lib/format'

function money(value: number, currency: string, dp = 0): string {
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  })
}

export interface AutoValuationProps {
  properties: FlowProperties
  priceBook: PriceBook
}

/**
 * Shows what the flow is worth at a price drawn from the commodity series,
 * rather than from the hand-entered figure.
 *
 * The pricing basis is a control rather than a default, because the choice
 * moves the answer by more than the precision anyone would quote. The survey
 * schema has no field for "the period the quantity refers to" - the submission
 * date is not the data date - so until the new entry form adds one, the basis
 * has to be chosen here.
 */
function AutoValuation({ properties, priceBook }: AutoValuationProps) {
  const commodity = useMemo(
    () => findCommodity(priceBook, resourceTypeLabel(properties)),
    [priceBook, properties],
  )

  const quantity = toNumber(properties.quantitative_value)
  const unit = quantitativeUnit(properties)

  const years = useMemo(() => {
    if (!commodity?.observations) return []
    const set = new Set(Object.keys(commodity.observations).map((m) => m.slice(0, 4)))
    return Array.from(set).sort().reverse()
  }, [commodity])

  // Default to the submission year when the series covers it, else the latest.
  const submissionYear = toMonthKey(asText(properties.submitted_date))?.slice(0, 4)
  const [mode, setMode] = useState<PricingMode>('year')
  const [year, setYear] = useState<string>(() =>
    submissionYear && years.includes(submissionYear) ? submissionYear : (years[0] ?? ''),
  )
  const [month, setMonth] = useState<string>('01')

  if (!commodity) return null

  if (commodity.valuation !== 'auto') {
    return (
      <div className="valuation valuation--manual">
        <div className="valuation__label">Automatic valuation unavailable</div>
        <div className="valuation__reason">
          {commodity.label} has no standard price series
          {commodity.manualReason ? ` — ${commodity.manualReason}` : '.'} The financial
          value above was entered by hand.
        </div>
      </div>
    )
  }

  if (quantity === null || quantity <= 0) {
    return (
      <div className="valuation valuation--manual">
        <div className="valuation__label">Automatic valuation unavailable</div>
        <div className="valuation__reason">
          No quantitative value recorded for this flow, so there is nothing to price.
        </div>
      </div>
    )
  }

  const result = valuate({
    commodity,
    quantity,
    quantityUnit: unit || 'Metric Tons (Mt)',
    mode,
    date: mode === 'month' ? `${year}-${month}` : year,
  })

  const recorded = toNumber(properties.financial_value)

  return (
    <div className="valuation">
      <div className="valuation__head">
        <span className="valuation__label">Calculated from {commodity.label} price</span>
      </div>

      <div className="valuation__controls">
        <select
          className="valuation__select"
          value={mode}
          onChange={(e) => setMode(e.target.value as PricingMode)}
          aria-label="Pricing basis"
        >
          <option value="year">Calendar-year average</option>
          <option value="month">Single month</option>
        </select>

        <select
          className="valuation__select"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          aria-label="Pricing year"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        {mode === 'month' && (
          <select
            className="valuation__select"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Pricing month"
          >
            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => (
              <option key={m} value={m}>
                {new Date(Date.UTC(2000, Number(m) - 1, 1)).toLocaleDateString('en-GB', {
                  month: 'short',
                  timeZone: 'UTC',
                })}
              </option>
            ))}
          </select>
        )}
      </div>

      {result.ok ? (
        <>
          <div className="valuation__value">{money(result.value, result.currency)}</div>
          <div className="valuation__basis">
            {money(result.basis.unitPrice, result.basis.currency, 2)} per{' '}
            {result.basis.priceUnit} · {result.basis.label}
            {result.basis.monthsUsed > 1 && ` · ${result.basis.monthsUsed} observations`}
          </div>

          {result.basis.partial && (
            <div className="valuation__warn">
              Only {result.basis.monthsUsed} of the 12 months exist in the series for{' '}
              {year}; the average covers those months only.
            </div>
          )}

          {recorded !== null && (
            <div className="valuation__compare">
              {(() => {
                const delta = (result.value - recorded) / recorded
                const sign = delta >= 0 ? '+' : '−'
                return `${sign}${(Math.abs(delta) * 100).toFixed(1)}% vs the recorded figure of ${money(recorded, result.currency)}`
              })()}
            </div>
          )}

          <details className="valuation__details">
            <summary>Calculation &amp; source</summary>
            <pre className="valuation__note">{result.note}</pre>
          </details>
        </>
      ) : (
        <div className="valuation__warn">{result.reason}</div>
      )}
    </div>
  )
}

export default memo(AutoValuation)
