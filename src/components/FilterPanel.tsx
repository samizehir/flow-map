import { memo } from 'react'
import type { FilterCategory, FilterOptions, FilterState } from '../types'
import { colorForFlowType } from '../lib/flowStyle'

function FunnelIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2 3h12l-4.6 5.4v4.2l-2.8 1.4V8.4z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface FilterGroupProps {
  heading: string
  category: FilterCategory
  options: { value: string; count: number }[]
  filters: FilterState
  onToggle: (category: FilterCategory, value: string) => void
  /** Flow type options carry an 8px colour dot matching the map. */
  showDots?: boolean
}

const FilterGroup = memo(function FilterGroup({
  heading,
  category,
  options,
  filters,
  onToggle,
  showDots = false,
}: FilterGroupProps) {
  return (
    <div className="filter-group">
      <div className="filter-group__heading">{heading}</div>
      {options.length === 0 ? (
        <div className="filter-group__empty">Nothing to filter</div>
      ) : (
        options.map((option) => (
          <label className="filter-option" key={option.value}>
            <input
              type="checkbox"
              checked={filters[category][option.value] ?? false}
              onChange={() => onToggle(category, option.value)}
            />
            {showDots && (
              <span
                className="filter-option__dot"
                style={{ background: colorForFlowType(option.value) }}
              />
            )}
            <span className="filter-option__label">{option.value}</span>
            <span className="filter-option__count">({option.count})</span>
          </label>
        ))
      )}
    </div>
  )
})

export interface FilterPanelProps {
  options: FilterOptions
  filters: FilterState
  isOpen: boolean
  /** Number of individual options switched off, shown as a badge when > 0. */
  offCount: number
  onOpenChange: (open: boolean) => void
  onToggle: (category: FilterCategory, value: string) => void
  onSelectAll: () => void
  onClearAll: () => void
}

function FilterPanel({
  options,
  filters,
  isOpen,
  offCount,
  onOpenChange,
  onToggle,
  onSelectAll,
  onClearAll,
}: FilterPanelProps) {
  return (
    <>
      <button
        type="button"
        className="filter-button"
        onClick={() => onOpenChange(!isOpen)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Hide filters' : 'Show filters'}
        title="Filters"
      >
        <FunnelIcon />
        {offCount > 0 && <span className="filter-button__badge">{offCount}</span>}
      </button>

      <div
        className={`filter-panel${isOpen ? ' is-open' : ''}`}
        aria-hidden={!isOpen}
        aria-label="Filters"
      >
        <div className="filter-panel__header">
          <span className="filter-panel__title">Filters</span>
          <button
            type="button"
            className="icon-button"
            onClick={() => onOpenChange(false)}
            aria-label="Close filters"
            title="Close"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M3 3l8 8M11 3l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="filter-panel__actions">
          <button type="button" className="text-button" onClick={onSelectAll}>
            Select all
          </button>
          <button type="button" className="text-button" onClick={onClearAll}>
            Clear all
          </button>
        </div>

        <div className="filter-panel__scroll">
          <FilterGroup
            heading="Flow type"
            category="flowTypes"
            options={options.flowTypes}
            filters={filters}
            onToggle={onToggle}
            showDots
          />
          <FilterGroup
            heading="Resource type"
            category="resourceTypes"
            options={options.resourceTypes}
            filters={filters}
            onToggle={onToggle}
          />
          <FilterGroup
            heading="Ownership entity"
            category="entities"
            options={options.entities}
            filters={filters}
            onToggle={onToggle}
          />
        </div>
      </div>
    </>
  )
}

export default memo(FilterPanel)
