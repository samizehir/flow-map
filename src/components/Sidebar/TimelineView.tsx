import { memo } from 'react'
import type { FlowProperties } from '../../types'
import {
  asText,
  formatDate,
  formatDuration,
  parseFlexibleDate,
} from '../../lib/format'
import FieldRow from './FieldRow'

type Category = 'flow' | 'mobility' | 'cpe' | 'submission'

const CATEGORY_COLOR: Record<Category, string> = {
  flow: '#BA7517',
  mobility: '#185FA5',
  cpe: '#534AB7',
  submission: '#888780',
}

const CATEGORY_PILL: Record<Category, string> = {
  flow: 'Flow',
  mobility: 'Mobility',
  cpe: 'CPE',
  submission: 'Submission',
}

interface DateField {
  key: string
  label: string
  category: Category
  kind: 'start' | 'end' | 'point'
  /** Start and end of the same span share a pairId, for the duration hint. */
  pairId?: string
}

const DATE_FIELDS: DateField[] = [
  { key: 'origin_start_date', label: 'Origin flow started', category: 'flow', kind: 'start', pairId: 'origin' },
  { key: 'origin_end_date', label: 'Origin flow ended', category: 'flow', kind: 'end', pairId: 'origin' },
  { key: 'destination_start_date', label: 'Destination flow started', category: 'flow', kind: 'start', pairId: 'destination' },
  { key: 'destination_end_date', label: 'Destination flow ended', category: 'flow', kind: 'end', pairId: 'destination' },
  { key: 'mobility_contract_start', label: 'Mobility contract started', category: 'mobility', kind: 'start', pairId: 'mobility' },
  { key: 'mobility_contract_end', label: 'Mobility contract ended', category: 'mobility', kind: 'end', pairId: 'mobility' },
  { key: 'cpe_contract_start', label: 'CPE contract started', category: 'cpe', kind: 'start', pairId: 'cpe' },
  { key: 'cpe_contract_end', label: 'CPE contract ended', category: 'cpe', kind: 'end', pairId: 'cpe' },
  { key: 'submitted_date', label: 'Submitted to Flow Map', category: 'submission', kind: 'point' },
]

interface TimelineEvent extends DateField {
  date: Date | null
  /** Raw cell text, shown as the label when the date will not parse. */
  raw: string
  duration?: string
}

/**
 * Survey123 records a year-only answer as 1 January. Showing "1988" rather than
 * "01 Jan 1988" for those keeps the timeline honest about its own precision.
 */
function eventLabel(event: TimelineEvent): string {
  if (!event.date) return event.raw
  if (event.date.getMonth() === 0 && event.date.getDate() === 1) {
    return String(event.date.getFullYear())
  }
  return formatDate(event.raw)
}

export function buildTimeline(properties: FlowProperties): TimelineEvent[] {
  const events: TimelineEvent[] = []

  for (const field of DATE_FIELDS) {
    const raw = asText(properties[field.key])
    if (!raw) continue
    events.push({ ...field, raw, date: parseFlexibleDate(raw) })
  }

  // Attach a duration hint to the end of any span whose both ends parsed.
  const starts = new Map<string, Date>()
  for (const event of events) {
    if (event.kind === 'start' && event.pairId && event.date) {
      starts.set(event.pairId, event.date)
    }
  }
  for (const event of events) {
    if (event.kind !== 'end' || !event.pairId || !event.date) continue
    const start = starts.get(event.pairId)
    if (start) event.duration = formatDuration(start, event.date)
  }

  // Chronological. Events that would not parse keep their field order and sit
  // at the end rather than being dropped.
  return events.sort((a, b) => {
    if (a.date && b.date) return a.date.getTime() - b.date.getTime()
    if (a.date) return -1
    if (b.date) return 1
    return 0
  })
}

function TimelineLegend() {
  return (
    <div className="timeline-legend">
      {(Object.keys(CATEGORY_COLOR) as Category[]).map((category) => (
        <span className="timeline-legend__item" key={category}>
          <span
            className="timeline-legend__dot"
            style={{ background: CATEGORY_COLOR[category] }}
          />
          {CATEGORY_PILL[category]}
        </span>
      ))}
    </div>
  )
}

export interface TimelineViewProps {
  properties: FlowProperties
}

function TimelineView({ properties }: TimelineViewProps) {
  const events = buildTimeline(properties)

  return (
    <>
      <TimelineLegend />

      {events.length === 0 ? (
        <div className="empty-note" style={{ marginTop: 10 }}>
          No timeline data available
        </div>
      ) : (
        <div className="timeline">
          {events.map((event, index) => {
            const color = CATEGORY_COLOR[event.category]
            const hollow = event.kind === 'end'
            return (
              <div className="timeline__event" key={`${event.key}-${index}`}>
                <span
                  className={`timeline__dot${hollow ? ' timeline__dot--hollow' : ''}`}
                  style={{ borderColor: color, background: hollow ? '#fff' : color }}
                />
                <div className="timeline__date">{eventLabel(event)}</div>
                <div className="timeline__description">{event.label}</div>
                <span
                  className="timeline__pill"
                  style={{ background: `${color}1f`, color }}
                >
                  {CATEGORY_PILL[event.category]}
                </span>
                {event.duration && (
                  <div className="timeline__duration">
                    <span
                      className="timeline__duration-bar"
                      style={{ background: color }}
                    />
                    {event.duration}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="timeline__meta">
        <FieldRow label="Submitted" value={formatDate(properties.submitted_date)} />
        <FieldRow label="Creator" value={asText(properties.submitted_by)} />
      </div>
    </>
  )
}

export default memo(TimelineView)
