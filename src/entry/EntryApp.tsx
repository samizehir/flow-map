import { useCallback, useEffect, useMemo, useState } from 'react'

import DrawMap, { greatCircleKm, planarDegrees, type Coord } from './DrawMap'
import FlowForm, { useValuation, type FormValues } from './FlowForm'
import { FIELDS, requiredFields, type SectionId } from '../lib/schema'
import { colorForFlowType } from '../lib/flowStyle'
import { EMPTY_PRICE_BOOK, type PriceBook } from '../lib/valuation'
import { isBackendConfigured, submitFlow } from '../lib/supabase'
import { useAuth } from '../lib/useAuth'
import AuthPanel from './AuthPanel'
import type { FlowCollection, FlowFeature, FlowProperties } from '../types'

const DRAFT_KEY = 'flow-map:draft:v1'

interface Draft {
  values: FormValues
  coords: Coord[]
}

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Draft
      return { values: parsed.values ?? {}, coords: parsed.coords ?? [] }
    }
  } catch {
    // Private windows and blocked site data both land here; an empty draft is
    // the right answer either way.
  }
  return { values: {}, coords: [] }
}

function saveDraft(draft: Draft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // Losing autosave is not worth interrupting data entry over.
  }
}

/** Blank strings become null, numerics become numbers - matching the pipeline. */
const NUMERIC = new Set([
  'quantitative_value',
  'quantitative_period',
  'financial_value',
  'mobility_financial_value',
  'cpe_financial_value',
  'ownership_pct_1',
  'ownership_pct_2',
  'ownership_pct_3',
  'resource_dest_pct_1',
  'resource_dest_pct_2',
  'resource_dest_pct_3',
])

function toProperties(values: FormValues, extra: Record<string, unknown>): FlowProperties {
  const out: Record<string, unknown> = {}
  const keys = new Set<string>([
    ...FIELDS.map((f) => f.key),
    ...FIELDS.flatMap((f) => (f.otherKey ? [f.otherKey] : [])),
  ])

  for (const key of keys) {
    const raw = (values[key] ?? '').trim()
    if (raw === '') {
      out[key] = null
      continue
    }
    if (NUMERIC.has(key)) {
      const n = Number(raw.replace(/,/g, ''))
      out[key] = Number.isFinite(n) ? n : raw
    } else {
      out[key] = raw
    }
  }

  return { ...out, ...extra } as FlowProperties
}

function validate(values: FormValues, coords: Coord[]): Record<string, string> {
  const errors: Record<string, string> = {}

  for (const field of requiredFields()) {
    const value = (values[field.key] ?? '').trim()
    if (!value) errors[field.key] = 'Required'
    else if (value.toLowerCase() === 'other' && field.otherKey && !(values[field.otherKey] ?? '').trim()) {
      errors[field.otherKey] = 'Specify a value'
    }
  }

  const start = values.quantity_period_start
  const end = values.quantity_period_end
  if (start && end && end < start) {
    errors.quantity_period_end = 'End is before start'
  }

  for (const key of ['ownership_pct_1', 'ownership_pct_2', 'ownership_pct_3',
                     'resource_dest_pct_1', 'resource_dest_pct_2', 'resource_dest_pct_3']) {
    const raw = (values[key] ?? '').trim()
    if (!raw) continue
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0 || n > 100) errors[key] = 'Must be between 0 and 100'
  }

  if (coords.length < 2) {
    errors.__geometry = 'Draw a line with at least two points — an origin and a destination.'
  }

  return errors
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export interface EntryAppProps {
  onExit: () => void
}

