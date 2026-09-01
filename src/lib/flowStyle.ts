import type { FlowProperties, ThicknessMetric } from '../types'
import { flowTypeLabel, toNumber } from './format'

// --- colour ---------------------------------------------------------------

export const FLOW_COLORS: Record<string, string> = {
  'Material Flow': '#378ADD',
  'Employment Flow': '#1D9E75',
  'Financial Flow': '#EF9F27',
  'Energy Flow': '#D85A30',
}

/** Anything the survey has not seen before renders gray rather than breaking. */
export const UNKNOWN_FLOW_COLOR = '#888780'

export function colorForFlowType(label: string): string {
  return FLOW_COLORS[label] ?? UNKNOWN_FLOW_COLOR
}

export function colorForFlow(properties: FlowProperties): string {
  return colorForFlowType(flowTypeLabel(properties))
}

/** Softer tints of the same hues, used for the sidebar flow-type badge. */
export const FLOW_BADGE_TINTS: Record<string, string> = {
  'Material Flow': '#E4F0FC',
  'Employment Flow': '#DFF3EC',
  'Financial Flow': '#FDF0DA',
  'Energy Flow': '#FBE7E0',
}

export const UNKNOWN_BADGE_TINT = '#ECECEA'

export function badgeTintForFlowType(label: string): string {
  return FLOW_BADGE_TINTS[label] ?? UNKNOWN_BADGE_TINT
}

// --- thickness ------------------------------------------------------------

/**
 * Line thickness is a base-10 log scale:
 *
 *     weight = clamp(MIN, a * log10(value + 1) + b, MAX)
 *
 * `a` is shared: 14.5px of travel across the two decades between the calibration
 * targets gives 7.25px per decade. Only the intercept differs between metrics,
 * because quantities and dollar amounts sit in very different ranges.
 *
 *   quantity   358,000 Mt      -> ~3.5px      35,800,000 Mt  -> ~18px
 *   financial  $968,390,000    -> ~3.5px      $96,000,000,000 -> ~18px
 *
 * Deliberately calibrated so today's flows look modest and there is a lot of
 * visual headroom above them for larger flows added later.
 *
 * Consequence worth knowing: with a 1.5px floor, quantities below ~215,000 and
 * amounts below ~$600M all render at the floor. That keeps small flows visible
 * and clickable, but it also means two small flows of different sizes look
 * identical. Raise MIN_WEIGHT or lower the intercepts to trade headroom for
 * discrimination at the bottom of the range.
 */
export const MIN_WEIGHT = 1.5
export const MAX_WEIGHT = 20

const SCALE: Record<ThicknessMetric, { a: number; b: number }> = {
  quantity: { a: 7.25, b: -36.7 },
  financial: { a: 7.25, b: -61.65 },
}

export function valueForMetric(
  properties: FlowProperties,
  metric: ThicknessMetric,
): number | null {
  const raw =
    metric === 'quantity' ? properties.quantitative_value : properties.financial_value
  const numeric = toNumber(raw)
  return numeric !== null && numeric > 0 ? numeric : null
}

export interface FlowWeight {
  weight: number
  /** False when the flow has no value for the selected metric. */
  hasValue: boolean
}

export function thicknessFor(
  properties: FlowProperties,
  metric: ThicknessMetric,
): FlowWeight {
  const value = valueForMetric(properties, metric)
  if (value === null) return { weight: MIN_WEIGHT, hasValue: false }

  const { a, b } = SCALE[metric]
  const raw = a * Math.log10(value + 1) + b
  return {
    weight: Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, raw)),
    hasValue: true,
  }
}

/** Inverse of the formula above - what value would produce this weight. Used to
 *  label the legend's reference thicknesses from the live calibration rather
 *  than from hard-coded strings. */
export function valueForThickness(weight: number, metric: ThicknessMetric): number {
  const { a, b } = SCALE[metric]
  return Math.pow(10, (weight - b) / a) - 1
}

// --- rendered appearance --------------------------------------------------

export const BASE_OPACITY = 0.85
export const HOVER_OPACITY = 1
/** Flows with no value for the selected metric are desaturated, never hidden. */
export const NO_VALUE_OPACITY = 0.45

/** Extra weight the selected flow gains, on top of its data-driven thickness. */
export const SELECTED_WEIGHT_BOOST = 2.5
/** Width of the white halo drawn underneath the selected flow. */
export const SELECTED_HALO_BOOST = 5

export const HOVER_WEIGHT_BOOST = 1

/** Transparent click/tap target laid over each line. */
export function hitWeight(weight: number, isMobile: boolean): number {
  return isMobile ? Math.max(weight + 16, 26) : Math.max(weight + 8, 14)
}

/** Arrowhead size tracks line thickness but stays legible at the extremes. */
export function arrowSize(weight: number): number {
  return Math.min(34, Math.max(11, weight * 3.2))
}
