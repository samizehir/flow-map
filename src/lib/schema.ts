/**
 * Field schema for a flow record.
 *
 * One definition list drives the entry form, its validation, the GeoJSON
 * export, and - when the moderation backend lands - the database columns. The
 * keys match the property keys produced by scripts/convert_to_geojson.py, so a
 * record created here is indistinguishable from one exported out of Survey123.
 */

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'month'
  | 'select'
  | 'percent'

export type SectionId =
  | 'flow'
  | 'ownership'
  | 'destination'
  | 'mobility'
  | 'cpe'
  | 'timeline'
  | 'transparency'

export interface SectionDef {
  id: SectionId
  name: string
  blurb?: string
}

export const SECTIONS: SectionDef[] = [
  { id: 'flow', name: 'What is this flow?', blurb: 'Type, resource, quantity and value.' },
  { id: 'ownership', name: 'Who controls it?', blurb: 'Ownership split across entities.' },
  { id: 'destination', name: 'Where does the resource go?' },
  { id: 'mobility', name: 'How does it move?' },
  { id: 'cpe', name: 'Construction & engineering' },
  { id: 'timeline', name: 'Timeline' },
  { id: 'transparency', name: 'Transparency & accountability' },
]

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  section: SectionId
  help?: string
  placeholder?: string
  options?: string[]
  /** Companion free-text key used when the chosen option is "other". */
  otherKey?: string
  required?: boolean
  /** Rendered full width rather than in the two-column grid. */
  wide?: boolean
}

/**
 * Flow-type and unit option lists mirror the Survey123 dropdowns. They are
 * starting points, not a closed set - "other" plus the companion free-text
 * field is how a new value enters the vocabulary, exactly as in the survey.
 */
export const FLOW_TYPES = [
  'Material Flow',
  'Employment Flow',
  'Financial Flow',
  'Energy Flow',
  'other',
]

export const QUANTITY_UNITS = [
  'Metric Tons (Mt)',
  'Kilotonnes (kt)',
  'Kilograms (kg)',
  'Short tons',
  'Long tons',
  'Pounds (lb)',
  'Megawatt hours (MWh)',
  'Gigawatt hours (GWh)',
  'Barrels',
  'Cubic metres',
  'other',
]

export const PERIOD_UNITS = ['Years', 'Months', 'Weeks', 'Days', 'other']

export const CURRENCIES = ['$USD', '$AUD', '$CAD', '$NZD', '£GBP', '€EUR', '¥CNY', '¥JPY', 'other']