export default function EntryApp({ onExit }: EntryAppProps) {
  const [priceBook, setPriceBook] = useState<PriceBook>(EMPTY_PRICE_BOOK)
  const initial = useMemo(loadDraft, [])
  const [values, setValues] = useState<FormValues>(initial.values)
  const [coords, setCoords] = useState<Coord[]>(initial.coords)
  const [openSection, setOpenSection] = useState<SectionId | null>('flow')
  const [showErrors, setShowErrors] = useState(false)
  const [existing, setExisting] = useState<FlowFeature[] | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const auth = useAuth()

  useEffect(() => {
    saveDraft({ values, coords })
  }, [values, coords])

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}prices.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((p: PriceBook | null) => p && setPriceBook(p))
      .catch(() => {
        // Without prices every commodity simply falls back to manual entry.
      })
  }, [])

  // Loaded so the merged export can be produced without leaving the page.
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}flows.geojson`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c: FlowCollection | null) => setExisting(c?.features ?? []))
      .catch(() => setExisting([]))
  }, [])

  const { result } = useValuation(values, priceBook)
  const errors = useMemo(() => validate(values, coords), [values, coords])
  const errorCount = Object.keys(errors).length

  const handleChange = useCallback((key: string, value: string) => {
    setValues((previous) => ({ ...previous, [key]: value }))
  }, [])

  const handleToggleSection = useCallback((id: SectionId) => {
    setOpenSection((previous) => (previous === id ? null : id))
  }, [])

  const flowType =
    values.nature_of_flow?.toLowerCase() === 'other'
      ? values.nature_of_flow_other
      : values.nature_of_flow
  const color = colorForFlowType(flowType ?? '')

  const buildFeature = useCallback((): FlowFeature => {
    const now = new Date()
    const priced = result?.ok === true

    return {
      type: 'Feature',
      id: `draft-${now.getTime()}`,
      geometry: { type: 'LineString', coordinates: coords },
      properties: toProperties(values, {
        // The engine owns these two when the record can be priced.
        ...(priced
          ? {
              financial_value: Math.round(result.value),
              financial_currency: `$${result.currency}`,
              financial_refs:
                [(values.financial_refs ?? '').trim(), result.note].filter(Boolean).join('\n\n'),
              financial_value_method: 'auto',
            }
          : { financial_value_method: 'manual' }),
        submitted_date: now.toISOString(),
        date_of_submission: now.toISOString(),
        submitted_by: (values.submitted_by ?? '').trim() || null,
      }),
    }
  }, [coords, values, result])

  const handleExportOne = () => {
    setShowErrors(true)
    if (errorCount > 0) {
      setStatus(`${errorCount} field${errorCount === 1 ? '' : 's'} still need attention.`)
      return
    }
    const feature = buildFeature()
    download(
      `flow-${(values.resource_type || 'record').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.geojson`,
      JSON.stringify({ type: 'FeatureCollection', features: [feature] }, null, 2) + '\n',
    )
    setStatus('Downloaded this flow as a single-feature GeoJSON.')
  }

  const handleExportMerged = () => {
    setShowErrors(true)
    if (errorCount > 0) {
      setStatus(`${errorCount} field${errorCount === 1 ? '' : 's'} still need attention.`)
      return
    }
    const feature = buildFeature()
    const merged = {
      type: 'FeatureCollection',
      features: [...(existing ?? []), feature],
    }
    download('flows.geojson', JSON.stringify(merged, null, 2) + '\n')
    setStatus(
      `Downloaded flows.geojson with ${merged.features.length} features. ` +
        'Replace public/flows.geojson with it and commit.',
    )
  }

  const handleSubmit = async () => {
    setShowErrors(true)
    if (errorCount > 0) {
      setStatus(`${errorCount} field${errorCount === 1 ? '' : 's'} still need attention.`)
      return
    }
    setSubmitting(true)
    setStatus(null)
    try {
      const feature = buildFeature()
      await submitFlow(feature.geometry, feature.properties as Record<string, unknown>)
      setValues({})
      setCoords([])
      setShowErrors(false)
      setStatus('Submitted for review. It appears on the map once an admin approves it.')
    } catch (cause) {
      setStatus(
        `Could not submit: ${cause instanceof Error ? cause.message : String(cause)}`,
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleReset = () => {
    if (!window.confirm('Discard this draft? The drawn line and every field will be cleared.')) return
    setValues({})
    setCoords([])
    setShowErrors(false)
    setStatus('Draft cleared.')
  }

  return (
    <div className="entry">
      <header className="app-header">
        <button type="button" className="text-button" onClick={onExit}>
          ← Back to map
        </button>
        <h1 className="app-header__title">Add a flow</h1>
        <span className="app-header__subtitle">
          Draft saved in this browser automatically
        </span>
        <div className="app-header__spacer" />
        <button type="button" className="text-button" onClick={handleReset}>
          Clear draft
        </button>
      </header>

      <div className="entry__body">
        <div className="entry__left">
          <h2 className="entry__heading">1 · Draw the flow</h2>
          <DrawMap coords={coords} onChange={setCoords} color={color} />
          {showErrors && errors.__geometry && (
            <div className="fld__error">{errors.__geometry}</div>
          )}
          {coords.length >= 2 && (
            <dl className="entry__stats">
              <div><dt>Points</dt><dd>{coords.length}</dd></div>
              <div><dt>Great-circle</dt><dd>{greatCircleKm(coords).toLocaleString(undefined, { maximumFractionDigits: 0 })} km</dd></div>
              <div><dt>Shape length</dt><dd>{planarDegrees(coords).toFixed(4)}°</dd></div>
            </dl>
          )}
        </div>

        <div className="entry__right">
          <h2 className="entry__heading">2 · Describe the flow</h2>
          <FlowForm
            values={values}
            errors={showErrors ? errors : {}}
            priceBook={priceBook}
            openSection={openSection}
            onToggleSection={handleToggleSection}
            onChange={handleChange}
          />

          <h2 className="entry__heading">3 · Submit</h2>
          <div className="entry__submit">
            {showErrors && errorCount > 0 && (
              <div className="fld__error">
                {errorCount} field{errorCount === 1 ? '' : 's'} need attention.
              </div>
            )}

            {isBackendConfigured ? (
              auth.loading ? (
                <p className="entry__note">Checking your account…</p>
              ) : auth.session ? (
                <>
                  <p className="entry__note">
                    Submitting sends this flow for review as {auth.profile?.email}. It
                    appears on the public map once an admin approves it.
                  </p>
                  <div className="entry__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={handleSubmit}
                      disabled={submitting}
                    >
                      {submitting ? 'Submitting…' : 'Submit for review'}
                    </button>
                    <button type="button" className="btn" onClick={handleExportOne}>
                      Download instead
                    </button>
                    <button type="button" className="text-button" onClick={auth.signOut}>
                      Sign out
                    </button>
                  </div>
                </>
              ) : (
                <AuthPanel
                  auth={auth}
                  reason="Sign in to submit this flow for review. You can download it as a file without an account."
                />
              )
            ) : (
              <>
                <p className="entry__note">
                  No backend is configured, so a finished record is exported as GeoJSON
                  for you to commit.
                </p>
                <div className="entry__actions">
                  <button type="button" className="btn btn--primary" onClick={handleExportMerged}>
                    Download updated flows.geojson
                  </button>
                  <button type="button" className="btn" onClick={handleExportOne}>
                    Download this flow only
                  </button>
                </div>
              </>
            )}

            {status && <div className="entry__status">{status}</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
