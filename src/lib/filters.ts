import type {
  FilterOptions,
  FilterState,
  FlowFeature,
  FlowProperties,
} from '../types'
import { asText, flowTypeLabel, resourceTypeLabel } from './format'

/**
 * Bucket labels for records that leave a field blank. They are ordinary filter
 * options - they get a count, they can be toggled, and "Clear all" hides the
 * flows behind them like any other option.
 */
export const UNSPECIFIED = 'Unspecified'
export const UNATTRIBUTED = 'Unattributed'

/**
 * The first ownership entity has no dedicated column in the survey, so the
 * origin stands in for it. Entities 2 and 3 are named directly.
 */
export function entitiesForFlow(properties: FlowProperties): string[] {
  const names = [
    asText(properties.origin),
    asText(properties.ownership_entity_2),
    asText(properties.ownership_entity_3),
  ].filter(Boolean)

  const unique = Array.from(new Set(names))
  return unique.length > 0 ? unique : [UNATTRIBUTED]
}

export function flowTypeOf(properties: FlowProperties): string {
  return flowTypeLabel(properties) || UNSPECIFIED
}

export function resourceTypeOf(properties: FlowProperties): string {
  return resourceTypeLabel(properties) || UNSPECIFIED
}

function tally(counts: Map<string, number>, key: string) {
  counts.set(key, (counts.get(key) ?? 0) + 1)
}

function toOptions(counts: Map<string, number>) {
  return Array.from(counts, ([value, count]) => ({ value, count })).sort((a, b) =>
    a.value.localeCompare(b.value),
  )
}

/**
 * Builds every filter option by scanning the loaded features. Nothing here is
 * hard-coded to the values the survey happens to contain today - a new
 * `nature_of_flow` such as "Water Flow" becomes a toggle on the next load with
 * no code change.
 */
export function extractFilterOptions(features: FlowFeature[]): FilterOptions {
  const flowTypes = new Map<string, number>()
  const resourceTypes = new Map<string, number>()
  const entities = new Map<string, number>()

  for (const feature of features) {
    const properties = feature.properties
    tally(flowTypes, flowTypeOf(properties))
    tally(resourceTypes, resourceTypeOf(properties))
    for (const entity of entitiesForFlow(properties)) tally(entities, entity)
  }

  return {
    flowTypes: toOptions(flowTypes),
    resourceTypes: toOptions(resourceTypes),
    entities: toOptions(entities),
  }
}

/** All options on - the state the map loads in. */
export function allSelected(options: FilterOptions): FilterState {
  const fill = (list: { value: string }[]) =>
    Object.fromEntries(list.map(({ value }) => [value, true]))
  return {
    flowTypes: fill(options.flowTypes),
    resourceTypes: fill(options.resourceTypes),
    entities: fill(options.entities),
  }
}

export function noneSelected(options: FilterOptions): FilterState {
  const fill = (list: { value: string }[]) =>
    Object.fromEntries(list.map(({ value }) => [value, false]))
  return {
    flowTypes: fill(options.flowTypes),
    resourceTypes: fill(options.resourceTypes),
    entities: fill(options.entities),
  }
}

/**
 * AND across categories, OR within a category. A flow survives the entity
 * filter while any single one of its own entities is still checked.
 */
export function featurePasses(feature: FlowFeature, filters: FilterState): boolean {
  const properties = feature.properties

  if (!filters.flowTypes[flowTypeOf(properties)]) return false
  if (!filters.resourceTypes[resourceTypeOf(properties)]) return false

  return entitiesForFlow(properties).some((entity) => filters.entities[entity])
}

export function applyFilters(
  features: FlowFeature[],
  filters: FilterState,
): FlowFeature[] {
  return features.filter((feature) => featurePasses(feature, filters))
}

/** How many individual options are switched off, across all three categories. */
export function offCount(filters: FilterState): number {
  return (
    Object.values(filters.flowTypes).filter((on) => !on).length +
    Object.values(filters.resourceTypes).filter((on) => !on).length +
    Object.values(filters.entities).filter((on) => !on).length
  )
}
