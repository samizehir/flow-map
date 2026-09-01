/**
 * Shape of the data produced by scripts/convert_to_geojson.py.
 *
 * Every property key below corresponds to one column of the Survey123 export.
 * Any field can be null - the pipeline writes null for blank cells - so the UI
 * treats "missing" as the normal case rather than the exception.
 *
 * Values are typed `FieldValue` because the pipeline emits JSON numbers for the
 * known numeric columns and strings for everything else, and because a numeric
 * column containing free text ("approx 40%") is passed through verbatim.
 */
export type FieldValue = string | number | null

export interface FlowProperties {
  nature_of_flow: FieldValue
  nature_of_flow_other: FieldValue
  resource_in_flow: FieldValue
  resource_type: FieldValue
  resource_type_other: FieldValue
  qualitative_details: FieldValue

  quantitative_value: FieldValue
  quantitative_unit: FieldValue
  quantitative_unit_other: FieldValue
  quantitative_period: FieldValue
  quantitative_period_unit: FieldValue
  quantitative_period_unit_other: FieldValue
  quantitative_refs: FieldValue

  financial_value: FieldValue
  financial_currency: FieldValue
  financial_currency_other: FieldValue
  financial_refs: FieldValue

  origin: FieldValue
  origin_refs: FieldValue
  destination: FieldValue
  destination_refs: FieldValue

  ownership_pct_1: FieldValue
  ownership_entity_2: FieldValue
  ownership_pct_2: FieldValue
  ownership_entity_3: FieldValue
  ownership_pct_3: FieldValue

  resource_dest_1: FieldValue
  resource_dest_pct_1: FieldValue
  resource_dest_2: FieldValue
  resource_dest_pct_2: FieldValue
  resource_dest_3: FieldValue
  resource_dest_pct_3: FieldValue

  mobility_method: FieldValue
  mobility_entities: FieldValue
  mobility_financial_value: FieldValue
  mobility_currency: FieldValue
  mobility_currency_other: FieldValue
  mobility_refs: FieldValue
  mobility_contract_start: FieldValue
  mobility_contract_end: FieldValue

  cpe_entities: FieldValue
  cpe_financial_value: FieldValue
  cpe_currency: FieldValue
  cpe_currency_other: FieldValue
  cpe_contract_start: FieldValue
  cpe_contract_end: FieldValue
  cpe_refs: FieldValue

  origin_start_date: FieldValue
  origin_end_date: FieldValue
  destination_start_date: FieldValue
  destination_end_date: FieldValue

  conflicts_of_interest: FieldValue
  controversies: FieldValue
  controversy_refs: FieldValue
  extra_info: FieldValue

  date_of_submission: FieldValue
  submitted_by: FieldValue
  submitted_date: FieldValue

  // Columns added to the survey after this app was written are carried through
  // by the pipeline under a snake_case key rather than being dropped.
  [key: string]: FieldValue
}

export type LineGeometry =
  | { type: 'LineString'; coordinates: [number, number][] }
  | { type: 'MultiLineString'; coordinates: [number, number][][] }

export interface FlowFeature {
  type: 'Feature'
  /** Survey123 GlobalID - stable across regenerations of the GeoJSON. */
  id: string
  geometry: LineGeometry
  properties: FlowProperties
}

export interface FlowCollection {
  type: 'FeatureCollection'
  features: FlowFeature[]
}

/** Which numeric column drives polyline thickness. */
export type ThicknessMetric = 'quantity' | 'financial'

/**
 * Filter state is keyed by the actual values found in the data, never by index
 * or a predefined enum, so new values appearing in the GeoJSON create new
 * options without any code change.
 */
export interface FilterState {
  flowTypes: Record<string, boolean>
  resourceTypes: Record<string, boolean>
  entities: Record<string, boolean>
}

export type FilterCategory = keyof FilterState

export interface FilterOption {
  value: string
  count: number
}

export interface FilterOptions {
  flowTypes: FilterOption[]
  resourceTypes: FilterOption[]
  entities: FilterOption[]
}

export type Breakpoint = 'mobile' | 'tablet' | 'desktop'
