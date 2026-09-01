import { memo } from 'react'
import type { ThicknessMetric } from '../types'

const OPTIONS: { value: ThicknessMetric; label: string }[] = [
  { value: 'quantity', label: 'Quantity' },
  { value: 'financial', label: 'Financial' },
]

export interface ThicknessToggleProps {
  metric: ThicknessMetric
  onChange: (metric: ThicknessMetric) => void
  /** Raised above an open bottom sheet on mobile. */
  lifted?: boolean
}

function ThicknessToggle({ metric, onChange, lifted = false }: ThicknessToggleProps) {
  return (
    <div className={`map-control thickness-toggle${lifted ? ' is-lifted' : ''}`}>
      <div className="thickness-toggle__label">Line thickness by</div>
      <div className="segmented" role="radiogroup" aria-label="Line thickness metric">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={metric === option.value}
            className="segmented__option"
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default memo(ThicknessToggle)
