import { memo, type ReactNode } from 'react'
import { EM_DASH } from '../../lib/format'

export interface FieldRowProps {
  label: ReactNode
  /** Pre-formatted display value. Blank or an em dash renders as "missing". */
  value: ReactNode
  /** Quantitative and financial values render larger, per the spec. */
  prominent?: boolean
  /**
   * Puts the value on its own full-width line beneath the label. Used for the
   * free-text fields that hold whole paragraphs, which are unreadable squeezed
   * into a 60%-width value column.
   */
  stacked?: boolean
}

/** Label/value pair. Empty single fields degrade to an em dash. */
function FieldRow({
  label,
  value,
  prominent = false,
  stacked = false,
}: FieldRowProps) {
  const isEmptyValue =
    value === null ||
    value === undefined ||
    value === '' ||
    value === EM_DASH

  return (
    <div
      className={
        'field-row' +
        (prominent ? ' field-row--prominent' : '') +
        (stacked ? ' field-row--stacked' : '')
      }
    >
      <div className="field-row__label">{label}</div>
      <div
        className={`field-row__value${isEmptyValue ? ' field-row__value--empty' : ''}`}
      >
        {isEmptyValue ? EM_DASH : value}
      </div>
    </div>
  )
}

export default memo(FieldRow)
