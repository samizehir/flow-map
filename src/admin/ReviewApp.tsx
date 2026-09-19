import { useCallback, useEffect, useMemo, useState } from 'react'
import * as L from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'

import AuthPanel from '../entry/AuthPanel'
import { useAuth } from '../lib/useAuth'
import { fetchPendingFlows, reviewFlow, type FlowRow } from '../lib/supabase'
import { colorForFlowType } from '../lib/flowStyle'
import { asText, formatCurrency, formatNumber } from '../lib/format'
import type { LineGeometry } from '../types'

function toLines(geometry: LineGeometry): [number, number][][] {
  const lines =
    geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  return lines.map((line) => line.map(([lng, lat]) => [lat, lng] as [number, number]))
}

function PreviewLayer({ geometry, color }: { geometry: LineGeometry; color: string }) {
  const map = useMap()

  useEffect(() => {
    const lines = toLines(geometry)
    const layer = L.polyline(lines.length === 1 ? lines[0] : lines, {
      color,
      weight: 3,
      opacity: 0.9,
    }).addTo(map)

    const bounds = layer.getBounds()
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24] })

    return () => {
      layer.remove()
    }
  }, [geometry, color, map])

  return null
}

/**
 * One pending submission, rendered as it would appear once live.
 *
 * Approving publishes immediately, so the reviewer sees the drawn line and the
 * figures that matter before committing, rather than approving a row of text.
 */
function PendingCard({
  row,
  onReviewed,
}: {
  row: FlowRow
  onReviewed: (id: string, status: 'approved' | 'rejected') => void
}) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const properties = row.properties as Record<string, string | number | null>
  const flowType = asText(properties.nature_of_flow as string) || 'Unspecified'
  const color = colorForFlowType(flowType)

  const act = async (status: 'approved' | 'rejected') => {
    setBusy(true)
    setError(null)
    try {
      await reviewFlow(row.id, status, note.trim() || undefined)
      onReviewed(row.id, status)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }

  const valueMethod = properties.financial_value_method

  return (
    <article className="review-card">
      <div className="review-card__map">
        <MapContainer center={[20, 0]} zoom={2} zoomControl={false} dragging={false}
                      scrollWheelZoom={false} doubleClickZoom={false} attributionControl={false}>
          <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
          <PreviewLayer geometry={row.geometry} color={color} />
        </MapContainer>
      </div>

      <div className="review-card__body">
        <span className="flow-badge" style={{ background: `${color}22`, color }}>
          {flowType}
        </span>
        <h3 className="review-card__title">
          {asText(properties.resource_type as string) || 'Untitled flow'}
        </h3>
        <div className="review-card__route">
          {asText(properties.origin as string) || '?'} →{' '}
          {asText(properties.destination as string) || '?'}
        </div>

        <dl className="review-card__facts">
          <div>
            <dt>Quantity</dt>
            <dd>
              {formatNumber(properties.quantitative_value as number)}{' '}
              {asText(properties.quantitative_unit as string)}
            </dd>
          </div>
          <div>
            <dt>Value</dt>
            <dd>
              {formatCurrency(
                properties.financial_value as number,
                properties.financial_currency as string,
              )}
              {valueMethod === 'auto' && <span className="review-card__auto"> calculated</span>}
              {valueMethod === 'manual' && <span className="review-card__auto"> by hand</span>}
            </dd>
          </div>
          <div>
            <dt>Quantity period</dt>
            <dd>
              {asText(properties.quantity_period_start as string) || '—'} to{' '}
              {asText(properties.quantity_period_end as string) || '—'}
            </dd>
          </div>
          <div>
            <dt>Submitted</dt>
            <dd>{new Date(row.submitted_at).toLocaleDateString('en-GB')}</dd>
          </div>
        </dl>

        <details className="review-card__all">
          <summary>All {Object.keys(properties).length} fields</summary>
          <pre className="valuation__note">{JSON.stringify(properties, null, 2)}</pre>
        </details>

        <input
          className="fld__input"
          placeholder="Review note (optional, stored with the record)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="review-card__actions">
          <button className="btn btn--primary" disabled={busy} onClick={() => act('approved')}>
            {busy ? 'Working…' : 'Approve & publish'}
          </button>
          <button className="btn" disabled={busy} onClick={() => act('rejected')}>
            Reject
          </button>
        </div>

        {error && <div className="fld__error">{error}</div>}
      </div>
    </article>
  )
}

export default function ReviewApp({ onExit }: { onExit: () => void }) {
  const auth = useAuth()
  const [rows, setRows] = useState<FlowRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!auth.isAdmin) return
    fetchPendingFlows()
      .then(setRows)
      .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))
  }, [auth.isAdmin])

  useEffect(load, [load])

  const handleReviewed = useCallback((id: string, status: 'approved' | 'rejected') => {
    setRows((previous) => (previous ?? []).filter((r) => r.id !== id))
    setToast(status === 'approved' ? 'Approved — it is live on the map now.' : 'Rejected.')
  }, [])

  const body = useMemo(() => {
    if (auth.loading) return <p className="entry__note">Checking your account…</p>
    if (!auth.session) {
      return <AuthPanel auth={auth} reason="The review queue is only visible to an admin." />
    }
    if (!auth.isAdmin) {
      return (
        <p className="entry__note">
          This account is a contributor, not an admin, so it cannot review submissions.
          Signed in as {auth.profile?.email}.
        </p>
      )
    }
    if (error) return <div className="fld__error">{error}</div>
    if (rows === null) return <p className="entry__note">Loading the queue…</p>
    if (rows.length === 0)
      return <p className="entry__note">Nothing is waiting for review.</p>

    return (
      <div className="review-list">
        {rows.map((row) => (
          <PendingCard key={row.id} row={row} onReviewed={handleReviewed} />
        ))}
      </div>
    )
  }, [auth, rows, error, handleReviewed])

  return (
    <div className="entry">
      <header className="app-header">
        <button type="button" className="text-button" onClick={onExit}>
          ← Back to map
        </button>
        <h1 className="app-header__title">Review queue</h1>
        {rows && rows.length > 0 && (
          <span className="app-header__subtitle">{rows.length} awaiting review</span>
        )}
        <div className="app-header__spacer" />
        {auth.session && (
          <button type="button" className="text-button" onClick={auth.signOut}>
            Sign out
          </button>
        )}
      </header>

      <div className="review">
        {toast && <div className="entry__status">{toast}</div>}
        {body}
      </div>
    </div>
  )
}
