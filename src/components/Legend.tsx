import { memo } from 'react'
import type { ThicknessMetric } from '../types'
import { formatCompact } from '../lib/format'
import { colorForFlowType, valueForThickness } from '../lib/flowStyle'

/** Reference thicknesses shown alongside the colour key. */
const SAMPLE_WEIGHTS = [2, 8, 16]

export interface LegendProps {
  /** Only flow types currently on the map - filtered-out types disappear. */
  flowTypes: string[]
  metric: ThicknessMetric
  /** Nudged left so it clears the open sidebar on desktop. */
  shifted?: boolean
  /** Raised above an open bottom sheet on mobile. */
  lifted?: boolean
}

function Legend({ flowTypes, metric, shifted = false, lifted = false }: LegendProps) {
  const unit = metric === 'quantity' ? '' : '$'

  return (
    <div
      className={
        'map-control legend' +
        (shifted ? ' legend--shifted' : '') +
        (lifted ? ' is-lifted' : '')
      }
    >
      <div className="legend__heading">Flow type</div>

      {flowTypes.length === 0 ? (
        <div className="legend__empty">None visible</div>
      ) : (
        flowTypes.map((type) => (
          <div className="legend__row" key={type}>
            <span
              className="legend__swatch"
              style={{ background: colorForFlowType(type), height: 3 }}
            />
            <span>{type}</span>
          </div>
        ))
      )}

      <div className="legend__scale">
        <div className="legend__heading">
          {metric === 'quantity' ? 'Quantity' : 'Financial value'}
        </div>
        {SAMPLE_WEIGHTS.map((weight) => (
          <div className="legend__scale-row" key={weight}>
            <span
              className="legend__scale-swatch"
              style={{ height: weight }}
            />
            {/* Labels are derived by inverting the live thickness formula, so
                they stay correct if the calibration constants are retuned. */}
            <span>~{unit}{formatCompact(valueForThickness(weight, metric))}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default memo(Legend)