export const FIELDS: FieldDef[] = [
  // --- what is this flow? -------------------------------------------------
  {
    key: 'nature_of_flow',
    label: 'Nature of this flow',
    type: 'select',
    section: 'flow',
    options: FLOW_TYPES,
    otherKey: 'nature_of_flow_other',
    required: true,
    help: 'Drives the colour of the line on the map.',
  },
  {
    key: 'resource_type',
    label: 'Resource in flow',
    type: 'text',
    section: 'flow',
    otherKey: 'resource_type_other',
    required: true,
    placeholder: 'e.g. Aluminium',
    help: 'If this matches a standard commodity, the financial value is calculated for you.',
  },
  { key: 'resource_in_flow', label: 'Resource in flow? (legacy)', type: 'text', section: 'flow' },
  {
    key: 'quantitative_value',
    label: 'Quantitative value',
    type: 'number',
    section: 'flow',
    required: true,
    placeholder: '358000',
  },
  {
    key: 'quantitative_unit',
    label: 'Unit of measurement',
    type: 'select',
    section: 'flow',
    options: QUANTITY_UNITS,
    otherKey: 'quantitative_unit_other',
    required: true,
  },
  {
    key: 'quantity_period_start',
    label: 'Quantity period — start',
    type: 'month',
    section: 'flow',
    required: true,
    help: 'The period this quantity actually covers. Not the date you are submitting it. This is what the price is drawn from.',
  },
  {
    key: 'quantity_period_end',
    label: 'Quantity period — end',
    type: 'month',
    section: 'flow',
    required: true,
    help: 'For an annual figure, use January to December of that year.',
  },
  { key: 'quantitative_period', label: 'Period length', type: 'number', section: 'flow', placeholder: '1' },
  {
    key: 'quantitative_period_unit',
    label: 'Period unit',
    type: 'select',
    section: 'flow',
    options: PERIOD_UNITS,
    otherKey: 'quantitative_period_unit_other',
  },
  {
    key: 'financial_value',
    label: 'Financial value',
    type: 'number',
    section: 'flow',
    help: 'Calculated automatically for standard commodities. Enter by hand for everything else.',
  },
  {
    key: 'financial_currency',
    label: 'Currency',
    type: 'select',
    section: 'flow',
    options: CURRENCIES,
    otherKey: 'financial_currency_other',
  },
  {
    key: 'qualitative_details',
    label: 'Qualitative details about the resource',
    type: 'textarea',
    section: 'flow',
    wide: true,
  },
  {
    key: 'quantitative_refs',
    label: 'References & calculations — quantitative',
    type: 'textarea',
    section: 'flow',
    wide: true,
  },
  {
    key: 'financial_refs',
    label: 'References & calculations — financial',
    type: 'textarea',
    section: 'flow',
    wide: true,
    help: 'Filled in automatically when the value is calculated from a price series.',
  },

  // --- ownership ----------------------------------------------------------
  {
    key: 'ownership_pct_1',
    label: 'Ownership % — entity 1',
    type: 'percent',
    section: 'ownership',
    help: 'Entity 1 is named by the Origin field, below.',
  },
  { key: 'ownership_entity_2', label: 'Ownership entity 2', type: 'text', section: 'ownership' },
  { key: 'ownership_pct_2', label: 'Ownership % — entity 2', type: 'percent', section: 'ownership' },
  { key: 'ownership_entity_3', label: 'Ownership entity 3', type: 'text', section: 'ownership' },
  { key: 'ownership_pct_3', label: 'Ownership % — entity 3', type: 'percent', section: 'ownership' },

  // --- origin / destination ----------------------------------------------
  {
    key: 'origin',
    label: 'Origin of flow',
    type: 'text',
    section: 'destination',
    required: true,
    help: 'Also used as the name of the first ownership entity.',
  },
  {
    key: 'destination',
    label: 'Destination of flow',
    type: 'text',
    section: 'destination',
    required: true,
  },
  { key: 'origin_refs', label: 'References for origin', type: 'textarea', section: 'destination', wide: true },
  { key: 'destination_refs', label: 'References for destination', type: 'textarea', section: 'destination', wide: true },
  { key: 'resource_dest_1', label: 'Resource destination 1', type: 'text', section: 'destination' },
  { key: 'resource_dest_pct_1', label: 'Destination 1 %', type: 'percent', section: 'destination' },
  { key: 'resource_dest_2', label: 'Resource destination 2', type: 'text', section: 'destination' },
  { key: 'resource_dest_pct_2', label: 'Destination 2 %', type: 'percent', section: 'destination' },
  { key: 'resource_dest_3', label: 'Resource destination 3', type: 'text', section: 'destination' },
  { key: 'resource_dest_pct_3', label: 'Destination 3 %', type: 'percent', section: 'destination' },

  // --- mobility -----------------------------------------------------------
  { key: 'mobility_method', label: 'Method of mobility', type: 'textarea', section: 'mobility', wide: true },
  { key: 'mobility_entities', label: 'Entities enabling mobility', type: 'textarea', section: 'mobility', wide: true },
  { key: 'mobility_financial_value', label: 'Financial value of mobility', type: 'number', section: 'mobility' },
  {
    key: 'mobility_currency',
    label: 'Mobility currency',
    type: 'select',
    section: 'mobility',
    options: CURRENCIES,
    otherKey: 'mobility_currency_other',
  },
  { key: 'mobility_contract_start', label: 'Mobility contract start', type: 'date', section: 'mobility' },
  { key: 'mobility_contract_end', label: 'Mobility contract end', type: 'date', section: 'mobility' },
  { key: 'mobility_refs', label: 'References for mobility', type: 'textarea', section: 'mobility', wide: true },

  // --- construction, procurement & engineering ----------------------------
  { key: 'cpe_entities', label: 'CPE entities', type: 'textarea', section: 'cpe', wide: true },
  { key: 'cpe_financial_value', label: 'Financial value of CPE contracts', type: 'number', section: 'cpe' },
  {
    key: 'cpe_currency',
    label: 'CPE currency',
    type: 'select',
    section: 'cpe',
    options: CURRENCIES,
    otherKey: 'cpe_currency_other',
  },
  { key: 'cpe_contract_start', label: 'CPE contract start', type: 'date', section: 'cpe' },
  { key: 'cpe_contract_end', label: 'CPE contract end', type: 'date', section: 'cpe' },
  { key: 'cpe_refs', label: 'References for CPE', type: 'textarea', section: 'cpe', wide: true },

  // --- timeline -----------------------------------------------------------
  { key: 'origin_start_date', label: 'Flow from origin — start', type: 'date', section: 'timeline' },
  { key: 'origin_end_date', label: 'Flow from origin — end', type: 'date', section: 'timeline' },
  { key: 'destination_start_date', label: 'Flow to destination — start', type: 'date', section: 'timeline' },
  { key: 'destination_end_date', label: 'Flow to destination — end', type: 'date', section: 'timeline' },

  // --- transparency -------------------------------------------------------
  { key: 'conflicts_of_interest', label: 'Potential conflicts of interest', type: 'textarea', section: 'transparency', wide: true },
  { key: 'controversies', label: 'Controversies', type: 'textarea', section: 'transparency', wide: true },
  { key: 'controversy_refs', label: 'References for controversies', type: 'textarea', section: 'transparency', wide: true },
  { key: 'extra_info', label: 'Extra information', type: 'textarea', section: 'transparency', wide: true },
]

export const FIELDS_BY_SECTION: Record<SectionId, FieldDef[]> = SECTIONS.reduce(
  (acc, section) => {
    acc[section.id] = FIELDS.filter((f) => f.section === section.id)
    return acc
  },
  {} as Record<SectionId, FieldDef[]>,
)

/** Keys the form writes that the Survey123 export does not have. */
export const NEW_KEYS = ['quantity_period_start', 'quantity_period_end', 'financial_value_method']

/** Keys set by the system rather than typed by a contributor. */
export const SYSTEM_KEYS = ['submitted_by', 'submitted_date', 'date_of_submission']

export function requiredFields(): FieldDef[] {
  return FIELDS.filter((f) => f.required)
}
