import { memo, useMemo } from 'react'

import {
  FIELDS_BY_SECTION,
  SECTIONS,
  type FieldDef,
  type SectionId,
} from '../lib/schema'
import {
  findCommodity,
  valuate,
  type PriceBook,
  type ValuationResult,
} from '../lib/valuation'

export type FormValues = Record<string, string>

/**
 * Works out whether this record can be priced from a series, and if so what it
 * is worth. Driven by the quantity period rather than the submission date -
 * the distinction that the Survey123 schema never captured.
 */
export function useValuation(values: FormValues, priceBook: PriceBook) {
  return useMemo(() => {
    const resource =
      values.resource_type?.toLowerCase() === 'other'
        ? values.resource_type_other
        : values.resource_type
    const commodity = findCommodity(priceBook, resource)
    if (!commodity) return { commodity: null, result: null as ValuationResult | null }

    if (commodity.valuation !== 'auto') {
      return {
        commodity,
        result: {
          ok: false,
          reason:
            `${commodity.label} has no price series — enter the financial value by hand.` +
            (commodity.manualReason ? ` ${commodity.manualReason}` : ''),
        } as ValuationResult,
      }
    }

    const quantity = Number(values.quantitative_value)
    const unit =
      values.quantitative_unit?.toLowerCase() === 'other'
        ? values.quantitative_unit_other
        : values.quantitative_unit
    const start = values.quantity_period_start
    const end = values.quantity_period_end

    if (!Number.isFinite(quantity) || !quantity || !unit || !start) {
      return { commodity, result: null as ValuationResult | null }
    }

    return {
      commodity,
      result: valuate({
        commodity,
        quantity,
        quantityUnit: unit,
        mode: end && end !== start ? 'range' : 'month',
        date: start,
        endDate: end || start,
      }),
    }
  }, [values, priceBook])
}

interface FieldProps {
  field: FieldDef
  values: FormValues
  errors: Record<string, string>
  onChange: (key: string, value: string) => void
  disabled?: boolean
  note?: string
  /** Shown in place of the stored value when the engine owns this field. */
  overrideValue?: string
}

const Field = memo(function Field({
  field,
  values,
  errors,
  onChange,
  disabled,
  note,
  overrideValue,
}: FieldProps) {
  const value = overrideValue ?? values[field.key] ?? ''
  const error = errors[field.key]
  // The companion free-text box appears only once "other" is actually chosen.
  // Free-text fields carry an otherKey for schema symmetry but never need it.
  const showOther = field.otherKey !== undefined && value.toLowerCase() === 'other'

  const common = {
    id: `f-${field.key}`,
    value,
    disabled,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      onChange(field.key, e.target.value),
  }

  return (
    <div className={`fld${field.wide || field.type === 'textarea' ? ' fld--wide' : ''}`}>
      <label className="fld__label" htmlFor={common.id}>
        {field.label}
        {field.required && <span className="fld__req"> *</span>}
      </label>

      {field.type === 'textarea' ? (
        <textarea className="fld__input" rows={3} {...common} placeholder={field.placeholder} />
      ) : field.type === 'select' ? (
        <select className="fld__input" {...common}>
          <option value="">—</option>
          {field.options?.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="fld__input"
          type={
            field.type === 'number' || field.type === 'percent'
              ? 'number'
              : field.type === 'date'
                ? 'date'
                : field.type === 'month'
                  ? 'month'
                  : 'text'
          }
          step={field.type === 'percent' ? '0.01' : field.type === 'number' ? 'any' : undefined}
          placeholder={field.placeholder}
          {...common}
        />
      )}

      {showOther && field.otherKey && (
        <input
          className="fld__input fld__input--other"
          type="text"
          placeholder={`Specify ${field.label.toLowerCase()}`}
          value={values[field.otherKey] ?? ''}
          onChange={(e) => onChange(field.otherKey!, e.target.value)}
        />
      )}

      {note && <div className="fld__note">{note}</div>}
      {field.help && !note && <div className="fld__help">{field.help}</div>}
      {error && <div className="fld__error">{error}</div>}
    </div>
  )
})

export interface FlowFormProps {
  values: FormValues
  errors: Record<string, string>
  priceBook: PriceBook
  openSection: SectionId | null
  onToggleSection: (id: SectionId) => void
  onChange: (key: string, value: string) => void
}

export default function FlowForm({
  values,
  errors,
  priceBook,
  openSection,
  onToggleSection,
  onChange,
}: FlowFormProps) {
  const { commodity, result } = useValuation(values, priceBook)
  const autoPriced = commodity?.valuation === 'auto'

  return (
    <div className="form">
      {SECTIONS.map((section) => {
        const isOpen = openSection === section.id
        return (
          <section key={section.id} className={`form__section${isOpen ? ' is-open' : ''}`}>
            <button
              type="button"
              className="form__section-head"
              onClick={() => onToggleSection(section.id)}
              aria-expanded={isOpen}
            >
              <span className="form__section-name">{section.name}</span>
              {section.blurb && <span className="form__section-blurb">{section.blurb}</span>}
            </button>

            {isOpen && (
              <div className="form__grid">
                {section.id === 'flow' && result && (
                  <div className="fld fld--wide">
                    {result.ok ? (
                      <div className="valuation">
                        <div className="valuation__label">
                          Calculated from {commodity?.label} price
                        </div>
                        <div className="valuation__value">
                          {result.value.toLocaleString(undefined, {
                            style: 'currency',
                            currency: result.currency,
                            maximumFractionDigits: 0,
                          })}
                        </div>
                        <div className="valuation__basis">
                          {result.basis.unitPrice.toLocaleString(undefined, {
                            style: 'currency',
                            currency: result.basis.currency,
                            minimumFractionDigits: 2,
                          })}{' '}
                          per {result.basis.priceUnit} · {result.basis.label}
                        </div>
                        {result.basis.partial && (
                          <div className="valuation__warn">
                            Only {result.basis.monthsUsed} month(s) of this period exist in
                            the series; the average covers those only.
                          </div>
                        )}
                        <details className="valuation__details">
                          <summary>Calculation &amp; source</summary>
                          <pre className="valuation__note">{result.note}</pre>
                        </details>
                      </div>
                    ) : (
                      <div className="valuation valuation--manual">
                        <div className="valuation__label">Enter the financial value by hand</div>
                        <div className="valuation__reason">{result.reason}</div>
                      </div>
                    )}
                  </div>
                )}

                {FIELDS_BY_SECTION[section.id].map((field) => {
                  // The financial value is owned by the engine when the record
                  // can be priced, so it is shown rather than typed.
                  const priced = autoPriced && result?.ok === true
                  const locked =
                    priced && (field.key === 'financial_value' || field.key === 'financial_currency')

                  // Mirror the computed figures into the locked inputs so the
                  // record reads correctly on the form, not only in the panel.
                  let overrideValue: string | undefined
                  if (locked && result?.ok) {
                    overrideValue =
                      field.key === 'financial_value'
                        ? String(Math.round(result.value))
                        : `$${result.currency}`
                  }

                  return (
                    <Field
                      key={field.key}
                      field={field}
                      values={values}
                      errors={errors}
                      onChange={onChange}
                      disabled={locked}
                      overrideValue={overrideValue}
                      note={locked ? 'Set automatically from the price series.' : undefined}
                    />
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
